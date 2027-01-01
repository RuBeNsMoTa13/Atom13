// Quanto a IA gastou: a conta, o que fica guardado por dia e o que aparece na tela.
import test from 'node:test';
import assert from 'node:assert/strict';
import { custoDe, usoDoAoVivo, somar, resumir, dinheiro, valorDe, frasesDoPreco, precoCurto, diaDe, chegouNoLimite, lerValor, soOFinal } from '../public/js/gasto.js';

const FLASH = { entrada: 0.75, cache: 0.075, saida: 3.75 };
const LIVE = { entrada: 0.75, cache: 0.0375, saida: 4.5, audio_entrada: 3, audio_saida: 12, imagem_entrada: 1 };
const perto = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} devia ser ${b}`);
const uso = (outros = {}) => ({ provider: 'google', modelo: 'gemini-3.6-flash', entrada: 1e6, saida: 1e6, preco: FLASH, ...outros });

test('a conta segue o preço por milhão de tokens', () => {
  perto(custoDe(uso()), 4.5);
  perto(custoDe(uso({ entrada: 1000, saida: 200 })), 0.0015);
});

test('o que já estava guardado no serviço sai mais barato', () => {
  perto(custoDe(uso({ saida: 0, cache: 1e6 })), 0.075);
  perto(custoDe(uso({ saida: 0, cache: 5e5 })), 0.4125);
  perto(custoDe(uso({ saida: 0, cache: 5e5, preco: { entrada: 0.75, saida: 3.75 } })), 0.75); // sem preço de desconto, conta cheio
});

test('som e imagem têm preço próprio; sem ele, vale o do texto', () => {
  perto(custoDe({ entrada: 3e6, audio_entrada: 1e6, imagem_entrada: 1e6, saida: 2e6, audio_saida: 1e6, preco: LIVE }), 0.75 + 3 + 1 + 4.5 + 12);
  perto(custoDe(uso({ audio_entrada: 1e6, audio_saida: 1e6 })), 4.5);
});

test('vale o que o serviço disse que cobrou, até quando é zero', () => {
  assert.equal(custoDe(uso({ custo: 0.02 })), 0.02);
  assert.equal(custoDe(uso({ custo: 0 })), 0);
});

test('sem preço não é grátis', () => {
  assert.equal(custoDe(uso({ preco: null })), null);
  assert.equal(custoDe(uso({ preco: { entrada: 0, saida: 0 } })), 0);
});

test('Ao vivo: conta a conversa inteira que vem nos detalhes, e o raciocínio como saída', () => {
  const u = usoDoAoVivo({
    promptTokenCount: 25, promptTokensDetails: [{ modality: 'TEXT', tokenCount: 2407 }, { modality: 'AUDIO', tokenCount: 25 }, { modality: 'VIDEO', tokenCount: 258 }],
    responseTokenCount: 50, responseTokensDetails: [{ modality: 'AUDIO', tokenCount: 50 }], thoughtsTokenCount: 10
  }, 'gemini-4-live', LIVE);
  assert.deepEqual([u.entrada, u.audio_entrada, u.imagem_entrada, u.saida, u.audio_saida], [2690, 25, 258, 60, 50]);
  assert.equal(usoDoAoVivo({}, 'gemini-4-live', LIVE).entrada, 0);
});

test('guarda por dia, separa por modelo e por uso, e esquece o que é antigo', () => {
  const hoje = new Date(2026, 11, 28, 10);
  let dias = { '2026-01-02': { 'conversa|google|velho': { vezes: 1, custo: 9, semPreco: 0 } }, '2026-11-30': { 'conversa|google|x': { vezes: 1, custo: 2, semPreco: 0 } } };
  dias = somar(dias, uso(), 'conversa', new Date(2026, 11, 27, 23, 59));
  dias = somar(dias, uso(), 'conversa', hoje);
  dias = somar(dias, uso(), 'conversa', hoje);
  dias = somar(dias, uso({ entrada: 0 }), 'voz', hoje);
  assert.equal(dias['2026-01-02'], undefined);
  const r = resumir(dias, hoje);
  perto(r.hoje.custo, 4.5 * 2 + 3.75);
  perto(r.mes.custo, 4.5 * 3 + 3.75); // novembro fica de fora
  assert.deepEqual(r.linhas.map((l) => [l.para, l.vezes]), [['conversa', 3], ['voz', 1]]);
  assert.equal(r.desde, '2026-11-30');
  assert.equal(diaDe(hoje), '2026-12-28');
});

test('somar não mexe no que recebeu', () => {
  const antes = {};
  somar(antes, uso(), 'conversa');
  assert.deepEqual(antes, {});
});

test('valor pequeno não aparece como zero, e sem preço é dito', () => {
  assert.equal(dinheiro(0), 'US$ 0,00');
  assert.equal(dinheiro(0.00000001), 'US$ 0,0001');
  assert.equal(dinheiro(0.0015), 'US$ 0,0015');
  assert.equal(dinheiro(0.0321), 'US$ 0,032');
  assert.equal(dinheiro(12.345), 'US$ 12,35');
  assert.equal(valorDe({ custo: 0, semPreco: 2 }), 'Sem preço');
  assert.equal(valorDe({ custo: 0.5, semPreco: 2 }), 'US$ 0,50');
});

test('o preço vira frase, com a mudança que já tem data', () => {
  assert.deepEqual(frasesDoPreco({ ...FLASH, depois: { a_partir: '2027-01-01', entrada: 1.5, saida: 7.5 } }), [
    'US$ 0,75 por milhão de tokens que ele lê e US$ 3,75 por milhão que ele escreve.', 'Muda em 1º/01/2027 para US$ 1,50 e US$ 7,50.']);
  assert.match(frasesDoPreco(null)[0], /não informou/);
  assert.match(frasesDoPreco(null, { local: true })[0], /não custa nada/);
  assert.match(frasesDoPreco({ entrada: 0, saida: 0 })[0], /grátis/);
});

test('na lista, o preço cabe em uma linha e o que falta não parece grátis', () => {
  assert.equal(precoCurto({ entrada: 1.5, saida: 7.5 }), 'Lê US$\u00a01,50 · escreve US$\u00a07,50');
  assert.equal(precoCurto({ entrada: 0, saida: 0 }), 'Grátis');
  assert.equal(precoCurto(null), 'Sem preço informado');
  assert.equal(precoCurto(undefined), '');
});

test('o limite do dia só para quando existe, e continuar libera mais um tanto só hoje', () => {
  const hoje = '2027-01-01';
  assert.equal(chegouNoLimite(99, 0, null, hoje), false);
  assert.equal(chegouNoLimite(0.49, 0.5, null, hoje), false);
  assert.equal(chegouNoLimite(0.5, 0.5, null, hoje), true);
  assert.equal(chegouNoLimite(0.6, 0.5, { dia: hoje, ate: 1.05 }, hoje), false);
  assert.equal(chegouNoLimite(1.05, 0.5, { dia: hoje, ate: 1.05 }, hoje), true);
  assert.equal(chegouNoLimite(0.6, 0.5, { dia: '2026-12-31', ate: 5 }, hoje), true);
});

test('o valor do limite aceita vírgula e recusa o que não serve', () => {
  assert.deepEqual(['0,75', 'US$ 2', '1.5', ',5'].map(lerValor), [0.75, 2, 1.5, 0.5]);
  assert.deepEqual(['', '0', '-1', 'abc', '1,2,3', '5000'].map(lerValor), [null, null, null, null, null, null]);
});

test('gastar menos manda só o final da conversa, começando por uma pergunta', () => {
  const papo = Array.from({ length: 21 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: String(i) }));
  const final = soOFinal(papo);
  assert.equal(final[0].role, 'user');
  assert.equal(final.length, 11);
  assert.equal(final.at(-1), papo.at(-1));
  assert.deepEqual(soOFinal(papo.slice(0, 3)), papo.slice(0, 3));
});

test('hoje aparece separado do mês, com uma linha por serviço', () => {
  const ontem = somar({}, uso(), 'conversa', new Date(2027, 0, 1));
  const dias = somar(somar(ontem, uso({ provider: 'openai', modelo: 'gpt-realtime-2.1-mini' }), 'aovivo', new Date(2027, 0, 2)), uso({ modelo: 'gemini-live-1' }), 'aovivo', new Date(2027, 0, 2));
  const r = resumir(dias, new Date(2027, 0, 2));
  assert.deepEqual(r.linhasHoje.map((l) => l.provider).sort(), ['google', 'openai']);
  assert.equal(r.linhas.length, 3);
});
