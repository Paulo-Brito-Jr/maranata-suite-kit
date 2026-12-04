// Histórico de alterações da Suite Maranata — normaliza e envia ao Key.
// Nunca lança: `enviarAlteracoesAoKey` devolve `false` em qualquer falha.

import { caminhoSeguro } from "./acessos.js";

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

const SENSIVEL = /senha|password|token|secret|segredo|chave|hash|otp|pin/i;
const LIMITE_DADOS_BYTES = 8 * 1024;
const LOTE = 50;

function limpar(valor: unknown, caminho: WeakSet<object> = new WeakSet()): unknown {
  if (valor && typeof valor === "object" && !(valor instanceof Date)) {
    if (caminho.has(valor)) return undefined; // referência circular: descarta
    caminho.add(valor);
    let saida: unknown;
    if (Array.isArray(valor)) {
      saida = valor.map((v) => limpar(v, caminho));
    } else {
      const obj: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
        if (SENSIVEL.test(k)) continue;
        const l = limpar(v, caminho);
        if (l !== undefined) obj[k] = l;
      }
      saida = obj;
    }
    caminho.delete(valor);
    return saida;
  }
  return valor;
}

function cortar(s: string | null | undefined, max: number): string | null {
  if (s === null || s === undefined) return null;
  return s.slice(0, max);
}

export function prepararAlteracao(
  e: AlteracaoEntrada,
  agora: Date = new Date(),
): AlteracaoPreparada {
  const q = e.quando ? new Date(e.quando) : agora;
  const quando = (Number.isNaN(q.getTime()) ? agora : q).toISOString();
  let dados: unknown = null;
  if (e.dados !== undefined && e.dados !== null) {
    try {
      dados = limpar(e.dados);
      const json = JSON.stringify(dados);
      const bytes = json === undefined ? 0 : new TextEncoder().encode(json).length;
      if (bytes > LIMITE_DADOS_BYTES) dados = { cortado: true };
    } catch {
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

export async function enviarAlteracoesAoKey(o: {
  keyUrl: string;
  chave: string;
  app: string;
  alteracoes: AlteracaoEntrada[];
  fetch?: typeof fetch;
}): Promise<boolean> {
  try {
    const f = o.fetch ?? fetch;
    const url = `${o.keyUrl.replace(/\/+$/, "")}/api/alteracoes`;
    const preparadas: AlteracaoPreparada[] = [];
    for (const a of o.alteracoes) {
      try {
        if (!a.acao?.trim() || !a.entidade?.trim()) continue;
        preparadas.push(prepararAlteracao(a));
      } catch {
        // item ruim não derruba o lote
      }
    }
    let tudoOk = true;
    for (let i = 0; i < preparadas.length; i += LOTE) {
      const resp = await f(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${o.chave}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ app: o.app, alteracoes: preparadas.slice(i, i + LOTE) }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!resp.ok) tudoOk = false;
    }
    return tudoOk;
  } catch {
    return false;
  }
}
