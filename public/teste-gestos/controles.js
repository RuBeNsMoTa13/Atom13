/**
 * Controles por gesto em teste. Funções puras, sem tela: recebem as mãos lidas pela câmera e dizem
 * o que a pessoa pediu. Página separada do modo Gestos, para comparar jeitos antes de escolher um.
 */

/** Resume os 21 pontos do MediaPipe. `proporcao` = largura / altura da câmera. */
export function resumirMao(p, proporcao = 1) {
  const dist = (a, b) => Math.hypot((p[a].x - p[b].x) * proporcao, p[a].y - p[b].y);
  const tamanho = Math.max(dist(0, 9), dist(5, 17) * 1.4) || 1;
  // Dedo esticado fica perto de 1,3; dobrado, perto de 0,7
  const dedos = [[8, 6], [12, 10], [16, 14], [20, 18]].map(([ponta, meio]) => dist(ponta, 0) / (dist(meio, 0) || 1));
  const palma = [0, 5, 9, 13, 17];
  return {
    // Centro da palma: não se mexe quando os dedos fecham, ao contrário da ponta do indicador
    x: palma.reduce((s, i) => s + p[i].x, 0) / palma.length,
    y: palma.reduce((s, i) => s + p[i].y, 0) / palma.length,
    fecho: Math.max(...dedos),
    polegar: (p[5].y - p[4].y) / tamanho // positivo: polegar para cima
  };
}

const PUXAR = 0.13; // parte da largura da câmera que a mão precisa andar
const JOINHA_MS = 180;
const SEGUNDA_MS = 250;
const SEGURAR_MS = 1000;
const JEITOS = { puxar: 'puxar', joinha: 'fazerJoinha', duas: 'duas', segurar: 'segurar' };

export class Controle {
  constructor(abrir = 'puxar') { this.abrir = abrir; this.zerar(); }

  zerar() {
    this.antes = null;
    this.vistaEm = -Infinity;
    this.fechada = false;
    this.origem = null;
    this.gasto = true; // mão que já chega fechada precisa abrir antes de valer
    this.joinha = null;
    this.joinhaDesde = 0;
    this.segundaDesde = null;
    this.segundaVista = -Infinity;
    this.segundaGasta = false;
  }

  /**
   * Devolve null sem mão, ou { x, y, preso, acao, progresso, puxao, arrasto }.
   * `preso` = a escolha não muda; `acao` = 'abrir' | 'voltar' | 'trocar' (abre na lista, volta na nota).
   */
  passo(maos, agora) {
    if (!maos.length) {
      if (agora - this.vistaEm > 500) this.zerar(); // piscada curta não desfaz nada
      return null;
    }
    this.vistaEm = agora;
    const longe = (m) => (this.antes ? Math.hypot(m.x - this.antes.x, m.y - this.antes.y) : 0);
    const mao = [...maos].sort((a, b) => longe(a) - longe(b))[0];
    this.antes = { x: mao.x, y: mao.y };
    const fechada = mao.fecho < (this.fechada ? 1.1 : 0.95);
    if (fechada && !this.fechada) this.origem = { x: mao.x, y: mao.y, quando: agora };
    if (!fechada) { this.gasto = false; this.origem = null; }
    this.fechada = fechada;
    const r = { x: mao.x, y: mao.y, preso: fechada, acao: null, progresso: 0, puxao: 0, arrasto: null };
    if (fechada) r.arrasto = mao.y - this.origem.y;
    this[JEITOS[this.abrir]](r, mao, agora, maos);
    return r;
  }

  /** Fecha a mão e leva para o lado. A imagem é espelhada: ir para a direita diminui o x da câmera. */
  puxar(r, mao) {
    if (!this.fechada || this.gasto) return;
    const lado = this.origem.x - mao.x;
    if (Math.abs(lado) < Math.abs(r.arrasto)) return; // indo mais para cima ou para baixo: está rolando
    r.puxao = Math.max(-1, Math.min(1, lado / PUXAR));
    if (Math.abs(lado) > PUXAR / 3) r.arrasto = null;
    if (Math.abs(r.puxao) === 1) { r.acao = lado > 0 ? 'abrir' : 'voltar'; this.gasto = true; }
  }

