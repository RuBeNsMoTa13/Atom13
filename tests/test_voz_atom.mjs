// A voz do Atom: os arquivos conferem e o texto é falado inteiro, uma vez só, mesmo chegando aos pedaços.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { ARQUIVOS, TOTAL, emFrasesCurtas, emMB, atePontoFinal } from '../public/js/voz-atom.js';

globalThis.window ??= { location: { origin: '' } };
globalThis.document ??= { getElementById: () => null };
const { JarvisAudio } = await import('../public/js/audio.js');
const limpar = (t) => JarvisAudio.prototype.cleanForSpeech(t);

test('o tamanho anotado de cada arquivo da voz é o tamanho de verdade', () => {
  for (const [nome, tamanho] of Object.values(ARQUIVOS)) assert.equal(statSync(new URL(`../public/voz/${nome}`, import.meta.url)).size, tamanho, nome);
  assert.equal(emMB(TOTAL), 88);
  assert.ok(existsSync(new URL('../public/voz/LICENCAS.md', import.meta.url)));
});

test('separa em frases sem quebrar número nem item de lista', () => {
  assert.deepEqual(emFrasesCurtas('Oi! Custa 3.5 reais. 1. Primeiro passo. 2. Segundo?'), ['Oi!', 'Custa 3.5 reais.', '1. Primeiro passo.', '2. Segundo?']);
  assert.deepEqual(emFrasesCurtas('Legal 😀 mesmo! 🎉 ...'), ['Legal  mesmo!']);
  assert.ok(emFrasesCurtas('palavra '.repeat(100)).every((f) => f.length <= 160));
  assert.equal(emFrasesCurtas('palavra '.repeat(100)).join(' ').split(' ').length, 100);
});

test('enquanto chega, só vale a frase fechada, e bloco de código aberto espera', () => {
  assert.equal(atePontoFinal('Oi! Tudo b'), 'Oi! ');
  assert.equal(atePontoFinal('Sem ponto ainda'), '');
  assert.equal(atePontoFinal('São 3.'), '', 'ainda pode virar 3.5');
  assert.equal(atePontoFinal('Veja: \n```js\nlet a. b\n'), 'Veja: \n');
});

test('falando aos pedaços, sai o mesmo texto de quando fala tudo no fim', () => {
  const resposta = '# As fases\n\n1. **N1:** cochilo leve.\n2. *N2*: o corpo desacelera\n\n| Fase | Tempo |\n|---|:--:|\n| N3 | 20 min |\n\n- Veja https://exemplo.com/a.b?c=1 e volte.\n```js\nlet x = 1. \n```\nPronto! Custou 3.5 reais.';
  let dito = '';
  const partes = [];
  for (let i = 1; i <= resposta.length; i++) {
    const limpo = limpar(atePontoFinal(resposta.slice(0, i)));
    if (limpo.length <= dito.length) continue;
    assert.ok(limpo.startsWith(dito), `mudou o que já tinha dito: "${dito}" / "${limpo}"`);
    partes.push(limpo.slice(dito.length));
    dito = limpo;
  }
  const inteiro = limpar(resposta);
  assert.ok(inteiro.startsWith(dito), `"${dito}" / "${inteiro}"`);
  partes.push(inteiro.slice(dito.length));
  assert.equal(partes.join(''), inteiro);
  assert.ok(partes.length > 5);
  assert.doesNotMatch(inteiro, /---|let x|\*/);
  assert.match(inteiro, /^As fases\. 1\. N1: cochilo leve\. 2\. N2: o corpo desacelera\. /);
});
