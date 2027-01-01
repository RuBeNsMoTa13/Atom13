<!--
Data/Hora: 2026-12-25T12:15:00-03:00 (UTC-3)
Status: Atualizado
-->

# Especificação da API: Endpoints REST & Eventos SSE

Este documento fornece a referência técnica exata de todos os endpoints HTTP e do protocolo de streaming Server-Sent Events (SSE) implementados no [backend/server.py](https://github.com/RuBeNsMoTa13/atom13/blob/main/backend/server.py).

---

## 1. Endpoints REST

### `GET /api/health`
Retorna o estado geral de saúde dos subsistemas do A.T.O.M.
- **Resposta `200 OK`:**
  ```json
  {
    "status": "online",
    "system": "Atom",
    "ollama_connected": true,
    "environment": {
      "mode": "local",
      "is_cloud": false,
      "os": "Windows",
      "platform": "Windows Desktop"
    }
  }
  ```

---

### `GET /api/models`
Modelos baixados no Ollama, catálogo de modelos de API e quais serviços já têm chave guardada no servidor.
- **Resposta `200 OK`:**
  ```json
  {
    "success": true,
    "local_models": [{ "name": "llama3.2:latest" }],
    "api_models": [
      {
        "id": "api:google:gemini-flash-latest",
        "name": "Gemini Flash (mais novo)",
        "provider": "google",
        "model_id": "gemini-flash-latest",
        "has_env_key": true,
        "mine": false
      }
    ],
    "env_providers": ["google"],
    "default_model": "api:google:gemini-flash-latest",
    "limite_por_hora": 0
  }
  ```
`mine` marca os modelos que a pessoa cadastrou. Eles ficam em `config/meus_modelos.json`, fora do git.
`limite_por_hora` vem de `ATOM_RATE_LIMIT_PER_HOUR` e só vale na nuvem, para quem usa a chave do site. `0` quer dizer sem limite.

### `POST /api/models/list`
Modelos que uma chave libera de verdade. A chave vai no corpo, nunca no endereço.
- **Corpo:** `{ "provider": "google", "session_key": "AQ...", "check": true }`. Com `check`, confere se a chave vale.
- **Resposta:** `{ "success": true, "models": [...], "recommended": "api:google:gemini-3.8-flash" }` ou `{ "success": false, "models": [], "code": "chave_recusada", ... }`.
- **Cada modelo** traz `preco` (dólares por 1 milhão de tokens; `null` quando ninguém informou) e, se for o caso, `sai` (dia em que sai do ar), `fora` (já saiu) e `vira` (o modelo que responde no lugar dele).

### `POST /api/models/api`, `DELETE /api/models/api/{id}` e `POST /api/models/api/test`
Cadastrar, apagar (os dois só no PC; na nuvem respondem `403`) e testar um modelo de API.
- **Teste:** `{ "provider": "groq", "model_id": "", "api_key": "gsk_...", "base_url": "" }`. Sem modelo, testa com o recomendado da chave. Responde `{ "success": true, "model": "..." }` ou `{ "success": false, "code": "...", ... }`.

### `POST /api/cmd/execute`
Roda no PC o comando que a pessoa confirmou na tela.
- **Corpo:** `{ "id": "código que veio em confirm_command" }`. O código vale uma vez, por 5 minutos. Na nuvem responde `403`.

---

### `GET /api/researches`
Lista todos os relatórios e dossiês salvos no diretório `./researches/`.
- **Resposta `200 OK`:**
  ```json
  {
    "success": true,
    "count": 2,
    "items": [
      {
        "filename": "2026-10-15_22-30-00_Computacao_Quantica.md",
        "title": "Computação Quântica e Criptografia",
        "modified": "15/10/2026 22:30:15",
        "size": 4096,
        "preview": "Relatório analítico sobre algoritmos de Shor e Grover..."
      }
    ]
  }
  ```

---

### `GET /api/researches/{filename}`
Obtém o conteúdo textual integral de um dossiê Markdown para leitura no modal.
- **Resposta `200 OK`:**
  ```json
  {
    "success": true,
    "filename": "2026-10-15_22-30-00_Computacao_Quantica.md",
    "content": "---\ntitle: ...\n# Dossiê\n..."
  }
  ```

---

### `GET /api/researches/{filename}/download`
Download binário direto do arquivo `.md` como anexo no navegador.
- **Cabeçalhos de Resposta:**
  - `Content-Disposition: attachment; filename="2026-10-15_22-30-00_Computacao_Quantica.md"`
  - `Content-Type: text/markdown; charset=utf-8`

---

## 2. Streaming em Tempo Real: `POST /api/chat/stream`

Endpoint central de conversação multimodal, pesquisa e execução de comandos.

### 2.1. Payload de Requisição (`ChatRequest`)
```json
{
  "messages": [
    { "role": "user", "content": "Analise esta tela e resuma as informações" }
  ],
  "model": "api:google:gemini-flash-latest",
  "temperature": 0.7,
  "autonomous": true,
  "session_key": "AQ...",
  "image_base64": "data:image/jpeg;base64,/9j/4AAQSkZJRg...",
  "command_id": null
}
```

`command_id` é o código do comando que a pessoa confirmou na tela (veja `confirm_command`).

### 2.2. Protocolo de Eventos SSE (`text/event-stream`)
Cada linha enviada pelo backend segue o formato padrão `data: <JSON>\n\n`.

| Tipo de Evento (`type`) | Payload Exemplo | Descrição |
| :--- | :--- | :--- |
| `token` | `{"type": "token", "content": "Analisando"}` | Token de texto emitido em tempo real. |
| `tool_start` | `{"type": "tool_start", "tool": "web_search", "label": "Pesquisando na internet", "details": "IA"}` | Disparado antes de executar uma ferramenta. |
| `tool_end` | `{"type": "tool_end", "tool": "web_search", "success": true, "data": {...}}` | Disparado após término da ferramenta. |
| `confirm_command` | `{"type": "confirm_command", "id": "...", "command": "dir", "dangerous": false}` | Pede o sim da pessoa antes de rodar um comando no PC. Nada rodou ainda. |
| `client_action` | `{"type": "client_action", "action": "open_url", "url": "https://arxiv.org/abs/..."}` | Comanda o navegador do cliente a abrir uma URL em nova aba. |
| `model_changed` | `{"type": "model_changed", "provider": "google", "from": "gemini-x", "to": "gemini-3.8-flash"}` | O modelo pedido não existe mais e o Atom usou outro. |
| `report_created` | `{"type": "report_created", "filename": "ia.md", "title": "IA", "content": "...", "download_url": "/api/researches/ia.md/download"}` | Notifica que um arquivo foi gerado e disponibiliza o download imediato. |
| `stream_end` | `{"type": "stream_end", "full_content": "Resposta completa..."}` | Finalização do streaming da mensagem. |
| `error` | `{"type": "error", "code": "chave_recusada", "provider": "google", "model": "...", "error": "..."}` | Falha com nome. A tela explica cada código em português simples (`backend/core/erros.py`). |
