import { chaveDoHistorico } from "./acessos.js";
export { chaveDoHistorico };
export type AlteracaoEntrada = {
    quando?: string | Date;
    email?: string | null;
    nome?: string | null;
    acao: string;
    entidade: string;
    entidadeId?: string | null;
    resumo?: string | null;
    caminho?: string | null;
    dados?: unknown;
};
export type AlteracaoPreparada = {
    quando: string;
    email: string | null;
    nome: string | null;
    acao: string;
    entidade: string;
    entidadeId: string | null;
    resumo: string | null;
    caminho: string | null;
    dados: unknown;
};
export declare function prepararAlteracao(e: AlteracaoEntrada, agora?: Date): AlteracaoPreparada;
export declare function enviarAlteracoesAoKey(o: {
    keyUrl: string;
    /** A da suíte; se o app tiver MARANATA_HISTORICO_KEY, o kit usa a dele. */
    chave: string;
    app: string;
    alteracoes: AlteracaoEntrada[];
    fetch?: typeof fetch;
    /** Orçamento total de tempo do envio, com a nova tentativa. Padrão 25 s. */
    limiteMs?: number;
    /** Só para teste. */
    esperar?: (ms: number) => Promise<void>;
    /** Só para teste. */
    agoraMs?: () => number;
}): Promise<boolean>;
//# sourceMappingURL=alteracoes.d.ts.map