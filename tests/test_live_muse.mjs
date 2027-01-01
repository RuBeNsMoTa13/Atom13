import test from 'node:test';
import assert from 'node:assert/strict';
import { AtomLiveMuse, historicoCurto } from '../public/js/live-muse.js';

const nova = () => {
  const vezes = [], usos = [];
  const live = new AtomLiveMuse({ onTurn: (u, a) => vezes.push([u, a]), onUso: (u) => usos.push(u) });
  live.playPcm = () => { live.tocou = (live.tocou || 0) + 1; };
  const ev = (type, m = {}) => live.handle({ type, message: { type, ...m } });
  return { live, ev, vezes, usos };
};

test('uma vez completa vira uma fala de cada lado, mesmo com a transcrição chegando atrasada', () => {
  const { ev, vezes } = nova();
  ev('input_audio_buffer.speech_started');
  ev('conversation.item.input_audio_transcription.delta', { delta: 'Que horas' });
  ev('response.created');
  ev('response.output_audio_transcript.delta', { delta: 'São três.' });
  ev('response.done');
  ev('conversation.item.input_audio_transcription.completed', { transcript: 'Que horas são?' });
  ev('input_audio_buffer.speech_started');
  ev('conversation.item.input_audio_transcription.completed', { transcript: 'Obrigado' });
  ev('response.created');
  ev('response.output_audio_transcript.done', { transcript: 'De nada.' });
  ev('response.done');
  assert.deepEqual(vezes, [['Que horas', 'São três.'], ['Obrigado', 'De nada.']]);
});

test('quem fala por cima cala o Atom, e o resto da resposta cortada não toca', () => {
  const { live, ev, vezes } = nova();
  ev('response.created');
  ev('response.output_audio_transcript.delta', { delta: 'Era uma vez' });
  ev('response.output_audio.delta', { delta: 'AAAA' });
  ev('input_audio_buffer.speech_started');
  ev('response.output_audio.delta', { delta: 'AAAA' });
  ev('response.done', { response: { status: 'cancelled' } });
  assert.equal(live.tocou, 1);
  assert.deepEqual(vezes, [['', 'Era uma vez …']]);
});

test('o gasto é pelo tempo ligado', () => {
  const { live, usos } = nova();
  live.porMinuto = 0.02;
  live.contadoAte = Date.now() - 90000;
  live.anotarTempo();
  assert.ok(Math.abs(usos[0].custo - 0.03) < 0.0001);
  assert.equal(usos[0].provider, 'meta');
});

test('a conexão nova leva só o fim da conversa', () => {
  const falas = ['a', 'b', 'c'].map((l) => ({ role: 'user', text: l.repeat(10) }));
  assert.deepEqual(historicoCurto(falas, 25).map((f) => f.text[0]), ['b', 'c']);
  assert.deepEqual(historicoCurto([], 25), []);
});
