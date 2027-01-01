/**
 * MODO GESTOS: usar o Atom de longe, sem tocar na tela.
 * A mão (webcam, analisada no próprio aparelho) ou a voz escolhem uma nota do vault e o Atom lê em voz alta.
 * Toque e mouse também funcionam em tudo.
 */
import { carregarMediaPipe } from './focus-vision.js';
import {
  nivelDoVault, nivelComManual, pastaDeCima, itemMaisPerto, naTela, lerMao, GestoFirme, Contagem, comandoDeVoz, acharPeloNome, nomeSozinho,
  simOuNao, contarItens, luzDaImagem, LUZES, ganhoParaLer, SENSIBILIDADES, FIRMEZAS, MaoFirme, botaoPerto
} from './gestos-logica.js';
import { Esteira } from './esteira.js';
import { limparFala } from './vault-texto.js';
import { NOTAS_DE_EXEMPLO, MANUAL, PASTA_DO_MANUAL } from './gestos-exemplo.js';
import { celular, rotular, telaAcesa } from './tela.js';
import { notaDaVozDoAtom, nomeCurtoDaVoz } from './ajustes.js';
import { avisoDaVoz } from './avisos.js';

const MODELO_MAO = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const OSSOS = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];
const INTERVALO_MS = 30;
const LARGURA_LIDA = 960; // o suficiente para achar a mão, e mais leve que a câmera inteira
const MAO_ABERTA_MS = 600;
const FOLGA_DO_NOME = 60; // px para os lados do nome em que apontar ainda vale
const ESCURO = 40; // brilho médio (0 a 255) em que vale pedir mais luz
const FORCA_DO_ARRASTO = 1.8; // a nota anda mais que a mão, para o braço cansar menos
const SOSSEGO_DEPOIS_DE_ARRASTAR = 6000; // rolou por conta própria: a leitura não puxa a página de volta
const ESPERA_DEPOIS_DO_NOME = 7000; // disse só "Atom": a próxima frase é com ele
const ESPERA_SIM_OU_NAO = 12000;
const PAUSA_DEPOIS_DA_RESPOSTA = 5000; // tempo para outra pergunta antes de voltar a ler
const AVISO_DO_FOCO_MS = 8000;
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
    this.sensibilidade = this.guardado('atom_gestos_sensibilidade') in SENSIBILIDADES ? Number(this.guardado('atom_gestos_sensibilidade')) : 3;
    this.firmeza = this.guardado('atom_gestos_firmeza') in FIRMEZAS ? Number(this.guardado('atom_gestos_firmeza')) : 3;
    this.luz = this.guardado('atom_gestos_luz') in LUZES ? Number(this.guardado('atom_gestos_luz')) : 'auto';
    this.acompanhar = this.lembrar('atom_gestos_acompanhar') ?? true;
    this.maoFirme = new MaoFirme(FIRMEZAS[this.firmeza]);
    this.gesto = new GestoFirme();
    this.contagem = new Contagem();
    this.ajustes = el('gestos-ajustes');
    this.vozLigada = this.lembrar('atom_gestos_voz') ?? !IPHONE;
    this.leitura = null;
    this.visita = 0;
    this.pergunta = null;
    this.chamadoAte = 0;
    this.falandoResposta = '';
    this.falaCurta = '';

    el('gestos-sim-btn').addEventListener('click', () => this.responder(true));
    el('gestos-nao-btn').addEventListener('click', () => this.responder(false));
    // Sair no meio da corrida mostra o resumo antes
    this.aoSair = () => { if (this.esteira.correndo) this.esteira.terminar(); else aoSair(); };
    el('gestos-sair-btn').addEventListener('click', () => this.aoSair());
    this.lerBtn.addEventListener('click', () => this.alternarLeitura());
    el('gestos-voltar-btn').addEventListener('click', () => this.voltar());
    this.vozBtn.classList.toggle('hidden', !Reconhecimento);
    this.vozBtn.addEventListener('click', () => this.ligarVoz(!this.vozLigada));
    this.esteira = new Esteira(this);
    this.prepararAjustes();
    new ResizeObserver(() => { if (this.tela === 'roda') this.posicionar(); }).observe(this.palco);
    // Conectou o vault pela gaveta: a roda aparece quando ela fecha
    new MutationObserver(() => {
      if (this.tela === 'aviso' && !app.vaultDrawer.classList.contains('open')) this.abrirVault();
    }).observe(app.vaultDrawer, { attributes: true, attributeFilter: ['class'] });
  }

  guardado(chave) { try { return localStorage.getItem(chave); } catch (e) { return null; } }

  lembrar(chave) { const v = this.guardado(chave); return v === null ? null : v === '1'; }

  ligarVoz(ligada) {
    if (ligada === this.vozLigada) return;
    this.vozLigada = ligada;
    try { localStorage.setItem('atom_gestos_voz', ligada ? '1' : '0'); } catch (e) {}
    if (ligada && this.tela !== 'fora') this.ouvir(); else this.pararDeOuvir();
    this.marcarAjustes();
    this.dicas();
  }

  // ---------- AJUSTES ----------
  prepararAjustes() {
    el('gestos-ajustes-btn').addEventListener('click', () => this.abrirAjustes(this.ajustes.hidden));
    el('gestos-ajustes-ok').addEventListener('click', () => this.abrirAjustes(false));
    el('gestos-ajustes-padrao').addEventListener('click', () => this.ajustar({ sensibilidade: 3, firmeza: 3, luz: 'auto', acompanhar: true }));
    this.ajustes.querySelectorAll('[data-luz]').forEach((b) =>
      b.addEventListener('click', () => this.ajustar({ luz: b.dataset.luz === 'auto' ? 'auto' : Number(b.dataset.luz) })));
    this.ajustes.querySelectorAll('[data-acompanhar]').forEach((b) =>
      b.addEventListener('click', () => this.ajustar({ acompanhar: b.dataset.acompanhar === '1' })));
    this.ajustes.querySelectorAll('[data-voz]').forEach((b) =>
      b.addEventListener('click', () => this.ligarVoz(b.dataset.voz === '1')));
    this.ajustes.querySelectorAll('[data-fala]').forEach((b) => b.addEventListener('click', () => this.escolherQuemFala(b.dataset.fala)));
    el('gestos-fala-trocar').addEventListener('click', () => this.app.ajustes.abrir(this.app.vozDaConversa() === 'natural' ? 'voz-gemini' : 'voz-navegador'));
    el('gestos-ajustes-voz').hidden = !Reconhecimento;
    this.ajustes.querySelectorAll('[data-sensibilidade]').forEach((b) =>
      b.addEventListener('click', () => this.ajustar({ sensibilidade: Number(b.dataset.sensibilidade) })));
    this.ajustes.querySelectorAll('[data-firmeza]').forEach((b) =>
      b.addEventListener('click', () => this.ajustar({ firmeza: Number(b.dataset.firmeza) })));
    this.ajustar({});
  }

  abrirAjustes(abrir) {
    this.pintarQuemFala();
    this.ajustes.hidden = !abrir;
    this.palco.classList.toggle('com-ajustes', abrir);
    el('gestos-ajustes-btn').setAttribute('aria-expanded', String(abrir));
    if (abrir) { this.pausar(); this.ajustes.scrollTop = 0; }
    this.dicas();
  }

  /** Esc: devolve true se havia o que fechar. */
  fecharAjustes() {
    if (this.ajustes.hidden) return false;
    this.abrirAjustes(false);
    return true;
  }

  ajustar({ sensibilidade = this.sensibilidade, firmeza = this.firmeza, luz = this.luz, acompanhar = this.acompanhar }) {
    if (sensibilidade !== this.sensibilidade) this.achou = null; // a medida recomeça no nível novo
    Object.assign(this, { sensibilidade, firmeza, luz, acompanhar });
    this.maoFirme.corte = FIRMEZAS[firmeza];
    try {
      localStorage.setItem('atom_gestos_sensibilidade', sensibilidade);
      localStorage.setItem('atom_gestos_firmeza', firmeza);
      localStorage.setItem('atom_gestos_luz', luz);
      localStorage.setItem('atom_gestos_acompanhar', acompanhar ? '1' : '0');
    } catch (e) {}
    this.detector?.setOptions(this.confianca()).catch((e) => console.warn('[GESTOS]', e));
    this.aplicarLuz();
    this.marcarAjustes();
    this.dicas();
  }

  /** A mesma escolha de Ajustes, Voz: "atom", "natural" (Gemini) ou "navegador". Troca e já diz uma frase. */
  escolherQuemFala(motor) {
    const { app } = this;
    if (motor === 'natural' && !app.hasKeyFor('google')) { app.ajustes.abrir('chaves'); return; }
    app.ajustes.usarMotor(motor);
    app.ajustes.pintar();
    this.dizer('Oi, eu sou o Atom. É assim que eu vou ler para você.');
  }

  pintarQuemFala() {
    const { app } = this;
    const { audio } = app;
    const motor = app.vozDaConversa();
    this.ajustes.querySelectorAll('[data-fala]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.fala === motor)));
    const nota = motor === 'atom' ? notaDaVozDoAtom(audio.vozAtom, 'Atom')
      : motor === 'natural' ? (audio.falhaDoGemini ? avisoDaVoz(audio.falhaDoGemini).texto : `Voz do Gemini: ${audio.geminiVoice}`)
      : `Voz do navegador: ${nomeCurtoDaVoz(audio.selectedVoice?.name)}`;
    if (el('gestos-fala-nota').textContent !== nota) el('gestos-fala-nota').textContent = nota;
    el('gestos-fala-trocar').hidden = motor === 'atom';
  }

  marcarAjustes() {
    const atual = {
      sensibilidade: String(this.sensibilidade), firmeza: String(this.firmeza), luz: String(this.luz),
      acompanhar: this.acompanhar ? '1' : '0', voz: this.vozLigada ? '1' : '0'
    };
    for (const [nome, valor] of Object.entries(atual)) {
      this.ajustes.querySelectorAll(`[data-${nome}]`).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset[nome] === valor)));
    }
  }

  aplicarLuz() {
    const luz = luzDaImagem(this.luz, this.brilho ?? 62 / 0.7).toFixed(2);
    this.palco.style.setProperty('--luz', luz);
    el('gestos-ajustes-luz').textContent = `Agora: ${Math.round(luz * 100)}% da imagem da câmera`;
  }

  confianca() {
    const { achar, confirmar } = SENSIBILIDADES[this.sensibilidade];
    return { minHandDetectionConfidence: achar, minHandPresenceConfidence: confirmar, minTrackingConfidence: achar };
  }

  /** Mostra, enquanto a pessoa ajusta, em quanto do tempo a mão está sendo encontrada. */
  medirAcerto(achou, agora) {
    this.achou = this.achou == null ? Number(achou) : this.achou + (achou - this.achou) * 0.06;
    if (agora - (this.acertoEm || 0) < 400) return;
    this.acertoEm = agora;
    el('gestos-ajustes-medida').textContent = `Agora: mão encontrada em ${Math.round(this.achou * 100)}% do tempo`;
  }

  // ---------- ENTRAR E SAIR ----------
  entrar(modo) {
    const { app } = this;
    this.visita++;
    this.gesto.zerar();
    this.contagem.zerar();
    if (app.liveOn) app.toggleLive();
    app.conversaPaused = true;
    if (app.audio.isListening) { app.audio.discardNext = true; app.audio.stopListening(); }
    app.vault.stopReading();
    app.audio.stopSpeaking();
    // O Foco usa a mesma câmera: se estava contando, ele fica pausado e a pessoa fica sabendo
    this.focoPausadoAte = app.focus.emprestarCamera() ? Date.now() + AVISO_DO_FOCO_MS : 0;
    if (this.focoPausadoAte) setTimeout(() => this.dicas(), AVISO_DO_FOCO_MS + 50);
    telaAcesa('gestos', true);
    this.atom = el('atom-char');
    this.casaDoAtom = this.atom.parentElement;
    el('gestos-atom').append(this.atom);
    this.avisar('Abrindo suas notas…');
    if (modo === 'esteira') this.esteira.abrir();
    this.ligarWebcam();
    this.abrirVault();
    this.ouvir();
  }

  /** Entre Gestos e Esteira a câmera e a voz continuam ligadas. */
  trocar(modo) {
    this.abrirAjustes(false);
    this.fecharResposta();
    if (this.leitura) { this.pararLeitura(); this.mostrarPasta(this.nivel.pasta, this.rolagem); }
    if (modo === 'esteira') this.esteira.abrir(); else this.esteira.fechar();
  }

  sair() {
    this.visita++;
    telaAcesa('gestos', false);
    this.esteira.fechar();
    this.abrirAjustes(false);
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
      rotular(b, botao.icone, botao.texto);
      b.addEventListener('click', botao.acao);
      this.aviso.append(b);
    });
    this.mudarTela('aviso');
  }

  dicas() {
    const pausada = !!this.leitura?.pausada;
    const comecou = !!this.leitura?.comecou;
    // Os botões vêm antes: um aviso no lugar da dica não pode deixar o nome deles atrasado
    rotular(this.lerBtn, pausada ? 'tocar' : 'pausa', !pausada ? 'Pausar' : comecou ? 'Continuar' : 'Ler para mim');
    this.vozBtn.setAttribute('aria-pressed', String(!!this.vozLigada));
    rotular(this.vozBtn, this.vozLigada ? 'microfone' : 'mudo', this.vozLigada ? 'Voz ligada' : 'Voz desligada');

    const daEsteira = this.esteira.dica();
    el('gestos-dica').parentElement.classList.toggle('is-alerta', !!daEsteira?.[2] && this.ajustes.hidden);
    if (!this.ajustes.hidden) {
      el('gestos-dica').textContent = 'Deixe a mão na frente da câmera e ajuste.';
      el('gestos-dica-voz').textContent = 'Toque ou aponte por 1 segundo. Junte os dedos e puxe para rolar.';
      return;
    }
    if (Date.now() < this.focoPausadoAte) {
      el('gestos-dica').textContent = 'Pausei o Foco, porque ele usa a mesma câmera.';
      el('gestos-dica-voz').textContent = 'Quando voltar para ele, toque em Retomar.';
      return;
    }
    if (daEsteira) {
      const [texto, embaixo] = daEsteira;
      if (el('gestos-dica').textContent !== texto) el('gestos-dica').textContent = texto; // sem mudança, o leitor de tela não repete
      el('gestos-dica-voz').textContent = embaixo;
      return;
    }
    if (this.pergunta?.item) {
      el('gestos-dica').textContent = 'Fale “sim” ou “não”.';
      el('gestos-dica-voz').textContent = this.webcam === 'erro' ? '' : 'Ou aponte para a resposta por 1 segundo.';
      return;
    }
    if (this.pergunta && this.tela === 'roda') {
      el('gestos-dica').textContent = this.webcam === 'erro' ? 'Resposta do Atom.' : 'Aponte para a resposta por 1 segundo para fechar.';
      el('gestos-dica-voz').textContent = 'Ou fale: “Atom, voltar”';
      return;
    }
    const lendo = this.tela === 'lendo';
    const semMao = this.webcam === 'erro';
    const dica = this.tela === 'aviso' && this.aviso.querySelector('button') && !semMao ? 'Aponte para o botão por 1 segundo.'
      : this.tela === 'roda' ? (semMao ? 'Toque ou fale o nome da nota.' : this.nivel.itens.length > 5 ? 'Aponte 1 segundo para abrir. Junte os dedos e puxe para rolar.' : 'Aponte para o nome por 1 segundo.')
      : lendo ? (semMao ? (pausada ? 'Nota aberta.' : 'Lendo para você.') : pausada ? 'Junte os dedos e arraste para rolar.' : 'Mão aberta pausa.')
      : '';
    const exemplo = this.nivel?.itens[0]?.nome;
    const comVoz = this.vozLigada && Reconhecimento;
    el('gestos-dica').textContent = dica;
    el('gestos-dica-voz').textContent = !comVoz || !dica ? ''
      : this.tela === 'aviso' ? ''
      : lendo ? `Ou fale: “Atom, ${!pausada ? 'pausa' : comecou ? 'continua' : 'lê pra mim'}”, ou pergunte: “Atom, …?”`
      : exemplo ? `Ou fale o nome: “${exemplo}”` : '';
  }

  // ---------- NOTAS ----------
  get notas() { return this.exemplo ? Object.keys(NOTAS_DE_EXEMPLO) : this.app.vault.notes || []; }

  /** Texto que vem com o Atom (manual ou exemplo); undefined quando a nota é do vault. */
  textoPronto(caminho) { return MANUAL[caminho] ?? (this.exemplo ? NOTAS_DE_EXEMPLO[caminho] : undefined); }

  abrirManual() {
    this.pararLeitura();
    this.mostrarPasta(PASTA_DO_MANUAL);
  }

  usarExemplo() {
    this.exemplo = true;
    this.mostrarPasta('');
  }

  async abrirVault() {
    const { vault } = this.app;
    const visita = this.visita;
    this.exemplo = false;
    const testar = { icone: 'nota', texto: 'Testar com notas de exemplo', acao: () => this.usarExemplo() };
    const manual = { icone: 'livro', texto: 'Abrir o manual', acao: () => this.abrirManual() };
    const abrirGaveta = () => this.app.toggleDrawer('vault-drawer');
    try {
      const s = vault.status || await vault.loadStatus();
      if (visita !== this.visita) return;
      if (!s.configured) { this.avisar('A conexão com o GitHub ainda não foi ligada neste Atom.', testar, manual); return; }
      if (!vault.ready) { this.avisar('Conecte seu vault do Obsidian para eu ler suas notas.', { icone: 'caderno', texto: 'Conectar meu vault', acao: abrirGaveta }, testar, manual); return; }
      const notas = await vault.loadNotes();
      if (visita !== this.visita) return;
      if (!notas.length) { this.avisar('Não achei nenhuma nota no seu vault.', { icone: 'caderno', texto: 'Trocar vault', acao: abrirGaveta }, manual); return; }
      this.mostrarPasta('');
    } catch (e) {
      if (visita === this.visita) this.avisar(e.message, { icone: 'recarregar', texto: 'Tentar de novo', acao: () => this.abrirVault() }, manual);
    }
  }

  mostrarPasta(pasta, rolagem = 0) {
    this.fecharResposta();
    this.nivel = nivelComManual(this.notas, pasta, { pasta: PASTA_DO_MANUAL, notas: Object.keys(MANUAL) });
    this.montarRoda();
    this.roda.classList.remove('com-escolha');
    this.mudarTela('roda');
    this.posicionar();
    this.lista.scrollTop = this.rolagem = rolagem;
  }

  /** Nomes um embaixo do outro: o que o dedo aponta cresce, os outros ficam apagados. */
  montarRoda() {
    this.escolhido = -1;
    const botao = ({ icone, nome, conta, tipo, acao }) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `gestos-item is-${tipo}`;
      b.innerHTML = `<span class="gestos-nome"><svg class="ic" aria-hidden="true"><use href="#i-${icone}"/></svg><span><strong></strong><small></small></span></span>`;
      b.querySelector('strong').textContent = nome;
      b.querySelector('small').textContent = conta;
      b.addEventListener('click', acao);
      return b;
    };
    this.alvos = this.nivel.itens.map((item) => botao({
      icone: item.manual ? 'livro' : item.tipo, nome: item.nome, tipo: item.tipo, acao: () => this.abrir(item),
      conta: item.tipo === 'pasta' ? (item.manual ? 'gestos e comandos de voz' : contarItens(nivelDoVault(this.notas, item.caminho).itens)) : 'nota'
    }));
    const topo = document.createElement('div');
    topo.className = 'gestos-topo';
    topo.append(document.createElement('strong'), document.createElement('span'));
    topo.children[0].textContent = this.nivel.pasta.split('/').pop() || (this.exemplo ? 'Notas de exemplo' : 'Minhas notas');
    topo.children[1].textContent = contarItens(this.nivel.itens);
    this.lista = document.createElement('div');
    this.lista.className = 'gestos-lista';
    this.lista.append(...this.alvos);
    this.lista.addEventListener('scroll', () => { if (this.tela === 'roda') this.rolagem = this.lista.scrollTop; this.bordas(); });
    this.roda.replaceChildren(topo, this.lista);
    // "Voltar" fica fora da lista: continua no lugar enquanto ela rola
    this.voltaBtn = null;
    if (pastaDeCima(this.notas, this.nivel.pasta) !== null) {
      this.voltaBtn = botao({ icone: 'voltar', nome: 'Voltar', conta: 'pasta de cima', tipo: 'volta', acao: () => this.voltar() });
      this.alvos.push(this.voltaBtn);
      this.roda.append(this.voltaBtn);
    }
  }

  posicionar() {
    if (!this.alvos) return;
    // Para antes do fim da tela: apontar para o último nome não pode tirar a mão da câmera
    const topo = this.esteira.vista === 'notas' && celular() ? 158 : 64; // no celular a faixa da corrida fica em cima
    const espaco = this.palco.clientHeight * 0.86 - topo;
    const cabem = Math.max(3, Math.min(6, Math.floor(this.palco.clientHeight / 78)));
    const volta = this.voltaBtn ? 1 : 0;
    const total = this.nivel.itens.length;
    const altura = Math.min(124, espaco / Math.min(cabem, total + volta));
    const linhas = Math.min(total, cabem - volta);
    const inicio = topo + Math.max(0, (espaco - altura * (linhas + volta)) / 2);
    this.roda.style.setProperty('--linha', `${altura}px`);
    this.lista.style.top = `${inicio}px`;
    this.lista.style.height = `${altura * linhas}px`;
    if (this.voltaBtn) this.voltaBtn.style.top = `${inicio + altura * linhas}px`;
    this.medidas = { inicio, altura, linhas };
    this.bordas();
  }

  /** Apaga aos poucos a borda da lista em que ainda há nomes escondidos. */
  bordas() {
    const { scrollTop, clientHeight, scrollHeight } = this.lista;
    this.lista.classList.toggle('tem-acima', scrollTop > 4);
    this.lista.classList.toggle('tem-abaixo', scrollTop + clientHeight < scrollHeight - 4);
  }

  /** Marca o nome debaixo do dedo. Fora do nome, para os lados, não marca nada. */
  apontar(ponto) {
    const antes = this.escolhido;
    this.escolhido = ponto ? this.nomeEm(ponto) : -1;
    if (antes === this.escolhido) return;
    this.alvos.forEach((b, i) => {
      b.classList.toggle('is-escolhido', i === this.escolhido);
      b.classList.toggle('is-perto', this.escolhido >= 0 && Math.abs(i - this.escolhido) === 1);
    });
    this.roda.classList.toggle('com-escolha', this.escolhido >= 0);
  }

  nomeEm({ x, y }) {
    const { inicio, altura, linhas } = this.medidas;
    const fim = inicio + altura * linhas;
    const centros = this.alvos.map((b, i) => {
      if (b === this.voltaBtn) return { x: 0, y: fim + altura / 2 };
      const centro = inicio + altura * (i + 0.5) - this.lista.scrollTop;
      return { x: 0, y: centro > inicio && centro < fim ? centro : Infinity }; // escondido pela rolagem
    });
    const i = itemMaisPerto(centros, { x: 0, y }, this.escolhido, altura * 0.7);
    if (i < 0) return -1;
    const nome = this.alvos[i].firstElementChild.getBoundingClientRect();
    const esquerda = nome.x - this.palco.getBoundingClientRect().x;
    return x > esquerda - FOLGA_DO_NOME && x < esquerda + nome.width + FOLGA_DO_NOME ? i : -1;
  }

  abrir(item, ler = false) {
    if (item.tipo === 'pasta') this.mostrarPasta(item.caminho);
    else this.abrirNota(item.caminho, ler);
    this.app.audio.playToolBeep();
  }

  voltar() {
    if (this.pergunta) { this.fecharResposta(); return; }
    if (this.tela === 'lendo') {
      this.pararLeitura();
      this.mostrarPasta(this.nivel.pasta, this.rolagem);
      return;
    }
    if (!this.notas.length) { this.abrirVault(); return; } // veio do manual antes de conectar o vault
    const cima = pastaDeCima(this.notas, this.nivel.pasta);
    if (cima !== null) this.mostrarPasta(cima);
  }

  // ---------- LEITURA ----------
  /** Abre em silêncio; só lê em voz alta quando a pessoa pede. */
  async abrirNota(caminho, ler = false) {
    this.fecharResposta();
    this.pararLeitura();
    const leitura = { caminho, indice: 0, pausada: true, comecou: false };
    this.leitura = leitura;
    this.avisar('Abrindo a nota…');
    try {
      const texto = this.textoPronto(caminho) ?? await this.app.vault.noteToRead(caminho);
      if (this.leitura !== leitura) return;
      this.nota.innerHTML = this.app.vault.noteHtml(caminho, texto);
      this.nota.querySelectorAll('a[href^="#nota:"]').forEach((a) => a.replaceWith(a.textContent));
      this.nota.scrollTop = 0;
      leitura.blocos = this.app.vault.blocks(this.nota);
      this.app.vault.drawDiagrams(this.nota);
      this.mudarTela('lendo');
      if (ler) this.falar(leitura);
    } catch (e) {
      if (this.leitura !== leitura) return;
      this.leitura = null;
      this.avisar(e.message, { icone: 'voltar', texto: 'Voltar para as notas', acao: () => this.mostrarPasta(this.nivel.pasta, this.rolagem) });
    }
  }

  async falar(leitura) {
    const vez = leitura.vez = {}; // pausar, pular e repetir trocam a vez
    const valendo = () => this.leitura === leitura && leitura.vez === vez;
    leitura.pausada = false;
    leitura.comecou = true;
    leitura.retomar = false;
    this.dicas();
    while (leitura.indice < leitura.blocos.length) {
      const { el: bloco, text } = leitura.blocos[leitura.indice];
      this.nota.querySelector('.is-reading')?.classList.remove('is-reading');
      bloco.classList.add('is-reading');
      if (this.acompanhar && performance.now() > (this.sossegoAte || 0)) bloco.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const terminou = await this.app.vault.speakBlock(text, valendo);
      if (!valendo()) return;
      if (!terminou) { leitura.pausada = true; this.dicas(); return; } // Esc ou outra fala interrompeu
      leitura.indice++;
    }
    // Acabou: a nota continua aberta, pronta para ler de novo
    this.nota.querySelector('.is-reading')?.classList.remove('is-reading');
    Object.assign(leitura, { indice: 0, pausada: true, comecou: false, vez: null });
    this.dicas();
  }

  alternarLeitura() {
    const l = this.leitura;
    if (!l?.blocos) return;
    if (l.pausada) { this.fecharResposta(); this.falar(l); } else this.pausar();
  }

  pausar() {
    const l = this.leitura;
    if (l) l.retomar = false;
    if (!l?.blocos || l.pausada) return;
    l.pausada = true;
    l.vez = null;
    this.app.audio.stopSpeaking();
    this.dicas();
  }

  /** Para só enquanto o Atom ouve ou responde; volta sozinho se estava lendo. */
  segurar() {
    const l = this.leitura;
    const lia = !!l?.blocos && (!l.pausada || l.retomar);
    this.pausar();
    if (l) l.retomar = lia;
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
    if (notas.length) this.abrirNota(notas[(i + passo + notas.length) % notas.length].caminho, !!this.leitura && !this.leitura.pausada);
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
      numHands: 1,
      ...this.confianca()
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
      if (this.esteira.naHora(agora)) {
        this.esteira.ler(lido, agora, this.contagem.apontando(agora) || agora - (this.pincouEm || 0) < 1000);
        mostrado.getContext('2d').drawImage(lido, 0, 0);
        this.esteira.desenhar(mostrado);
        return;
      }
      let pontos = null;
      const inicio = performance.now();
      try { pontos = this.detector.detectForVideo(this.quadroParaLer(lido), agora).landmarks?.[0] || null; } catch (e) { return; }
      // A tela mostra o mesmo quadro em que a mão foi lida: com o vídeo ao vivo, o desenho ficaria atrasado
      mostrado.getContext('2d').drawImage(lido, 0, 0);
      this.esteira.desenhar(mostrado);
      custo += (performance.now() - inicio - custo) * 0.2;
      // Aparelho lento demais: melhor o vídeo solto e o desenho um pouco atrás do que a imagem travando
      if (custo < 90) this.palco.dataset.quadro = '1';
      else delete this.palco.dataset.quadro;
      if (agora - medido > 700) { medido = agora; this.medirLuz(); }
      this.verMao(pontos, agora);
    };
    this.quadro = requestAnimationFrame(passo);
  }

  /**
   * Com pouca luz, o ruído da webcam esconde a mão. Desfocar um pouco apaga o ruído e clarear
   * devolve o contraste; a pessoa continua vendo a imagem original.
   */
  quadroParaLer(lido) {
    const ganho = ganhoParaLer(this.brilho ?? 255, SENSIBILIDADES[this.sensibilidade].brilho);
    if (ganho === 1) return lido;
    const claro = this.claro ??= document.createElement('canvas');
    if (claro.width !== lido.width || claro.height !== lido.height) { claro.width = lido.width; claro.height = lido.height; }
    const c = claro.getContext('2d');
    c.filter = `blur(${(lido.width / 320).toFixed(1)}px)`;
    c.drawImage(lido, 0, 0);
    c.filter = 'none';
    // color-dodge com cinza k multiplica a imagem por 1 / (1 - k)
    const k = Math.round(255 * (1 - 1 / ganho));
    c.globalCompositeOperation = 'color-dodge';
    c.fillStyle = `rgb(${k}, ${k}, ${k})`;
    c.fillRect(0, 0, claro.width, claro.height);
    c.globalCompositeOperation = 'source-over';
    return claro;
  }

  /** Quarto escuro fica mais claro e lugar claro escurece um pouco, para o texto aparecer por cima. */
  medirLuz() {
    const mini = this.mini ??= Object.assign(document.createElement('canvas'), { width: 16, height: 9 });
    const c = mini.getContext('2d', { willReadFrequently: true });
    c.drawImage(this.quadroCam, 0, 0, 16, 9);
    const { data } = c.getImageData(0, 0, 16, 9);
    let soma = 0;
    for (let i = 0; i < data.length; i += 4) soma += data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
    this.brilho = soma / (data.length / 4);
    this.aplicarLuz();
  }

  /** Acende o botão debaixo do dedo, até `folga` px fora da borda, e o devolve. */
  botaoEm(botoes, ponto, folga) {
    const palco = this.palco.getBoundingClientRect();
    const caixas = botoes.map((b) => {
      const r = b.getBoundingClientRect();
      return { x: r.x - palco.x, y: r.y - palco.y, w: r.width, h: r.height };
    });
    const alvo = ponto ? botoes[botaoPerto(caixas, ponto, folga)] || null : null;
    botoes.forEach((b) => b.classList.toggle('is-escolhido', b === alvo));
    return alvo;
  }

  /** O que está debaixo do dedo em cada tela; null quando não há nada para escolher ali. */
  alvoDoDedo(ponto) {
    if (!this.ajustes.hidden) return this.botaoEm([...this.ajustes.querySelectorAll('button')], ponto, 8);
    if (this.esteira.cobrindo) return this.botaoEm(this.esteira.botoes, ponto, 12);
    if (this.pergunta?.item) return this.botaoEm([el('gestos-sim-btn'), el('gestos-nao-btn')], ponto, 30);
    if (this.esteira.vista === 'notas' && !this.pergunta) {
      const faixa = this.botaoEm([this.esteira.faixa], ponto, 1);
      if (faixa) { if (this.tela === 'roda') this.apontar(null); return faixa; }
    }
    if (this.tela === 'roda' && this.pergunta) return this.botaoEm([this.resposta], ponto, 1);
    if (this.tela === 'roda') { this.apontar(ponto); return this.alvos[this.escolhido] || null; }
    if (this.tela === 'aviso') return this.botaoEm([...this.aviso.querySelectorAll('button')], ponto, 30);
    return this.tela === 'lendo' ? this.botaoEm([this.lerBtn, el('gestos-voltar-btn')], ponto, 12) : null;
  }

  /** Dedos juntos seguram a página: ela acompanha a base da mão. */
  arrastar(y) {
    const pagina = !this.ajustes.hidden ? this.ajustes : this.esteira.cobrindo || this.pergunta?.item ? null
      : this.tela === 'roda' && !this.pergunta ? this.lista : this.tela === 'lendo' ? this.nota : null;
    if (y === null || !pagina) { this.arrasto = null; return; }
    if (this.arrasto?.pagina !== pagina) this.arrasto = { pagina, y, rolagem: pagina.scrollTop };
    pagina.scrollTop = this.arrasto.rolagem + (this.arrasto.y - y) * FORCA_DO_ARRASTO;
    this.sossegoAte = performance.now() + SOSSEGO_DEPOIS_DE_ARRASTAR;
  }

  verMao(lidos, agora) {
    const pontos = this.maoFirme.passo(lidos, agora);
    const video = { w: this.video.videoWidth, h: this.video.videoHeight };
    const tela = { w: this.canvas.clientWidth, h: this.canvas.clientHeight };
    const lendo = this.tela === 'lendo' && !this.pergunta?.item && this.ajustes.hidden;
    const { ponto, apoio, gesto, pausou } = this.gesto.passo(pontos && lerMao(pontos, video.w / video.h), agora, lendo ? MAO_ABERTA_MS : Infinity);
    const estado = pontos ? 'vendo' : 'procurando';
    const recado = pontos ? 'Vendo sua mão' : this.esteira.correndo && this.esteira.corpo ? 'Vendo seu corpo' : this.brilho < ESCURO ? 'Pouca luz: aproxime a mão' : 'Mostre sua mão';
    if (estado !== this.webcam || recado !== this.recado) this.chip(estado, this.recado = recado);
    if (!this.ajustes.hidden) this.medirAcerto(!!pontos, agora);

    this.contagem.ver(gesto, ponto, agora);
    const livre = !this.app.vaultDrawer.classList.contains('open');
    const cursor = ponto && naTela(ponto, video, tela);
    // Só o indicador esticado escolhe: mão aberta, relaxada ou em pinça não marca nem conta
    const alvo = this.alvoDoDedo(livre && this.contagem.apontando(agora) ? cursor : null);
    const { progresso, clicou } = this.contagem.contar(alvo);
    const pinca = gesto === 'pinca';
    // Uma piscada da câmera no meio do arrasto não solta a página
    if (pinca) this.pincouEm = agora;
    if (livre && pinca) this.arrastar(naTela(apoio, video, tela).y);
    else if (pontos || agora - (this.pincouEm || 0) > 300) this.arrastar(null);
    this.desenharMao(pontos, video, tela, cursor, pinca, progresso);

    if (clicou) {
      alvo.classList.remove('is-escolhido');
      if (alvo === this.resposta) this.fecharResposta(); else alvo.click();
    } else if (pausou && livre && this.leitura?.comecou) this.alternarLeitura();
  }

  desenharMao(pontos, video, tela, cursor, juntos, progresso) {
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
    c.globalAlpha = this.tela === 'lendo' ? 0.4 : 1; // por cima do texto, mais apagada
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
    // Cursor: círculo aberto apontando, cheio com os dedos juntos; o vermelho dá a volta em 1 segundo
    c.globalAlpha = 1;
    c.beginPath();
    c.arc(cursor.x, cursor.y, juntos ? 14 : 22, 0, Math.PI * 2);
    c.strokeStyle = 'rgba(6, 9, 17, .7)';
    c.lineWidth = 7;
    c.stroke();
    c.strokeStyle = '#fff';
    c.lineWidth = 3;
    c.stroke();
    if (juntos) { c.fillStyle = '#ef4444'; c.fill(); }
    if (!progresso) return;
    const volta = (cor, largura, ate) => {
      c.beginPath();
      c.arc(cursor.x, cursor.y, 32, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ate);
      c.strokeStyle = cor;
      c.lineWidth = largura;
      c.stroke();
    };
    volta('rgba(6, 9, 17, .8)', 14, 1);
    volta('#ff4d4d', 8, progresso);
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
      const livre = this.tela === 'roda' && !['inicio', 'resumo'].includes(this.esteira.vista) && this.nivel && !this.falandoResposta && !this.falaCurta && (!this.pergunta || this.pergunta.item);
      const item = livre ? nomeSozinho(this.nivel.itens, frase) : null;
      if (item) { this.esteira.abrirNotas(); this.abrirFalado(item, frase); }
      return;
    }
    this.chamadoAte = 0;
    const { acao } = comando;
    if (acao === 'sair') { this.aoSair(); return; }
    if (acao === 'comecar') { if (this.esteira.vista === 'inicio') this.esteira.comecar(); return; }
    if (acao === 'terminar') { this.esteira.terminar(); return; }
    if (['inicio', 'resumo'].includes(this.esteira.vista)) return; // sem notas na tela
    if (acao === 'manual') { this.esteira.abrirNotas(); this.abrirManual(); return; }
    if (!this.nivel || !['roda', 'lendo'].includes(this.tela)) return;
    this.esteira.abrirNotas();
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
      if (item) this.abrirFalado(item, comando.alvo, comando.ler);
      else this.naoAchei(comando.alvo);
    } else if (acao === 'voltar') { if (!respondendo) this.voltar(); }
    else if (acao === 'mais' && this.tela === 'roda') this.lista.scrollBy({ top: this.lista.clientHeight, behavior: 'smooth' });
    else if (this.tela !== 'lendo') return;
    else if (acao === 'pausar') this.pausar();
    else if (acao === 'continuar' && l.pausada) this.falar(l);
    else if (acao === 'pular') this.irPara(1);
    else if (acao === 'repetir') this.irPara(0);
    else if (acao === 'proxima') this.notaVizinha(1);
    else if (acao === 'anterior') this.notaVizinha(-1);
  }

  acharItem(nome, opcoes) {
    return acharPeloNome(this.tela === 'roda' ? this.nivel.itens : [], [...this.notas, ...Object.keys(MANUAL)], nome, opcoes);
  }

  naoAchei(nome) {
    el('gestos-dica-voz').textContent = `Não achei “${nome}” nas pastas liberadas.`;
    if (this.tela === 'roda') this.dizer('Não achei essa nota.');
  }

  /** Pasta abre na hora e o Atom conta o que tem nela; nota ele confirma antes, porque pode ter ouvido errado. */
  abrirFalado(item, dito, ler = false) {
    if (item.tipo === 'nota') { this.confirmar(item, dito, { ler }); return; }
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
  async confirmar(item, dito, { fora = [], ler = false } = {}) {
    this.fecharResposta();
    this.segurar();
    clearTimeout(this.fimDaEscuta);
    const leitura = this.tela === 'lendo' ? this.leitura : null;
    const pergunta = this.pergunta = { item, dito, fora, ler, leitura };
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
    const { item, dito, fora, ler } = this.pergunta || {};
    if (!item) return;
    if (sim) {
      this.fecharResposta();
      this.pararLeitura();
      this.abrir(item, ler);
      return;
    }
    // "Não, é a Busca semântica" ou a próxima nota parecida com o que foi dito
    const recusadas = [...fora, item.caminho];
    const nome = outra || dito;
    const proxima = this.acharItem(nome, { fora: recusadas, tipo: outra ? '' : 'nota' });
    if (proxima?.tipo === 'nota') this.confirmar(proxima, nome, { fora: recusadas, ler });
    else if (proxima) this.abrirFalado(proxima, nome);
    else if (this.desistir()) return;
    else { this.escutar(); this.dizer('Qual nota, então?'); }
  }

  /** Fecha a pergunta; se havia uma nota sendo lida, volta para ela. */
  desistir() {
    const { leitura } = this.pergunta || {};
    this.fecharResposta();
    if (!leitura || leitura !== this.leitura) return false;
    if (!leitura.retomar) return false;
    this.falar(leitura);
    return true;
  }

  // ---------- PERGUNTAS ----------
  /** Disse só "Atom": para de ler e presta atenção na próxima frase. */
  escutar() {
    this.fecharResposta();
    this.segurar();
    this.chamadoAte = performance.now() + ESPERA_DEPOIS_DO_NOME;
    el('gestos-dica').textContent = 'Pode falar.';
    el('gestos-dica-voz').textContent = 'Estou ouvindo você.';
    this.app.audio.playToolBeep();
    clearTimeout(this.fimDaEscuta);
    this.fimDaEscuta = setTimeout(() => {
      this.dicas();
      if (this.leitura?.retomar && !this.pergunta) this.falar(this.leitura);
    }, ESPERA_DEPOIS_DO_NOME);
  }

  async perguntar(texto) {
    const { app } = this;
    if (app.isGenerating) return;
    this.fecharResposta();
    this.segurar();
    clearTimeout(this.fimDaEscuta);
    const leitura = this.tela === 'lendo' ? this.leitura : null;
    const pronto = leitura && this.textoPronto(leitura.caminho);
    const pergunta = this.pergunta = { leitura };
    const valendo = () => this.pergunta === pergunta;
    const [quem, corpo] = this.resposta.children;
    quem.textContent = texto;
    corpo.textContent = 'Pensando…';
    this.palco.classList.add('com-resposta');
    this.dicas();
    app.chatInput.value = texto;
    let respondeu = false;
    await app.handleUserSubmit({
      nota: pronto ? null : leitura?.caminho,
      instrucao: pronto ? `${INSTRUCAO}\n\nNota aberta:\n${pronto}` : INSTRUCAO,
      aoReceber: (parcial) => { if (valendo()) corpo.textContent = limparMarcas(parcial); },
      aoResponder: async (final, aviso) => {
        if (respondeu || !valendo()) return;
        respondeu = true;
        const dita = limparMarcas(final) || aviso || 'Não consegui responder agora.';
        corpo.textContent = dita;
        this.falandoResposta = dita;
        await app.vault.speakBlock(limparFala(dita), valendo);
        if (!valendo()) return;
        this.falandoResposta = '';
        // Estava lendo uma nota: volta de onde parou, com um tempo para outra pergunta
        if (leitura?.retomar && leitura === this.leitura) {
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
    this.app.pararResposta();
    this.app.audio.stopSpeaking();
    this.palco.classList.remove('com-resposta', 'com-confirmacao');
    this.dicas();
  }
}

/** A resposta aparece grande e é falada: sobra só o texto. */
function limparMarcas(texto) {
  return String(texto || '').replace(/```[\s\S]*?(```|$)/g, '').replace(/^\s*(#+|[-*]|\d+\.)\s+/gm, '').replace(/[*_`]+/g, '').trim();
}
