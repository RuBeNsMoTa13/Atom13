/**
 * MODO ESTEIRA, só as contas: passos, velocidade, distância e postura a partir dos pontos do corpo.
 * A câmera frontal só vê do tronco para cima, então os passos vêm do sobe e desce dos ombros.
 * Sem DOM, para dar para testar.
 */
const JANELA_MS = 5000; // tempo de movimento usado em cada conta de passos
const PASSOS_MIN = 66;
const PASSOS_MAX = 210;
const FORCA_MIN = 0.35; // parte do movimento que precisa estar no mesmo ritmo
const BALANCO_MIN = 0.012; // em larguras de ombro: menos que isso é a pessoa parada
const SEM_VER_MS = 30000; // a câmera perdeu o corpo: mantém o ritmo por este tempo
const LEITURAS_MIN = 5.5; // por segundo; com menos que isso, correr rápido se confunde com andar
const LENTA_MS = 7000; // tanto tempo vendo o corpo sem conseguir contar quer dizer aparelho lento
export const CORRENDO = 138; // passos por minuto que separam andar de correr

const NARIZ = 0;
const OMBRO_E = 11;
const OMBRO_D = 12;
const mediana = (v) => { const o = [...v].sort((a, b) => a - b); return o.length ? o[Math.floor(o.length / 2)] : 0; };

/** O que interessa do corpo, em larguras de ombro. `aspecto` = largura / altura da imagem. Null se os ombros não aparecem. */
export function lerCorpo(pontos, aspecto) {
  const e = pontos?.[OMBRO_E];
  const d = pontos?.[OMBRO_D];
  const n = pontos?.[NARIZ];
  if (!e || !d || Math.min(e.visibility ?? 1, d.visibility ?? 1) < 0.5) return null;
  const dx = (e.x - d.x) * aspecto;
  const dy = e.y - d.y;
  const largura = Math.hypot(dx, dy);
  if (largura < 0.08) return null; // alguém lá no fundo
  return {
    altura: (e.y + d.y) / 2,
    largura,
    inclinacao: Math.atan2(dy, Math.abs(dx)) * 180 / Math.PI, // positivo: ombro esquerdo mais baixo
    pescoco: n && (n.visibility ?? 1) >= 0.5 ? ((e.y + d.y) / 2 - n.y) / largura : null
  };
}

/** Passos por minuto nas amostras { t, altura, largura }; 0 quando não há um ritmo claro, null quando há leituras de menos para dizer. */
export function contarPassos(amostras) {
  const n = amostras.length;
  const duracao = n ? (amostras[n - 1].t - amostras[0].t) / 1000 : 0;
  if (duracao < 3.5 || n / duracao < LEITURAS_MIN) return null;
  const largura = mediana(amostras.map((a) => a.largura));
  const t0 = amostras[0].t;
  const t = amostras.map((a) => (a.t - t0) / 1000);
  // Tira a posição média e o quanto a pessoa foi para a frente ou para trás na esteira
  const y = amostras.map((a) => a.altura / largura);
  const mt = t.reduce((s, v) => s + v, 0) / n;
  const my = y.reduce((s, v) => s + v, 0) / n;
  let cima = 0;
  let baixo = 0;
  for (let i = 0; i < n; i++) { cima += (t[i] - mt) * (y[i] - my); baixo += (t[i] - mt) ** 2; }
  const rampa = cima / baixo;
  const v = y.map((q, i) => (q - my - rampa * (t[i] - mt)) * (0.5 - 0.5 * Math.cos(2 * Math.PI * t[i] / duracao)));
  if (Math.sqrt(v.reduce((s, q) => s + q * q, 0) / n) < BALANCO_MIN) return 0;

  const forcas = [];
  let melhor = 0;
  const teto = Math.min(PASSOS_MAX, Math.floor(30 * n / duracao)); // acima da metade das leituras, o número seria reflexo de outro
  for (let p = PASSOS_MIN; p <= teto; p++) {
    const w = 2 * Math.PI * p / 60;
    let c = 0;
    let s = 0;
    for (let i = 0; i < n; i++) { c += v[i] * Math.cos(w * t[i]); s += v[i] * Math.sin(w * t[i]); }
    const forca = c * c + s * s;
    forcas.push(forca);
    if (forca > forcas[melhor]) melhor = forcas.length - 1;
  }
  const soma = forcas.reduce((a, b) => a + b, 0);
  const perto = forcas.slice(Math.max(0, melhor - 15), melhor + 16).reduce((a, b) => a + b, 0);
  return perto / soma < FORCA_MIN ? 0 : PASSOS_MIN + melhor;
}

