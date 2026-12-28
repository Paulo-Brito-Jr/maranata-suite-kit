# Changelog

Formato baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/);
versionamento [SemVer](https://semver.org/lang/pt-BR/). Este arquivo começa na
0.16.1 — o histórico anterior está no `git log` (a versão vai no título do
commit/PR, ex.: `feat(app-switcher): … — 0.16.0 (#30)`).

## [0.22.0] — 2026-12-28

### Adicionado

- **`escoar()` no retorno de `iniciarRegistroAtividade`.** Manda já as páginas e
  os cliques da fila, sem esperar os 5 min, e abre a fila seguinte com a página
  atual. Para chamar antes de entrar e antes de sair do "Ver como": o servidor lê
  o papel na hora do envio, e sem isso uma simulação curta, ou feita sem mudar de
  tela, chegava ao Key sem a marca.

## [0.21.0] — 2026-12-27

### Adicionado

- **`agindoComo: { papel }` no registro de acessos (opcional).** Marca a visita
  feita sob "Ver como"; a pessoa da visita segue sendo o ator real.
  `encaminharAtividadeAoKey` aceita `corpo.agindoComo` e
  `VisitaAcesso.agindoComo` vai por `enviarVisitaCentral`. Sem o campo o corpo é
  o mesmo de antes.
- **`normalizarAgindoComo(entrada)`, `AgindoComo` e `MAX_PAPEL_AGINDO_COMO`
  (40)** em `./acessos`. Só o papel passa; valor com cara de dado pessoal é
  descartado.

## [0.20.0] — 2026-12-07

### Adicionado

- **`./acessos-cliente` — captura de cliques (opcional, desligada por padrão).**
  `iniciarRegistroAtividade({ cliques: true })` registra o clique em `button`,
  `a[href]`, `[role=button|tab|menuitem]`, `summary` e `[data-registro]`.
  - Rótulo, nesta ordem: `data-registro`, `aria-label`, texto visível (espaços
    repetidos viram um, corte em 60 caracteres), caminho do `href` sem parâmetros.
  - Nunca captura `input`, `textarea`, `select`, `[contenteditable]`, nem nada
    dentro de `[data-registro-off]`.
  - Cada clique leva tipo (`botao`, `link`, `aba`, `menu`), tela (sem query) e hora.
  - Fila de até 200 cliques (ficam os mais novos), enviada no aviso de atividade
    no campo novo `cliques` de `CorpoAtividade`. Sem `cliques: true` o corpo é
    idêntico ao da 0.19.
- **`urlBeacon` / `sendBeacon`.** Ao ocultar a aba, a fila (cliques e páginas
  pendentes) sai por `navigator.sendBeacon` para a rota do próprio app, sem
  esperar os 5 min. Sem `urlBeacon`, ou se o beacon recusar, cai no `enviar`.
- **`./acessos` — contrato dos cliques.** `TIPOS_CLIQUE`, `TipoClique`,
  `CliqueRegistrado`, `MAX_CLIQUES_AVISO` (200), `MAX_ROTULO_CLIQUE` (60),
  `RETENCAO_CLIQUES_DIAS` (180) e `normalizarCliques(entrada)`, que descarta item
  inválido sem lançar.
- **`VisitaAcesso.cliques` (opcional).** `enviarVisitaCentral` leva os cliques da visita
  inteira ao Key quando o app os informa; sem eles o corpo é o mesmo de antes.
- **`encaminharAtividadeAoKey` aceita `corpo.cliques`.** Normaliza e manda ao Key
  só quando houver itens; sem eles o payload é o mesmo de antes.

## [0.19.0] — 2026-12-05

### Adicionado

- **`chaveDoHistorico(padrao)` em `./acessos` e `./alteracoes`.** Devolve a
  `MARANATA_HISTORICO_KEY` do app (aparada), se existir e não for vazia; senão
  devolve `padrao` (a chave da suíte). Seguro sem `process` (edge/navegador):
  devolve `padrao`. Nunca lança.

### Alterado

- **Histórico com a chave própria do app.** `enviarVisitaCentral`,
  `encaminharAtividadeAoKey` e `enviarAlteracoesAoKey` passam a mandar
  `Authorization: Bearer <MARANATA_HISTORICO_KEY>` quando a env existe. Sem a env
  (ou só com espaços), nada muda: seguem mandando a chave recebida (a da suíte).
  Nenhuma função passa a lançar.
- **Env nova `MARANATA_HISTORICO_KEY`.** Calculada pela Skynet a partir da
  chave-mãe do Key (uma por app); nunca escrita à mão.

## [0.18.4] — 2026-12-04

### Corrigido

- **`./acesso` — só o 404 do Key nega.** Um 404 só vira `negado` quando o corpo é
  exatamente `{"error":"not found"}`. Qualquer outro 404 (URL errada, rota
  inexistente, HTML da Vercel) vira `indisponivel`, com a pausa de 60 s da pessoa;
  antes uma `keyUrl` errada trancava todo mundo.
- **`./acesso` — nunca lança com entrada ruim.** O `trim`/`replace` de e-mail e
  `keyUrl` passou para dentro do `try`: valor que não é texto vira `indisponivel`.
- **`./acesso` — `APPS_SEM_CONCESSAO` igual à do Key.** Faltava `missoes`; o teste
  fixa a lista (`ministerio`, `maranata-app`, `missoes`).

### Adicionado

- **`./alteracoes` — uma nova tentativa com o Key fora.** `enviarAlteracoesAoKey`
  reenvia uma única vez os lotes que falharam (erro de rede antes da resposta, 429
  ou 5xx), depois de 1,5 s de espera, e nenhuma se o disjuntor do `keyUrl` estiver aberto ou se
  passar do orçamento de tempo (`limiteMs`, padrão 25 s). Timeout não repete (o
  Key pode ter gravado e a repetição duplicaria): o lote e os seguintes ficam sem
  nova tentativa e a função devolve `false`. Sem fila persistente.
- **`./acesso` — `keyEmPausa(keyUrl, agora?)`** diz se o disjuntor do `keyUrl`
  está aberto.

### Para quem consome

- Sem mudança de `exports`; `dist/acesso.*` e `dist/alteracoes.*`.
- Nota: o campo `origemExterna` do registro continua em uso (o Key o grava e
  exibe); não foi marcado como obsoleto.

## [0.18.3] — 2026-12-04

### Adicionado

- **`./acesso` — pausa de 60 s em `indisponivel`.** Erro de rede ou timeout abre
  um disjuntor por `keyUrl`; resposta ruim (401, 5xx, corpo malformado) pausa só
  aquele `app|email`. Em ambos a chamada devolve `indisponivel` sem rede. Exporta
  `PAUSA_INDISPONIVEL_MS`. O cache de 5 min de `liberado`/`negado` não muda.

### Para quem consome

- Sem mudança de `exports`; só `dist/acesso.js` e `dist/acesso.d.ts`.

## [0.18.2] — 2026-12-04

### Corrigido

- **`./catalog` — cor do Maranata Missões alinhada ao Key.** `missoes` passa de
  `#163970` para `#142033` (azul-marinho da ANEM), a cor da fonte da verdade
  (`maranata-key`).

### Para quem consome

- Só dado do catálogo; sem mudança de tipos nem de `exports`. Muda
  `dist/catalog.js`.

## [0.18.1] — 2026-12-04

### Adicionado

- **`./catalog` — Maranata Missões (`missoes`).** Nova entrada no snapshot:
  nome "Maranata Missões", URL `https://anem.com.br` (domínio próprio, fora de
  `*.maranata.app`), ícone 🌍 e cor `#163970`. O app-switcher e o
  `catalogAsApps()` passam a enxergá-lo; `canonicalAppUrl("missoes")` resolve
  para o domínio de produção.

### Para quem consome

- Só dados do catálogo; sem mudança de tipos nem de `exports`. Muda
  `dist/catalog.js`.

## [0.18.0] — 2026-12-04

### Adicionado

- **`./acesso` — conferência da concessão no Key.** `conferirAcessoNoKey`
  consulta `GET /api/membership/{email}` (timeout de 5 s, e-mail minúsculo) e
  devolve `liberado`, `negado` (404 ou app fora da lista) ou `indisponivel`
  (rede, 5xx, 401, espera); guarda `liberado`/`negado` por `app|email` por 5 min
  e nunca guarda `indisponivel`. `APPS_SEM_CONCESSAO` (`ministerio`,
  `maranata-app`) passam direto. Também `precisaConferir`,
  `INTERVALO_CONFERENCIA_MS` e `limparCacheConferencia` (só para teste).
- **`./acessos` — `encaminharAtividadeAoKey`.** Envia login e páginas visitadas
  a `POST {key}/api/acessos/atividade`, com ip, local, aparelho e origem
  externa montados dos cabeçalhos; caminhos passam por `caminhoSeguro` (até 50
  páginas). Nunca lança.
- **`./alteracoes` — histórico de alterações.** `prepararAlteracao` remove
  chaves sensíveis (recursivo, antes de medir), aplica `caminhoSeguro` e limita
  `dados` a 8 KB (`{ "cortado": true }`); `enviarAlteracoesAoKey` envia em
  lotes de 50 a `POST {key}/api/alteracoes`. Nunca lança.

### Para quem consome

- Dois novos `exports` (`./acesso`, `./alteracoes`); o restante não muda.

## [0.17.1] — 2026-12-04

### Corrigido

- **`./acessos-cliente` — páginas pendentes seguem ao sair da página.** Em
  `pagehide` (e quando a aba fica oculta), se há páginas acumuladas por
  `navegar()` ainda não enviadas, o aviso sai já, sem esperar o intervalo de
  `INTERVALO_AVISO_MS`, e conta como enviado. Sem página pendente nada muda
  (o intervalo de 5 min continua valendo). O ouvinte de `pagehide` é removido
  em `parar()`. Antes, a navegação feita nos últimos minutos antes de fechar a
  aba se perdia no 0.17.0. Testes em `scripts/acessos-cliente.test.mjs`.

### Para quem consome

- Só comportamento; sem mudança de tipos nem de `exports`. Muda
  `dist/acessos-cliente.js`.

## [0.17.0] — 2026-12-04

### Adicionado

- **`./acessos` — regra comum do registro de acessos.** Visita de 30 min de
  inatividade (`decidirVisita`, `JANELA_VISITA_MS`, `INTERVALO_AVISO_MS`,
  `RETENCAO_DIAS`), aparelho legível (`resumirAparelho`), local aproximado e IP
  pelos cabeçalhos da Vercel (`localDaVercel`, `ipDaRequisicao`), caminho sem
  query nem hash e sem `/api/*` (`caminhoSeguro`), domínio de origem externa
  (`dominioDeOrigem`), quem pode ver (`podeVerAcessos`) e o envio da visita ao
  central com timeout, que nunca lança (`enviarVisitaCentral`). Tipos
  `VisitaAcesso` e `PaginaVisita`.
- Testes em `scripts/acessos.test.mjs` (`pnpm test:acessos`).
- **`./acessos-cliente` — controle de atividade no navegador.**
  `iniciarRegistroAtividade()` avisa o servidor no máximo a cada
  `INTERVALO_AVISO_MS`, só com a aba visível e sem nova tentativa em caso de
  falha, acumula as páginas passadas a `navegar()` (por `caminhoSeguro`, sem
  repetição consecutiva) e envia idioma, fuso e tela, lidos com proteção para
  ambiente sem `navigator`. Tipo `CorpoAtividade`. Testes em
  `scripts/acessos-cliente.test.mjs` (`pnpm test:acessos-cliente`).

### Para quem consome

- Só adição: nenhum export existente muda. Novo `dist/acessos.*`.

## [0.16.1] — 2026-10-17

### Corrigido

- **`./sso` — `verifyMaranataKeyToken()` falha fechado no veredito do Key**
  (authz; tsk_aef3tPPESG). Da 0.14.0 à 0.16.0 a decisão era
  `j?.valid && j.user`: qualquer `valid` truthy (`"yes"`, `1`, `"true"`, `{}`,
  `[]`) autenticava, e qualquer `user` truthy (string, array) era devolvido como
  `MaranataKeyUser`. Agora só autentica resposta `2xx` com `valid === true`
  (booleano literal) e `user` objeto (nem `null`, nem array); qualquer outra
  forma devolve `null`. O contrato do Key é `{ valid: true, user }` em sucesso e
  `{ valid: false, error }` em falha (sem campos irmãos `ok`/`active`), então o
  tráfego real não muda — deixam de passar só respostas malformadas.
- Teste de regressão em `scripts/sso.test.mjs`: `valid` = `"yes"`, `1`,
  `"true"`, `"false"`, `-1`, `Infinity`, `{}`, `[]`…; `user` = string, número,
  booleano, array, `null`; corpo que não é objeto; campos irmãos que não valem;
  fluxo IBM (PKCE) com `valid` truthy.

### Para quem consome

- Sem mudança de API, de tipos nem de `exports`; muda só o `dist/sso.js` (e o
  JSDoc no `dist/sso.d.ts`).
- O kit chega aos apps como `vendor/maranata-suite-kit` (submódulo git, ou cópia
  do `dist/` em alguns apps): a correção entra quando o ponteiro/cópia avança
  para a 0.16.1 — por PR em cada app, depois do cooldown de 7 dias da
  publicação.
