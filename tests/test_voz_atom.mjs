// A voz do Atom: os arquivos conferem e o texto é falado inteiro, uma vez só, mesmo chegando aos pedaços.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { ARQUIVOS, TOTAL, emFrasesCurtas, emMB, atePontoFinal } from '../public/js/voz-atom.js';
import { emCodigos, paraLer } from '../public/voz/leitura.js';

globalThis.window ??= { location: { origin: '' } };
globalThis.document ??= { getElementById: () => null };
const { JarvisAudio, vozesQueServem } = await import('../public/js/audio.js');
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

test('o texto vira os mesmos códigos de som usados no treino da voz', async () => {
  const criaSons = (await import('../public/voz/sons.js')).default;
  const m = await criaSons({ wasmBinary: readFileSync(new URL('../public/voz/sons.wasm', import.meta.url)) });
  assert.equal(m.ccall('comecar', 'number', [], []), 0);
  // Respostas do piper-tts 1.9.2 em Python, sem o começo, o fim e os zeros entre um som e outro
  const certos = [
    ["Leia um trecho.", '24 120 18 74 119 50 3 33 141 26 3 32 92 120 18 96 100 10'],
    ["Quer dizer que eu tive dois dias bons?", '23 120 61 92 3 17 108 21 38 120 18 92 3 23 74 119 3 120 18 100 3 32 96 121 21 34 74 3 17 120 27 74 38 3 17 108 120 21 119 50 38 3 15 120 27 141 26 31 13'],
    ["Fale assim, com esse jeito, e olhe para mim!", '19 120 14 24 21 119 3 14 31 120 21 141 25 8 3 23 27 141 44 3 121 18 31 74 3 108 120 18 74 32 100 8 3 21 119 3 120 54 104 74 3 28 121 14 92 50 3 25 120 21 141 25 4'],
  ];
  for (const [frase, certo] of certos) {
    const codigos = emCodigos(m.ccall('sons', 'string', ['string'], [frase]));
    assert.deepEqual([codigos[0], codigos.at(-1)], [1, 2]);
    assert.equal(codigos.slice(2, -1).filter((_, i) => i % 2 === 0).join(' '), certo, frase);
  }
});

test('dinheiro é lido como se fala', () => {
  assert.equal(paraLer('O preço é R$ 25,90 por mês.'), 'O preço é 25 reais e 90 centavos por mês.');
  assert.equal(paraLer('R$ 1.234,56, R$ 1 e R$0,05'), '1234 reais e 56 centavos, 1 real e 5 centavos');
  assert.equal(paraLer('R$ 5 milhões, R$ 2,5 mil e R$ 1.500.'), '5 milhões de reais, 2,5 mil reais e 1500 reais.');
});

test('do navegador, só as vozes masculinas em português do Brasil', () => {
  const v = (name, lang = 'pt-BR') => ({ name, lang });
  const nomes = (l) => vozesQueServem(l).map((x) => x.name);
  assert.deepEqual(nomes([v('Luciana'), v('Joana', 'pt-PT'), v('Kyoko', 'ja-JP'), v('Thomas', 'fr-FR')]), [], 'iPhone');
  assert.deepEqual(nomes([v('Felipe'), v('Eddy (Português (Brasil))'), v('Flo (Português (Brasil))'), v('Vovó (Português (Brasil))')]), ['Felipe', 'Eddy (Português (Brasil))'], 'Mac');
  assert.deepEqual(nomes([v('Microsoft Daniel - Portuguese (Brazil)'), v('Microsoft Maria - Portuguese (Brazil)'), v('Microsoft Antonio Online (Natural) - Portuguese (Brazil)'), v('Microsoft Francisca Online (Natural) - Portuguese (Brazil)'), v('Google português do Brasil')]),
    ['Microsoft Daniel - Portuguese (Brazil)', 'Microsoft Antonio Online (Natural) - Portuguese (Brazil)'], 'Windows');
  assert.deepEqual(nomes([v('português Brasil', 'pt_BR')]), ['português Brasil'], 'Android não diz de quem é: fica');
});
