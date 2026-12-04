// Testes de `acesso` (conferência da concessão no Key) — rodam contra dist/:
// `pnpm build && node --test scripts/acesso.test.mjs`.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import {
  APPS_SEM_CONCESSAO,
  INTERVALO_CONFERENCIA_MS,
  conferirAcessoNoKey,
  limparCacheConferencia,
  precisaConferir,
} from "@paulo-brito-jr/maranata-suite-kit/acesso";

const base = { keyUrl: "https://key.exemplo.test/", chave: "k", app: "rodizio", email: "Ana@Exemplo.com" };
const resp = (status, corpo) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => corpo,
});
const falso = (r) => {
  const chamadas = [];
  const f = async (url, init) => {
    chamadas.push({ url, init });
    if (r instanceof Error) throw r;
    return r;
  };
  return { f, chamadas };
};

beforeEach(() => limparCacheConferencia());

test("constantes", () => {
  assert.equal(INTERVALO_CONFERENCIA_MS, 5 * 60 * 1000);
  assert.ok(APPS_SEM_CONCESSAO.has("ministerio"));
  assert.ok(APPS_SEM_CONCESSAO.has("maranata-app"));
  assert.equal(APPS_SEM_CONCESSAO.size, 2);
});

test("200 com o app: liberado; URL, e-mail minúsculo e bearer", async () => {
  const { f, chamadas } = falso(resp(200, { apps: [{ slug: "rodizio" }] }));
  assert.equal(await conferirAcessoNoKey({ ...base, fetch: f }), "liberado");
  assert.equal(chamadas[0].url, "https://key.exemplo.test/api/membership/ana%40exemplo.com");
  assert.equal(chamadas[0].init.headers.Authorization, "Bearer k");
  assert.ok(chamadas[0].init.signal);
});

test("200 sem o app: negado", async () => {
  const { f } = falso(resp(200, { apps: [{ slug: "outro" }] }));
  assert.equal(await conferirAcessoNoKey({ ...base, fetch: f }), "negado");
});

test("404: negado", async () => {
  const { f } = falso(resp(404, {}));
  assert.equal(await conferirAcessoNoKey({ ...base, fetch: f }), "negado");
});

test("500, 401 e erro de rede: indisponivel, sem cache", async () => {
  for (const r of [resp(500, {}), resp(401, {}), new Error("rede")]) {
    limparCacheConferencia();
    const { f, chamadas } = falso(r);
    assert.equal(await conferirAcessoNoKey({ ...base, fetch: f }), "indisponivel");
    assert.equal(await conferirAcessoNoKey({ ...base, fetch: f }), "indisponivel");
    assert.equal(chamadas.length, 2);
  }
});

test("app sem concessão: liberado sem chamar fetch", async () => {
  const { f, chamadas } = falso(resp(500, {}));
  assert.equal(await conferirAcessoNoKey({ ...base, app: "ministerio", fetch: f }), "liberado");
  assert.equal(chamadas.length, 0);
});

test("cache de 5 min para liberado e negado", async () => {
  const { f, chamadas } = falso(resp(200, { apps: [{ slug: "rodizio" }] }));
  let t = 1_000_000;
  const agora = () => t;
  await conferirAcessoNoKey({ ...base, fetch: f, agora });
  t += 4 * 60 * 1000;
  assert.equal(await conferirAcessoNoKey({ ...base, fetch: f, agora }), "liberado");
  assert.equal(chamadas.length, 1);
  t += 61 * 1000;
  await conferirAcessoNoKey({ ...base, fetch: f, agora });
  assert.equal(chamadas.length, 2);
});

test("precisaConferir", () => {
  const agora = 10_000_000;
  assert.equal(precisaConferir(undefined, agora), true);
  assert.equal(precisaConferir(null, agora), true);
  assert.equal(precisaConferir(agora - 4 * 60 * 1000, agora), false);
  assert.equal(precisaConferir(agora - 5 * 60 * 1000, agora), true);
});

test("cache de negado: segunda chamada sem fetch", async () => {
  const { f, chamadas } = falso(resp(404, {}));
  assert.equal(await conferirAcessoNoKey({ ...base, fetch: f }), "negado");
  assert.equal(await conferirAcessoNoKey({ ...base, fetch: f }), "negado");
  assert.equal(chamadas.length, 1);
});

test("200 sem apps e corpo não-JSON: indisponivel", async () => {
  const { f } = falso(resp(200, {}));
  assert.equal(await conferirAcessoNoKey({ ...base, fetch: f }), "indisponivel");
  limparCacheConferencia();
  const ruim = { ok: true, status: 200, json: async () => { throw new SyntaxError("x"); } };
  const { f: g } = falso(ruim);
  assert.equal(await conferirAcessoNoKey({ ...base, fetch: g }), "indisponivel");
});
