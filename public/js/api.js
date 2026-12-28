/**
 * CLIENTE DE COMUNICAÇÃO COM O BACKEND DO J.A.R.V.I.S.
 * - Suporte a chamadas REST e Streaming Server-Sent Events (SSE).
 * - Todo problema chega na tela com um `code`; a frase de cada um está em avisos.js.
 */

import { gasto } from './gasto.js';

const API_BASE = window.location.origin;

/** O pedido nem chegou: ou a internet caiu, ou o site/programa do Atom não respondeu. */
const semResposta = () => ({ code: navigator.onLine === false ? 'sem_internet' : 'servidor_fora' });

const emJson = (corpo) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });

/** Lê um fluxo de eventos (SSE) e entrega cada um já aberto. */
async function lerEventos(response, aoChegar, signal = null) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  signal?.addEventListener('abort', () => { reader.cancel().catch(() => {}); });
  while (!signal?.aborted) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const partes = buffer.split('\n\n');
    buffer = partes.pop(); // o último pedaço ainda pode estar pela metade
    for (const parte of partes) {
      if (!parte.startsWith('data: ')) continue;
      let evento;
      try { evento = JSON.parse(parte.slice(6)); } catch (err) { console.error('Evento que não deu para ler:', err); continue; }
      aoChegar(evento);
    }
  }
}

