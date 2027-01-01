/**
 * APLICAÇÃO PRINCIPAL DO ATOM
 * Liga a tela, o Atom, a voz, os modelos e a conversa. As telas maiores têm arquivo próprio:
 * ajustes.js, focus-ui.js, gestos.js e vault.js.
 */

import { AtomCharacter } from './atom-char.js';
import { Conversas, Arquivos } from './conversas.js';
import { JarvisAudio } from './audio.js';
import { LIGACOES, custoDeDez } from './ligacoes.js';
import { JarvisAPI } from './api.js';
import { FocusController } from './focus-ui.js';
import { VaultController } from './vault.js';
import { ModosController } from './modos.js';
import { AjustesController } from './ajustes.js';
import { TOTAL, emMB } from './voz-atom.js';
import { Mensagens, botao, perguntarNaLinha } from './mensagens.js';
import { custoDe, dinheiro, gasto, soOFinal, valorDe } from './gasto.js';
import { avisoDaVoz, avisoDoErro, avisoDoMicrofone, fraseDoEstado } from './avisos.js';
import { SERVICOS, modeloInicial, nomeDoModelo, partesDoModelo, servico } from './modelos.js';
import { chaveDe, guardar, guardarChave, ler, tirarChave } from './preferencias.js';
import { comecoDoArquivo, dataPorExtenso, lerArquivo, quandoFoi } from './arquivo-texto.js';
import { celular, aoMudarDeTela, telaAcesa } from './tela.js';
import { escapar, linkSeguro, markdownSeguro } from './texto-seguro.js';

const el = (id) => document.getElementById(id);
/** Ícone próprio (sprite em index.html). */
const ic = (n) => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;

/** Celular não deixa site nenhum capturar a tela. */
const PODE_MOSTRAR_TELA = !!navigator.mediaDevices?.getDisplayMedia;
const SAUDACAO = `Oi! Sou o Atom, assistente do Rubens Mota. Posso pesquisar na web, buscar artigos no arXiv${PODE_MOSTRAR_TELA
  ? ', salvar arquivos Markdown e, se você deixar, enxergar a sua tela' : ' e salvar arquivos Markdown'}. Como posso ajudar?`;
const BAIXANDO_A_VOZ = 'Estou baixando a minha voz. Quando acabar, já falo com ela.';
const ESPERAS = [5, 10, 20, 30]; // segundos entre uma tentativa e outra de achar os modelos
/** Teclas de atalho não valem enquanto a pessoa está em um destes. */
const ESCREVENDO = 'input:not([type="checkbox"], [type="range"]), textarea, select, [contenteditable="true"]';
const CONTROLES = 'button, a, summary, input[type="checkbox"], input[type="range"]';

class JarvisApp {
  constructor() {
    this.messages = [];
    this.currentModel = '';
    this.isGenerating = false;
    this.resposta = null; // a que está chegando agora: { balao, texto, ouvinte, controle }
    this.falhou = null;   // a última que deu errado, para o "Tentar de novo"
    this.ferramenta = ''; // o que o Atom está fazendo ("Pesquisando na internet")
    this.pollTelemetryTimer = null;
    this.isWeb = document.documentElement.dataset.ambiente !== 'local';

    // Modelos e chaves
    this.localModels = [];
    this.apiModels = [];
    this.liveModels = {};       // o que cada chave libera: { google: [...] }
    this.recomendados = {};     // o modelo indicado para conversar em cada serviço
    this.problemas = {};        // serviço que não respondeu a lista: { groq: { code } }
    this.chavesDoServidor = []; // serviços com chave no .env ou no painel de quem hospeda
    this.limitePorHora = 0;     // de quem usa a chave do site
    this.ollamaAberto = false;
    this.preparando = true;     // ainda procurando os modelos pela primeira vez
    this.tentativas = 0;

    // Estado da Visão de Tela Multimodal
    this.screenStream = null;
    this.screenVideo = null;
    this.isScreenSharing = false;

    // Personagem do A.T.O.M. (rosto padrão + corpo trocável)
    this.reactor = new AtomCharacter('atom-char');
    this.reactor.aoMudarRosto = () => this.pintarEstado();

    // Inicializar Sistema de Áudio
    this.audio = new JarvisAudio(
      (speechText) => this.handleSpeechInput(speechText),
      (state) => {
        this.reactor.setState(state);
        this.pintarBotoes();
      }
    );

    // Inicializar Elementos de UI
    this.bindDOMElements();
    this.mensagens = new Mensagens(el('chat-messages'));
    this.setupConversaMode();
    this.ajustes = new AjustesController(this);
    gasto.aoMudar = () => { this.pintarGasto(); this.conferirLimite(); };
    this.audio.podeTranscrever = () => !this.hasKeyFor('google') || !this.pararNoLimite();
    this.setupEventListeners();
    this.setupKeyboardShortcuts();
    this.setupLive();
    this.setupVestiario();
    this.setupConversations();
    this.focus = new FocusController(this);
    this.vault = new VaultController(this);
    this.modos = new ModosController(this);
    this.pintarBotoes();

    // Inicialização do Sistema
    this.bootSystem();
    this.focus.retomarSessao();
  }

  bindDOMElements() {
    this.cpuVal = el('cpu-val');
    this.cpuBar = el('cpu-bar');
    this.cpuSubinfo = el('cpu-subinfo');
    this.cpuPcTotal = el('cpu-pc-total');
    this.ramVal = el('ram-val');
    this.ramBar = el('ram-bar');
    this.ramSubinfo = el('ram-subinfo');
    this.ramPcTotal = el('ram-pc-total');
    this.diskVal = el('disk-val');
    this.diskBar = el('disk-bar');
    this.diskSubinfo = el('disk-subinfo');
    this.ollamaStatus = el('ollama-status');
    this.ollamaSubinfo = el('ollama-subinfo');
    this.engineModelTag = el('engine-model-tag');
    this.terminalOutput = el('terminal-output');

    this.chatInput = el('chat-input');
    this.micBtn = el('mic-toggle-btn');
    this.composerMicBtn = el('composer-mic-btn');

    this.researchesDrawer = el('researches-drawer');
    this.vaultDrawer = el('vault-drawer');
    this.focusDrawer = el('focus-drawer');
    this.researchesList = el('researches-list');
    this.leitura = el('dossier-modal');
    this.menuMais = el('mobile-menu-sheet');
    this.vestiario = el('wardrobe-pop');
  }