// Passos por minuto -> km/h. Os pontos 107 e 154 saíram de um teste em esteira de verdade; o resto acompanha a curva.
const CURVA = [[60, 2], [90, 3.4], [107, 4.5], [120, 5.5], [135, 7], [145, 8.8], [154, 11], [165, 12.8], [180, 14.5], [210, 17]];

/** Velocidade estimada em km/h. `ajuste` = { andando, correndo }, aprendido quando a pessoa corrige a distância. */
export function velocidade(passos, ajuste = {}) {
  if (!passos) return 0;
  const i = Math.max(1, CURVA.findIndex(([p]) => p >= passos));
  const [[p0, v0], [p1, v1]] = [CURVA[i - 1], CURVA[i]];
  const base = v0 + (v1 - v0) * (Math.max(p0, passos) - p0) / (p1 - p0);
  return base * ((passos >= CORRENDO ? ajuste.correndo : ajuste.andando) || 1);
}

/** Uma ida à esteira: recebe o corpo a cada leitura e devolve os números da tela. */
export class Corrida {
  constructor(ajuste = {}) {
    this.ajuste = ajuste;
    this.amostras = [];
    this.ultimas = [];
    this.passos = 0;
    this.movimento = 0; // ms andando ou correndo, para as médias; o relógio da tela é o da Esteira
    this.andando = 0; // km
    this.correndo = 0; // km
    this.totalPassos = 0;
    this.antes = null;
    this.contadoEm = -Infinity;
    this.vistoEm = null;
    this.semContaEm = null; // desde quando vejo o corpo mas não consigo contar
    this.lenta = false;
    this.postura = new Postura();
  }

  get km() { return this.andando + this.correndo; }
  get kmh() { return velocidade(this.passos, this.ajuste); }
  get media() { return this.movimento ? this.km / (this.movimento / 3600000) : 0; }
  get passosMedios() { return this.movimento ? Math.round(this.totalPassos / (this.movimento / 60000)) : 0; }

  /** `corpo` = lerCorpo(...) ou null; `apontando` = a mão está em uso, então o ombro sobe sem ser postura. */
  passo(corpo, agora, apontando = false) {
    // Tela apagada ou celular travado: o buraco não vira distância
    const dt = this.antes === null ? 0 : Math.min(1000, agora - this.antes);
    this.antes = agora;
    if (corpo) {
      this.vistoEm = agora;
      this.amostras.push({ t: agora, altura: corpo.altura, largura: corpo.largura });
    }
    while (this.amostras.length && agora - this.amostras[0].t > JANELA_MS) this.amostras.shift();
    if (agora - this.contadoEm >= 500) { this.contadoEm = agora; this.contar(agora); }

    if (this.passos) {
      const km = this.kmh * dt / 3600000;
      this.movimento += dt;
      this.totalPassos += this.passos * dt / 60000;
      if (this.passos >= CORRENDO) this.correndo += km; else this.andando += km;
    }
    this.postura.passo(this.passos ? corpo : null, agora, this.passos >= CORRENDO, apontando);
  }

  contar(agora) {
    const semVer = this.vistoEm === null || agora - this.vistoEm > 1000;
    if (semVer) {
      if (this.vistoEm === null || agora - this.vistoEm > SEM_VER_MS) { this.passos = 0; this.ultimas = []; }
      return;
    }
    // Acabou de voltar para a câmera: espera juntar movimento antes de mudar o número
    if (this.passos && agora - this.amostras[0].t < 3500) return;
    const passos = contarPassos(this.amostras);
    // Aparelho lento ou mão na frente: faltar leitura não quer dizer que a pessoa parou
    if (passos === null) {
      this.semContaEm ??= agora;
      this.lenta = agora - this.semContaEm > LENTA_MS;
      if (agora - this.semContaEm > SEM_VER_MS) { this.passos = 0; this.ultimas = []; }
      return;
    }
    this.semContaEm = null;
    this.lenta = false;
    this.ultimas.push(passos);
    if (this.ultimas.length > 3) this.ultimas.shift();
    this.passos = this.ultimas.length < 3 ? 0 : mediana(this.ultimas);
  }

