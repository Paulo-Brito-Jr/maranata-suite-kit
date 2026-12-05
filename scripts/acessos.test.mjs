// Testes do módulo `acessos` (regra pura do registro de acessos) — roda contra
// dist/ já buildado via self-reference do pacote:
// `pnpm build && node --test scripts/acessos.test.mjs`.
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  INTERVALO_AVISO_MS,
  JANELA_VISITA_MS,
  RETENCAO_DIAS,
  caminhoSeguro,
  chaveDoHistorico,
  decidirVisita,
  dominioDeOrigem,
  enviarVisitaCentral,
  ipDaRequisicao,
  localDaVercel,
  podeVerAcessos,
  resumirAparelho,
} from "@paulo-brito-jr/maranata-suite-kit/acessos";

const cab = (obj) => ({
  get: (n) => (n in obj ? obj[n] : null),
});

test("constantes", () => {
  assert.equal(JANELA_VISITA_MS, 30 * 60 * 1000);
  assert.equal(INTERVALO_AVISO_MS, 5 * 60 * 1000);
  assert.equal(RETENCAO_DIAS, 365);
});

test("decidirVisita: abre sem atividade, estende dentro de 30 min, abre a partir de 30 min", () => {
  const t = new Date("2026-12-04T15:00:00Z");
  assert.equal(decidirVisita(null, t), "abrir");
  assert.equal(decidirVisita(new Date(t.getTime() - (29 * 60 + 59) * 1000), t), "estender");
  assert.equal(decidirVisita(new Date(t.getTime() - 30 * 60 * 1000), t), "abrir");
});

test("resumirAparelho", () => {
  const android =
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36";
  assert.equal(resumirAparelho(android), "Android · Chrome 158");
  assert.equal(
    resumirAparelho(android + " SamsungBrowser/31.0"),
    "Android · Samsung 31",
  );
  assert.equal(
    resumirAparelho(
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1",
    ),
    "iPhone · Safari 27",
  );
  assert.equal(
    resumirAparelho(
      "Mozilla/5.0 (iPad; CPU OS 27_3_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/157.0.8103.37 Mobile/15E148 Safari/604.1",
    ),
    "iPad · Chrome 157",
  );
  assert.equal(
    resumirAparelho(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36",
    ),
    "Windows · Chrome 156",
  );
  assert.equal(
    resumirAparelho(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36",
    ),
    "Mac · Chrome 157",
  );
  assert.equal(resumirAparelho(null), "desconhecido");
});

test("localDaVercel decodifica a cidade e tolera cabeçalho malformado", () => {
  assert.deepEqual(
    localDaVercel(
      cab({
        "x-vercel-ip-city": "S%C3%A3o%20Jo%C3%A3o%20de%20Meriti",
        "x-vercel-ip-country": "BR",
        "x-vercel-ip-country-region": "RJ",
      }),
    ),
    { pais: "BR", estado: "RJ", cidade: "São João de Meriti" },
  );
  const ruim = localDaVercel(cab({ "x-vercel-ip-city": "%E0%A4%A" }));
  assert.equal(ruim.cidade, null);
});

test("ipDaRequisicao pega o primeiro do x-forwarded-for", () => {
  assert.equal(ipDaRequisicao(cab({ "x-forwarded-for": "189.1.2.3, 10.0.0.1" })), "189.1.2.3");
  assert.equal(ipDaRequisicao(cab({})), null);
});

test("caminhoSeguro", () => {
  assert.equal(caminhoSeguro("/api/sso/finish?st=abc"), null);
  assert.equal(
    caminhoSeguro("/dashboard/ministros/cmx1?aba=2#topo"),
    "/dashboard/ministros/cmx1",
  );
  assert.equal(caminhoSeguro("https://app.exemplo.test/dashboard?x=1"), "/dashboard");
  assert.equal(caminhoSeguro(""), null);
});

