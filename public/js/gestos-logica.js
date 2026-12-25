/**
 * MODO GESTOS: funções puras (sem tela nem câmera) para a roda de notas, a mão e a voz.
 */
import { nomeDaNota, notaDeApoio } from './vault-texto.js';

const simples = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

// ---------- RODA ----------
/** Pastas e notas de um nível do vault. Pasta única é aberta sozinha. */
export function nivelDoVault(paths, pasta = '') {
  const prefixo = pasta ? pasta + '/' : '';
  const pastas = new Map();
  const notas = [];
  paths.forEach((p) => {
    if (!p.startsWith(prefixo) || notaDeApoio(p)) return;
    const resto = p.slice(prefixo.length);
    const corte = resto.indexOf('/');
    if (corte < 0) notas.push({ tipo: 'nota', nome: nomeDaNota(p), caminho: p });
    else pastas.set(resto.slice(0, corte), (pastas.get(resto.slice(0, corte)) || 0) + 1);
  });
  const itens = [...[...pastas].map(([nome, total]) => ({ tipo: 'pasta', nome, caminho: prefixo + nome, total })), ...notas];
  if (itens.length === 1 && itens[0].tipo === 'pasta') return nivelDoVault(paths, itens[0].caminho);
  return { pasta, itens };
}

/** Pasta de cima que realmente mostra outra coisa; null quando já está no começo. */
export function pastaDeCima(paths, pasta) {
  if (pasta === nivelDoVault(paths).pasta) return null;
  return nivelDoVault(paths, pasta.split('/').slice(0, -1).join('/')).pasta;
}

/** O que cabe na roda; com itens demais, o último lugar vira "Mais". */
export function paginaDaRoda(itens, pagina, max) {
  if (itens.length <= max) return itens;
  const por = max - 1;
  const paginas = Math.ceil(itens.length / por);
  const inicio = (pagina % paginas) * por;
  return [...itens.slice(inicio, inicio + por), { tipo: 'mais', nome: 'Mais' }];
}

/** Item mais perto da mão; só troca quando outro fica claramente mais perto. */
export function itemMaisPerto(centros, ponto, atual, alcance) {
  let melhor = -1;
  let menor = alcance;
  centros.forEach((c, i) => {
    const d = Math.hypot(c.x - ponto.x, c.y - ponto.y) - (i === atual ? alcance * 0.2 : 0);
    if (d < menor) { menor = d; melhor = i; }
  });
  return melhor;
}

// ---------- MÃO ----------
/** Índice do botão mais perto do dedo, até `folga` px fora da borda; -1 quando nenhum. */
export function botaoPerto(caixas, ponto, folga) {
  let melhor = -1;
  let menor = folga;
  caixas.forEach((c, i) => {
    const d = Math.hypot(Math.max(c.x - ponto.x, 0, ponto.x - c.x - c.w), Math.max(c.y - ponto.y, 0, ponto.y - c.y - c.h));
    if (d < menor) { menor = d; melhor = i; }
  });
  return melhor;
}

/** Da posição na câmera para a tela: imagem espelhada e cortada para preencher (object-fit: cover). */
export function naTela(ponto, video, tela) {
  const escala = Math.max(tela.w / video.w, tela.h / video.h);
  return {
    x: tela.w / 2 + (0.5 - ponto.x) * video.w * escala,
    y: tela.h / 2 + (ponto.y - 0.5) * video.h * escala
  };
}

/** Lê os 21 pontos do MediaPipe. `proporcao` = largura / altura da câmera. */
export function lerMao(pontos, proporcao = 1) {
  const dist = (a, b) => Math.hypot((pontos[a].x - pontos[b].x) * proporcao, pontos[a].y - pontos[b].y);
  const tamanho = Math.max(dist(0, 9), dist(5, 17) * 1.4) || 1;
  const abertos = [[8, 6], [12, 10], [16, 14], [20, 18]].every(([ponta, meio]) => dist(ponta, 0) > dist(meio, 0) * 1.12);
  const pinca = dist(4, 8) / tamanho;
  return {
    // O círculo da tela segue a ponta do indicador, que é com o que a pessoa aponta
    x: pontos[8].x,
    y: pontos[8].y,
    pinca,
    aberta: abertos && pinca > 0.5
  };
}

