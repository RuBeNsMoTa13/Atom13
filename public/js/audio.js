/**
 * SISTEMA DE ÁUDIO & VOZ DO J.A.R.V.I.S.
 * - Efeitos sonoros futuristas sintetizados em tempo real via Web Audio API.
 * - Reconhecimento de fala híbrido de alta resiliência:
 *   1) Web Speech API nativo em tempo real (digita ao vivo no chat).
 *   2) Gravação direta de hardware (MediaRecorder) com envio para o backend STT (/api/audio/transcribe)
 *      para funcionamento 100% garantido no Brave, Edge, Chrome, Firefox e redes com bloqueio.
 * - Síntese de fala (TTS) com perfil vocal sci-fi do JARVIS.
 */

import { JarvisAPI } from './api.js';
import { avisoDoErro } from './avisos.js';
import { chaveDe, ler } from './preferencias.js';
import { gasto } from './gasto.js';
import { VozDoAtom, atePontoFinal } from './voz-atom.js';

export class JarvisAudio {
  constructor(onSpeechRecognized, onStateChange) {
    this.onSpeechRecognized = onSpeechRecognized;
    this.onStateChange = onStateChange;
    this.onLegenda = null;       // frase do que o microfone está fazendo ou entendeu; null = esconder
    this.onOuvindo = null;       // o que a pessoa já falou, palavra por palavra
    this.onMicError = null;      // o navegador não deixou usar o microfone (nome do erro)

    this.audioCtx = null;
    this.micStream = null;
    this.mediaRecorder = null;
    this.audioChunks = [];
    this.analyser = null;
    this.volumeTimer = null;

    this.isListening = false;
    this.isTranscribing = false;
    // Conversa: segurar para falar (não para no silêncio), limite de espera sem fala e avisos para o app
    this.holdToTalk = false;
    this.idleLimit = 0;          // em décimos de segundo; 0 = espera para sempre
    this.discardNext = false;
    this.isSpeakingNow = false;
    this.onSpeechDone = null;    // o Atom terminou de falar sem ser interrompido
    this.onNothingHeard = null;  // a escuta acabou sem nenhuma frase
    this.onIdleTimeout = null;   // ninguém falou dentro do limite
    this.onMouth = null;         // abertura da boca do Atom (0..1) seguindo a voz; null = solta
    this.hasSpoken = false;
    this.currentText = '';
    this.sfxEnabled = ler('efeitos');
    this.ttsEnabled = ler('voz_ligada');

    // TTS Config
    this.voiceRate = ler('voz_velocidade');
    this.voicePitch = ler('voz_tom');
    // Voz: "atom" (gerada no aparelho), "natural" (Gemini, no servidor) ou "navegador"; escolha salva neste navegador
    this.vozAtom = new VozDoAtom();
    this.falaCorrida = null;     // a resposta que já está sendo falada enquanto chega: { fala, dito }
    this.speechToken = 0;
    this.currentAudio = null;
    try {
      this.voiceEngine = localStorage.getItem('atom_voz_motor') || 'atom';
      this.geminiVoice = localStorage.getItem('atom_voz_gemini') || 'Fenrir';
      this.liveVoice = localStorage.getItem('atom_voz_aovivo') || this.geminiVoice;
    } catch (e) {
      this.voiceEngine = 'atom';
      this.geminiVoice = 'Fenrir';
      this.liveVoice = 'Fenrir';
    }
    this.falhaDoGemini = null;   // por que a voz do Gemini não saiu da última vez
    this.onFalhaDoGemini = null; // avisa o app na primeira falha, não a cada frase
    this.selectedVoice = null;
    this.voices = [];

    // STT Native Config
    this.recognition = null;

    this.initAudioContext();
    this.initSpeechSynthesis();
    this.initSpeechRecognition();
  }

