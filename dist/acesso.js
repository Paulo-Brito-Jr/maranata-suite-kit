// Conferência da concessão de acesso no Key — regra comum a todos os apps.
//
// O Key é quem sabe se a pessoa ainda tem o app. Este módulo pergunta a ele
// (GET /api/membership/{email}), guarda a resposta por 5 min e separa três
// desfechos: `liberado`, `negado` (404 do Key ou app fora da lista) e `indisponivel`
// (rede, 5xx, 401, espera acima de 5 s). Quem chama MANTÉM a sessão em
// `indisponivel` e só encerra em `negado`. Nunca lança.
//
// Para o Key fora do ar não deixar cada tela 5 s mais lenta, `indisponivel`
// também é lembrado por 60 s: erro de rede/timeout abre um disjuntor do
// `keyUrl` (todas as pessoas); resposta ruim (401, 5xx, corpo malformado)
// vale só para aquele `app|email`. Ambos respondem sem rede.
/**
 * Apps sem concessão própria: abertos a toda conta ativa. Igual à lista do Key
 * (`APPS_SEM_CONCESSAO` em maranata-key, src/lib/authz-decision.ts); o teste
 * fixa a lista e as duas mudam juntas.
 */
export const APPS_SEM_CONCESSAO = new Set([
    "ministerio",
    "maranata-app",
    "missoes",
]);
/** De quanto em quanto tempo a concessão é conferida de novo. */
export const INTERVALO_CONFERENCIA_MS = 5 * 60 * 1000;
/** Por quanto tempo um `indisponivel` é lembrado antes de tentar o Key de novo. */
export const PAUSA_INDISPONIVEL_MS = 60_000;
const TIMEOUT_MS = 5000;
const cache = new Map();
/** Disjuntor por `keyUrl`: até quando (ms) o Key é tratado como fora do ar. */
const disjuntor = new Map();
/** Cache negativo por `app|email`: até quando (ms) a resposta ruim é lembrada. */
const pausaPessoa = new Map();
/** Só para teste. */
export function limparCacheConferencia() {
    cache.clear();
    disjuntor.clear();
    pausaPessoa.clear();
}
/**
 * `true` se o disjuntor do `keyUrl` está aberto (rede ou timeout recentes
 * contra o Key). Usado por quem envia ao Key para não insistir em quem está
 * fora do ar. Nunca lança.
 */
export function keyEmPausa(keyUrl, agora = Date.now()) {
    try {
        return (disjuntor.get(keyUrl.replace(/\/+$/, "")) ?? 0) > agora;
    }
    catch {
        return false;
    }
}
/** `true` se nunca foi conferido ou se passaram 5 min ou mais. */
export function precisaConferir(conferidoEm, agora) {
    if (conferidoEm === undefined || conferidoEm === null)
        return true;
    return agora - conferidoEm >= INTERVALO_CONFERENCIA_MS;
}
export async function conferirAcessoNoKey(o) {
    if (APPS_SEM_CONCESSAO.has(o.app))
        return "liberado";
    let email;
    let keyUrl;
    try {
        email = o.email.trim().toLowerCase();
        keyUrl = o.keyUrl.replace(/\/+$/, "");
    }
    catch {
        // e-mail ou keyUrl que não são texto: nunca lança.
        return "indisponivel";
    }
    const agora = (o.agora ?? Date.now)();
    const chaveCache = `${o.app}|${email}`;
    const guardado = cache.get(chaveCache);
    if (guardado && !precisaConferir(guardado.em, agora))
        return guardado.resultado;
    if ((disjuntor.get(keyUrl) ?? 0) > agora)
        return "indisponivel";
    if ((pausaPessoa.get(chaveCache) ?? 0) > agora)
        return "indisponivel";
    const respostaRuim = () => {
        pausaPessoa.set(chaveCache, agora + PAUSA_INDISPONIVEL_MS);
        return "indisponivel";
    };
    let resp;
    try {
        const f = o.fetch ?? fetch;
        resp = await f(`${keyUrl}/api/membership/${encodeURIComponent(email)}`, {
            headers: { Authorization: `Bearer ${o.chave}` },
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
    }
    catch {
        disjuntor.set(keyUrl, agora + PAUSA_INDISPONIVEL_MS);
        return "indisponivel";
    }
    try {
        let resultado;
        if (resp.status === 404) {
            // Só o 404 do Key (`{"error":"not found"}`, pessoa sem cadastro) nega.
            // URL errada, rota inexistente ou HTML da Vercel não trancam ninguém.
            if (!ehNaoEncontradoDoKey(await resp.json()))
                return respostaRuim();
            resultado = "negado";
        }
        else if (resp.ok) {
            const corpo = (await resp.json());
            if (!Array.isArray(corpo.apps))
                return respostaRuim();
            resultado = corpo.apps.some((a) => a?.slug === o.app)
                ? "liberado"
                : "negado";
        }
        else {
            return respostaRuim();
        }
        cache.set(chaveCache, { resultado, em: agora });
        return resultado;
    }
    catch {
        return respostaRuim();
    }
}
/** `true` só para o corpo exato `{"error":"not found"}` do Key. */
function ehNaoEncontradoDoKey(corpo) {
    if (corpo === null || typeof corpo !== "object" || Array.isArray(corpo))
        return false;
    const chaves = Object.keys(corpo);
    return (chaves.length === 1 &&
        chaves[0] === "error" &&
        corpo.error === "not found");
}
//# sourceMappingURL=acesso.js.map