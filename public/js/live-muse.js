/**
 * AO VIVO COM O MUSE (Meta). O microfone e o alto-falante são os do Ao vivo do Gemini (live.js); muda com quem se fala.
 * O navegador não pode abrir a conexão com a Meta: quem abre é o servidor do Atom (backend/live_muse.py).
 * A conexão tem prazo (5 minutos no site). Antes dele, abre outra com o que já foi dito e troca numa pausa.
 * O preço é por minuto ligado, contando o silêncio.
 */
import { AtomLive, fromBase64 } from './live.js';

/** As vozes em português do Brasil. */
export const VOZES_MUSE = ['alloy', 'aquamarine', 'bluebird', 'breeze', 'countryside', 'courtyard', 'elm', 'sandstone', 'scooter'];
const LETRAS_DO_HISTORICO = 12000; // a Meta aceita 8.192 tokens
const TAXA = 24000;
const ANOTAR_A_CADA = 30000; // o gasto corre também no silêncio
const SEM_FERRAMENTAS = '\n\nEsta é uma ligação só de voz: você não vê a tela, não pesquisa na internet e não cria arquivos. Se pedirem isso ou algo atual, diga que nesta ligação não dá, sem inventar.';

/** O fim da conversa, no tamanho que cabe na conexão nova. */
export function historicoCurto(falas, letras = LETRAS_DO_HISTORICO) {
  const fim = [];
  let sobra = letras;
  for (let i = falas.length - 1; i >= 0 && falas[i].text.length <= sobra; i--) {
    sobra -= falas[i].text.length;
    fim.unshift(falas[i]);
  }
  return fim;
}

export class AtomLiveMuse extends AtomLive {
  constructor(h) {
    super(h);
    this.provider = 'meta';
    this.taxaMic = TAXA;
    this.temReserva = false; // a Meta só tem este modelo de ligação
    this.historico = [];
    this.parcial = ''; // o que a pessoa está dizendo agora
  }

  async conectar(info, { voice, systemPrompt, sessionKey }) {
    this.abertura = { session_key: sessionKey, voice: VOZES_MUSE.includes(voice) ? voice : VOZES_MUSE[0], instructions: systemPrompt + SEM_FERRAMENTAS };
    this.ws = await this.abrir();
  }

