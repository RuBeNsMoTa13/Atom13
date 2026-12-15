import test from 'node:test';
import assert from 'node:assert/strict';

import {
  extractHeadPose,
  extractBlinkScore,
  evaluateVisionSample,
} from '../public/js/focus-vision.js';

import {
  DEFAULT_FOCUS_CONFIG,
  FocusEngine,
  classifyWindowTitle,
  buildFocusMarkdownReport,
} from '../public/js/focus-engine.js';

test('extractHeadPose suporta matriz column-major, row-major e fallback por landmarks', () => {
  const idMatrix = [
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, -50, 1,
  ];
  const p1 = extractHeadPose({ facialTransformationMatrixes: [{ data: idMatrix }] });
  assert.equal(p1.source, 'matrix');
  assert.ok(Math.abs(p1.yaw) < 0.01);
  assert.ok(Math.abs(p1.pitch) < 0.01);

  const landmarks = new Array(468).fill(null).map(() => ({ x: 0.5, y: 0.5, z: 0 }));
  landmarks[1] = { x: 0.5, y: 0.5, z: -0.05 };
  landmarks[234] = { x: 0.3, y: 0.5, z: 0.0 };
  landmarks[454] = { x: 0.7, y: 0.5, z: 0.0 };
  landmarks[10] = { x: 0.5, y: 0.2, z: -0.1 };
  landmarks[152] = { x: 0.5, y: 0.8, z: 0.1 }; // olhando para baixo
  const p2 = extractHeadPose({ faceLandmarks: [landmarks] });
  assert.equal(p2.source, 'landmarks');
  assert.ok(p2.pitch < -10);

  const blink = extractBlinkScore({
    faceBlendshapes: [{
      categories: [
        { categoryName: 'eyeBlinkLeft', score: 0.7 },
        { categoryName: 'eyeBlinkRight', score: 0.5 },
      ],
    }],
  });
  assert.ok(Math.abs(blink - 0.6) < 1e-6);
});

test('Somente PC marca olhar para baixo (pitch = -30°) como looking_down após graceSeconds', () => {
  const alerts = [];
  const engine = new FocusEngine({
    ...DEFAULT_FOCUS_CONFIG,
    studyMode: 'pc',
    dualMonitor: false,
    useWindowMonitor: false,
    pomodoroEnabled: false,
    graceSeconds: 8,
    voiceAlerts: false,
  }, {
    onLevel1Alert: (ev) => alerts.push(ev),
  });

  engine.start();
  const sample = { facePresent: true, yaw: 0, pitch: -30, roll: 0, blink: 0.1 };

  // Durante tolerância (7s) ainda permanece focado
  for (let i = 0; i < 7; i++) {
    engine.step(1000, { visionSample: sample, now: 1000 * (i + 1) });
  }
  assert.equal(engine.getSnapshot().attentionState, 'focused');
  assert.equal(alerts.length, 0);

  // Ao cruzar 8s dispara distração looking_down
  const snap = engine.step(1000, { visionSample: sample, now: 8000 });
  assert.equal(snap.attentionState, 'distracted');
  assert.equal(snap.activeIssue.reason, 'looking_down');
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].reason, 'looking_down');
});

test('PC + Caderno permite olhar para baixo (pitch = -30°) mesmo com pálpebra abaixada (blink = 0.65) sem falso alerta de sono', () => {
  const alerts = [];
  const engine = new FocusEngine({
    ...DEFAULT_FOCUS_CONFIG,
    studyMode: 'caderno',
    dualMonitor: true,
    useWindowMonitor: false,
    pomodoroEnabled: false,
    graceSeconds: 5,
  }, {
    onLevel1Alert: (ev) => alerts.push(ev),
  });

  engine.start();
  const sample = { facePresent: true, yaw: 0, pitch: -30, roll: 0, blink: 0.65 };
  for (let i = 0; i < 15; i++) {
    const snap = engine.step(1000, { visionSample: sample, now: 1000 * (i + 1) });
    assert.equal(snap.attentionState, 'focused');
  }
  assert.equal(alerts.length, 0);
  assert.equal(engine.getSnapshot().lastVision.label, 'Anotando no caderno');
});

