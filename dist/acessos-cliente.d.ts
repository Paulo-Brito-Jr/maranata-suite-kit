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
    parar(): void;
};
//# sourceMappingURL=acessos-cliente.d.ts.map