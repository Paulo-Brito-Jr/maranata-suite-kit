// Conferência da concessão de acesso no Key — regra comum a todos os apps.
//
// O Key é quem sabe se a pessoa ainda tem o app. Este módulo pergunta a ele
// (GET /api/membership/{email}), guarda a resposta por 5 min e separa três
// desfechos: `liberado`, `negado` (404 ou app fora da lista) e `indisponivel`
// (rede, 5xx, 401, espera acima de 5 s). Quem chama MANTÉM a sessão em
// `indisponivel` e só encerra em `negado`. Nunca lança.
//
// Para o Key fora do ar não deixar cada tela 5 s mais lenta, `indisponivel`
// também é lembrado por 60 s: erro de rede/timeout abre um disjuntor do
// `keyUrl` (todas as pessoas); resposta ruim (401, 5xx, corpo malformado)
// vale só para aquele `app|email`. Ambos respondem sem rede.

/** Apps sem concessão própria: abertos a toda conta ativa. */
export const APPS_SEM_CONCESSAO: ReadonlySet<string> = new Set([
  "ministerio",
  "maranata-app",
]);

/** De quanto em quanto tempo a concessão é conferida de novo. */
export const INTERVALO_CONFERENCIA_MS = 5 * 60 * 1000;

export type ResultadoConferencia = "liberado" | "negado" | "indisponivel";

/** Por quanto tempo um `indisponivel` é lembrado antes de tentar o Key de novo. */
export const PAUSA_INDISPONIVEL_MS = 60_000;

const TIMEOUT_MS = 5000;
const cache = new Map<string, { resultado: "liberado" | "negado"; em: number }>();
/** Disjuntor por `keyUrl`: até quando (ms) o Key é tratado como fora do ar. */
const disjuntor = new Map<string, number>();
/** Cache negativo por `app|email`: até quando (ms) a resposta ruim é lembrada. */
const pausaPessoa = new Map<string, number>();

/** Só para teste. */
export function limparCacheConferencia(): void {
  cache.clear();
  disjuntor.clear();
  pausaPessoa.clear();
}

/** `true` se nunca foi conferido ou se passaram 5 min ou mais. */
export function precisaConferir(
  conferidoEm: number | undefined | null,
  agora: number,
): boolean {
  if (conferidoEm === undefined || conferidoEm === null) return true;
  return agora - conferidoEm >= INTERVALO_CONFERENCIA_MS;
}

export async function conferirAcessoNoKey(o: {
  keyUrl: string;
  chave: string;
  app: string;
  email: string;
  fetch?: typeof fetch;
  agora?: () => number;
}): Promise<ResultadoConferencia> {
  if (APPS_SEM_CONCESSAO.has(o.app)) return "liberado";
  const email = o.email.trim().toLowerCase();
  const agora = (o.agora ?? Date.now)();
  const chaveCache = `${o.app}|${email}`;
  const guardado = cache.get(chaveCache);
  if (guardado && !precisaConferir(guardado.em, agora)) return guardado.resultado;

  const keyUrl = o.keyUrl.replace(/\/+$/, "");
  if ((disjuntor.get(keyUrl) ?? 0) > agora) return "indisponivel";
  if ((pausaPessoa.get(chaveCache) ?? 0) > agora) return "indisponivel";
  const respostaRuim = (): "indisponivel" => {
    pausaPessoa.set(chaveCache, agora + PAUSA_INDISPONIVEL_MS);
    return "indisponivel";
  };

  let resp: Response;
  try {
    const f = o.fetch ?? fetch;
    resp = await f(`${keyUrl}/api/membership/${encodeURIComponent(email)}`, {
      headers: { Authorization: `Bearer ${o.chave}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    disjuntor.set(keyUrl, agora + PAUSA_INDISPONIVEL_MS);
    return "indisponivel";
  }

  try {
    let resultado: "liberado" | "negado";
    if (resp.status === 404) {
      resultado = "negado";
    } else if (resp.ok) {
      const corpo = (await resp.json()) as { apps?: unknown };
      if (!Array.isArray(corpo.apps)) return respostaRuim();
      resultado = (corpo.apps as Array<{ slug?: unknown }>).some(
        (a) => a?.slug === o.app,
      )
        ? "liberado"
        : "negado";
    } else {
      return respostaRuim();
    }
    cache.set(chaveCache, { resultado, em: agora });
    return resultado;
  } catch {
    return respostaRuim();
  }
}
