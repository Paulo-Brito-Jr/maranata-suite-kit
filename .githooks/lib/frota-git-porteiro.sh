#!/usr/bin/env bash
# .githooks/lib/frota-git-porteiro.sh
#
# Porteiro da Sincronia da Frota (F4). Roda no pre-push e BLOQUEIA pushes
# com sinais de problema antes de propagar pra frota:
#   1. delete em massa (>50 arquivos OU >2000 linhas removidas)
#   2. segredos (sk-ant-*, sk-proj-*, AKIA*, sk_live_*, ghp_*, BEGIN PRIVATE KEY...), no diff líquido e commit a commit
#      (o commit a commit também barra arquivo de ambiente que entra e sai no mesmo push)
#   3. lixo (node_modules/, .next/, .DS_Store, .env/.env.*/exceto .env.example, *.log)
#   4. trava de estado sem chave em migration nova (RAISE EXCEPTION/trigger/"irreversível"
#      sem RPC de saída + teste do ciclo — "toda trava nasce com a chave", 28/09/2026)
#
# Aplica direto a lição do bug do sync-vault — delete de 159 notas teria sido
# barrado aqui antes de propagar pra frota.
#
# Stdin: <local_ref> <local_sha> <remote_ref> <remote_sha> por ref (formato
# do git pre-push hook). Exit 0 = ok, 1 = bloqueia.
#
# Bypass: git push --no-verify (com aviso). Overridable:
#   SKYNET_PORTEIRO_DELETE_FILES_MAX (default 50)
#   SKYNET_PORTEIRO_DELETE_LINES_MAX (default 2000)
#   SKYNET_PORTEIRO_DISABLED=1   pra desligar por completo
#   SKYNET_PORTEIRO_TRAVA_DISABLED=1   pra desligar só o check 4 (trava sem chave)
#
# NÃO usa `set -o pipefail` — pipes com grep retornando 1 são caso normal
# (zero matches = sucesso). Cada comando que pode falhar tem `|| true` ou
# fallback explícito.

set -eu

[ "${SKYNET_PORTEIRO_DISABLED:-0}" = "1" ] && exit 0

ZERO=0000000000000000000000000000000000000000
DELETE_FILES_MAX="${SKYNET_PORTEIRO_DELETE_FILES_MAX:-50}"
DELETE_LINES_MAX="${SKYNET_PORTEIRO_DELETE_LINES_MAX:-2000}"

# Regex de segredos (ERE). Quantificadores amplos pra pegar variações.
# aws_secret_access_key exige contexto (= ou : seguido de valor com >=16
# chars base64-ish) pra não disparar em menção literal da string (ex: a
# própria regex deste arquivo, docs, comentários).
SECRET_REGEX='sk-ant-[A-Za-z0-9_-]{20,}|sk-proj-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|sk_live_[A-Za-z0-9_]{20,}|ghp_[A-Za-z0-9]{30,}|gho_[A-Za-z0-9]{30,}|aws_secret_access_key[[:space:]]*[=:][[:space:]]*"?[A-Za-z0-9/+]{16,}|-----BEGIN [A-Z ]*PRIVATE KEY-----'

bloqueios=()
sem_atalho=0

# O destino do push (1º argumento do pre-push). URL solta ou chamada sem argumento não têm refs próprias: vale o origin.
REMOTO=origin
if [ -n "${1:-}" ] && git remote get-url "$1" >/dev/null 2>&1; then REMOTO=$1; fi

# O patch sai igual em qualquer clone: sem cor, prefixo, conversor de texto ou programa de diff que a pessoa tenha configurado.
PATCH_FIXO=(--no-color --no-ext-diff --no-textconv --src-prefix=a/ --dst-prefix=b/)
FORA_O_PORTEIRO=':(exclude).githooks/lib/frota-git-porteiro.sh'

# Lê um patch e diz onde uma linha acrescentada parece segredo: o arquivo e, no `git log`, o commit antes dele. O conteúdo da linha nunca
# sai daqui: o aviso vai para a tela, o log e a conversa do agente.
onde_ha_segredo() {  # o NUL vira espaço: há awk que corta a linha nele
  LC_ALL=C tr '\000' ' ' | LC_ALL=C awk '/^\001/{c=substr($0,2)" ";next} /^diff --git /{h=1;next} h&&/^[+][+][+] /{f=substr($0,7);sub(/\t$/,"",f);next} /^@@/{h=0;next} !h&&/^[+]/{print c f"\t"substr($0,2)}' \
    | { LC_ALL=C grep -aE "$SECRET_REGEX" || true; } | cut -f1
}