  setupEventListeners() {
    // Botões que fazem a mesma coisa em lugares diferentes (topo, menu Mais, avisos): um ouvinte só
    document.addEventListener('click', (e) => {
      const alvo = e.target.closest('[data-acao]');
      if (alvo) this.agir(alvo.dataset.acao);
    });
    el('toggle-researches-btn').addEventListener('click', () => this.toggleDrawer('researches-drawer'));
    el('toggle-settings-btn').addEventListener('click', () => this.agir('ajustes'));
    el('live-toggle-btn').addEventListener('click', () => this.toggleLive());
    el('screen-share-btn').addEventListener('click', () => this.toggleScreenShare());
    el('stop-screen-share-btn').addEventListener('click', () => this.stopScreenShare());
    el('screen-pip-btn').addEventListener('click', () => this.floatScreenPreview());
    el('tts-toggle-btn').addEventListener('click', () => this.ligarVoz(!this.audio.ttsEnabled));
    el('quadro-escrever').addEventListener('click', () => { this.fecharQuadro(); this.chatInput.focus(); });

    // iPhone/Android: sair do navegador suspende a página e a captura de tela
    // pausa ou encerra (limite do sistema, não do site). Ao voltar, retoma se
    // a faixa ainda viver; se tiver encerrado, deixa o botão pronto p/ reconectar.
    document.addEventListener('visibilitychange', () => {
      if (!this.isScreenSharing) return;
      if (document.hidden) {
        this.screenHiddenAt = Date.now();
      } else {
        const track = this.screenStream?.getVideoTracks?.()[0];
        if (track && track.readyState === 'live') {
          this.screenVideo?.play().catch(() => {});
          el('screen-live-preview').play().catch(() => {});
          this.logTerminal('[VISÃO DE TELA]: Voltou ao navegador; captura retomada.', 'sys');
        }
      }
    });

    // Caixa de mensagem
    el('send-btn').addEventListener('click', () => this.enviar());
    this.chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        this.enviar();
      }
    });
    this.chatInput.addEventListener('input', () => this.ajustarCaixa());

    // Botões de falar (o grande, embaixo do Atom, e o do campo de mensagem) funcionam igual.
    // Toque: ouve e para sozinho quando você se cala. Segurar: ouve enquanto estiver apertado.
    // Com o Atom falando ou respondendo, o botão vira "Parar".
    [this.micBtn, this.composerMicBtn].forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        e.preventDefault();
        if (!this.audio.isListening && this.atomBusy()) { this.interruptJarvis(); return; }
        try { btn.setPointerCapture(e.pointerId); } catch (err) {}
        this.talkPress();
      });
      const release = () => this.talkRelease();
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      // Enter ou Espaço com o botão selecionado: o toque do teclado não passa pelos eventos de cima
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        if (e.detail > 0) return;
        if (!this.audio.isListening && this.atomBusy()) { this.interruptJarvis(); return; }
        this.talkPress();
        this.pressAt = Date.now();
        this.talkRelease();
      });
    });
    this.audio.onMouth = (v) => this.reactor.setAudioLevel(v);
    this.audio.onOuvindo = (texto) => this.escreverNaCaixa(texto);
    this.audio.onLegenda = (texto) => this.mostrarFala(texto, this.audio.isListening ? ['Cancelar', () => this.interruptJarvis()] : null);
    this.audio.onMicError = (nome) => this.mostrarQuadroDoMicrofone(nome, () => this.stopAndListen());

    // Comandos Rápidos
    document.querySelectorAll('.quick-cmd-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (this.isGenerating) return;
        this.ajustes.fechar();
        this.escreverNaCaixa(btn.dataset.prompt);
        this.handleUserSubmit();
      });
    });

    el('clear-term-btn').addEventListener('click', () => {
      this.terminalOutput.innerHTML = '<div class="log-line sys">[SISTEMA] Terminal limpo.</div>';
    });

    // Gavetas
    document.querySelectorAll('.close-drawer-btn[data-drawer], [data-fechar-gaveta]').forEach((btn) => {
      btn.addEventListener('click', () => {
        el(btn.dataset.drawer || btn.dataset.fecharGaveta).classList.remove('open');
        this.gavetasMudaram();
      });
    });
    // Clicar fora do painel do Modo Foco não fecha: o véu só bloqueia
    // o clique. Quem fecha é o X (ou o botão que abriu o painel).
    el('focus-drawer-scrim').addEventListener('click', (e) => e.stopPropagation());
    el('open-research-folder-btn').addEventListener('click', () => {
      JarvisAPI.openResearch();
      this.logTerminal('[SISTEMA]: Abrindo a pasta de arquivos no Windows...', 'cmd');
    });

    // Janela de leitura
    el('close-modal-btn').addEventListener('click', () => { this.fecharLeitura(); if (celular()) this.fecharGavetas(); });
    el('leitura-voltar').addEventListener('click', () => {
      this.fecharLeitura();
      if (!this.researchesDrawer.classList.contains('open')) this.toggleDrawer('researches-drawer');
    });
    this.leitura.addEventListener('click', (e) => { if (e.target === this.leitura && this.leituraPorCima) this.fecharLeitura(); });

    // Tocar fora fecha o menu Mais, o Vestiário e o Tema
    document.addEventListener('pointerdown', (e) => {
      if (!e.target.closest('#mobile-menu-sheet, [data-mobile-tab="mais"]')) this.alternarMenuMais(false);
      if (!e.target.closest('#wardrobe-pop, #wardrobe-btn, #mobile-menu-sheet')) this.alternarVestiario(false);
      if (!e.target.closest('#tema-pop, #tema-btn')) this.alternarTema(false);
      if (!e.target.closest('#balao-live, #live-toggle-btn, [data-acao="live"]')) this.fecharBalaoDoLive();
    });

    // Botão clicado com o mouse não fica selecionado: senão o Espaço apertaria ele de novo em vez de falar
    document.addEventListener('click', (e) => {
      if (e.detail > 0) setTimeout(() => { if (document.activeElement?.matches(CONTROLES)) document.activeElement.blur(); }, 0);
    });

    // Atom grande no topo do celular (menu Mais), lembrado no aparelho
    let grande = false;
    try { grande = localStorage.getItem('atom_mobile_grande') === '1'; } catch (e) {}
    document.documentElement.classList.toggle('atom-grande', grande);

    aoMudarDeTela(() => { this.pintarEstado(); this.alternarMenuMais(false); });
    window.addEventListener('offline', () => {
      this.pintarEstado();
      if (this.liveOn) this.live.drop({ provider: this.live.provider, code: 'sem_internet' });
    });
    window.addEventListener('online', () => {
      this.pintarEstado();
      // A lista de modelos não tinha chegado: sem isto a tela ficava sem modelo até recarregar
      if (!this.currentModel || Object.keys(this.problemas).length) this.loadModels();
    });
  }

  /** O que cada botão com data-acao faz. Os avisos de erro usam as mesmas ações. */
  agir(acao) {
    const semFecharMenu = ['voz', 'efeitos', 'conversa', 'atom-grande'];
    if (!semFecharMenu.includes(acao)) this.alternarMenuMais(false);
    const acoes = {
      modelo: () => this.ajustes.abrir(this.precisaDeChave() ? 'chaves' : 'modelo'),
      gasto: () => (this.ajustes.aberto && this.ajustes.pagina === 'gasto' ? this.ajustes.fechar() : this.ajustes.abrir('gasto')),
      chaves: () => this.ajustes.abrir('chaves'),
      aparencia: () => this.ajustes.abrir('aparencia'),
      ajustes: () => (this.ajustes.aberto ? this.ajustes.fechar() : this.ajustes.abrir()),
      historico: () => this.toggleHistory(),
      nova: () => this.novaConversa(),
      repetir: () => this.repetir(),
      live: () => this.toggleLive(),
      tela: () => this.toggleScreenShare(),
      'parar-tela': () => { this.stopScreenShare(); this.repetir(); },
      voz: () => this.ligarVoz(!this.audio.ttsEnabled),
      efeitos: () => this.ligarEfeitos(!this.audio.sfxEnabled),
      conversa: () => this.ligarConversa(!this.conversa),
      'atom-grande': () => this.alternarAtomGrande(),
      vestiario: () => this.alternarVestiario(true),
      vault: () => this.toggleDrawer('vault-drawer'),
      arquivos: () => this.toggleDrawer('researches-drawer')
    };
    acoes[acao]?.();
  }

  /* ==========================================================================
     TECLADO
     ========================================================================== */

  /** Espaço (falar), Esc e - (parar), + (parar e ouvir), L (Ao vivo), F (Foco), NumLock (microfone) */
  setupKeyboardShortcuts() {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { this.apertouEsc(e); return; }
      // No modo Gestos quem manda é a mão e a voz: nenhuma tecla da Conversa vale
      if (this.modos?.comAMao) return;

      if (e.code === 'NumLock' || e.key === 'NumLock') {
        e.preventDefault();
        if (this.liveOn) { this.liveBlockedNotice(); return; }
        this.audio.toggleListening();
        return;
      }
      if (e.code === 'NumpadSubtract') { e.preventDefault(); this.interruptJarvis(); return; }
      if (e.code === 'NumpadAdd') { e.preventDefault(); this.stopAndListen(); return; }

      const foco = document.activeElement;
      if (foco?.matches(ESCREVENDO) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'Space') {
        if (foco?.matches(CONTROLES)) return; // o Espaço aperta o botão selecionado
        e.preventDefault();
        if (!e.repeat && !this.liveOn) this.talkPress();
      } else if (e.key === '-' && this.atomBusy()) {
        e.preventDefault();
        this.interruptJarvis();
      } else if (e.key === '+') {
        e.preventDefault();
        this.stopAndListen();
      } else if (/^l$/i.test(e.key)) {
        e.preventDefault();
        this.toggleLive();
      } else if (/^f$/i.test(e.key)) {
        e.preventDefault();
        this.modos.alternar('foco');
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code !== 'Space' || !this.spaceDown) return;
      e.preventDefault();
      this.talkRelease();
    });
  }

  /** Esc fecha o que estiver aberto, uma coisa por vez. Sem nada aberto, para o Atom. */
  apertouEsc(e) {
    if (e.target.matches?.('input[type="search"]') && e.target.value) return; // limpa a busca
    if (this.fecharAJanelaDeCima()) { e.preventDefault(); return; }
    if (this.modos?.comAMao) return;
    e.preventDefault();
    if (this.liveOn) this.stopLive(); else this.interruptJarvis();
  }

  fecharAJanelaDeCima() {
    if (!el('balao-live').hidden) { this.fecharBalaoDoLive(); return true; }
    if (!this.leitura.classList.contains('hidden')) { this.fecharLeitura(); return true; }
    if (!this.vestiario.classList.contains('hidden')) { this.alternarVestiario(false); return true; }
    if (!el('tema-pop').classList.contains('hidden')) { this.alternarTema(false); return true; }
    if (!this.menuMais.classList.contains('hidden')) { this.alternarMenuMais(false); return true; }
    if (this.modos?.gestos.fecharAjustes()) return true;
    if (this.ajustes.aberto) {
      if (this.ajustes.pagina === 'inicio') this.ajustes.fechar(); else this.ajustes.voltar();
      return true;
    }
    if (this.focusDrawer.classList.contains('open') && this.focus.ajustes.voltar()) return true;
    const gaveta = [this.researchesDrawer, this.focusDrawer, this.vaultDrawer].find((d) => d.classList.contains('open'));
    if (gaveta) { gaveta.classList.remove('open'); this.gavetasMudaram(); return true; }
    if (!el('history-panel').classList.contains('hidden')) { this.toggleHistory(false); return true; }
    return false;
  }

  /* ==========================================================================
     O QUE A TELA DIZ: frase do estado, nome do modelo, botões e avisos
     ========================================================================== */

  /** Uma frase por vez embaixo do Atom, sempre a mais importante, e o modelo em uso. */
  pintarEstado() {
    if (!this.mensagens) return; // ainda montando
    const semChave = this.precisaDeChave();
    const primeiraVez = semChave && !this.messages.length;
    el('core-state-title').textContent = fraseDoEstado({
      rosto: this.reactor.face, ferramenta: this.ferramenta, semInternet: navigator.onLine === false,
      preparando: this.preparando, semChave, primeiraVez, celular: celular()
    });
    const espera = navigator.onLine === false ? 'Sem internet' : 'Preparando';
    const modelo = this.preparando && !this.currentModel ? espera : semChave ? 'Falta conectar uma chave' : this.nomeDoAtual() || 'Escolher modelo';
    document.querySelectorAll('[data-modelo-atual]').forEach((e) => { e.textContent = modelo; });
    // No Ao vivo quem responde é outro modelo: só o nome dele fica à vista (o da Conversa some, em tela.css)
    el('live-quem').hidden = !this.liveOn;
    if (this.liveOn) el('live-quem-nome').textContent = this.live.model ? nomeDoModelo(`api:${this.live.provider}:${this.live.model}`) : this.quem.nome;
    this.pintarGasto();
    document.body.classList.toggle('sem-chave', semChave);
    document.body.classList.toggle('primeira-vez', primeiraVez);
    el('boas-vindas').hidden = !primeiraVez;
    el('palco-ajuda').hidden = !primeiraVez;
    el('conversa-titulo').textContent = primeiraVez ? 'Bem-vindo' : Conversas.get(this.conversationId)?.title || 'Conversa nova';
  }

  /** Sempre à vista, em todos os modos: o modelo em uso e quanto já foi gasto hoje. */
  pintarGasto() {
    const mostrar = !!this.currentModel && !this.precisaDeChave();
    document.body.classList.toggle('com-gasto', mostrar);
    if (!mostrar) return;
    const valor = valorDe(gasto.resumo().hoje);
    document.querySelectorAll('[data-gasto-hoje]').forEach((e) => { e.textContent = valor; });
    document.querySelectorAll('.gasto-agora').forEach((e) => { e.hidden = !this.liveOn; });
    if (this.liveOn) document.querySelectorAll('[data-gasto-agora]').forEach((e) => { e.textContent = valorDe(this.ligacao); });
    if (this.ajustes.aberto) this.ajustes.pintar();
  }

  /* ---------- limite de gasto por dia ---------- */

  /** O modelo da Conversa é cobrado? O do PC, o grátis e o que não informa o preço não entram no limite. */
  modeloPago() {
    const { servico: de } = partesDoModelo(this.currentModel);
    if (!de || de === 'custom') return false;
    const modelo = (this.liveModels[de] || []).find((m) => m.id === this.currentModel);
    return !modelo || !!(modelo.preco && (modelo.preco.entrada || modelo.preco.saida));
  }

  /** Antes de tudo o que é cobrado: no limite, mostra o balão e devolve true. `retomar` = o que fazer se a pessoa continuar. */
  pararNoLimite(retomar = null) {
    if (!gasto.parado()) return false;
    this.abrirBalaoDoLimite(retomar);
    return true;
  }

  /** O gasto mudou: se acabou de chegar ao limite, avisa uma vez e, no Ao vivo, desliga quando ele terminar a frase. */
  conferirLimite() {
    if (!gasto.parado()) { this.avisouLimite = false; return; }
    if (this.liveOn) {
      const { live } = this;
      // Espera o resto do recado que trouxe a conta: ele pode ter o fim da frase
      if (!live.playing) setTimeout(() => { if (this.liveOn && live === this.live && !live.playing && gasto.parado()) this.desligarNoLimite(); });
      return;
    }
    if (this.avisouLimite || this.ajustes.aberto) return;
    this.abrirBalaoDoLimite();
  }

  desligarNoLimite() {
    this.live.fecharVez();
    this.stopLive();
    this.abrirBalaoDoLimite(() => this.startLive(), true);
  }

  abrirBalaoDoLimite(retomar = null, eraAoVivo = false) {
    this.avisouLimite = true;
    this.abrirBalao('gasto', {
      titulo: 'Você chegou ao limite de hoje',
      texto: `Já foram ${valorDe(gasto.resumo().hoje)}${eraAoVivo ? ', então desliguei o Ao vivo' : ''}. Só volto a gastar se você quiser. Se continuar, aviso de novo em ${dinheiro(gasto.proximoAviso)}.`,
      botao: 'Continuar mesmo assim',
      acao: () => { gasto.liberarMais(); retomar?.(); }
    });
  }

  /** Falar vira Enviar enquanto ouve e Parar enquanto o Atom responde ou fala. */
  pintarBotoes() {
    if (!this.mensagens) return;
    const aoVivo = !!this.liveOn;
    const ouvindo = this.audio.isListening;
    const ocupado = !ouvindo && this.atomBusy();
    const [rotulo, icone, dica] = ouvindo ? ['Enviar', 'enviar', 'Enviar o que você falou']
      : ocupado ? ['Parar', 'parar', 'Parar o Atom']
        : ['Falar', 'microfone', 'Toque para falar ou segure para falar (Espaço faz o mesmo)'];
    el('mic-btn-label').textContent = rotulo;
    el('mic-btn-icon').setAttribute('href', `#i-${icone}`);
    el('composer-mic-icon').setAttribute('href', `#i-${ocupado ? 'parar' : 'microfone'}`);
    [this.micBtn, this.composerMicBtn].forEach((b) => {
      b.classList.toggle('is-ouvindo', ouvindo);
      b.title = dica;
      b.setAttribute('aria-label', rotulo);
      b.disabled = aoVivo; // no Ao vivo o microfone já está aberto
    });
    // Pedido de comando de antes: só dá para responder quando o Atom termina o que está fazendo
    document.querySelectorAll('.is-permissao .msg-botoes button').forEach((b) => { b.disabled = this.isGenerating; });

    el('live-toggle-btn').setAttribute('aria-pressed', String(aoVivo));
    el('live-btn-label').textContent = aoVivo ? 'Encerrar' : 'Ao vivo';
    document.querySelectorAll('.palco-atalhos [data-acao="live"] span').forEach((s) => { s.textContent = aoVivo ? 'Encerrar' : 'Ao vivo'; });
    el('screen-share-btn').setAttribute('aria-pressed', String(this.isScreenSharing));
    el('screen-btn-label').textContent = this.isScreenSharing ? 'Parar de mostrar' : 'Mostrar a tela';
    el('tts-toggle-btn').setAttribute('aria-pressed', String(this.audio.ttsEnabled));
    el('tts-label').textContent = this.audio.ttsEnabled ? 'Voz ligada' : 'Voz desligada';

    const ligados = {
      conversa: this.conversa, tela: this.isScreenSharing, live: aoVivo, voz: this.audio.ttsEnabled,
      efeitos: this.audio.sfxEnabled, 'atom-grande': document.documentElement.classList.contains('atom-grande')
    };
    document.querySelectorAll('[data-acao] > [data-estado]').forEach((e) => { e.textContent = ligados[e.dataset.estado] ? 'ligado' : 'desligado'; });
    if (!LIGACOES.some((l) => this.podeLigar(l))) document.querySelector('[data-acao] > [data-estado="live"]').textContent = 'pede chave do Google';
  }

  /** A linha embaixo do Atom: o que o microfone ouviu ou um aviso curto com um botão. null esconde. */
  mostrarFala(texto, botao = null) {
    const [rotulo, acao] = botao || [];
    const b = el('fala-botao');
    el('speech-banner').classList.toggle('hidden', !texto);
    el('speech-transcript').textContent = texto || '';
    b.hidden = !texto || !rotulo;
    b.textContent = rotulo || '';
    b.onclick = acao ? () => { this.mostrarFala(null); acao(); } : null;
  }

  /** O navegador não deixou usar o microfone: explica no lugar das mensagens, com o que fazer. */
  mostrarQuadroDoMicrofone(nome, tentar) {
    const { titulo, texto, tentar: rotulo } = avisoDoMicrofone(nome, { celular: celular() });
    this.conversaPaused = true;
    this.quadroAtom ??= new AtomCharacter('quadro-atom');
    this.quadroAtom.bodyId = this.reactor.bodyId;
    this.quadroAtom.renderBody();
    this.quadroAtom.show('confuso');
    this.reactor.flash('confuso', 2500);
    el('quadro-titulo').textContent = titulo;
    el('quadro-texto').textContent = texto;
    el('quadro-tentar').textContent = rotulo;
    el('quadro-tentar').onclick = () => { this.fecharQuadro(); tentar(); };
    el('quadro').hidden = false;
    this.ajustes.fechar();
    this.toggleHistory(false);
  }

  fecharQuadro() { el('quadro').hidden = true; }

  /** Erro com nome vira frase curta e botões. Sabe se a chave é da pessoa, do site ou do .env. */
  avisoDe(erro) {
    const provider = erro.provider || partesDoModelo(this.currentModel).servico;
    const doServidor = !!provider && !chaveDe(provider) && this.chavesDoServidor.includes(provider);
    return avisoDoErro({ ...erro, provider }, { chaveDoServidor: doServidor, web: this.isWeb });
  }

  logTerminal(text, type = 'out') {
    const line = document.createElement('div');
    line.className = `log-line ${type}`;
    line.innerText = text;
    this.terminalOutput.appendChild(line);
    while (this.terminalOutput.children.length > 300) this.terminalOutput.firstChild.remove();
    this.terminalOutput.scrollTop = this.terminalOutput.scrollHeight;
  }

  /* ---------- escolhas que valem na hora e ficam lembradas ---------- */

  ligarVoz(sim) {
    this.audio.ttsEnabled = sim;
    guardar('voz_ligada', sim);
    if (!sim) this.audio.stopSpeaking();
    this.cuidarDaVoz();
    this.pintarBotoes();
    this.ajustes.pintar();
  }

  ligarEfeitos(sim) {
    this.audio.sfxEnabled = sim;
    guardar('efeitos', sim);
    this.pintarBotoes();
    this.ajustes.pintar();
  }

  alternarAtomGrande() {
    const grande = document.documentElement.classList.toggle('atom-grande');
    try { localStorage.setItem('atom_mobile_grande', grande ? '1' : '0'); } catch (e) {}
    this.pintarBotoes();
  }

  /* ==========================================================================
     GAVETAS, MENU MAIS E VESTIÁRIO
     ========================================================================== */

  toggleDrawer(id) {
    const drawer = el(id);
    const abrir = !drawer.classList.contains('open');
    this.fecharGavetas();
    if (abrir) {
      drawer.classList.add('open');
      if (id === 'focus-drawer') this.focus.ajustes.abrir();
      if (id === 'researches-drawer') this.loadResearches();
      if (id === 'vault-drawer') this.vault.show();
    }
    this.gavetasMudaram();
    this.audio.playToolBeep();
  }

  fecharGavetas() {
    this.toggleHistory(false);
    this.ajustes.fechar();
    this.alternarVestiario(false);
    [this.researchesDrawer, this.focusDrawer, this.vaultDrawer].forEach((d) => d.classList.remove('open'));
    this.gavetasMudaram();
  }

  /** Alguma gaveta abriu ou fechou: marca o botão dela e avisa o Foco. */
  gavetasMudaram() {
    this.syncFocusDrawerScrim();
    document.querySelectorAll('[data-gaveta]').forEach((b) => {
      const aberta = el(b.dataset.gaveta).classList.contains('open');
      b.classList.toggle('is-ativo', aberta);
      b.setAttribute('aria-expanded', String(aberta));
    });
    this.focus?.onDrawerVisibilityChange();
  }

  syncFocusDrawerScrim() {
    el('focus-drawer-scrim').classList.toggle('hidden', !this.focusDrawer.classList.contains('open'));
  }

  alternarMenuMais(abrir = this.menuMais.classList.contains('hidden')) {
    this.menuMais.classList.toggle('hidden', !abrir);
  }

  /** Tema: claro, escuro e cores, sem sair da conversa. Quem pinta e guarda é ajustes.js. */
  alternarTema(abrir = el('tema-pop').classList.contains('hidden')) {
    el('tema-pop').classList.toggle('hidden', !abrir);
    el('tema-btn').setAttribute('aria-expanded', String(abrir));
    el('tema-btn').classList.toggle('is-ativo', abrir);
  }

  /** Vestiário: corpo do Atom, separado do tema do site. */
  setupVestiario() {
    el('wardrobe-btn').addEventListener('click', () => this.alternarVestiario());
    el('balao-live-fechar').addEventListener('click', () => this.fecharBalaoDoLive());
    el('balao-live-chave').addEventListener('click', () => { this.fecharBalaoDoLive(); this.acaoDoBalao(); });
    window.addEventListener('resize', () => this.posicionarBalaoDoLive());
    el('tema-btn').addEventListener('click', () => this.alternarTema());
    el('tema-fechar').addEventListener('click', () => this.alternarTema(false));
    el('wardrobe-close').addEventListener('click', () => this.alternarVestiario(false));
    this.guardarSkinOffline();
  }

  alternarVestiario(abrir = this.vestiario.classList.contains('hidden')) {
    if (abrir) this.montarVestiario();
    this.vestiario.classList.toggle('hidden', !abrir);
    el('wardrobe-btn').setAttribute('aria-expanded', String(abrir));
    el('wardrobe-btn').classList.toggle('is-ativo', abrir);
  }

  /** Os cartões só são montados quando a pessoa abre: são 42 imagens que quase ninguém precisa baixar ao entrar. */
  montarVestiario() {
    const grid = el('body-grid');
    if (grid.children.length) return;
    const marcar = () => grid.querySelectorAll('.atom-body-card').forEach((c) => {
      c.classList.toggle('active', c.dataset.body === this.reactor.bodyId);
    });
    AtomCharacter.bodyCategories.forEach(([cat, label]) => {
      const list = AtomCharacter.bodies.filter((b) => b.cat === cat);
      if (!list.length) return;
      grid.insertAdjacentHTML('beforeend', `<div class="atom-body-cat">${label} · ${list.length}</div>`);
      list.forEach((b) => {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'atom-body-card';
        card.dataset.body = b.id;
        card.innerHTML = `<span class="atom-body-mini"><span class="atom-char s-parado"><span class="ch">${b.html}</span></span></span><span class="atom-body-name">${b.name}</span>`;
        card.addEventListener('click', () => { this.reactor.setBody(b.id); marcar(); this.guardarSkinOffline(); });
        grid.appendChild(card);
      });
    });
    marcar();
  }

  /** Pede de novo a imagem da skin em uso já com o cache offline ligado: sem internet ela não vira imagem quebrada. */
  guardarSkinOffline() {
    navigator.serviceWorker?.ready.then(() => {
      this.reactor.el.querySelectorAll('img').forEach((img) => fetch(img.currentSrc || img.src).catch(() => {}));
    });
  }

  /* ==========================================================================
     MOSTRAR A TELA (VISÃO MULTIMODAL)
     ========================================================================== */

  async toggleScreenShare() {
    if (this.isScreenSharing) this.stopScreenShare();
    else await this.startScreenShare();
  }

  async startScreenShare() {
    if (!PODE_MOSTRAR_TELA) return;
    try {
      this.screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          cursor: 'always',
          frameRate: { ideal: 5, max: 15 }
        },
        audio: false
      });

      this.screenVideo = document.createElement('video');
      this.screenVideo.autoplay = true;
      this.screenVideo.playsInline = true;
      this.screenVideo.muted = true;
      this.screenVideo.srcObject = this.screenStream;
      await this.screenVideo.play();

      this.isScreenSharing = true;
      this.reactor.setSeeing(true);
      el('screen-preview-badge').classList.remove('hidden');
      const livePreview = el('screen-live-preview');
      livePreview.srcObject = this.screenStream;
      livePreview.play().catch(() => {});
      livePreview.onclick = () => livePreview.classList.toggle('expanded');

      // Detectar quando o usuário encerra o compartilhamento pela barra do SO/navegador
      const track = this.screenStream.getVideoTracks()[0];
      if (track) {
        track.onended = () => {
          const wasHidden = !!this.screenHiddenAt;
          this.screenHiddenAt = null;
          this.stopScreenShare();
          if (wasHidden) this.mostrarFala('Parei de ver a sua tela quando você saiu do navegador.', ['Mostrar de novo', () => this.startScreenShare()]);
        };
      }

      telaAcesa('tela', true);
      this.pintarBotoes();
      this.audio.playToolBeep();
      this.logTerminal('[VISÃO DE TELA]: Transmissão iniciada. O Atom agora enxerga a tela.', 'sys');
    } catch (err) {
      console.warn('Compartilhamento de tela cancelado ou negado:', err);
      this.stopScreenShare();
    }
  }

  async floatScreenPreview() {
    const livePreview = el('screen-live-preview');
    try {
      if (livePreview.requestPictureInPicture) await livePreview.requestPictureInPicture();
      else if (livePreview.webkitSetPresentationMode) livePreview.webkitSetPresentationMode('picture-in-picture');
      else throw new Error('sem janela flutuante');
    } catch (e) {
      this.mostrarFala('Este navegador não deixa soltar a janela. Mantenha esta página aberta.');
      setTimeout(() => this.mostrarFala(null), 4000);
    }
  }

  stopScreenShare() {
    telaAcesa('tela', false);
    this.screenStream?.getTracks().forEach((track) => track.stop());
    this.screenStream = null;
    if (this.screenVideo) this.screenVideo.srcObject = null;
    this.screenVideo = null;
    const estava = this.isScreenSharing;
    this.isScreenSharing = false;
    this.reactor.setSeeing(false);

    el('screen-preview-badge').classList.add('hidden');
    const livePreview = el('screen-live-preview');
    livePreview.srcObject = null;
    livePreview.classList.remove('expanded');
    this.pintarBotoes();
    if (estava) this.logTerminal('[VISÃO DE TELA]: Transmissão de tela encerrada.', 'sys');
  }

  captureScreenFrame() {
    if (!this.isScreenSharing || !this.screenVideo || this.screenVideo.videoWidth === 0) {
      return null;
    }

    let width = this.screenVideo.videoWidth;
    let height = this.screenVideo.videoHeight;
    const maxDim = 1280;

    if (width > maxDim || height > maxDim) {
      if (width > height) {
        height = Math.round((height * maxDim) / width);
        width = maxDim;
      } else {
        width = Math.round((width * maxDim) / height);
        height = maxDim;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(this.screenVideo, 0, 0, width, height);

    // JPEG 0.75 para otimização de banda e memória
    return canvas.toDataURL('image/jpeg', 0.75);
  }

  /* ==========================================================================
     COMEÇO, MODELOS E CHAVES
     ========================================================================== */

  async bootSystem() {
    this.audio.playStartupSFX();
    this.logTerminal('[SISTEMA] Atom pronto. Arquitetura híbrida pronta (Visão + Nuvem + SO).', 'sys');

    // Registrar Service Worker para PWA se suportado
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

    this.pintarEstado();
    this.cuidarDaVoz(); // ela leva alguns segundos para abrir: começa antes do resto
    this.comeco = this.detectEnvironment().then(() => this.loadModels());
    await this.comeco;
    await this.updateTelemetry();
    await this.loadResearches();

    // Iniciar loop de telemetria a cada 3 segundos
    this.pollTelemetryTimer = setInterval(() => this.updateTelemetry(), 3000);
  }

  /** Web (Vercel) ou local (PC)? O servidor confirma; até lá vale o palpite feito no <head>. */
  async detectEnvironment() {
    const html = document.documentElement;
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      const data = await res.json();
      if (typeof data?.environment?.is_cloud === 'boolean') {
        html.dataset.ambiente = data.environment.is_cloud ? 'web' : 'local';
        try { localStorage.setItem('atom_ambiente', html.dataset.ambiente); } catch (e) {}
      }
      this.ollamaAberto = !!data?.ollama_connected;
    } catch (e) {}
    this.isWeb = html.dataset.ambiente !== 'local';
    if (this.isWeb) el('autonomous-toggle').checked = false;
  }

  /** Os modelos do PC e os que cada chave libera. Sem resposta do servidor, tenta de novo sozinho. */
  loadModels() {
    clearTimeout(this.tentarDeNovo);
    this.carregando ??= this.buscarModelos().finally(() => { this.carregando = null; });
    return this.carregando;
  }

  async buscarModelos() {
    const data = await JarvisAPI.getModels();
    if (!data.success) {
      const espera = ESPERAS[Math.min(this.tentativas++, ESPERAS.length - 1)];
      this.tentarDeNovo = setTimeout(() => this.loadModels(), espera * 1000);
      this.pintarEstado();
      return false;
    }
    this.tentativas = 0;
    this.localModels = data.local_models || [];
    this.apiModels = data.api_models || [];
    this.defaultModel = data.default_model;
    this.chavesDoServidor = data.env_providers || [];
    this.limitePorHora = data.limite_por_hora || 0;
    if (this.localModels.length) this.ollamaAberto = true;
    // O modelo da última vez já pode ser usado enquanto as listas chegam
    const salvo = ler('modelo');
    if (!this.servicosProntos().length) { this.preparando = false; this.escolherPrimeiro(); }
    else if (!this.currentModel && this.hasKeyFor(partesDoModelo(salvo).servico)) this.currentModel = salvo;
    this.modelosMudaram();

    await Promise.all(this.servicosComChave().map((s) => this.loadLiveModels(s)));
    this.preparando = false;
    this.escolherPrimeiro();
    this.modelosMudaram();
    this.logTerminal(`[MODELOS]: ${this.localModels.length} no PC (Ollama) e ${Object.values(this.liveModels).flat().length} na nuvem.`, 'sys');
    return true;
  }

  /** Os modelos que a chave deste serviço libera de verdade. */
  async loadLiveModels(provider) {
    this.guardarLista(provider, await JarvisAPI.listProviderModels(provider, chaveDe(provider)));
    this.modelosMudaram();
  }

  guardarLista(provider, res) {
    if (!res.success) { this.problemas[provider] = res; return; }
    delete this.problemas[provider];
    this.liveModels[provider] = res.models;
    this.recomendados[provider] = res.recommended || res.models[0]?.id || '';
  }

  /** Modelo, chave ou lista mudou: atualiza tudo que mostra isso. */
  modelosMudaram() {
    // O Ao vivo só existe no Gemini: sem chave do Google, o botão some
    document.documentElement.classList.toggle('sem-live', !this.hasKeyFor('google'));
    this.engineModelTag.textContent = this.currentModel && !partesDoModelo(this.currentModel).servico ? `Em uso: ${this.nomeDoAtual()}` : '';
    this.pintarEstado();
    this.ajustes.pintar();
    this.cuidarDaVoz();
  }

  /** Serviços prontos para usar: chave colada nesta aba, no .env ou no site. Google primeiro. */
  servicosComChave() {
    return Object.keys(SERVICOS).filter((s) => s !== 'ollama' && (chaveDe(s) || this.chavesDoServidor.includes(s)));
  }

  /** Os de cima e o servidor da própria pessoa (LM Studio, llama.cpp), que só existe na Python e não pede chave. */
  servicosProntos() {
    const prontos = this.servicosComChave();
    const temServidor = !this.isWeb && this.meusModelos().some((m) => m.provider === 'custom');
    return temServidor && !prontos.includes('custom') ? [...prontos, 'custom'] : prontos;
  }

  /** A voz das conversas: "atom", "natural" (Gemini) ou "navegador". Gemini sem chave do Google vira a do Atom. */
  vozDaConversa() {
    const { voiceEngine } = this.audio;
    return voiceEngine === 'natural' && !this.preparando && !this.hasKeyFor('google') ? 'atom' : voiceEngine;
  }

  /** A voz do Atom é sempre a primeira: baixa uma vez só e fica pronta, mesmo com outra escolhida, para trocar na hora. */
  cuidarDaVoz() {
    if (this.audio.ttsEnabled) this.audio.vozAtom.garantir();
  }

  hasKeyFor(provider) { return this.servicosProntos().includes(provider); }

  precisaDeChave() { return !this.preparando && !this.localModels.length && !this.servicosProntos().length; }

  meusModelos() { return this.isWeb ? ler('meus_modelos') : this.apiModels.filter((m) => m.mine); }

  /** A lista da chave mais os que a pessoa cadastrou para este serviço. */
  modelosDe(provider) {
    const lista = this.liveModels[provider] || [];
    const meus = this.meusModelos().filter((m) => m.provider === provider && !lista.some((x) => x.id === m.id));
    const falhos = ler('modelos_falhos');
    return [...meus.map((m) => ({ ...m, titulo: m.name })), ...lista].map((m) => (falhos.includes(m.id) ? { ...m, falhou: true } : m));
  }

  /** O serviço recusou este modelo: a lista mostra isso até ele voltar a responder. */
  marcarFalha(id, falhou = true) {
    const antes = ler('modelos_falhos');
    if (!id || antes.includes(id) === falhou) return;
    guardar('modelos_falhos', falhou ? [...antes, id] : antes.filter((x) => x !== id));
  }

  /** Chave nova ou lista atualizada: o que falhou antes pode funcionar agora. Sem serviço, esquece todos. */
  esquecerFalhas(provider = '') {
    guardar('modelos_falhos', provider ? ler('modelos_falhos').filter((id) => partesDoModelo(id).servico !== provider) : []);
  }

  modelosDoPc() {
    return this.localModels.map((m) => ({
      id: m.name, model_id: m.name, name: m.name, provider: 'ollama', titulo: nomeDoModelo(m.name),
      detalhe: m.size_gb ? `${String(m.size_gb).replace('.', ',')} GB` : ''
    }));
  }

  nomeDoAtual() {
    if (!this.currentModel) return '';
    return this.meusModelos().find((m) => m.id === this.currentModel)?.name || nomeDoModelo(this.currentModel);
  }

  escolherModelo(id) {
    if (!id) return;
    this.currentModel = id;
    guardar('modelo', id);
    this.logTerminal(`[MODELO ATIVO]: ${id}`, 'sys');
    this.modelosMudaram();
  }

  /** Ao abrir, ou quando a chave do modelo em uso saiu. Não muda o que a pessoa escolheu. */
  escolherPrimeiro() {
    this.currentModel = modeloInicial({
      salvo: this.currentModel || ler('modelo'),
      servicosComChave: this.servicosProntos(),
      recomendados: this.recomendados,
      locais: this.localModels,
      padraoLocal: this.defaultModel,
      meus: this.meusModelos()
    });
  }

  /** Confere a chave com o serviço. Só guarda se ele aceitar, e já troca para o melhor modelo dela. */
  async conectarChave(provider, chave) {
    const res = await JarvisAPI.listProviderModels(provider, chave, { check: true });
    if (!res.success) return res;
    guardarChave(provider, chave);
    this.esquecerFalhas(provider);
    delete this.ajustes.testes[provider]; // o resultado do botão Testar era da chave antiga
    this.guardarLista(provider, res);
    if (this.recomendados[provider]) this.escolherModelo(this.recomendados[provider]);
    this.modelosMudaram();
    if (!this.resolveu()) this.mensagens.tirarAvisos();
    this.reactor.flash('feliz', 1500);
    this.audio.playCompletionChime();
    this.logTerminal(`[CHAVES]: chave ${servico(provider, 'd')} ligada só nesta aba do navegador.`, 'sys');
    return res;
  }

  removerChave(provider) {
    tirarChave(provider);
    this.esquecerFalhas(provider);
    delete this.liveModels[provider];
    delete this.recomendados[provider];
    delete this.problemas[provider];
    if (this.liveOn && provider === this.live.provider) this.stopLive();
    if (partesDoModelo(this.currentModel).servico === provider && !this.hasKeyFor(provider)) this.currentModel = '';
    this.escolherPrimeiro();
    this.modelosMudaram();
    if (this.hasKeyFor(provider)) this.loadLiveModels(provider); // sobrou a do site ou a do .env
  }

  /** Na web fica guardado neste navegador; na Python, no PC. */
  async cadastrarModelo({ provider, model_id, name, base_url }) {
    if (this.isWeb) {
      const id = `api:${provider}:${model_id}`;
      guardar('meus_modelos', [...this.meusModelos().filter((m) => m.id !== id), { id, name, provider, model_id }]);
      this.modelosMudaram();
      return { success: true };
    }
    const res = await JarvisAPI.addApiModel({ provider, model_id, name, base_url: base_url || null });
    if (res.success) await this.loadModels();
    return res;
  }

  async apagarModelo(id) {
    const res = this.isWeb ? { success: true } : await JarvisAPI.deleteApiModel(id);
    if (!res.success) return res;
    // Era o modelo em uso e só existia porque ela cadastrou: volta para o primeiro da lista
    if (this.currentModel === id && !Object.values(this.liveModels).flat().some((m) => m.id === id)) { this.currentModel = ''; guardar('modelo', ''); }
    if (this.isWeb) guardar('meus_modelos', this.meusModelos().filter((m) => m.id !== id));
    else await this.loadModels();
    this.modelosMudaram();
    return res;
  }

  /* ==========================================================================
     PAINEL: medidores do PC (Python) ou o resumo da versão web
     ========================================================================== */

  updateWebTelemetry() {
    const set = (id, txt) => { const e = el(id); if (e.textContent !== txt) { e.textContent = txt; e.title = txt; } };
    set('web-model', this.nomeDoAtual() || 'nenhum');
    const prov = partesDoModelo(this.currentModel).servico;
    set('web-key', !prov ? 'nenhuma' : chaveDe(prov) ? 'sua, nesta aba' : this.hasKeyFor(prov) ? 'deste site' : 'falta a chave');
    const a = this.audio;
    set('web-voice', !a.ttsEnabled ? 'desligada' : { atom: 'do Atom', natural: a.geminiVoice, navegador: 'do navegador' }[this.vozDaConversa()]);
    const n = this.messages.length;
    set('web-msgs', `${n} ${n === 1 ? 'mensagem' : 'mensagens'}`);
    if (this.lastLatency) set('web-latency', `${(this.lastLatency / 1000).toFixed(1).replace('.', ',')} s até a 1ª palavra`);
  }

  async updateTelemetry() {
    if (this.isWeb) { this.updateWebTelemetry(); return; }
    const data = await JarvisAPI.getTelemetry();
    if (!data || !data.success) return;
    const pt = (n, casas = 1) => Number(n || 0).toFixed(casas).replace('.', ',');
    const por = (n) => `${Math.min(100, Math.max(0, n || 0))}%`;

    // As barras do Atom crescem 3 a 4 vezes mais rápido que o número: ele gasta pouco e a barra ficaria sempre vazia
    this.cpuVal.textContent = `${pt(data.jarvis_cpu_percent)}%`;
    this.cpuBar.style.width = por(data.jarvis_cpu_percent * 3);
    this.cpuSubinfo.textContent = 'Usado pelo Atom';
    this.cpuPcTotal.textContent = `PC todo: ${pt(data.pc_cpu_total, 0)}%`;

    const mb = data.jarvis_ram_mb || 0;
    this.ramVal.textContent = mb >= 1024 ? `${pt(mb / 1024)} GB` : `${Math.round(mb)} MB`;
    this.ramBar.style.width = por(data.jarvis_ram_percent * 4);
    this.ramSubinfo.textContent = 'Usada pelo Atom';
    this.ramPcTotal.textContent = `PC todo: ${pt(data.pc_ram_used_gb)} de ${pt(data.pc_ram_total_gb, 0)} GB`;

    this.diskVal.textContent = `${pt(data.project_mb)} MB`;
    this.diskBar.style.width = por(data.disk_percent);
    this.diskSubinfo.textContent = `${pt(data.disk_free_gb, 0)} GB livres no PC`;

    // Ollama. Abriu depois do Atom? Busca os modelos dele.
    const abriu = data.ollama_connected && !this.ollamaAberto;
    this.ollamaAberto = !!data.ollama_connected;
    if (abriu) this.loadModels();
    this.ollamaStatus.textContent = this.ollamaAberto ? 'Aberto' : 'Fechado';
    this.ollamaStatus.className = `badge-status ${this.ollamaAberto ? 'online' : 'offline'}`;
    this.ollamaSubinfo.textContent = data.ollama_ram_mb > 0 ? `Memória: ${Math.round(data.ollama_ram_mb)} MB` : '';
  }

  /* ==========================================================================
     ARQUIVOS E LEITURA
     ========================================================================== */

  /** Guarda o arquivo Markdown no navegador, com a conversa de onde ele veio. */
  rememberFile({ filename, title, content }) {
    if (!filename || !content) return;
    // salva a conversa antes, para ela existir na lista com o nome certo
    try { this.saveConversation(); } catch (e) {}
    const conv = Conversas.get(this.conversationId);
    Arquivos.add({
      filename, content,
      title: title || filename.replace(/\.md$/, ''),
      convId: this.conversationId || null,
      convTitle: conv ? conv.title : 'Conversa atual'
    });
  }

  async loadResearches() {
    // Arquivos do navegador (valem online e local) + os da pasta do PC quando roda local
    const items = Arquivos.list().map((a) => ({ ...a, local: true }));
    const res = await JarvisAPI.getResearches();
    if (res.success && Array.isArray(res.items)) {
      res.items.forEach((it) => {
        if (!items.some((a) => a.filename === it.filename)) items.push({ ...it, local: false });
      });
    }

    el('toggle-researches-btn').dataset.count = String(items.length);
    el('arquivos-vazio').hidden = items.length > 0;
    this.researchesList.replaceChildren(...items.map((item) => this.linhaDoArquivo(item)));
  }

  /** Nome, quando e de onde veio. Baixar, abrir a conversa e apagar ficam nos três pontos. */
  linhaDoArquivo(item) {
    const texto = item.local ? item.content : item.preview;
    const { titulo } = lerArquivo(texto, item.filename);
    const conv = item.local && item.convId ? Conversas.get(item.convId) : null;
    const foco = /Taxa de Foco\W*(\d+)%/i.exec(texto || '');
    const origem = foco ? `${foco[1]}% de foco`
      : conv ? `Da conversa “${conv.title}”`
      : item.local ? (item.convTitle ? `Da conversa “${item.convTitle}” (apagada)` : '') : 'Salvo na pasta do PC';
    const row = document.createElement('div');
    row.className = `linha arquivo${item.filename === this.lendo ? ' is-aberto' : ''}`;
    row.dataset.arquivo = item.filename;
    row.innerHTML = `
      <button type="button" class="arquivo-abrir" title="${escapar(comecoDoArquivo(texto) || 'Arquivo vazio')}"><span>${escapar(titulo)}</span><small>${escapar([quandoFoi(item.local ? item.created : item.modified), origem].filter(Boolean).join('. '))}</small></button>
      <button type="button" class="arquivo-mais" aria-expanded="false" aria-label="Mais opções de ${escapar(titulo)}" title="Mais opções">${ic('mais')}</button>
      <div class="linha-botoes" hidden></div>`;
    row.querySelector('.arquivo-abrir').addEventListener('click', () => this.openDossierModal(item.filename));
    const mais = row.querySelector('.arquivo-mais');
    const botoes = row.querySelector('.linha-botoes');
    const abrir = (sim) => {
      botoes.hidden = !sim;
      mais.setAttribute('aria-expanded', String(sim));
      if (!sim) return;
      botoes.replaceChildren(botao('Baixar', () => this.downloadFile(item.filename)));
      if (conv) botoes.append(botao('Abrir a conversa', () => { this.fecharGavetas(); this.fecharLeitura(); this.openConversation(item.convId); }));
      if (!item.local && !this.isWeb) botoes.append(botao('Abrir no Windows', () => JarvisAPI.openResearch(item.filename)));
      if (item.local) {
        botoes.append(botao('Apagar', () => perguntarNaLinha(botoes, 'Apagar este arquivo?', () => {
          Arquivos.remove(item.filename);
          if (this.lendo === item.filename) this.fecharLeitura();
          this.loadResearches();
        }, () => abrir(true))));
      }
    };
    mais.addEventListener('click', () => abrir(botoes.hidden));
    return row;
  }

  downloadFile(filename) {
    const saved = Arquivos.get(filename);
    const url = saved
      ? URL.createObjectURL(new Blob([saved.content], { type: 'text/markdown;charset=utf-8' }))
      : JarvisAPI.getDownloadUrl(filename);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    this.logTerminal(`[DOWNLOAD]: Baixando ${filename}...`, 'sys');
  }

  /** No PC a leitura ocupa o meio da tela, ao lado da lista; no celular e nos Gestos ela fica por cima de tudo. */
  get leituraPorCima() { return celular() || this.modos.comAMao; }

  /** Janela de leitura: só o título, a data e o texto. Os dados técnicos do arquivo ficam de fora. */
  async openDossierModal(filename) {
    const saved = Arquivos.get(filename);
    const res = saved ? { success: true, content: saved.content } : await JarvisAPI.getResearchContent(filename);
    const { titulo, data, texto } = res.success ? lerArquivo(res.content, filename)
      : { titulo: 'Não consegui abrir este arquivo', data: '', texto: this.avisoDe(res).texto };

    el('modal-dossier-title').textContent = titulo;
    el('leitura-titulo').textContent = titulo;
    el('leitura-data').textContent = dataPorExtenso(saved?.created || data);
    el('modal-dossier-content').innerHTML = this.renderMarkdown(texto);
    el('modal-download-btn').hidden = !res.success;
    el('modal-download-btn').onclick = () => this.downloadFile(filename);
    el('modal-open-win-btn').hidden = !res.success;
    el('modal-open-win-btn').onclick = () => {
      JarvisAPI.openResearch(filename);
      this.logTerminal(`[SISTEMA]: Abrindo ${filename} no Windows...`, 'cmd');
    };

    this.lendo = filename;
    this.marcarArquivoAberto();
    if (this.leituraPorCima) this.leitura.setAttribute('aria-modal', 'true'); else this.leitura.removeAttribute('aria-modal');
    this.leitura.classList.remove('hidden');
    el('leitura-corpo').scrollTop = 0;
    el('leitura-corpo').focus({ preventScroll: true });
    this.audio.playToolBeep();
  }

  fecharLeitura() {
    this.leitura.classList.add('hidden');
    this.lendo = null;
    this.marcarArquivoAberto();
  }

  marcarArquivoAberto() {
    this.researchesList.querySelectorAll('.arquivo').forEach((a) => a.classList.toggle('is-aberto', a.dataset.arquivo === this.lendo));
  }

  /* ==========================================================================
     CONVERSA: MANDAR A PERGUNTA E RECEBER A RESPOSTA
     ========================================================================== */

  ajustarCaixa() {
    this.chatInput.style.height = 'auto';
    this.chatInput.style.height = `${Math.min(this.chatInput.scrollHeight, 220)}px`;
  }

  escreverNaCaixa(texto) {
    this.chatInput.value = texto;
    this.ajustarCaixa();
  }

  /** Botão Enviar e Enter. Se estava ouvindo, manda o que a pessoa falou. */
  enviar() {
    if (this.audio.isListening) { this.audio.holdToTalk = false; this.audio.stopListening(); return; }
    this.handleUserSubmit();
  }

  handleSpeechInput(text) {
    if (!text || !text.trim()) return;
    const clean = text.trim();

    // "Para", "pare", "chega", "cancela"... sozinhos são ordem de parar, não mensagem
    const bare = clean.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim()
      .replace(/^(atom|atomo|ei atom|ok atom) /, '');
    if (/^(para|pare|parar|para tudo|chega|cancela|cancelar|esquece|silencio|stop|fica quieto|cala a boca|ja deu)$/.test(bare)) {
      this.escreverNaCaixa('');
      this.logTerminal(`[VOZ]: "${clean}" entendido como ordem de parar.`, 'sys');
      this.interruptJarvis();
      return;
    }

    // Escreve no campo e espera um instante, para a pessoa ver a frase antes de ela ir.
    // Sem focar o campo: assim o Espaço continua sendo o botão de falar.
    this.escreverNaCaixa(clean);
    this.logTerminal(`[COMANDO DE VOZ]: "${clean}" -> Enviando ordem...`, 'cmd');
    setTimeout(() => this.handleUserSubmit(), 350);
  }

  /** `ouvinte` = quem recebe a resposta no lugar do chat (modo Gestos): { nota, instrucao, aoReceber, aoResponder }. */
  async handleUserSubmit(ouvinte = null) {
    if (this.isGenerating) return;

    const text = this.chatInput.value.trim();
    if (!text) return;

    // No Ao vivo, o que você escreve vai para a mesma conversa de voz
    if (this.liveOn) {
      if (!this.live.aceitaTexto) { this.mostrarFala('Nesta ligação eu só escuto. Fale em vez de escrever.'); return; }
      this.escreverNaCaixa('');
      this.mensagens.pessoa(text);
      this.messages.push({ role: 'user', content: text });
      this.saveConversation();
      this.ultimoSom = Date.now();
      this.live.sendText(text);
      return;
    }

    // Ainda preparando: a pergunta espera na caixa e vai sozinha assim que der
    if (this.preparando && !this.currentModel) {
      await this.comeco;
      await this.carregando;
      if (this.isGenerating || this.chatInput.value.trim() !== text) return; // apertou Enter de novo enquanto esperava
    }
    // Sem chave, a pergunta fica na caixa e a tela mostra como conectar
    if (!this.currentModel) {
      const erro = this.precisaDeChave() ? { code: 'sem_chave', provider: 'google' }
        : Object.values(this.problemas)[0] || { code: navigator.onLine === false ? 'sem_internet' : 'servidor_fora' };
      const { texto } = this.avisoDe(erro);
      if (ouvinte) { this.escreverNaCaixa(''); ouvinte.aoResponder('', texto); return; }
      if (document.body.classList.contains('primeira-vez')) {
        this.modos.ir('conversa');
        el('boas-vindas').querySelector('input').focus();
      } else {
        this.mensagens.tirarAvisos(); // um só, mesmo que a pessoa insista
        this.avisar(erro);
      }
      return;
    }

    // No limite do dia, a pergunta fica na caixa até a pessoa decidir
    if (this.modeloPago() && this.pararNoLimite(ouvinte ? null : () => this.handleUserSubmit())) {
      if (ouvinte) { this.escreverNaCaixa(''); ouvinte.aoResponder('', 'Você chegou ao limite de gasto de hoje. Toque em Continuar mesmo assim e pergunte de novo.'); }
      return;
    }

    this.escreverNaCaixa('');
    this.fecharQuadro();
    this.mensagens.aposentarAvisos();
    this.falhou = null;
    // Se a tela está sendo mostrada, um quadro dela vai junto
    const imagem = this.captureScreenFrame();
    this.mensagens.pessoa(text, { comTela: !!imagem });
    this.messages.push({ role: 'user', content: text });
    this.saveConversation();
    this.pintarEstado();
    await this.responder({ ouvinte, imagem });
  }

  /** Pede a resposta da última pergunta. `comando` = a pessoa acabou de aprovar um comando no PC. */
  async responder({ ouvinte = null, imagem = null, comando = null } = {}) {
    const pergunta = this.messages[this.messages.length - 1].content;
    const provider = partesDoModelo(this.currentModel).servico;
    const resposta = this.resposta = { balao: this.mensagens.chegando(), texto: '', ouvinte, controle: new AbortController() };
    const { balao } = resposta;
    const { signal } = resposta.controle;
    let usado = this.currentModel; // a pessoa pode trocar de modelo enquanto a resposta chega
    let esperandoSim = false;

    this.isGenerating = true;
    this.sendAt = performance.now();
    this.reactor.setState('THINKING');
    this.audio.playToolBeep();
    this.pintarBotoes();

    // Notas do vault que têm a ver com a pergunta (ou a nota presa à conversa)
    let notas = null;
    try {
      notas = await this.vault.contextFor(pergunta, ouvinte?.nota);
      if (ouvinte) notas = { paths: [], ...notas, text: `${notas?.text || ''}\n${ouvinte.instrucao}` };
      if (notas?.paths.length) this.logTerminal(`[VAULT]: Usando ${notas.paths.join(', ')}`, 'cmd');
    } catch (e) {
      this.logTerminal(`[VAULT]: ${e.message}`, 'sys');
      notas = { paths: [], text: `(Não foi possível abrir as notas agora: ${e.message} Avise a pessoa.)` };
    }
    if (signal.aborted) return; // apertou parar enquanto procurava

    await JarvisAPI.chatStream({
      messages: ler('gastar_menos') ? soOFinal(this.messages) : this.messages,
      model: this.currentModel,
      temperature: ler('criatividade'),
      autonomous: !this.isWeb && el('autonomous-toggle').checked, // comandos só existem no PC
      session_key: provider ? chaveDe(provider) : null,
      image_base64: imagem,
      vault_context: notas?.text || null,
      command_id: comando,
      signal,

      onToken: (token) => {
        if (!resposta.texto) {
          this.ferramenta = '';
          this.reactor.setState('SPEAKING');
          // Com voz ligada a boca fica fechada enquanto o texto chega e só mexe quando o som sai
          if (this.audio.ttsEnabled) this.reactor.setAudioLevel(0);
          this.lastLatency = Math.round(performance.now() - this.sendAt);
        }
        resposta.texto += token;
        balao.escrever(resposta.texto);
        if (ouvinte) ouvinte.aoReceber(resposta.texto);
        else this.audio.falarEnquantoChega(resposta.texto);
      },

      onToolStart: (toolEvent) => {
        this.ferramenta = toolEvent.label;
        this.pintarEstado();
        this.logTerminal(`[FERRAMENTA INICIADA]: ${toolEvent.label} (${toolEvent.tool})`, 'cmd');
        balao.ferramenta(toolEvent);
      },

      onToolEnd: (toolEvent) => {
        this.ferramenta = '';
        this.pintarEstado();
        balao.ferramentaPronta();
        this.logTerminal(`[FERRAMENTA CONCLUÍDA]: ${toolEvent.tool}`, 'sys');
        if (toolEvent.tool === 'os_command' && toolEvent.data) {
          const out = toolEvent.data.stdout || toolEvent.data.stderr || '(sem saída)';
          this.logTerminal(`[SAÍDA]: ${out.substring(0, 160)}`, 'out');
        }
      },

      onClientAction: (actionEvent) => {
        if (actionEvent.action === 'open_url' && linkSeguro(actionEvent.url)) {
          this.abrirSite(actionEvent.url);
        }
      },

      onConfirmCommand: ({ id, command }) => {
        esperandoSim = true;
        this.logTerminal(`[PERMISSÃO]: esperando o seu sim para rodar "${command}"`, 'cmd');
        balao.permissao({ comando: command, aoRodar: () => this.rodarAprovado(id), aoNao: () => this.naoRodar() });
      },

      // O modelo escolhido saiu do ar: o servidor já respondeu com o recomendado da chave
      onModelChanged: ({ provider: de, from, to }) => {
        this.marcarFalha(`api:${de}:${from}`);
        usado = `api:${de}:${to}`;
        this.escolherModelo(usado);
        balao.nota(`${nomeDoModelo(`api:${de}:${from}`)} não existe mais. Troquei para ${nomeDoModelo(`api:${de}:${to}`)}`);
      },

      onUsoPrevisto: (uso) => { resposta.previsto = uso; },
      onUso: (uso) => {
        if (!uso.para) resposta.previsto = null; // a conta desta resposta já chegou
        const custo = gasto.anotar(uso);
        if (custo !== null) resposta.custo = (resposta.custo || 0) + custo;
      },

      onReportCreated: ({ filename, title, content }) => {
        this.rememberFile({ filename, title, content });
        balao.arquivo(this.dadosDoArquivo(filename, title));
        this.loadResearches();
        this.logTerminal(`[ARQUIVO SALVO]: ${filename}`, 'sys');
      },

      onDone: (finalContent) => {
        const final = finalContent || resposta.texto;
        this.terminarResposta();
        balao.fechar(final);
        if (resposta.custo) balao.custo(dinheiro(resposta.custo));
        this.audio.playCompletionChime();
        if (final) {
          this.marcarFalha(usado, false);
          this.messages.push({ role: 'assistant', content: final });
          this.saveConversation();
          this.reactor.flash('feliz', 1500);
        }
        if (ouvinte) {
          if (!final) this.reactor.setAudioLevel(null);
          ouvinte.aoResponder(final, esperandoSim ? 'Preciso do seu sim para rodar um comando no PC. O pedido está na Conversa.' : '');
        } else if (esperandoSim) {
          this.audio.stopSpeaking(true);
          this.reactor.setAudioLevel(null); // quem responde agora é a pessoa: não volta a ouvir sozinho
        } else if (final && this.audio.falaCorrida) {
          this.reactor.setState('SPEAKING'); // já vinha falando enquanto a resposta chegava
          this.audio.completarFala(final);
        } else if (!final || !this.audio.speak(final)) {
          // Sem voz, a conversa contínua volta a ouvir já
          this.reactor.setAudioLevel(null);
          this.resumeListeningSoon();
        }
      },

      onError: (erro) => {
        if (erro.code === 'modelo_indisponivel' && provider) this.marcarFalha(usado);
        if (resposta.texto) this.anotarInterrompida(resposta);
        this.guardarPedaco(resposta);
        this.terminarResposta();
        this.audio.completarFala(resposta.texto);
        this.falhou = { parcial: resposta.texto ? balao.el : null };
        this.reactor.setAudioLevel(null);
        this.conversaPaused = true;
        this.reactor.flash('confuso', 3500);
        this.logTerminal(`[ERRO]: ${erro.code}${erro.error ? ` (${erro.error})` : ''}`, 'sys');
        const { texto } = this.avisar(erro);
        ouvinte?.aoResponder('', texto);
      }
    });
  }

  /** Mostra na conversa o que deu errado, com o botão que resolve. Trocar o modelo ou a chave por ele já refaz a pergunta. */
  avisar(erro) {
    const aviso = this.avisoDe(erro);
    this.mensagens.aviso(aviso, (acao) => {
      this.agir(acao);
      this.refazer = !!this.falhou && ['modelo', 'chaves'].includes(acao);
    });
    return aviso;
  }

  /** A pessoa trocou o modelo ou a chave que tinha falhado: volta para a conversa e pergunta de novo. */
  resolveu() {
    if (!this.refazer) return false;
    this.ajustes.fechar();
    this.repetir();
    return true;
  }

  /** Tentar de novo: a mesma pergunta, sem repetir o balão dela. O pedaço que tinha chegado sai. */
  repetir() {
    if (this.isGenerating) return;
    if (!this.falhou) { // nem saiu da caixa: não havia modelo pronto
      this.mensagens.tirarAvisos();
      this.loadModels().then(() => this.handleUserSubmit());
      return;
    }
    if (this.modeloPago() && this.pararNoLimite(() => this.repetir())) return;
    if (this.falhou.parcial) { this.falhou.parcial.remove(); this.messages.pop(); }
    this.falhou = null;
    this.refazer = false;
    this.mensagens.tirarAvisos();
    if (this.messages[this.messages.length - 1]?.role !== 'user') return;
    this.conversaPaused = false;
    this.responder({ imagem: this.captureScreenFrame() });
  }

  terminarResposta() {
    this.resposta = null;
    this.isGenerating = false;
    this.ferramenta = '';
    this.reactor.setState('IDLE');
    this.pintarBotoes();
  }

  /** A resposta parou antes do fim: o que já tinha chegado fica na conversa; balão vazio some. */
  guardarPedaco({ balao, texto }) {
    balao.fechar(texto);
    if (!texto) return;
    this.messages.push({ role: 'assistant', content: texto });
    this.saveConversation();
  }

  /** Parou antes de o serviço dizer quanto gastou: conta por alto o que ele leu e o que já tinha escrito. */
  anotarInterrompida({ previsto, texto }) {
    if (previsto) gasto.anotar({ ...previsto, saida: Math.ceil(texto.length / 4) });
  }

  /** Para a resposta que está chegando. */
  pararResposta() {
    const { resposta } = this;
    if (!resposta) return;
    resposta.controle.abort();
    if (this.audio.falaCorrida) this.audio.stopSpeaking(true);
    this.anotarInterrompida(resposta);
    this.guardarPedaco(resposta);
    this.terminarResposta();
    this.reactor.setAudioLevel(null);
  }

  /* ---------- comando no PC: só depois do sim da pessoa ---------- */

  rodarAprovado(id) {
    if (this.isGenerating) return;
    if (this.modeloPago() && this.pararNoLimite(() => this.rodarAprovado(id))) return;
    this.conversaPaused = false;
    this.responder({ comando: id });
  }

  naoRodar() {
    this.dizerNaConversa('Certo, não rodei o comando.');
    this.logTerminal('[PERMISSÃO]: comando recusado.', 'sys');
  }

  /** Fala do Atom que não veio de um modelo, mas faz parte da conversa. */
  dizerNaConversa(texto) {
    this.mensagens.atom(texto);
    this.messages.push({ role: 'assistant', content: texto });
    this.saveConversation();
  }

  dadosDoArquivo(filename, titulo) {
    return {
      titulo: lerArquivo(Arquivos.get(filename)?.content || `# ${titulo || ''}`, filename).titulo,
      aoLer: () => this.openDossierModal(filename),
      aoBaixar: () => this.downloadFile(filename),
      aoAbrirNoPc: this.isWeb ? null : () => JarvisAPI.openResearch(filename)
    };
  }

  /** Para tudo: resposta, fala e microfone. O que foi ouvido não é mandado. */
  interruptJarvis() {
    this.pararResposta();
    this.conversaPaused = true;
    clearTimeout(this.resumeTimer);
    this.audio.stopSpeaking();
    if (this.audio.isTranscribing) this.audio.dropTranscription = true;
    if (this.audio.isListening) {
      this.audio.discardNext = true;
      this.audio.holdToTalk = false;
      this.escreverNaCaixa('');
      this.audio.stopListening();
    }
    this.mostrarFala(null);
    this.reactor.setState('IDLE');
    this.pintarBotoes();
    this.audio.playCancelSFX();
    this.logTerminal('[COMANDO -]: Atom interrompido.', 'sys');
  }

  /* ==========================================================================
     FALAR: tocar, segurar e continuar ouvindo
     ========================================================================== */

  atomBusy() {
    return this.isGenerating || this.audio.isSpeaking();
  }

  /** Apertou o microfone (ou Espaço). */
  talkPress() {
    if (this.liveOn) return; // no Ao vivo o microfone já fica aberto
    if (this.spaceDown) return;
    this.spaceDown = true;
    this.pressAt = Date.now();
    this.pressStoppedListening = false;
    this.conversaPaused = false;
    this.emptyHeard = 0;
    if (this.audio.isListening) {
      // Já estava ouvindo: este toque encerra a fala (manda o que ouviu)
      this.pressStoppedListening = true;
      this.audio.holdToTalk = false;
      this.audio.stopListening();
      this.pintarBotoes();
      return;
    }
    this.audio.holdToTalk = true;
    this.stopAndListen();
  }

  /** Soltou o microfone (ou Espaço). Toque curto: segue ouvindo até você se calar. Segurou: manda agora. */
  talkRelease() {
    if (!this.spaceDown) return;
    this.spaceDown = false;
    if (this.pressStoppedListening) return;
    const held = Date.now() - (this.pressAt || 0);
    this.audio.holdToTalk = false;
    if (held >= 450 && this.audio.isListening) this.audio.stopListening();
    this.pintarBotoes();
  }

  /** Para o Atom e abre o microfone. */
  async stopAndListen() {
    if (this.liveOn) { this.liveBlockedNotice(); return; }
    this.pararResposta();
    this.fecharQuadro();
    this.audio.stopSpeaking();
    if (!this.audio.isListening) await this.audio.startListening();
    this.pintarBotoes();
  }

  setupConversaMode() {
    try { this.conversa = localStorage.getItem('atom_conversa') === '1'; } catch (e) { this.conversa = false; }
    this.conversaPaused = false;
    this.emptyHeard = 0;
    const pausar = (motivo) => {
      this.conversaPaused = true;
      this.mostrarFala(`${motivo} Parei de ouvir.`, ['Voltar a ouvir', () => { this.conversaPaused = false; this.emptyHeard = 0; this.stopAndListen(); }]);
    };
    this.audio.idleLimit = this.conversa ? 600 : 0; // 60 s sem ninguém falar: pausa
    this.audio.onSpeechDone = () => this.resumeListeningSoon();
    this.audio.onBlocked = () => this.liveBlockedNotice();
    this.audio.vozAtom.aoMudar = (estado) => {
      this.ajustes.pintar();
      // Acabou de baixar (ou não deu): o "Estou baixando" não vale mais
      if (['pronta', 'erro', 'indisponivel'].includes(estado) && el('speech-transcript').textContent === BAIXANDO_A_VOZ) this.mostrarFala(null);
    };
    this.audio.onVozPorBaixar = () => this.avisarDaVozPorBaixar();
    // A internet voltou, ou a pessoa voltou para a página: se a voz tinha falhado, tenta já
    const tentarJa = () => { if (this.audio.ttsEnabled && this.audio.vozAtom.estado === 'erro') this.audio.vozAtom.garantir({ insistir: true }); };
    window.addEventListener('online', tentarJa);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tentarJa(); });
    this.audio.onVozes = () => {
      document.documentElement.classList.toggle('sem-voz-navegador', !!this.audio.semVozDoNavegador);
      if (!this.ajustes) return; // a lista chegou antes do resto da tela
      this.cuidarDaVoz();
      this.ajustes.pintar();
    };
    this.audio.onVozes();
    this.audio.onFalhaDoGemini = (erro) => {
      if (erro.code !== 'sem_chave') this.mostrarFala(avisoDaVoz(erro).texto, ['Ver a voz', () => this.ajustes.abrir('voz')]);
      this.ajustes.pintar();
    };
    this.audio.onNothingHeard = () => {
      if (!this.conversa || this.conversaPaused) return;
      this.emptyHeard += 1;
      if (this.emptyHeard >= 3) pausar('Não entendi nada três vezes.');
      else this.resumeListeningSoon();
    };
    this.audio.onIdleTimeout = () => {
      // Espera a escuta fechar de vez: ela apaga a linha de baixo do Atom
      if (this.conversa) setTimeout(() => pausar('Um minuto sem ouvir você.'), 300);
    };
  }

  /** Continuar ouvindo: depois de responder, o Atom volta a ouvir sozinho. */
  ligarConversa(sim) {
    if (this.liveOn && sim) { this.liveBlockedNotice(); this.ajustes.pintar(); return; }
    this.conversa = sim;
    try { localStorage.setItem('atom_conversa', sim ? '1' : '0'); } catch (e) {}
    this.audio.idleLimit = sim ? 600 : 0;
    this.conversaPaused = false;
    this.pintarBotoes();
    this.ajustes.pintar();
    if (sim && !this.atomBusy() && !this.audio.isListening) this.stopAndListen();
  }

  /** Volta a ouvir depois que o Atom termina. */
  resumeListeningSoon() {
    if (this.liveOn || !this.conversa || this.conversaPaused) return;
    clearTimeout(this.resumeTimer);
    this.resumeTimer = setTimeout(() => {
      if (!this.conversa || this.conversaPaused || this.atomBusy() || this.audio.isListening || this.audio.isTranscribing) return;
      this.audio.holdToTalk = false;
      this.audio.startListening().then(() => this.pintarBotoes());
    }, 400);
  }

  /* ==========================================================================
     AO VIVO (Gemini ou GPT, ligacoes.js): voz em tempo real, você interrompe falando
     ========================================================================== */

  setupLive() {
    this.liveOn = false;
    this.ligacao = { custo: 0, semPreco: 0 }; // quanto custou a ligação em andamento
    this.quem = LIGACOES[0]; // quem atende
    this.live = this.criarLive();
  }

  criarLive() {
    const live = new this.quem.Classe({
      onState: (st) => {
        if (!this.liveOn) return;
        if (st === 'SPEAKING') this.ultimoSom = Date.now();
        if (st === 'LISTENING') this.conferirLimite(); // terminou a frase
        this.ferramenta = st === 'CONNECTING' ? 'Conectando' : '';
        this.reactor.setState({ CONNECTING: 'THINKING', LISTENING: 'LISTENING', SPEAKING: 'SPEAKING' }[st] || 'IDLE');
      },
      onUserText: (txt) => { this.ultimoSom = Date.now(); this.mostrarFala(`Você: "${txt}"`); },
      onAtomText: (txt) => { this.ultimoSom = Date.now(); this.mostrarFala(`Atom: ${txt}`); },
      onTurn: (u, a) => {
        if (u) { this.mensagens.pessoa(u); this.messages.push({ role: 'user', content: u }); }
        if (a) { this.mensagens.atom(a); this.messages.push({ role: 'assistant', content: a }); }
        this.saveConversation();
      },
      onUso: (uso) => {
        const custo = custoDe(uso);
        if (custo === null) this.ligacao.semPreco++; else this.ligacao.custo += custo;
        gasto.anotar(uso, 'aovivo');
      },
      onToolCall: (calls) => calls.forEach((c) => this.rodarNoAoVivo(c, live)),
      onMouth: (v) => this.reactor.setAudioLevel(v),
      onEnding: () => { this.liveAcabando = true; this.mostrarFala(`O Ao vivo desliga em instantes: é o limite de tempo ${servico(this.live.provider, 'd')}.`); },
      onFallback: (codigo) => this.logTerminal(`[AO VIVO]: o modelo mais novo não abriu (${codigo}). Tentando outro...`, 'sys'),
      onError: (erro) => this.caiuOAoVivo(erro, 'Não consegui ligar o Ao vivo.'),
      onClose: (erro) => this.caiuOAoVivo(erro, this.liveAcabando ? 'O Ao vivo chegou ao limite de tempo.' : 'O Ao vivo caiu.')
    });
    live.pedido = this.quem.modelo; // vazio = o mais novo que a chave libera
    return live;
  }

  /** Funções que quem atende pode chamar (as mesmas ferramentas do modo normal). */
  liveFunctions() {
    const S = (d) => ({ type: 'STRING', description: d });
    const f = (name, description, props = {}, required = []) => ({
      name, description,
      parameters: { type: 'OBJECT', properties: props, ...(required.length ? { required } : {}) }
    });
    const list = [
      f('buscar_artigos', 'Busca artigos científicos no arXiv (arxiv.org). Use sempre que pedirem artigo, paper ou pesquisa acadêmica.',
        { assunto: S('Assunto dos artigos, em português ou inglês'), quantidade: { type: 'INTEGER', description: 'Quantos artigos (1 a 5)' } }, ['assunto']),
      f('pesquisar_web', 'Pesquisa na web e devolve títulos, sites e trechos.', { consulta: S('O que pesquisar') }, ['consulta']),
      f('ler_pagina', 'Lê o conteúdo de uma página da web.', { url: S('Endereço completo da página') }, ['url']),
      f('salvar_arquivo_markdown', 'Salva um arquivo Markdown (.md) que a pessoa pode baixar. Escreva o conteúdo completo, com títulos e tópicos.',
        { titulo: S('Título do arquivo'), conteudo: S('Conteúdo completo em Markdown') }, ['titulo', 'conteudo']),
      f('abrir_site', 'Abre um site no navegador da pessoa. Se o navegador não deixar abrir sozinho, aparece um botão na tela.', { url: S('Endereço do site') }, ['url']),
    ];
    if (this.vault.ready) {
      list.push(f('procurar_nas_notas', 'Procura nas notas do Obsidian (vault) da própria pessoa e devolve o texto delas. Use quando ela falar das notas, anotações ou vault.',
        { assunto: S('Palavras principais do assunto, sem frases') }, ['assunto']));
    }
    if (!this.isWeb) {
      list.push(
        f('abrir_aplicativo_no_pc', 'Abre um aplicativo do Windows (calculadora, bloco de notas, vscode, explorer, paint...).', { nome: S('Nome do aplicativo') }, ['nome']),
        f('telemetria_do_pc', 'Mostra uso de CPU, memória e disco do PC.'),
        f('executar_comando_no_pc', 'Executa um comando no PowerShell/CMD do PC. A pessoa confirma na tela antes de ele rodar.', { comando: S('Comando') }, ['comando'])
      );
    }
    return list;
  }

  /**
   * Roda uma função pedida no Ao vivo e devolve o resultado assim que ele chega.
   * Cada uma anda sozinha: a conversa segue, e uma pesquisa lenta não segura as outras.
   */
  async rodarNoAoVivo(c, live) {
    const [label, detalhe] = {
      procurar_nas_notas: ['Procurando nas suas notas', c.args?.assunto], buscar_artigos: ['Procurando artigos no arXiv', c.args?.assunto],
      pesquisar_web: ['Pesquisando na internet', c.args?.consulta], ler_pagina: ['Lendo a página', c.args?.url],
      salvar_arquivo_markdown: ['Salvando o arquivo'], abrir_site: ['Abrindo o site'], abrir_aplicativo_no_pc: ['Abrindo o aplicativo'],
      telemetria_do_pc: ['Olhando os medidores do PC'], executar_comando_no_pc: ['Preparando o comando']
    }[c.name] || [c.name];
    this.logTerminal(`[AO VIVO · FUNÇÃO]: ${label} ${c.args ? JSON.stringify(c.args).slice(0, 120) : ''}`, 'cmd');
    this.ferramenta = label;
    this.pintarEstado();
    const demora = /^(procurar|buscar|pesquisar|ler)_/.test(c.name);
    const linha = demora ? this.mensagens.tarefa({ label, details: detalhe }) : null;
    const result = await this.resultadoNoAoVivo(c);
    linha?.pronta();
    if (this.ferramenta === label) { this.ferramenta = ''; this.pintarEstado(); }
    if (live.active) live.responder(c, result);
    else if (this.liveOn && demora) this.live.contarDepois(c.name, result); // a voz foi trocada no meio da pesquisa
  }

  async resultadoNoAoVivo(c) {
    this.ultimoSom = Date.now();
    let result;
    try {
      if (c.name === 'procurar_nas_notas') return await this.vault.liveTool(c.args);
      const res = await fetch('/api/live/tool', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: c.name, args: c.args || {}, session_key: chaveDe('google'), autonomous: !this.isWeb && el('autonomous-toggle').checked })
      });
      result = await res.json();
      (result.usos || []).forEach((uso) => gasto.anotar(uso));
      delete result.usos; // isto é para a tela, não para o Gemini
    } catch (e) {
      return { ok: false, erro: 'Falha de conexão com o servidor do Atom.' };
    }
    if (result?.client_action === 'open_url') {
      if (!linkSeguro(result.url)) return { ok: false, erro: 'Esse endereço não é um site.' };
      return this.abrirSite(result.url) ? { ok: true, abriu: result.url }
        : { ok: false, aguardando: 'O navegador não deixou abrir sozinho. Apareceu o botão Abrir site na tela: peça para a pessoa tocar nele. Não diga que abriu.' };
    }
    if (result?.requires_confirmation) {
      this.pedirSimNoAoVivo(result);
      return { ok: false, aguardando: 'O pedido apareceu na tela. Diga para a pessoa tocar em Rodar se quiser mesmo. O resultado chega depois.' };
    }
    if (c.name === 'salvar_arquivo_markdown' && result?.ok) {
      this.rememberFile({ filename: result.arquivo, title: result.titulo, content: result.content });
      const balao = this.mensagens.chegando();
      balao.arquivo(this.dadosDoArquivo(result.arquivo, result.titulo));
      balao.fechar('');
      this.logTerminal(`[ARQUIVO SALVO]: ${result.arquivo}`, 'sys');
      this.loadResearches();
      delete result.content; // não precisa mandar o arquivo inteiro de volta para o Gemini
    }
    return result;
  }

  /**
   * Abre um site em outra aba. Sem um toque da pessoa o navegador costuma segurar a aba nova:
   * aí o botão "Abrir site" aparece na conversa e embaixo do Atom. Devolve se abriu de verdade.
   */
  abrirSite(url) {
    const aba = window.open('about:blank', '_blank');
    if (aba) {
      aba.opener = null; // o site aberto não pode mexer no Atom
      aba.location.replace(url);
      this.logTerminal(`[SITE]: abri ${url}`, 'sys');
      return true;
    }
    this.logTerminal(`[SITE]: o navegador segurou ${url}. O botão Abrir site está na conversa.`, 'sys');
    this.mensagens.site(url);
    this.mostrarFala('O navegador não deixou abrir sozinho.', ['Abrir site', () => window.open(url, '_blank', 'noopener')]);
    return false;
  }

  /** Comando pedido por voz: o mesmo cartão da conversa. O Gemini fica sabendo do resultado depois do sim. */
  pedirSimNoAoVivo({ confirm_id: id, command }) {
    const contar = (paraOGemini, paraAConversa) => {
      if (this.liveOn && this.live.aceitaTexto) this.live.sendText(paraOGemini); else this.dizerNaConversa(paraAConversa);
    };
    const balao = this.mensagens.chegando();
    balao.permissao({
      comando: command,
      aoRodar: async () => {
        const res = await JarvisAPI.runCommand(id);
        const saida = String(res.stdout || res.stderr || res.error || 'O comando não mostrou nada.').trim().slice(0, 1500);
        this.logTerminal(`[SAÍDA]: ${saida.slice(0, 160)}`, 'out');
        contar(`Eu confirmei o comando "${command}" e ele rodou. Resultado: ${saida}. Me conte o resultado em uma frase.`, `Rodei o comando. Resultado:\n\n\`\`\`\n${saida}\n\`\`\``);
      },
      aoNao: () => contar('Não quero rodar esse comando.', 'Certo, não rodei o comando.')
    });
    balao.fechar('');
  }

  toggleLive() {
    if (this.preparando) return;
    const aberto = !el('balao-live').hidden && el('balao-live').dataset.de === 'live';
    this.fecharBalaoDoLive();
    if (this.liveOn) { this.stopLive(); return; }
    if (aberto) return;
    if (!LIGACOES.some((l) => this.podeLigar(l))) { this.abrirBalaoDoLive(true); return; }
    this.escolherQuemAtende();
  }

  /** As pagas, no site, só com a chave da própria pessoa. */
  podeLigar({ provider, paga }) {
    return (provider === 'google' && !paga) || !this.isWeb ? this.hasKeyFor(provider) : !!chaveDe(provider);
  }

  /** Antes de cada ligação: quem pode atender e quanto custa. Tocar em um já liga. */
  escolherQuemAtende() {
    this.abrirBalao('live', { titulo: 'Quem atende?', texto: 'Custo estimado de 10 minutos de ligação. No uso grátis do Google, o Gemini não é cobrado.' });
    const lista = el('balao-live-opcoes');
    lista.replaceChildren(...LIGACOES.map((l) => {
      const pode = this.podeLigar(l);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'quem';
      b.innerHTML = `<span>${l.nome}<small>${pode ? l.nota : `Pôr chave ${servico(l.provider, 'd')}`}</small></span><b>${custoDeDez(l)}</b>`;
      b.addEventListener('click', () => { this.fecharBalaoDoLive(); if (pode) this.ligarPara(l); else this.ajustes.abrir('chaves'); });
      return b;
    }));
    lista.hidden = false;
    this.posicionarBalaoDoLive();
    lista.firstElementChild.focus({ preventScroll: true, focusVisible: false });
  }

  ligarPara(quem) {
    if (this.pararNoLimite(() => this.ligarPara(quem))) return;
    this.startLive(quem);
    if (!ler('live_explicado')) { guardar('live_explicado', true); this.abrirBalaoDoLive(false); }
  }

  /** Balão que sai do botão Ao vivo: diz o que falta para ligar ou, na primeira vez, o que o modo faz. */
  abrirBalaoDoLive(semChave) {
    this.abrirBalao('live', semChave ? {
      titulo: 'O Ao vivo precisa de uma chave',
      texto: 'Com ele a gente conversa por voz na hora, e você pode me interromper falando. A chave do Google tem uso grátis. A da OpenAI também serve, mas é paga.',
      botao: 'Pôr chave do Google', acao: () => this.ajustes.abrir('chaves')
    } : {
      titulo: 'Você está no Ao vivo',
      texto: `É só falar, sem tocar em nada. Pode me interromper${this.quem.provider === 'meta' ? '' : ' e pedir pesquisas'}. Para sair, toque em Encerrar.`
    });
    el('balao-live-fechar').focus({ preventScroll: true, focusVisible: false });
  }

  /** O Atom falou com a voz do navegador porque a economia de dados segurou a dele: oferece baixar, uma vez só. */
  avisarDaVozPorBaixar() {
    if (ler('voz_economia_avisada') || this.modos.modo !== 'conversa' || this.ajustes.aberto || !el('balao-live').hidden) return;
    guardar('voz_economia_avisada', true);
    // Não pega o foco: a pessoa pode estar escrevendo
    this.abrirBalao('voz', {
      titulo: 'Esta ainda não é a minha voz',
      texto: `A economia de dados está ligada, então falei com a do navegador. A minha tem ${emMB(TOTAL)} MB e baixa uma vez só.`,
      botao: 'Baixar a voz do Atom',
      acao: () => {
        this.audio.vozAtom.garantir({ insistir: true });
        this.mostrarFala(BAIXANDO_A_VOZ);
      }
    });
  }

  /** Com botão, é vermelho: falta alguma coisa. `de` = quem abriu, para a ponta mirar o lugar certo. */
  abrirBalao(de, { titulo, texto, botao, acao }) {
    const balao = el('balao-live');
    balao.dataset.de = de;
    balao.setAttribute('role', de === 'live' ? 'dialog' : 'alert');
    el('balao-live-titulo').textContent = titulo;
    el('balao-live-texto').textContent = texto;
    el('balao-live-opcoes').hidden = true;
    el('balao-live-chave').textContent = botao || '';
    el('balao-live-chave').hidden = !botao;
    this.acaoDoBalao = acao;
    balao.classList.toggle('is-falta', !!botao);
    balao.hidden = false;
    this.posicionarBalaoDoLive();
  }

  /** Em cima do botão no PC, embaixo dele no topo do celular; a ponta sempre mira o botão. */
  posicionarBalaoDoLive() {
    const balao = el('balao-live');
    if (balao.hidden) return;
    const alvos = balao.dataset.de === 'gasto' ? [...document.querySelectorAll('.gasto')]
      : balao.dataset.de === 'voz' ? [el('tts-toggle-btn'), el('atom-char')] : [el('live-toggle-btn'), document.querySelector('.palco-atalhos [data-acao="live"]')];
    const botao = alvos.find((b) => b?.offsetParent);
    balao.classList.toggle('sem-ponta', !botao);
    balao.style.maxHeight = '';
    const w = balao.offsetWidth;
    let h = balao.offsetHeight;
    const r = botao?.getBoundingClientRect() || { left: innerWidth / 2, width: 0, top: (innerHeight + h) / 2, bottom: 0 };
    const meio = r.left + r.width / 2;
    // O da voz abre para a direita: centralizado, taparia o botão de parar a fala
    const x = Math.max(16, Math.min(balao.dataset.de === 'voz' ? r.left - 8 : meio - w / 2, innerWidth - w - 24));
    // Não cabe em cima: vai para o lado com mais espaço, e a lista rola
    const [emCima, emBaixo] = [r.top - 40, innerHeight - r.bottom - 32];
    const embaixo = h > emCima && (emBaixo > emCima || h <= emBaixo);
    if (botao) { h = Math.min(h, embaixo ? emBaixo : emCima); balao.style.maxHeight = `${h}px`; }
    balao.classList.toggle('is-embaixo', embaixo);
    balao.classList.toggle('x-na-esquerda', embaixo && meio > x + w - 60); // a ponta não pode cair em cima do X
    balao.style.left = `${x}px`;
    balao.style.top = `${embaixo ? r.bottom + 16 : r.top - h - 16}px`;
    balao.style.setProperty('--ponta', `${meio - x}px`);
  }

  fecharBalaoDoLive() { el('balao-live').hidden = true; }

  liveSystemPrompt() {
    const recent = this.messages.slice(-8)
      .map((m) => `${m.role === 'user' ? 'Operador' : 'Atom'}: ${String(m.content).replace(/\s+/g, ' ').slice(0, 400)}`)
      .join('\n');
    return [
      'Você é o A.T.O.M., assistente de voz criado por Rubens Mota. O nome é MOTA, o sobrenome dele, ao contrário.',
      'Fale sempre em português do Brasil, de forma natural, simpática e curta, como numa conversa falada: frases curtas, sem listas, sem markdown e sem ler links em voz alta.',
      'Se a pessoa começar a falar enquanto você fala, pare e escute.',
      'As funções rodam em segundo plano: enquanto uma pesquisa não volta, continue conversando sobre o que a pessoa quiser. Quando o resultado chegar, conte, mesmo que o assunto já seja outro. Nunca invente o resultado antes de ele chegar.',
      'Só diga que um site abriu se a função responder que abriu.',
      `Para fatos atuais, use ${this.live.provider === 'google' ? 'a busca do Google' : 'a função pesquisar_web'} e diga de qual site veio a informação.`,
      'Você tem funções: buscar_artigos (artigos científicos no arXiv; "artigo" sempre quer dizer isso), pesquisar_web, ler_pagina, salvar_arquivo_markdown (escreva o conteúdo completo em Markdown) e abrir_site.' + (this.isWeb ? '' : ' No PC também: abrir_aplicativo_no_pc, telemetria_do_pc e executar_comando_no_pc.'),
      'Use as funções sempre que pedirem essas coisas, avise rapidinho que vai fazer ("vou buscar no arXiv") e, ao responder, diga o site de onde veio cada fonte.',
      '"Arquivo X" ou "archive" na fala é o arXiv; "dossiê" ou "do CI" é arquivo Markdown.',
      this.isScreenSharing ? 'A pessoa está compartilhando a tela com você: você recebe imagens dela de tempos em tempos.' : '',
      recent ? `Conversa até agora:\n${recent}` : ''
    ].filter(Boolean).join('\n');
  }

  async startLive(quem = this.quem) {
    if (this.liveOn || !this.podeLigar(quem) || this.pararNoLimite(() => this.startLive(quem))) return;
    this.quem = quem;
    this.live = this.criarLive();
    // Para o modo normal antes: nada de duas vozes ao mesmo tempo
    this.pararResposta();
    this.fecharQuadro();
    this.mostrarFala(null);
    this.audio.stopSpeaking(true);
    if (this.audio.isListening) { this.audio.discardNext = true; this.audio.stopListening(); }
    this.conversaPaused = true;
    clearTimeout(this.resumeTimer);

    this.liveOn = true;
    this.ligacao = { custo: 0, semPreco: 0 };
    this.liveAcabando = false;
    this.audio.blocked = true; // trava a fala normal enquanto o Ao vivo estiver ligado
    document.documentElement.dataset.live = '1';
    this.pintarBotoes();
    this.logTerminal('[AO VIVO]: ligando. Fale à vontade; se você falar, ele para para ouvir. Esc ou L desliga.', 'cmd');
    await this.conectarAoVivo();
  }

  /** Trocou a voz com o Ao vivo ligado: liga de novo com ela, sem perder o fio da conversa. */
  async religarAoVivo() {
    if (!this.liveOn) return;
    this.live.fecharVez();
    this.live.stop(true);
    this.live = this.criarLive();
    this.liveAcabando = false;
    this.mostrarFala('Trocando a voz');
    await this.conectarAoVivo();
  }

  async conectarAoVivo() {
    const { live } = this;
    const voice = live.provider === 'openai' ? ler('voz_gpt') : this.audio.liveVoice;
    await live.start({ voice, systemPrompt: this.liveSystemPrompt(), sessionKey: chaveDe(live.provider), functions: this.liveFunctions(), economia: ler('gastar_menos') });
    if (!this.liveOn || !live.active || live !== this.live) return;
    this.logTerminal(`[AO VIVO]: conectado (${this.live.model}).`, 'sys');
    this.mostrarFala('Pode falar');
    this.pintarEstado(); // agora já se sabe qual modelo atendeu
    this.ultimoSom = Date.now();
    clearInterval(this.silencioTimer);
    this.silencioTimer = setInterval(() => this.desligarNoSilencio(), 5000);
    clearInterval(this.liveFrameTimer);
    this.liveFrameTimer = setInterval(() => {
      if (this.liveOn && this.isScreenSharing) this.live.sendFrame(this.captureScreenFrame());
    }, 1500);
  }

  /** Gastar menos: ligação esquecida aberta pode continuar sendo cobrada. Ninguém falou por 2 minutos, desliga. */
  desligarNoSilencio() {
    const contaNoSilencio = !!this.live.porMinuto; // cobra por minuto ligado: desliga sempre
    if (!this.liveOn || !(ler('gastar_menos') || contaNoSilencio) || this.live.playing || Date.now() - this.ultimoSom < 120000) return;
    this.live.fecharVez();
    this.stopLive();
    this.mostrarFala('Desliguei o Ao vivo depois de 2 minutos de silêncio, para gastar menos.', ['Religar', () => this.startLive()]);
  }

  stopLive() {
    if (!this.liveOn) return;
    this.liveOn = false;
    this.ferramenta = '';
    this.audio.blocked = false;
    delete document.documentElement.dataset.live;
    clearInterval(this.liveFrameTimer);
    clearInterval(this.silencioTimer);
    this.live.stop(true);
    this.mostrarFala(null);
    this.reactor.setAudioLevel(null);
    this.reactor.setState('IDLE');
    this.pintarBotoes();
    this.logTerminal('[AO VIVO]: desligado.', 'sys');
  }

  /** Não ligou ou caiu no meio: desliga tudo e diz o que houve, com Religar. */
  caiuOAoVivo(erro, frase) {
    if (!this.liveOn) return;
    this.stopLive();
    if (erro.code === 'microfone') { this.mostrarQuadroDoMicrofone(erro.nome, () => this.startLive()); return; }
    this.reactor.flash('confuso', 2500);
    const { texto, botoes } = this.avisoDe(erro);
    const trocarChave = botoes.find(([, acao]) => acao === 'chaves');
    const motivo = this.liveAcabando || erro.code === 'servico_fora' ? ''
      : erro.code === 'sem_internet' ? ' Você está sem internet.' : ` ${texto}`;
    this.mostrarFala(`${frase}${motivo}`, trocarChave ? [trocarChave[0], () => this.agir('chaves')] : ['Religar', () => this.startLive()]);
  }

  liveBlockedNotice() {
    const now = Date.now();
    if (now - (this.lastLiveNotice || 0) < 3000) return;
    this.lastLiveNotice = now;
    this.mostrarFala('O Ao vivo já está ouvindo: é só falar.');
  }

  /* ==========================================================================
     CONVERSAS SALVAS NO NAVEGADOR
     ========================================================================== */

  setupConversations() {
    el('history-close-btn').addEventListener('click', () => this.toggleHistory(false));
    const saved = Conversas.get(Conversas.currentId());
    if (saved) this.openConversation(saved.id, true);
    else this.startNewConversation(true);
  }

  novaConversa() {
    this.pararResposta();
    this.startNewConversation();
    this.audio.playToolBeep();
  }

  startNewConversation(silent = false) {
    this.conversationId = Conversas.newId();
    Conversas.setCurrent(this.conversationId);
    this.messages = [];
    this.mostrarConversa();
    if (!silent) this.reactor.flash('feliz', 1200);
  }

  openConversation(id, silent = false) {
    const conv = Conversas.get(id);
    if (!conv) return;
    this.pararResposta();
    this.conversationId = conv.id;
    Conversas.setCurrent(conv.id);
    this.messages = conv.messages.map((m) => ({ role: m.role, content: m.content }));
    this.mostrarConversa();
    if (!silent) this.audio.playToolBeep();
  }

  mostrarConversa() {
    this.falhou = null;
    this.mensagens.limpar();
    this.mensagens.saudacao(SAUDACAO);
    this.messages.forEach((m) => (m.role === 'user' ? this.mensagens.pessoa(m.content, { hora: false }) : this.mensagens.atom(m.content, { hora: false })));
    this.toggleHistory(false);
    this.fecharQuadro();
    this.pintarConversas();
  }

  saveConversation() {
    Conversas.save(this.conversationId, this.messages);
    this.pintarConversas();
  }

  /** O nome da conversa no topo e, se estiver aberto, o Histórico. */
  pintarConversas() {
    this.pintarEstado();
    document.body.classList.toggle('sem-historico', !Conversas.list().length);
    // Está escrevendo um nome novo ou decidindo se apaga: não mexe na lista debaixo da mão da pessoa
    const mexendo = el('history-list').querySelector('input, .is-main');
    if (!mexendo && !el('history-panel').classList.contains('hidden')) this.renderHistory();
  }

  toggleHistory(open = el('history-panel').classList.contains('hidden')) {
    const painel = el('history-panel');
    if (open === !painel.classList.contains('hidden')) return;
    if (open) {
      this.fecharGavetas(); // uma por vez
      this.renderHistory();
    }
    painel.classList.toggle('hidden', !open);
    el('history-btn').setAttribute('aria-expanded', String(open));
  }

  renderHistory() {
    const lista = el('history-list');
    const all = Conversas.list();
    if (!all.length) {
      lista.innerHTML = '<p class="nota">Nenhuma conversa ainda. Elas aparecem aqui quando você manda a primeira mensagem.</p>';
      return;
    }
    lista.replaceChildren(...all.map((c) => this.linhaDoHistorico(c)));
  }

  linhaDoHistorico(c) {
    const row = document.createElement('div');
    row.className = `historico-item${c.id === this.conversationId ? ' is-ativa' : ''}`;
    const n = c.messages.filter((m) => m.role === 'user').length;
    row.innerHTML = `
      <button type="button" class="historico-abrir"><span>${escapar(c.title)}</span><small>${dataPorExtenso(c.updated, true)} <em>· ${n} ${n === 1 ? 'pergunta' : 'perguntas'}</em></small></button>
      <div class="historico-botoes"></div>`;
    row.querySelector('.historico-abrir').addEventListener('click', () => this.openConversation(c.id));
    const botoes = row.querySelector('.historico-botoes');
    botoes.append(
      botao('Renomear', () => this.renomearConversa(row, c)),
      botao('Apagar', () => perguntarNaLinha(botoes, 'Apagar esta conversa?', () => this.apagarConversa(c.id), () => this.renderHistory()))
    );
    return row;
  }

  renomearConversa(row, c) {
    const input = document.createElement('input');
    input.className = 'campo';
    input.value = c.title;
    input.maxLength = 80;
    input.setAttribute('aria-label', 'Novo nome da conversa');
    row.querySelector('.historico-abrir').replaceWith(input);
    row.querySelector('.historico-botoes').remove();
    setTimeout(() => { input.focus(); input.select(); }, 0);
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      if (ok) Conversas.rename(c.id, input.value);
      this.renderHistory();
      this.pintarConversas();
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
  }

  apagarConversa(id) {
    const atual = id === this.conversationId;
    if (atual) this.pararResposta(); // antes de apagar: parar guarda o pedaço que já chegou
    Conversas.remove(id);
    this.audio.playToolBeep();
    if (atual) {
      this.startNewConversation(true);
      this.toggleHistory(true);
    } else {
      this.renderHistory();
      this.pintarConversas();
    }
  }

  renderMarkdown(text) {
    return markdownSeguro(text);
  }
}

// Inicializar aplicativo quando o DOM carregar
window.addEventListener('DOMContentLoaded', () => {
  window.jarvisApp = new JarvisApp();
});
