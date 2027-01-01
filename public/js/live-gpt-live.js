/**
 * AO VIVO COM O GPT LIVE (OpenAI): ouve enquanto fala. A OpenAI pede WebRTC no navegador: o som vai e vem pela
 * própria ligação, e os eventos por um canal ao lado. O servidor do Atom só apresenta os dois lados.
 * Cobra por minuto ligado. Para pesquisar e usar as funções, ele consulta outro modelo, cobrado por uso.
 * https://developers.openai.com/api/docs/guides/voice-webrtc?api=live
 */
import { AtomLive } from './live.js';
import { codigoDoGpt, funcoesParaOGpt } from './live-gpt.js';

const FALANDO = 0.012;      // volume a partir do qual tem voz saindo
const PAUSA_DA_FALA = 900;  // ms de silêncio que ainda fazem parte da fala
const LETRAS_POR_RECADO = 1500; // a OpenAI aceita 500 tokens

export class AtomLiveGPTLive extends AtomLive {
  constructor(h) {
    super(h);
    this.provider = 'openai';
    this.temReserva = false;
    this.esperando = new Set(); // funções que o modelo de apoio ainda espera
  }

  async preparar({ voice, systemPrompt, functions }) {
    const pc = new RTCPeerConnection();
    this.pc = pc;
    this.micStream.getTracks().forEach((t) => pc.addTrack(t, this.micStream));
    pc.ontrack = ({ track }) => { this.voz = new MediaStream([track]); };
    this.canal = pc.createDataChannel('oai-events');
    await pc.setLocalDescription(await pc.createOffer());
    return { sdp: pc.localDescription.sdp, voz: voice, instrucoes: systemPrompt, funcoes: funcoesParaOGpt(functions) };
  }

  conectar(info) {
    this.apoio = info.apoio;
    return new Promise((resolve, reject) => {
      let pronto = false;
      const prazo = setTimeout(() => cair('servico_fora'), 20000);
      const cair = (code) => {
        clearTimeout(prazo);
        const motivo = navigator.onLine === false ? 'sem_internet' : code;
        if (pronto) this.drop({ provider: 'openai', code: motivo }); else reject(this.problema({ code: motivo }));
      };
      this.cair = cair;
      this.pc.onconnectionstatechange = () => { if (this.pc?.connectionState === 'failed') cair('servico_fora'); };
      this.canal.onclose = () => cair('servico_fora');
      this.canal.onmessage = ({ data }) => {
        let msg;
        try { msg = JSON.parse(data); } catch (e) { return; }
        if (!pronto && msg.type === 'session.started') {
          pronto = true;
          clearTimeout(prazo);
          this.contarTempo(info.por_minuto);
          const falta = (msg.session?.expires_at || 0) * 1000 - Date.now() - 60000;
          if (falta > 0) this.fimTimer = setTimeout(() => this.emit('onEnding'), falta);
          resolve();
        } else if (!pronto && msg.type === 'error') cair(codigoDoGpt(msg.error));
        else this.handle(msg);
      };
      this.pc.setRemoteDescription({ type: 'answer', sdp: info.sdp }).catch((e) => { console.warn('[LIVE]', e); cair('servico_fora'); });
    });
  }

  handle(msg) {
    switch (msg.type) {
      case 'session.input_transcript.delta':
        if (this.atomText && !this.playing) this.fecharVez(); // já é outra vez
        this.userText += msg.delta || '';
        this.emit('onUserText', this.userText.trim(), false);
        break;
      case 'session.output_transcript.delta':
        this.atomText += msg.delta || '';
        this.emit('onAtomText', this.atomText.trim(), false);
        break;
      case 'response.event':
        this.doApoio(msg.event || {});
        break;
      case 'session.closed':
        this.cair(msg.reason === 'connection_lost' ? 'sem_internet' : 'servico_fora');
        break;
      case 'error': {
        console.warn('[LIVE]', msg.error);
        const code = codigoDoGpt(msg.error);
        if (['sem_saldo', 'chave_recusada'].includes(code)) this.cair(code); // um pedido recusado não derruba a conversa
        break;
      }
      default:
    }
  }

  /** O modelo de apoio pediu uma função ou terminou, e aí diz quanto usou. */
  doApoio({ type, item, response }) {
    if (type === 'response.output_item.done' && item?.type === 'function_call') {
      let args = {};
      try { args = JSON.parse(item.arguments || '{}'); } catch (e) {}
      this.esperando.add(item.call_id);
      this.emit('onToolCall', [{ id: item.call_id, name: item.name, args }]);
    } else if (type === 'response.completed' && response?.usage) {
      const { input_tokens: entrada = 0, output_tokens: saida = 0, input_tokens_details: d } = response.usage;
      this.emit('onUso', { provider: 'openai', modelo: this.apoio?.modelo, preco: this.apoio?.preco, entrada, saida, cache: d?.cached_tokens || 0 });
    }
  }

  responder({ id }, result) {
    this.send({ type: 'response.item.create', item: { type: 'function_call_output', call_id: id, output: JSON.stringify(result).slice(0, 20000) } });
    this.esperando.delete(id);
    if (!this.esperando.size) this.send({ type: 'response.create' }); // só segue com todas as respostas na mão
  }

  sendText(text) {
    if (!text) return;
    this.send({ type: 'session.instructions.append', delegation_id: null, content: `A pessoa escreveu no chat, responda em voz: ${text}`.slice(0, LETRAS_POR_RECADO) });
  }

  sendFrame() {} // a OpenAI só recebe vídeo de câmera, cobrado à parte

  enviarSom() {} // o microfone já vai pela ligação; aqui só se mede o volume

  send(obj) { if (this.canal?.readyState === 'open') this.canal.send(JSON.stringify(obj)); }

  async startPlayback() {
    await super.startPlayback();
    // Quem toca é o <audio>, para o navegador tirar o eco; daqui sai só o volume que mexe a boca
    this.outAnalyser.disconnect();
    this.caixa = new Audio();
    this.caixa.srcObject = this.voz;
    this.caixa.play().catch((e) => console.warn('[LIVE]', e));
    this.outCtx.createMediaStreamSource(this.voz).connect(this.outAnalyser);
    const som = new Float32Array(this.outAnalyser.fftSize);
    let ultimo = 0;
    this.medidor = setInterval(() => {
      this.outAnalyser.getFloatTimeDomainData(som);
      const volume = Math.sqrt(som.reduce((t, v) => t + v * v, 0) / som.length);
      if (volume > FALANDO) ultimo = Date.now();
      const falando = Date.now() - ultimo < PAUSA_DA_FALA;
      if (falando === this.playing) return;
      this.playing = falando;
      if (!falando) { this.emit('onMouth', 0); if (this.atomText) this.fecharVez(); }
      this.emit('onState', falando ? 'SPEAKING' : 'LISTENING');
    }, 100);
  }

  stop(silent) {
    clearTimeout(this.fimTimer);
    clearInterval(this.medidor);
    const { pc, canal } = this;
    if (pc) {
      pc.onconnectionstatechange = null;
      canal.onclose = null;
      canal.onmessage = null;
      this.send({ type: 'session.close' });
      setTimeout(() => pc.close(), 1000); // dá tempo de o aviso chegar: é ele que para a cobrança
    }
    if (this.caixa) { this.caixa.pause(); this.caixa.srcObject = null; }
    this.pc = null; this.canal = null; this.caixa = null;
    super.stop(silent);
  }
}
