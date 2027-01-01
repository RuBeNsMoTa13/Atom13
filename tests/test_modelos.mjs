import test from 'node:test';
import assert from 'node:assert/strict';
import { servico, servicoDaChave, partesDoModelo, nomeDoModelo, fraseDoModelo, avisoDoModelo, ordenarModelos, procurarModelo, modeloInicial } from '../public/js/modelos.js';

const m = (id) => ({ id, provider: partesDoModelo(id).servico, model_id: partesDoModelo(id).nome, name: partesDoModelo(id).nome });

test('reconhece o serviço pelo começo da chave, e não chuta quando não dá para saber', () => {
  const chaves = {
    AIzaSyA1234567890: 'google', 'AQ.Ab8RN6': 'google', 'sk-ant-api03-xyz': 'claude', 'sk-or-v1-abc': 'openrouter',
    'sk-proj-abc': 'openai', gsk_abc: 'groq', 'xai-abc': 'xai', 'nvapi-abc': 'nvidia', LLM_123_abc: 'meta'
  };
  for (const [chave, dono] of Object.entries(chaves)) assert.equal(servicoDaChave(`  ${chave} `), dono, chave);
  assert.equal(servicoDaChave(`sk-${'0123456789abcdef'.repeat(2)}`), 'deepseek');
  assert.equal(servicoDaChave('kX9pQ2rT7vW4'), null, 'chave da Mistral não tem começo próprio');
  assert.equal(servicoDaChave(''), null);
});

test('o serviço entra na frase com o artigo certo', () => {
  assert.equal(servico('google'), 'o Google');
  assert.equal(servico('openai', 'd'), 'da OpenAI');
  assert.equal(servico('groq', 'n'), 'na Groq');
  assert.equal(servico(''), 'o serviço de IA');
});

test('nome do modelo fica como a pessoa conhece', () => {
  const nomes = {
    'api:google:gemini-3.8-flash': 'Gemini 3.8 Flash',
    'api:google:gemini-flash-latest': 'Gemini Flash (mais novo)',
    'api:google:gemini-3.1-pro-preview': 'Gemini 3.1 Pro Preview',
    'api:openai:gpt-6-luna': 'GPT 6 Luna',
    'api:openai:gpt-6.1-terra-2026-05-14': 'GPT 6.1 Terra',
    'api:claude:claude-sonnet-5-6': 'Claude Sonnet 5.6',
    'api:groq:openai/gpt-oss-120b': 'GPT OSS 120B',
    'api:deepseek:deepseek-v4-pro': 'DeepSeek V4 Pro',
    'api:openrouter:openrouter/free': 'OpenRouter Free',
    'api:nvidia:nvidia/nemotron-3.5-lightning-30b-a3b': 'Nemotron 3.5 Lightning 30B A3B',
    'api:meta:muse-ember-1.1': 'Muse Ember 1.1',
    'llama3.2:3b': 'Llama 3.2 3B',
    'qwen3:8b': 'Qwen 3 8B',
    'gemma4:latest': 'Gemma 4'
  };
  for (const [id, nome] of Object.entries(nomes)) assert.equal(nomeDoModelo(id), nome, id);
});

test('a frase do modelo só diz o que é certo', () => {
  assert.match(fraseDoModelo('api:google:gemini-3.8-flash'), /uso grátis/);
  assert.match(fraseDoModelo('api:google:gemini-3.1-pro-preview'), /Pago/);
  assert.equal(fraseDoModelo('api:google:gemini-2.5-pro'), 'Mais forte');
  assert.match(fraseDoModelo('api:groq:openai/gpt-oss-20b'), /Muito rápido/);
  assert.equal(fraseDoModelo('api:openai:gpt-6-luna'), '');
  assert.equal(fraseDoModelo('llama3.2:3b'), '');
});

test('o recomendado vem primeiro e os pagos por último', () => {
  const lista = ['gemini-3.1-pro-preview', 'gemini-2.5-flash', 'gemini-3.8-flash', 'gemini-3.6-flash'].map((n) => m(`api:google:${n}`));
  const ordem = ordenarModelos(lista, 'api:google:gemini-3.6-flash').map((x) => x.model_id);
  assert.deepEqual(ordem, ['gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-3.1-pro-preview']);
});

test('procurar acha pelo nome de gente, pelo nome técnico e pelo serviço', () => {
  const lista = ['api:google:gemini-3.8-flash', 'api:openai:gpt-6-luna', 'api:groq:openai/gpt-oss-120b'].map(m);
  assert.deepEqual(procurarModelo(lista, 'gemini 3.8').map((x) => x.model_id), ['gemini-3.8-flash']);
  assert.deepEqual(procurarModelo(lista, 'GPT OSS').map((x) => x.model_id), ['openai/gpt-oss-120b']);
  assert.deepEqual(procurarModelo(lista, 'groq').map((x) => x.model_id), ['openai/gpt-oss-120b']);
  assert.equal(procurarModelo(lista, '').length, 3);
});

test('ao abrir: usa o que a pessoa deixou, senão o recomendado de quem tem chave, senão o do PC', () => {
  const base = { servicosComChave: ['google'], recomendados: { google: 'api:google:gemini-3.8-flash' }, locais: [{ name: 'llama3.2:3b' }], padraoLocal: 'llama3.2:3b' };
  assert.equal(modeloInicial({ ...base, salvo: 'api:google:gemini-3.6-flash' }), 'api:google:gemini-3.6-flash');
  assert.equal(modeloInicial({ ...base, salvo: 'llama3.2:3b' }), 'llama3.2:3b');
  assert.equal(modeloInicial({ ...base, salvo: 'api:openai:gpt-6-luna' }), 'api:google:gemini-3.8-flash', 'a chave da OpenAI não está mais na aba');
  assert.equal(modeloInicial({ ...base, salvo: '' }), 'api:google:gemini-3.8-flash');
  assert.equal(modeloInicial({ ...base, salvo: '', servicosComChave: [], recomendados: {} }), 'llama3.2:3b');
  assert.equal(modeloInicial({ salvo: 'x', servicosComChave: [], recomendados: {}, locais: [], padraoLocal: '' }), '');
});

test('quem saiu do ar, ou falhou com esta chave, fica no fim e diz por quê', () => {
  const lista = [{ ...m('api:google:gemini-3.7-flash'), fora: true, vira: 'gemini-3.8-flash' }, { ...m('api:google:gemini-3.8-flash'), falhou: true },
    m('api:google:gemini-3.1-pro-preview'), m('api:google:gemini-2.5-flash-lite')];
  assert.deepEqual(ordenarModelos(lista).map((x) => x.model_id), ['gemini-2.5-flash-lite', 'gemini-3.1-pro-preview', 'gemini-3.8-flash', 'gemini-3.7-flash']);
  assert.equal(avisoDoModelo(lista[0]), 'Aposentado. Quem responde é o Gemini 3.8 Flash');
  assert.equal(avisoDoModelo({ provider: 'google', fora: true, sai: '2026-12-01', vira: 'gemini-3.8-flash' }), 'Aposentado em 1º/12/2026. Quem responde é o Gemini 3.8 Flash');
  assert.equal(avisoDoModelo(lista[1]), 'Não funcionou com a sua chave');
  assert.equal(avisoDoModelo({ fora: true, sai: '2026-07-24' }), 'Saiu do ar em 24/07/2026');
  assert.equal(avisoDoModelo({ fora: false, sai: '2027-01-22' }), 'Sai do ar em 22/01/2027');
  assert.equal(avisoDoModelo(lista[2]), '');
});
