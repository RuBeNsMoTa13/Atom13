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

/** O mesmo nível, com o manual do Atom sempre em primeiro no começo da lista. `manual` = { pasta, notas }. */
export function nivelComManual(paths, pasta, manual) {
  if (pasta === manual.pasta) return nivelDoVault(manual.notas, pasta);
  const nivel = nivelDoVault(paths, pasta);
  if (nivel.pasta !== nivelDoVault(paths).pasta) return nivel;
  return { ...nivel, itens: [{ tipo: 'pasta', nome: 'Manual', caminho: manual.pasta, manual: true }, ...nivel.itens] };
}

/** Pasta de cima que realmente mostra outra coisa; null quando já está no começo. */
export function pastaDeCima(paths, pasta) {
  if (pasta === nivelDoVault(paths).pasta) return null;
  return nivelDoVault(paths, pasta.split('/').slice(0, -1).join('/')).pasta;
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
  // Quanto cada dedo está esticado: perto de 1,3 esticado, perto de 0,7 dobrado
  const dedos = [[8, 6], [12, 10], [16, 14], [20, 18]].map(([ponta, meio]) => dist(ponta, 0) / (dist(meio, 0) || 1));
  const pinca = dist(4, 8) / tamanho;
  return {
    // O círculo da tela segue a ponta do indicador, que é com o que a pessoa aponta
    x: pontos[8].x,
    y: pontos[8].y,
    pinca,
    // Só o indicador esticado: os outros três ficam bem mais dobrados que ele
    aponta: dedos[0] > 1.08 && Math.max(...dedos.slice(1)) < Math.min(1.12, dedos[0] - 0.2),
    apoio: { x: pontos[9].x, y: pontos[9].y }, // base da mão: não se mexe quando os dedos se juntam
    aberta: Math.min(...dedos) > 1.12 && pinca > 0.5
  };
}

/**
 * Níveis da "sensibilidade para achar a mão". `achar` = certeza para suspeitar que há uma mão;
 * `confirmar` = certeza de que é mão mesmo, e não testa ou parede; `brilho` = até onde clarear a
 * imagem escura. O 3 é o padrão, medido com fotos escuras e com ruído.
 */
export const SENSIBILIDADES = {
  1: { achar: 0.6, confirmar: 0.9, brilho: 80 },
  2: { achar: 0.45, confirmar: 0.8, brilho: 100 },
  3: { achar: 0.3, confirmar: 0.7, brilho: 110 },
  4: { achar: 0.2, confirmar: 0.5, brilho: 140 },
  5: { achar: 0.1, confirmar: 0.3, brilho: 170 }
};

/** Níveis da "firmeza da mão": corte do filtro em Hz com a mão parada. Menor = mais firme e um pouco mais lento. */
export const FIRMEZAS = { 1: 6, 2: 3, 3: 1.5, 4: 0.8, 5: 0.4 };

/**
 * Tira o tremor dos 21 pontos (filtro One Euro): parada, a mão é bem suavizada; em movimento,
 * o filtro abre e ela acompanha sem atraso.
 */
export class MaoFirme {
  constructor(corte = FIRMEZAS[3]) { this.corte = corte; this.antes = null; }

  passo(pontos, agora) {
    if (!pontos) return null;
    const a = this.antes;
    const dt = a ? (agora - a.quando) / 1000 : 0;
    // Pulou longe de um quadro para o outro: é outra mão, não um movimento
    const perto = a && Math.hypot(a.pontos[0].x - pontos[0].x, a.pontos[0].y - pontos[0].y) < 0.25;
    if (!perto || dt <= 0 || dt > 0.5) {
      this.antes = { quando: agora, pontos: pontos.map((p) => ({ x: p.x, y: p.y, vx: 0, vy: 0 })) };
      return this.antes.pontos;
    }
    const peso = (hz) => 1 / (1 + 1 / (2 * Math.PI * hz * dt));
    const pv = peso(1.5); // a velocidade também treme
    this.antes = { quando: agora, pontos: pontos.map((p, i) => {
      const q = a.pontos[i];
      const vx = q.vx + ((p.x - q.x) / dt - q.vx) * pv;
      const vy = q.vy + ((p.y - q.y) / dt - q.vy) * pv;
      const k = peso(this.corte + 12 * Math.hypot(vx, vy));
      return { x: q.x + (p.x - q.x) * k, y: q.y + (p.y - q.y) * k, vx, vy };
    }) };
    return this.antes.pontos;
  }
}

/** Quanto clarear o quadro antes de procurar a mão (1 = nada). `media` = brilho médio de 0 a 255. */
export function ganhoParaLer(media, alvo = SENSIBILIDADES[3].brilho) {
  return Math.max(1, Math.min(6, alvo / Math.max(media, 1)));
}

/** Quanto clarear ou escurecer a webcam (1 = como veio). `media` = brilho médio de 0 a 255. */
export function luzDaCamera(media) {
  return Math.max(0.55, Math.min(2.4, 62 / Math.max(media, 1)));
}

