// Ao vivo: o que acontece quando não liga ou cai no meio (servidor, microfone e Google de mentira).
import test from 'node:test';
import assert from 'node:assert/strict';

let comInternet = true;
let microfone = async () => ({ getTracks: () => [{ stop() {} }] });
globalThis.window = globalThis;
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = () => {};
Object.defineProperty(globalThis, 'navigator', {
  value: { get onLine() { return comInternet; }, mediaDevices: { getUserMedia: () => microfone() } }, configurable: true
});

/** A ligação com o Google. `google` diz o que ela faz depois de receber o primeiro pedido. */
let google;
globalThis.WebSocket = class {
  static OPEN = 1;
  readyState = 1;
  constructor() { queueMicrotask(() => this.onopen()); }
  send(texto) { google(this, JSON.parse(texto)); }
  close() {}
};
const aceita = (ws) => ws.onmessage({ data: JSON.stringify({ setupComplete: {} }) });
const recusa = (motivo) => (ws) => ws.onclose({ code: 1008, reason: motivo });

const { AtomLive, codigoDaQueda } = await import('../public/js/live.js');

const ligar = async ({ sessao = { success: true, auth: 'key', model: 'modelo-de-voz' }, google: g = aceita, ...opcoes } = {}) => {
  const visto = { estados: [], erro: null, queda: null, acabando: 0, sessoes: [] };
  google = g;
  globalThis.fetch = async (url, { body }) => {
    visto.sessoes.push(JSON.parse(body));
    return new Response(JSON.stringify(sessao), { status: sessao.success ? 200 : 400 });
  };
  const live = new AtomLive({
    onState: (e) => visto.estados.push(e), onError: (e) => { visto.erro = e; }, onClose: (e) => { visto.queda = e; }, onEnding: () => { visto.acabando++; }
  });
  live.startPlayback = async () => {}; // sem alto-falante nem microfone de verdade no teste
  live.startMic = async () => {};
  await live.start({ sessionKey: 'chave', ...opcoes });
  return { live, visto };
};

test('a frase em inglês do Google vira um motivo que a tela sabe explicar', () => {
  assert.equal(codigoDaQueda('You exceeded your current quota, please check your plan'), 'limite');
  assert.equal(codigoDaQueda('API key not valid. Please pass a valid API key.'), 'chave_recusada');
  assert.equal(codigoDaQueda('Request had invalid authentication credentials: UNAUTHENTICATED'), 'chave_recusada');
  assert.equal(codigoDaQueda('models/x is not found for API version v1beta'), 'modelo_indisponivel');
  assert.equal(codigoDaQueda('Internal error encountered.'), 'servico_fora');
  assert.equal(codigoDaQueda(''), 'servico_fora');
  assert.equal(codigoDaQueda(undefined), 'servico_fora');
});

test('ligou: fica ouvindo e não mostra erro', async () => {
  const { live, visto } = await ligar();
  assert.equal(live.active, true);
  assert.deepEqual(visto.estados, ['CONNECTING', 'LISTENING']);
  assert.equal(visto.erro, null);
});

test('caiu no meio: avisa uma vez só, com o motivo, e desliga', async () => {
  const { live, visto } = await ligar();
  const ws = live.ws;
  ws.onclose({ code: 1011, reason: 'Resource exhausted' });
  assert.equal(live.active, false);
  assert.deepEqual(visto.queda, { provider: 'google', code: 'limite' });
  visto.queda = null;
  live.drop({ code: 'sem_internet' }); // a internet também caiu: a pessoa já foi avisada
  assert.equal(visto.queda, null);
});

test('quem encerra é a pessoa: não aparece aviso de queda', async () => {
  const { live, visto } = await ligar();
  live.stop();
  assert.equal(visto.queda, null);
  assert.equal(visto.estados.at(-1), 'OFF');
});

test('o Google avisa antes do limite de tempo da conversa', async () => {
  const { live, visto } = await ligar();
  live.handle({ goAway: { timeLeft: '30s' } });
  assert.equal(visto.acabando, 1);
  assert.equal(live.active, true, 'a conversa segue até cair');
});

test('microfone negado: nem chama o servidor', async () => {
  microfone = async () => { throw new DOMException('Permission denied', 'NotAllowedError'); };
  const { visto } = await ligar();
  assert.equal(visto.erro.code, 'microfone');
  assert.equal(visto.erro.nome, 'NotAllowedError');
  assert.equal(visto.sessoes.length, 0);
  microfone = async () => ({ getTracks: () => [] });
});

