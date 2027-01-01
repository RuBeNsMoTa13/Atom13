/**
 * SERVIÇOS DE IA E MODELOS: de quem é a chave, como chamar cada modelo e o que mostrar primeiro.
 * Não toca na tela (testado em tests/test_modelos.mjs).
 */

export const SERVICOS = {
  google: { nome: 'Google', artigo: 'o' },
  openai: { nome: 'OpenAI', artigo: 'a' },
  claude: { nome: 'Claude', artigo: 'o' },
  groq: { nome: 'Groq', artigo: 'a' },
  openrouter: { nome: 'OpenRouter', artigo: 'o' },
  deepseek: { nome: 'DeepSeek', artigo: 'o' },
  xai: { nome: 'xAI', artigo: 'a' },
  mistral: { nome: 'Mistral', artigo: 'a' },
  meta: { nome: 'Meta', artigo: 'a' },
  nvidia: { nome: 'NVIDIA', artigo: 'a' },
  custom: { nome: 'Outro servidor', artigo: 'o' },
  ollama: { nome: 'Ollama', artigo: 'o' }
};

/** Nome do serviço para caber na frase: "o Google", "da OpenAI", "na Groq". */
export function servico(id, preposicao = '') {
  const { nome, artigo } = SERVICOS[id] || { nome: 'serviço de IA', artigo: 'o' };
  return `${preposicao}${artigo} ${nome}`;
}

/** De qual serviço é a chave, pelo começo dela. null = não dá para saber (a Mistral, por exemplo). */
export function servicoDaChave(chave) {
  const c = String(chave || '').trim();
  if (/^(AIza|AQ\.)/.test(c)) return 'google'; // AIza = antiga; AQ. = as que o AI Studio cria hoje
  if (/^sk-ant-/.test(c)) return 'claude';
  if (/^sk-or-/.test(c)) return 'openrouter';
  if (/^sk-[0-9a-f]{32}$/.test(c)) return 'deepseek';
  if (/^sk-/.test(c)) return 'openai';
  if (/^gsk_/.test(c)) return 'groq';
  if (/^xai-/.test(c)) return 'xai';
  if (/^LLM[_|]/.test(c)) return 'meta';
  if (/^nvapi-/.test(c)) return 'nvidia';
  return null;
}

/** "api:google:gemini-3.8-flash" vira { servico, nome }. Sem o prefixo, é modelo do Ollama. */
export function partesDoModelo(id) {
  const m = /^api:([a-z]+):(.+)$/.exec(id || '');
  return m ? { servico: m[1], nome: m[2] } : { servico: null, nome: id || '' };
}

const GRAFIA = { gpt: 'GPT', oss: 'OSS', glm: 'GLM', deepseek: 'DeepSeek', openrouter: 'OpenRouter', it: '' };

