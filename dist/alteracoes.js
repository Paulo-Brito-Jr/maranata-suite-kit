// Histórico de alterações da Suite Maranata — normaliza e envia ao Key.
// Nunca lança: `enviarAlteracoesAoKey` devolve `false` em qualquer falha.
//
// Com o Key fora, o envio faz UMA nova tentativa dos lotes que falharam (erro
// de rede antes da resposta, 429 ou 5xx), depois de uma espera curta (até 2 s), e
// nenhuma se o disjuntor do `keyUrl` estiver aberto ou se não couber no orçamento
// de tempo (`limiteMs`, padrão 25 s, para caber no after()). TIMEOUT NÃO repete:
// o Key grava o lote de uma vez (createMany atômico) e pode ter gravado depois
// que o kit desistiu, então repetir duplicaria a alteração. O lote que estourou
// o tempo e os seguintes ficam sem nova tentativa e a função devolve `false`.
// Sem fila persistente.
import { keyEmPausa } from "./acesso.js";
import { caminhoSeguro, chaveDoHistorico } from "./acessos.js";
export { chaveDoHistorico };
const SENSIVEL = /senha|password|token|secret|segredo|chave|hash|otp|pin/i;
const LIMITE_DADOS_BYTES = 8 * 1024;
const LOTE = 50;
function limpar(valor, caminho = new WeakSet()) {
    if (valor && typeof valor === "object" && !(valor instanceof Date)) {
        if (caminho.has(valor))
            return undefined; // referência circular: descarta
        caminho.add(valor);
        let saida;
        if (Array.isArray(valor)) {
            saida = valor.map((v) => limpar(v, caminho));
        }
        else {
            const obj = {};
            for (const [k, v] of Object.entries(valor)) {
                if (SENSIVEL.test(k))
                    continue;
                const l = limpar(v, caminho);
                if (l !== undefined)
                    obj[k] = l;
            }
            saida = obj;
        }
        caminho.delete(valor);
        return saida;
    }
    return valor;
}
function cortar(s, max) {
    if (s === null || s === undefined)
        return null;
    return s.slice(0, max);
}
export function prepararAlteracao(e, agora = new Date()) {
    const q = e.quando ? new Date(e.quando) : agora;
    const quando = (Number.isNaN(q.getTime()) ? agora : q).toISOString();
    let dados = null;
    if (e.dados !== undefined && e.dados !== null) {
        try {
            dados = limpar(e.dados);
            const json = JSON.stringify(dados);
            const bytes = json === undefined ? 0 : new TextEncoder().encode(json).length;
            if (bytes > LIMITE_DADOS_BYTES)
                dados = { cortado: true };
        }
        catch {
            dados = { cortado: true };
        }
    }
    return {
        quando,
        email: e.email ? e.email.trim().toLowerCase().slice(0, 254) : null,
        nome: cortar(e.nome, 200),
        acao: e.acao.slice(0, 80),
        entidade: e.entidade.slice(0, 80),
        entidadeId: cortar(e.entidadeId, 120),
        resumo: cortar(e.resumo, 300),
        caminho: e.caminho ? caminhoSeguro(e.caminho) : null,
        dados,
    };
}
/** Espera da nova tentativa: curta, no máximo 2 s. */
const ESPERA_RETRY_MS = 1500;
const TIMEOUT_ENVIO_MS = 10_000;
const LIMITE_PADRAO_MS = 25_000;
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
/** Falha que vale uma nova tentativa: 429 e 5xx (rede/timeout vêm como exceção). */
/** Timeout do `AbortSignal.timeout` (ou abort): o resultado no Key é incerto. */
function ehTimeout(e) {
    const nome = e?.name;
    return nome === "TimeoutError" || nome === "AbortError";
}
function transitorio(status) {
    return status === 429 || status >= 500;
}
export async function enviarAlteracoesAoKey(o) {
    try {
        const f = o.fetch ?? fetch;
        const keyUrl = o.keyUrl.replace(/\/+$/, "");
        const url = `${keyUrl}/api/alteracoes`;
        const relogio = o.agoraMs ?? Date.now;
        const inicio = relogio();
        const limite = o.limiteMs ?? LIMITE_PADRAO_MS;
        const preparadas = [];
        for (const a of o.alteracoes) {
            try {
                if (!a.acao?.trim() || !a.entidade?.trim())
                    continue;
                preparadas.push(prepararAlteracao(a));
            }
            catch {
                // item ruim não derruba o lote
            }
        }
        const lotes = [];
        for (let i = 0; i < preparadas.length; i += LOTE)
            lotes.push(preparadas.slice(i, i + LOTE));
        /** Envia os lotes; devolve os que falharam de forma transitória e se houve falha definitiva. */
        const enviar = async (alvo) => {
            const falhos = [];
            let definitiva = false;
            let incerta = false;
            for (let i = 0; i < alvo.length; i++) {
                const restante = limite - (relogio() - inicio);
                if (restante <= 0) {
                    falhos.push(...alvo.slice(i));
                    break;
                }
                try {
                    const resp = await f(url, {
                        method: "POST",
                        headers: {
                            Authorization: `Bearer ${chaveDoHistorico(o.chave)}`,
                            "Content-Type": "application/json",
                        },
                        body: JSON.stringify({ app: o.app, alteracoes: alvo[i] }),
                        signal: AbortSignal.timeout(Math.min(TIMEOUT_ENVIO_MS, restante)),
                    });
                    if (!resp.ok) {
                        if (transitorio(resp.status))
                            falhos.push(alvo[i]);
                        else
                            definitiva = true;
                    }
                }
                catch (e) {
                    if (ehTimeout(e)) {
                        // resultado incerto: este lote e os seguintes não repetem
                        incerta = true;
                    }
                    else {
                        // rede antes da resposta: este lote e os seguintes podem repetir
                        falhos.push(...alvo.slice(i));
                    }
                    break;
                }
            }
            return { falhos, definitiva, incerta };
        };
        const primeira = await enviar(lotes);
        if (primeira.falhos.length === 0)
            return !primeira.definitiva && !primeira.incerta;
        if (keyEmPausa(keyUrl, relogio()))
            return false;
        const espera = ESPERA_RETRY_MS;
        // precisa caber: espera + ao menos 1 s para tentar, dentro do orçamento
        if (limite - (relogio() - inicio) < espera + 1000)
            return false;
        await (o.esperar ?? dormir)(espera);
        const segunda = await enviar(primeira.falhos);
        return (segunda.falhos.length === 0 &&
            !primeira.definitiva &&
            !primeira.incerta &&
            !segunda.definitiva &&
            !segunda.incerta);
    }
    catch {
        return false;
    }
}
//# sourceMappingURL=alteracoes.js.map