/** Quanto clarear o quadro antes de procurar a mão (1 = nada). `media` = brilho médio de 0 a 255. */
export function ganhoParaLer(media) {
  return Math.max(1, Math.min(6, 110 / Math.max(media, 1)));
}

/** Quanto clarear ou escurecer a webcam (1 = como veio). `media` = brilho médio de 0 a 255. */
export function luzDaCamera(media) {
  return Math.max(0.55, Math.min(2.4, 62 / Math.max(media, 1)));
}

/** Transforma leituras tremidas em gestos firmes: cada gesto vale uma vez até ser desfeito. */
export class GestoFirme {
  constructor() { this.zerar(); }

  zerar() {
    this.desde = null;
    this.gesto = null;
    // Mão que já entra na tela fazendo um gesto não dispara nada: precisa desfazer antes
    this.pincaLivre = false;
    this.palmaLivre = false;
    this.ultimaMao = -Infinity;
    this.ponto = null;
    this.mira = null;
    this.rastro = [];
  }

  /**
   * Fechar os dedos arrasta a ponta do indicador para baixo. A mira volta para onde ela estava
   * quando os dedos começaram a fechar, senão a pinça escolhe o botão vizinho.
   */
  antesDeFechar(agora) {
    const r = this.rastro;
    let i = r.length - 1;
    while (i > 0 && r[i - 1].pinca > r[i].pinca + 0.02 && agora - r[i - 1].quando <= 400) i--;
    return r[i].ponto;
  }

  /**
   * `tempos` = quanto segurar cada gesto, em ms. Devolve { ponto, mira, gesto, disparou }:
   * `ponto` segue o dedo; `mira` é o que a pessoa aponta e fica presa enquanto os dedos estão juntos.
   */
  passo(mao, agora, tempos) {
    if (!mao) {
      if (agora - this.ultimaMao > 500) this.zerar(); // piscada curta não desfaz nada
      return { ponto: this.ponto, mira: this.mira, gesto: null, disparou: null };
    }
    this.ultimaMao = agora;
    const p = this.ponto;
    // Mão quase parada: segura o tremor. Mão andando: acompanha sem ficar para trás
    const passo = p ? Math.min(1, 0.3 + Math.hypot(mao.x - p.x, mao.y - p.y) * 14) : 1;
    this.ponto = p ? { x: p.x + (mao.x - p.x) * passo, y: p.y + (mao.y - p.y) * passo } : { x: mao.x, y: mao.y };

    this.rastro = [...this.rastro.filter((r) => agora - r.quando <= 500), { ponto: this.ponto, pinca: mao.pinca, quando: agora }];

    const juntou = mao.pinca < (this.gesto === 'pinca' ? 0.46 : 0.32);
    const gesto = juntou ? 'pinca' : mao.aberta ? 'palma' : null;
    if (gesto !== this.gesto) {
      this.gesto = gesto;
      this.desde = agora;
      if (gesto === 'pinca') this.mira = this.antesDeFechar(agora);
    }
    if (gesto !== 'pinca') this.mira = this.ponto;
    if (gesto !== 'pinca') this.pincaLivre = true;
    if (gesto !== 'palma') this.palmaLivre = true;
    const livre = gesto === 'pinca' ? 'pincaLivre' : 'palmaLivre';
    if (gesto && this[livre] && agora - this.desde >= tempos[gesto]) {
      this[livre] = false;
      return { ponto: this.ponto, mira: this.mira, gesto, disparou: gesto };
    }
    return { ponto: this.ponto, mira: this.mira, gesto, disparou: null };
  }
}

