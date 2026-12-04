export type CorpoAtividade = {
    caminho: string | null;
    paginas: {
        caminho: string;
        em: string;
    }[];
    idioma: string | null;
    fuso: string | null;
    tela: string | null;
};
export declare function iniciarRegistroAtividade({ documento, janela, caminhoAtual, enviar, agora, }: {
    documento: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;
    janela: Pick<Window, "addEventListener" | "removeEventListener">;
    caminhoAtual: () => string;
    enviar: (corpo: CorpoAtividade) => Promise<unknown>;
    agora?: () => number;
}): {
    navegar(caminho: string): void;
    parar(): void;
};
//# sourceMappingURL=acessos-cliente.d.ts.map