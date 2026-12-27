import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { avisoDoErro, avisoDoMicrofone, daquiA, fraseDoEstado, avisoDaVoz } from '../public/js/avisos.js';

const acoes = (aviso) => aviso.botoes.map(([, acao]) => acao);

test('cada erro que o servidor dá tem frase própria, curta e sem termo técnico', () => {
  const py = readFileSync(new URL('../backend/core/erros.py', import.meta.url), 'utf8');
  const codigos = new Set([...py.matchAll(/["']((?:sem|chave|limite|modelo|conversa|servico|ollama_)[a-z_]*)["']/g)].map((x) => x[1]));
  assert.ok(codigos.size >= 9, `achei só ${codigos.size} códigos`);
  for (const outro of ['limite_do_site', 'bloqueado', 'vazio', 'so_no_pc', 'sem_fala']) codigos.add(outro);
  const perdido = avisoDoErro({ code: 'desconhecido' }).texto;
  for (const code of codigos) {
    const { texto } = avisoDoErro({ code, provider: 'google' });
    assert.notEqual(texto, perdido, `${code} caiu na frase geral`);
    assert.ok(texto.length <= 105, `${code}: frase comprida demais (${texto.length})`);
    assert.doesNotMatch(texto, /API|HTTP|error|fetch|token|quota|undefined|null/i, code);
  }
});

test('o aviso fala do serviço certo e o botão resolve', () => {
  assert.equal(avisoDoErro({ code: 'chave_recusada', provider: 'openai' }).texto, 'A OpenAI não aceitou a sua chave.');
  assert.deepEqual(acoes(avisoDoErro({ code: 'chave_recusada', provider: 'openai' })), ['chaves']);
  assert.equal(avisoDoErro({ code: 'sem_chave', provider: 'groq' }).texto, 'Falta a chave da Groq para conversar.');
  assert.match(avisoDoErro({ code: 'chave_recusada', provider: 'google' }, { chaveDoServidor: true, web: true }).texto, /deste site/);
  assert.match(avisoDoErro({ code: 'chave_recusada', provider: 'google' }, { chaveDoServidor: true, web: false }).texto, /\.env/);
});

test('limite do dia, limite de poucos segundos e limite do site são coisas diferentes', () => {
  assert.match(avisoDoErro({ code: 'limite', per_day: true }).texto, /por hoje/);
  assert.match(avisoDoErro({ code: 'limite', seconds: 40 }).texto, /em 40 segundos/);
  assert.match(avisoDoErro({ code: 'limite' }).texto, /daqui a pouco/);
  assert.match(avisoDoErro({ code: 'limite_do_site', minutes: 12 }).texto, /em 12 minutos/);
  assert.equal(daquiA(1), 'em 1 segundo');
  assert.equal(daquiA(7200), 'em 2 horas');
});

test('internet que caiu e programa que fechou não se confundem', () => {
  assert.match(avisoDoErro({ code: 'sem_internet' }).texto, /Guardei sua pergunta/);
  assert.match(avisoDoErro({ code: 'servidor_fora' }, { web: false }).texto, /programa do Atom fechou/);
  assert.match(avisoDoErro({ code: 'servidor_fora' }, { web: true }).texto, /site do Atom/);
});

test('erro que ninguém previu ainda diz o que fazer', () => {
  for (const estranho of [null, {}, { code: 'novo_erro' }]) assert.deepEqual(acoes(avisoDoErro(estranho)), ['repetir']);
});

test('microfone: bloqueado, sem aparelho e ocupado pedem coisas diferentes', () => {
  assert.match(avisoDoMicrofone('NotAllowedError', { celular: true }).texto, /^Toque no cadeado/);
  assert.match(avisoDoMicrofone('NotAllowedError').texto, /^Clique no cadeado/);
  assert.match(avisoDoMicrofone('NotFoundError').titulo, /Não achei/);
  assert.match(avisoDoMicrofone('NotReadableError').titulo, /ocupado/);
});

test('uma frase de estado por vez, e o que está acontecendo agora ganha', () => {
  assert.equal(fraseDoEstado({}), 'Pronto para conversar');
  assert.equal(fraseDoEstado({ celular: true }), 'Atom');
  assert.equal(fraseDoEstado({ rosto: 'pensando', ferramenta: 'Pesquisando na internet' }), 'Pesquisando na internet');
  assert.equal(fraseDoEstado({ rosto: 'ouvindo', semInternet: true }), 'Ouvindo');
  assert.equal(fraseDoEstado({ rosto: 'parado', semInternet: true, semChave: true }), 'Sem internet');
  assert.equal(fraseDoEstado({ rosto: 'feliz', semChave: true, primeiraVez: true }), 'Oi! Vamos começar?');
  assert.equal(fraseDoEstado({ semChave: true }), 'Falta conectar uma chave');
  assert.equal(fraseDoEstado({ semChave: true, celular: true }), 'Atom'); // no celular a falta da chave fica na linha do modelo
  assert.equal(fraseDoEstado({ rosto: 'parado', preparando: true, semChave: true }), 'Preparando');
  assert.equal(fraseDoEstado({ rosto: 'dormindo' }), 'Dormindo');
});

test('a voz do Gemini falhou: diz o motivo e qual voz entrou no lugar', () => {
  assert.equal(avisoDaVoz({ code: 'limite', per_day: true }).texto, 'A voz do Gemini falhou: acabou o uso grátis de hoje. Usei a do navegador.');
  assert.equal(avisoDaVoz({ code: 'sem_internet' }, { testando: true }).texto, 'A voz do Gemini falhou: você está sem internet.');
  assert.deepEqual(avisoDaVoz({ code: 'chave_recusada' }).botoes, [['Trocar a chave', 'chaves']]);
  assert.match(avisoDaVoz(null).texto, /o Google não respondeu/);
});
