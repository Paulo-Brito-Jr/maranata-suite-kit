// Testes do controle de atividade no navegador — roda contra dist/ buildado:
// `pnpm build && node --test scripts/acessos-cliente.test.mjs`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import { INTERVALO_AVISO_MS } from "@paulo-brito-jr/maranata-suite-kit/acessos";
import { iniciarRegistroAtividade } from "@paulo-brito-jr/maranata-suite-kit/acessos-cliente";

const INICIO = Date.parse("2026-11-04T15:00:00Z");

function pagina({ visivel = true, falhar = false, caminho = "/dashboard?aba=1" } = {}) {
  const documento = Object.assign(new EventTarget(), {
    visibilityState: visivel ? "visible" : "hidden",
  });
  const janela = new EventTarget();
  let instante = INICIO;
  const corpos = [];
  const adicionados = [];
  const removidos = [];
  for (const alvo of [documento, janela]) {
    const add = alvo.addEventListener.bind(alvo);
    const rem = alvo.removeEventListener.bind(alvo);
    alvo.addEventListener = (...a) => { adicionados.push(a[0]); return add(...a); };
    alvo.removeEventListener = (...a) => { removidos.push(a[0]); return rem(...a); };
  }
  const registro = iniciarRegistroAtividade({
    documento,
    janela,
    caminhoAtual: () => caminho,
    agora: () => instante,
    enviar: async (corpo) => {
      corpos.push(corpo);
      if (falhar) throw new Error("offline");
    },
  });
  return {
    documento, janela, registro, corpos, adicionados, removidos,
    avancar: (ms) => { instante += ms; },
    interagir: (tipo = "keydown") => documento.dispatchEvent(new Event(tipo)),
  };
}

test("primeiro evento envia, com o caminho atual sem query", async () => {
  const p = pagina();
  await setImmediate();
  assert.equal(p.corpos.length, 1);
  assert.equal(p.corpos[0].caminho, "/dashboard");
  p.registro.parar();
});

test("4 min depois não envia; 5 min depois envia", async () => {
  const p = pagina();
  await setImmediate();
  p.avancar(INTERVALO_AVISO_MS - 60_000);
  p.interagir();
  await setImmediate();
  assert.equal(p.corpos.length, 1);
  p.avancar(60_000);
  p.interagir();
  await setImmediate();
  assert.equal(p.corpos.length, 2);
  p.registro.parar();
});

test("aba oculta não envia", async () => {
  const p = pagina({ visivel: false });
  p.interagir();
  p.registro.navegar("/a");
  p.avancar(INTERVALO_AVISO_MS);
  p.interagir();
  await setImmediate();
  assert.equal(p.corpos.length, 0);
  p.registro.parar();
});

test("páginas: query some e repetição consecutiva vira uma só", async () => {
  const p = pagina();
  await setImmediate();
  p.avancar(INTERVALO_AVISO_MS);
  p.registro.navegar("/dashboard/igrejas?x=1");
  p.registro.navegar("/dashboard/igrejas");
  await setImmediate();
  assert.equal(p.corpos.length, 2);
  assert.deepEqual(
    p.corpos[1].paginas.map((x) => x.caminho),
    ["/dashboard/igrejas"],
  );
  assert.equal(p.corpos[1].paginas[0].em, new Date(INICIO + INTERVALO_AVISO_MS).toISOString());
  p.registro.parar();
});

test("/api/* não entra nas páginas", async () => {
  const p = pagina();
  await setImmediate();
  p.avancar(INTERVALO_AVISO_MS);
  p.registro.navegar("/api/sso/finish?st=1");
  p.registro.navegar("/dashboard/tarefas");
  await setImmediate();
  assert.deepEqual(
    p.corpos[1].paginas.map((x) => x.caminho),
    ["/dashboard/tarefas"],
  );
  p.registro.parar();
});

test("páginas acumuladas saem no envio seguinte e zeram depois", async () => {
  const p = pagina();
  await setImmediate();
  p.registro.navegar("/a");
  p.registro.navegar("/b");
  await setImmediate();
  assert.equal(p.corpos.length, 1, "dentro do intervalo não envia");
  p.avancar(INTERVALO_AVISO_MS);
  p.interagir();
  await setImmediate();
  assert.deepEqual(p.corpos[1].paginas.map((x) => x.caminho), ["/a", "/b"]);
  p.avancar(INTERVALO_AVISO_MS);
  p.interagir();
  await setImmediate();
  assert.deepEqual(p.corpos[2].paginas, []);
  p.registro.parar();
});

test("enviar que rejeita não gera nova chamada sem novo evento", async () => {
  const p = pagina({ falhar: true });
  await setImmediate();
  await setImmediate();
  assert.equal(p.corpos.length, 1);
  p.avancar(INTERVALO_AVISO_MS);
  await setImmediate();
  assert.equal(p.corpos.length, 1);
  p.interagir();
  await setImmediate();
  assert.equal(p.corpos.length, 2);
  p.registro.parar();
});

test("parar() remove os ouvintes e silencia eventos", async () => {
  const p = pagina();
  await setImmediate();
  p.registro.parar();
  assert.deepEqual([...p.removidos].sort(), [...p.adicionados].sort());
  p.avancar(INTERVALO_AVISO_MS);
  p.interagir();
  p.registro.navegar("/x");
  await setImmediate();
  assert.equal(p.corpos.length, 1);
});

test("idioma, fuso e tela: nulos sem navigator/screen; lidos quando existem", async () => {
  const p = pagina();
  await setImmediate();
  const c = p.corpos[0];
  for (const k of ["idioma", "fuso", "tela"]) {
    assert.ok(c[k] === null || typeof c[k] === "string");
  }
  p.registro.parar();

  const antes = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { value: { language: "pt-BR" }, configurable: true });
  Object.defineProperty(globalThis, "screen", { value: { width: 390, height: 844 }, configurable: true });
  try {
    const q = pagina();
    await setImmediate();
    assert.equal(q.corpos[0].idioma, "pt-BR");
    assert.equal(q.corpos[0].tela, "390x844");
    assert.equal(typeof q.corpos[0].fuso, "string");
    q.registro.parar();
  } finally {
    if (antes) Object.defineProperty(globalThis, "navigator", antes);
    else Reflect.deleteProperty(globalThis, "navigator");
    Reflect.deleteProperty(globalThis, "screen");
  }
});
