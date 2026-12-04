/** Apps sem concessão própria: abertos a toda conta ativa. */
export declare const APPS_SEM_CONCESSAO: ReadonlySet<string>;
/** De quanto em quanto tempo a concessão é conferida de novo. */
export declare const INTERVALO_CONFERENCIA_MS: number;
export type ResultadoConferencia = "liberado" | "negado" | "indisponivel";
/** Por quanto tempo um `indisponivel` é lembrado antes de tentar o Key de novo. */
export declare const PAUSA_INDISPONIVEL_MS = 60000;
/** Só para teste. */
export declare function limparCacheConferencia(): void;
/** `true` se nunca foi conferido ou se passaram 5 min ou mais. */
export declare function precisaConferir(conferidoEm: number | undefined | null, agora: number): boolean;
export declare function conferirAcessoNoKey(o: {
    keyUrl: string;
    chave: string;
    app: string;
    email: string;
    fetch?: typeof fetch;
    agora?: () => number;
}): Promise<ResultadoConferencia>;
//# sourceMappingURL=acesso.d.ts.map