// Testes de `alteracoes` e de `encaminharAtividadeAoKey` — rodam contra dist/.
import assert from "node:assert/strict";
import { test } from "node:test";

import { conferirAcessoNoKey, limparCacheConferencia } from "@paulo-brito-jr/maranata-suite-kit/acesso";
import { encaminharAtividadeAoKey } from "@paulo-brito-jr/maranata-suite-kit/acessos";
import { chaveDoHistorico as chaveDoHistoricoAlt, enviarAlteracoesAoKey, prepararAlteracao } from "@paulo-brito-jr/maranata-suite-kit/alteracoes";

const agora = new Date("2026-12-04T15:00:00Z");
const cab = (obj) => ({ get: (n) => (n in obj ? obj[n] : null) });

test("prepararAlteracao remove chaves sensíveis em objetos e arrays", () => {
  const p = prepararAlteracao(
    { acao: "a", entidade: "e", dados: { usuario: { senha: "x", nome: "a" }, token: "y", lista: [{ pin: 1, ok: 2 }] } },
    agora,
  );
  assert.deepEqual(p.dados, { usuario: { nome: "a" }, lista: [{ ok: 2 }] });
});

test("prepararAlteracao: 9 KB vira cortado; sensível sai antes de medir", () => {
  const grande = prepararAlteracao({ acao: "a", entidade: "e", dados: { t: "x".repeat(9 * 1024) } }, agora);
  assert.deepEqual(grande.dados, { cortado: true });
  const ok = prepararAlteracao({ acao: "a", entidade: "e", dados: { senha: "x".repeat(9 * 1024), n: 1 } }, agora);
  assert.deepEqual(ok.dados, { n: 1 });
});

test("prepararAlteracao: caminho, quando e nulos", () => {
  const p = prepararAlteracao({ acao: "a", entidade: "e", caminho: "/a?x=1", email: "A@B.com" }, agora);
  assert.equal(p.caminho, "/a");
  assert.equal(p.quando, "2026-12-04T15:00:00.000Z");
  assert.equal(p.email, "a@b.com");
  assert.equal(p.dados, null);
  assert.equal(p.entidadeId, null);
  assert.equal(prepararAlteracao({ acao: "a", entidade: "e", caminho: "/api/x" }, agora).caminho, null);
  assert.equal(
    prepararAlteracao({ acao: "a", entidade: "e", quando: new Date("2026-01-02T00:00:00Z") }, agora).quando,
    "2026-01-02T00:00:00.000Z",
  );
});

test("enviarAlteracoesAoKey: 120 itens = 3 POSTs (50/50/20)", async () => {
  const chamadas = [];
  const f = async (url, init) => {
    chamadas.push({ url, init, corpo: JSON.parse(init.body) });
    return { ok: true, status: 204 };
  };
  const alteracoes = Array.from({ length: 120 }, (_, i) => ({ acao: "a", entidade: "e", entidadeId: String(i) }));
  const ok = await enviarAlteracoesAoKey({ keyUrl: "https://key.exemplo.test/", chave: "k", app: "rodizio", alteracoes, fetch: f });
  assert.equal(ok, true);
  assert.deepEqual(chamadas.map((c) => c.corpo.alteracoes.length), [50, 50, 20]);
  assert.equal(chamadas[0].url, "https://key.exemplo.test/api/alteracoes");
  assert.equal(chamadas[0].corpo.app, "rodizio");
  assert.equal(chamadas[0].init.headers.Authorization, "Bearer k");
});

test("enviarAlteracoesAoKey: falha devolve false sem lançar; lista vazia é true", async () => {
  const base = { keyUrl: "https://k.test", chave: "k", app: "x" };
  const esperar = async () => {};
  assert.equal(await enviarAlteracoesAoKey({ ...base, esperar, alteracoes: [{ acao: "a", entidade: "e" }], fetch: async () => { throw new Error("x"); } }), false);
  assert.equal(await enviarAlteracoesAoKey({ ...base, esperar, alteracoes: [{ acao: "a", entidade: "e" }], fetch: async () => ({ ok: false, status: 500 }) }), false);
  assert.equal(await enviarAlteracoesAoKey({ ...base, alteracoes: [] }), true);
});

