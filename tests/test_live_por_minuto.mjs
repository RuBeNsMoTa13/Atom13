// Ao vivo cobrado por minuto: Grok, Gemini Duplex e GPT Live (serviços de mentira).
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis;
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = () => {};
Object.defineProperty(globalThis, 'navigator', {
  value: { onLine: true, mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } }, configurable: true
});
let servidor, abrir;
globalThis.WebSocket = class {
  static OPEN = 1;
  readyState = 1;
  constructor(url, protocolos) { Object.assign(this, { url, protocolos }); queueMicrotask(() => { this.onopen?.(); abrir?.(this); }); }
  chega(msg) { this.onmessage?.({ data: JSON.stringify(msg) }); }
  send(texto) { servidor(this, JSON.parse(texto)); }
  close() { this.fechado = true; }
};
const { AtomLiveGrok } = await import('../public/js/live-grok.js');
const { AtomLiveDuplex } = await import('../public/js/live-duplex.js');
const { AtomLiveGPTLive } = await import('../public/js/live-gpt-live.js');

const nova = (Classe) => {
  const v = { turnos: [], usos: [], pedidos: [], mandou: [], erro: null, queda: null };
  const live = new Classe({
    onTurn: (u, a) => v.turnos.push([u, a]), onUso: (u) => v.usos.push(u), onToolCall: (c) => v.pedidos.push(...c),
    onError: (e) => { v.erro = e; }, onClose: (e) => { v.queda = e; }
  });
  live.startPlayback = async () => {};
  live.startMic = async () => {};
  live.playPcm = () => { live.playing = true; v.tocou = (v.tocou || 0) + 1; };
  return { live, v };
};
const FUNCOES = [{ name: 'f', description: 'd', parameters: { type: 'OBJECT', properties: {} } }];
const gastou = (v) => v.usos.reduce((t, u) => t + u.custo, 0);
const perto = (a, b) => assert.ok(Math.abs(a - b) < 1e-4, `${a} devia ser ${b}`);

const ligarGrok = async () => {
  const { live, v } = nova(AtomLiveGrok);
  abrir = (ws) => ws.chega({ type: 'session.created' });
  servidor = (ws, msg) => { v.mandou.push(msg); if (msg.type === 'session.update') ws.chega({ type: 'session.updated' }); };
  globalThis.fetch = async () => new Response(JSON.stringify({ success: true, model: 'grok-voice-3.0', token: 'tk', por_minuto: 0.08, por_texto: 0.004 }));
  await live.start({ sessionKey: 'xai-1', functions: FUNCOES });
  return { live, v };
};

test('Grok: liga com a chave curta, junta a fala e roda a função pedida', async () => {
  const { live, v } = await ligarGrok();
  assert.deepEqual(live.ws.protocolos, ['xai-client-secret.tk']);
  assert.equal(v.mandou[0].session.tools[0].parameters.type, 'object');
  const ev = (type, m) => live.ws.chega({ type, ...m });
  ev('input_audio_buffer.committed', { item_id: 'a' });
  ev('conversation.item.input_audio_transcription.updated', { item_id: 'a', transcript: 'Oi' });
  ev('conversation.item.input_audio_transcription.updated', { item_id: 'a', transcript: 'Oi, Atom' });
  ev('conversation.item.input_audio_transcription.completed', { item_id: 'a', transcript: 'Oi, Atom' });
  ev('response.created', { response: { id: 'r' } });
  ev('response.output_audio_transcript.delta', { response_id: 'r', delta: 'Vou ver.' });
  ev('response.function_call_arguments.done', { response_id: 'r', call_id: 'c', name: 'f', arguments: '{"x":1}' });
  ev('response.done', { response: { id: 'r', status: 'completed' } });
  assert.deepEqual(v.turnos, [['Oi, Atom', 'Vou ver.']]);
  assert.deepEqual(v.pedidos, [{ id: 'c', name: 'f', args: { x: 1 } }]);
  live.responder(v.pedidos[0], { ok: true });
  assert.deepEqual(v.mandou.slice(1).map((m) => m.type), ['conversation.item.create', 'response.create']);
  live.contadoAte -= 60000;
  live.stop(true);
  perto(gastou(v), 0.084); // um minuto e um texto
});

const ligarDuplex = async () => {
  const { live, v } = nova(AtomLiveDuplex);
  abrir = null;
  servidor = (ws, msg) => { v.mandou.push(msg); if (msg.event_type === 'interaction.connect') ws.chega({ events: [{ event_type: 'interaction.connected' }] }); };
  globalThis.fetch = async (url, { body }) => {
    v.corpo = JSON.parse(body);
    return new Response(JSON.stringify({ success: true, model: 'gemini-live-duplex-1', conversa: 'i1', token: 'auth_tokens/t', por_minuto: 0.09, video_por_minuto: 0.015, raciocinio: { entrada: 1.5, cache: 0.075, saida: 7.5 } }));
  };
  await live.start({ sessionKey: 'AQ.1', systemPrompt: 'Oi', functions: FUNCOES });
  return { live, v };
};
const som = (valor, segundos = 0.2) => Buffer.from(new Int16Array(24000 * segundos).fill(valor).buffer).toString('base64');

