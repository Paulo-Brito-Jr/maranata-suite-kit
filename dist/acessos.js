// Registro de acessos da Suite Maranata — regra pura e comum a todos os apps.
//
// Um "acesso" é uma VISITA: uma pessoa usando um app, com janela de 30 min de
// inatividade. Este módulo só decide e normaliza (visita nova ou estendida,
// aparelho, local, caminho sem dado pessoal, quem pode ver) e envia a visita ao
// central. Não toca em banco nem em cookie: quem grava é o app dono do registro.
/** Inatividade que fecha uma visita: 30 min sem interação abre outra. */
export const JANELA_VISITA_MS = 30 * 60 * 1000;
/** De quanto em quanto tempo o navegador avisa que a visita segue viva. */
export const INTERVALO_AVISO_MS = 5 * 60 * 1000;
/** Por quantos dias o central guarda as visitas. */
export const RETENCAO_DIAS = 365;
/** Por quantos dias o central guarda os cliques (visitas seguem com RETENCAO_DIAS). */
export const RETENCAO_CLIQUES_DIAS = 180;
/** Tipos de clique aceitos no corpo e no central. */
export const TIPOS_CLIQUE = ["botao", "link", "aba", "menu"];
/** Máximo de cliques em um aviso (a fila do navegador também é de 200). */
export const MAX_CLIQUES_AVISO = 200;
/** Tamanho máximo do rótulo de um clique. */
export const MAX_ROTULO_CLIQUE = 60;
/** Tamanho máximo do papel em `agindoComo`. */
export const MAX_PAPEL_AGINDO_COMO = 40;
/** Estende a visita aberta se a última atividade foi há menos de 30 min. */
export function decidirVisita(ultimaAtividade, agora) {
    if (!ultimaAtividade)
        return "abrir";
    const parado = agora.getTime() - ultimaAtividade.getTime();
    return parado < JANELA_VISITA_MS ? "estender" : "abrir";
}
function sistema(ua) {
    if (/iPhone/.test(ua))
        return "iPhone";
    if (/iPad/.test(ua))
        return "iPad";
    if (/Android/.test(ua))
        return "Android";
    if (/Windows/.test(ua))
        return "Windows";
    if (/Macintosh|Mac OS X/.test(ua))
        return "Mac";
    if (/CrOS/.test(ua))
        return "ChromeOS";
    if (/Linux/.test(ua))
        return "Linux";
    return null;
}
// A ordem importa: navegadores derivados do Chrome trazem "Chrome/" também.
const NAVEGADORES = [
    ["Samsung", /SamsungBrowser\/(\d+)/],
    ["Edge", /Edg(?:e|A|iOS)?\/(\d+)/],
    ["Opera", /OPR\/(\d+)/],
    ["Firefox", /(?:Firefox|FxiOS)\/(\d+)/],
    ["Chrome", /(?:CriOS|Chrome)\/(\d+)/],
    ["Safari", /Version\/(\d+)[^]*Safari\//],
];
function navegador(ua) {
    for (const [nome, re] of NAVEGADORES) {
        const m = re.exec(ua);
        if (m)
            return `${nome} ${m[1]}`;
    }
    return null;
}
/** "Android · Chrome 158": sistema e navegador legíveis, sem o user-agent cru. */
export function resumirAparelho(userAgent) {
    if (!userAgent)
        return "desconhecido";
    const so = sistema(userAgent);
    const nav = navegador(userAgent);
    if (so && nav)
        return `${so} · ${nav}`;
    return so ?? nav ?? "desconhecido";
}
function decodificar(valor) {
    if (!valor)
        return null;
    try {
        return decodeURIComponent(valor);
    }
    catch {
        return null;
    }
}
/** Local aproximado que a Vercel já coloca nos cabeçalhos da requisição. */
export function localDaVercel(h) {
    return {
        pais: h.get("x-vercel-ip-country") || null,
        estado: h.get("x-vercel-ip-country-region") || null,
        cidade: decodificar(h.get("x-vercel-ip-city")),
    };
}
/** IP do cliente: o primeiro de `x-forwarded-for`. */
export function ipDaRequisicao(h) {
    const primeiro = h.get("x-forwarded-for")?.split(",")[0]?.trim();
    return primeiro || null;
}
/**
 * Só o caminho, sem query nem hash (podem carregar token ou dado pessoal).
 * `null` para `/api/*` e para entrada que não é caminho nem URL válida.
 */
export function caminhoSeguro(urlOuCaminho) {
    if (!urlOuCaminho)
        return null;
    let caminho;
    if (urlOuCaminho.startsWith("/")) {
        caminho = urlOuCaminho.split(/[?#]/)[0] ?? "";
    }
    else {
        try {
            caminho = new URL(urlOuCaminho).pathname;
        }
        catch {
            return null;
        }
    }
    if (!caminho.startsWith("/"))
        return null;
    if (caminho === "/api" || caminho.startsWith("/api/"))
        return null;
    return caminho;
}
/**
 * Valida e normaliza a lista de cliques de um aviso. Item inválido (tipo fora
 * da lista, rótulo vazio, tela sem caminho seguro, hora ilegível) é descartado
 * sem derrubar o resto. Fica com os MAX_CLIQUES_AVISO mais recentes. Nunca lança.
 */
export function normalizarCliques(entrada) {
    if (!Array.isArray(entrada))
        return [];
    const saida = [];
    for (const item of entrada) {
        if (!item || typeof item !== "object")
            continue;
        const c = item;
        if (typeof c.rotulo !== "string" || typeof c.tipo !== "string")
            continue;
        if (!TIPOS_CLIQUE.includes(c.tipo))
            continue;
        const rotulo = c.rotulo.replace(/\s+/g, " ").trim().slice(0, MAX_ROTULO_CLIQUE);
        if (!rotulo)
            continue;
        const tela = typeof c.tela === "string" ? caminhoSeguro(c.tela) : null;
        if (!tela)
            continue;
        const em = typeof c.em === "string" ? new Date(c.em) : null;
        if (!em || Number.isNaN(em.getTime()))
            continue;
        saida.push({ rotulo, tipo: c.tipo, tela: tela.slice(0, 500), em: em.toISOString() });
    }
    return saida.slice(-MAX_CLIQUES_AVISO);
}
/**
 * Deixa passar só o rótulo de um papel ("PASTOR", "Líder de célula"). Devolve
 * `null` para o que não é `{ papel }`, vazio, longo demais ou com cara de dado
 * pessoal (e-mail, número de telefone ou de documento). Qualquer outro campo do
 * objeto (e-mail, igreja, id) é descartado. Nunca lança.
 */
export function normalizarAgindoComo(entrada) {
    if (!entrada || typeof entrada !== "object")
        return null;
    const bruto = entrada.papel;
    if (typeof bruto !== "string")
        return null;
    const papel = bruto.replace(/\s+/g, " ").trim();
    if (!papel || papel.length > MAX_PAPEL_AGINDO_COMO)
        return null;
    if (!/^[\p{L}\p{M}\p{N} _\-./()·]+$/u.test(papel))
        return null;
    if ((papel.match(/\p{N}/gu)?.length ?? 0) > 4)
        return null;
    return { papel };
}
/** Domínio de onde a pessoa veio; `null` se vazio, inválido ou o próprio host. */
export function dominioDeOrigem(referer, hostAtual) {
    if (!referer)
        return null;
    try {
        const host = new URL(referer).hostname.toLowerCase();
        if (!host || host === hostAtual.toLowerCase())
            return null;
        return host;
    }
    catch {
        return null;
    }
}
/** `lista` é a variável de ambiente com e-mails separados por vírgula. */
export function podeVerAcessos(email, lista) {
    if (!email || !lista)
        return false;
    const alvo = email.trim().toLowerCase();
    if (!alvo)
        return false;
    return lista
        .split(",")
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
        .includes(alvo);
}
/**
 * Chave com que o app grava histórico no Key: a `MARANATA_HISTORICO_KEY` do app
 * (aparada), se houver; senão `padrao` (a chave da suíte). Seguro sem `process`
 * (edge/navegador): devolve `padrao`. Nunca lança.
 */
export function chaveDoHistorico(padrao) {
    try {
        const proc = globalThis
            .process;
        const propria = proc?.env?.["MARANATA_HISTORICO_KEY"];
        if (typeof propria === "string") {
            const aparada = propria.trim();
            if (aparada)
                return aparada;
        }
    }
    catch {
        // ambiente sem env legível: cai no padrão
    }
    return padrao;
}
function visitaParaEnvio({ agindoComo, ...visita }) {
    const papel = normalizarAgindoComo(agindoComo);
    return papel ? { ...visita, agindoComo: papel } : visita;
}
/** Envia a visita ao central. Nunca lança: devolve `false` em qualquer falha. */
export async function enviarVisitaCentral(opts) {
    const controle = new AbortController();
    const timer = setTimeout(() => controle.abort(), opts.timeoutMs ?? 3000);
    try {
        const f = opts.fetchImpl ?? fetch;
        const resp = await f(`${opts.url.replace(/\/+$/, "")}/api/acessos`, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${chaveDoHistorico(opts.chave)}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(visitaParaEnvio(opts.visita)),
            signal: controle.signal,
        });
        return resp.ok;
    }
    catch {
        return false;
    }
    finally {
        clearTimeout(timer);
    }
}
/**
 * Encaminha ao Key a atividade de uma pessoa (login e páginas visitadas).
 * Monta ip, local, aparelho e origem a partir dos cabeçalhos. Nunca lança:
 * devolve `false` em qualquer falha.
 */
export async function encaminharAtividadeAoKey(o) {
    try {
        const h = o.cabecalhos;
        const ua = h.get("user-agent");
        const host = (h.get("host") ?? "").split(":")[0] ?? "";
        const paginas = [];
        for (const p of o.corpo.paginas ?? []) {
            const c = caminhoSeguro(p.caminho);
            if (c)
                paginas.push({ caminho: c, em: p.em });
            if (paginas.length >= 50)
                break;
        }
        const nome = o.pessoa.nome ?? null;
        const cliques = normalizarCliques(o.corpo.cliques);
        const agindoComo = normalizarAgindoComo(o.corpo.agindoComo);
        const payload = {
            app: o.app,
            email: o.pessoa.email.trim().toLowerCase().slice(0, 254),
            nome: nome === null ? null : nome.slice(0, 200),
            login: o.corpo.login === true,
            metodo: o.corpo.metodo?.slice(0, 40) ?? null,
            caminho: o.corpo.caminho ? caminhoSeguro(o.corpo.caminho) : null,
            paginas,
            ...(cliques.length > 0 ? { cliques } : {}),
            ...(agindoComo ? { agindoComo } : {}),
            tela: o.corpo.tela?.slice(0, 20) ?? null,
            fuso: o.corpo.fuso?.slice(0, 60) ?? null,
            idioma: o.corpo.idioma?.slice(0, 20) ?? null,
            ip: ipDaRequisicao(h),
            userAgent: ua ? ua.slice(0, 500) : null,
            aparelho: resumirAparelho(ua),
            ...localDaVercel(h),
            origemExterna: dominioDeOrigem(h.get("referer"), host),
        };
        const f = o.fetch ?? fetch;
        const resp = await f(`${o.keyUrl.replace(/\/+$/, "")}/api/acessos/atividade`, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${chaveDoHistorico(o.chave)}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(10_000),
        });
        return resp.ok;
    }
    catch {
        return false;
    }
}
//# sourceMappingURL=acessos.js.map