test("encaminharAtividadeAoKey monta o corpo do contrato", async () => {
  let visto;
  const f = async (url, init) => {
    visto = { url, init, corpo: JSON.parse(init.body) };
    return { ok: true, status: 204 };
  };
  const ok = await encaminharAtividadeAoKey({
    keyUrl: "https://key.exemplo.test/",
    chave: "k",
    app: "rodizio",
    cabecalhos: cab({
      "x-forwarded-for": "203.0.113.9, 10.0.0.1",
      "x-vercel-ip-country": "BR",
      "x-vercel-ip-country-region": "RJ",
      "x-vercel-ip-city": "S%C3%A3o%20Gon%C3%A7alo",
      "user-agent": "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36",
      referer: "https://outro.exemplo.test/x",
      host: "app.exemplo.test",
    }),
    pessoa: { email: "Ana@Exemplo.com", nome: "Ana" },
    corpo: {
      login: true,
      metodo: "senha",
      caminho: "/p?x=1",
      paginas: [{ caminho: "/a?y=2", em: "2026-12-04T15:00:00Z" }, { caminho: "/api/z", em: "2026-12-04T15:00:00Z" }],
      tela: "1440x900",
    },
    fetch: f,
  });
  assert.equal(ok, true);
  assert.equal(visto.url, "https://key.exemplo.test/api/acessos/atividade");
  assert.equal(visto.init.headers.Authorization, "Bearer k");
  const c = visto.corpo;
  assert.equal(c.app, "rodizio");
  assert.equal(c.email, "ana@exemplo.com");
  assert.equal(c.nome, "Ana");
  assert.equal(c.login, true);
  assert.equal(c.metodo, "senha");
  assert.equal(c.caminho, "/p");
  assert.deepEqual(c.paginas, [{ caminho: "/a", em: "2026-12-04T15:00:00Z" }]);
  assert.equal(c.tela, "1440x900");
  assert.equal(c.fuso, null);
  assert.equal(c.idioma, null);
  assert.equal(c.ip, "203.0.113.9");
  assert.equal(c.cidade, "São Gonçalo");
  assert.equal(c.pais, "BR");
  assert.equal(c.estado, "RJ");
  assert.equal(c.aparelho, "Android · Chrome 158");
  assert.ok(c.userAgent.startsWith("Mozilla"));
  assert.equal(c.origemExterna, "outro.exemplo.test");
});

test("encaminharAtividadeAoKey: limita a 50 páginas e não lança", async () => {
  let corpo;
  const paginas = Array.from({ length: 80 }, () => ({ caminho: "/a", em: "2026-12-04T15:00:00Z" }));
  await encaminharAtividadeAoKey({
    keyUrl: "https://k.test", chave: "k", app: "x", cabecalhos: cab({}), pessoa: { email: "a@b.com" }, corpo: { paginas },
    fetch: async (_u, i) => { corpo = JSON.parse(i.body); return { ok: true, status: 204 }; },
  });
  assert.equal(corpo.paginas.length, 50);
  assert.equal(corpo.origemExterna, null);
  assert.equal(corpo.nome, null);
  assert.equal(corpo.aparelho, "desconhecido");
  const r = await encaminharAtividadeAoKey({
    keyUrl: "https://k.test", chave: "k", app: "x", cabecalhos: cab({}), pessoa: { email: "a@b.com" }, corpo: {},
    fetch: async () => { throw new Error("rede"); },
  });
  assert.equal(r, false);
});

test("prepararAlteracao mede 8 KB em bytes (acentuados)", () => {
  const p = prepararAlteracao({ acao: "a", entidade: "e", dados: { t: "ã".repeat(5000) } }, agora);
  assert.deepEqual(p.dados, { cortado: true });
});

test("prepararAlteracao não lança com ciclo nem BigInt", () => {
  const c = { a: 1 };
  c.self = c;
  const p1 = prepararAlteracao({ acao: "a", entidade: "e", dados: c }, agora);
  assert.ok(p1.dados && typeof p1.dados === "object");
  const p2 = prepararAlteracao({ acao: "a", entidade: "e", dados: { n: 10n } }, agora);
  assert.deepEqual(p2.dados, { cortado: true });
});

test("enviarAlteracoesAoKey descarta item sem acao e envia os demais", async () => {
  let corpo;
  const f = async (_u, i) => { corpo = JSON.parse(i.body); return { ok: true, status: 204 }; };
  const ok = await enviarAlteracoesAoKey({
    keyUrl: "https://k.test", chave: "k", app: "x", fetch: f,
    alteracoes: [{ acao: "a", entidade: "e" }, { acao: "  ", entidade: "e" }, { acao: "b", entidade: "e" }],
  });
  assert.equal(ok, true);
  assert.equal(corpo.alteracoes.length, 2);
});

