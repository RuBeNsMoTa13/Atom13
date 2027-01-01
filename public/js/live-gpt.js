/**
 * AO VIVO COM O GPT (OpenAI Realtime API)
 * A mesma conversa por voz do AtomLive, com outro serviço do outro lado. Microfone, alto-falante e boca vêm de lá.
 * O servidor troca a chave da pessoa por uma de 2 minutos, e o navegador liga direto na OpenAI com ela.
 * Eventos: https://developers.openai.com/api/docs/guides/realtime-conversations
 */
import { AtomLive, fromBase64 } from './live.js';

const ENDERECO = 'wss://api.openai.com/v1/realtime?model=';
const TAXA = 24000; // a OpenAI recebe e devolve PCM de 24 kHz
const AVISO_DO_FIM = 59 * 60 * 1000; // a OpenAI encerra a ligação aos 60 minutos

export const VOZES_DO_GPT = ['marin', 'cedar', 'alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse'];

/** O motivo que a OpenAI dá vira um que a tela sabe explicar. */
export function codigoDoGpt({ code, type, message } = {}) {
  const t = `${code || ''} ${type || ''} ${message || ''}`;
  if (/insufficient_quota|billing|credit/i.test(t)) return 'sem_saldo';
  if (/rate_limit|too many/i.test(t)) return 'limite';
  if (/api.?key|auth|permission|token.*expired/i.test(t)) return 'chave_recusada';
  if (/model_not_found|does not exist|not have access/i.test(t)) return 'modelo_indisponivel';
  return 'servico_fora';
}

/** O que uma resposta custou. Aqui o desconto do que já foi dito é diferente para texto e para som, então a conta sai pronta. */
export function usoDoGpt(usage, modelo, preco, extra = 0) {
  const { input_token_details: leu = {}, output_token_details: disse = {} } = usage;
  const guardado = leu.cached_tokens_details || {};
  const [som, imagem] = [leu.audio_tokens || 0, leu.image_tokens || 0];
  const falou = disse.audio_tokens || 0;
  const [entrada, saida] = [usage.input_tokens || 0, usage.output_tokens || 0];
  const uso = { provider: 'openai', modelo, preco, entrada, saida, audio_entrada: som, imagem_entrada: imagem, audio_saida: falou, cache: leu.cached_tokens || 0 };
  if (!preco) return uso;
  const parte = (total, doCache = 0, cheio, barato) => Math.max(0, total - doCache) * cheio + Math.min(total, doCache) * (barato ?? cheio);
  const pAudio = preco.audio_entrada ?? preco.entrada;
  const pImagem = preco.imagem_entrada ?? preco.entrada;
  const dolares = parte(entrada - som - imagem, guardado.text_tokens, preco.entrada, preco.cache)
    + parte(som, guardado.audio_tokens, pAudio, preco.cache_audio)
    + parte(imagem, guardado.image_tokens, pImagem, preco.cache)
    + (saida - falou) * preco.saida + falou * (preco.audio_saida ?? preco.saida);
  return { ...uso, custo: dolares / 1e6 + extra };
}

/** As funções do Atom estão no formato do Gemini (tipos em maiúsculas). A OpenAI usa JSON Schema. */
export function funcoesParaOGpt(functions) {
  const esquema = (v) => (Array.isArray(v) ? v.map(esquema) : v && typeof v === 'object'
    ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'type' && typeof x === 'string' ? x.toLowerCase() : esquema(x)])) : v);
  return functions.map(({ name, description, parameters }) => ({ type: 'function', name, description, parameters: esquema(parameters) }));
}

export class AtomLiveGPT extends AtomLive {
  constructor(h) {
    super(h);
    this.provider = 'openai';
    this.taxaMic = TAXA;
    this.temReserva = false; // o outro modelo custa bem mais (ou bem menos): só a pessoa troca
    this.transcrevendo = new Set(); // falas da pessoa que ainda vão virar texto
    this.ouvindoAgora = '';   // pedaços da fala que está virando texto
    this.semTexto = 0;        // custo da transcrição que ainda não entrou em nenhuma resposta
    this.tocado = [];         // quando cada pedaço da fala atual toca
  }

