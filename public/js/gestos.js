/**
 * MODO GESTOS: usar o Atom de longe, sem tocar na tela.
 * A mão (webcam, analisada no próprio aparelho) ou a voz escolhem uma nota do vault e o Atom lê em voz alta.
 * Toque e mouse também funcionam em tudo.
 */
import { carregarMediaPipe } from './focus-vision.js';
import {
  nivelDoVault, pastaDeCima, paginaDaRoda, itemMaisPerto, naTela, lerMao, GestoFirme, comandoDeVoz, acharPeloNome, nomeSozinho,
  simOuNao, contarItens, luzDaCamera
} from './gestos-logica.js';
import { limparFala } from './vault-texto.js';
import { NOTAS_DE_EXEMPLO } from './gestos-exemplo.js';

const MODELO_MAO = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const OSSOS = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];
const INTERVALO_MS = 30;
const LARGURA_LIDA = 960; // o suficiente para achar a mão, e mais leve que a câmera inteira
const TEMPOS_RODA = { pinca: 90, palma: Infinity };
const TEMPOS_LEITURA = { pinca: 800, palma: 600 };
const FOLGA_DEPOIS_DE_ABRIR = 3000; // a mão ainda está abrindo da pinça: não é pedido de pausa
const ESPERA_DEPOIS_DO_NOME = 7000; // disse só "Atom": a próxima frase é com ele
const ESPERA_SIM_OU_NAO = 12000;
const PAUSA_DEPOIS_DA_RESPOSTA = 5000; // tempo para outra pergunta antes de voltar a ler
const INSTRUCAO = '(A pessoa está longe da tela e vai OUVIR a resposta. Responda em português, em até 4 frases curtas, sem listas, títulos nem Markdown. '
  + 'Você ainda não consegue mudar notas do vault: se ela pedir para adicionar, corrigir ou apagar algo, diga isso e não finja que mudou.)';
const Reconhecimento = window.SpeechRecognition || window.webkitSpeechRecognition;
// No iPhone o reconhecimento de voz corta o áudio da leitura: lá começa desligado
const IPHONE = /iPhone|iPad/i.test(navigator.userAgent);
const el = (id) => document.getElementById(id);

export class GestosController {
  constructor(app, aoSair) {
    this.app = app;
    this.tela = 'fora'; // fora | aviso | roda | lendo (a resposta do Atom aparece por cima)
    this.palco = el('gestos-palco');
    this.video = el('gestos-video');
    this.quadroCam = el('gestos-quadro');
    this.canvas = el('gestos-mao');
    this.exemplo = false;
    this.roda = el('gestos-roda');
    this.nota = el('gestos-nota');
    this.aviso = el('gestos-aviso');
    this.resposta = el('gestos-resposta');
    this.lerBtn = el('gestos-ler-btn');
    this.vozBtn = el('gestos-voz-btn');
    this.gesto = new GestoFirme();
    this.vozLigada = this.lembrar('atom_gestos_voz') ?? !IPHONE;
    this.leitura = null;
    this.visita = 0;
    this.pergunta = null;
    this.chamadoAte = 0;
    this.falandoResposta = '';
    this.falaCurta = '';

    el('gestos-sim-btn').addEventListener('click', () => this.responder(true));
    el('gestos-nao-btn').addEventListener('click', () => this.responder(false));
    el('gestos-sair-btn').addEventListener('click', aoSair);
    this.aoSair = aoSair;
    this.lerBtn.addEventListener('click', () => this.alternarLeitura());
    this.vozBtn.classList.toggle('hidden', !Reconhecimento);
    this.vozBtn.addEventListener('click', () => {
      this.vozLigada = !this.vozLigada;
      try { localStorage.setItem('atom_gestos_voz', this.vozLigada ? '1' : '0'); } catch (e) {}
      if (this.vozLigada) this.ouvir(); else this.pararDeOuvir();
      this.dicas();
    });
    new ResizeObserver(() => { if (this.tela === 'roda') this.posicionar(); }).observe(this.palco);
    // Conectou o vault pela gaveta: a roda aparece quando ela fecha
    new MutationObserver(() => {
      if (this.tela === 'aviso' && !app.vaultDrawer.classList.contains('open')) this.abrirVault();
    }).observe(app.vaultDrawer, { attributes: true, attributeFilter: ['class'] });
  }

  lembrar(chave) {
    try { const v = localStorage.getItem(chave); return v === null ? null : v === '1'; } catch (e) { return null; }
  }

