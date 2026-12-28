/**
 * MODO ESTEIRA: conta a corrida pela câmera frontal. Usa a mesma mão, voz e notas do Gestos.
 * Começa em "inicio" e corre em duas vistas: "corrida" (números grandes) e "notas" (faixa pequena por cima do Gestos), depois o resumo.
 */
import { carregarMediaPipe } from './focus-vision.js';
import { Corrida, CORRENDO, lerCorpo, relogio, numero } from './esteira-logica.js';

const MODELO_CORPO = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const INTERVALO_MS = 100; // 10 leituras por segundo bastam para contar passos e sobra tempo para a mão
const CUSTO_ALTO_MS = 45;
const ESPERA_MAXIMA_MS = 170; // aparelho lento: mais que isso entre duas leituras do corpo e a conta dos passos falha
const CORPO_POR_MAO = 4; // e a mão fica com um quadro a cada tantos do corpo
const OSSOS = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24]];
const AVISOS = {
  'ombro-esquerdo': 'Ombro esquerdo caído',
  'ombro-direito': 'Ombro direito caído',
  cabeca: 'Levante a cabeça e solte os ombros'
};
const ENSINAR_MS = 8000; // no começo o Atom explica como usar os botões; depois fala da corrida
const TOQUE_SEM_QUERER_MS = 5000;
const KM_PARA_CORRIGIR = 0.5; // antes disso, um passo de 0,1 km ensinaria errado
const GUARDADO = 'atom_esteira_ajuste';
const el = (id) => document.getElementById(id);

export class Esteira {
  /** `gestos` = o GestosController em que ela roda. */
  constructor(gestos) {
    this.gestos = gestos;
    this.vista = null; // null (modo Gestos) | inicio | corrida | notas | resumo
    this.telas = { inicio: el('esteira-inicio'), corrida: el('esteira-corrida'), resumo: el('esteira-resumo') };
    this.resumo = this.telas.resumo;
    this.faixa = el('esteira-faixa');
    el('esteira-comecar-btn').addEventListener('click', () => this.comecar());
    el('esteira-btn').addEventListener('click', () => this.terminar());
    el('esteira-notas-btn').addEventListener('click', () => this.mostrar('notas'));
    el('esteira-parar-btn').addEventListener('click', () => this.terminar());
    this.faixa.addEventListener('click', () => this.mostrar('corrida'));
    el('esteira-pronto-btn').addEventListener('click', () => this.abrir());
    el('esteira-menos-btn').addEventListener('click', () => this.corrigir(-0.1));
    el('esteira-mais-btn').addEventListener('click', () => this.corrigir(0.1));
  }

  get tempo() { return (this.fim ?? performance.now()) - this.inicio; }
  get correndo() { return this.vista === 'corrida' || this.vista === 'notas'; }
  /** Uma tela da Esteira está por cima das notas. */
  get cobrindo() { return !!this.telas[this.vista]; }

  /** Botões que o dedo pode escolher na vista atual. */
  get botoes() {
    return [...this.telas[this.vista].querySelectorAll('button')].filter((b) => b.offsetParent);
  }

  /** Tela de entrada: a corrida só conta depois do Começar. */
  abrir() {
    this.fechar();
    this.mostrar('inicio');
  }

  comecar() {
    if (this.correndo) return;
    this.corrida = new Corrida(this.ajusteGuardado());
    this.corpo = null;
    this.erro = false;
    // Como o relógio da esteira: corre do começo ao fim, mesmo quando a câmera não vê a pessoa
    this.inicio = performance.now();
    this.fim = null;
    this.relogio = setInterval(() => this.pintar(), 500);
    this.mostrar('corrida');
    this.prepararDetector();
  }

  async prepararDetector() {
    try {
      this.preparando ??= this.criarDetector();
      this.detector = await this.preparando;
    } catch (e) {
      console.warn('[ESTEIRA]', e);
      this.preparando = null;
      this.erro = true;
    }
    this.pintar();
  }