test("encaminharAtividadeAoKey trunca campos ao contrato", async () => {
  let c;
  await encaminharAtividadeAoKey({
    keyUrl: "https://k.test", chave: "k", app: "x", cabecalhos: cab({}),
    pessoa: { email: "a@b.com", nome: "n".repeat(300) },
    corpo: { tela: "9".repeat(100), metodo: "m".repeat(100), fuso: "f".repeat(100), idioma: "i".repeat(100) },
    fetch: async (_u, i) => { c = JSON.parse(i.body); return { ok: true, status: 204 }; },
  });
  assert.equal(c.tela.length, 20);
  assert.equal(c.metodo.length, 40);
  assert.equal(c.fuso.length, 60);
  assert.equal(c.idioma.length, 20);
  assert.equal(c.nome.length, 200);
});

// --- uma nova tentativa limitada quando o Key está fora ---
const um = [{ acao: "a", entidade: "e" }];
const baseR = { keyUrl: "https://key.retry.test", chave: "k", app: "x", alteracoes: um };

test("retry: 500 e depois 204 = true com exatamente 2 chamadas e espera de até 2 s", async () => {
  limparCacheConferencia();
  const respostas = [{ ok: false, status: 500 }, { ok: true, status: 204 }];
  const esperas = [];
  let n = 0;
  const ok = await enviarAlteracoesAoKey({
    ...baseR,
    fetch: async () => respostas[n++],
    esperar: async (ms) => { esperas.push(ms); },
  });
  assert.equal(ok, true);
  assert.equal(n, 2);
  assert.equal(esperas.length, 1);
  assert.ok(esperas[0] > 0 && esperas[0] <= 2000);
});

test("retry: erro de rede e depois sucesso = true; nunca passa de 2 chamadas", async () => {
  limparCacheConferencia();
  let n = 0;
  const ok = await enviarAlteracoesAoKey({
    ...baseR,
    fetch: async () => { n++; if (n === 1) throw new Error("rede"); return { ok: true, status: 204 }; },
    esperar: async () => {},
  });
  assert.equal(ok, true);
  assert.equal(n, 2);
  n = 0;
  const ruim = await enviarAlteracoesAoKey({
    ...baseR,
    fetch: async () => { n++; throw new Error("rede"); },
    esperar: async () => {},
  });
  assert.equal(ruim, false);
  assert.equal(n, 2);
});

test("retry: 4xx (exceto 429) não repete; 429 repete", async () => {
  limparCacheConferencia();
  for (const [status, esperado] of [[400, 1], [401, 1], [403, 1], [429, 2], [503, 2]]) {
    let n = 0;
    await enviarAlteracoesAoKey({ ...baseR, fetch: async () => { n++; return { ok: false, status }; }, esperar: async () => {} });
    assert.equal(n, esperado, `status ${status}`);
  }
});

test("retry: disjuntor aberto = nenhuma nova tentativa", async () => {
  limparCacheConferencia();
  const keyUrl = "https://key.aberto.test";
  const agoraMs = Date.now();
  await conferirAcessoNoKey({ keyUrl, chave: "k", app: "rodizio", email: "a@b.com", agora: () => agoraMs, fetch: async () => { throw new Error("rede"); } });
  let n = 0;
  const esperas = [];
  const ok = await enviarAlteracoesAoKey({
    ...baseR, keyUrl,
    fetch: async () => { n++; return { ok: false, status: 500 }; },
    esperar: async (ms) => { esperas.push(ms); },
  });
  assert.equal(ok, false);
  assert.equal(n, 1);
  assert.equal(esperas.length, 0);
  limparCacheConferencia();
});

test("retry: sem orçamento de tempo para esperar + tentar, não repete", async () => {
  limparCacheConferencia();
  let t = 0;
  let n = 0;
  const ok = await enviarAlteracoesAoKey({
    ...baseR,
    limiteMs: 5000,
    agoraMs: () => t,
    fetch: async () => { n++; t += 4500; return { ok: false, status: 500 }; },
    esperar: async () => {},
  });
  assert.equal(ok, false);
  assert.equal(n, 1);
});

