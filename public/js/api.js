/**
 * CLIENTE DE COMUNICAÇÃO COM O BACKEND DO J.A.R.V.I.S.
 * - Suporte a chamadas REST e Streaming Server-Sent Events (SSE).
 */

const API_BASE = window.location.origin;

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
   * Consulta os modelos do Google Gemini disponíveis na API.
   */
  /** Todos os modelos que a chave do provedor libera. A chave vai no corpo do POST, nunca na URL. */
  async listProviderModels(provider, sessionKey = null) {
    try {
      const res = await fetch(`${API_BASE}/api/models/list`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, session_key: sessionKey || null })
      });
      return await res.json();
    } catch (e) {
      return { success: false, models: [], error: e.message };
    }
  },

  async getGoogleModels(sessionKey = null) {
    try {
      const url = sessionKey ? `${API_BASE}/api/models/google?session_key=${encodeURIComponent(sessionKey)}` : `${API_BASE}/api/models/google`;
      const res = await fetch(url);
      return await res.json();
    } catch (e) {
      return { success: false, models: [] };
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
      return { success: false, items: [] };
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
      return { success: false, error: e.message };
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
    try {
      const response = await fetch(`${API_BASE}/api/models/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model_name: modelName })
      });

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n\n');
        buffer = lines.pop(); // Mantém dados incompletos

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            try {
              const data = JSON.parse(line.replace('data: ', '').trim());
              onProgress(data);
            } catch (err) {
              console.error("Erro ao decodificar progresso:", err);
            }
          }
        }
      }
    } catch (e) {
      onProgress({ status: 'error', error: e.message, done: true });
    }
  },

  /**
   * Cadastra metadados de um novo modelo de API (sem chave).
   */
  async addApiModel(modelData) {
    try {
      const res = await fetch(`${API_BASE}/api/models/api`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(modelData)
      });
      return await res.json();
    } catch (e) {
      return { success: false, error: e.message };
    }
  },

  /**
   * Remove um modelo de API cadastrado.
   */
  async deleteApiModel(modelId) {
    try {
      const res = await fetch(`${API_BASE}/api/models/api/${encodeURIComponent(modelId)}`, {
        method: 'DELETE'
      });
      return await res.json();
    } catch (e) {
      return { success: false, error: e.message };
    }
  },

  /**
   * Testa uma chave de API para validação de conectividade.
   */
  async testApiModel({ provider, model_id, api_key, base_url }) {
    try {
      const res = await fetch(`${API_BASE}/api/models/api/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, model_id, api_key, base_url })
      });
      return await res.json();
    } catch (e) {
      return { success: false, error: e.message };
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
   * Suporta visão multimodal (image_base64) e eventos SSE ricos (client_action, report_created).
   */
  async chatStream({
    messages,
    model,
    temperature = 0.7,
    autonomous = false,
    session_key = null,
    image_base64 = null,
    vault_context = null,
    signal = null,
    onToken,
    onToolStart,
    onToolEnd,
    onFileCreated,
    onReportCreated,
    onClientAction,
    onDone,
    onError
  }) {
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (session_key) {
        headers['X-Api-Key'] = session_key;
      }

      const response = await fetch(`${API_BASE}/api/chat/stream`, {
        method: 'POST',
        headers: headers,
        signal: signal,
        body: JSON.stringify({
          messages,
          model,
          temperature,
          autonomous,
          session_key,
          image_base64,
          vault_context
        })
      });

      if (!response.ok) {
        throw new Error(`Servidor respondeu com status: ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      if (signal) {
        signal.addEventListener('abort', () => {
          try { reader.cancel(); } catch (e) {}
        });
      }

      while (true) {
        if (signal && signal.aborted) break;

        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n\n');
        buffer = lines.pop();

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const rawJson = line.replace('data: ', '').trim();
            if (!rawJson) continue;

            try {
              const event = JSON.parse(rawJson);

              if (event.type === 'token' && onToken) {
                onToken(event.content);
              } else if (event.type === 'tool_start' && onToolStart) {
                onToolStart(event);
              } else if (event.type === 'tool_end' && onToolEnd) {
                onToolEnd(event);
              } else if (event.type === 'client_action' && onClientAction) {
                onClientAction(event);
              } else if (event.type === 'report_created' && onReportCreated) {
                onReportCreated(event);
              } else if (event.type === 'file_created' && onFileCreated) {
                onFileCreated(event.data);
              } else if (event.type === 'stream_end' && onDone) {
                onDone(event.full_content);
              } else if (event.type === 'error' && onError) {
                onError(event.error);
              }
            } catch (err) {
              console.error("Erro no parse de evento SSE:", err, rawJson);
            }
          }
        }
      }
    } catch (e) {
      if (e.name === 'AbortError' || signal?.aborted) {
        // Interrupção manual silenciosa solicitada pelo operador
        return;
      }
      if (onError) onError(e.message);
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

      return await response.json();
    } catch (e) {
      console.error("Erro na requisição de transcrição:", e);
      return { success: false, error: e.message };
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