  async criarDetector() {
    const { mod, fileset } = await carregarMediaPipe();
    const criar = (delegate) => mod.PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODELO_CORPO, delegate }, runningMode: 'VIDEO', numPoses: 1
    });
    return criar('GPU').catch(() => criar('CPU'));
  }

  mostrar(vista) {
    this.vista = vista;
    const { palco } = this.gestos;
    if (vista) palco.dataset.esteira = vista; else delete palco.dataset.esteira;
    this.pintar();
    this.gestos.posicionar();
    this.gestos.dicas();
  }

  /** Pediram uma nota ou pergunta por voz: abre espaço para ela sem parar de contar. */
  abrirNotas() { if (this.vista === 'corrida') this.mostrar('notas'); }

  terminar() {
    if (!this.correndo) return;
    this.gestos.pausar();
    clearInterval(this.relogio);
    this.fim = performance.now();
    if (!this.corrida.km && this.tempo < TOQUE_SEM_QUERER_MS) { this.abrir(); return; }
    this.kmFinal = this.corrida.km;
    this.mostrar('resumo');
  }

  fechar() {
    clearInterval(this.relogio);
    if (this.vista) this.mostrar(null);
    this.corrida = null;
    this.corpo = null;
  }

  corrigir(passo) {
    this.kmFinal = Math.max(0.1, Math.round((this.kmFinal + passo) * 10) / 10);
    const ajuste = this.corrida.corrigir(this.kmFinal);
    try { localStorage.setItem(GUARDADO, JSON.stringify(ajuste)); } catch (e) {}
    this.pintar();
  }

  ajusteGuardado() {
    try {
      const { andando, correndo } = JSON.parse(localStorage.getItem(GUARDADO)) || {};
      const bom = (v) => (v >= 0.4 && v <= 2.5 ? v : 1);
      return { andando: bom(andando), correndo: bom(correndo) };
    } catch (e) { return {}; }
  }

  // ---------- CÂMERA ----------
  /**
   * Está na hora de ler o corpo? Nesse quadro a mão espera, para o celular não fazer as duas contas juntas.
   * Em aparelho lento o corpo vai na frente, até a pessoa apontar: aí os dois se revezam.
   */
  naHora(agora) {
    if (!this.correndo || !this.detector) return false;
    const passou = agora - (this.lidoEm ?? -Infinity);
    if (!(this.custo > CUSTO_ALTO_MS)) return passou >= INTERVALO_MS;
    const vezDaMao = this.seguidas >= (this.gestos.contagem.apontando(agora) ? 1 : CORPO_POR_MAO);
    const corpo = !vezDaMao && passou + this.custo > ESPERA_MAXIMA_MS;
    this.seguidas = corpo ? (this.seguidas || 0) + 1 : 0;
    return corpo;
  }

  ler(quadro, agora, apontando) {
    this.lidoEm = agora;
    const inicio = performance.now();
    try { this.corpo = this.detector.detectForVideo(quadro, agora).landmarks?.[0] || null; } catch (e) { return; }
    this.custo = (this.custo ?? 0) + (performance.now() - inicio - (this.custo ?? 0)) * 0.2;
    this.corrida.passo(lerCorpo(this.corpo, quadro.width / quadro.height), agora, apontando);
  }

  /** Linhas do corpo em cima da imagem da câmera, por baixo dos números. */
  desenhar(quadro) {
    if (this.vista !== 'corrida' || !this.corpo) return;
    const c = quadro.getContext('2d');
    const visivel = (i) => (this.corpo[i].visibility ?? 1) >= 0.5;
    const p = this.corpo.map((q) => ({ x: q.x * quadro.width, y: q.y * quadro.height }));
    c.lineWidth = Math.max(3, quadro.width / 130);
    c.lineCap = 'round';
    c.strokeStyle = this.corrida.postura.aviso ? '#fbbf24' : '#5eead4';
    c.beginPath();
    OSSOS.forEach(([a, b]) => { if (visivel(a) && visivel(b)) { c.moveTo(p[a].x, p[a].y); c.lineTo(p[b].x, p[b].y); } });
    c.stroke();
  }

  // ---------- TELA ----------
  situacao() {
    const { corrida, gestos } = this;
    if (gestos.webcam === 'erro') return ['Preciso da câmera para contar a corrida', true];
    if (this.erro) return ['Não consegui preparar a leitura do corpo', true];
    if (!this.detector || gestos.webcam === 'ligando') return ['Preparando a câmera…'];
    if (!lerCorpo(this.corpo, 1)) return ['Deixe seus ombros aparecerem', true];
    if (corrida.lenta) return ['Este aparelho está lento para contar os passos', true];
    if (!corrida.passos) return [corrida.movimento ? 'Parado' : 'Pode começar, eu conto sozinho'];
    const { aviso, aprendendo } = corrida.postura;
    if (aviso) return [AVISOS[aviso], true];
    return [aprendendo ? 'Conhecendo sua postura…' : corrida.passos >= CORRENDO ? 'Correndo' : 'Andando'];
  }

  pintar() {
    const { corrida } = this;
    if (!corrida || !this.vista) return;
    if (this.vista === 'resumo') { this.pintarResumo(); return; }
    const kmh = corrida.passos ? `~${numero(corrida.kmh)}` : '0,0';
    const passos = String(corrida.passos);
    const tempo = relogio(this.tempo);
    const [texto, alerta = false] = this.situacao();
    el('esteira-kmh').textContent = kmh.replace('~', ''); // o resumo avisa que é estimado
    el('esteira-tempo').textContent = tempo;
    el('esteira-km').textContent = `${numero(corrida.km, 2)} km`;
    if (this.vista === 'corrida') this.gestos.dicas(); // quem fala da postura é o Atom, embaixo
    const [a, b, c] = this.faixa.querySelectorAll('strong');
    a.textContent = tempo;
    b.textContent = kmh;
    c.textContent = passos;
    // Na faixa só aparece o que precisa de atenção
    this.faixa.querySelector('em').textContent = alerta ? texto : '';
  }

  pintarResumo() {
    const { corrida } = this;
    const vezes = (n) => (n ? `${n} ${n > 1 ? 'vezes' : 'vez'}` : 'nenhuma vez');
    this.resumo.classList.toggle('is-curta', corrida.km < KM_PARA_CORRIGIR);
    el('esteira-fim-tempo').textContent = relogio(this.tempo);
    el('esteira-fim-km').textContent = el('esteira-certo-km').textContent = `~${numero(this.kmFinal, 2)} km`;
    el('esteira-fim-media').textContent = `~${numero(corrida.media)} km/h`;
    el('esteira-fim-passos').textContent = corrida.passosMedios;
    el('esteira-fim-ombro').textContent = vezes(corrida.postura.vezes.ombro);
    el('esteira-fim-cabeca').textContent = vezes(corrida.postura.vezes.cabeca);
  }

  /** Texto de baixo, ao lado do Atom; null quando quem fala é o Gestos. */
  dica() {
    if (this.vista === 'inicio') return [this.gestos.webcam === 'erro' ? 'Preciso da câmera para contar a corrida.' : 'Aponte para Começar por 1 segundo.', this.gestos.ouvido ? 'Ou fale: “Atom, começar”' : ''];
    if (this.vista === 'corrida') {
      const [texto, alerta] = this.situacao();
      return !alerta && this.tempo < ENSINAR_MS ? ['Aponte para o botão por 1 segundo.', ''] : [texto, '', alerta];
    }
    if (this.vista === 'resumo') return ['Corrida terminada.', 'Bom treino!'];
    return null;
  }
}
