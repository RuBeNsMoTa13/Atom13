/**
 * QUEM PODE ATENDER O AO VIVO. A lista aparece ao tocar em Ao vivo, com o custo de cada um.
 * Serviço novo: uma linha aqui, com a classe que faz a ligação. Ela herda de AtomLive (live.js).
 * `dez`: estimativa em dólares para 10 minutos, com 20 falas e metade do tempo para cada lado. O menor valor é com
 * todo o desconto de conversa repetida; o maior, com nenhum. O Muse cobra por minuto ligado, então o valor é fixo. Conta de 01/01/2027, com os preços das páginas oficiais:
 * https://ai.google.dev/gemini-api/docs/pricing e https://developers.openai.com/api/docs/pricing
 */
import { AtomLive } from './live.js';
import { AtomLiveGPT } from './live-gpt.js';
import { AtomLiveMuse } from './live-muse.js';

export const LIGACOES = [
  { id: 'gemini', provider: 'google', modelo: '', nome: 'Gemini', nota: 'Padrão, o mais novo', dez: [0.17, 0.8], Classe: AtomLive },
  { id: 'gemini-4', provider: 'google', modelo: 'gemini-4-live', nome: 'Gemini 4 Live', nota: 'Versão anterior', dez: [0.17, 0.8], Classe: AtomLive },
  { id: 'gemini-3.8', provider: 'google', modelo: 'gemini-3.8-live', nome: 'Gemini 3.8 Live', nota: 'Versão mais antiga', dez: [0.17, 0.8], Classe: AtomLive },
  { id: 'gpt-mini', provider: 'openai', modelo: 'gpt-realtime-2.1-mini', nome: 'GPT mini', nota: 'O GPT mais barato', dez: [0.25, 1.05], Classe: AtomLiveGPT },
  { id: 'gpt', provider: 'openai', modelo: 'gpt-realtime-2.1', nome: 'GPT completo', nota: 'O mais caro da lista', dez: [0.75, 3.35], Classe: AtomLiveGPT },
  { id: 'muse', provider: 'meta', modelo: '', nome: 'Muse', nota: 'Não vê a tela nem pesquisa', dez: [0.2], Classe: AtomLiveMuse }
];

const comCentavos = (v) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "US$ 0,25 a 1,05", ou um valor só quando o preço é fixo. */
export const custoDeDez = ({ dez: [menor, maior] }) => `US$\u00a0${comCentavos(menor)}${maior && maior !== menor ? ` a\u00a0${comCentavos(maior)}` : ''}`;