  /**
   * A esteira marcou `km`: devolve o ajuste novo. O erro vai para a parte maior da corrida
   * (andar quase sempre acerta; correr depende do tamanho da passada de cada um).
   */
  corrigir(km) {
    const parte = this.correndo >= this.andando ? 'correndo' : 'andando';
    const outra = this.km - this[parte];
    const certo = km - outra;
    if (!(km > 0) || !this.km) return this.ajuste;
    const limite = (v) => Math.max(0.4, Math.min(2.5, v));
    const antes = this.ajuste;
    if (certo > this[parte] * 0.3) {
      this.ajuste = { ...antes, [parte]: limite((antes[parte] || 1) * certo / this[parte]) };
      this[parte] = certo;
    } else {
      const f = km / this.km;
      this.ajuste = { andando: limite((antes.andando || 1) * f), correndo: limite((antes.correndo || 1) * f) };
      this.andando *= f;
      this.correndo *= f;
    }
    return this.ajuste;
  }
}

const APRENDER_MS = 15000;
const MEDIA_MS = 4000;
const AVISAR_MS = 4000;
const TORTO = 5; // graus além do normal da pessoa
const BAIXA = 0.78; // parte da distância normal entre nariz e ombros

/**
 * Postura = quanto a pessoa se afastou do próprio normal. O celular fica torto e olhando de baixo,
 * então um ângulo "certo" igual para todos não serviria. Andar e correr têm cada um o seu normal.
 */
export class Postura {
  constructor() {
    this.normal = {};
    this.recentes = [];
    this.aviso = null; // null | 'ombro-esquerdo' | 'ombro-direito' | 'cabeca'
    this.vezes = { ombro: 0, cabeca: 0 };
    this.aprendendo = true;
  }

  passo(corpo, agora, correndo, apontando) {
    if (this.correndo !== correndo) { this.correndo = correndo; this.recentes = []; this.suspeita = null; this.aviso = null; }
    if (!corpo || corpo.pescoco === null) return;
    if (apontando) { this.recentes = []; this.suspeita = null; return; }
    this.recentes.push({ t: agora, ...corpo });
    while (agora - this.recentes[0].t > MEDIA_MS) this.recentes.shift();

    const normal = this.normal[correndo] ??= { inclinacoes: [], pescocos: [], tempo: 0, antes: agora };
    this.aprendendo = !normal.pronto;
    if (!normal.pronto) {
      normal.tempo += Math.min(300, agora - normal.antes);
      normal.antes = agora;
      normal.inclinacoes.push(corpo.inclinacao);
      normal.pescocos.push(corpo.pescoco);
      if (normal.tempo >= APRENDER_MS) normal.pronto = { inclinacao: mediana(normal.inclinacoes), pescoco: mediana(normal.pescocos) };
      return;
    }
    if (agora - this.recentes[0].t < MEDIA_MS * 0.75) return;
    const torto = mediana(this.recentes.map((r) => r.inclinacao)) - normal.pronto.inclinacao;
    const pescoco = mediana(this.recentes.map((r) => r.pescoco)) / normal.pronto.pescoco;
    const achado = pescoco < BAIXA ? 'cabeca' : torto > TORTO ? 'ombro-esquerdo' : torto < -TORTO ? 'ombro-direito' : null;
    if (achado !== this.suspeita) { this.suspeita = achado; this.desde = agora; }
    if (achado === this.aviso) return;
    if (!achado) { this.aviso = null; return; }
    if (agora - this.desde < AVISAR_MS) return;
    this.aviso = achado;
    this.vezes[achado === 'cabeca' ? 'cabeca' : 'ombro']++;
  }
}

/** 251000 -> "4:11" */
export function relogio(ms) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  const dois = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${dois(m)}:${dois(s % 60)}` : `${m}:${dois(s % 60)}`;
}

export const numero = (v, casas = 1) => v.toFixed(casas).replace('.', ',');