  /** Abre uma conexão e só devolve quando a Meta está ouvindo. */
  abrir() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/live/muse`);
      this.abrindo = ws;
      let pronta = false;
      const falhar = (dados) => { clearTimeout(prazo); ws.onclose = null; ws.close(); reject(this.problema(dados)); };
      const semResposta = () => falhar({ code: navigator.onLine === false ? 'sem_internet' : 'servico_fora' });
      const prazo = setTimeout(semResposta, 30000);
      ws.onopen = () => ws.send(JSON.stringify({ ...this.abertura, historico: historicoCurto(this.historico) }));
      ws.onclose = (ev) => {
        if (!pronta) { semResposta(); return; }
        if (ws !== this.ws) return; // já trocou por outra
        if (ev.code === 4000) { this.ws = null; this.renovar(true); return; } // acabou o prazo no meio de uma fala
        this.drop({ provider: 'meta', code: navigator.onLine === false ? 'sem_internet' : 'servico_fora' });
      };
      ws.onmessage = ({ data }) => {
        let msg;
        try { msg = JSON.parse(data); } catch (e) { return; }
        if (msg.type === 'atom.erro') { if (!pronta) falhar(msg); return; }
        if (msg.type === 'atom.pronto') {
          pronta = true;
          clearTimeout(prazo);
          this.abrindo = null;
          if (!this.active) { ws.onclose = null; ws.close(); resolve(null); return; }
          this.model = msg.model;
          this.porMinuto = msg.por_minuto;
          if (!this.contadoAte) this.contadoAte = Date.now();
          clearInterval(this.relogio);
          this.relogio = setInterval(() => {
            this.anotarTempo();
            if (!this.playing) this.emit('onState', 'LISTENING'); // é quando o app confere o limite do dia
          }, ANOTAR_A_CADA);
          clearTimeout(this.troca);
          this.troca = setTimeout(() => this.renovar(), msg.renovar_em * 1000);
          resolve(ws);
          return;
        }
        if (ws === this.ws) this.handle(msg);
      };
    });
  }

  /** Troca de conexão quando ninguém está falando. `jaCaiu` = não dá mais para esperar. */
  async renovar(jaCaiu = false) {
    if (!this.active) return;
    const falando = () => this.playing || this.parcial || this.atomText;
    if (!jaCaiu && falando()) { this.troca = setTimeout(() => this.renovar(), 300); return; }
    if (this.abrindo) return; // a outra já está vindo
    if (jaCaiu) { this.fecharVez(true); this.descartar = false; }
    try {
      const nova = await this.abrir();
      if (!nova || !this.active) return;
      const velha = this.ws;
      this.ws = nova;
      if (velha) { velha.onclose = null; velha.onmessage = null; velha.close(); }
      // Se alguém falou durante a troca, a conexão velha levou a fala junto: guarda o que já foi ouvido
      if (this.parcial || this.atomText) this.fecharVez(true);
      this.descartar = false;
    } catch (e) {
      if (!this.ws) this.drop(e.dados || { provider: 'meta', code: 'servico_fora' });
      // Com a velha ainda de pé, a conversa segue; quando ela cair, tenta de novo
    }
  }

  /** O que já custou desde a última anotação. */
  anotarTempo() {
    if (!this.contadoAte) return;
    const agora = Date.now();
    const custo = ((agora - this.contadoAte) / 60000) * this.porMinuto;
    this.contadoAte = agora;
    if (custo > 0) this.emit('onUso', { provider: 'meta', modelo: this.model, preco: null, custo });
  }

  handle({ type, message: m = {} }) {
    switch (type) {
      case 'input_audio_buffer.speech_started': // você começou a falar: o Atom cala na hora
        this.descartar = true;
        this.jaGuardou = false;
        this.stopPlayback();
        if (this.atomText) { this.emit('onAtomText', `${this.atomText} …`, true); this.fecharVez(true); this.jaGuardou = false; }
        this.emit('onState', 'LISTENING');
        break;
      case 'conversation.item.input_audio_transcription.delta':
        this.parcial += m.delta || '';
        this.emit('onUserText', `${this.userText} ${this.parcial}`.trim(), false);
        break;
      case 'conversation.item.input_audio_transcription.completed':
        // Pode chegar depois que a vez já fechou: aí o texto já foi guardado
        if (!this.jaGuardou) this.userText = `${this.userText} ${m.transcript || this.parcial}`.trim();
        this.parcial = '';
        if (!this.jaGuardou) this.emit('onUserText', this.userText, false);
        break;
      case 'response.created':
        this.descartar = false;
        break;
      case 'response.output_audio_transcript.delta':
        if (this.descartar) break;
        this.atomText += m.delta || '';
        this.emit('onAtomText', this.atomText.trim(), false);
        break;
      case 'response.output_audio_transcript.done':
        if (!this.descartar && m.transcript) { this.atomText = m.transcript; this.emit('onAtomText', this.atomText.trim(), false); }
        break;
      case 'response.output_audio.delta':
        if (!this.descartar && m.delta) this.playPcm(fromBase64(m.delta), TAXA);
        break;
      case 'response.done':
        if (!this.descartar) this.fecharVez();
        break;
      case 'error':
      case 'safety_violation':
        console.warn('[LIVE]', type, m.error || m);
        break;
    }
  }

  fecharVez(cortou = false) {
    this.userText = `${this.userText} ${this.parcial}`.trim();
    this.parcial = '';
    const ditos = [['user', this.userText], ['assistant', this.atomText.trim()]].filter(([, text]) => text);
    if (ditos.length && ditos[0][0] === 'user') this.jaGuardou = true;
    this.historico.push(...ditos.map(([role, text]) => ({ role, text })));
    super.fecharVez(cortou);
    this.anotarTempo();
  }

  mandar(message) {
    this.send({ event_id: crypto.randomUUID(), type: message.type, message });
  }

  enviarSom(audio) { this.mandar({ type: 'input_audio_buffer.append', audio }); }

  sendFrame() {} // o Muse não vê a tela na ligação

  /** Nesta ligação não há funções para responder. */
  responder() {}

  /** Mensagem escrita durante a ligação. A Meta só aceita texto como instrução. */
  sendText(text) {
    if (!text) return;
    this.historico.push({ role: 'user', text });
    this.mandar({
      type: 'conversation.item.create',
      item: { type: 'instruction', role: 'developer', content: [{ type: 'input_text', text: `A pessoa escreveu no chat, responda em voz: ${text}` }] }
    });
    this.mandar({ type: 'response.create' });
  }

  stop(silent = false) {
    clearInterval(this.relogio);
    clearTimeout(this.troca);
    this.anotarTempo();
    this.contadoAte = null;
    if (this.abrindo) { const ws = this.abrindo; this.abrindo = null; ws.onclose = null; ws.onmessage = null; ws.close(); }
    super.stop(silent);
  }
}
