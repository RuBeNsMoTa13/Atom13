/**
 * ESCOLHAS DA PESSOA, guardadas neste navegador, e as chaves de IA, que somem ao fechar a aba.
 * O Modo autônomo fica de fora de propósito: ele roda comandos sem perguntar, então sempre começa desligado.
 */
const numero = (min, max, padrao) => ({
  ler: (t) => { const n = t === null ? NaN : Number(t); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : padrao; },
  escrever: String
});
const ligado = (padrao) => ({ ler: (t) => (t === null ? padrao : t === '1'), escrever: (v) => (v ? '1' : '0') });

const ESCOLHAS = {
  modelo: { ler: (t) => t || '', escrever: String },
  voz_ligada: ligado(true),
  efeitos: ligado(true),
  live_explicado: ligado(false), // o balão que explica o Ao vivo só aparece na primeira vez
  voz_economia_avisada: ligado(false), // o balão da voz que a economia de dados segurou, também uma vez só
  voz_gpt: { ler: (t) => t || 'marin', escrever: String }, // a voz do GPT no Ao vivo
  voz_velocidade: numero(0.8, 1.5, 1.05),
  voz_tom: numero(0.6, 1.4, 0.95),
  criatividade: numero(0, 1, 0.7),
  limite_dia: numero(0, 1000, 0), // quanto a pessoa quer gastar por dia, em dólares. 0 = sem limite
  gastar_menos: ligado(false),
  modelos_falhos: { // os que o serviço recusou ao usar: ["api:google:gemini-x"]
    ler: (t) => { try { const l = JSON.parse(t || '[]'); return Array.isArray(l) ? l.filter((id) => typeof id === 'string') : []; } catch (e) { return []; } },
    escrever: (l) => JSON.stringify(l)
  },
  meus_modelos: { // só na web; na Python quem guarda é o PC
    ler: (t) => { try { const l = JSON.parse(t || '[]'); return Array.isArray(l) ? l.filter((m) => m && m.id && m.provider && m.model_id) : []; } catch (e) { return []; } },
    escrever: (l) => JSON.stringify(l)
  }
};

export function ler(nome) {
  let texto = null;
  try { texto = localStorage.getItem(`atom_${nome}`); } catch (e) {}
  return ESCOLHAS[nome].ler(texto);
}

export function guardar(nome, valor) {
  try { localStorage.setItem(`atom_${nome}`, ESCOLHAS[nome].escrever(valor)); } catch (e) {}
}

const NOME_DA_CHAVE = 'jarvis_key_';

export function chaveDe(servico) {
  try { return sessionStorage.getItem(NOME_DA_CHAVE + servico) || null; } catch (e) { return null; }
}

export function guardarChave(servico, chave) {
  try { sessionStorage.setItem(NOME_DA_CHAVE + servico, chave); } catch (e) {}
}

export function tirarChave(servico) {
  try { sessionStorage.removeItem(NOME_DA_CHAVE + servico); } catch (e) {}
}