/** Nome para gente ler: "gpt-6-luna" vira "GPT 6 Luna", "llama3.2:3b" vira "Llama 3.2 3B". */
export function nomeDoModelo(id) {
  const [caminho, etiqueta = ''] = partesDoModelo(id).nome.replace(/^models\//, '').split(':');
  const nome = caminho.startsWith('openrouter/') ? caminho.replace('/', '-') : caminho.split('/').pop();
  const maisNovo = /-latest$/.test(nome) ? ' (mais novo)' : '';
  const palavras = nome
    .replace(/-latest$/, '')
    .replace(/-(\d{4}-\d{2}-\d{2}|\d{2}-\d{4}|\d{8}|\d{4})$/, '') // data da versão
    .replace(/([a-z]{2,})(\d)/gi, '$1-$2') // llama3.2, qwen3
    .replace(/-(\d{1,2})-(\d{1,2})(?=-|$)/, '-$1.$2') // sonnet-5-6
    .split(/[-_\s]+/);
  const texto = palavras.map((p, i) => {
    const baixa = p.toLowerCase();
    if (baixa in GRAFIA) return GRAFIA[baixa];
    if (/^a?\d+(x\d+)?(\.\d+)?[bmk]$/.test(baixa)) return baixa.toUpperCase().replace('X', 'x'); // 30B, 8x7B
    if (/^o\d/.test(baixa) && i === 0) return baixa; // o3, o4 da OpenAI
    return p.charAt(0).toUpperCase() + p.slice(1);
  }).filter(Boolean).join(' ');
  const tamanho = /^\d+(\.\d+)?[bmk]$/i.test(etiqueta) ? ` ${etiqueta.toUpperCase()}` : '';
  return `${texto}${tamanho}${maisNovo}` || id || '';
}

const versao = (nome) => {
  const m = /(\d+)(?:[.-](\d{1,2}))?(?!\d)/.exec(nome);
  return m ? Number(`${m[1]}.${m[2] || 0}`) : 0;
};

/** O que vale saber antes de escolher. Vazio quando não há nada certo a dizer. */
export function fraseDoModelo(id) {
  const { servico: de, nome } = partesDoModelo(id);
  if (/:free$|\/free$/.test(nome)) return 'Grátis';
  if (de === 'groq') return 'Muito rápido. Tem uso grátis';
  if (de !== 'google') return '';
  if (/flash-lite/.test(nome)) return 'O mais rápido e econômico. Tem uso grátis';
  if (/flash/.test(nome)) return 'Rápido. Tem uso grátis';
  if (/hydrogen|helium/.test(nome)) return 'Tem uso grátis';
  if (/pro|argon|carbon|neon/.test(nome)) return versao(nome) >= 3 ? 'Mais forte. Pago' : 'Mais forte';
  return '';
}

const dataCurta = (data) => { const [ano, mes, dia] = data.split('-').map(Number); return `${dia === 1 ? '1º' : String(dia).padStart(2, '0')}/${String(mes).padStart(2, '0')}/${ano}`; };

/** Se o modelo saiu ou vai sair do ar, pelo que o serviço anunciou (`fora`, `sai`, `vira`) ou porque falhou aqui (`falhou`). */
export function avisoDoModelo({ provider, fora, sai, vira, falhou }) {
  if (vira) return `Aposentado${sai ? ` em ${dataCurta(sai)}` : ''}. Quem responde é o ${nomeDoModelo(`api:${provider}:${vira}`)}`;
  if (fora) return `Saiu do ar em ${dataCurta(sai)}`;
  if (falhou) return 'Não funcionou com a sua chave';
  return sai ? `Sai do ar em ${dataCurta(sai)}` : '';
}

/** O recomendado primeiro, depois os grátis e os mais novos. Os que não estão mais disponíveis ficam no fim. */
export function ordenarModelos(modelos, recomendado = '') {
  const foraDoAr = (m) => (m.fora || m.falhou ? 1 : 0);
  const pago = (m) => /Pago/.test(fraseDoModelo(m.id)) ? 1 : 0;
  return [...modelos].sort((a, b) => (b.id === recomendado) - (a.id === recomendado)
    || foraDoAr(a) - foraDoAr(b)
    || pago(a) - pago(b)
    || versao(b.model_id) - versao(a.model_id)
    || a.model_id.length - b.model_id.length
    || a.model_id.localeCompare(b.model_id));
}

const simples = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9.]+/g, ' ').trim();

export function procurarModelo(modelos, busca) {
  const partes = simples(busca).split(' ').filter(Boolean);
  return modelos.filter((m) => {
    const alvo = simples(`${m.name} ${nomeDoModelo(m.id)} ${m.model_id} ${SERVICOS[m.provider]?.nome}`);
    return partes.every((p) => alvo.includes(p));
  });
}

/** Qual modelo usar ao abrir: o que a pessoa deixou escolhido, senão o recomendado de quem tem chave, senão o do PC. */
export function modeloInicial({ salvo, servicosComChave, recomendados, locais, padraoLocal, meus = [] }) {
  const de = partesDoModelo(salvo).servico;
  if (salvo && (de ? servicosComChave.includes(de) : locais.some((m) => m.name === salvo))) return salvo;
  const primeiro = servicosComChave.find((s) => recomendados[s]);
  if (primeiro) return recomendados[primeiro];
  const meu = meus.find((m) => servicosComChave.includes(m.provider));
  if (meu) return meu.id;
  return locais.some((m) => m.name === padraoLocal) ? padraoLocal : locais[0]?.name || '';
}
