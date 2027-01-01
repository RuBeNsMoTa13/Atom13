// Ajustes do Foco: o resumo de cada linha, os passos da calibração e a moldura do rosto.
import test from 'node:test';
import assert from 'node:assert/strict';
import { caixaDoRosto, passosDaCalibracao, resumoDoFoco } from '../public/js/foco-ajustes.js';
import { DEFAULT_FOCUS_CONFIG } from '../public/js/focus-engine.js';

test('cada linha da lista diz como está', () => {
  const r = resumoDoFoco(DEFAULT_FOCUS_CONFIG);
  assert.deepEqual([r.estudo, r.pomodoro, r.relogio, r.avisos, r.janelas, r.historico, r.tolerancia, r.espera],
    ['PC e caderno', 'desligado', 'Despertador', 'por voz', 'ligado', '', '8 s distraído', '30 s']);
  const c = { ...DEFAULT_FOCUS_CONFIG, studyMode: 'pc', pomodoroEnabled: true, voiceAlerts: false, graceSeconds: 0, pomodoroClockTheme: 'sumiu' };
  const outro = resumoDoFoco(c, { aoVivo: 0, ultima: 85 });
  assert.deepEqual([outro.estudo, outro.pomodoro, outro.relogio, outro.avisos, outro.tolerancia, outro.historico],
    ['Só PC', '25 / 5 min', 'Despertador', 'só o bip', 'na hora', '0% de foco']);
  assert.equal(resumoDoFoco(c, { ultima: 85 }).historico, '85% de foco');
});

test('a calibração só pede o que a pessoa tem na mesa', () => {
  assert.deepEqual(passosDaCalibracao({ studyMode: 'caderno', dualMonitor: true }), ['mon1', 'notebook', 'mon2']);
  assert.deepEqual(passosDaCalibracao({ studyMode: 'pc', dualMonitor: false }), ['mon1']);
});

test('a moldura fica em cima do rosto na imagem espelhada e cortada', () => {
  const rosto = [{ x: 0.1, y: 0.25 }, { x: 0.3, y: 0.75 }]; // à esquerda na câmera, à direita no espelho
  const c = caixaDoRosto(rosto, { w: 640, h: 480 }, { w: 320, h: 180 });
  assert.deepEqual(c, { left: 216, top: 22, width: 79, height: 135 });
  assert.equal(caixaDoRosto([], { w: 640, h: 480 }, { w: 1, h: 1 }), null);
  assert.equal(caixaDoRosto(rosto, { w: 0, h: 0 }, { w: 1, h: 1 }), null);
});
