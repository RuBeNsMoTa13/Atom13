// Ao vivo com o GPT: a ligação, a conta e a ordem da conversa (OpenAI de mentira).
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis;
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = () => {};
Object.defineProperty(globalThis, 'navigator', {
  value: { onLine: true, mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } }, configurable: true
});

let servidor;
globalThis.WebSocket = class {
  static OPEN = 1;
  readyState = 1;
  constructor(url, protocolos) { Object.assign(this, { url, protocolos }); queueMicrotask(() => this.chega({ type: 'session.created' })); }
  chega(msg) { this.onmessage?.({ data: JSON.stringify(msg) }); }
  send(texto) { servidor(this, JSON.parse(texto)); }
  close() {}
};

const { AtomLiveGPT, codigoDoGpt, funcoesParaOGpt, usoDoGpt } = await import('../public/js/live-gpt.js');
const { LIGACOES, custoDeDez } = await import('../public/js/ligacoes.js');

const MINI = { entrada: 0.6, cache: 0.06, cache_audio: 0.3, saida: 2.4, audio_entrada: 10, audio_saida: 20, imagem_entrada: 0.8 };
const SESSAO = { success: true, model: 'gpt-realtime-2.1-mini', token: 'ek_1', preco: MINI, transcricao: { modelo: 'gpt-transcribe', por_minuto: 0.0045 } };

const ligar = async ({ aceita = true, ...opcoes } = {}) => {
  const v = { mandou: [], turnos: [], usos: [], pedidos: [], erro: null, queda: null, sessoes: 0 };
  servidor = (ws, msg) => {
    v.mandou.push(msg);
    if (msg.type === 'session.update') ws.chega(aceita ? { type: 'session.updated' } : { type: 'error', error: { code: 'insufficient_quota' } });
  };
  globalThis.fetch = async (url, { body }) => { v.sessoes++; v.corpo = JSON.parse(body); return new Response(JSON.stringify(SESSAO)); };
  const live = new AtomLiveGPT({
    onTurn: (u, a) => v.turnos.push([u, a]), onUso: (u) => v.usos.push(u), onToolCall: (c) => v.pedidos.push(...c),
    onError: (e) => { v.erro = e; }, onClose: (e) => { v.queda = e; }
  });
  live.startPlayback = async () => {};
  live.startMic = async () => {};
  live.pedido = 'gpt-realtime-2.1-mini';
  await live.start({ sessionKey: 'sk', voice: 'cedar', ...opcoes });
  v.mandou.length = aceita ? 1 : v.mandou.length;
  return { live, v, tipos: () => v.mandou.slice(1).map((m) => m.type) };
};

test('liga direto na OpenAI com a chave curta, no modelo e na voz escolhidos', async () => {
  const { live, v } = await ligar({ functions: [{ name: 'f', description: 'd', parameters: { type: 'OBJECT', properties: { type: { type: 'STRING' } } } }] });
  assert.equal(live.active, true);
  assert.deepEqual([v.corpo.provider, v.corpo.model], ['openai', 'gpt-realtime-2.1-mini']);
  assert.match(live.ws.url, /model=gpt-realtime-2\.1-mini$/);
  assert.deepEqual(live.ws.protocolos, ['realtime', 'openai-insecure-api-key.ek_1']);
  const { session } = v.mandou[0];
  assert.equal(session.audio.output.voice, 'cedar');
  assert.equal('truncation' in session, false);
  assert.deepEqual(session.tools[0].parameters, { type: 'object', properties: { type: { type: 'string' } } });
  live.stop(true);
});

test('Gastar menos corta o começo da conversa', async () => {
  const { live, v } = await ligar({ economia: true });
  assert.equal(v.mandou[0].session.truncation.token_limits.post_instructions, 8000);
  live.stop(true);
});

test('sem saldo: diz isso e não tenta o modelo mais caro', async () => {
  const { v } = await ligar({ aceita: false });
  assert.deepEqual([v.erro.code, v.erro.provider, v.sessoes], ['sem_saldo', 'openai', 1]);
});

test('a conta separa texto, som e o desconto de cada um', () => {
  const uso = usoDoGpt({
    input_tokens: 3000, output_tokens: 600,
    input_token_details: { text_tokens: 1000, audio_tokens: 2000, cached_tokens: 2400, cached_tokens_details: { text_tokens: 900, audio_tokens: 1500 } },
    output_token_details: { text_tokens: 100, audio_tokens: 500 }
  }, 'm', MINI, 0.001);
  const certo = (100 * 0.6 + 900 * 0.06 + 500 * 10 + 1500 * 0.3 + 100 * 2.4 + 500 * 20) / 1e6 + 0.001;
  assert.ok(Math.abs(uso.custo - certo) < 1e-12);
  assert.equal(usoDoGpt({ input_tokens: 1 }, 'm', null).custo, undefined, 'sem preço não é grátis');
});

