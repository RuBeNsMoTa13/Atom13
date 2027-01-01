/**
 * QUANTO A IA JÁ GASTOU: soma o que cada serviço diz que usou, com o preço que o servidor informa
 * (backend/core/precos.py), e guarda por dia neste navegador. É uma estimativa: a conta certa é a do serviço.
 * As contas não tocam na tela (testado em tests/test_gasto.mjs).
 */

import { guardar, ler } from './preferencias.js';

const GUARDADO = 'atom_gastos';
const LIBERADO = 'atom_limite_liberado';
const DIAS_GUARDADOS = 62; // o mês atual inteiro e o anterior

export const USOS = { conversa: 'Conversa', aovivo: 'Ao vivo', voz: 'Voz do Gemini', transcricao: 'Ouvir você', pesquisa: 'Tradução da pesquisa' };

/** Quanto custou, em dólares. O preço é por 1 milhão de tokens. null = ninguém informou o preço (não é o mesmo que grátis). */
export function custoDe(uso) {
  if (typeof uso.custo === 'number') return uso.custo;
  const { preco: p, entrada = 0, saida = 0, audio_entrada: ouviu = 0, imagem_entrada: viu = 0, audio_saida: falou = 0, cache = 0 } = uso;
  if (!p) return null;
  const leu = Math.max(0, entrada - ouviu - viu) * p.entrada + ouviu * (p.audio_entrada ?? p.entrada) + viu * (p.imagem_entrada ?? p.entrada);
  // O que o serviço já tinha guardado sai com desconto, e o desconto vale igual para texto e som
  const desconto = entrada && p.entrada && p.cache !== undefined ? Math.min(1, cache / entrada) * (1 - p.cache / p.entrada) : 0;
  const respondeu = Math.max(0, saida - falou) * p.saida + falou * (p.audio_saida ?? p.saida);
  return (leu * (1 - desconto) + respondeu) / 1e6;
}

/** O que o Ao vivo diz ao fim de cada vez. O Google cobra de novo, a cada vez, tudo o que já foi dito: está nos detalhes. */
export function usoDoAoVivo(dados, modelo, preco) {
  const soma = (detalhes, tipos) => (detalhes || []).filter((d) => !tipos || tipos.includes(d.modality)).reduce((t, d) => t + (d.tokenCount || 0), 0);
  const { promptTokensDetails: leu, responseTokensDetails: disse } = dados;
  return {
    provider: 'google', modelo, preco,
    entrada: Math.max(dados.promptTokenCount || 0, soma(leu)) + (dados.toolUsePromptTokenCount || 0),
    audio_entrada: soma(leu, ['AUDIO']),
    imagem_entrada: soma(leu, ['IMAGE', 'VIDEO']),
    cache: dados.cachedContentTokenCount || 0,
    saida: Math.max(dados.responseTokenCount || 0, soma(disse)) + (dados.thoughtsTokenCount || 0),
    audio_saida: soma(disse, ['AUDIO'])
  };
}

const dois = (n) => String(n).padStart(2, '0');
/** "2026-12-28", no horário da pessoa. */
export const diaDe = (data) => `${data.getFullYear()}-${dois(data.getMonth() + 1)}-${dois(data.getDate())}`;

/** Junta um uso aos dias já guardados. Devolve dias novos, sem mexer nos de antes. */
export function somar(dias, uso, para, agora = new Date()) {
  const hoje = diaDe(agora);
  const limite = diaDe(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - DIAS_GUARDADOS));
  const novos = Object.fromEntries(Object.entries(dias).filter(([dia]) => dia > limite));
  const chave = `${para}|${uso.provider}|${uso.modelo}`;
  const antes = novos[hoje]?.[chave] || { vezes: 0, custo: 0, semPreco: 0 };
  const custo = custoDe(uso);
  novos[hoje] = { ...novos[hoje], [chave]: { vezes: antes.vezes + 1, custo: antes.custo + (custo || 0), semPreco: antes.semPreco + (custo === null ? 1 : 0) } };
  return novos;
}

/** Hoje, este mês e, do que mais gastou para o que menos gastou, onde foi. */
export function resumir(dias, agora = new Date()) {
  const hoje = diaDe(agora);
  const total = () => ({ vezes: 0, custo: 0, semPreco: 0 });
  const juntar = (a, b) => { a.vezes += b.vezes; a.custo += b.custo; a.semPreco += b.semPreco; };
  const r = { hoje: total(), mes: total(), desde: Object.keys(dias).sort()[0] || null, linhas: [], linhasHoje: [] };
  const linhas = new Map();
  const doMaior = (a, b) => b.custo - a.custo || b.vezes - a.vezes;
  Object.entries(dias).forEach(([dia, usos]) => {
    if (dia.slice(0, 7) !== hoje.slice(0, 7)) return;
    Object.entries(usos).forEach(([chave, uso]) => {
      const [para, provider, ...modelo] = chave.split('|');
      const quem = { para, provider, modelo: modelo.join('|') };
      if (!linhas.has(chave)) linhas.set(chave, { ...quem, ...total() });
      juntar(linhas.get(chave), uso);
      juntar(r.mes, uso);
      if (dia === hoje) { juntar(r.hoje, uso); r.linhasHoje.push({ ...quem, ...uso }); }
    });
  });
  r.linhas = [...linhas.values()].sort(doMaior);
  r.linhasHoje.sort(doMaior);
  return r;
}