test("retry: só os lotes que falharam são reenviados", async () => {
  limparCacheConferencia();
  const alteracoes = Array.from({ length: 120 }, (_, i) => ({ acao: "a", entidade: "e", entidadeId: String(i) }));
  const vistos = [];
  let chamadaDoSegundo = 0;
  const f = async (_u, init) => {
    const c = JSON.parse(init.body);
    vistos.push(c.alteracoes.length);
    if (c.alteracoes.length === 50 && c.alteracoes[0].entidadeId === "50") {
      chamadaDoSegundo++;
      if (chamadaDoSegundo === 1) return { ok: false, status: 502 };
    }
    return { ok: true, status: 204 };
  };
  const ok = await enviarAlteracoesAoKey({ ...baseR, alteracoes, fetch: f, esperar: async () => {} });
  assert.equal(ok, true);
  assert.deepEqual(vistos, [50, 50, 20, 50]);
});

test("e-mail/keyUrl que não são texto: enviarAlteracoesAoKey devolve false sem lançar", async () => {
  assert.equal(await enviarAlteracoesAoKey({ ...baseR, keyUrl: null, fetch: async () => ({ ok: true }) }), false);
});

test("retry: timeout no envio NÃO repete (o Key pode ter gravado) e devolve false", async () => {
  limparCacheConferencia();
  for (const erro of [new DOMException("tempo", "TimeoutError"), new DOMException("abortado", "AbortError")]) {
    let n = 0;
    const esperas = [];
    const ok = await enviarAlteracoesAoKey({
      ...baseR,
      fetch: async () => { n++; throw erro; },
      esperar: async (ms) => { esperas.push(ms); },
    });
    assert.equal(ok, false);
    assert.equal(n, 1);
    assert.equal(esperas.length, 0);
  }
});

test("retry: lote que estoura o tempo e os seguintes ficam sem nova tentativa; falha anterior ainda repete", async () => {
  limparCacheConferencia();
  const alteracoes = Array.from({ length: 150 }, (_, i) => ({ acao: "a", entidade: "e", entidadeId: String(i) }));
  const vistos = [];
  const f = async (_u, init) => {
    const primeiro = JSON.parse(init.body).alteracoes[0].entidadeId;
    vistos.push(primeiro);
    if (primeiro === "0" && vistos.filter((v) => v === "0").length === 1) return { ok: false, status: 503 };
    if (primeiro === "50") throw new DOMException("tempo", "TimeoutError");
    return { ok: true, status: 204 };
  };
  const ok = await enviarAlteracoesAoKey({ ...baseR, alteracoes, fetch: f, esperar: async () => {} });
  assert.equal(ok, false);
  assert.deepEqual(vistos, ["0", "50", "0"]); // o lote 100 nunca vai; o 50 não repete; o 0 repete
});

async function comEnvHistorico(valor, fn) {
  const antes = process.env.MARANATA_HISTORICO_KEY;
  if (valor === undefined) delete process.env.MARANATA_HISTORICO_KEY;
  else process.env.MARANATA_HISTORICO_KEY = valor;
  try {
    return await fn();
  } finally {
    if (antes === undefined) delete process.env.MARANATA_HISTORICO_KEY;
    else process.env.MARANATA_HISTORICO_KEY = antes;
  }
}

test("chaveDoHistorico também sai pelo subpath ./alteracoes", async () => {
  await comEnvHistorico("kapp", () => assert.equal(chaveDoHistoricoAlt("suite"), "kapp"));
  await comEnvHistorico(" ", () => assert.equal(chaveDoHistoricoAlt("suite"), "suite"));
});

test("enviarAlteracoesAoKey e encaminharAtividadeAoKey mandam a chave do app quando a env existe", async () => {
  const alteracoes = async () => {
    let auth;
    await enviarAlteracoesAoKey({
      keyUrl: "https://k-chave-app.test", chave: "suite", app: "x", alteracoes: [{ acao: "a", entidade: "e" }],
      fetch: async (_u, i) => { auth = i.headers.Authorization; return { ok: true, status: 204 }; },
    });
    return auth;
  };
  const atividade = async () => {
    let auth;
    await encaminharAtividadeAoKey({
      keyUrl: "https://k.test", chave: "suite", app: "x", cabecalhos: cab({}), pessoa: { email: "a@b.com" }, corpo: {},
      fetch: async (_u, i) => { auth = i.headers.Authorization; return { ok: true, status: 204 }; },
    });
    return auth;
  };
  assert.equal(await comEnvHistorico("kapp", alteracoes), "Bearer kapp");
  assert.equal(await comEnvHistorico("kapp", atividade), "Bearer kapp");
  for (const vazio of [undefined, "", "   "]) {
    assert.equal(await comEnvHistorico(vazio, alteracoes), "Bearer suite");
    assert.equal(await comEnvHistorico(vazio, atividade), "Bearer suite");
  }
});