test('não ligou: chave recusada, sem internet e servidor fora são avisos diferentes', async () => {
  const chave = await ligar({ google: recusa('API key not valid') });
  assert.equal(chave.visto.erro.code, 'chave_recusada');
  assert.equal(chave.visto.sessoes.length, 1, 'chave errada não adianta tentar de novo');
  assert.equal((await ligar({ sessao: { success: false, code: 'limite_do_site', minutes: 12 } })).visto.erro.minutes, 12);

  const semServidor = async () => { globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); }; const v = {}; const live = new AtomLive({ onError: (e) => { v.erro = e; } }); await live.start({}); return v.erro.code; };
  assert.equal(await semServidor(), 'servidor_fora');
  comInternet = false;
  assert.equal(await semServidor(), 'sem_internet');
  comInternet = true;
});

test('o modelo mais novo não abre com a chave: tenta uma vez o seguinte', async () => {
  let vez = 0;
  const { live, visto } = await ligar({ google: (ws) => (vez++ ? aceita(ws) : recusa('model is not found')(ws)) });
  assert.deepEqual(visto.sessoes.map((s) => s.reserva), [false, true]);
  assert.equal(visto.erro, null);
  assert.equal(live.active, true);

  const nunca = await ligar({ google: recusa('model is not found') });
  assert.equal(nunca.visto.sessoes.length, 2, 'só duas tentativas');
  assert.equal(nunca.visto.erro.code, 'modelo_indisponivel');
});

const PARALELO = { success: true, auth: 'key', model: 'gemini-live-1', paralelo: true, idioma: 'pt-BR' };
const guardando = (caixa) => (ws, pedido) => { caixa.push(pedido); if (pedido.setup) aceita(ws); };
const FUNCOES = [{ name: 'buscar_artigos' }];

test('a conversa segue enquanto a pesquisa roda, e a voz fala português do Brasil', async () => {
  const caixa = [];
  const { live } = await ligar({ sessao: PARALELO, voice: 'Kore', functions: FUNCOES, google: guardando(caixa) });
  const { setup } = caixa[0];
  assert.equal(setup.tools[1].functionDeclarations[0].behavior, 'NON_BLOCKING');
  assert.equal(setup.generationConfig.speechConfig.languageCode, 'pt-BR');
  assert.equal(setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Kore');
  live.responder({ id: '7', name: 'buscar_artigos' }, { ok: true });
  assert.deepEqual(caixa.at(-1).toolResponse.functionResponses, [{ id: '7', name: 'buscar_artigos', response: { result: { ok: true } }, scheduling: 'WHEN_IDLE' }]);
});

test('modelo que não sabe esperar não recebe campos que ele recusa', async () => {
  const caixa = [];
  const { live } = await ligar({ functions: FUNCOES, google: guardando(caixa) });
  assert.equal('behavior' in caixa[0].setup.tools[1].functionDeclarations[0], false);
  assert.equal('languageCode' in caixa[0].setup.generationConfig.speechConfig, false);
  live.responder({ id: '7', name: 'buscar_artigos' }, { ok: true });
  assert.equal('scheduling' in caixa.at(-1).toolResponse.functionResponses[0], false);
});

test('falou por cima da pesquisa: o resultado ainda chega, como mensagem', async () => {
  const caixa = [];
  const { live } = await ligar({ sessao: PARALELO, google: guardando(caixa) });
  live.handle({ toolCallCancellation: { ids: ['7'] } });
  live.responder({ id: '7', name: 'buscar_artigos' }, { artigos: ['Attention Is All You Need'] });
  assert.equal(caixa.at(-1).toolResponse, undefined);
  assert.match(JSON.stringify(caixa.at(-1)), /Attention Is All You Need/);
});

test('ao trocar a voz no meio da fala, o que foi dito fica guardado uma vez só', async () => {
  const { live } = await ligar();
  const falas = [];
  live.h.onTurn = (u, a) => falas.push([u, a]);
  live.userText = 'oi'; live.atomText = 'Olá, tudo';
  live.fecharVez(); live.stop(true);
  assert.deepEqual(falas, [['oi', 'Olá, tudo']]);
});

test('Gastar menos pede para o Google esquecer o começo; sem ele, o pedido não muda', async () => {
  const pedidos = [];
  const anota = (ws, msg) => { if (msg.setup) pedidos.push(msg.setup); aceita(ws); };
  await ligar({ google: anota });
  await ligar({ google: anota, economia: true });
  assert.equal(pedidos[0].contextWindowCompression, undefined);
  assert.ok(pedidos[1].contextWindowCompression.slidingWindow.targetTokens < pedidos[1].contextWindowCompression.triggerTokens);
});
