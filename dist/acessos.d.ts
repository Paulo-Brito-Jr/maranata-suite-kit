/** Inatividade que fecha uma visita: 30 min sem interação abre outra. */
export declare const JANELA_VISITA_MS: number;
/** De quanto em quanto tempo o navegador avisa que a visita segue viva. */
export declare const INTERVALO_AVISO_MS: number;
/** Por quantos dias o central guarda as visitas. */
export declare const RETENCAO_DIAS = 365;
/** Por quantos dias o central guarda os cliques (visitas seguem com RETENCAO_DIAS). */
export declare const RETENCAO_CLIQUES_DIAS = 180;
/** Tipos de clique aceitos no corpo e no central. */
export declare const TIPOS_CLIQUE: readonly ["botao", "link", "aba", "menu"];
export type TipoClique = (typeof TIPOS_CLIQUE)[number];
/** Máximo de cliques em um aviso (a fila do navegador também é de 200). */
export declare const MAX_CLIQUES_AVISO = 200;
/** Tamanho máximo do rótulo de um clique. */
export declare const MAX_ROTULO_CLIQUE = 60;
/** Um clique em botão, link, aba ou item de menu: rótulo de interface, nunca conteúdo digitado. */
export type CliqueRegistrado = {
    rotulo: string;
    tipo: TipoClique;
    /** Caminho da tela (sem query nem hash). */
    tela: string;
    /** Instante do clique, ISO 8601. */
    em: string;
};
/** Tamanho máximo do papel em `agindoComo`. */
export declare const MAX_PAPEL_AGINDO_COMO = 40;
/** Visita feita sob "Ver como": só o papel visto, nunca quem é a pessoa vista. */
export type AgindoComo = {
    papel: string;
};
export type PaginaVisita = {
    caminho: string;
    /** Instante da visita à página, ISO 8601. */
    em: string;
};
export type VisitaAcesso = {
    app: string;
    visitaId: string;
    pessoaId: string;
    idIdentidade: string | null;
    email: string | null;
    nome: string | null;
    inicio: string;
    fim: string;
    interacoes: number;
    login: boolean;
    metodo: string | null;
    aparelho: string;
    userAgent: string | null;
    ip: string | null;
    pais: string | null;
    estado: string | null;
    cidade: string | null;
    idioma: string | null;
    fuso: string | null;
    tela: string | null;
    primeiraPagina: string | null;
    origemExterna: string | null;
    paginas: PaginaVisita[];
    /** Cliques desta visita (opcional; só os novos desde o último envio). */
    cliques?: CliqueRegistrado[];
    /**
     * Papel visto sob "Ver como" (opcional). A pessoa da visita segue sendo o ator
     * real; sem "Ver como", omita ou mande `null`.
     */
    agindoComo?: AgindoComo | null;
    origem: "registro" | "estimado";
};
type Cabecalhos = {
    get(nome: string): string | null;
};
/** Estende a visita aberta se a última atividade foi há menos de 30 min. */
export declare function decidirVisita(ultimaAtividade: Date | null, agora: Date): "estender" | "abrir";
/** "Android · Chrome 158": sistema e navegador legíveis, sem o user-agent cru. */
export declare function resumirAparelho(userAgent: string | null): string;
/** Local aproximado que a Vercel já coloca nos cabeçalhos da requisição. */
export declare function localDaVercel(h: Cabecalhos): {
    pais: string | null;
    estado: string | null;
    cidade: string | null;
};
/** IP do cliente: o primeiro de `x-forwarded-for`. */
export declare function ipDaRequisicao(h: Cabecalhos): string | null;
/**
 * Só o caminho, sem query nem hash (podem carregar token ou dado pessoal).
 * `null` para `/api/*` e para entrada que não é caminho nem URL válida.
 */
export declare function caminhoSeguro(urlOuCaminho: string): string | null;
/**
 * Valida e normaliza a lista de cliques de um aviso. Item inválido (tipo fora
 * da lista, rótulo vazio, tela sem caminho seguro, hora ilegível) é descartado
 * sem derrubar o resto. Fica com os MAX_CLIQUES_AVISO mais recentes. Nunca lança.
 */
export declare function normalizarCliques(entrada: unknown): CliqueRegistrado[];
/**
 * Deixa passar só o rótulo de um papel ("PASTOR", "Líder de célula"). Devolve
 * `null` para o que não é `{ papel }`, vazio, longo demais ou com cara de dado
 * pessoal (e-mail, número de telefone ou de documento). Qualquer outro campo do
 * objeto (e-mail, igreja, id) é descartado. Nunca lança.
 */
export declare function normalizarAgindoComo(entrada: unknown): AgindoComo | null;
/** Domínio de onde a pessoa veio; `null` se vazio, inválido ou o próprio host. */
export declare function dominioDeOrigem(referer: string | null, hostAtual: string): string | null;
/** `lista` é a variável de ambiente com e-mails separados por vírgula. */
export declare function podeVerAcessos(email: string | null | undefined, lista: string | undefined): boolean;
/**
 * Chave com que o app grava histórico no Key: a `MARANATA_HISTORICO_KEY` do app
 * (aparada), se houver; senão `padrao` (a chave da suíte). Seguro sem `process`
 * (edge/navegador): devolve `padrao`. Nunca lança.
 */
export declare function chaveDoHistorico(padrao: string): string;
/** Envia a visita ao central. Nunca lança: devolve `false` em qualquer falha. */
export declare function enviarVisitaCentral(opts: {
    url: string;
    /** A da suíte; se o app tiver MARANATA_HISTORICO_KEY, o kit usa a dele. */
    chave: string;
    visita: VisitaAcesso;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
}): Promise<boolean>;
/**
 * Encaminha ao Key a atividade de uma pessoa (login e páginas visitadas).
 * Monta ip, local, aparelho e origem a partir dos cabeçalhos. Nunca lança:
 * devolve `false` em qualquer falha.
 */
export declare function encaminharAtividadeAoKey(o: {
    keyUrl: string;
    /** A da suíte; se o app tiver MARANATA_HISTORICO_KEY, o kit usa a dele. */
    chave: string;
    app: string;
    cabecalhos: Cabecalhos;
    pessoa: {
        email: string;
        nome?: string | null;
    };
    corpo: {
        login?: boolean;
        metodo?: string | null;
        caminho?: string | null;
        paginas?: {
            caminho: string;
            em: string;
        }[];
        /** Cliques do navegador (só rótulo de interface); normalizados aqui. */
        cliques?: unknown;
        tela?: string | null;
        fuso?: string | null;
        idioma?: string | null;
        /**
         * Papel visto sob "Ver como". Preencha no servidor do app, a partir do
         * estado dele; `pessoa` continua sendo o ator real.
         */
        agindoComo?: AgindoComo | null;
    };
    fetch?: typeof fetch;
}): Promise<boolean>;
export {};
//# sourceMappingURL=acessos.d.ts.map