eh_lixo() {
  case "$1" in
    node_modules|node_modules/*|*/node_modules/*) return 0 ;;
    .next|.next/*|*/.next/*) return 0 ;;
    *.log) return 0 ;;
    .DS_Store|*/.DS_Store) return 0 ;;
    .env.example|*/.env.example) return 1 ;;
    .env|*/.env|.env.local|.env.production|.env.development|.env.preview) return 0 ;;
    .env.*|*/.env.*) return 0 ;;
    *) return 1 ;;
  esac
}

contar_linhas() {
  # `wc -l` portátil; remove whitespace.
  printf '%s' "$1" | grep -c '^' 2>/dev/null || true
}

linhas_apagadas() {  # do `git diff --shortstat`
  local n
  n=$(printf '%s' "$1" | grep -oE '[0-9]+ deletion' | head -1 | awk '{print $1}' || true)
  printf '%s' "${n:-0}"
}

while read -r local_ref local_sha remote_ref remote_sha || [ -n "${local_sha:-}" ]; do
  # Skip linha vazia / refs incompletas.
  [ -z "${local_sha:-}" ] && continue
  # Push de delete de branch (nada vai pushar).
  [ "$local_sha" = "$ZERO" ] && continue

  default_remote=$(git symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null | sed 's|^origin/||' || true)
  default_ref="origin/${default_remote:-main}"
  fast_forward=0

  # Branch nova (remote_sha=000...): usa merge-base com o branch default
  # do remoto pra scanear SÓ os commits únicos desta branch. Sem isso,
  # ~30..local arrasta ancestrais de outras sessões e gera falsos
  # positivos (ex: o porteiro detectando a si mesmo em um commit
  # ancestral que adicionou a SECRET_REGEX).
  if [ "${remote_sha:-$ZERO}" = "$ZERO" ]; then
    if git rev-parse --verify "$default_ref" >/dev/null 2>&1; then
      base=$(git merge-base "$default_ref" "$local_sha" 2>/dev/null || true)
      range="${base:-${local_sha}~30}..${local_sha}"
    else
      range="${local_sha}~30..${local_sha}"
    fi
  elif git cat-file -e "${remote_sha}^{commit}" 2>/dev/null \
    && git merge-base --is-ancestor "$remote_sha" "$local_sha" 2>/dev/null; then
    # Push normal (fast-forward): o remoto é ancestral do local; o range é só o que entra.
    range="${remote_sha}..${local_sha}"; fast_forward=1
  else
    # Force-push (rebase/amend): o remoto NÃO é ancestral do local, ou o objeto nem
    # existe aqui. `remote_sha..local_sha` compararia a árvore antiga com a nova e
    # contaria como "delete em massa" tudo o que a main trouxe no rebase (falso
    # positivo). Usa o merge-base com a main do remoto: só os commits desta branch.
    # Skynet tsk_zFYCTaCBbA (01/10/2026).
    base=""
    if git rev-parse --verify "$default_ref" >/dev/null 2>&1; then
      base=$(git merge-base "$default_ref" "$local_sha" 2>/dev/null || true)
    fi
    range="${base:-${local_sha}~30}..${local_sha}"
  fi

  # 1) DELETE EM MASSA — arquivos e linhas
  deleted_files_list=$(git diff --diff-filter=D --name-only "$range" 2>/dev/null || true)
  deleted_files=$(contar_linhas "$deleted_files_list"); deleted_files=${deleted_files:-0}
  shortstat=$(git diff --shortstat "$range" 2>/dev/null || echo "")
  deletes=$(linhas_apagadas "$shortstat")

  # 1a) Fast-forward que JUNTOU a main: a conta acima soma o que a própria main apagou, e isso já está nela (24/12/2026: dois PRs velhos
  # barrados por 8.095 e 2.052 linhas quando apagavam 191 e 17). Acima do limite, refaz a conta a partir do merge que o git faria sozinho
  # entre a branch publicada e a main que o push trouxe: o que falta em relação a ele foi esta branch que apagou, inclusive o que a main
  # acabou de acrescentar. Se o push não trouxe nada da main, a origin/main daqui está atrasada ou o git falha (--write-tree pede 2.38), fica
  # a conta de cima.
  if [ "$fast_forward" = 1 ] && { [ "$deleted_files" -gt "$DELETE_FILES_MAX" ] || [ "$deletes" -gt "$DELETE_LINES_MAX" ]; } \
    && main_antes=$(git merge-base "$remote_sha" "$default_ref" 2>/dev/null) && main_agora=$(git merge-base "$local_sha" "$default_ref" 2>/dev/null) \
    && [ "$main_antes" != "$main_agora" ]; then
    # sai 1 quando há conflito: a árvore vem do mesmo jeito, na primeira linha, com os dois lados no arquivo
    juntas=$(git merge-tree --write-tree --no-messages "$remote_sha" "$main_agora" 2>/dev/null) || [ $? -eq 1 ] || juntas=""
    juntas=${juntas%%$'\n'*}
    if [ -n "$juntas" ] && dela_lista=$(git diff --diff-filter=D --name-only "$juntas" "$local_sha" 2>/dev/null) \
      && dela_stat=$(git diff --shortstat "$juntas" "$local_sha" 2>/dev/null); then
      arq_dela=$(contar_linhas "$dela_lista"); lin_dela=$(linhas_apagadas "$dela_stat")
      echo "ℹ️  [porteiro] o push junta a main: somem ${deleted_files} arquivos e ${deletes} linhas; desta branch, ${arq_dela} e ${lin_dela}." >&2
      deleted_files=$arq_dela; deletes=$lin_dela
    fi
  fi

  if [ "$deleted_files" -gt "$DELETE_FILES_MAX" ]; then
    bloqueios+=("delete em massa: ${deleted_files} arquivos deletados (limite ${DELETE_FILES_MAX})")
  fi
  if [ "$deletes" -gt "$DELETE_LINES_MAX" ]; then
    bloqueios+=("delete em massa: ${deletes} linhas removidas (limite ${DELETE_LINES_MAX})")
  fi

  # 2) SEGREDOS no diff líquido (-U0: só o que muda, sem contexto).
  # Exclui o PRÓPRIO porteiro do scan: o SECRET_REGEX acima contém literais
  # que disparariam contra si quando o arquivo entra no range pushado
  # (auto-detect). Skynet tsk_0QKHJDIgYG (28/mai).
  # --text nas duas buscas: sem ele o git não mostra o que há dentro de arquivo que trata como binário (byte NUL ou -diff).
  segredos=$(git -c core.quotePath=false diff -U0 --text "${PATCH_FIXO[@]}" "$range" -- "$FORA_O_PORTEIRO" 2>/dev/null | onde_ha_segredo | sort -u || true)
  if [ -n "$segredos" ]; then
    bloqueios+=("possível segredo no patch (o valor não aparece aqui), em: $(printf '%s\n' "$segredos" | head -10 | tr '\n' ' ')")
  fi

  # 2b) O diff líquido não vê o que entra num commit e sai no seguinte, e o GitHub guarda os dois: segredo e arquivo de ambiente são
  # procurados também commit a commit, no que o push traz de novo. O diff líquido fica, porque o log não mostra merge de três pais.
  # remerge (git 2.36) mostra só o que a resolução de um merge mudou, sem o que veio da main.
  merges=""
  git log -n0 --diff-merges=remerge >/dev/null 2>&1 && merges=--diff-merges=remerge
  # Novo é o que o destino ainda não tem: a main e as outras branches publicadas nele.
  novos=("$local_sha" --not --remotes="$REMOTO")
  [ "$fast_forward" = 1 ] && novos+=("$remote_sha")
  # -G só traz o arquivo cujo patch casa (sem isso, 200 commits passam de 5 s). --full-history: com filtro de caminho o git poda o ramo
  # lateral que, somado, não muda nada, que é o caso procurado aqui.
  if achados=$(set -o pipefail; git -c core.quotePath=false log -p -U0 --text --full-history -G"$SECRET_REGEX" "${PATCH_FIXO[@]}" --no-show-signature \
      ${merges:+"$merges"} --format='%x01%h' "${novos[@]}" -- "$FORA_O_PORTEIRO" | onde_ha_segredo) \
    && criados=$(git -c core.quotePath=false log --diff-filter=A --no-renames --name-only --no-show-signature ${merges:+"$merges"} --format='%x01%h' "${novos[@]}"); then
    while IFS= read -r f; do
      case "$f" in $'\001'*) c=${f#?}; continue ;; esac
      case "${f##*/}" in .env|.env.*) eh_lixo "$f" && achados="${achados}"$'\n'"${c} ${f}" ;; esac
    done <<EOF