test('Calibração de 2 Monitores aceita ambos monitores (direita ou esquerda) e detecta desvio extremo (62°)', () => {
  const cfgRight = {
    ...DEFAULT_FOCUS_CONFIG,
    dualMonitor: true,
    calibration: { yaw1: 0, yaw2: 34, pitch: 0 },
  };
  let t1 = { emaYaw: null, emaPitch: null, emaBlink: null, eyesClosedMs: 0 };
  assert.equal(evaluateVisionSample({ facePresent: true, yaw: 0, pitch: 0, blink: 0 }, cfgRight, t1, 200).status, 'focused');
  t1 = { emaYaw: null, emaPitch: null, emaBlink: null, eyesClosedMs: 0 };
  assert.equal(evaluateVisionSample({ facePresent: true, yaw: 34, pitch: 0, blink: 0 }, cfgRight, t1, 200).status, 'focused');
  t1 = { emaYaw: null, emaPitch: null, emaBlink: null, eyesClosedMs: 0 };
  const awayR = evaluateVisionSample({ facePresent: true, yaw: 62, pitch: 0, blink: 0 }, cfgRight, t1, 200);
  assert.equal(awayR.status, 'issue');
  assert.equal(awayR.reason, 'looking_away');

  // Lado oposto (monitor secundário à esquerda: yaw2 = -34)
  const cfgLeft = {
    ...DEFAULT_FOCUS_CONFIG,
    dualMonitor: true,
    calibration: { yaw1: 0, yaw2: -34, pitch: 0 },
  };
  let t2 = { emaYaw: null, emaPitch: null, emaBlink: null, eyesClosedMs: 0 };
  assert.equal(evaluateVisionSample({ facePresent: true, yaw: -34, pitch: 0, blink: 0 }, cfgLeft, t2, 200).status, 'focused');
  t2 = { emaYaw: null, emaPitch: null, emaBlink: null, eyesClosedMs: 0 };
  const awayL = evaluateVisionSample({ facePresent: true, yaw: -62, pitch: 0, blink: 0 }, cfgLeft, t2, 200);
  assert.equal(awayL.status, 'issue');
  assert.equal(awayL.reason, 'looking_away');
});

test('Fusão híbrida classifica janelas distrativas, palavras permitidas e liberação manual (whitelistWindow)', () => {
  const c1 = classifyWindowTitle('YouTube - Shorts', 'chrome.exe', DEFAULT_FOCUS_CONFIG);
  assert.equal(c1.distracting, true);
  assert.equal(c1.matched, 'youtube');

  const c2 = classifyWindowTitle('Aula de Cálculo - YouTube', 'chrome.exe', DEFAULT_FOCUS_CONFIG);
  assert.equal(c2.distracting, false);

  const engine = new FocusEngine({
    ...DEFAULT_FOCUS_CONFIG,
    useWebcam: false,
    useWindowMonitor: true,
    pomodoroEnabled: false,
    graceSeconds: 2,
  });
  engine.start();

  engine.step(1000, { windowInfo: { supported: true, title: 'YouTube - Shorts', process: 'chrome.exe' }, now: 1000 });
  const snapBad = engine.step(1000, { windowInfo: { supported: true, title: 'YouTube - Shorts', process: 'chrome.exe' }, now: 2000 });
  assert.equal(snapBad.attentionState, 'distracted');
  assert.equal(snapBad.activeIssue.reason, 'distracting_app');

  engine.whitelistWindow('YouTube - Shorts');
  const snapFree = engine.step(1000, { windowInfo: { supported: true, title: 'YouTube - Shorts', process: 'chrome.exe' }, now: 3000 });
  assert.equal(snapFree.attentionState, 'focused');
});

