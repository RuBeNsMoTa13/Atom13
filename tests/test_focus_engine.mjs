import test from 'node:test';
import assert from 'node:assert/strict';

import {
  extractHeadPose,
  extractBlinkScore,
  evaluateVisionSample,
  computeAttentionBounds,
  describeFocusContext,
} from '../public/js/focus-vision.js';

import {
  DEFAULT_FOCUS_CONFIG,
  FocusEngine,
  classifyWindowTitle,
  buildFocusMarkdownReport,
  pickAlertPhrase,
  extractResearchTopic,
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
    voiceCooldownSeconds: 30,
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
  // Passou da tolerância (8s): conta e já fala, sem tempo separado
  assert.equal(lvl1.length, 1);
  assert.equal(voice.length, 1);

  // Avança até 35s (27s desde a fala < 30s de espera) -> não repete ainda
  for (let s = 11; s <= 35; s++) {
    t = s * 1000;
    engine.step(1000, { visionSample: awaySample, now: t });
  }
  assert.equal(voice.length, 1);

  // Avança até 45s (>= 30s desde a fala aos 8s) -> segunda fala
  for (let s = 36; s <= 45; s++) {
    t = s * 1000;
    engine.step(1000, { visionSample: awaySample, now: t });
  }
  assert.equal(voice.length, 2);

  for (let s = 46; s <= 80; s++) {
    t = s * 1000;
    engine.step(1000, { visionSample: awaySample, now: t });
  }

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

test('extractHeadPose segue convenção espelho (esquerda < 0, direita > 0) e mirrorYaw inverte eixo', () => {
  // Matriz rotacionada com r02 > 0 (sem espelho seria positivo -> com espelho fica yaw < 0 = esquerda)
  const sin30 = 0.5;
  const cos30 = Math.sqrt(3) / 2;
  const matTurnLeftMirror = [
    cos30, 0, -sin30, 0,
    0, 1, 0, 0,
    sin30, 0, cos30, 0,
    0, 0, -50, 1,
  ];
  const poseM = extractHeadPose({ facialTransformationMatrixes: [{ data: matTurnLeftMirror }] });
  assert.equal(poseM.source, 'matrix');
  assert.ok(poseM.yaw < -25);

  // Landmarks: rightCheek.z < leftCheek.z -> usuário virou para a direita -> yaw > 0
  const lm = new Array(468).fill(null).map(() => ({ x: 0.5, y: 0.5, z: 0 }));
  lm[1] = { x: 0.5, y: 0.5, z: -0.05 };
  lm[234] = { x: 0.3, y: 0.5, z: 0.1 };
  lm[454] = { x: 0.7, y: 0.5, z: -0.1 };
  lm[10] = { x: 0.5, y: 0.2, z: 0 };
  lm[152] = { x: 0.5, y: 0.8, z: 0 };
  const poseL = extractHeadPose({ faceLandmarks: [lm] });
  assert.equal(poseL.source, 'landmarks');
  assert.ok(poseL.yaw > 20);

  // mirrorYaw: true inverte direção horizontal
  const cfgMirror = {
    ...DEFAULT_FOCUS_CONFIG,
    dualMonitor: false,
    mirrorYaw: true,
    calibration: { yaw1: 0, yaw2: null, pitch1: 0 },
  };
  const tracker = { emaYaw: null, emaPitch: null, emaBlink: null, eyesClosedMs: 0 };
  const ev = evaluateVisionSample({ facePresent: true, yaw: 30, pitch: 0, blink: 0 }, cfgMirror, tracker, 200);
  assert.equal(ev.status, 'issue');
  assert.equal(ev.reason, 'looking_away');
  assert.ok(ev.yaw < -22);
  assert.equal(ev.label, 'Olhando muito à esquerda');
});

test('computeAttentionBounds calcula limites 2D (altura entre monitores, topo, caderno e baseline de olhos)', () => {
  const bounds = computeAttentionBounds({
    dualMonitor: true,
    calibration: {
      yaw1: 0,
      pitch1: -2,
      yaw2: 32,
      pitch2: 6,
      pitchTop: 20,
      pitchNotebook: -38,
      blinkBaseline: 0.28,
    },
  });

  assert.equal(bounds.yawMin, -16);
  assert.equal(bounds.yawMax, 48);
  assert.equal(bounds.pitchMin, -20); // min(-2, 6) - 18
  assert.equal(bounds.pitchMax, 30); // max(20 + 10, 6 + 14)
  assert.equal(bounds.notebookMinPitch, -52); // min(-28, -38 - 14)
  assert.ok(Math.abs(bounds.blinkThresholdNormal - 0.66) < 1e-6);
  assert.ok(Math.abs(bounds.blinkThresholdNotebook - 0.83) < 1e-6);
});

test('Detecta looking_up acima de pitchMax e respeita zona calibrada do caderno', () => {
  const cfg = {
    ...DEFAULT_FOCUS_CONFIG,
    studyMode: 'caderno',
    dualMonitor: false,
    calibration: {
      yaw1: 0,
      pitch1: 0,
      pitchTop: 15, // pitchMax = 25
      pitchNotebook: -35, // notebookMinPitch = -49
      blinkBaseline: 0.12,
    },
  };

  let tr = { emaYaw: null, emaPitch: null, emaBlink: null, eyesClosedMs: 0 };
  const up = evaluateVisionSample({ facePresent: true, yaw: 0, pitch: 32, blink: 0.1 }, cfg, tr, 200);
  assert.equal(up.status, 'issue');
  assert.equal(up.reason, 'looking_up');

  tr = { emaYaw: null, emaPitch: null, emaBlink: null, eyesClosedMs: 0 };
  const inNotebook = evaluateVisionSample({ facePresent: true, yaw: 0, pitch: -40, blink: 0.2 }, cfg, tr, 200);
  assert.equal(inNotebook.status, 'focused');
  assert.equal(inNotebook.inNotebookZone, true);
  assert.equal(inNotebook.label, 'Anotando no caderno');

  tr = { emaYaw: null, emaPitch: null, emaBlink: null, eyesClosedMs: 0 };
  const tooLow = evaluateVisionSample({ facePresent: true, yaw: 0, pitch: -55, blink: 0.2 }, cfg, tr, 200);
  assert.equal(tooLow.status, 'issue');
  assert.equal(tooLow.reason, 'looking_down');
});

test('FocusEngine calibra monitor 1/2, caderno, topo e reseta todos os campos', () => {
  const engine = new FocusEngine(DEFAULT_FOCUS_CONFIG);

  engine.calibrateMonitor(1, { yaw: -2.4, pitch: 1.2, blink: 0.22 });
  engine.calibrateMonitor(2, { yaw: -33.6, pitch: 4.8 });
  engine.calibrateNotebook({ pitch: -36.5 });
  engine.calibrateTop({ pitch: 19.3 });

  const cal = engine.config.calibration;
  assert.equal(cal.yaw1, -2.4);
  assert.equal(cal.pitch1, 1.2);
  assert.equal(cal.yaw2, -33.6);
  assert.equal(cal.pitch2, 4.8);
  assert.equal(cal.pitchNotebook, -36.5);
  assert.equal(cal.pitchTop, 19.3);
  assert.equal(cal.blinkBaseline, 0.22);

  const reset = engine.resetCalibration();
  assert.deepEqual(reset, {
    yaw1: null,
    pitch1: null,
    yaw2: null,
    pitch2: null,
    pitchTop: null,
    pitchNotebook: null,
    blinkBaseline: null,
    pitch: null,
  });
});


test('Padrões atualizados: Pomodoro desligado, câmera fixa na Telemetria e tamanho M', () => {
  assert.equal(DEFAULT_FOCUS_CONFIG.pomodoroEnabled, false);
  assert.equal(DEFAULT_FOCUS_CONFIG.cameraPlacement, 'docked');
  assert.equal(DEFAULT_FOCUS_CONFIG.pipSize, 'md');
  assert.equal(DEFAULT_FOCUS_CONFIG.pomodoroClockTheme, 'creme');
});

test('Olhos fechados escalam rápido para alerta falado de sono/sonolência', () => {
  const lvl1 = [];
  const voice = [];
  let voiceAt = null;

  const engine = new FocusEngine({
    ...DEFAULT_FOCUS_CONFIG,
    useWebcam: true,
    useWindowMonitor: false,
    studyMode: 'pc',
    pomodoroEnabled: false,
    graceSeconds: 8,
    voiceAlerts: true,
    voiceCooldownSeconds: 30,
  }, {
    onLevel1Alert: (e) => lvl1.push(e),
    onVoiceAlert: (e) => {
      voice.push(e);
      if (voiceAt === null) voiceAt = currentNow;
    },
  });

  engine.start();
  const sleepySample = { facePresent: true, yaw: 0, pitch: 0, blink: 0.9 };
  let currentNow = 0;

  for (let i = 1; i <= 12; i++) {
    currentNow = i * 500;
    engine.step(500, { visionSample: sleepySample, now: currentNow });
  }

  assert.equal(lvl1.length, 1);
  assert.equal(lvl1[0].reason, 'drowsy');
  assert.equal(voice.length, 1);
  assert.equal(voice[0].reason, 'drowsy');
  assert.ok(voiceAt !== null && voiceAt <= 5500, `Esperado alerta de sono <= 5500ms, veio em ${voiceAt}ms`);
  assert.match(voice[0].phrase, /sono|sonolento/i);
});


test('describeFocusContext diz o contexto exato, não só "Centro · Olhos abertos"', () => {
  const config = {
    studyMode: 'caderno',
    dualMonitor: true,
    calibration: { yaw1: 0, pitch1: 0, yaw2: 28, pitch2: 0, pitchNotebook: -34 },
  };
  const base = { status: 'focused', reason: null, blink: 0.1, mouth: 0, faceScale: 0.3, inNotebookZone: false };

  const studying = describeFocusContext(
    { ...base, yaw: 2, pitch: -2 }, config,
    { phase: 'RUNNING', durationMs: 272000, windowProcess: 'Code', windowTitle: 'focus-ui.js - Atom13' },
  );
  assert.equal(studying.badge, 'ESTUDANDO');
  assert.match(studying.line, /Estudando na tela principal · olhos abertos · janela: Code: focus-ui\.js/);
  assert.match(studying.line, /há 04:32$/);

  const second = describeFocusContext({ ...base, yaw: 26, pitch: 0 }, config, { phase: 'RUNNING', durationMs: 5000 });
  assert.match(second.line, /Estudando no outro monitor/);

  const notebook = describeFocusContext(
    { ...base, yaw: 0, pitch: -34, inNotebookZone: true }, config,
    { phase: 'RUNNING', durationMs: 70000 },
  );
  assert.equal(notebook.badge, 'CADERNO');
  assert.match(notebook.line, /Anotando no caderno · olhos abertos · há 01:10/);

  const away = describeFocusContext(
    { ...base, status: 'issue', reason: 'looking_away', yaw: -52, pitch: 0, mouth: 0.6 }, config,
    { phase: 'RUNNING', durationMs: 8000 },
  );
  assert.equal(away.badge, 'DISTRAÍDO');
  assert.match(away.line, /Olhando fora da zona, à esquerda \(52°\) · olhos abertos · falando/);

  const absent = describeFocusContext(null, config, { phase: 'RUNNING', durationMs: 120000 });
  assert.equal(absent.badge, 'AUSENTE');
  assert.match(absent.line, /Ausente da mesa · rosto fora da câmera · há 02:00/);

  // Chave estável dentro do mesmo contexto, muda ao trocar de zona
  assert.equal(
    describeFocusContext({ ...base, yaw: 1, pitch: 0 }, config, { phase: 'RUNNING' }).key,
    describeFocusContext({ ...base, yaw: 4, pitch: -3 }, config, { phase: 'RUNNING' }).key,
  );
  assert.notEqual(studying.key, second.key);
});


test('Alertas: um tempo só, espera padrão de 30s e frases personalizáveis', () => {
  assert.equal(DEFAULT_FOCUS_CONFIG.voiceCooldownSeconds, 30);
  assert.equal('voiceAlertAfterSeconds' in DEFAULT_FOCUS_CONFIG, false);
  assert.equal(
    pickAlertPhrase('looking_away', {}, 0, { looking_away: ['Volta aqui, campeão!'] }),
    'Volta aqui, campeão!',
  );
  assert.equal(
    pickAlertPhrase('distracting_app', { matched: 'YouTube' }, 0, { distracting_app: ['Fecha o {app} aí!'] }),
    'Fecha o YouTube aí!',
  );
  // Sem personalização, usa as frases padrão
  assert.match(pickAlertPhrase('drowsy', {}, 0, null), /sono|sonolento|acorda/i);
});

test('sessão lembra o que foi pesquisado/usado, com tempo por assunto', () => {
  assert.equal(extractResearchTopic('regressão linear - Pesquisa Google - Google Chrome', 'chrome.exe').topic, 'regressão linear');
  assert.equal(extractResearchTopic('Nova guia - Google Chrome'), null);
  const e = new FocusEngine({ useWebcam: false, useWindowMonitor: true, pomodoroEnabled: false });
  e.start();
  for (let i = 0; i < 10; i++) e.step(1000, { windowInfo: { title: 'redes neurais - Pesquisa Google - Google Chrome', process: 'chrome.exe', supported: true }, now: i * 1000 });
  for (let i = 0; i < 5; i++) e.step(1000, { windowInfo: { title: 'focus-ui.js - Atom13 - Visual Studio Code', process: 'Code.exe', supported: true }, now: 20000 + i * 1000 });
  const summary = e.buildSessionSummary();
  assert.equal(summary.researched[0].topic, 'redes neurais');
  assert.equal(summary.researched[0].durationMs, 10000);
  assert.match(buildFocusMarkdownReport(summary), /O que foi pesquisado/);
});
