import test from 'node:test';
import assert from 'node:assert/strict';
import { Controle, itemPelaAltura, velocidade } from '../public/teste-gestos/controles.js';

const aberta = { x: 0.5, y: 0.5, fecho: 1.3, polegar: 0 };
const punho = { ...aberta, fecho: 0.7 };
/** Repete a leitura de `de` a `ate` ms e devolve as ações pedidas. */
const rodar = (c, maos, de, ate) => {
  const acoes = [];
  for (let k = de; k <= ate; k += 50) { const r = c.passo(maos, k); if (r?.acao) acoes.push(r.acao); }
  return acoes;
};

test('puxar: fechar sozinho não abre; direita abre, esquerda volta, uma vez cada', () => {
  const c = new Controle('puxar');
  rodar(c, [aberta], 0, 200);
  assert.deepEqual(rodar(c, [punho], 250, 3000), []);
  assert.deepEqual(rodar(c, [{ ...punho, x: 0.35 }], 3050, 4000), ['abrir']);
  rodar(c, [aberta], 4050, 4200);
  rodar(c, [punho], 4250, 4300);
  assert.deepEqual(rodar(c, [{ ...punho, x: 0.65 }], 4350, 5000), ['voltar']);
  rodar(c, [aberta], 5050, 5200);
  rodar(c, [punho], 5250, 5300);
  assert.deepEqual(rodar(c, [{ ...punho, x: 0.4, y: 0.8 }], 5350, 6000), [], 'rolar não abre');
});

test('mão que já chega fechada não faz nada', () => {
  for (const jeito of ['puxar', 'joinha', 'segurar']) {
    const c = new Controle(jeito);
    rodar(c, [{ ...punho, polegar: 0.7 }], 0, 200);
    assert.deepEqual(rodar(c, [{ ...punho, x: 0.3, polegar: 0.7 }], 250, 3000), [], jeito);
  }
});

test('joinha para cima abre, para baixo volta, punho não faz nada', () => {
  const c = new Controle('joinha');
  rodar(c, [aberta], 0, 200);
  assert.deepEqual(rodar(c, [punho], 250, 2000), []);
  assert.deepEqual(rodar(c, [{ ...punho, polegar: 0.7 }], 2050, 4000), ['abrir']);
  rodar(c, [aberta], 4050, 4200);
  assert.deepEqual(rodar(c, [{ ...punho, polegar: -0.7 }], 4250, 6000), ['voltar']);
});

test('segunda mão confirma uma vez, e a mesma mão lida duas vezes não conta', () => {
  const c = new Controle('duas');
  rodar(c, [aberta], 0, 200);
  assert.deepEqual(rodar(c, [aberta, { ...aberta, x: 0.55 }], 250, 1500), []);
  assert.deepEqual(rodar(c, [{ ...aberta, x: 0.85 }, aberta], 1550, 3000), ['trocar']);
  assert.equal(c.antes.x, 0.5, 'quem escolhe continua sendo a primeira mão');
  rodar(c, [aberta], 3050, 3600);
  assert.deepEqual(rodar(c, [aberta, { ...aberta, x: 0.85 }], 3650, 5000), ['trocar']);
});

test('segurar exige um segundo parado', () => {
  const c = new Controle('segurar');
  rodar(c, [aberta], 0, 200);
  assert.deepEqual(rodar(c, [punho], 250, 1200), []);
  assert.deepEqual(rodar(c, [punho], 1250, 3000), ['trocar']);
  rodar(c, [aberta], 3050, 3200);
  rodar(c, [punho], 3250, 3300);
  assert.deepEqual(rodar(c, [{ ...punho, y: 0.7 }], 3350, 6000), []);
});

test('altura escolhe sem ficar pulando, e a mão no meio não anda', () => {
  assert.equal(itemPelaAltura(0, 7, -1), 0);
  assert.equal(itemPelaAltura(1, 7, -1), 6);
  assert.equal(itemPelaAltura(0.26 + 0.5 * (3.1 / 7), 7, 2), 2);
  assert.equal(itemPelaAltura(0.26 + 0.5 * (3.5 / 7), 7, 2), 3);
  assert.equal(velocidade(0.55), 0);
  assert.ok(velocidade(0.8) > velocidade(0.7) && velocidade(0.7) > 0 && velocidade(0.3) < 0);
});
