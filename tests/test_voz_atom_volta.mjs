// A voz do Atom se levanta sozinha: internet que cai, placa ocupada, troca de voz. Nada disso pode exigir recarregar a página.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ARQUIVOS, VozDoAtom } from '../public/js/voz-atom.js';

const reais = structuredClone(ARQUIVOS);
const conteudo = (nome) => Uint8Array.from({ length: 1000 }, (_, i) => (i + nome.length) % 251);
const respira = async (n = 60) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

/** Um aparelho de mentira: guarda arquivos, tem placa e gera som. Cada teste estraga uma parte. */
function aparelho(t, { rede, placa, abre, guardado = new Map(), lembrado = null, saveData = false } = {}) {
  for (const k of Object.keys(ARQUIVOS)) ARQUIVOS[k] = [reais[k][0], 1000];
  t.after(() => Object.assign(ARQUIVOS, reais));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(console, 'warn', () => {});
  const a = { pedidos: [], operarios: [], guardado, memoria: new Map(lembrado ? [['atom_voz_boa', lembrado]] : []) };
  const caminho = (u) => new URL(u, 'http://atom').pathname;
  const loja = {
    keys: async () => [...guardado.keys()].map((p) => ({ url: `http://atom${p}` })),
    match: async (u) => guardado.has(u) ? new Response(guardado.get(u)) : undefined,
    put: async (u, r) => { guardado.set(u, new Uint8Array(await r.arrayBuffer())); },
    delete: async (u) => guardado.delete(caminho(u.url || u))
  };
  const inteiro = (url) => new Response(conteudo(url));
  const trocas = {
    localStorage: { getItem: (k) => a.memoria.get(k) ?? null, setItem: (k, v) => a.memoria.set(k, v) },
    caches: { keys: async () => ['atom-voz-1'], open: async () => loja, delete: async () => true },
    navigator: { gpu: { requestAdapter: async () => placa ? placa() : {} }, connection: { saveData } },
    fetch: async (url, opcoes) => { a.pedidos.push([url, opcoes?.headers?.Range]); return rede ? rede(url, opcoes, inteiro) : inteiro(url); },
    Worker: class {
      constructor() { this.recebidas = []; a.operarios.push(this); }
      postMessage(m) {
        this.recebidas.push(m);
        if (m.tipo === 'prepara') { const r = abre ? abre(a.operarios.length) : { tipo: 'pronta' }; if (r) setImmediate(() => this.diz(r)); }
      }
      diz(data) { if (!this.morto) this.onmessage({ data }); }
      terminate() { this.morto = true; }
    }
  };
  for (const [nome, valor] of Object.entries(trocas)) {
    const antes = Object.getOwnPropertyDescriptor(globalThis, nome);
    Object.defineProperty(globalThis, nome, { value: valor, configurable: true, writable: true });
    t.after(() => antes ? Object.defineProperty(globalThis, nome, antes) : delete globalThis[nome]);
  }
  a.voz = new VozDoAtom();
  a.passa = async (ms) => { t.mock.timers.tick(ms); await respira(); };
  return a;
}
const jaBaixada = () => new Map(Object.values(reais).map(([n]) => [`/voz/${n}`, conteudo(n)]));
const contexto = { currentTime: 0, createBuffer: () => ({ duration: 1, copyToChannel() {} }), createBufferSource: () => ({ connect() {}, start() {}, stop() {} }) };
const falar = (voz) => {
  const r = { comecou: 0, falhou: 0 };
  const fala = voz.comecar(contexto, null, { aoComecar: () => r.comecou++, aoAcabar() {}, aoFalhar: () => r.falhou++ });
  fala.dizer('Oi, tudo bem?');
  fala.fim();
  return r;
};

test('a internet falhou: baixa sozinha de novo e continua de onde parou', async (t) => {
  let cai = true;
  const a = aparelho(t, { rede: (url, o, inteiro) => {
    const de = Number(/bytes=(\d+)/.exec(o?.headers?.Range)?.[1] || 0);
    if (de) return new Response(conteudo(url).slice(de), { status: 206 });
    if (!cai) return inteiro(url);
    cai = false;
    let n = 0;
    return new Response(new ReadableStream({ pull(c) { if (n++) c.error(new Error('caiu')); else c.enqueue(conteudo(url).slice(0, 400)); } }));
  } });
  a.voz.garantir();
  await respira();
  assert.equal(a.voz.estado, 'erro');
  await a.passa(1500);
  assert.equal(a.voz.estado, 'pronta');
  assert.deepEqual(a.pedidos[1], ['/voz/fala.onnx', 'bytes=400-']);
  assert.deepEqual([...a.guardado.get('/voz/fala.onnx')], [...conteudo('/voz/fala.onnx')], 'o arquivo emendado está inteiro');
  assert.equal(a.voz.baixado, 4000);
});

test('a internet parou sem avisar: desiste daquele pedido e tenta outro', async (t) => {
  let parada = true;
  const a = aparelho(t, { rede: (url, o, inteiro) => {
    if (!parada) return inteiro(url);
    parada = false;
    return new Promise((_, nao) => o.signal.addEventListener('abort', () => nao(o.signal.reason)));
  } });
  a.voz.garantir();
  await respira();
  assert.equal(a.voz.estado, 'baixando');
  await a.passa(20000);
  assert.equal(a.voz.estado, 'erro');
  await a.passa(1500);
  assert.equal(a.voz.estado, 'pronta');
});