export const JarvisAPI = {
  /**
   * Obtém a lista de modelos instalados no Ollama.
   */
  async getModels() {
    try {
      const res = await fetch(`${API_BASE}/api/models`);
      return await res.json();
    } catch (e) {
      console.error("Erro ao buscar modelos:", e);
      return { success: false, local_models: [], api_models: [] };
    }
  },

  /**
   * Os modelos que a chave do provedor libera de verdade. `check` testa a chave antes.
   * A chave vai no corpo do POST, nunca na URL.
   */
  async listProviderModels(provider, sessionKey = null, { check = false } = {}) {
    try {
      const res = await fetch(`${API_BASE}/api/models/list`, emJson({ provider, session_key: sessionKey || null, check }));
      return await res.json();
    } catch (e) {
      return { success: false, models: [], ...semResposta() };
    }
  },

  /**
   * Obtém as métricas de hardware e conexão com Ollama.
   */
  async getTelemetry() {
    try {
      const res = await fetch(`${API_BASE}/api/telemetry`);
      return await res.json();
    } catch (e) {
      return { success: false, error: e.message };
    }
  },

  /**
   * Obtém a lista de dossiês Markdown gerados.
   */
  async getResearches() {
    try {
      const res = await fetch(`${API_BASE}/api/researches`);
      return await res.json();
    } catch (e) {
      return { success: false, items: [], ...semResposta() };
    }
  },

  /**
   * Obtém o conteúdo de um arquivo Markdown específico.
   */
  async getResearchContent(filename) {
    try {
      const res = await fetch(`${API_BASE}/api/researches/${encodeURIComponent(filename)}`);
      return await res.json();
    } catch (e) {
      return { success: false, ...semResposta() };
    }
  },

  /**
   * Abre o arquivo ou a pasta no Windows Explorer.
   */
  async openResearch(filename = null) {
    try {
      const res = await fetch(`${API_BASE}/api/researches/open`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename })
      });
      return await res.json();
    } catch (e) {
      return { success: false, error: e.message };
    }
  },

  /**
   * Baixa um novo modelo Ollama com streaming de progresso SSE.
   */
  async pullModel(modelName, onProgress) {
    let acabou = false;
    try {
      const response = await fetch(`${API_BASE}/api/models/pull`, emJson({ model_name: modelName }));
      await lerEventos(response, (evento) => { acabou = acabou || !!evento.done; onProgress(evento); });
      if (!acabou) onProgress({ status: 'error', code: 'interrompida', done: true });
    } catch (e) {
      onProgress({ status: 'error', ...semResposta(), done: true });
    }
  },

  /**
   * Cadastra metadados de um novo modelo de API (sem chave).
   */
  async addApiModel(modelData) {
    try {
      const res = await fetch(`${API_BASE}/api/models/api`, emJson(modelData));
      return await res.json();
    } catch (e) {
      return { success: false, ...semResposta() };
    }
  },

  /**
   * Remove um modelo de API cadastrado.
   */
  async deleteApiModel(modelId) {
    try {
      const res = await fetch(`${API_BASE}/api/models/api/${encodeURIComponent(modelId)}`, { method: 'DELETE' });
      return await res.json();
    } catch (e) {
      return { success: false, ...semResposta() };
    }
  },

  /**
   * Testa uma chave de API para validação de conectividade.
   */
  async testApiModel({ provider, model_id, api_key, base_url }) {
    try {
      const res = await fetch(`${API_BASE}/api/models/api/test`, emJson({ provider, model_id, api_key, base_url }));
      return await res.json();
    } catch (e) {
      return { success: false, ...semResposta() };
    }
  },

  /** Roda no PC o comando que a pessoa acabou de aprovar. Só existe na Python. */
  async runCommand(id) {
    try {
      const res = await fetch(`${API_BASE}/api/cmd/execute`, emJson({ id }));
      return await res.json();
    } catch (e) {
      return { success: false, ...semResposta() };
    }
  },

  /**
   * Obtém a URL para download direto do arquivo Markdown (.md).
   */
  getDownloadUrl(filename) {
    return `${API_BASE}/api/researches/${encodeURIComponent(filename)}/download`;
  },

  /**
   * Envia uma mensagem e consome a resposta com streaming SSE em tempo real.
   * Suporta visão multimodal (image_base64). `command_id` é o comando que a pessoa acabou de aprovar.
   * Termina sempre em um destes: onDone, onError({ code, ... }) ou silêncio, se a pessoa interrompeu.
   */
  async chatStream({
    messages,
    model,
    temperature = 0.7,
    autonomous = false,
    session_key = null,
    image_base64 = null,
    vault_context = null,
    command_id = null,
    signal = null,
    onToken,
    onToolStart,
    onToolEnd,
    onReportCreated,
    onClientAction,
    onConfirmCommand,
    onModelChanged,
    onUso,
    onUsoPrevisto,
    onDone,
    onError
  }) {
    let acabou = false;
    let comecou = false;
    const chegou = {
      token: (e) => { comecou = true; onToken?.(e.content); },
      tool_start: onToolStart,
      tool_end: onToolEnd,
      client_action: onClientAction,
      report_created: onReportCreated,
      confirm_command: onConfirmCommand,
      model_changed: onModelChanged,
      uso: onUso,
      uso_previsto: onUsoPrevisto,
      stream_end: (e) => { acabou = true; onDone?.(e.full_content); },
      error: (e) => { acabou = true; onError?.(e); }
    };
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (session_key) headers['X-Api-Key'] = session_key;
      const response = await fetch(`${API_BASE}/api/chat/stream`, {
        method: 'POST',
        headers,
        signal,
        body: JSON.stringify({ messages, model, temperature, autonomous, session_key, image_base64, vault_context, command_id })
      });
      if (!response.ok) {
        const erro = await response.json().catch(() => ({}));
        onError?.({ ...erro, code: erro.code || (response.status === 413 ? 'conversa_longa' : 'desconhecido') });
        return;
      }
      await lerEventos(response, (evento) => { if (!acabou) chegou[evento.type]?.(evento); }, signal);
      // A conexão caiu no meio: sem isto o Atom ficava "Pensando" para sempre
      if (!acabou && !signal?.aborted) onError?.({ code: navigator.onLine === false ? 'sem_internet' : 'interrompida' });
    } catch (e) {
      if (e.name === 'AbortError' || signal?.aborted || acabou) return;
      const problema = semResposta();
      onError?.(comecou && problema.code === 'servidor_fora' ? { code: 'interrompida' } : problema);
    }
  },

  /**
   * Transcreve áudio gravado diretamente no backend via SpeechRecognition.
   */
  async transcribeAudio(audioBlob, sessionKey = null) {
    try {
      const formData = new FormData();
      const isWav = (audioBlob.type || '').includes('wav');
      formData.append('audio', audioBlob, isWav ? 'speech.wav' : 'speech.webm');
      if (sessionKey) formData.append('session_key', sessionKey);

      const response = await fetch(`${API_BASE}/api/audio/transcribe`, {
        method: 'POST',
        body: formData
      });

      const resposta = await response.json();
      (resposta.usos || []).forEach((uso) => gasto.anotar(uso, 'transcricao'));
      return resposta;
    } catch (e) {
      return { success: false, ...semResposta() };
    }
  },

  /** Preço do modelo por 1 milhão de tokens. null = ninguém informou; undefined = não deu para perguntar. */
  async getPrice(provider, model) {
    try {
      const res = await fetch(`${API_BASE}/api/models/price?${new URLSearchParams({ provider, model })}`);
      return (await res.json()).preco;
    } catch (e) {
      return undefined;
    }
  },

  /**
   * Consulta a janela ativa no Windows local (Modo Foco).
   */
  async getActiveWindow() {
    try {
      const res = await fetch(`${API_BASE}/api/focus/active-window`, { cache: 'no-store' });
      return await res.json();
    } catch (e) {
      return { success: false, supported: false, error: e.message };
    }
  },

  /**
   * Salva relatório Markdown da sessão de foco no servidor/pasta researches.
   */
  async saveFocusReport({ title, content }) {
    try {
      const res = await fetch(`${API_BASE}/api/focus/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, content })
      });
      return await res.json();
    } catch (e) {
      return { success: false, error: e.message };
    }
  }
};

export const AtomAPI = JarvisAPI;

