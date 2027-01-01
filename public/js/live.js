/**
 * MODO LIVE DO ATOM (Gemini Live API)
 * Conversa por voz em tempo real: o microfone fica aberto o tempo todo, o Gemini responde com voz
 * nativa e, se você começar a falar, ele para na hora para te ouvir (o próprio Gemini detecta).
 *
 * O navegador conecta direto no Google por WebSocket:
 * - com a chave colada na aba, usa a própria chave;
 * - com a chave guardada na Vercel, o servidor entrega um token de uso único (a chave nunca vem pro navegador).
 */

import { usoDoAoVivo } from './gasto.js';

const WS_BASE = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage';
const IN_RATE = 16000;   // o Gemini recebe PCM 16 kHz
const OUT_RATE = 24000;  // e devolve PCM 24 kHz

const ANOTAR_A_CADA = 30000; // de quanto em quanto tempo anota o gasto de quem cobra por minuto

const WORKLET = `
class AtomMic extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor('atom-mic', AtomMic);
`;

/** Erro com nome, para a tela mostrar a frase certa (avisos.js). `microfone` = o navegador não deixou usar o microfone. */
const problema = (dados) => Object.assign(new Error(dados.code), { dados: { provider: 'google', ...dados } });

/** O Google fecha a conexão com uma frase em inglês: descobre qual é o problema. */
export function codigoDaQueda(motivo) {
  const t = String(motivo || '');
  if (/quota|exceeded|rate limit|resource exhausted/i.test(t)) return 'limite';
  if (/api key|unauthenticated|permission/i.test(t)) return 'chave_recusada';
  if (/not found|not supported|invalid model/i.test(t)) return 'modelo_indisponivel';
  return 'servico_fora';
}

function toBase64(bytes) {
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
  return btoa(bin);
}