test('o texto da pessoa chega depois da resposta e mesmo assim entra antes na conversa', async () => {
  const { live, v } = await ligar();
  live.handle({ type: 'input_audio_buffer.committed', item_id: 'a' });
  live.handle({ type: 'response.created', response: { id: 'r1' } });
  live.handle({ type: 'response.output_audio_transcript.delta', response_id: 'r1', delta: 'Oi!' });
  live.handle({ type: 'response.done', response: { id: 'r1', status: 'completed', usage: { input_tokens: 10, output_tokens: 5 } } });
  assert.deepEqual(v.turnos, []);
  live.handle({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'a', transcript: 'Olá', usage: { type: 'duration', seconds: 60 } });
  assert.deepEqual(v.turnos, [['Olá', 'Oi!']]);
  live.stop(true);
  assert.equal(v.usos.length, 2);
  assert.ok(Math.abs(v.usos[1].custo - 0.0045) < 1e-12, 'a transcrição que sobrou entra na conta ao desligar');
});

test('a pessoa interrompe: o resto da resposta é ignorado e a fala fica cortada', async () => {
  const { live, v } = await ligar();
  live.handle({ type: 'response.created', response: { id: 'r1' } });
  live.handle({ type: 'response.output_audio_transcript.delta', response_id: 'r1', delta: 'Era uma vez' });
  Object.assign(live, { playing: true, falaAtual: 'i1', outCtx: { currentTime: 2 }, tocado: [[1, 0.5], [1.5, 3]] });
  live.handle({ type: 'input_audio_buffer.speech_started' });
  assert.deepEqual(v.mandou.at(-1), { type: 'conversation.item.truncate', item_id: 'i1', content_index: 0, audio_end_ms: 1000 });
  assert.equal(live.playing, false);
  live.handle({ type: 'response.output_audio_transcript.delta', response_id: 'r1', delta: ' um rei' });
  live.handle({ type: 'response.done', response: { id: 'r1', status: 'cancelled' } });
  assert.deepEqual(v.turnos, [['', 'Era uma vez …']]);
  live.outCtx = null;
  live.stop(true);
});

test('pesquisa: o resultado volta e a resposta espera a vez', async () => {
  const { live, v, tipos } = await ligar();
  live.handle({ type: 'response.done', response: { id: 'r1', status: 'completed', output: [{ type: 'function_call', call_id: 'c1', name: 'pesquisar_web', arguments: '{"consulta":"x"}' }] } });
  assert.deepEqual(v.pedidos, [{ id: 'c1', name: 'pesquisar_web', args: { consulta: 'x' } }]);
  live.handle({ type: 'response.created', response: { id: 'r2' } }); // a conversa seguiu
  live.responder(v.pedidos[0], { ok: true });
  assert.deepEqual(tipos(), ['conversation.item.create']);
  live.handle({ type: 'response.done', response: { id: 'r2', status: 'completed' } });
  assert.deepEqual(tipos(), ['conversation.item.create', 'response.create']);
  live.stop(true);
});

test('a tela vai uma vez por pergunta, e não a cada quadro', async () => {
  const { live, v } = await ligar();
  live.sendFrame('data:image/jpeg;base64,AA'); live.sendFrame('data:image/jpeg;base64,BB');
  assert.equal(v.mandou.length, 1);
  live.handle({ type: 'input_audio_buffer.speech_started' });
  assert.deepEqual(v.mandou.slice(1).map((m) => m.item.content[0].image_url), ['data:image/jpeg;base64,BB']);
  live.stop(true);
});

test('pedido recusado não derruba a conversa; falta de saldo derruba', async () => {
  const { live, v } = await ligar();
  live.handle({ type: 'error', error: { type: 'invalid_request_error', code: 'response_cancel_not_active' } });
  assert.equal(live.active, true);
  live.handle({ type: 'response.done', response: { id: 'r', status: 'failed', status_details: { error: { code: 'insufficient_quota' } } } });
  assert.deepEqual(v.queda, { provider: 'openai', code: 'sem_saldo' });
  assert.equal(codigoDoGpt({ code: 'rate_limit_exceeded' }), 'limite');
});

test('a lista de quem atende: Gemini primeiro, cada um com custo e quem faz a ligação', () => {
  assert.equal(LIGACOES[0].provider, 'google');
  assert.equal(new Set(LIGACOES.map((l) => l.id)).size, LIGACOES.length);
  LIGACOES.forEach((l) => assert.ok(l.nome && l.nota && l.dez[0] > 0 && l.Classe));
  assert.equal(custoDeDez({ dez: [0.25, 1.05] }).replace(/\u00a0/g, ' '), 'US$ 0,25 a 1,05');
  assert.equal(custoDeDez({ dez: [0.2] }).replace(/\u00a0/g, ' '), 'US$ 0,20');
});