/** "US$ 0,03". Valor pequeno ganha mais casas, para não parecer que foi de graça. */
export function dinheiro(valor) {
  if (valor > 0 && valor < 0.0001) return 'US$ 0,0001';
  const casas = valor === 0 || valor >= 0.1 ? 2 : valor >= 0.01 ? 3 : 4;
  return `US$ ${valor.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })}`;
}

/** O total em palavras: o que não tem preço nunca aparece como zero. */
export const valorDe = ({ custo, semPreco }) => (semPreco && !custo ? 'Sem preço' : dinheiro(custo));

const semSobra = (v) => `US$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;

/** O preço do modelo em uma ou duas frases. */
export function frasesDoPreco(preco, { local = false } = {}) {
  if (local) return ['Roda no seu PC e não custa nada.'];
  if (!preco) return ['O serviço não informou o preço deste modelo.'];
  if (!preco.entrada && !preco.saida) return ['Este modelo é grátis.'];
  const frases = [`${semSobra(preco.entrada)} por milhão de tokens que ele lê e ${semSobra(preco.saida)} por milhão que ele escreve.`];
  if (preco.depois) {
    const [ano, mes, dia] = preco.depois.a_partir.split('-').map(Number);
    frases.push(`Muda em ${dia === 1 ? '1º' : dia}/${dois(mes)}/${ano} para ${semSobra(preco.depois.entrada)} e ${semSobra(preco.depois.saida)}.`);
  }
  return frases;
}

/** O preço em uma linha curta, para a lista de modelos. undefined = nem foi perguntado. */
export function precoCurto(preco) {
  if (preco === undefined) return '';
  if (!preco) return 'Sem preço informado';
  if (!preco.entrada && !preco.saida) return 'Grátis';
  return `Lê ${semSobra(preco.entrada)} · escreve ${semSobra(preco.saida)}`.replace(/US\$ /g, 'US$\u00a0');
}

/** "0,50", "US$ 2" ou "1.5" vira número. null = não é um valor que sirva de limite. */
export function lerValor(texto) {
  const t = String(texto).replace(/US\$|\s/gi, '').replace(',', '.');
  const n = /^\d*\.?\d+$|^\d+\.$/.test(t) ? Number(t) : NaN;
  return n >= 0.01 && n <= 1000 ? Math.round(n * 100) / 100 : null;
}

/** Já gastou o que queria hoje? `liberado` = a pessoa mandou continuar hoje, até esse total. Sem limite (0), nunca. */
export function chegouNoLimite(custoDeHoje, limite, liberado, hoje) {
  if (!(limite > 0)) return false;
  return custoDeHoje >= (liberado?.dia === hoje ? Math.max(limite, liberado.ate) : limite);
}

const MENSAGENS_RELIDAS = 12;
/** Gastar menos: a IA relê só o final da conversa, começando sempre por uma pergunta. */
export function soOFinal(mensagens) {
  const fim = mensagens.slice(-MENSAGENS_RELIDAS);
  while (fim.length > 1 && fim[0].role !== 'user') fim.shift();
  return fim;
}

const guardados = () => {
  try { const d = JSON.parse(localStorage.getItem(GUARDADO) || '{}'); return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; } catch (e) { return {}; }
};

/** O caderno de gastos deste navegador. Lê de novo a cada vez, porque pode haver outra aba aberta. */
export const gasto = {
  aoMudar: null,
  /** Anota um uso e devolve quanto custou. */
  anotar(uso, para = 'conversa') {
    if (!uso) return null;
    try { localStorage.setItem(GUARDADO, JSON.stringify(somar(guardados(), uso, uso.para || para))); } catch (e) {}
    this.aoMudar?.();
    return custoDe(uso);
  },
  resumo: () => resumir(guardados()),

  /** O limite vale para tudo o que é cobrado, de qualquer serviço: quem gasta pergunta aqui antes. */
  get limite() { return ler('limite_dia'); },
  mudarLimite(valor) {
    guardar('limite_dia', valor || 0);
    try { localStorage.removeItem(LIBERADO); } catch (e) {}
    this.aoMudar?.();
  },
  parado() {
    let liberado = null;
    try { liberado = JSON.parse(localStorage.getItem(LIBERADO) || 'null'); } catch (e) {}
    return chegouNoLimite(this.resumo().hoje.custo, this.limite, liberado, diaDe(new Date()));
  },
  /** Continuar mesmo assim: libera mais um tanto igual, só hoje. Depois avisa de novo. */
  get proximoAviso() { return this.resumo().hoje.custo + this.limite; },
  liberarMais() {
    try { localStorage.setItem(LIBERADO, JSON.stringify({ dia: diaDe(new Date()), ate: this.proximoAviso })); } catch (e) {}
    this.aoMudar?.();
  }
};