  async conectar(info, { voice, systemPrompt, functions, economia }) {
    this.transcricao = info.transcricao || {};
    await this.openSocket(`${ENDERECO}${encodeURIComponent(info.model)}`, {
      type: 'session.update',
      session: {
        type: 'realtime',
        instructions: systemPrompt,
        output_modalities: ['audio'],
        reasoning: { effort: 'low' }, // raciocínio é cobrado como saída e atrasa a fala
        audio: {
          input: {
            format: { type: 'audio/pcm', rate: TAXA },
            transcription: { model: this.transcricao.modelo || 'gpt-transcribe', languages: ['pt'] },
            turn_detection: { type: 'semantic_vad', create_response: true, interrupt_response: true }
          },
          output: { format: { type: 'audio/pcm', rate: TAXA }, voice }
        },
        tools: funcoesParaOGpt(functions),
        tool_choice: 'auto',
        // A OpenAI também cobra de novo, a cada vez, tudo o que já foi dito. Gastar menos: o começo da conversa sai
        ...(economia ? { truncation: { type: 'retention_ratio', retention_ratio: 0.5, token_limits: { post_instructions: 8000 } } } : {})
      }
    }, ['realtime', `openai-insecure-api-key.${info.token}`]);
  }

  openSocket(url, configurar, protocolos) {
    return new Promise((resolve, reject) => {
      let pronto = false;
      const falhar = (code) => { clearTimeout(timer); reject(this.problema({ code })); };
      const timer = setTimeout(() => { if (!pronto) falhar('servico_fora'); }, 15000);
      const ws = new WebSocket(url, protocolos);
      this.ws = ws;
      ws.onerror = () => { if (!pronto) falhar(navigator.onLine === false ? 'sem_internet' : 'servico_fora'); };
      ws.onclose = (ev) => {
        if (ev.reason) console.warn('[LIVE] fechou:', ev.code, ev.reason);
        const code = codigoDoGpt({ message: ev.reason });
        if (pronto) this.drop({ provider: this.provider, code }); else falhar(code);
      };
      ws.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch (e) { return; }
        if (pronto) { this.handle(msg); return; }
        if (msg.type === 'session.created') this.send(configurar);
        else if (msg.type === 'session.updated') {
          pronto = true;
          clearTimeout(timer);
          this.fimTimer = setTimeout(() => this.emit('onEnding'), AVISO_DO_FIM);
          resolve();
        } else if (msg.type === 'error') {
          console.warn('[LIVE]', msg.error);
          falhar(codigoDoGpt(msg.error));
        }
      };
    });
  }

  handle(msg) {
    switch (msg.type) {
      case 'input_audio_buffer.speech_started':
        this.pessoaFalando = true;
        this.calar(); // você começou a falar: o Atom cala na hora
        this.emit('onState', 'LISTENING');
        if (this.fecharQuandoDer) this.fecharDeVez(); // a fala de antes não vai mais virar texto a tempo
        this.mandarTela();
        break;
      case 'input_audio_buffer.speech_stopped':
        this.pessoaFalando = false;
        break;
      case 'input_audio_buffer.committed':
        this.transcrevendo.add(msg.item_id);
        break;
      case 'conversation.item.input_audio_transcription.delta':
        this.ouvindoAgora += msg.delta || '';
        this.emit('onUserText', `${this.userText} ${this.ouvindoAgora}`.trim(), false);
        break;
      case 'conversation.item.input_audio_transcription.completed':
        this.ouvindoAgora = '';
        this.userText = `${this.userText} ${msg.transcript || ''}`.trim();
        this.semTexto += ((msg.usage?.seconds || 0) / 60) * (this.transcricao?.por_minuto || 0);
        if (this.userText) this.emit('onUserText', this.userText, false);
        this.transcreveu(msg.item_id);
        break;
      case 'conversation.item.input_audio_transcription.failed':
        this.ouvindoAgora = '';
        this.transcreveu(msg.item_id);
        break;
      case 'response.created':
        this.respondendo = msg.response?.id || true;
        this.faltaResponder = false; // esta resposta já enxerga o que chegou antes dela
        break;
      case 'response.output_audio_transcript.delta':
        if (msg.response_id === this.calada) break;
        this.atomText += msg.delta || '';
        this.emit('onAtomText', this.atomText.trim(), false);
        break;
      case 'response.output_audio.delta':
        if (msg.response_id !== this.calada) this.tocar(msg);
        break;
      case 'response.done':
        this.terminou(msg.response || {});
        break;
      case 'error':
        this.deuErro(msg.error || {});
        break;
      default:
    }
  }

  tocar({ item_id: item, delta }) {
    if (!this.outCtx) return;
    if (this.falaAtual !== item) { this.falaAtual = item; this.tocado = []; }
    const bytes = fromBase64(delta);
    this.playPcm(bytes, TAXA);
    const dura = bytes.length / 2 / TAXA;
    this.tocado.push([this.nextTime - dura, dura]);
  }

  /** Para de falar e conta para a OpenAI até onde a pessoa ouviu: o resto sai da memória da conversa. */
  calar() {
    if (typeof this.respondendo === 'string') this.calada = this.respondendo;
    if (!this.playing) return;
    const agora = this.outCtx ? this.outCtx.currentTime : 0;
    const ouviu = this.tocado.reduce((t, [comeco, dura]) => t + Math.min(dura, Math.max(0, agora - comeco)), 0);
    if (this.falaAtual) this.send({ type: 'conversation.item.truncate', item_id: this.falaAtual, content_index: 0, audio_end_ms: Math.floor(ouviu * 1000) });
    this.stopPlayback();
  }

  terminou({ id, status, status_details: detalhes, usage, output = [] }) {
    this.respondendo = null;
    if (usage) { this.emit('onUso', usoDoGpt(usage, this.model, this.preco, this.semTexto)); this.semTexto = 0; }
    if (!this.active) return; // chegou ao limite de gasto com esta resposta
    if (status === 'failed') {
      console.warn('[LIVE] resposta falhou:', detalhes?.error);
      this.drop({ provider: this.provider, code: codigoDoGpt(detalhes?.error) });
      return;
    }
    const pedidos = status === 'completed' ? output.filter((o) => o.type === 'function_call') : [];
    if (pedidos.length) {
      this.emit('onToolCall', pedidos.map((o) => {
        let args = {};
        try { args = JSON.parse(o.arguments || '{}'); } catch (e) {}
        return { id: o.call_id, name: o.name, args };
      }));
    }
    this.cortou = status === 'cancelled' || (!!id && id === this.calada);
    // O texto do que a pessoa falou costuma chegar depois da resposta: espera, para a ordem ficar certa na conversa
    if (this.transcrevendo.size) this.fecharQuandoDer = true; else this.fecharDeVez();
    if (this.faltaResponder) this.pedirResposta();
  }

  transcreveu(item) {
    this.transcrevendo.delete(item);
    if (this.fecharQuandoDer && !this.transcrevendo.size) this.fecharDeVez();
  }

  fecharDeVez() {
    this.fecharQuandoDer = false;
    this.fecharVez(this.cortou);
    this.cortou = false;
  }

  deuErro(erro) {
    if (erro.code === 'conversation_already_has_active_response') { this.faltaResponder = true; return; }
    console.warn('[LIVE]', erro);
    const code = codigoDoGpt(erro);
    // Um pedido recusado não derruba a conversa; conta sem saldo, chave recusada e fim do tempo, sim
    if (erro.code === 'session_expired') this.drop({ provider: this.provider, code: 'servico_fora' });
    else if (['sem_saldo', 'chave_recusada'].includes(code)) this.drop({ provider: this.provider, code });
  }

  /* ---------------- o que o Atom manda ---------------- */

  enviarSom(audio) { this.send({ type: 'input_audio_buffer.append', audio }); }

  criarItem(item) { this.send({ type: 'conversation.item.create', item }); }

  /** Só cabe uma resposta por vez: com outra em andamento, ou a pessoa falando, pede assim que der. */
  pedirResposta() {
    if (this.respondendo || this.pessoaFalando) { this.faltaResponder = true; return; }
    this.faltaResponder = false;
    this.respondendo = true;
    this.send({ type: 'response.create' });
  }

  responder({ id }, result) {
    this.criarItem({ type: 'function_call_output', call_id: id, output: JSON.stringify(result).slice(0, 20000) });
    this.pedirResposta();
  }

  sendText(text) {
    if (!text) return;
    if (this.respondendo) this.send({ type: 'response.cancel' });
    this.calar();
    this.mandarTela();
    this.criarItem({ type: 'message', role: 'user', content: [{ type: 'input_text', text }] });
    this.pedirResposta();
  }

  /** Cada imagem fica na conversa e é cobrada de novo a cada vez: guarda a última e manda uma por pergunta. */
  sendFrame(base64jpeg) { this.tela = base64jpeg || null; }

  mandarTela() {
    if (!this.tela) return;
    const url = this.tela.startsWith('data:') ? this.tela : `data:image/jpeg;base64,${this.tela}`;
    this.tela = null;
    this.criarItem({ type: 'message', role: 'user', content: [{ type: 'input_image', image_url: url, detail: 'auto' }] });
  }

  stop(silent) {
    clearTimeout(this.fimTimer);
    if (this.semTexto) {
      const custo = this.semTexto;
      this.semTexto = 0;
      this.emit('onUso', { provider: 'openai', modelo: this.model, custo });
    }
    super.stop(silent);
  }
}
