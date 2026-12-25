import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = { location: { origin: 'http://atom.teste' } };
let comInternet = true;
Object.defineProperty(globalThis, 'navigator', { value: { get onLine() { return comInternet; } }, configurable: true });
const { AtomAPI } = await import('../public/js/api.js');

/** Servidor de mentira: devolve os pedaços na ordem. `cai` = a conexão morre depois deles. */
const responder = (pedacos, { status = 200, cai = false } = {}) => {
  globalThis.fetch = async (url, opcoes) => {
    responder.pedido = JSON.parse(opcoes.body);
    const fila = [...pedacos];
    const corpo = new ReadableStream({
      pull(c) {
        if (fila.length) return c.enqueue(new TextEncoder().encode(fila.shift()));
        cai ? c.error(new TypeError('network error')) : c.close();
      }
    });
    return new Response(corpo, { status });
  };
};
const ev = (tipo, dados = {}) => `data: ${JSON.stringify({ type: tipo, ...dados })}\n\n`;
const conversar = async (extra = {}) => {
  const visto = { texto: '', fim: null, erro: null, comando: null, trocou: null };
  await AtomAPI.chatStream({
    messages: [], model: 'x', ...extra,
    onToken: (t) => { visto.texto += t; },
    onDone: (t) => { visto.fim = t; },
    onError: (e) => { visto.erro = e; },
    onConfirmCommand: (e) => { visto.comando = e; },
    onModelChanged: (e) => { visto.trocou = e; }
  });
  return visto;
};

test('resposta inteira chega mesmo com os pedaços cortados no meio', async () => {
  const tudo = ev('token', { content: 'Olá, ' }) + ev('token', { content: 'Rubens' }) + ev('stream_end', { full_content: 'Olá, Rubens' });
  responder([tudo.slice(0, 30), tudo.slice(30, 71), tudo.slice(71)]);
  const v = await conversar();
  assert.equal(v.texto, 'Olá, Rubens');
  assert.equal(v.fim, 'Olá, Rubens');
  assert.equal(v.erro, null);
});

test('resposta que para no meio vira aviso, em vez de ficar pensando para sempre', async () => {
  responder([ev('token', { content: 'Come' })]);
  assert.equal((await conversar()).erro.code, 'interrompida');
  responder([ev('token', { content: 'Come' })], { cai: true });
  assert.equal((await conversar()).erro.code, 'interrompida');
});

test('sem internet e servidor fora do ar são avisos diferentes', async () => {
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  comInternet = false;
  assert.equal((await conversar()).erro.code, 'sem_internet');
  comInternet = true;
  assert.equal((await conversar()).erro.code, 'servidor_fora');
  assert.equal((await AtomAPI.listProviderModels('google')).code, 'servidor_fora');
});

test('o erro do servidor chega com o nome e os detalhes', async () => {
  responder([ev('error', { code: 'limite', provider: 'google', per_day: true })]);
  const { erro } = await conversar();
  assert.equal(erro.code, 'limite');
  assert.equal(erro.per_day, true);
  responder(['{"detail":"grande demais"}'], { status: 413 });
  assert.equal((await conversar()).erro.code, 'conversa_longa');
});

test('comando perigoso chega como pergunta e a aprovação volta com o número dele', async () => {
  responder([ev('confirm_command', { id: 'c1', command: 'del x', dangerous: true }), ev('stream_end', { full_content: '' })]);
  const v = await conversar();
  assert.deepEqual([v.comando.id, v.comando.command, v.erro], ['c1', 'del x', null]);
  responder([ev('stream_end', { full_content: 'ok' })]);
  await conversar({ command_id: 'c1' });
  assert.equal(responder.pedido.command_id, 'c1');
});

test('interromper não vira erro', async () => {
  const parar = new AbortController();
  globalThis.fetch = async () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(ev('token', { content: 'a' }))); } }));
  const resposta = conversar({ signal: parar.signal });
  setTimeout(() => parar.abort(), 20);
  assert.equal((await resposta).erro, null);
});

test('modelo do Ollama que não terminou de baixar avisa', async () => {
  responder(['data: {"status":"baixando","percent":10}\n\n']);
  const passos = [];
  await AtomAPI.pullModel('llama3.2:3b', (p) => passos.push(p));
  assert.equal(passos.at(-1).status, 'error');
  assert.equal(passos.at(-1).done, true);
});