  /** Joinha para cima abre, joinha para baixo volta. */
  fazerJoinha(r, mao, agora) {
    const pose = this.fechada && Math.abs(mao.polegar) > 0.45 ? (mao.polegar > 0 ? 'abrir' : 'voltar') : null;
    if (pose !== this.joinha) { this.joinha = pose; this.joinhaDesde = agora; }
    if (!pose) return;
    r.arrasto = null;
    if (this.gasto) return;
    r.progresso = Math.min(1, (agora - this.joinhaDesde) / JOINHA_MS);
    if (r.progresso === 1) { r.acao = pose; this.gasto = true; }
  }

  /** A primeira mão escolhe; a segunda, ao aparecer, confirma. */
  duas(r, mao, agora, maos) {
    // O MediaPipe às vezes lê a mesma mão duas vezes: a segunda precisa estar longe da primeira
    const segunda = maos.some((m) => m !== mao && Math.hypot(m.x - mao.x, m.y - mao.y) > 0.18);
    if (segunda) {
      this.segundaVista = agora;
      this.segundaDesde ??= agora;
    } else if (agora - this.segundaVista > 400) {
      this.segundaDesde = null;
      this.segundaGasta = false;
    }
    if (!segunda) return;
    r.preso = true;
    r.arrasto = null;
    if (this.segundaGasta) return;
    r.progresso = Math.min(1, (agora - this.segundaDesde) / SEGUNDA_MS);
    if (r.progresso === 1) { r.acao = 'trocar'; this.segundaGasta = true; }
  }

  /** Mão fechada e parada por um segundo. Se andar, vira rolagem e a contagem recomeça. */
  segurar(r, mao, agora) {
    if (!this.fechada || this.gasto) return;
    if (Math.hypot(mao.x - this.origem.x, mao.y - this.origem.y) > 0.06) this.andou = this.origem;
    if (this.andou === this.origem) return;
    r.progresso = Math.min(1, (agora - this.origem.quando) / SEGURAR_MS);
    if (r.progresso === 1) { r.acao = 'trocar'; this.gasto = true; }
  }
}

const TOPO = 0.26;
const BASE = 0.76;
/** Altura da mão → item da lista. Só troca quando a mão entra bem no vizinho. */
export function itemPelaAltura(y, total, atual) {
  const lugar = ((y - TOPO) / (BASE - TOPO)) * total;
  const item = Math.max(0, Math.min(total - 1, Math.floor(lugar)));
  if (atual < 0 || atual === item) return item;
  return Math.abs(lugar - (atual + 0.5)) > 0.7 ? item : atual;
}

export const MEIO = 0.52; // altura de descanso do controle de videogame
export const DESCANSO = 0.09; // folga para cima e para baixo em que nada anda
/** Controle de videogame: -1 (sobe rápido) a 1 (desce rápido); 0 com a mão no meio. */
export function velocidade(y) {
  const d = y - MEIO;
  const fora = Math.abs(d) - DESCANSO;
  return fora <= 0 ? 0 : Math.sign(d) * Math.min(1, fora / 0.2) ** 1.4;
}

/** Tira o tremor dos pontos (filtro One Euro): parada, suaviza bem; em movimento, acompanha. */
export class MaoFirme {
  constructor(corte = 1.5) { this.corte = corte; this.antes = null; }

  passo(pontos, agora) {
    const a = this.antes;
    const dt = a ? (agora - a.quando) / 1000 : 0;
    const perto = a && Math.hypot(a.pontos[9].x - pontos[9].x, a.pontos[9].y - pontos[9].y) < 0.25;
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