/** Luz da imagem escolhida nos Ajustes: 'auto' ou de 1 (mais escura) a 5 (mais clara). O 3 deixa a imagem como a câmera manda. */
export const LUZES = { 1: 0.55, 2: 0.75, 3: 1, 4: 1.5, 5: 2.2 };

export function luzDaImagem(escolha, media) {
  return LUZES[escolha] ?? luzDaCamera(media);
}

const JUNTAR_MS = 90;

/** Diz que gesto a mão está fazendo: 'aponta', 'pinca', 'palma' ou null (mão relaxada). */
export class GestoFirme {
  constructor() { this.zerar(); }

  zerar() {
    this.gesto = null;
    this.desde = null;
    this.palmaLivre = false; // mão que já entra aberta não pausa nada: precisa fechar antes
    this.ultimaMao = -Infinity;
    this.ponto = null;
    this.apoio = null;
  }

  /**
   * Devolve { ponto, apoio, gesto, pausou }. `ponto` = ponta do indicador; `apoio` = base da mão, que
   * serve para arrastar. `pausou` vale uma vez, depois de `tempoDaPalma` ms com a mão aberta.
   */
  passo(mao, agora, tempoDaPalma = Infinity) {
    if (!mao) {
      if (agora - this.ultimaMao > 500) this.zerar(); // piscada curta não desfaz nada
      return { ponto: this.ponto, apoio: this.apoio, gesto: null, pausou: false };
    }
    this.ultimaMao = agora;
    this.ponto = { x: mao.x, y: mao.y };
    this.apoio = mao.apoio;
    const gesto = mao.pinca < (this.gesto === 'pinca' ? 0.46 : 0.32) ? 'pinca' : mao.aponta ? 'aponta' : mao.aberta ? 'palma' : null;
    if (gesto !== this.gesto) { this.gesto = gesto; this.desde = agora; }
    const tempo = agora - this.desde;
    // Soltar a pinça costuma abrir a mão: só volta a valer como pausa depois de apontar ou relaxar
    if (gesto === 'pinca') this.palmaLivre = false;
    else if (gesto !== 'palma' && tempo >= 300) this.palmaLivre = true;
    const pausou = gesto === 'palma' && this.palmaLivre && tempo >= tempoDaPalma;
    if (pausou) this.palmaLivre = false;
    return { ponto: this.ponto, apoio: this.apoio, gesto: gesto === 'pinca' && tempo < JUNTAR_MS ? null : gesto, pausou };
  }
}

export const SEGURAR_MS = 1000;
const PISCADA_MS = 250; // a webcam às vezes perde o dedo por um instante
const DEPOIS_DA_PINCA_MS = 500;
const SAIR_DO_LUGAR = 0.08; // parte da imagem da câmera

/** O clique do modo Gestos: indicador em cima do mesmo alvo por um segundo. */
export class Contagem {
  constructor() { this.zerar(); }

  zerar() {
    this.alvo = null;
    this.desde = 0;
    this.apontouEm = -Infinity;
    this.pincouEm = -Infinity;
    this.preso = null; // onde o último clique aconteceu: ali não conta de novo até o dedo sair
  }

  /** Está apontando, contando as piscadas curtas da câmera. */
  apontando(agora) { return agora - this.apontouEm <= PISCADA_MS; }

  /** Diz que gesto a mão faz agora. Chamar antes de `contar`. */
  ver(gesto, ponto, agora) {
    this.agora = agora;
    this.vale = gesto === 'aponta';
    if (this.vale) this.apontouEm = agora;
    if (gesto === 'pinca') { this.pincouEm = agora; this.apontouEm = -Infinity; }
    this.ponto = ponto;
    if (this.preso && (agora - this.apontouEm > 600 || (this.vale && Math.hypot(ponto.x - this.preso.x, ponto.y - this.preso.y) > SAIR_DO_LUGAR))) this.preso = null;
  }

  /** `alvo` = o que está debaixo do dedo, ou null. Devolve { progresso de 0 a 1, clicou }. */
  contar(alvo) {
    const { agora } = this;
    if (!alvo || alvo !== this.alvo || this.preso || !this.apontando(agora) || agora - this.pincouEm < DEPOIS_DA_PINCA_MS) {
      this.alvo = alvo;
      this.desde = agora;
      return { progresso: 0, clicou: false };
    }
    const progresso = Math.min(1, (agora - this.desde) / SEGURAR_MS);
    if (progresso < 1 || !this.vale) return { progresso, clicou: false };
    this.preso = this.ponto;
    this.alvo = null;
    return { progresso: 0, clicou: true };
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
  ['comecar', /^(comecar|comeca|comece)$/],
  ['terminar', /^(terminar|termina|termine)$/],
  ['manual', /^(?:(?:abre|abra|abrir)\s+)?(?:o\s+)?(?:manual|comandos|ajuda)$/],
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

/** "3 pastas e 2 notas", sem contar o manual, que não é da pessoa */
export function contarItens(itens) {
  const conta = (tipo) => {
    const n = itens.filter((i) => i.tipo === tipo && !i.manual).length;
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
