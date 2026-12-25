import test from 'node:test';
import assert from 'node:assert/strict';

const gaveta = () => {
  const dados = new Map();
  return { getItem: (k) => (dados.has(k) ? dados.get(k) : null), setItem: (k, v) => dados.set(k, String(v)), removeItem: (k) => dados.delete(k), dados };
};
globalThis.localStorage = gaveta();
globalThis.sessionStorage = gaveta();
const { ler, guardar, chaveDe, guardarChave, tirarChave } = await import('../public/js/preferencias.js');

test('sem nada guardado, valem os padrões de sempre', () => {
  assert.equal(ler('modelo'), '');
  assert.equal(ler('voz_ligada'), true);
  assert.equal(ler('voz_velocidade'), 1.05);
  assert.equal(ler('criatividade'), 0.7);
  assert.deepEqual(ler('meus_modelos'), []);
});

test('o que a pessoa escolheu volta igual depois de recarregar', () => {
  guardar('modelo', 'api:google:gemini-3.8-flash');
  guardar('voz_ligada', false);
  guardar('voz_velocidade', 1.3);
  assert.equal(ler('modelo'), 'api:google:gemini-3.8-flash');
  assert.equal(ler('voz_ligada'), false);
  assert.equal(ler('voz_velocidade'), 1.3);
});

test('criatividade zero é zero, não vira 0,7', () => {
  guardar('criatividade', 0);
  assert.equal(ler('criatividade'), 0);
});

test('valor estragado ou fora do limite não quebra nada', () => {
  localStorage.setItem('atom_voz_velocidade', 'NaN');
  assert.equal(ler('voz_velocidade'), 1.05);
  localStorage.setItem('atom_voz_velocidade', '99');
  assert.equal(ler('voz_velocidade'), 1.5);
  localStorage.setItem('atom_meus_modelos', '{quebrado');
  assert.deepEqual(ler('meus_modelos'), []);
  localStorage.setItem('atom_meus_modelos', '[null, {"id":"api:groq:x","provider":"groq","model_id":"x"}, {"nome":"sem id"}]');
  assert.equal(ler('meus_modelos').length, 1);
});

test('a chave fica só na aba, nunca no que o navegador guarda', () => {
  guardarChave('google', 'AIza-teste');
  assert.equal(chaveDe('google'), 'AIza-teste');
  assert.ok(![...localStorage.dados.values()].some((v) => v.includes('AIza')));
  tirarChave('google');
  assert.equal(chaveDe('google'), null);
});