// ---------- VOZ ----------
const COMANDOS = [
  ['pausar', /^(pausa|pausar|pause|para|pare|parar|espera|silencio)$/],
  ['continuar', /^(continua|continuar|continue|ler|le|leia|le (pra|para) mim|leia (pra|para) mim|toca)$/],
  ['pular', /^(pula|pular|pule|avanca|avancar)$/],
  ['repetir', /^(repete|repetir|repita|de novo)$/],
  ['proxima', /^(proxima|proxima nota)$/],
  ['anterior', /^(anterior|nota anterior)$/],
  ['mais', /^(mais|mais notas|outras)$/],
  ['voltar', /^(volta|voltar|volte|notas|minhas notas)$/],
  ['sair', /^(sair|sai|sair dos gestos)$/]
];

// Como o reconhecimento costuma escrever o nome dele
const NOME = /(?:^|\s)(?:atom|atomo|aton|a tom)(?=\s|$)/g;

/**
 * Só responde a quem chama "Atom": num lugar cheio, o resto da conversa não é com ele.
 * Devolve null (não é com ele), { acao: 'chamou' } (só o nome), um comando ou { acao: 'perguntar', texto }.
 * `lendoAgora` = o que o Atom está falando, para não obedecer à própria voz. `chamado` = o nome já foi dito antes.
 */
export function comandoDeVoz(frase, { lendoAgora = '', chamado = false } = {}) {
  const ouvida = simples(frase);
  if (!ouvida || ` ${simples(lendoAgora)} `.includes(` ${ouvida} `)) return null;
  const nomes = [...ouvida.matchAll(NOME)];
  if (!nomes.length && !chamado) return null;
  const ultimo = nomes.at(-1);
  const dita = ultimo ? ouvida.slice(ultimo.index + ultimo[0].length).trim() : ouvida;
  if (!dita) return { acao: 'chamou' };
  const direto = COMANDOS.find(([, regra]) => regra.test(dita));
  if (direto) return { acao: direto[0] };
  const abrir = dita.match(/^(?:abre|abra|abrir|le|leia|ler)\s+(?:(?:a|o|as|os|minha|meu)\s+)?(?:(nota|pasta)\s+)?(?:(?:de|do|da|sobre)\s+)?(.+?)(?:\s+e\s+(?:le|leia|ler)\b.*)?$/);
  if (abrir) {
    const ler = /(?:^|\se\s)(?:le|leia|ler)\b/.test(dita); // "abre X" só abre; "lê X" e "abre X e lê" também leem
    return { acao: 'abrir', alvo: abrir[2], ...(abrir[1] && { tipo: abrir[1] }), ...(ler && { ler }) };
  }
  // Pergunta: devolve como foi dita, com acentos, sem o "Atom" da frente
  const partes = String(frase).split(/(?:^|[\s,.!?])(?:atom|[áa]tomo|aton|a tom)(?=[\s,.!?]|$)/i);
  return { acao: 'perguntar', texto: partes.at(-1).replace(/^[\s,.!?]+/, '').trim() || dita };
}

const SIM = /^(?:(?:sim|isso|e|essa|esse|mesmo|mesma|pode|abre|abrir|ser|claro|certeza|com|quero|exato|ok|aham|uhum)(?:\s+|$))+$/;
const NAO = /^(?:nao|errado|cancela|cancelar|negativo)(?:\s+|$)/;

/**
 * Resposta para "É a nota X?". Aqui o "Atom" é dispensado, porque foi ele quem perguntou.
 * Devolve null quando não é resposta, { sim: true } ou { sim: false, outra: 'nome dito junto' }.
 */
export function simOuNao(frase) {
  const dita = simples(frase).replace(/^(?:atom|atomo|aton|a tom)\s+/, '');
  if (SIM.test(dita)) return { sim: true };
  if (!NAO.test(dita)) return null;
  const outra = dita.replace(/^(?:(?:nao|errado|cancela|cancelar|negativo|e|era|essa|esse|isso|quero|abre|abrir|outra|a|o)(?:\s+|$))+/, '');
  return { sim: false, outra };
}