  // ---------- ENTRAR E SAIR ----------
  entrar() {
    const { app } = this;
    this.visita++;
    this.gesto.zerar();
    if (app.liveOn) app.toggleLive();
    app.conversaPaused = true;
    if (app.audio.isListening) { app.audio.discardNext = true; app.audio.stopListening(); }
    app.vault.stopReading();
    app.audio.stopSpeaking();
    app.focus.emprestarCamera();
    app.requestScreenWakeLock();
    this.atom = el('atom-char');
    this.casaDoAtom = this.atom.parentElement;
    el('gestos-atom').append(this.atom);
    this.avisar('Abrindo suas notas…');
    this.ligarWebcam();
    this.abrirVault();
    this.ouvir();
  }

  sair() {
    this.visita++;
    this.fecharResposta();
    this.pararLeitura();
    this.pararDeOuvir();
    this.desligarWebcam();
    this.tela = 'fora';
    this.palco.dataset.tela = 'fora';
    this.casaDoAtom?.prepend(this.atom);
    this.app.conversaPaused = false;
    this.app.focus.retomarCamera();
  }

  mudarTela(tela) {
    this.tela = tela;
    this.palco.dataset.tela = tela;
    this.dicas();
  }

  avisar(texto, ...botoes) {
    this.aviso.replaceChildren();
    const p = document.createElement('p');
    p.textContent = texto;
    this.aviso.append(p);
    botoes.forEach((botao, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `modo-btn${i ? '' : ' is-main'}`;
      b.textContent = botao.texto;
      b.addEventListener('click', botao.acao);
      this.aviso.append(b);
    });
    this.mudarTela('aviso');
  }

  dicas() {
    if (this.pergunta?.item) {
      el('gestos-dica').textContent = 'Fale “sim” ou “não”.';
      el('gestos-dica-voz').textContent = this.webcam === 'erro' ? '' : 'Ou junte os dedos para sim e abra a mão para não.';
      this.lerBtn.classList.add('hidden');
      return;
    }
    const lendo = this.tela === 'lendo';
    const semMao = this.webcam === 'erro';
    const pausada = !!this.leitura?.pausada;
    const dica = this.tela === 'aviso' && this.aviso.querySelector('button') && !semMao ? 'Aponte para o botão e junte os dedos.'
      : this.tela === 'roda' ? (semMao ? 'Toque ou fale o nome da nota.' : 'Junte os dedos para abrir.')
      : lendo ? (semMao ? (pausada ? 'Leitura pausada.' : 'Lendo para você.') : pausada ? 'Mão aberta continua.' : 'Mão aberta pausa.')
      : '';
    const exemplo = this.nivel?.itens[0]?.nome;
    const comVoz = this.vozLigada && Reconhecimento;
    el('gestos-dica').textContent = dica;
    el('gestos-dica-voz').textContent = !comVoz || !dica ? (lendo && !semMao ? 'Dedos juntos volta para as notas.' : '')
      : this.tela === 'aviso' ? ''
      : lendo ? `Ou fale: “Atom, ${pausada ? 'continua' : 'pausa'}”, ou pergunte: “Atom, …?”`
      : exemplo ? `Ou fale o nome: “${exemplo}”` : '';
    this.lerBtn.classList.toggle('hidden', !lendo);
    this.lerBtn.textContent = pausada ? 'Continuar' : 'Pausar';
    this.vozBtn.setAttribute('aria-pressed', String(!!this.vozLigada));
    this.vozBtn.textContent = this.vozLigada ? 'Voz ligada' : 'Voz desligada';
  }

  // ---------- NOTAS ----------
  get notas() { return this.exemplo ? Object.keys(NOTAS_DE_EXEMPLO) : this.app.vault.notes; }

  usarExemplo() {
    this.exemplo = true;
    this.mostrarPasta('');
  }

