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

// ---------------------------------------------------------------------------
// Cliques (seção 6.1 do desenho de 07/12)
// ---------------------------------------------------------------------------

/** Elemento falso mínimo: closest() percorre os pais com seletores simples. */
function el(tag, { attrs = {}, texto = "", pai = null } = {}) {
  const e = {
    tagName: tag.toUpperCase(),
    pai,
    getAttribute: (n) => (n in attrs ? attrs[n] : null),
    hasAttribute: (n) => n in attrs,
    innerText: texto,
    textContent: texto,
    matches(sel) {
      return sel.split(",").map((s) => s.trim()).some((s) => {
        if (s === tag) return true;
        if (s === "a[href]") return tag === "a" && "href" in attrs;
        if (s === '[contenteditable]:not([contenteditable="false"])') {
          return "contenteditable" in attrs && attrs.contenteditable !== "false";
        }
        const m = /^\[([a-z-]+)(?:="([a-z]+)")?\]$/.exec(s);
        if (!m) return false;
        if (!(m[1] in attrs)) return false;
        return m[2] === undefined || attrs[m[1]] === m[2];
      });
    },
    closest(sel) {
      for (let x = e; x; x = x.pai) if (x.matches(sel)) return x;
      return null;
    },
  };
  return e;
}

function paginaComCliques(opcoes = {}) {
  const documento = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const janela = new EventTarget();
  const ouvintes = new Map();
  const addDoc = documento.addEventListener.bind(documento);
  documento.addEventListener = (tipo, fn, o) => { ouvintes.set(tipo, fn); return addDoc(tipo, fn, o); };
  const remDoc = documento.removeEventListener.bind(documento);
  documento.removeEventListener = (tipo, fn, o) => { ouvintes.delete(tipo); return remDoc(tipo, fn, o); };
  let instante = INICIO;
  const corpos = [];
  const beacons = [];
  const registro = iniciarRegistroAtividade({
    documento,
    janela,
    caminhoAtual: () => "/pastores?filtro=a",
    agora: () => instante,
    enviar: async (corpo) => { corpos.push(corpo); },
    sendBeacon: (url, dados) => { beacons.push({ url, dados }); return true; },
    ...opcoes,
  });
  return {
    documento, janela, registro, corpos, beacons, ouvintes,
    avancar: (ms) => { instante += ms; },
    clicar: (alvo) => ouvintes.get("click")?.({ target: alvo }),
    async enviarAgora() {
      instante += INTERVALO_AVISO_MS;
      documento.dispatchEvent(new Event("keydown"));
      await setImmediate();
    },
  };
}

test("cliques: desligado por padrão, sem ouvinte de click e sem campo no corpo", async () => {
  const p = paginaComCliques();
  assert.equal(p.ouvintes.has("click"), false);
  await setImmediate();
  assert.ok(!("cliques" in p.corpos[0]));
  p.registro.parar();
});

test("cliques: botão, link, aba e menu viram clique com tela sem query e hora", async () => {
  const p = paginaComCliques({ cliques: true });
  await setImmediate();
  p.clicar(el("button", { texto: "  Salvar   pastor " }));
  p.clicar(el("a", { attrs: { href: "/escalas" }, texto: "Escalas" }));
  p.clicar(el("div", { attrs: { role: "tab" }, texto: "Geral" }));
  p.clicar(el("div", { attrs: { role: "menuitem" }, texto: "Sair" }));
  p.clicar(el("div", { attrs: { role: "button" }, texto: "Abrir" }));
  p.clicar(el("summary", { texto: "Detalhes" }));
  await p.enviarAgora();
  const c = p.corpos[1].cliques;
  assert.deepEqual(c.map((x) => [x.rotulo, x.tipo]), [
    ["Salvar pastor", "botao"],
    ["Escalas", "link"],
    ["Geral", "aba"],
    ["Sair", "menu"],
    ["Abrir", "botao"],
    ["Detalhes", "botao"],
  ]);
  assert.equal(c[0].tela, "/pastores");
  assert.equal(c[0].em, new Date(INICIO).toISOString());
  p.registro.parar();
});

test("cliques: ordem do rótulo é data-registro, aria-label, texto, href sem parâmetros", async () => {
  const p = paginaComCliques({ cliques: true });
  await setImmediate();
  p.clicar(el("button", { attrs: { "data-registro": "Novo pastor", "aria-label": "outro" }, texto: "+" }));
  p.clicar(el("button", { attrs: { "aria-label": "Fechar painel" }, texto: "x" }));
  p.clicar(el("a", { attrs: { href: "/escalas/2026?mes=12&token=zz" } }));
  p.clicar(el("a", { attrs: { href: "https://exemplo.org/ajuda#topo" } }));
  p.clicar(el("button", { texto: "y".repeat(100) }));
  await p.enviarAgora();
  const r = p.corpos[1].cliques.map((x) => x.rotulo);
  assert.equal(r[0], "Novo pastor");
  assert.equal(r[1], "Fechar painel");
  assert.equal(r[2], "/escalas/2026");
  assert.equal(r[3], "/ajuda");
  assert.equal(r[4].length, 60);
  p.registro.parar();
});