test('chamada várias vezes no meio do download, baixa cada arquivo uma vez só', async (t) => {
  const a = aparelho(t);
  for (let i = 0; i < 5; i++) { a.voz.garantir({ insistir: i % 2 === 0 }); await respira(2); }
  await respira();
  a.voz.garantir({ insistir: true });
  await respira();
  assert.equal(a.voz.estado, 'pronta');
  assert.equal(a.pedidos.length, 4);
  assert.equal(a.operarios.length, 1);
});

test('já baixada: não usa a internet, e a fala pedida enquanto ela abre sai na voz do Atom', async (t) => {
  const a = aparelho(t, { guardado: jaBaixada(), lembrado: 'atom-voz-1' });
  a.voz.garantir();
  assert.ok(a.voz.atende);
  const r = falar(a.voz);
  await respira();
  assert.equal(a.pedidos.length, 0);
  assert.deepEqual(a.operarios[0].recebidas.map((m) => m.tipo), ['prepara', 'pedido', 'dizer']);
  a.operarios[0].diz({ tipo: 'som', pedido: a.operarios[0].recebidas[1].pedido, som: new Float32Array(10), ultimo: true });
  assert.deepEqual(r, { comecou: 1, falhou: 0 });
});

test('a placa não respondeu na hora: tenta de novo; sem placa mesmo, desiste até a pessoa pedir', async (t) => {
  let vezes = 0;
  const a = aparelho(t, { placa: () => (++vezes < 3 ? null : {}) });
  a.voz.garantir();
  await respira();
  await a.passa(1500);
  await a.passa(5000);
  assert.equal(a.voz.estado, 'pronta');

  const b = aparelhoSemPlaca(t);
  b.garantir();
  for (const ms of [0, 1500, 5000, 60000]) { t.mock.timers.tick(ms); await respira(); }
  assert.equal(b.estado, 'indisponivel');
});
function aparelhoSemPlaca() {
  navigator.gpu.requestAdapter = async () => null;
  return new VozDoAtom();
}

test('a placa estava ocupada na medida: mede outra vez antes de desistir', async (t) => {
  const a = aparelho(t, { abre: (n) => ({ tipo: n === 1 ? 'lenta' : 'pronta' }) });
  a.voz.garantir();
  await respira();
  assert.equal(a.voz.estado, 'erro');
  await a.passa(15000);
  assert.equal(a.voz.estado, 'pronta');
  assert.equal(a.pedidos.length, 4, 'não baixa de novo');
});

test('caiu depois de pronta: abre de novo e a mesma fala ainda sai na voz do Atom', async (t) => {
  const a = aparelho(t);
  a.voz.garantir();
  await respira();
  const r = falar(a.voz);
  a.operarios[0].diz({ tipo: 'falhou', pedido: 1, texto: 'placa perdida' });
  await respira();
  assert.equal(a.voz.estado, 'pronta');
  assert.deepEqual(a.operarios[1].recebidas.map((m) => m.tipo), ['prepara', 'pedido', 'dizer']);
  assert.equal(r.falhou, 0);
  a.operarios[1].diz({ tipo: 'falhou', pedido: 1, texto: 'placa perdida' });
  assert.equal(r.falhou, 1, 'na segunda vez, não deixa a pessoa esperando');
  await a.passa(1500);
  assert.equal(a.voz.estado, 'pronta');
});

test('travou ao abrir: a fala não espera para sempre, e a voz recomeça', async (t) => {
  const a = aparelho(t, { guardado: jaBaixada(), lembrado: 'atom-voz-1', abre: (n) => n > 1 && { tipo: 'pronta' } });
  a.voz.garantir();
  const r = falar(a.voz);
  await respira();
  await a.passa(10000);
  assert.equal(r.falhou, 1);
  await a.passa(50000);
  assert.equal(a.voz.estado, 'erro');
  await a.passa(1500);
  assert.equal(a.voz.estado, 'pronta');
});

test('com a economia de dados do aparelho ligada, só baixa se a pessoa pedir', async (t) => {
  const a = aparelho(t, { saveData: true });
  a.voz.garantir();
  await respira();
  assert.equal(a.voz.estado, 'falta');
  assert.equal(a.pedidos.length, 0);
  a.voz.garantir();
  assert.equal(a.voz.estado, 'falta', 'continua sabendo que falta baixar na hora de falar, para poder avisar');
  a.voz.garantir({ insistir: true });
  await respira();
  assert.equal(a.voz.estado, 'pronta');
});

test('arquivo com tamanho errado não vira download sem fim', async (t) => {
  const a = aparelho(t, { rede: () => new Response(new Uint8Array(1500)) });
  a.voz.garantir();
  await respira();
  for (let i = 0; i < 60; i++) await a.passa(1000);
  assert.ok(a.pedidos.length <= 5, String(a.pedidos.length));
});
