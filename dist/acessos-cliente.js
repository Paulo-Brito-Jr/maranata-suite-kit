// Controle de atividade no navegador do registro de acessos.
//
// Avisa o servidor que a pessoa está usando o app, no máximo uma vez a cada
// INTERVALO_AVISO_MS, e só com a aba visível. Sem heartbeat: apenas uso real
// (interação, navegação, volta à aba) renova o aviso. Acumula as páginas
// visitadas desde o último envio. Roda no navegador, mas não quebra sem
// `navigator`/`screen`/`Intl` (SSR): lê tudo com proteção e devolve `null`.
import { INTERVALO_AVISO_MS, MAX_CLIQUES_AVISO, MAX_ROTULO_CLIQUE, caminhoSeguro, } from "./acessos.js";
function lerIdioma() {
    try {
        const v = globalThis.navigator?.language;
        return typeof v === "string" && v ? v : null;
    }
    catch {
        return null;
    }
}
function lerFuso() {
    try {
        const v = new Intl.DateTimeFormat().resolvedOptions().timeZone;
        return typeof v === "string" && v ? v : null;
    }
    catch {
        return null;
    }
}
function lerTela() {
    try {
        const t = globalThis.screen;
        return t && t.width > 0 && t.height > 0 ? `${t.width}x${t.height}` : null;
    }
    catch {
        return null;
    }
}
// Elementos que contam como clique. Só rótulo de interface é guardado.
const ALVOS_CLIQUE = 'button, a[href], [role="button"], [role="tab"], [role="menuitem"], summary, [data-registro]';
// Nunca capturados, nem o que estiver dentro deles.
const PROIBIDOS_CLIQUE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [data-registro-off]';
function limparRotulo(v) {
    return typeof v === "string"
        ? v.replace(/\s+/g, " ").trim().slice(0, MAX_ROTULO_CLIQUE)
        : "";
}
function tipoDoClique(el) {
    const papel = el.getAttribute?.("role");
    if (papel === "tab")
        return "aba";
    if (papel === "menuitem")
        return "menu";
    if (papel === "button")
        return "botao";
    const tag = (el.tagName ?? "").toLowerCase();
    if (tag === "a")
        return "link";
    return "botao";
}
function rotuloDoClique(el) {
    const registro = limparRotulo(el.getAttribute?.("data-registro"));
    if (registro)
        return registro;
    const aria = limparRotulo(el.getAttribute?.("aria-label"));
    if (aria)
        return aria;
    const texto = limparRotulo(el.innerText ?? el.textContent);
    if (texto)
        return texto;
    const href = el.getAttribute?.("href");
    const caminho = typeof href === "string" ? caminhoSeguro(href) : null;
    return caminho ? limparRotulo(caminho) : "";
}
function lerSendBeacon(url, dados) {
    const nav = globalThis.navigator;
    return typeof nav?.sendBeacon === "function" ? nav.sendBeacon(url, dados) : false;
}
export function iniciarRegistroAtividade({ documento, janela, caminhoAtual, enviar, agora = Date.now, cliques: registrarCliques = false, urlBeacon, sendBeacon = lerSendBeacon, }) {
    let ultimaTentativa;
    let pendente = false;
    let parado = false;
    let paginas = [];
    let ultimaPagina;
    let fila = [];
    function montarCorpo() {
        const corpo = {
            caminho: caminhoSeguro(caminhoAtual()),
            paginas,
            idioma: lerIdioma(),
            fuso: lerFuso(),
            tela: lerTela(),
        };
        paginas = [];
        if (registrarCliques && fila.length > 0) {
            corpo.cliques = fila;
            fila = [];
        }
        return corpo;
    }
    function aoClicar(evento) {
        if (parado)
            return;
        try {
            const alvo = evento.target;
            if (!alvo || typeof alvo.closest !== "function")
                return;
            if (alvo.closest(PROIBIDOS_CLIQUE))
                return;
            const el = alvo.closest(ALVOS_CLIQUE);
            if (!el)
                return;
            const rotulo = rotuloDoClique(el);
            const tela = caminhoSeguro(caminhoAtual());
            if (!rotulo || !tela)
                return;
            fila.push({ rotulo, tipo: tipoDoClique(el), tela, em: new Date(agora()).toISOString() });
            if (fila.length > MAX_CLIQUES_AVISO)
                fila = fila.slice(-MAX_CLIQUES_AVISO);
        }
        catch {
            // clique nunca quebra a página
        }
    }
    function atividade() {
        if (parado || documento.visibilityState !== "visible" || pendente)
            return;
        const instante = agora();
        if (ultimaTentativa !== undefined && instante - ultimaTentativa < INTERVALO_AVISO_MS)
            return;
        ultimaTentativa = instante;
        pendente = true;
        // Reserva antes de chamar a rede: inputs rápidos não enfileiram requests.
        // Falha não gera nova tentativa; só um novo evento tenta de novo.
        void Promise.resolve()
            .then(() => {
            if (parado || documento.visibilityState !== "visible") {
                ultimaTentativa = undefined;
                return;
            }
            return enviar(montarCorpo());
        })
            .catch(() => { })
            .finally(() => {
            pendente = false;
        });
    }
    // Ao sair da página (pagehide, ou aba que fica oculta) as páginas ainda
    // pendentes seguem já, sem esperar o intervalo; sem página pendente nada muda.
    function aoSair() {
        if (parado || (paginas.length === 0 && !(registrarCliques && fila.length > 0)))
            return;
        ultimaTentativa = agora();
        const corpo = montarCorpo();
        try {
            if (urlBeacon && typeof sendBeacon === "function") {
                const blob = new Blob([JSON.stringify(corpo)], { type: "application/json" });
                if (sendBeacon(urlBeacon, blob))
                    return;
            }
        }
        catch {
            // beacon indisponível ou recusado: cai no envio normal
        }
        try {
            void Promise.resolve(enviar(corpo)).catch(() => { });
        }
        catch {
            // nunca lança na saída da página
        }
    }
    function aoOcultar() {
        if (documento.visibilityState === "hidden")
            aoSair();
    }
    function anotarPagina(caminho) {
        const seguro = caminhoSeguro(caminho);
        if (seguro === null || seguro === ultimaPagina)
            return;
        ultimaPagina = seguro;
        paginas.push({ caminho: seguro, em: new Date(agora()).toISOString() });
    }
    function navegar(caminho) {
        if (parado)
            return;
        anotarPagina(caminho);
        atividade();
    }
    function escoar() {
        if (parado)
            return;
        aoSair();
        ultimaTentativa = agora(); // a página abaixo é da próxima fila: não sai antes de a troca terminar
        ultimaPagina = undefined;
        anotarPagina(caminhoAtual());
    }
    // wheel/touchstart capturam rolagem do usuário; scroll também dispararia
    // por auto-scroll de componentes e marcaria uma pessoa inativa como ativa.
    const eventosDocumento = ["pointerdown", "keydown", "wheel", "touchstart", "visibilitychange"];
    const eventosJanela = ["focus", "pageshow"];
    for (const evento of eventosDocumento) {
        documento.addEventListener(evento, atividade, { passive: true, capture: true });
    }
    for (const evento of eventosJanela)
        janela.addEventListener(evento, atividade);
    documento.addEventListener("visibilitychange", aoOcultar, { passive: true, capture: true });
    if (registrarCliques)
        documento.addEventListener("click", aoClicar, { passive: true, capture: true });
    janela.addEventListener("pagehide", aoSair);
    atividade();
    return {
        navegar,
        escoar,
        parar() {
            parado = true;
            for (const evento of eventosDocumento)
                documento.removeEventListener(evento, atividade, true);
            for (const evento of eventosJanela)
                janela.removeEventListener(evento, atividade);
            documento.removeEventListener("visibilitychange", aoOcultar, true);
            if (registrarCliques)
                documento.removeEventListener("click", aoClicar, true);
            janela.removeEventListener("pagehide", aoSair);
        },
    };
}
//# sourceMappingURL=acessos-cliente.js.map