  async abrirVault() {
    const { vault } = this.app;
    const visita = this.visita;
    this.exemplo = false;
    const testar = { texto: 'Testar com notas de exemplo', acao: () => this.usarExemplo() };
    const abrirGaveta = () => this.app.toggleDrawer('vault-drawer');
    try {
      const s = vault.status || await vault.loadStatus();
      if (visita !== this.visita) return;
      if (!s.configured) { this.avisar('A conexão com o GitHub ainda não foi ligada neste Atom.', testar); return; }
      if (!vault.ready) { this.avisar('Conecte seu vault do Obsidian para eu ler suas notas.', { texto: 'Conectar meu vault', acao: abrirGaveta }, testar); return; }
      const notas = await vault.loadNotes();
      if (visita !== this.visita) return;
      if (!notas.length) { this.avisar('Não achei nenhuma nota no seu vault.', { texto: 'Trocar vault', acao: abrirGaveta }); return; }
      this.mostrarPasta('');
    } catch (e) {
      if (visita === this.visita) this.avisar(e.message, { texto: 'Tentar de novo', acao: () => this.abrirVault() });
    }
  }

  mostrarPasta(pasta, pagina = 0) {
    this.fecharResposta();
    this.nivel = nivelDoVault(this.notas, pasta);
    this.pagina = pagina;
    this.montarRoda();
    this.mudarTela('roda');
    this.posicionar();
  }