test('Duplex: a conversa, as funções e a conta', async () => {
  const { live, v } = await ligarDuplex();
  assert.equal(v.corpo.instrucoes, 'Oi');
  assert.deepEqual(v.mandou, [{ event_type: 'interaction.connect', id: 'i1' }]);
  const ev = (event_type, m) => live.ws.chega({ event_type, ...m });
  ev('output.transcript.start', { transcript_id: 'u', source: 'user' });
  ev('output.transcript.delta', { transcript_id: 'u', text: 'O quê', transcription_type: 'interim' });
  ev('output.transcript.delta', { transcript_id: 'u', text: 'Que horas são?', transcription_type: 'final' });
  ev('output.transcript.stop', { transcript_id: 'u' });
  ev('output.transcript.start', { transcript_id: 'm', source: 'model' });
  ev('output.transcript.delta', { transcript_id: 'm', text: 'Três.', transcription_type: 'final' });
  ev('output.transcript.stop', { transcript_id: 'm' });
  assert.deepEqual(v.turnos, [['Que horas são?', 'Três.']]);
  ev('function_call', { call_id: 'c', name: 'f', arguments: { x: 1 } });
  live.responder(v.pedidos[0], { ok: true });
  assert.deepEqual(v.mandou.at(-1), { event_type: 'function_result', call_id: 'c', name: 'f', is_error: false, result: { ok: true } });
  // o total de tokens vem acumulado
  ev('interaction.status_update', { usage: { total_input_tokens: 10000, total_output_tokens: 1000 } });
  ev('interaction.status_update', { usage: { total_input_tokens: 20000, total_output_tokens: 2000 } });
  live.sendFrame('data:image/jpeg;base64,AA');
  live.contadoAte -= 60000;
  live.stop(true);
  perto(gastou(v), 0.09 + 0.045 + 0.00025);
  assert.equal(v.mandou.at(-1).event_type, 'interaction.cancel'); // para de cobrar na hora
});

test('Duplex: silêncio comprido não conta como fala', async () => {
  const { live, v } = await ligarDuplex();
  const toca = (valor) => live.ws.chega({ event_type: 'output.audio.append', data: som(valor) });
  toca(0);
  assert.equal(v.tocou, undefined);
  toca(5000); toca(0); toca(0); toca(0); toca(0); toca(0);
  assert.equal(v.tocou, 4); // a fala e a pausa curta
  live.stop(true);
});

test('Duplex: o Google pede outra conexão e a conversa segue', async () => {
  const { live, v } = await ligarDuplex();
  const velha = live.ws;
  velha.chega({ event_type: 'interaction.requires_reconnection' });
  await new Promise((r) => setTimeout(r, 5));
  assert.notEqual(live.ws, velha);
  assert.ok(velha.fechado && live.active && !v.queda);
  live.stop(true);
});

test('GPT Live: só continua com todas as funções respondidas, e o modelo de apoio entra na conta', () => {
  const { live, v } = nova(AtomLiveGPTLive);
  live.canal = { readyState: 'open', send: (t) => v.mandou.push(JSON.parse(t)) };
  live.apoio = { modelo: 'gpt-6-luna', preco: { entrada: 0.1, saida: 0.5 } };
  const pedir = (id) => live.handle({ type: 'response.event', event: { type: 'response.output_item.done', item: { type: 'function_call', call_id: id, name: 'f', arguments: '{}' } } });
  pedir('1'); pedir('2');
  live.responder(v.pedidos[0], { ok: 1 });
  live.responder(v.pedidos[1], { ok: 2 });
  assert.deepEqual(v.mandou.map((m) => m.type), ['response.item.create', 'response.item.create', 'response.create']);
  live.handle({ type: 'response.event', event: { type: 'response.completed', response: { usage: { input_tokens: 100, output_tokens: 5 } } } });
  assert.deepEqual([v.usos[0].modelo, v.usos[0].entrada], ['gpt-6-luna', 100]);
  live.handle({ type: 'session.input_transcript.delta', delta: 'Oi' });
  live.handle({ type: 'session.output_transcript.delta', delta: 'Olá' });
  live.handle({ type: 'session.input_transcript.delta', delta: 'Tudo bem?' });
  assert.deepEqual(v.turnos, [['Oi', 'Olá']]);
});