export function fromBase64(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export class AtomLive {
  /**
   * @param {object} h callbacks: onState(state), onUserText(text, final), onAtomText(text, final),
   *   onTurn(userText, atomText), onMouth(level|null), onMicLevel(0..100), onEnding() perto do limite de tempo,
   *   onUso(uso) quanto esta vez gastou,
   *   onToolCall(calls) o Gemini pediu funções; cada resposta volta sozinha, por `responder`
   *   onError({ code, ... }) não ligou, onClose({ code }) caiu no meio
   */
  constructor(h = {}) {
    this.h = h;
    this.provider = 'google';
    this.taxaMic = IN_RATE; // quantas amostras de som por segundo este serviço recebe
    this.temReserva = true; // se o modelo não abrir, pode tentar o seguinte
    this.aceitaTexto = true; // dá para escrever no meio da ligação
    this.vozFixa = false;    // não usa a voz escolhida em Ajustes
    this.ws = null;
    this.active = false;
    this.sources = new Set();
    this.canceladas = new Set(); // funções que o Google desistiu de esperar
    this.userText = '';
    this.atomText = '';
  }

  emit(name, ...args) {
    try { if (this.h[name]) this.h[name](...args); } catch (e) { console.warn('[LIVE]', name, e); }
  }

  async start({ voice = 'Fenrir', systemPrompt = '', sessionKey = null, functions = [], economia = false, reserva = false } = {}) {
    if (this.active) return;
    this.active = true;
    this.emit('onState', 'CONNECTING');
    try {
      await this.askMic();
      if (!this.active) { this.stop(true); return; }
      const extra = await this.preparar({ voice, systemPrompt, functions });
      const res = await fetch('/api/live/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: this.provider, model: this.pedido || null, session_key: sessionKey, reserva, ...extra })
      }).catch(() => { throw this.problema({ code: navigator.onLine === false ? 'sem_internet' : 'servidor_fora' }); });
      const info = await res.json().catch(() => ({}));
      if (!res.ok || !info.success) throw this.problema({ ...info, code: info.code || 'servico_fora' });
      if (!this.active) return;

      this.model = info.model;
      this.preco = info.preco;
      await this.conectar(info, { voice, systemPrompt, sessionKey, functions, economia });
      if (!this.active) return;
      await this.startPlayback();
      await this.startMic();
      this.emit('onState', 'LISTENING');
    } catch (e) {
      if (!e.dados) console.warn('[LIVE]', e);
      const erro = e.dados || this.problema({ code: 'servico_fora' }).dados;
      const stillWanted = this.active; // se a pessoa desligou no meio, não tenta de novo
      this.stop(true);
      if (!stillWanted) return;
      // O modelo mais novo pode não abrir com esta chave: tenta uma vez o seguinte
      if (this.temReserva && !reserva && ['servico_fora', 'modelo_indisponivel', 'desconhecido'].includes(erro.code)) {
        this.emit('onFallback', erro.code);
        return this.start({ voice, systemPrompt, sessionKey, functions, economia, reserva: true });
      }
      this.emit('onError', erro);
    }
  }

  /** O que o servidor precisa saber para abrir a ligação, nos serviços em que é ele quem abre. */
  async preparar() { return {}; }

  /** Abre a ligação com o Google. Cada serviço tem a sua (live-gpt.js). */
  async conectar(info, { voice, systemPrompt, sessionKey, functions, economia }) {
    const url = info.auth === 'token'
      ? `${WS_BASE}.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(info.token)}`
      : `${WS_BASE}.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(sessionKey)}`;
    this.paralelo = !!info.paralelo;

    await this.openSocket(url, {
      setup: {
        model: `models/${info.model}`,
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } }, ...(info.idioma ? { languageCode: info.idioma } : {}) }
        },
        systemInstruction: { parts: [{ text: systemPrompt }] },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        // O Google cobra de novo, a cada vez, tudo o que já foi dito. Gastar menos: o começo da conversa sai
        ...(economia ? { contextWindowCompression: { triggerTokens: 10000, slidingWindow: { targetTokens: 4000 } } } : {}),
        tools: [{ googleSearch: {} }].concat(functions.length ? [{ functionDeclarations: this.paralelo ? functions.map((f) => ({ ...f, behavior: 'NON_BLOCKING' })) : functions }] : [])
      }
    });
  }

  /** Para quem cobra por minuto ligado: o gasto corre também no silêncio. */
  contarTempo(porMinuto) {
    this.porMinuto = porMinuto;
    if (!this.contadoAte) this.contadoAte = Date.now();
    clearInterval(this.relogio);
    this.relogio = setInterval(() => {
      this.anotarTempo();
      if (!this.playing) this.emit('onState', 'LISTENING'); // é quando o app confere o limite do dia
    }, ANOTAR_A_CADA);
  }

  /** O que já custou desde a última anotação: o tempo e o que é cobrado `aParte`. */
  anotarTempo() {
    if (!this.contadoAte) return;
    const agora = Date.now();
    const custo = ((agora - this.contadoAte) / 60000) * this.porMinuto + (this.aParte || 0);
    this.contadoAte = agora;
    this.aParte = 0;
    if (custo > 0) this.emit('onUso', { provider: this.provider, modelo: this.model, preco: null, custo });
  }

  problema(dados) { return problema({ provider: this.provider, ...dados }); }

  openSocket(url, setupMsg) {
    return new Promise((resolve, reject) => {
      let ready = false;
      const ws = new WebSocket(url);
      this.ws = ws;
      const timer = setTimeout(() => { if (!ready) reject(problema({ code: 'servico_fora' })); }, 15000);
      ws.onopen = () => ws.send(JSON.stringify(setupMsg));
      ws.onerror = () => { if (!ready) { clearTimeout(timer); reject(problema({ code: navigator.onLine === false ? 'sem_internet' : 'servico_fora' })); } };
      ws.onclose = (ev) => {
        clearTimeout(timer);
        if (ev.reason) console.warn('[LIVE] fechou:', ev.code, ev.reason);
        if (!ready) { reject(problema({ code: codigoDaQueda(ev.reason) })); return; }
        this.drop({ provider: 'google', code: codigoDaQueda(ev.reason) });
      };
      ws.onmessage = async (ev) => {
        let data = ev.data;
        if (data instanceof Blob) data = await data.text();
        let msg;
        try { msg = JSON.parse(data); } catch (e) { return; }
        if (msg.setupComplete && !ready) { ready = true; clearTimeout(timer); resolve(); return; }
        this.handle(msg);
      };
    });
  }

  handle(msg) {
    if (msg.usageMetadata) this.emit('onUso', usoDoAoVivo(msg.usageMetadata, this.model, this.preco));
    // O Gemini pediu para rodar funções (artigos, arquivo Markdown...): o app roda e devolve o resultado
    if (msg.toolCall && msg.toolCall.functionCalls) {
      this.emit('onToolCall', msg.toolCall.functionCalls);
      return;
    }
    // O Google desistiu de esperar porque a pessoa falou por cima. A pesquisa segue e o resultado chega depois.
    if (msg.toolCallCancellation) { (msg.toolCallCancellation.ids || []).forEach((id) => this.canceladas.add(id)); return; }
    if (msg.goAway) this.emit('onEnding');
    const sc = msg.serverContent;
    if (!sc) return;

    if (sc.interrupted) {
      // Você começou a falar: o Atom cala na hora
      this.stopPlayback();
      if (this.atomText) { this.emit('onAtomText', this.atomText + ' …', true); }
      this.emit('onState', 'LISTENING');
    }
    if (sc.inputTranscription && sc.inputTranscription.text) {
      this.userText += sc.inputTranscription.text;
      this.emit('onUserText', this.userText.trim(), false);
      if (!this.playing) this.emit('onState', 'LISTENING');
    }
    if (sc.outputTranscription && sc.outputTranscription.text) {
      this.atomText += sc.outputTranscription.text;
      this.emit('onAtomText', this.atomText.trim(), false);
    }
    const parts = (sc.modelTurn && sc.modelTurn.parts) || [];
    parts.forEach((p) => {
      const d = p.inlineData;
      if (d && d.data && /audio\/pcm/.test(d.mimeType || '')) {
        const m = /rate=(\d+)/.exec(d.mimeType);
        this.playPcm(fromBase64(d.data), m ? parseInt(m[1], 10) : OUT_RATE);
      }
    });
    if (sc.turnComplete || sc.interrupted) this.fecharVez(sc.interrupted);
  }

  /** Guarda na conversa o que foi dito até aqui. */
  fecharVez(cortou = false) {
    const u = this.userText.trim();
    const a = this.atomText.trim();
    this.userText = '';
    this.atomText = '';
    if (u || a) this.emit('onTurn', u, a + (cortou && a ? ' …' : ''));
  }

  /* ---------------- Microfone -> Gemini ---------------- */

  /** Pede o microfone antes de conectar: se o navegador não deixar, não adianta seguir. */
  async askMic() {
    try {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
      });
    } catch (e) {
      throw this.problema({ code: 'microfone', nome: e.name === 'TypeError' ? 'NotAllowedError' : e.name });
    }
  }

  async startMic() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.inCtx = new Ctx();
    await this.inCtx.resume();
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    await this.inCtx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    const src = this.inCtx.createMediaStreamSource(this.micStream);
    this.micNode = new AudioWorkletNode(this.inCtx, 'atom-mic');
    const ratio = this.inCtx.sampleRate / this.taxaMic;
    let pending = [];
    let pendingLen = 0;
    let carry = 0;
    let levelTick = 0;
    this.micNode.port.onmessage = (ev) => {
      const input = ev.data;
      // Reamostra para a taxa do serviço (média simples entre amostras)
      const outLen = Math.floor((input.length - carry) / ratio);
      const out = new Int16Array(Math.max(0, outLen));
      let sum = 0;
      for (let i = 0; i < out.length; i++) {
        const pos = carry + i * ratio;
        const a = Math.floor(pos);
        const b = Math.min(input.length - 1, a + 1);
        const v = input[a] + (input[b] - input[a]) * (pos - a);
        sum += v * v;
        out[i] = Math.max(-32768, Math.min(32767, Math.round(v * 32767)));
      }
      carry = carry + out.length * ratio - input.length;
      if (carry < 0) carry = 0;
      pending.push(out);
      pendingLen += out.length;
      if (++levelTick % 8 === 0 && out.length) {
        const db = 20 * Math.log10(Math.sqrt(sum / out.length) + 1e-8);
        this.emit('onMicLevel', Math.max(0, Math.min(100, Math.round((db + 60) * 2))));
      }
      if (pendingLen >= this.taxaMic / 10) { // manda a cada ~100 ms
        const all = new Int16Array(pendingLen);
        let o = 0;
        pending.forEach((c) => { all.set(c, o); o += c.length; });
        pending = [];
        pendingLen = 0;
        this.enviarSom(toBase64(new Uint8Array(all.buffer)));
      }
    };
    src.connect(this.micNode);
  }

  /** Um pedaço de ~100 ms do microfone, em PCM de 16 bits e base64. */
  enviarSom(data) {
    this.send({ realtimeInput: { audio: { data, mimeType: `audio/pcm;rate=${this.taxaMic}` } } });
  }

  /** Quadro da tela compartilhada (JPEG em base64, sem o prefixo data:) para o Atom ver. */
  sendFrame(base64jpeg) {
    if (!base64jpeg) return;
    this.send({ realtimeInput: { video: { data: base64jpeg.replace(/^data:image\/\w+;base64,/, ''), mimeType: 'image/jpeg' } } });
  }

  /** Resultado de uma função. Com a conversa em andamento, o Gemini termina a frase dele e só então conta. */
  responder({ id, name }, result) {
    if (this.canceladas.delete(id)) { this.contarDepois(name, result); return; }
    this.send({ toolResponse: { functionResponses: [{ id, name, response: { result }, ...(this.paralelo ? { scheduling: 'WHEN_IDLE' } : {}) }] } });
  }

  /** O pedido já não existe do lado do Google (cancelado, ou de antes de trocar a voz): o resultado vai como mensagem. */
  contarDepois(name, result) {
    this.sendText(`Chegou o resultado do que eu pedi antes (${name}): ${JSON.stringify(result).slice(0, 6000)}. Me conte em poucas palavras.`);
  }

  /** Mensagem escrita durante o Live. */
  sendText(text) {
    if (!text) return;
    this.send({ clientContent: { turns: [{ role: 'user', parts: [{ text }] }], turnComplete: true } });
  }

  send(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj));
  }

  /* ---------------- Gemini -> alto-falante ---------------- */

  async startPlayback() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.outCtx = new Ctx();
    await this.outCtx.resume();
    this.outGain = this.outCtx.createGain();
    this.outAnalyser = this.outCtx.createAnalyser();
    this.outAnalyser.fftSize = 512;
    this.outGain.connect(this.outAnalyser);
    this.outAnalyser.connect(this.outCtx.destination);
    this.nextTime = 0;
    this.playing = false;
    const buf = new Float32Array(this.outAnalyser.fftSize);
    let level = 0;
    const tick = () => {
      if (!this.outCtx) return;
      if (this.playing) {
        this.outAnalyser.getFloatTimeDomainData(buf);
        let s = 0;
        for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
        const target = Math.min(1, Math.max(0, (Math.sqrt(s / buf.length) - 0.02) * 4.5));
        level = target > level ? level + (target - level) * 0.7 : level + (target - level) * 0.35;
        this.emit('onMouth', level);
      }
      this.mouthRaf = requestAnimationFrame(tick);
    };
    this.mouthRaf = requestAnimationFrame(tick);
  }

  playPcm(bytes, rate) {
    if (!this.outCtx) return;
    const samples = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
    const audioBuf = this.outCtx.createBuffer(1, samples.length, rate);
    const ch = audioBuf.getChannelData(0);
    for (let i = 0; i < samples.length; i++) ch[i] = samples[i] / 32768;
    const src = this.outCtx.createBufferSource();
    src.buffer = audioBuf;
    src.connect(this.outGain);
    const now = this.outCtx.currentTime;
    if (this.nextTime < now + 0.03) this.nextTime = now + 0.06;
    src.start(this.nextTime);
    this.nextTime += audioBuf.duration;
    this.sources.add(src);
    if (!this.playing) { this.playing = true; this.emit('onState', 'SPEAKING'); this.emit('onMouth', 0); }
    src.onended = () => {
      this.sources.delete(src);
      if (this.sources.size === 0 && this.playing) {
        this.playing = false;
        this.emit('onMouth', 0);
        this.emit('onState', 'LISTENING');
      }
    };
  }

  stopPlayback() {
    this.sources.forEach((s) => { try { s.onended = null; s.stop(); } catch (e) {} });
    this.sources.clear();
    this.playing = false;
    if (this.outCtx) this.nextTime = this.outCtx.currentTime;
    this.emit('onMouth', 0);
  }

  /* ---------------- Encerrar ---------------- */

  /** Caiu no meio da conversa (o servidor fechou ou a internet sumiu). */
  drop(erro) {
    if (!this.active) return;
    this.stop(true);
    this.emit('onClose', erro);
  }

  stop(silent = false) {
    const wasActive = this.active;
    clearInterval(this.relogio);
    this.anotarTempo();
    this.contadoAte = null;
    this.active = false;
    this.stopPlayback();
    cancelAnimationFrame(this.mouthRaf);
    try { if (this.micNode) { this.micNode.port.onmessage = null; this.micNode.disconnect(); } } catch (e) {}
    try { if (this.micStream) this.micStream.getTracks().forEach((t) => t.stop()); } catch (e) {}
    try { if (this.inCtx) this.inCtx.close(); } catch (e) {}
    try { if (this.outCtx) this.outCtx.close(); } catch (e) {}
    try { if (this.ws) { this.ws.onclose = null; this.ws.onmessage = null; this.ws.close(); } } catch (e) {}
    this.ws = null; this.micNode = null; this.micStream = null; this.inCtx = null; this.outCtx = null;
    this.emit('onMouth', null);
    if (wasActive && !silent) this.emit('onState', 'OFF');
  }
}
