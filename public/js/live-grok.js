/**
 * AO VIVO COM O GROK (xAI). Fala quase a mesma língua da ligação do GPT (live-gpt.js): aqui fica só o que muda.
 * Cobra por minuto ligado e não recebe imagem. Eventos: https://docs.grok.com/voice-realtime.ws.json
 */
import { AtomLiveGPT, funcoesParaOGpt } from './live-gpt.js';

const ENDERECO = 'wss://api.grok.com/v1/realtime?model=';
const SOM = { type: 'audio/pcm', rate: 24000 };
const VOZ = 'eve';

export class AtomLiveGrok extends AtomLiveGPT {
  constructor(h) {
    super(h);
    this.provider = 'xai';
    this.vozFixa = true;
    this.pedidos = [];
  }

  async conectar(info, { systemPrompt, functions }) {
    this.porTexto = info.por_texto || 0;
    await this.openSocket(`${ENDERECO}${encodeURIComponent(info.model)}`, {
      type: 'session.update',
      session: {
        instructions: systemPrompt,
        voice: VOZ,
        turn_detection: { type: 'server_vad' },
        audio: { input: { format: SOM, transcription: { language_hint: 'pt-BR' } }, output: { format: SOM } },
        tools: funcoesParaOGpt(functions)
      }
    }, [`xai-client-secret.${info.token}`]);
    this.contarTempo(info.por_minuto);
  }

  handle(msg) {
    if (msg.type === 'conversation.item.input_audio_transcription.updated') { // vem inteira, e não em pedaços
      this.ouvindoAgora = msg.transcript || '';
      this.emit('onUserText', `${this.userText} ${this.ouvindoAgora}`.trim(), false);
      return;
    }
    if (msg.type === 'response.function_call_arguments.done') { // o fim da resposta não repete os pedidos
      this.pedidos.push({ type: 'function_call', call_id: msg.call_id, name: msg.name, arguments: msg.arguments });
      return;
    }
    if (msg.type === 'response.done') {
      const { id, status = 'completed', status_details } = msg.response || {};
      const output = this.pedidos;
      this.pedidos = [];
      this.terminou({ id, status, status_details, output }); // sem usage: a conta aqui é pelo tempo
      return;
    }
    super.handle(msg);
  }

  /** Cada texto que entra é cobrado à parte do minuto. */
  criarItem(item) {
    this.aParte = (this.aParte || 0) + this.porTexto;
    super.criarItem(item);
  }

  sendFrame() {}
}