test('Escalonamento Nível 1 -> Voz -> Cooldown e pausa durante intervalo Pomodoro (BREAK)', () => {
  const lvl1 = [];
  const voice = [];
  const phases = [];

  const engine = new FocusEngine({
    ...DEFAULT_FOCUS_CONFIG,
    useWebcam: true,
    useWindowMonitor: false,
    pomodoroEnabled: true,
    studyMinutes: 2, // 120s
    breakMinutes: 1,
    graceSeconds: 8,
    voiceAlerts: true,
    voiceAlertAfterSeconds: 18,
    voiceCooldownSeconds: 55,
  }, {
    onLevel1Alert: (e) => lvl1.push(e),
    onVoiceAlert: (e) => voice.push(e),
    onPhaseChange: (p) => phases.push(p),
  });

  engine.start();
  const awaySample = { facePresent: true, yaw: 65, pitch: 0, blink: 0 };

  let t = 0;
  for (let s = 1; s <= 10; s++) {
    t = s * 1000;
    engine.step(1000, { visionSample: awaySample, now: t });
  }
  assert.equal(lvl1.length, 1);
  assert.equal(voice.length, 0);

  // Avança até 18s -> primeira fala
  for (let s = 11; s <= 25; s++) {
    t = s * 1000;
    engine.step(1000, { visionSample: awaySample, now: t });
  }
  assert.equal(voice.length, 1);

  // Avança mais 40s (total 65s, 47s desde última fala < 55s cooldown) -> não repete ainda
  for (let s = 26; s <= 65; s++) {
    t = s * 1000;
    engine.step(1000, { visionSample: awaySample, now: t });
  }
  assert.equal(voice.length, 1);

  // Avança até 75s (>= 55s desde 18s) -> segunda fala
  for (let s = 66; s <= 80; s++) {
    t = s * 1000;
    engine.step(1000, { visionSample: awaySample, now: t });
  }
  assert.equal(voice.length, 2);

  // Avança até completar bloco de 120s -> entra em BREAK e para de detectar distrações
  for (let s = 81; s <= 125; s++) {
    t = s * 1000;
    engine.step(1000, { visionSample: awaySample, now: t });
  }
  assert.equal(phases[0], 'break');
  assert.equal(engine.phase, 'BREAK');
  const voiceCountOnBreak = voice.length;
  for (let s = 126; s <= 145; s++) {
    t = s * 1000;
    engine.step(1000, { visionSample: awaySample, now: t });
  }
  assert.equal(voice.length, voiceCountOnBreak);
});

test('buildFocusMarkdownReport gera relatório Markdown com métricas e tabela de eventos', () => {
  const md = buildFocusMarkdownReport({
    startedAt: Date.now() - 600000,
    elapsedMs: 600000,
    focusedMs: 540000,
    distractedMs: 45000,
    absentMs: 15000,
    bestStreakMs: 300000,
    distractionCount: 2,
    pomodorosCompleted: 1,
    focusPercent: 90,
    studyMode: 'caderno',
    dualMonitor: true,
    useWebcam: true,
    useWindowMonitor: true,
    pomodoroEnabled: true,
    studyMinutes: 25,
    breakMinutes: 5,
    events: [
      { timestamp: Date.now() - 120000, label: 'Fora dos monitores', durationMs: 45000, detail: 'Fora dos monitores' },
      { timestamp: Date.now() - 30000, label: 'Ausente da mesa', durationMs: 15000, detail: 'Ausente da mesa' },
    ],
  });

  assert.match(md, /Resumo da Sessão de Foco/);
  assert.match(md, /PC \+ Caderno/);
  assert.match(md, /2 Monitores/);
  assert.match(md, /90%/);
  assert.match(md, /Fora dos monitores/);
  assert.match(md, /Ausente da mesa/);
});
