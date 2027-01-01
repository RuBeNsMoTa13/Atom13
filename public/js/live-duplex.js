/**
 * AO VIVO COM O GEMINI DUPLEX: ouve enquanto fala. Usa outra ligação do Google, a Live Interactions.
 * O servidor do Atom abre a conversa e entrega um token que só serve para ela; o navegador liga direto no Google.
 * Cobra por minuto ligado, e o raciocínio à parte. Não aceita texto no meio da conversa nem troca de voz.
 * https://aistudio.google.com/docs/live-api/duplex
 */
import { AtomLive, codigoDaQueda, fromBase64 } from './live.js';
import { funcoesParaOGpt } from './live-gpt.js';

const ENDERECO = 'wss://generativelanguage.googleapis.com/v1beta/interactions/live?auth_token=';
const SILENCIO = 200;        // pico, em 32768, abaixo do qual o pedaço não tem fala
const PAUSA_DA_FALA = 0.7;   // segundos de silêncio que ainda fazem parte da fala

export class AtomLiveDuplex extends AtomLive {
  constructor(h) {
    super(h);
    this.temReserva = false; // os outros do Google custam diferente: só a pessoa troca
    this.aceitaTexto = false;
    this.vozFixa = true;
    this.quemFala = new Map(); // de quem é cada transcrição
    this.quieto = 0;
    this.lidos = { entrada: 0, saida: 0, cache: 0 };
  }

  async preparar({ systemPrompt, functions }) {
    return { instrucoes: systemPrompt, funcoes: funcoesParaOGpt(functions) };
  }

  async conectar(info) {
    this.info = info;
    this.ws = await this.abrir();
    this.contarTempo(info.por_minuto);
  }

  abrir() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(ENDERECO + encodeURIComponent(this.info.token));
      this.abrindo = ws;
      let pronto = false;
      const falhar = (code) => { clearTimeout(prazo); this.abrindo = null; ws.onclose = null; ws.close(); reject(this.problema({ code })); };
      const prazo = setTimeout(() => falhar('servico_fora'), 15000);
      ws.onopen = () => ws.send(JSON.stringify({ event_type: 'interaction.connect', id: this.info.conversa }));
      ws.onclose = (ev) => {
        if (ev.reason) console.warn('[LIVE] fechou:', ev.code, ev.reason);
        const code = navigator.onLine === false ? 'sem_internet' : codigoDaQueda(ev.reason);
        if (!pronto) falhar(code); else if (ws === this.ws) this.drop({ provider: 'google', code });
      };
      ws.onmessage = async ({ data }) => {
        let msg;
        try { msg = JSON.parse(data instanceof Blob ? await data.text() : data); } catch (e) { return; }
        for (const ev of msg.events || [msg]) {
          if (!pronto && ev.event_type === 'interaction.connected') {
            pronto = true;
            clearTimeout(prazo);
            this.abrindo = null;
            resolve(ws);
          } else if (!pronto && ev.event_type === 'error') {
            console.warn('[LIVE]', ev.error);
            falhar(codigoDaQueda(ev.error?.message));
            return;
          } else this.handle(ev);
        }
      };
    });
  }

  /** O Google troca de máquina de tempos em tempos (até 60 minutos): a mesma conversa segue em outra conexão. */
  async religar() {
    if (this.abrindo || !this.active) return;
    const velha = this.ws;
    velha.onclose = null;
    try {
      const nova = await this.abrir();
      if (!this.active) { nova.onclose = null; nova.close(); return; }
      this.ws = nova;
      velha.onmessage = null;
      velha.close();
    } catch (e) {
      this.drop(e.dados || { provider: 'google', code: 'servico_fora' });
    }
  }

  handle(ev) {
    switch (ev.event_type) {
      case 'output.audio.append':
        if (ev.data) this.tocar(fromBase64(ev.data));
        break;
      case 'output.transcript.start':
        this.quemFala.set(ev.transcript_id, ev.source);
        break;
      case 'output.transcript.delta':
        if (ev.transcription_type === 'interim' || !ev.text) break; // ainda pode mudar
        if (this.quemFala.get(ev.transcript_id) === 'user') {
          this.userText += ev.text;
          this.emit('onUserText', this.userText.trim(), false);
        } else {
          this.atomText += ev.text;
          this.emit('onAtomText', this.atomText.trim(), false);
        }
        break;
      case 'output.transcript.stop':
        if (this.quemFala.get(ev.transcript_id) !== 'user') this.fecharVez();
        this.quemFala.delete(ev.transcript_id);
        break;
      case 'function_call':
        this.emit('onToolCall', [{ id: ev.call_id, name: ev.name, args: ev.arguments || {} }]);
        break;
      case 'interaction.status_update':
        this.somarRaciocinio(ev.usage);
        break;
      case 'interaction.requires_reconnection':
        this.religar();
        break;
      case 'interaction.completed':
      case 'interaction.cancelled':
        this.somarRaciocinio(ev.usage);
        this.drop({ provider: 'google', code: ev.status?.message ? codigoDaQueda(ev.status.message) : 'servico_fora' });
        break;
      case 'error':
        console.warn('[LIVE]', ev.error);
        break;
      default:
    }
  }

  /** O som pode vir sem parar, com silêncio entre as falas. Silêncio comprido não toca: senão o Atom nunca pararia de "falar". */
  tocar(bytes) {
    const som = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1);
    this.quieto = som.some((v) => Math.abs(v) > SILENCIO) ? 0 : this.quieto + som.length / 24000;
    if (this.quieto && (!this.playing || this.quieto > PAUSA_DA_FALA)) return;
    this.playPcm(bytes, 24000);
  }

  /** O Google manda o total desde o começo: conta só a diferença. */
  somarRaciocinio(usage) {
    const { raciocinio: p } = this.info || {};
    if (!usage || !p) return;
    const agora = {
      entrada: usage.total_input_tokens || 0,
      saida: (usage.total_output_tokens || 0) + (usage.total_thought_tokens || 0),
      cache: usage.total_cached_tokens || 0
    };
    const novo = (k) => Math.max(0, agora[k] - this.lidos[k]);
    const repetido = Math.min(novo('cache'), novo('entrada'));
    this.aParte = (this.aParte || 0) + ((novo('entrada') - repetido) * p.entrada + repetido * p.cache + novo('saida') * p.saida) / 1e6;
    this.lidos = agora;
  }

  enviarSom(data) { this.send({ event_type: 'input.audio.append', data }); }

  /** Uma imagem cobre 1 segundo de vídeo, cobrado além do som. */
  sendFrame(base64jpeg) {
    if (!base64jpeg) return;
    this.aParte = (this.aParte || 0) + (this.info?.video_por_minuto || 0) / 60;
    this.send({ event_type: 'input.video.append', mime_type: 'image/jpeg', data: base64jpeg.replace(/^data:image\/\w+;base64,/, '') });
  }

  responder({ id, name }, result) {
    this.send({ event_type: 'function_result', call_id: id, name, is_error: !!result?.error, result });
  }

  sendText() {}

  stop(silent) {
    this.send({ event_type: 'interaction.cancel' }); // sem isto o Google espera 60 segundos, e cobra
    if (this.abrindo) { const ws = this.abrindo; this.abrindo = null; ws.onclose = null; ws.onmessage = null; ws.close(); }
    super.stop(silent);
  }
}