/** "3 pastas e 2 notas" */
export function contarItens(itens) {
  const conta = (tipo) => {
    const n = itens.filter((i) => i.tipo === tipo).length;
    return n ? `${n} ${tipo}${n > 1 ? 's' : ''}` : '';
  };
  return [conta('pasta'), conta('nota')].filter(Boolean).join(' e ') || 'vazia';
}

// ---------- NOME DA NOTA FALADO ----------
const LIGACAO = new Set(['a', 'o', 'as', 'os', 'e', 'de', 'do', 'da', 'dos', 'das', 'em', 'nota', 'pasta']);
const palavrasDe = (texto) => simples(texto).split(' ').filter((p) => p && !LIGACAO.has(p));

/** O reconhecimento erra uma letra ou outra em palavra comprida; em palavra curta, uma letra muda tudo. */
function quaseIgual(a, b) {
  if (a === b) return true;
  const limite = Math.floor(Math.min(a.length, b.length) / 6);
  if (!limite || Math.abs(a.length - b.length) > limite) return false;
  let linha = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const nova = [i];
    for (let j = 1; j <= b.length; j++) {
      nova[j] = Math.min(linha[j] + 1, nova[j - 1] + 1, linha[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    linha = nova;
  }
  return linha[b.length] <= Math.min(limite, 2);
}

/** 3 = disse o nome inteiro; 2 = sem os parênteses, ou só eles; entre 0 e 1 = parte do nome; 0 = não é esta. */
function quantoBate(nome, dito) {
  const junto = (t) => palavrasDe(t).join('');
  const alvo = junto(dito);
  if (!alvo) return 0;
  if (quaseIgual(junto(nome), alvo)) return 3;
  const [, fora, dentro] = String(nome).match(/^(.*?)\s*\((.+)\)\s*$/) || [];
  if (fora && quaseIgual(junto(fora), alvo)) return 2;
  if (dentro && quaseIgual(junto(dentro), alvo)) return 1.5;
  const doNome = palavrasDe(nome);
  const ditas = palavrasDe(dito);
  if (!ditas.every((d) => doNome.some((n) => quaseIgual(n, d)))) return 0;
  return ditas.length / doNome.length;
}

function melhorNome(itens, dito, minimo) {
  let melhor = null;
  let pontos = 0;
  for (const item of itens) {
    const p = item.tipo === 'mais' ? 0 : quantoBate(item.nome, dito);
    if (p >= minimo && p > pontos) { melhor = item; pontos = p; }
  }
  return melhor;
}

/** Na roda, falar só o nome de um item já abre, sem "Atom": a frase tem que ser o nome e mais nada. */
export const nomeSozinho = (itens, frase) => melhorNome(itens, frase, 2);

/**
 * Procura na roda e no vault inteiro (notas e pastas). Empatou, vale o que está na roda.
 * `tipo` = a pessoa disse "nota" ou "pasta"; `fora` = caminhos que ela já recusou.
 */
export function acharPeloNome(itens, paths, alvo, { minimo = 0.01, tipo = '', fora = [] } = {}) {
  const notas = paths.filter((p) => !notaDeApoio(p)).map((p) => ({ tipo: 'nota', nome: nomeDaNota(p), caminho: p }));
  const pastas = new Set(notas.flatMap(({ caminho }) => {
    const partes = caminho.split('/').slice(0, -1);
    return partes.map((_, i) => partes.slice(0, i + 1).join('/'));
  }));
  const todas = [...pastas].map((p) => ({ tipo: 'pasta', nome: p.split('/').pop(), caminho: p }));
  const servem = [...itens, ...notas, ...todas].filter((i) => (!tipo || i.tipo === tipo) && !fora.includes(i.caminho));
  return melhorNome(servem, alvo, minimo);
}
