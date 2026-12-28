import { type CliqueRegistrado } from "./acessos.js";
export type CorpoAtividade = {
    caminho: string | null;
    paginas: {
        caminho: string;
        em: string;
    }[];
    /** Só vai quando `cliques: true` e houver cliques desde o último envio. */
    cliques?: CliqueRegistrado[];
    idioma: string | null;
    fuso: string | null;
    tela: string | null;
};
export declare function iniciarRegistroAtividade({ documento, janela, caminhoAtual, enviar, agora, cliques: registrarCliques, urlBeacon, sendBeacon, }: {
    documento: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;
    janela: Pick<Window, "addEventListener" | "removeEventListener">;
    caminhoAtual: () => string;
    enviar: (corpo: CorpoAtividade) => Promise<unknown>;
    agora?: () => number;
    /** Liga a captura de cliques (botão, link, aba, menu). Padrão: desligado. */
    cliques?: boolean;
    /** Rota do próprio app (mesma origem) que recebe a fila quando a aba é ocultada. */
    urlBeacon?: string;
    /** Injetável para testes; padrão: `navigator.sendBeacon`. */
    sendBeacon?: (url: string, dados: Blob) => boolean;
}): {
    navegar(caminho: string): void;
    /**
     * Manda já o que está na fila, sem esperar o intervalo, e abre a fila seguinte com a página atual. Chame antes de
     * trocar algo que o servidor lê na hora do envio (entrar e sair do "Ver como"): sem isso, páginas de antes e de depois
     * da troca vão no mesmo aviso, e a troca feita sem mudar de tela não deixa página nenhuma.
     */
    escoar(): void;
    parar(): void;
};
//# sourceMappingURL=acessos-cliente.d.ts.map