$criados
EOF
    achados=$(printf '%s\n' "$achados" | sed '/^$/d' | sort -u)
    if [ -n "$achados" ]; then
      sem_atalho=1
      bloqueios+=("segredo ou arquivo de ambiente em commit do push (apagar num commit depois não tira do histórico). Commit e arquivo:
$(printf '%s\n' "$achados" | head -10 | sed 's/^/      /')
    Junte os commits antes de enviar (git reset --soft <base> e um commit novo, sem o valor). Se a chave já foi para algum lugar, troque-a.")
      [ -n "$(git for-each-ref --count=1 "refs/remotes/$REMOTO/")" ] \
        || bloqueios+=("nada de '$REMOTO' foi baixado aqui, então olhei o histórico inteiro. Se ele já tem esse histórico, rode 'git fetch $REMOTO' e envie de novo.")
    fi
  else
    sem_atalho=1
    bloqueios+=("não consegui ler os commits do push (git log falhou): sem varrer, não dá para dizer que não há segredo")
  fi

  # 3) LIXO no diff
  arquivos_lista=$(git diff --diff-filter=d --name-only "$range" 2>/dev/null || true)
  lixo_arquivos=()
  while IFS= read -r f; do
    [ -z "$f" ] && continue
    if eh_lixo "$f"; then
      lixo_arquivos+=("$f")
    fi
  done <<EOF
$arquivos_lista
EOF
  if [ "${#lixo_arquivos[@]}" -gt 0 ]; then
    primeiros=$(printf '%s, ' "${lixo_arquivos[@]:0:3}" | sed 's/, $//')
    extra=""
    [ "${#lixo_arquivos[@]}" -gt 3 ] && extra=" (+${#lixo_arquivos[@]} no total)"
    bloqueios+=("arquivos não-commitáveis no diff: ${primeiros}${extra}")
  fi

  # 4) TRAVA SEM CHAVE (decreto do Paulo 28/09/2026, tsk_cQllTuKXOG — "toda trava
  # nasce com a chave"). Migration ADICIONADA neste push com RAISE EXCEPTION em
  # trigger de estado, trigger que bloqueia UPDATE/DELETE de estado ou comentário
  # "irreversível"/"fase 0" exige a RPC de saída governada + o teste do ciclo
  # entra→prova→sai (registro: docs/contratos/travas-com-chave.md). Mesmo script do
  # CI (scripts/ci/check-trava-com-chave.ts, --modo local); só roda quando o range
  # adiciona migration. Sem tsx neste checkout só AVISA — o CI barra do mesmo jeito.
  # Exceção (decisão do Paulo): trailers Trava-Aprovada-Por/-Motivo/-Prazo numa
  # mensagem de commit do range. Desliga só este check: SKYNET_PORTEIRO_TRAVA_DISABLED=1.
  if [ "${SKYNET_PORTEIRO_TRAVA_DISABLED:-0}" != "1" ]; then
    migs_novas=$(git diff --diff-filter=A --no-renames --name-only "$range" -- 'supabase/migrations/*.sql' 2>/dev/null || true)
    if [ -n "$migs_novas" ]; then
      tsx_bin="./node_modules/.bin/tsx"
      script_trava="scripts/ci/check-trava-com-chave.ts"
      if [ -x "$tsx_bin" ] && [ -f "$script_trava" ]; then
        trava_base=$(git merge-base origin/main "$local_sha" 2>/dev/null || true)
        trava_args=(--modo local --head "$local_sha")
        [ -n "$trava_base" ] && trava_args+=(--base "$trava_base")
        set +e
        # </dev/null: o loop lê os refs do stdin — o filho não pode consumi-los.
        "$tsx_bin" "$script_trava" "${trava_args[@]}" </dev/null >&2
        trava_rc=$?
        set -e
        if [ "$trava_rc" -eq 1 ]; then
          bloqueios+=("trava de estado sem chave em migration nova (relatório acima): RPC de saída + teste do ciclo, ou exceção do Paulo. Se a lista inclui migrations que não são suas, rode 'git fetch origin main' e tente de novo")
        elif [ "$trava_rc" -ne 0 ]; then
          echo "⚠️  [porteiro] gate trava-com-chave não conseguiu avaliar (exit ${trava_rc}) — o CI avalia." >&2
        fi
      elif [ -f "$script_trava" ]; then
        echo "⚠️  [porteiro] o push adiciona migration, mas este checkout não tem node_modules/tsx — gate trava-com-chave pulado (o CI avalia)." >&2
      fi
    fi
  fi
done

if [ "${#bloqueios[@]}" -gt 0 ]; then
  echo "" >&2
  echo "❌ [porteiro] BLOQUEADO — Sincronia da Frota detectou problemas no push:" >&2
  for b in "${bloqueios[@]}"; do
    echo "  · ${b}" >&2
  done
  echo "" >&2
  if [ "$sem_atalho" = 0 ]; then
    echo "Se for INTENCIONAL: git push --no-verify (com cuidado)." >&2
    echo "Overrides: SKYNET_PORTEIRO_DELETE_FILES_MAX, _DELETE_LINES_MAX, _DISABLED=1." >&2
  fi
  exit 1
fi

exit 0