test("dominioDeOrigem", () => {
  assert.equal(
    dominioDeOrigem("https://chave.exemplo.test/login?next=x", "app.exemplo.test"),
    "chave.exemplo.test",
  );
  assert.equal(
    dominioDeOrigem("https://app.exemplo.test/dashboard", "app.exemplo.test"),
    null,
  );
  assert.equal(dominioDeOrigem(null, "app.exemplo.test"), null);
});

test("podeVerAcessos", () => {
  assert.equal(podeVerAcessos("Dono@Exemplo.test", "a@b.c, dono@exemplo.test"), true);
  assert.equal(podeVerAcessos("outro@exemplo.test", "dono@exemplo.test"), false);
  assert.equal(podeVerAcessos("dono@exemplo.test", ""), false);
  assert.equal(podeVerAcessos("dono@exemplo.test", undefined), false);
  assert.equal(podeVerAcessos(null, "dono@exemplo.test"), false);
});

test("enviarVisitaCentral", async () => {
  const visita = { app: "teste", visitaId: "v1" };
  const base = { url: "https://central.test", chave: "k", visita };

  assert.equal(
    await enviarVisitaCentral({ ...base, fetchImpl: async () => new Response(null, { status: 500 }) }),
    false,
  );
  assert.equal(
    await enviarVisitaCentral({
      ...base,
      fetchImpl: async () => {
        throw new Error("rede");
      },
    }),
    false,
  );
  assert.equal(
    await enviarVisitaCentral({
      ...base,
      timeoutMs: 50,
      fetchImpl: (_u, init) =>
        new Promise((_res, rej) => {
          init.signal.addEventListener("abort", () => rej(new Error("abortado")));
        }),
    }),
    false,
  );

  let visto;
  const ok = await enviarVisitaCentral({
    ...base,
    url: "https://key.test",
    fetchImpl: async (u, init) => {
      visto = { u, init };
      return new Response(null, { status: 204 });
    },
  });
  assert.equal(ok, true);
  assert.equal(visto.u, "https://key.test/api/acessos");
  assert.equal(visto.init.method, "POST");
  assert.equal(visto.init.headers.Authorization, "Bearer k");
  assert.deepEqual(JSON.parse(visto.init.body), visita);
});

/** Roda `fn` com MARANATA_HISTORICO_KEY definida (ou removida) e restaura o ambiente. */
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

test("chaveDoHistorico: usa a env aparada; vazia ou ausente devolve o padrão", async () => {
  await comEnvHistorico("  kapp  ", () => assert.equal(chaveDoHistorico("suite"), "kapp"));
  await comEnvHistorico("", () => assert.equal(chaveDoHistorico("suite"), "suite"));
  await comEnvHistorico("   ", () => assert.equal(chaveDoHistorico("suite"), "suite"));
  await comEnvHistorico(undefined, () => assert.equal(chaveDoHistorico("suite"), "suite"));
});

test("chaveDoHistorico: sem process (edge/navegador) devolve o padrão e não lança", () => {
  const original = globalThis.process;
  Object.defineProperty(globalThis, "process", { value: undefined, configurable: true, writable: true });
  try {
    assert.equal(chaveDoHistorico("suite"), "suite");
  } finally {
    Object.defineProperty(globalThis, "process", { value: original, configurable: true, writable: true });
  }
});

test("enviarVisitaCentral manda a chave do app quando MARANATA_HISTORICO_KEY existe", async () => {
  const mandar = async () => {
    let auth;
    await enviarVisitaCentral({
      url: "https://central.test",
      chave: "suite",
      visita: { app: "teste", visitaId: "v1" },
      fetchImpl: async (_u, init) => {
        auth = init.headers.Authorization;
        return new Response(null, { status: 204 });
      },
    });
    return auth;
  };
  assert.equal(await comEnvHistorico("kapp", mandar), "Bearer kapp");
  assert.equal(await comEnvHistorico("  ", mandar), "Bearer suite");
  assert.equal(await comEnvHistorico(undefined, mandar), "Bearer suite");
});
