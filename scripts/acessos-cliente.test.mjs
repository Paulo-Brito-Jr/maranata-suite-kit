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

function trocarGlobal(nome, valor) {
  const antes = Object.getOwnPropertyDescriptor(globalThis, nome);
  Object.defineProperty(globalThis, nome, { value: valor, configurable: true, writable: true });
  return () => {
    if (antes) Object.defineProperty(globalThis, nome, antes);
    else Reflect.deleteProperty(globalThis, nome);
  };
}

test("ambiente sem navigator, screen e Intl (SSR): idioma, tela e fuso nulos, sem lançar", async () => {
  const restaurar = [
    trocarGlobal("navigator", undefined),
    trocarGlobal("screen", undefined),
    trocarGlobal("Intl", undefined),
  ];
  try {
    const p = pagina();
    await setImmediate();
    assert.equal(p.corpos.length, 1);
    assert.equal(p.corpos[0].idioma, null);
    assert.equal(p.corpos[0].tela, null);
    assert.equal(p.corpos[0].fuso, null);
    p.registro.parar();
  } finally {
    for (const r of restaurar.reverse()) r();
  }
});

test("Intl.DateTimeFormat que lança: fuso nulo, sem lançar", async () => {
  const original = Intl.DateTimeFormat;
  Intl.DateTimeFormat = function () { throw new Error("sem Intl"); };
  try {
    const p = pagina();
    await setImmediate();
    assert.equal(p.corpos[0].fuso, null);
    p.registro.parar();
  } finally {
    Intl.DateTimeFormat = original;
  }
});

test("navigator e screen presentes: idioma e tela lidos, fuso é texto", async () => {
  const restaurar = [
    trocarGlobal("navigator", { language: "pt-BR" }),
    trocarGlobal("screen", { width: 390, height: 844 }),
  ];
  try {
    const p = pagina();
    await setImmediate();
    assert.equal(p.corpos[0].idioma, "pt-BR");
    assert.equal(p.corpos[0].tela, "390x844");
    assert.equal(typeof p.corpos[0].fuso, "string");
    p.registro.parar();
  } finally {
    for (const r of restaurar.reverse()) r();
  }
});

test("pagehide com páginas pendentes envia já, dentro do intervalo", async () => {
  const p = pagina();
  await setImmediate();
  p.avancar(60_000);
  p.registro.navegar("/a");
  p.registro.navegar("/b");
  await setImmediate();
  assert.equal(p.corpos.length, 1, "dentro do intervalo não envia");
  p.janela.dispatchEvent(new Event("pagehide"));
  await setImmediate();
  assert.equal(p.corpos.length, 2);
  assert.deepEqual(p.corpos[1].paginas.map((x) => x.caminho), ["/a", "/b"]);
  // contabilizado como enviado: nada pendente, segundo pagehide não repete
  p.janela.dispatchEvent(new Event("pagehide"));
  await setImmediate();
  assert.equal(p.corpos.length, 2);
  p.registro.parar();
});

test("visibilitychange para hidden com página pendente envia; sem pendente não envia", async () => {
  const p = pagina();
  await setImmediate();
  p.documento.visibilityState = "hidden";
  p.documento.dispatchEvent(new Event("visibilitychange"));
  await setImmediate();
  assert.equal(p.corpos.length, 1, "sem página pendente: nenhum envio extra");
  p.documento.visibilityState = "visible";
  p.avancar(60_000);
  p.registro.navegar("/a");
  p.documento.visibilityState = "hidden";
  p.documento.dispatchEvent(new Event("visibilitychange"));
  await setImmediate();
  assert.equal(p.corpos.length, 2);
  assert.deepEqual(p.corpos[1].paginas.map((x) => x.caminho), ["/a"]);
  p.registro.parar();
});

test("pagehide sem página pendente não envia", async () => {
  const p = pagina();
  await setImmediate();
  p.janela.dispatchEvent(new Event("pagehide"));
  await setImmediate();
  assert.equal(p.corpos.length, 1);
  p.registro.parar();
});

test("parar() remove o ouvinte de pagehide", async () => {
  const p = pagina();
  await setImmediate();
  assert.ok(p.adicionados.includes("pagehide"));
  p.avancar(60_000);
  p.registro.navegar("/a");
  p.registro.parar();
  assert.ok(p.removidos.includes("pagehide"));
  p.janela.dispatchEvent(new Event("pagehide"));
  await setImmediate();
  assert.equal(p.corpos.length, 1);
});
