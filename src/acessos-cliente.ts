// Controle de atividade no navegador do registro de acessos.
//
// Avisa o servidor que a pessoa está usando o app, no máximo uma vez a cada
// INTERVALO_AVISO_MS, e só com a aba visível. Sem heartbeat: apenas uso real
// (interação, navegação, volta à aba) renova o aviso. Acumula as páginas
// visitadas desde o último envio. Roda no navegador, mas não quebra sem
// `navigator`/`screen`/`Intl` (SSR): lê tudo com proteção e devolve `null`.

import { INTERVALO_AVISO_MS, caminhoSeguro } from "./acessos.js";

export type CorpoAtividade = {
  caminho: string | null;
  paginas: { caminho: string; em: string }[];
  idioma: string | null;
  fuso: string | null;
  tela: string | null;
};

function lerIdioma(): string | null {
  try {
    const v = globalThis.navigator?.language;
    return typeof v === "string" && v ? v : null;
  } catch {
    return null;
  }
}

function lerFuso(): string | null {
  try {
    const v = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof v === "string" && v ? v : null;
  } catch {
    return null;
  }
}

function lerTela(): string | null {
  try {
    const t = globalThis.screen;
    return t && t.width > 0 && t.height > 0 ? `${t.width}x${t.height}` : null;
  } catch {
    return null;
  }
}

export function iniciarRegistroAtividade({
  documento,
  janela,
  caminhoAtual,
  enviar,
  agora = Date.now,
}: {
  documento: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;
  janela: Pick<Window, "addEventListener" | "removeEventListener">;
  caminhoAtual: () => string;
  enviar: (corpo: CorpoAtividade) => Promise<unknown>;
  agora?: () => number;
}): { navegar(caminho: string): void; parar(): void } {
  let ultimaTentativa: number | undefined;
  let pendente = false;
  let parado = false;
  let paginas: CorpoAtividade["paginas"] = [];
  let ultimaPagina: string | undefined;

  function atividade() {
    if (parado || documento.visibilityState !== "visible" || pendente) return;
    const instante = agora();
    if (ultimaTentativa !== undefined && instante - ultimaTentativa < INTERVALO_AVISO_MS) return;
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
        const corpo: CorpoAtividade = {
          caminho: caminhoSeguro(caminhoAtual()),
          paginas,
          idioma: lerIdioma(),
          fuso: lerFuso(),
          tela: lerTela(),
        };
        paginas = [];
        return enviar(corpo);
      })
      .catch(() => {})
      .finally(() => {
        pendente = false;
      });
  }

  // Ao sair da página (pagehide, ou aba que fica oculta) as páginas ainda
  // pendentes seguem já, sem esperar o intervalo; sem página pendente nada muda.
  function aoSair() {
    if (parado || paginas.length === 0) return;
    ultimaTentativa = agora();
    const corpo: CorpoAtividade = {
      caminho: caminhoSeguro(caminhoAtual()),
      paginas,
      idioma: lerIdioma(),
      fuso: lerFuso(),
      tela: lerTela(),
    };
    paginas = [];
    try {
      void Promise.resolve(enviar(corpo)).catch(() => {});
    } catch {
      // nunca lança na saída da página
    }
  }

  function aoOcultar() {
    if (documento.visibilityState === "hidden") aoSair();
  }

  function navegar(caminho: string) {
    if (parado) return;
    const seguro = caminhoSeguro(caminho);
    if (seguro !== null && seguro !== ultimaPagina) {
      ultimaPagina = seguro;
      paginas.push({ caminho: seguro, em: new Date(agora()).toISOString() });
    }
    atividade();
  }

  // wheel/touchstart capturam rolagem do usuário; scroll também dispararia
  // por auto-scroll de componentes e marcaria uma pessoa inativa como ativa.
  const eventosDocumento = ["pointerdown", "keydown", "wheel", "touchstart", "visibilitychange"] as const;
  const eventosJanela = ["focus", "pageshow"] as const;
  for (const evento of eventosDocumento) {
    documento.addEventListener(evento, atividade, { passive: true, capture: true });
  }
  for (const evento of eventosJanela) janela.addEventListener(evento, atividade);
  documento.addEventListener("visibilitychange", aoOcultar, { passive: true, capture: true });
  janela.addEventListener("pagehide", aoSair);
  atividade();

  return {
    navegar,
    parar() {
      parado = true;
      for (const evento of eventosDocumento) documento.removeEventListener(evento, atividade, true);
      for (const evento of eventosJanela) janela.removeEventListener(evento, atividade);
      documento.removeEventListener("visibilitychange", aoOcultar, true);
      janela.removeEventListener("pagehide", aoSair);
    },
  };
}