test("cliques: nunca captura campos, editáveis, [data-registro-off] nem o que está dentro deles", async () => {
  const p = paginaComCliques({ cliques: true });
  await setImmediate();
  p.clicar(el("input", { attrs: { type: "password" }, texto: "segredo" }));
  p.clicar(el("input", { attrs: { type: "submit", value: "Entrar" } }));
  p.clicar(el("textarea", { texto: "texto digitado" }));
  p.clicar(el("select", { texto: "opção" }));
  p.clicar(el("div", { attrs: { contenteditable: "true" }, texto: "editando" }));
  const editavel = el("div", { attrs: { contenteditable: "true" } });
  p.clicar(el("button", { texto: "dentro do editável", pai: editavel }));
  const off = el("section", { attrs: { "data-registro-off": "" } });
  p.clicar(el("button", { texto: "Saulo Henriques", pai: off }));
  p.clicar(el("a", { attrs: { href: "/x", "data-registro": "Marcado" }, pai: off }));
  p.clicar(el("div", { texto: "texto solto" }));
  p.clicar(el("button", { texto: "   " }));
  await p.enviarAgora();
  assert.ok(!("cliques" in p.corpos[1]));
  p.registro.parar();
});

test("cliques: clique em filho acha o botão pai; /api não vira tela", async () => {
  const p = paginaComCliques({ cliques: true, caminhoAtual: () => "/api/x" });
  await setImmediate();
  const botao = el("button", { texto: "Excluir" });
  p.clicar(el("span", { texto: "ícone", pai: botao }));
  await p.enviarAgora();
  assert.ok(!("cliques" in p.corpos[1]));
  p.registro.parar();
});

test("cliques: fila de 200 guarda os mais novos e zera depois do envio", async () => {
  const p = paginaComCliques({ cliques: true });
  await setImmediate();
  for (let i = 0; i < 230; i++) p.clicar(el("button", { texto: `b${i}` }));
  await p.enviarAgora();
  const c = p.corpos[1].cliques;
  assert.equal(c.length, 200);
  assert.equal(c[0].rotulo, "b30");
  assert.equal(c[199].rotulo, "b229");
  await p.enviarAgora();
  assert.ok(!("cliques" in p.corpos[2]));
  p.registro.parar();
});

test("cliques: ao ocultar a aba a fila sai por sendBeacon na urlBeacon, sem esperar o intervalo", async () => {
  const p = paginaComCliques({ cliques: true, urlBeacon: "/api/acessos/atividade" });
  await setImmediate();
  p.clicar(el("button", { texto: "Salvar" }));
  p.documento.visibilityState = "hidden";
  p.documento.dispatchEvent(new Event("visibilitychange"));
  assert.equal(p.beacons.length, 1);
  assert.equal(p.beacons[0].url, "/api/acessos/atividade");
  const corpo = JSON.parse(await p.beacons[0].dados.text());
  assert.equal(corpo.cliques[0].rotulo, "Salvar");
  assert.equal(p.corpos.length, 1); // só o primeiro aviso: o beacon não passa pelo enviar
  p.registro.parar();
});

test("cliques: sem urlBeacon a saída cai no enviar; sem pendência nada sai; beacon que lança não quebra", async () => {
  const a = paginaComCliques({ cliques: true });
  await setImmediate();
  a.clicar(el("button", { texto: "Salvar" }));
  a.documento.visibilityState = "hidden";
  a.documento.dispatchEvent(new Event("visibilitychange"));
  await setImmediate();
  assert.equal(a.beacons.length, 0);
  assert.equal(a.corpos.length, 2);
  a.registro.parar();

  const b = paginaComCliques({ cliques: true, urlBeacon: "/x" });
  await setImmediate();
  b.documento.visibilityState = "hidden";
  b.documento.dispatchEvent(new Event("visibilitychange"));
  assert.equal(b.beacons.length, 0);
  b.registro.parar();

  const c = paginaComCliques({ cliques: true, urlBeacon: "/x", sendBeacon: () => { throw new Error("x"); } });
  await setImmediate();
  c.clicar(el("button", { texto: "Salvar" }));
  c.documento.visibilityState = "hidden";
  c.documento.dispatchEvent(new Event("visibilitychange"));
  await setImmediate();
  c.registro.parar();
});

test("cliques: parar() remove o ouvinte de click e ignora cliques depois", async () => {
  const p = paginaComCliques({ cliques: true });
  await setImmediate();
  p.registro.parar();
  assert.equal(p.ouvintes.has("click"), false);
});

test("escoar(): manda já o que está na fila e abre a próxima com a página atual", async () => {
  const p = pagina({ caminho: "/painel?x=1" });
  await setImmediate();
  p.registro.navegar("/antes");
  p.registro.navegar("/painel");
  p.registro.escoar(); // entra no "Ver como"
  p.registro.navegar("/painel"); // mesma tela: não repete
  p.registro.escoar(); // sai sem ter mudado de tela
  await setImmediate();
  assert.deepEqual(
    p.corpos.slice(1).map((c) => c.paginas.map((x) => x.caminho)),
    [["/antes", "/painel"], ["/painel"]],
  );
  p.registro.parar();
  p.registro.escoar();
  await setImmediate();
  assert.equal(p.corpos.length, 3);
});

test("escoar(): interação durante a troca não manda a página nova antes do intervalo", async () => {
  const p = pagina();
  await setImmediate();
  p.avancar(INTERVALO_AVISO_MS);
  p.registro.escoar(); // fila vazia
  p.interagir();
  await setImmediate();
  assert.equal(p.corpos.length, 1);
  p.avancar(INTERVALO_AVISO_MS);
  p.interagir();
  await setImmediate();
  assert.deepEqual(p.corpos[1].paginas.map((x) => x.caminho), ["/dashboard"]);
  p.registro.parar();
});