  initAudioContext() {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) {
        this.audioCtx = new AudioContextClass();
      }
    } catch (e) {
      console.warn("Web Audio API não inicializado:", e);
    }
  }

  ensureAudioContext() {
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume();
    }
  }

  /* ==========================================================================
     SÍNTESE DE EFEITOS SONOROS SCI-FI (WEB AUDIO API)
     ========================================================================== */

  playStartupSFX() {
    if (!this.sfxEnabled || !this.audioCtx) return;
    this.ensureAudioContext();
    const ctx = this.audioCtx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.3);
    osc.frequency.exponentialRampToValueAtTime(440, now + 0.5);

    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.2, now + 0.1);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.6);
  }

  playToolBeep() {
    if (!this.sfxEnabled || !this.audioCtx) return;
    this.ensureAudioContext();
    const ctx = this.audioCtx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.setValueAtTime(780, now + 0.08);

    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.2);
  }

  playCancelSFX() {
    if (!this.sfxEnabled || !this.audioCtx) return;
    this.ensureAudioContext();
    const ctx = this.audioCtx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(120, now + 0.18);

    gain.gain.setValueAtTime(0.15, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.2);
  }

  playCompletionChime() {
    if (!this.sfxEnabled || !this.audioCtx) return;
    this.ensureAudioContext();
    const ctx = this.audioCtx;
    const now = ctx.currentTime;

    [660, 880, 1100].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.08);

      gain.gain.setValueAtTime(0.08, now + i * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.25);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now + i * 0.08);
      osc.stop(now + i * 0.08 + 0.25);
    });
  }

  playFocusWarningSFX() {
    if (!this.audioCtx) return;
    this.ensureAudioContext();
    const ctx = this.audioCtx;
    const now = ctx.currentTime;

    [520, 440].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = now + i * 0.14;

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.11, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.12);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start);
      osc.stop(start + 0.13);
    });
  }

  playFocusChimeSFX() {
    if (!this.audioCtx) return;
    this.ensureAudioContext();
    const ctx = this.audioCtx;
    const now = ctx.currentTime;

    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = now + i * 0.09;

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.09, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start);
      osc.stop(start + 0.29);
    });
  }

  /**
   * Despertador retrô de dois sinos: batidas metálicas rápidas e alternadas
   * (martelo indo de um sino ao outro), sintetizadas sem arquivo de áudio.
   * Retorna a duração em ms; stopRetroAlarmSFX() silencia na hora.
   */
  playRetroAlarmSFX(durationMs = 3600, style = 'classico', volume = 80) {
    if (!this.audioCtx || style === 'silencioso') return 0;
    this.stopRetroAlarmSFX();
    this.ensureAudioContext();
    const ctx = this.audioCtx;
    const startAt = ctx.currentTime + 0.02;
    // Cada modelo: frequências dos dois sinos, ritmo e timbre
    const styles = {
      classico:  { freqs: [1567.98, 2093.0], every: 0.078, type: 'sine',   partials: [[1, 0.16], [2.74, 0.07], [5.43, 0.03]], decay: 0.16 },
      grave:     { freqs: [783.99, 1046.5],  every: 0.11,  type: 'sine',   partials: [[1, 0.2], [2.74, 0.08], [5.43, 0.03]],  decay: 0.22 },
      agudo:     { freqs: [2093.0, 2637.02], every: 0.06,  type: 'sine',   partials: [[1, 0.13], [2.74, 0.06], [5.43, 0.025]], decay: 0.13 },
      campainha: { freqs: [1760.0, 1760.0],  every: 0.05,  type: 'sine',   partials: [[1, 0.15], [3.01, 0.06]],               decay: 0.1 },
      digital:   { freqs: [880.0, 880.0],    every: 0.25,  type: 'square', partials: [[1, 0.07]],                              decay: 0.14 },
      suave:     { freqs: [1046.5, 1318.51], every: 0.3,   type: 'sine',   partials: [[1, 0.18], [2.0, 0.05]],                decay: 0.45 },
    };
    const special = { flip: 1, nixie: 1, ketchup: 1, cristal: 1, cronometro: 1 };
    if (special[style]) {
      const master = ctx.createGain();
      master.gain.setValueAtTime(Math.max(0, Math.min(100, Number(volume) || 0)) / 100, startAt);
      master.connect(ctx.destination);
      this.retroAlarmMaster = master;
      const totalMs = this.scheduleClockSFX(style, ctx, master, startAt, durationMs / 1000);
      this.retroAlarmTimer = setTimeout(() => this.stopRetroAlarmSFX(), totalMs + 250);
      return totalMs;
    }
    const cfg = styles[style] || styles.classico;
    const strikes = Math.max(1, Math.floor(durationMs / 1000 / cfg.every));
    const master = ctx.createGain();
    master.gain.setValueAtTime(Math.max(0, Math.min(100, Number(volume) || 0)) / 100, startAt);
    master.connect(ctx.destination);
    this.retroAlarmMaster = master;

    for (let i = 0; i < strikes; i++) {
      const t = startAt + i * cfg.every;
      const base = cfg.freqs[i % 2];
      const wave = 0.75 + 0.25 * Math.sin((i / strikes) * Math.PI * 4);
      cfg.partials.forEach(([ratio, vol]) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = cfg.type;
        osc.frequency.setValueAtTime(base * ratio, t);
        gain.gain.setValueAtTime(vol * wave, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + cfg.decay);
        osc.connect(gain);
        gain.connect(master);
        osc.start(t);
        osc.stop(t + cfg.decay + 0.01);
      });
    }
    const totalMs = Math.round(strikes * cfg.every * 1000);
    this.retroAlarmTimer = setTimeout(() => this.stopRetroAlarmSFX(), totalMs + 250);
    return totalMs;
  }

  /** Sons próprios de cada relógio do Pomodoro (sintetizados, sem arquivos). */
  scheduleClockSFX(style, ctx, out, t0, dur) {
    const noiseBuf = () => {
      if (this._noiseBuf) return this._noiseBuf;
      const b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      return (this._noiseBuf = b);
    };
    const noise = (t, len, filterType, f1, f2, vol, q = 1) => {
      const src = ctx.createBufferSource(); src.buffer = noiseBuf();
      const fl = ctx.createBiquadFilter(); fl.type = filterType; fl.Q.value = q;
      fl.frequency.setValueAtTime(f1, t); fl.frequency.exponentialRampToValueAtTime(f2, t + len);
      const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
      src.connect(fl); fl.connect(g); g.connect(out);
      src.start(t, Math.random() * 0.5); src.stop(t + len + 0.02);
    };
    const tone = (t, type, f1, f2, len, vol, attack = 0.005) => {
      const o = ctx.createOscillator(); o.type = type;
      o.frequency.setValueAtTime(f1, t); if (f2 !== f1) o.frequency.exponentialRampToValueAtTime(f2, t + len);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.001, t + len);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + len + 0.02);
    };
    let t = t0;
    const end = t0 + dur;
    if (style === 'flip') {
      // Cartões caindo: cascata de "clac" secos
      while (t < end) {
        for (let i = 0; i < 6 && t < end; i++, t += 0.07) {
          noise(t, 0.035, 'bandpass', 3200, 1800, 0.9, 2.5);
          tone(t, 'square', 180, 90, 0.03, 0.08);
        }
        t += 0.3;
      }
    } else if (style === 'nixie') {
      // Válvula sobrecarregando: zumbido elétrico que pulsa + estalos
      for (; t < end; t += 0.6) {
        tone(t, 'sawtooth', 110, 104, 0.42, 0.12, 0.02);
        tone(t, 'square', 220, 210, 0.42, 0.04, 0.02);
        noise(t + 0.05, 0.05, 'highpass', 5000, 3000, 0.35);
        noise(t + 0.31, 0.04, 'highpass', 6000, 4000, 0.25);
      }
    } else if (style === 'ketchup') {
      // Tomate esmagado: "splosh" molhado + respingos (mesmo ritmo da animação de 1,8 s)
      for (; t < end; t += 1.8) {
        const hit = t + 0.36;
        tone(hit, 'sine', 140, 45, 0.22, 0.5);
        noise(hit, 0.3, 'lowpass', 2400, 160, 0.8, 4);
        [0.12, 0.2, 0.31, 0.45].forEach((d, i) => tone(hit + d, 'sine', 900 - i * 90, 320, 0.07, 0.18));
        noise(hit + 1.1, 0.25, 'lowpass', 900, 200, 0.3, 3); // tomate voltando (sucção)
      }
    } else if (style === 'cristal') {
      // Ampulheta: sininhos de vidro, calmos
      const notes = [1318.5, 1568, 1760, 2093, 1760, 1568];
      for (let i = 0; t < end; t += 0.42, i++) {
        const f = notes[i % notes.length];
        tone(t, 'sine', f, f, 1.2, 0.16);
        tone(t, 'sine', f * 2.76, f * 2.76, 0.5, 0.04);
        tone(t, 'sine', f * 5.4, f * 5.4, 0.25, 0.02);
      }
    } else if (style === 'cronometro') {
      // Cronômetro: bip-bip-bip-bip digital
      for (; t < end; t += 1) {
        for (let i = 0; i < 4; i++) tone(t + i * 0.12, 'square', 2093, 2093, 0.07, 0.08, 0.002);
      }
    }
    return Math.round(dur * 1000);
  }

  stopRetroAlarmSFX() {
    if (this.retroAlarmTimer) {
      clearTimeout(this.retroAlarmTimer);
      this.retroAlarmTimer = null;
    }
    if (this.retroAlarmMaster) {
      try {
        const now = this.audioCtx ? this.audioCtx.currentTime : 0;
        this.retroAlarmMaster.gain.cancelScheduledValues(now);
        this.retroAlarmMaster.gain.setValueAtTime(this.retroAlarmMaster.gain.value, now);
        this.retroAlarmMaster.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
        const master = this.retroAlarmMaster;
        setTimeout(() => { try { master.disconnect(); } catch (e) {} }, 90);
      } catch (e) {}
      this.retroAlarmMaster = null;
    }
  }

  /* ==========================================================================
     RECONHECIMENTO DE FALA (STT) - MOTOR HÍBRIDO NATIVO + HARDWARE BACKEND
     ========================================================================== */

  initSpeechRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      console.info("Web Speech API nativo não disponível neste browser. O sistema usará o gravador de hardware com backend STT.");
      return;
    }

    try {
      this.recognition = new SpeechRecognition();
      this.recognition.lang = 'pt-BR';
      this.recognition.continuous = true;
      this.recognition.interimResults = true;

      this.recognition.onresult = (event) => {
        let interim = '';
        let finalTranscript = '';

        for (let i = 0; i < event.results.length; ++i) {
          const item = event.results[i];
          if (item.isFinal) {
            finalTranscript += item[0].transcript + ' ';
          } else {
            interim += item[0].transcript;
          }
        }

        const text = (finalTranscript + interim).trim();

        // ESCRITA AO VIVO NO CAMPO DO CHAT!
        if (text) {
          this.currentText = text;
          this.hasSpoken = true;

          if (this.onOuvindo) this.onOuvindo(text);
          this.legenda(`"${text}"`);
        }
      };

      this.recognition.onerror = (event) => {
        console.warn("SpeechRecognition nativo aviso/erro:", event.error);
        // Não travar: o gravador continua e o servidor transcreve. Erros que não passam sozinhos
        // (sem rede para o serviço do navegador, bloqueado) não devem ficar reiniciando em loop.
        if (['network', 'not-allowed', 'service-not-allowed', 'audio-capture'].includes(event.error)) {
          this.nativeBroken = true;
        }
      };

      this.recognition.onend = () => {
        // Se ainda estamos escutando e o browser finalizou a sessão nativa antes da hora, tentar reiniciar
        if (this.isListening && this.recognition && !this.nativeBroken) {
          try {
            this.recognition.start();
          } catch (e) {}
        }
      };
    } catch (e) {
      console.warn("Erro ao configurar SpeechRecognition nativo:", e);
      this.recognition = null;
    }
  }

  async toggleListening() {
    if (this.isListening) {
      await this.stopListening();
    } else {
      await this.startListening();
    }
  }

  async startListening() {
    if (this.blocked) { if (this.onBlocked) this.onBlocked(); return; } // modo Live ligado: fala normal travada
    this.ensureAudioContext();
    this.stopSpeaking();

    if (this.isListening || this.isTranscribing || this.abrindoMicrofone) return;

    this.currentText = '';
    this.hasSpoken = false;
    this.audioChunks = [];
    this.dropTranscription = false;
    this.abrindoMicrofone = true;

    // 1. Obter Stream do Microfone de Hardware
    try {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });
    } catch (err) {
      console.warn("Erro ao acessar microfone:", err);
      this.abrindoMicrofone = false;
      this.holdToTalk = false;
      this.legenda(null);
      // Sem https o navegador nem oferece o microfone
      if (this.onMicError) this.onMicError(err.name === 'TypeError' ? 'NotAllowedError' : err.name);
      return;
    }

    this.abrindoMicrofone = false;
    this.isListening = true;
    this.legenda('Pode falar');
    if (this.onStateChange) this.onStateChange('LISTENING');
    this.playToolBeep();

    // 2. Conectar AnalyserNode para medir volume em tempo real & verificar som real
    try {
      this.ensureAudioContext();
      const source = this.audioCtx.createMediaStreamSource(this.micStream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 2048;
      source.connect(this.analyser);
      this.startVolumeMonitor();
    } catch (e) {
      console.warn("AnalyserNode não inicializado:", e);
    }

    // 3. Iniciar Gravador de Hardware (MediaRecorder para Fallback de Alta Precisão)
    try {
      let mimeType = '';
      if (typeof MediaRecorder !== 'undefined') {
        if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) {
          mimeType = 'audio/webm;codecs=opus';
        } else if (MediaRecorder.isTypeSupported('audio/webm')) {
          mimeType = 'audio/webm';
        } else if (MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')) {
          mimeType = 'audio/ogg;codecs=opus';
        }

        const options = mimeType ? { mimeType } : {};
        this.mediaRecorder = new MediaRecorder(this.micStream, options);
        this.audioChunks = [];

        this.mediaRecorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            this.audioChunks.push(e.data);
          }
        };

        this.mediaRecorder.start(100); // Coletar fatias a cada 100ms
      }
    } catch (e) {
      console.warn("MediaRecorder falhou ao iniciar:", e);
    }

    // 4. Iniciar SpeechRecognition Nativo (Web Speech API)
    this.nativeBroken = false;
    if (this.recognition) {
      try {
        this.recognition.start();
      } catch (e) {
        // Ignorar se já iniciado
      }
    }
  }

  startVolumeMonitor() {
    if (!this.analyser) return;

    const dataArray = new Float32Array(this.analyser.fftSize);
    let silenceCount = 0;
    let zeroCount = 0;
    let floor = null; // ruído de fundo do ambiente, aprendido enquanto ouve

    const checkVolume = () => {
      if (!this.isListening) return;

      const vol = JarvisAudio.micLevel(this.analyser, dataArray);
      floor = floor === null ? vol : Math.min(floor + 0.15, vol);
      this.lastMicLevel = vol;

      // Fala = bem acima do ruído de fundo
      if (vol > Math.max(18, floor + 14)) {
        this.hasSpoken = true;
        silenceCount = 0;
        zeroCount = 0;

        if (!this.currentText) this.legenda('Ouvindo você');
      } else {
        if (!this.hasSpoken) {
          zeroCount++;
          if (this.idleLimit && zeroCount >= this.idleLimit && !this.holdToTalk) {
            this.discardNext = true;
            this.stopListening();
            if (this.onIdleTimeout) this.onIdleTimeout();
            return;
          }
          // 3 segundos de silêncio absoluto
          if (zeroCount === 30) this.legenda('Ainda não ouvi você. Fale mais perto ou veja se o microfone está no mudo');
        } else {
          silenceCount++;
          // Se o usuário falou e agora ficou em silêncio por ~1.6 segundos (16 * 100ms)
          if (silenceCount >= 16 && !this.holdToTalk) {
            this.stopListening();
            return;
          }
        }
      }

      this.volumeTimer = setTimeout(checkVolume, 100);
    };

    checkVolume();
  }

  async stopListening() {
    if (!this.isListening) return;
    this.isListening = false;
    clearTimeout(this.volumeTimer);

    // 1. Parar reconhecimento nativo
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch (e) {}
    }

    // 2. Parar gravador de hardware
    const recorder = this.mediaRecorder;
    const stream = this.micStream;

    const stopHardwarePromise = new Promise((resolve) => {
      if (recorder && recorder.state !== 'inactive') {
        recorder.onstop = () => {
          if (stream) {
            stream.getTracks().forEach(t => t.stop());
          }
          resolve();
        };
        recorder.stop();
      } else {
        if (stream) {
          stream.getTracks().forEach(t => t.stop());
        }
        resolve();
      }
    });

    await stopHardwarePromise;
    this.holdToTalk = false;

    // Escuta encerrada por falta de fala: descarta sem mandar nada
    if (this.discardNext) {
      this.discardNext = false;
      this.currentText = '';
      this.legenda(null);
      if (this.onStateChange) this.onStateChange('IDLE');
      return;
    }

    // 3. Avaliar resultado do reconhecimento
    const recognizedText = (this.currentText || '').trim();

    // Cenário A: O navegador já transcreveu texto via Web Speech API nativo
    if (recognizedText) {
      this.legenda(`"${recognizedText}"`, 1500);

      this.currentText = '';
      if (this.onStateChange) this.onStateChange('IDLE');
      if (this.onSpeechRecognized) {
        this.onSpeechRecognized(recognizedText);
      }
      return;
    }

    // Cenário B: Web Speech API nativo não transcreveu nada (Brave, silêncio do Google ou sem suporte)
    // Enviar o áudio captado do microfone para o backend Python JARVIS decodificar!
    if (this.audioChunks.length > 0) {
      const audioBlob = new Blob(this.audioChunks, { type: this.mediaRecorder?.mimeType || 'audio/webm' });

      // Se tiver dados de áudio reais (> 800 bytes)
      if (audioBlob.size > 800) {
        if (this.podeTranscrever && !this.podeTranscrever()) { // chegou ao limite de gasto do dia
          this.legenda(null);
          if (this.onStateChange) this.onStateChange('IDLE');
          return;
        }
        this.isTranscribing = true;
        if (this.onStateChange) this.onStateChange('THINKING');
        this.legenda('Entendendo o que você falou');

        try {
          // Converte para WAV no navegador: o servidor online não tem ffmpeg para ler WebM
          let upload = audioBlob;
          try { upload = await this.blobToWav(audioBlob); } catch (convErr) { console.warn('Conversão para WAV falhou, enviando original:', convErr); }
          const res = await JarvisAPI.transcribeAudio(upload, chaveDe('google'));
          this.isTranscribing = false;
          if (this.dropTranscription) {
            // Mandaram parar enquanto o servidor transcrevia: joga fora
            this.dropTranscription = false;
            this.legenda(null);
            if (this.onStateChange) this.onStateChange('IDLE');
            return;
          }

          if (res && res.success && res.text && res.text.trim()) {
            const finalSpoken = res.text.trim();
            this.legenda(`"${finalSpoken}"`, 1500);
            if (this.onOuvindo) this.onOuvindo(finalSpoken);

            if (this.onStateChange) this.onStateChange('IDLE');
            if (this.onSpeechRecognized) {
              this.onSpeechRecognized(finalSpoken);
            }
            return;
          } else {
            this.legenda(avisoDoErro({ provider: 'google', code: 'sem_fala', ...res }).texto, 5000);
          }
        } catch (postErr) {
          this.isTranscribing = false;
          console.error("Erro na transcrição de áudio:", postErr);
          this.legenda(avisoDoErro({ code: 'sem_fala' }).texto, 5000);
        }
      } else {
        this.legenda('Não ouvi nada. Segure o botão enquanto fala ou toque nele e fale', 3500);
      }
    } else {
      this.legenda(null);
    }

    if (this.onStateChange) this.onStateChange('IDLE');
    if (this.onNothingHeard) setTimeout(() => this.onNothingHeard(), 0);
  }

  /** Mostra embaixo do Atom o que o microfone está fazendo. `ms` = some sozinha depois desse tempo. */
  legenda(texto, ms = 0) {
    clearTimeout(this.legendaTimer);
    if (this.onLegenda) this.onLegenda(texto);
    if (texto && ms) this.legendaTimer = setTimeout(() => this.legenda(null), ms);
  }

  /** Converte o áudio gravado (WebM/Ogg) em WAV 16 kHz mono, que qualquer servidor entende. */
  async blobToWav(blob) {
    this.ensureAudioContext();
    const decoded = await this.audioCtx.decodeAudioData(await blob.arrayBuffer());
    const rate = 16000;
    const frames = Math.max(1, Math.ceil(decoded.duration * rate));
    const offline = new OfflineAudioContext(1, frames, rate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start();
    const pcm = (await offline.startRendering()).getChannelData(0);

    const buffer = new ArrayBuffer(44 + pcm.length * 2);
    const view = new DataView(buffer);
    const str = (o, t) => { for (let i = 0; i < t.length; i++) view.setUint8(o + i, t.charCodeAt(i)); };
    str(0, 'RIFF'); view.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVE');
    str(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    str(36, 'data'); view.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) {
      const v = Math.max(-1, Math.min(1, pcm[i]));
      view.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
    }
    return new Blob([buffer], { type: 'audio/wav' });
  }

  /**
   * Volume do microfone de 0 a 100 em escala de decibéis (como os medidores de áudio):
   * silêncio fica perto de 0, fala normal entre 50 e 80, grito perto de 100.
   * A conta antiga (média das frequências) quase nunca passava de 20%.
   */
  static micLevel(analyser, buf) {
    analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    const rms = Math.sqrt(sum / buf.length);
    const db = 20 * Math.log10(rms + 1e-8);
    return Math.max(0, Math.min(100, Math.round((db + 60) * 2)));
  }

  async testMicrophoneHardware(onProgress, onResult) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.ensureAudioContext();
      const source = this.audioCtx.createMediaStreamSource(stream);
      const analyser = this.audioCtx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);

      const dataArray = new Float32Array(analyser.fftSize);
      let maxVol = 0;
      let count = 0;

      const timer = setInterval(() => {
        const pct = JarvisAudio.micLevel(analyser, dataArray);
        if (pct > maxVol) maxVol = pct;
        count++;

        if (onProgress) onProgress(pct);

        if (count >= 25) { // 2.5 segundos de teste
          clearInterval(timer);
          stream.getTracks().forEach(t => t.stop());
          if (onResult) onResult(maxVol);
        }
      }, 100);
    } catch (e) {
      if (onResult) onResult(-1, e.name === 'TypeError' ? 'NotAllowedError' : e.name);
    }
  }

  /* ==========================================================================
     SÍNTESE VOCAL (TEXT-TO-SPEECH)
     ========================================================================== */

  initSpeechSynthesis() {
    if (!('speechSynthesis' in window)) {
      console.warn("SpeechSynthesis não suportado.");
      return;
    }

    const loadVoices = () => {
      const todas = window.speechSynthesis.getVoices();
      this.voices = vozesQueServem(todas);
      // Neste aparelho só há voz feminina ou de outra língua (iPhone): a do navegador sai das opções e fica só de reserva
      this.semVozDoNavegador = todas.length > 0 && !this.voices.length;
      this.selectedVoice = null;
      if (this.semVozDoNavegador && this.voiceEngine === 'navegador') this.voiceEngine = 'atom';
      if (this.semVozDoNavegador) this.onVozes?.();
      const select = document.getElementById('voice-select');
      if (!select) return;

      select.innerHTML = '';
      let defaultIdx = 0;

      // Prefere as marcadas como naturais (Edge "Online (Natural)", Google, neurais)
      const score = (v) => {
        const n = v.name.toLowerCase();
        let sc = 0;
        if (/natural|online|neural|google|premium|enhanced/.test(n)) sc += 8;
        if (/ant[oô]nio/.test(n)) sc += 4; // a preferida do Rubens, onde o navegador tiver
        return sc;
      };
      let bestScore = -1;
      this.voices.forEach((v, idx) => {
        const option = document.createElement('option');
        option.value = idx;
        option.textContent = v.name;
        const sc = score(v);
        if (sc >= 8) option.textContent += ' (mais natural)';
        if (sc > bestScore) { bestScore = sc; defaultIdx = idx; }
        select.appendChild(option);
      });
      try {
        const saved = localStorage.getItem('atom_voz_navegador');
        const i = this.voices.findIndex((v) => v.name === saved);
        if (i >= 0) defaultIdx = i;
      } catch (e) {}

      if (this.voices.length > 0) {
        select.value = defaultIdx;
        this.selectedVoice = this.voices[defaultIdx];
        this.onVozes?.();
      }
    };

    loadVoices();
    if (window.speechSynthesis.onvoiceschanged !== undefined) {
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }
  }

  /** Fala a resposta com a voz escolhida. Se ela não puder, com a do navegador. */
  speak(text) {
    if (!this.ttsEnabled || this.blocked) return false;
    this.stopSpeaking(true);
    const cleanText = this.cleanForSpeech(text);
    if (!cleanText) return false;
    this.isSpeakingNow = true;
    this.isPreview = false;
    this.startSpeech(cleanText);
    return true;
  }

  startSpeech(cleanText) {
    // A voz do Gemini é paga: no limite de gasto do dia, falo com a minha
    if (this.voiceEngine !== 'natural' || gasto.parado()) { this.falarAqui(cleanText); return; }
    const speaking = this.speakNatural(cleanText, this.geminiVoice);
    const token = this.speechToken;
    speaking.then(() => { this.falhaDoGemini = null; }, (erro) => {
      const nova = this.falhaDoGemini?.code !== erro.code;
      this.falhaDoGemini = erro;
      if (nova && this.onFalhaDoGemini) this.onFalhaDoGemini(erro);
      // Se mandaram parar enquanto o áudio era buscado, não começa a falar depois
      if (token !== this.speechToken) return;
      this.falarAqui(cleanText);
    });
  }

  /** Quem escolheu a do navegador ouve ela. Para todo o resto, a do Atom vem primeiro. */
  falarAqui(cleanText) {
    if (this.voiceEngine !== 'navegador') this.vozAtom.garantir();
    if (this.voiceEngine === 'navegador' && !this.isPreview) { this.speakBrowser(cleanText); return; }
    if (!this.vozAtom.atende || !this.audioCtx) {
      if (this.vozAtom.estado === 'falta' && !this.isPreview) this.onVozPorBaixar?.();
      this.speakBrowser(cleanText);
      return;
    }
    const fala = this.abrirFala(() => cleanText);
    fala.dizer(cleanText);
    fala.fim();
  }

  /** Abre uma fala com a voz do Atom. `texto` devolve o que dizer pela voz do navegador se ela falhar sem ter tocado. */
  abrirFala(texto) {
    const token = this.speechToken;
    const meu = () => token === this.speechToken;
    this.ensureAudioContext();
    const analisador = this.audioCtx.createAnalyser();
    analisador.fftSize = 512;
    analisador.smoothingTimeConstant = 0.2;
    analisador.connect(this.audioCtx.destination);
    // No iPhone, sem isto a voz sai muda quando a chave de silencioso está ligada. Com o microfone aberto, não mexe.
    if (navigator.audioSession && !this.isListening) navigator.audioSession.type = 'playback';
    return this.vozAtom.comecar(this.audioCtx, analisador, {
      ritmo: this.voiceRate,
      aoComecar: () => {
        if (!meu()) return;
        if (this.onStateChange) this.onStateChange('SPEAKING');
        this.seguirBoca(analisador, meu);
      },
      aoAcabar: () => { if (!meu()) return; this.soltarSessaoDeAudio(); this.stopMouth(); this.finishSpeech(token); },
      aoFalhar: (jaTocou) => {
        if (!meu()) return;
        this.falaCorrida = null;
        this.stopMouth();
        if (jaTocou) this.finishSpeech(token);
        else this.speakBrowser(texto());
      }
    });
  }

  soltarSessaoDeAudio() {
    if (navigator.audioSession?.type === 'playback') navigator.audioSession.type = 'auto';
  }

  /** A resposta ainda está chegando: a voz do Atom já vai falando as frases que fecharam. */
  falarEnquantoChega(textoAteAqui) {
    if (!this.ttsEnabled || this.blocked || this.voiceEngine !== 'atom' || !this.audioCtx) return;
    this.vozAtom.garantir();
    if (!this.vozAtom.atende) return;
    const limpo = this.cleanForSpeech(atePontoFinal(textoAteAqui));
    if (!limpo) return;
    if (!this.falaCorrida) {
      this.stopSpeaking(true);
      this.isSpeakingNow = true;
      this.isPreview = false;
      const corrida = this.falaCorrida = { dito: '', token: this.speechToken };
      corrida.fala = this.abrirFala(() => corrida.dito);
    }
    const { dito, fala, token } = this.falaCorrida;
    if (token !== this.speechToken || limpo.length <= dito.length || !limpo.startsWith(dito)) return;
    fala.dizer(limpo.slice(dito.length));
    this.falaCorrida.dito = limpo;
  }

  /** A resposta chegou inteira: fala só o que falta. false = não havia fala começada. */
  completarFala(textoInteiro) {
    const corrida = this.falaCorrida;
    this.falaCorrida = null;
    if (!corrida || corrida.token !== this.speechToken) return false;
    const limpo = this.cleanForSpeech(textoInteiro);
    if (limpo.startsWith(corrida.dito)) {
      corrida.fala.dizer(limpo.slice(corrida.dito.length));
      corrida.dito = limpo;
    }
    corrida.fala.fim();
    return true;
  }

  /** Fala alerta do Modo Foco sem acionar conversa contínua e mesmo com TTS do chat desligado. */
  speakAlert(text) {
    if (this.blocked) return false;
    this.stopSpeaking(true);
    const cleanText = this.cleanForSpeech(text);
    if (!cleanText) return false;
    this.isSpeakingNow = true;
    this.isPreview = true;
    this.startSpeech(cleanText);
    return true;
  }

  /** Fala um trecho e espera acabar: true = chegou ao fim, false = foi interrompido ou não deu para falar. */
  speakAndWait(text) {
    if (!this.speakAlert(text)) return Promise.resolve(false);
    return new Promise((resolve) => { this.onAlertDone = resolve; });
  }

  settleAlert(finished) {
    const done = this.onAlertDone;
    this.onAlertDone = null;
    if (done) done(finished);
  }

  /** O Atom está falando (ou buscando o áudio para falar)? */
  isSpeaking() {
    return this.isSpeakingNow || !!this.currentAudio || ('speechSynthesis' in window && window.speechSynthesis.speaking);
  }

  finishSpeech(token) {
    if (token !== this.speechToken) return;
    this.isSpeakingNow = false;
    if (this.onStateChange) this.onStateChange('IDLE');
    const preview = this.isPreview;
    this.isPreview = false;
    if (preview) this.settleAlert(true);
    else if (this.onSpeechDone) this.onSpeechDone();
  }

  cleanForSpeech(text) {
    return String(text || '')
      .replace(/\[TOOL:[^\]]+\]/g, '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/^[ \t|:-]+$/gm, '')        // a linha que separa o título da tabela
      .replace(/^[ \t]*[-+][ \t]+/gm, '')       // o tracinho da lista
      .replace(/[#*`_~>|]/g, '')
      .replace(/https?:\/\/\S+/g, 'link na web')
      .replace(/([\p{L}\p{N})"”])[ \t]*\n+/gu, '$1. ') // título ou item sem ponto: faz a pausa
      .replace(/\n+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /** Divide em pedaços curtos (frases) para a primeira parte começar a tocar rápido. */
  splitForSpeech(text, max = 280) {
    const sentences = text.match(/[^.!?;:]+[.!?;:]*\s*/g) || [text];
    const chunks = [];
    let cur = '';
    sentences.forEach((snt) => {
      if ((cur + snt).length > max && cur) { chunks.push(cur.trim()); cur = ''; }
      if (snt.length > max) {
        for (let i = 0; i < snt.length; i += max) chunks.push(snt.slice(i, i + max).trim());
      } else cur += snt;
    });
    if (cur.trim()) chunks.push(cur.trim());
    return chunks.filter(Boolean);
  }

  /** O áudio da voz natural. Quando não dá, o erro sai com o `code` que avisos.js entende. */
  async fetchNatural(text, voice) {
    const erro = (dados) => Object.assign(new Error('voz natural indisponível'), { provider: 'google', code: 'servico_fora' }, dados);
    let res;
    try {
      res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice, session_key: chaveDe('google') })
      });
    } catch (e) {
      throw erro({ code: navigator.onLine === false ? 'sem_internet' : 'servidor_fora' });
    }
    if (!res.ok) throw erro(await res.json().catch(() => ({})));
    const uso = res.headers.get('X-Atom-Uso');
    if (uso) gasto.anotar(JSON.parse(uso), 'voz');
    return URL.createObjectURL(await res.blob());
  }

  async speakNatural(text, voice) {
    const token = ++this.speechToken;
    const chunks = this.splitForSpeech(text);
    let next = this.fetchNatural(chunks[0], voice);
    let started = false;
    for (let i = 0; i < chunks.length; i++) {
      let url;
      try {
        url = await next;
      } catch (e) {
        if (!started) throw e; // nada tocou ainda: cai para a voz do navegador
        break;
      }
      if (token !== this.speechToken) { URL.revokeObjectURL(url); return; }
      if (i + 1 < chunks.length) next = this.fetchNatural(chunks[i + 1], voice);
      if (!started) { started = true; if (this.onStateChange) this.onStateChange('SPEAKING'); }
      await new Promise((resolve) => {
        const audio = new Audio(url);
        this.currentAudio = audio;
        audio.playbackRate = this.voiceRate || 1;
        this.trackMouth(audio);
        audio.onended = audio.onerror = () => { URL.revokeObjectURL(url); resolve(); };
        audio.play().catch(() => resolve());
      });
      if (token !== this.speechToken) return;
    }
    this.currentAudio = null;
    this.stopMouth();
    this.finishSpeech(token);
  }

  /** Mede o volume da voz que está tocando e abre a boca do Atom na mesma medida, quadro a quadro. */
  trackMouth(audio) {
    this.stopMouth(true);
    if (!this.onMouth || !this.audioCtx) return;
    // Se o contexto de áudio ainda estiver suspenso, ligar o som nele deixaria a voz muda: usa a animação automática
    if (this.audioCtx.state !== 'running') { this.ensureAudioContext(); this.onMouth(null); return; }
    try {
      const src = this.audioCtx.createMediaElementSource(audio);
      const an = this.audioCtx.createAnalyser();
      an.fftSize = 512;
      an.smoothingTimeConstant = 0.2;
      src.connect(an);
      an.connect(this.audioCtx.destination);
      this.seguirBoca(an, () => this.currentAudio === audio);
    } catch (e) {
      // Sem análise de áudio: a boca usa a animação automática
      this.onMouth(null);
    }
  }

  /** A boca segue o volume que passa pelo analisador enquanto `vale()` for verdade. */
  seguirBoca(an, vale) {
    if (!this.onMouth) return;
    cancelAnimationFrame(this.mouthRaf);
    const buf = new Uint8Array(an.fftSize);
    let level = 0;
    const tick = () => {
      if (!vale()) return;
      an.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) { const d = (buf[i] - 128) / 128; sum += d * d; }
      const rms = Math.sqrt(sum / buf.length);
      // abre rápido e fecha um pouco mais devagar, como uma boca de verdade
      const target = Math.min(1, Math.max(0, (rms - 0.02) * 4.5));
      level = target > level ? level + (target - level) * 0.7 : level + (target - level) * 0.35;
      this.onMouth(level);
      this.mouthRaf = requestAnimationFrame(tick);
    };
    this.onMouth(0);
    this.mouthRaf = requestAnimationFrame(tick);
  }

  stopMouth(keepOpen = false) {
    cancelAnimationFrame(this.mouthRaf);
    clearTimeout(this.mouthWordTimer);
    if (!keepOpen && this.onMouth) this.onMouth(null);
  }

  /** Amostra curta de uma voz (botão de ouvir em Ajustes > Voz). */
  previewVoice(engine, voiceName) {
    const sample = 'Oi, eu sou o Atom. É assim que eu vou falar com você.';
    this.stopSpeaking(true);
    this.isPreview = true;
    if (engine === 'natural') return this.speakNatural(sample, voiceName);
    if (engine === 'atom') this.falarAqui(sample);
    else this.speakBrowser(sample);
    return Promise.resolve();
  }

  speakBrowser(cleanText, deNovo = false) {
    if (!('speechSynthesis' in window)) { this.isSpeakingNow = false; this.settleAlert(false); return; }
    window.speechSynthesis.cancel();
    if (!cleanText) return;
    const token = this.speechToken;
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.lang = 'pt-BR';
    utterance.rate = this.voiceRate;
    utterance.pitch = this.voicePitch;

    if (this.selectedVoice) {
      utterance.voice = this.selectedVoice;
    }

    // No iPhone a fala do navegador às vezes não começa nem avisa: tenta mais uma vez e depois desiste
    clearTimeout(this.esperandoComecar);
    this.esperandoComecar = setTimeout(() => {
      if (token !== this.speechToken) return;
      utterance.onend = utterance.onerror = null;
      if (this.voiceEngine === 'atom' && this.vozAtom.atende) this.falarAqui(cleanText);
      else if (!deNovo) this.speakBrowser(cleanText, true);
      else { window.speechSynthesis.cancel(); falhou(); }
    }, 5000);

    utterance.onstart = () => {
      clearTimeout(this.esperandoComecar);
      if (this.onStateChange) this.onStateChange('SPEAKING');
      if (this.onMouth) this.onMouth(0);
    };
    // A voz do navegador não deixa medir o som: a boca abre a cada palavra dita
    utterance.onboundary = (ev) => {
      if (!this.onMouth || token !== this.speechToken || (ev.name && ev.name !== 'word')) return;
      this.onMouth(0.85);
      clearTimeout(this.mouthWordTimer);
      this.mouthWordTimer = setTimeout(() => { if (token === this.speechToken) this.onMouth(0.15); }, 140);
    };

    utterance.onend = () => { if (token === this.speechToken) { clearTimeout(this.esperandoComecar); this.stopMouth(); } this.finishSpeech(token); };

    const falhou = () => {
      if (token === this.speechToken) { clearTimeout(this.esperandoComecar); this.isSpeakingNow = false; this.settleAlert(false); }
      if (this.onStateChange) this.onStateChange('IDLE');
    };
    utterance.onerror = falhou;

    window.speechSynthesis.speak(utterance);
  }

  stopSpeaking(silent = false) {
    this.speechToken = (this.speechToken || 0) + 1;
    this.isSpeakingNow = false;
    this.settleAlert(false);
    this.stopMouth();
    this.falaCorrida = null;
    this.vozAtom.fala?.parar();
    this.soltarSessaoDeAudio();
    if (this.currentAudio) {
      try { this.currentAudio.pause(); } catch (e) {}
      this.currentAudio = null;
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    if (!silent && this.onStateChange) this.onStateChange('IDLE');
  }
}
/** O navegador não diz se a voz é de homem ou de mulher: estas são as femininas que Apple, Microsoft e Google trazem em português do Brasil. */
const VOZ_FEMININA = /luciana|fernanda|joana|flo\b|sandy|shelley|grandma|vov[óo]|maria|francisca|thalita|brenda|elza|giovanna|leila|let[íi]cia|manuela|yara|helo[íi]sa|google portugu|female|feminin/i;

/** Das vozes do navegador, só as masculinas em português do Brasil. */
export const vozesQueServem = (vozes) => vozes.filter((v) => /^pt[-_]br/i.test(v.lang) && !VOZ_FEMININA.test(v.name));

