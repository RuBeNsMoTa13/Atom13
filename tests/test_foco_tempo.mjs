import test from 'node:test';
import assert from 'node:assert/strict';

import { FocusEngine, FocusStorage, MAX_GAP_MS, buildFocusMarkdownReport, classifyWindowTitle } from '../public/js/focus-engine.js';

const MIN = 60000;
const ROSTO = { facePresent: true, yaw: 0, pitch: 0, roll: 0, blink: 0.1, mouth: 0, faceScale: 1, landmarks: [] };
const VAZIO = { ...ROSTO, facePresent: false };

const novaSessao = (config = {}, callbacks = {}) => {
  const e = new FocusEngine({ useWindowMonitor: false, useWebcam: false, pomodoroEnabled: false, ...config }, callbacks);
  e.start();
  return e;
};

test('tela apagada: o tempo volta inteiro, sem distração', () => {
  const e = novaSessao({ useWebcam: true });
  e.step(1000, { visionSample: ROSTO, now: 1000 });
  const s = e.step(20 * MIN, { visionSample: VAZIO, now: 20 * MIN });
  assert.equal(s.elapsedMs, 20 * MIN + 1000);
  assert.equal(s.absentMs, 0);
  assert.equal(s.distractionCount, 0);
  assert.equal(s.unseenMs, 20 * MIN, 'a câmera não viu esse pedaço');
  assert.equal(s.focusedMs, 1000);
  assert.equal(s.focusPercent, 100);
  assert.match(buildFocusMarkdownReport(e.buildSessionSummary()), /Tela Apagada\*\* \| 20m 00s/);
});

test('sem câmera, a tela apagada conta como estudo', () => {
  const e = novaSessao();
  const s = e.step(20 * MIN);
  assert.equal(s.focusedMs, 20 * MIN);
  assert.equal(s.unseenMs, 0);
  assert.doesNotMatch(buildFocusMarkdownReport(e.buildSessionSummary()), /Tela Apagada/);
});

test('celular em outro app: a câmera parada não marca ausência nem de pouco em pouco', () => {
  const e = novaSessao({ useWebcam: true, graceSeconds: 2 });
  e.step(250, { visionSample: ROSTO, now: 250 });
  for (let i = 1; i <= 100; i++) e.step(250, { visionSample: VAZIO, unseen: true, now: 250 + i * 250 });
  const s = e.getSnapshot();
  assert.equal(s.absentMs, 0);
  assert.equal(s.elapsedMs, 101 * 250);
});

test('Pomodoro: a tela apagada atravessa os blocos no tempo certo e avisa uma vez só', () => {
  const avisos = [];
  const e = novaSessao({ pomodoroEnabled: true, studyMinutes: 25, breakMinutes: 5 }, { onPhaseChange: (fase) => avisos.push(fase) });
  e.step(4000);
  const s = e.step(40 * MIN - 4000);
  assert.equal(s.phase, 'RUNNING');
  assert.equal(s.pomodorosCompleted, 1);
  assert.equal(s.phaseRemainingMs, 15 * MIN, '25 de estudo + 5 de pausa + 10 do segundo bloco');
  assert.equal(s.elapsedMs, 35 * MIN);
  assert.equal(s.breakMs, 5 * MIN);
  assert.deepEqual(avisos, ['study']);
});

test('sumiu por horas: a sessão espera pausada, sem contar a noite', () => {
  const e = novaSessao();
  e.step(1000);
  const s = e.step(MAX_GAP_MS + 1);
  assert.equal(s.phase, 'PAUSED');
  assert.equal(s.elapsedMs, 1000);
  e.resume();
  assert.equal(e.phase, 'RUNNING');
});

test('recarregar a página: a sessão continua de onde estava, com o tempo de fora', () => {
  const e = novaSessao({ pomodoroEnabled: true, studyMinutes: 25 });
  e.step(4000);
  e.whitelistWindow('Aula');
  const guardada = JSON.parse(JSON.stringify(e.saveState(1000000)));

  const volta = new FocusEngine({ pomodoroEnabled: false, studyMinutes: 25, breakMinutes: 5 });
  assert.equal(volta.restoreState(guardada, 1000000 + 2 * MIN), true);
  const s = volta.getSnapshot();
  assert.equal(s.phase, 'RUNNING');
  assert.equal(volta.config.pomodoroEnabled, true, 'o relógio volta porque estava ligado nesta sessão');
  assert.equal(s.elapsedMs, 2 * MIN + 4000);
  assert.equal(s.phaseRemainingMs, 23 * MIN - 4000);
  assert.equal(volta.sessionId, e.sessionId);
  assert.deepEqual(volta.sessionWhitelist, ['Aula']);
});

test('recarregar a página: pausada continua pausada, e sem sessão não volta nada', () => {
  const e = novaSessao();
  e.step(4000);
  e.pause();
  const volta = new FocusEngine();
  assert.equal(volta.restoreState(e.saveState(0), 10 * MIN), true);
  assert.equal(volta.phase, 'PAUSED');
  assert.equal(volta.elapsedMs, 4000);
  e.stop();
  assert.equal(e.saveState(), null);
  assert.equal(new FocusEngine().restoreState(null), false);
  assert.equal(new FocusEngine().restoreState({ phase: 'IDLE' }), false);
});

test('a sessão aberta é guardada e apagada no aparelho', () => {
  const dados = new Map();
  globalThis.localStorage = { getItem: (k) => dados.get(k) ?? null, setItem: (k, v) => dados.set(k, v), removeItem: (k) => dados.delete(k) };
  try {
    const e = novaSessao();
    e.step(4000);
    FocusStorage.saveOpen(e.saveState());
    assert.equal(FocusStorage.loadOpen().elapsedMs, 4000);
    FocusStorage.saveOpen(null);
    assert.equal(FocusStorage.loadOpen(), null);
    dados.set('atom_focus_aberta', '{estragado');
    assert.equal(FocusStorage.loadOpen(), null);
  } finally {
    delete globalThis.localStorage;
  }
});

test('a primeira fala já usa a frase escolhida pela pessoa', () => {
  const falas = [];
  const e = novaSessao(
    { useWindowMonitor: true, graceSeconds: 1, voiceCooldownSeconds: 10, alertPhrases: { distracting_app: ['Fecha o {app} aí!'] } },
    { onVoiceAlert: (a) => falas.push(a.phrase) }
  );
  const windowInfo = { supported: true, title: 'YouTube', process: 'chrome.exe' };
  for (let i = 1; i <= 15; i++) e.step(1000, { windowInfo, now: i * 1000 });
  assert.deepEqual(falas, ['Fecha o youtube aí!', 'Fecha o youtube aí!']);
});

test('monitor de janelas: a palavra vale inteira', () => {
  const distrai = (titulo, processo = 'chrome.exe') => classifyWindowTitle(titulo, processo).distracting;
  assert.equal(distrai('Página inicial / x.com'), true);
  assert.equal(distrai('https://x.com/home'), true);
  assert.equal(distrai('Linux.com - News For Open Source'), false);
  assert.equal(distrai('Rastreamento | fedex.com'), false);
  assert.equal(distrai('x.company'), false);
  assert.equal(distrai('Disney+ | Filmes'), true);
  assert.equal(distrai('Início', 'steamwebhelper.exe'), true);
  assert.equal(classifyWindowTitle('Aulas no YouTube', 'chrome.exe').allowed, true, 'o plural da palavra liberada continua valendo');
  assert.equal(distrai('Recursos do YouTube Premium'), true, 'curso não está dentro de recursos');
});