  montarRoda() {
    const max = this.palco.clientWidth < 620 ? 6 : 8;
    this.itens = paginaDaRoda(this.nivel.itens, this.pagina, max);
    this.escolhido = -1;
    const temVolta = pastaDeCima(this.notas, this.nivel.pasta) !== null;
    this.centro = document.createElement('div');
    this.centro.className = 'gestos-centro';
    this.centro.append(document.createElement('strong'), document.createElement('span'));
    const anel = document.createElement('i');
    anel.className = 'gestos-anel';
    this.pilulas = this.itens.map((item) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `gestos-item is-${item.tipo}`;
      const nome = document.createElement('span');
      nome.textContent = item.nome;
      if (item.tipo === 'pasta') b.insertAdjacentHTML('beforeend', '<svg class="ic" aria-label="Pasta"><use href="#i-pasta"/></svg>');
      b.append(nome);
      b.addEventListener('click', () => this.abrir(item));
      return b;
    });
    if (temVolta) {
      const volta = document.createElement('button');
      volta.type = 'button';
      volta.className = 'gestos-volta';
      volta.textContent = '‹ Voltar';
      volta.addEventListener('click', () => this.voltar());
      this.centro.append(volta);
    }
    this.roda.replaceChildren(anel, ...this.pilulas, this.centro);
    this.escreverCentro();
  }

  posicionar() {
    if (!this.pilulas) return;
    const w = this.palco.clientWidth;
    const h = this.palco.clientHeight;
    const max = w < 620 ? 6 : 8;
    if (paginaDaRoda(this.nivel.itens, this.pagina, max).length !== this.itens.length) this.montarRoda();
    const rx = Math.min(w / 2 - (w < 620 ? 74 : 120), 330);
    // Roda um pouco para cima: apontar para o item de baixo não pode tirar a mão da câmera
    const cy = h * 0.43;
    const ry = Math.min(cy - 70, w < 620 ? 230 : 260);
    this.roda.style.setProperty('--cy', `${cy}px`);
    this.roda.style.setProperty('--rx', `${rx}px`);
    this.roda.style.setProperty('--ry', `${ry}px`);
    this.centros = this.pilulas.map((b, i) => {
      const angulo = -Math.PI / 2 + (i / this.pilulas.length) * Math.PI * 2;
      const c = { x: w / 2 + Math.cos(angulo) * rx, y: cy + Math.sin(angulo) * ry };
      b.style.left = `${c.x}px`;
      b.style.top = `${c.y}px`;
      return c;
    });
    this.alcance = Math.min(rx, ry) * 0.62;
    // O "Voltar" fica no meio da roda e também pode ser escolhido com a mão
    const volta = this.roda.querySelector('.gestos-volta');
    this.alvos = volta ? [...this.pilulas, volta] : this.pilulas;
    if (volta) this.centros.push({ x: w / 2, y: cy + 34 });
  }

  escreverCentro() {
    const item = this.itens[this.escolhido];
    const atual = this.nivel.pasta.split('/').pop();
    const [nome, conta] = this.centro.children;
    nome.textContent = item ? item.nome : atual || 'Minhas notas';
    conta.textContent = item?.tipo === 'nota' ? 'nota' : item?.tipo === 'mais' ? 'ver as outras'
      : contarItens(item ? nivelDoVault(this.notas, item.caminho).itens : this.nivel.itens);
  }

  apontar(ponto) {
    const antes = this.escolhido;
    this.escolhido = ponto ? itemMaisPerto(this.centros, ponto, antes, this.alcance) : -1;
    if (antes === this.escolhido) return;
    this.alvos.forEach((b, i) => b.classList.toggle('is-escolhido', i === this.escolhido));
    this.escreverCentro();
  }

  abrir(item) {
    if (item.tipo === 'mais') this.mostrarPasta(this.nivel.pasta, this.pagina + 1);
    else if (item.tipo === 'pasta') this.mostrarPasta(item.caminho);
    else this.lerNota(item.caminho);
    this.app.audio.playToolBeep();
  }

  voltar() {
    if (this.tela === 'lendo') {
      this.pararLeitura();
      this.mostrarPasta(this.nivel.pasta, this.pagina);
      return;
    }
    const cima = pastaDeCima(this.notas, this.nivel.pasta);
    if (cima !== null) this.mostrarPasta(cima);
  }

  // ---------- LEITURA ----------
  async lerNota(caminho) {
    this.fecharResposta();
    this.pararLeitura();
    const leitura = { caminho, indice: 0, pausada: false, aberta: performance.now() };
    this.leitura = leitura;
    this.avisar('Abrindo a nota…');
    try {
      const texto = this.exemplo ? NOTAS_DE_EXEMPLO[caminho] : await this.app.vault.noteToRead(caminho);
      if (this.leitura !== leitura) return;
      this.nota.innerHTML = this.app.vault.noteHtml(caminho, texto);
      this.nota.querySelectorAll('a[href^="#nota:"]').forEach((a) => a.replaceWith(a.textContent));
      this.nota.scrollTop = 0;
      leitura.blocos = this.app.vault.blocks(this.nota);
      this.app.vault.drawDiagrams(this.nota);
      leitura.aberta = performance.now();
      this.mudarTela('lendo');
      this.falar(leitura);
    } catch (e) {
      if (this.leitura !== leitura) return;
      this.leitura = null;
      this.avisar(e.message, { texto: 'Voltar para as notas', acao: () => this.mostrarPasta(this.nivel.pasta, this.pagina) });
    }
  }

  async falar(leitura) {
    const vez = leitura.vez = {}; // pausar, pular e repetir trocam a vez
    const valendo = () => this.leitura === leitura && leitura.vez === vez;
    leitura.pausada = false;
    this.dicas();
    while (leitura.indice < leitura.blocos.length) {
      const { el: bloco, text } = leitura.blocos[leitura.indice];
      this.nota.querySelector('.is-reading')?.classList.remove('is-reading');
      bloco.classList.add('is-reading');
      bloco.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const terminou = await this.app.vault.speakBlock(text, valendo);
      if (!valendo()) return;
      if (!terminou) { leitura.pausada = true; this.dicas(); return; } // Esc ou outra fala interrompeu
      leitura.indice++;
    }
    this.leitura = null;
    this.mostrarPasta(this.nivel.pasta, this.pagina);
  }

  alternarLeitura() {
    const l = this.leitura;
    if (!l?.blocos) return;
    if (l.pausada) { this.fecharResposta(); this.falar(l); } else this.pausar();
  }

  pausar() {
    const l = this.leitura;
    if (!l?.blocos || l.pausada) return;
    l.pausada = true;
    l.vez = null;
    this.app.audio.stopSpeaking();
    this.dicas();
  }

  irPara(passo) {
    const l = this.leitura;
    if (!l?.blocos) return;
    l.indice = Math.max(0, Math.min(l.blocos.length - 1, l.indice + passo));
    l.vez = null;
    this.app.audio.stopSpeaking();
    this.falar(l);
  }

  notaVizinha(passo) {
    const notas = this.nivel?.itens.filter((i) => i.tipo === 'nota') || [];
    const i = notas.findIndex((n) => n.caminho === this.leitura?.caminho);
    if (notas.length) this.lerNota(notas[(i + passo + notas.length) % notas.length].caminho);
  }

  pararLeitura() {
    if (!this.leitura) return;
    this.leitura = null;
    this.app.audio.stopSpeaking();
  }

  // ---------- WEBCAM E MÃO ----------
  chip(estado, texto) {
    this.webcam = estado;
    el('gestos-chip').textContent = texto;
    el('gestos-chip').dataset.estado = estado;
  }

  async ligarWebcam() {
    const visita = this.visita;
    this.chip('ligando', 'Ligando a webcam…');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('sem câmera');
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } },
        audio: false
      });
      if (visita !== this.visita) { stream.getTracks().forEach((t) => t.stop()); return; }
      this.stream = stream;
      this.video.srcObject = stream;
      this.video.play().catch(() => {});
      this.chip('ligando', 'Preparando a leitura da mão…');
      this.detector = this.detector || await this.criarDetector();
      if (visita !== this.visita) return;
      this.chip('procurando', 'Mostre sua mão');
      this.olhar(visita);
    } catch (e) {
      if (visita !== this.visita) return;
      console.warn('[GESTOS]', e);
      const bloqueada = e.name === 'NotAllowedError';
      this.desligarWebcam();
      this.chip('erro', bloqueada ? 'Webcam bloqueada no navegador' : e.name === 'NotFoundError' ? 'Nenhuma webcam encontrada' : 'Não consegui ler sua mão');
      this.dicas();
    }
  }

  async criarDetector() {
    const { mod, fileset } = await carregarMediaPipe();
    const criar = (delegate) => mod.HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODELO_MAO, delegate },
      runningMode: 'VIDEO',
      numHands: 1
    });
    return criar('GPU').catch(() => criar('CPU'));
  }

  desligarWebcam() {
    cancelAnimationFrame(this.quadro);
    delete this.palco.dataset.quadro;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.canvas.getContext('2d').clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  olhar(visita) {
    let ultimo = 0;
    let visto = -1;
    let medido = 0;
    let custo = 0;
    const mostrado = this.quadroCam;
    const lido = this.lido ??= document.createElement('canvas');
    const passo = (agora) => {
      if (visita !== this.visita) return;
      this.quadro = requestAnimationFrame(passo);
      if (agora - ultimo < INTERVALO_MS || this.video.readyState < 2 || !this.video.videoWidth || this.video.currentTime === visto) return;
      ultimo = agora;
      visto = this.video.currentTime;
      const w = Math.min(LARGURA_LIDA, this.video.videoWidth);
      const h = Math.round(w * this.video.videoHeight / this.video.videoWidth);
      for (const c of [lido, mostrado]) if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      lido.getContext('2d').drawImage(this.video, 0, 0, w, h);
      let pontos = null;
      const inicio = performance.now();
      try { pontos = this.detector.detectForVideo(lido, agora).landmarks?.[0] || null; } catch (e) { return; }
      // A tela mostra o mesmo quadro em que a mão foi lida: com o vídeo ao vivo, o desenho ficaria atrasado
      mostrado.getContext('2d').drawImage(lido, 0, 0);
      custo += (performance.now() - inicio - custo) * 0.2;
      // Aparelho lento demais: melhor o vídeo solto e o desenho um pouco atrás do que a imagem travando
      if (custo < 90) this.palco.dataset.quadro = '1';
      else delete this.palco.dataset.quadro;
      if (agora - medido > 700) { medido = agora; this.medirLuz(); }
      this.verMao(pontos, agora);
    };
    this.quadro = requestAnimationFrame(passo);
  }

  /** Quarto escuro fica mais claro e lugar claro escurece um pouco, para o texto aparecer por cima. */
  medirLuz() {
    const mini = this.mini ??= Object.assign(document.createElement('canvas'), { width: 16, height: 9 });
    const c = mini.getContext('2d', { willReadFrequently: true });
    c.drawImage(this.quadroCam, 0, 0, 16, 9);
    const { data } = c.getImageData(0, 0, 16, 9);
    let soma = 0;
    for (let i = 0; i < data.length; i += 4) soma += data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
    this.palco.style.setProperty('--luz', luzDaCamera(soma / (data.length / 4)).toFixed(2));
  }

  /** Avisos também têm botão: dá para escolher com a mão. */
  apontarAviso(cursor, disparou) {
    const palco = this.palco.getBoundingClientRect();
    const botoes = [...this.aviso.querySelectorAll('button')];
    const centros = botoes.map((b) => {
      const r = b.getBoundingClientRect();
      return { x: r.x + r.width / 2 - palco.x, y: r.y + r.height / 2 - palco.y };
    });
    const perto = cursor ? itemMaisPerto(centros, cursor, -1, 130) : -1;
    botoes.forEach((b, i) => b.classList.toggle('is-escolhido', i === perto));
    if (disparou === 'pinca') botoes[perto]?.click();
  }

  verMao(pontos, agora) {
    const video = { w: this.video.videoWidth, h: this.video.videoHeight };
    const tela = { w: this.canvas.clientWidth, h: this.canvas.clientHeight };
    const lendo = this.tela === 'lendo';
    const { ponto, gesto, disparou } = this.gesto.passo(pontos && lerMao(pontos, video.w / video.h), agora, lendo || this.pergunta?.item ? TEMPOS_LEITURA : TEMPOS_RODA);
    const cursor = ponto && naTela(ponto, video, tela);
    const estado = pontos ? 'vendo' : 'procurando';
    if (estado !== this.webcam) this.chip(estado, pontos ? 'Vendo sua mão' : 'Mostre sua mão');
    const escolhendo = this.tela === 'roda' ? !this.pergunta?.item : this.tela === 'aviso' && this.aviso.querySelector('button');
    this.desenharMao(pontos, video, tela, escolhendo ? cursor : null, gesto === 'pinca');

    if (this.app.vaultDrawer.classList.contains('open')) return;
    if (this.pergunta?.item) {
      if (disparou) this.responder(disparou === 'pinca');
      return;
    }
    if (this.tela === 'roda') {
      // Com os dedos juntos a escolha fica presa: juntar não pode mudar de item
      if (gesto !== 'pinca' || !cursor) this.apontar(cursor);
      if (disparou === 'pinca' && this.escolhido >= 0) this.alvos[this.escolhido].click();
    } else if (this.tela === 'aviso') {
      this.apontarAviso(cursor, disparou);
    } else if (lendo && disparou) {
      if (disparou === 'pinca') this.voltar();
      else if (agora - this.leitura.aberta > FOLGA_DEPOIS_DE_ABRIR) this.alternarLeitura();
    }
  }

  desenharMao(pontos, video, tela, cursor, juntos) {
    const nitidez = Math.min(window.devicePixelRatio || 1, 2);
    const { canvas } = this;
    if (canvas.width !== Math.round(tela.w * nitidez) || canvas.height !== Math.round(tela.h * nitidez)) {
      canvas.width = Math.round(tela.w * nitidez);
      canvas.height = Math.round(tela.h * nitidez);
    }
    const c = canvas.getContext('2d');
    c.setTransform(nitidez, 0, 0, nitidez, 0, 0);
    c.clearRect(0, 0, tela.w, tela.h);
    if (!pontos) return;
    const p = pontos.map((x) => naTela(x, video, tela));
    const grosso = Math.max(1.5, Math.min(4, tela.w / 220));
    c.lineWidth = grosso;
    c.lineCap = 'round';
    c.strokeStyle = '#5eead4';
    c.beginPath();
    OSSOS.forEach(([a, b]) => { c.moveTo(p[a].x, p[a].y); c.lineTo(p[b].x, p[b].y); });
    c.stroke();
    c.fillStyle = '#fff';
    p.forEach((q) => { c.beginPath(); c.arc(q.x, q.y, grosso * 1.2, 0, Math.PI * 2); c.fill(); });
    if (!cursor) return;
    c.strokeStyle = '#fff';
    c.lineWidth = 3;
    c.beginPath();
    c.arc(cursor.x, cursor.y, juntos ? 12 : 22, 0, Math.PI * 2);
    c.stroke();
  }

  // ---------- VOZ ----------
  ouvir() {
    if (!Reconhecimento || !this.vozLigada || this.ouvido || this.tela === 'fora') return;
    const ouvido = this.ouvido = new Reconhecimento();
    ouvido.lang = 'pt-BR';
    ouvido.continuous = true;
    ouvido.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal && this.ouvido === ouvido) this.obedecer(e.results[i][0].transcript);
      }
    };
    ouvido.onerror = (e) => {
      if (e.error !== 'not-allowed' && e.error !== 'service-not-allowed') return;
      this.vozLigada = false; // microfone bloqueado: não insiste
      this.dicas();
    };
    // O navegador para sozinho depois de um silêncio: liga de novo
    ouvido.onend = () => {
      if (this.ouvido !== ouvido) return;
      this.ouvido = null;
      setTimeout(() => this.ouvir(), 400);
    };
    try { ouvido.start(); } catch (e) { this.ouvido = null; }
  }

  pararDeOuvir() {
    const ouvido = this.ouvido;
    this.ouvido = null;
    try { ouvido?.abort(); } catch (e) {}
  }

  obedecer(frase) {
    const l = this.leitura;
    if (this.pergunta?.item) {
      const resposta = simOuNao(frase);
      if (resposta) { this.responder(resposta.sim, resposta.outra); return; }
    }
    const lendoAgora = this.falandoResposta || this.falaCurta || (l?.blocos && !l.pausada ? l.blocos[l.indice]?.text : '') || '';
    const comando = comandoDeVoz(frase, { lendoAgora, chamado: performance.now() < this.chamadoAte });
    if (!comando) {
      // Com o Atom falando não vale: ele poderia obedecer ao próprio nome de nota que está dizendo
      const livre = this.tela === 'roda' && this.nivel && !this.falandoResposta && !this.falaCurta && (!this.pergunta || this.pergunta.item);
      const item = livre ? nomeSozinho(this.nivel.itens, frase) : null;
      if (item) this.abrirFalado(item, frase);
      return;
    }
    this.chamadoAte = 0;
    const { acao } = comando;
    if (acao === 'sair') { this.aoSair(); return; }
    if (!this.nivel || !['roda', 'lendo'].includes(this.tela)) return;
    if (acao === 'chamou') { this.escutar(); return; }
    if (acao === 'perguntar') {
      // "Atom, Embedding": só o nome (ou boa parte dele) é pedido para abrir, não pergunta
      const tipo = comando.texto.match(/^(nota|pasta)\s/i)?.[1].toLowerCase();
      const item = this.acharItem(comando.texto, { minimo: 0.5, tipo });
      if (!item) { this.perguntar(comando.texto); return; }
      this.abrirFalado(item, comando.texto);
      return;
    }
    // Qualquer comando encerra a resposta que estiver na tela
    const respondendo = !!this.pergunta;
    this.fecharResposta();
    if (acao === 'abrir') {
      const item = this.acharItem(comando.alvo, { tipo: comando.tipo });
      if (item) this.abrirFalado(item, comando.alvo);
      else this.naoAchei(comando.alvo);
    } else if (acao === 'voltar') { if (!respondendo) this.voltar(); }
    else if (acao === 'mais' && this.tela === 'roda') this.mostrarPasta(this.nivel.pasta, this.pagina + 1);
    else if (this.tela !== 'lendo') return;
    else if (acao === 'pausar') this.pausar();
    else if (acao === 'continuar' && l.pausada) this.falar(l);
    else if (acao === 'pular') this.irPara(1);
    else if (acao === 'repetir') this.irPara(0);
    else if (acao === 'proxima') this.notaVizinha(1);
    else if (acao === 'anterior') this.notaVizinha(-1);
  }

  acharItem(nome, opcoes) {
    return acharPeloNome(this.tela === 'roda' ? this.nivel.itens : [], this.notas, nome, opcoes);
  }

  naoAchei(nome) {
    el('gestos-dica-voz').textContent = `Não achei “${nome}” nas pastas liberadas.`;
    if (this.tela === 'roda') this.dizer('Não achei essa nota.');
  }

  /** Pasta abre na hora e o Atom conta o que tem nela; nota ele confirma antes, porque pode ter ouvido errado. */
  abrirFalado(item, dito) {
    if (item.tipo === 'nota') { this.confirmar(item, dito); return; }
    this.fecharResposta();
    this.pararLeitura();
    this.abrir(item);
    this.dizer(`${this.nivel.pasta.split('/').pop()}: ${contarItens(this.nivel.itens)}.`);
  }

  /** Aviso falado curto, sem ocupar a tela. */
  async dizer(texto) {
    this.falaCurta = texto;
    await this.app.vault.speakBlock(texto, () => this.falaCurta === texto);
    // O microfone entrega a frase um pouco depois: ainda pode ser a voz do Atom
    setTimeout(() => { if (this.falaCurta === texto) this.falaCurta = ''; }, 1200);
  }

  // ---------- CONFIRMAÇÃO ----------
  async confirmar(item, dito, fora = []) {
    this.fecharResposta();
    this.pausar();
    clearTimeout(this.fimDaEscuta);
    const leitura = this.tela === 'lendo' ? this.leitura : null;
    const pergunta = this.pergunta = { item, dito, fora, leitura };
    const [onde, corpo] = this.resposta.children;
    onde.textContent = item.caminho.split('/').slice(0, -1).join(' › ');
    corpo.textContent = `É a nota “${item.nome}”?`;
    this.palco.classList.add('com-resposta', 'com-confirmacao');
    this.dicas();
    const fala = this.falandoResposta = `É a nota ${limparFala(item.nome)}?`;
    await this.app.vault.speakBlock(fala, () => this.pergunta === pergunta);
    if (this.pergunta !== pergunta) return;
    this.falandoResposta = '';
    pergunta.volta = setTimeout(() => this.desistir(), ESPERA_SIM_OU_NAO);
  }

  responder(sim, outra = '') {
    const { item, dito, fora } = this.pergunta || {};
    if (!item) return;
    if (sim) {
      this.fecharResposta();
      this.pararLeitura();
      this.abrir(item);
      return;
    }
    // "Não, é a Busca semântica" ou a próxima nota parecida com o que foi dito
    const recusadas = [...fora, item.caminho];
    const nome = outra || dito;
    const proxima = this.acharItem(nome, { fora: recusadas, tipo: outra ? '' : 'nota' });
    if (proxima?.tipo === 'nota') this.confirmar(proxima, nome, recusadas);
    else if (proxima) this.abrirFalado(proxima, nome);
    else if (this.desistir()) return;
    else { this.escutar(); this.dizer('Qual nota, então?'); }
  }

  /** Fecha a pergunta; se havia uma nota sendo lida, volta para ela. */
  desistir() {
    const { leitura } = this.pergunta || {};
    this.fecharResposta();
    if (!leitura || leitura !== this.leitura) return false;
    this.falar(leitura);
    return true;
  }

  // ---------- PERGUNTAS ----------
  /** Disse só "Atom": para de ler e presta atenção na próxima frase. */
  escutar() {
    this.fecharResposta();
    this.pausar();
    this.chamadoAte = performance.now() + ESPERA_DEPOIS_DO_NOME;
    el('gestos-dica').textContent = 'Pode falar.';
    el('gestos-dica-voz').textContent = 'Estou ouvindo você.';
    this.app.audio.playToolBeep();
    clearTimeout(this.fimDaEscuta);
    this.fimDaEscuta = setTimeout(() => this.dicas(), ESPERA_DEPOIS_DO_NOME);
  }

  async perguntar(texto) {
    const { app } = this;
    if (app.isGenerating) return;
    this.fecharResposta();
    this.pausar();
    clearTimeout(this.fimDaEscuta);
    const leitura = this.tela === 'lendo' ? this.leitura : null;
    const pergunta = this.pergunta = { leitura };
    const valendo = () => this.pergunta === pergunta;
    const [quem, corpo] = this.resposta.children;
    quem.textContent = texto;
    corpo.textContent = 'Pensando…';
    this.palco.classList.add('com-resposta');
    app.chatInput.value = texto;
    let respondeu = false;
    await app.handleUserSubmit({
      nota: this.exemplo ? null : leitura?.caminho,
      instrucao: this.exemplo && leitura ? `${INSTRUCAO}\n\nNota aberta:\n${NOTAS_DE_EXEMPLO[leitura.caminho]}` : INSTRUCAO,
      aoReceber: (parcial) => { if (valendo()) corpo.textContent = limparMarcas(parcial); },
      aoResponder: async (final) => {
        if (respondeu || !valendo()) return;
        respondeu = true;
        const dita = limparMarcas(final) || 'Não consegui responder agora. Veja se há um modelo de IA escolhido na conversa.';
        corpo.textContent = dita;
        this.falandoResposta = dita;
        await app.vault.speakBlock(limparFala(dita), valendo);
        if (!valendo()) return;
        this.falandoResposta = '';
        // Estava lendo uma nota: volta de onde parou, com um tempo para outra pergunta
        if (leitura && leitura === this.leitura) {
          pergunta.volta = setTimeout(() => { if (valendo() && this.leitura === leitura) { this.fecharResposta(); this.falar(leitura); } }, PAUSA_DEPOIS_DA_RESPOSTA);
        }
      }
    });
  }

  fecharResposta() {
    this.chamadoAte = 0;
    if (this.falaCurta) { this.falaCurta = ''; this.app.audio.stopSpeaking(); }
    if (!this.pergunta) return;
    clearTimeout(this.pergunta.volta);
    this.pergunta = null;
    this.falandoResposta = '';
    this.app.currentAbortController?.abort();
    this.app.audio.stopSpeaking();
    this.palco.classList.remove('com-resposta', 'com-confirmacao');
    this.dicas();
  }
}

/** A resposta aparece grande e é falada: sobra só o texto. */
function limparMarcas(texto) {
  return String(texto || '').replace(/```[\s\S]*?(```|$)/g, '').replace(/^\s*(#+|[-*]|\d+\.)\s+/gm, '').replace(/[*_`]+/g, '').trim();
}
