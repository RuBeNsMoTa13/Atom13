import asyncio
import logging
from typing import List, Dict, Any, AsyncGenerator, Optional
import ollama

import urllib.request

from .erros import classificar

logger = logging.getLogger("atom.core.ollama")

# Janela de contexto pedida ao Ollama (tokens). O padrão dele é pequeno.
OLLAMA_NUM_CTX = 8192

class OllamaManager:
    def __init__(self, host: str = "http://localhost:11434"):
        self.host = host
        self._veem: Dict[str, bool] = {}
        try:
            self.client = ollama.Client(host=host, timeout=2.0)
            # Chat e download podem levar minutos num modelo local (carregar o modelo,
            # ler o prompt): 2s aqui derrubava a resposta antes do primeiro token.
            self.async_client = ollama.AsyncClient(host=host, timeout=300.0)
        except Exception:
            self.client = ollama.Client(host=host)
            self.async_client = ollama.AsyncClient(host=host)

    def is_available(self, timeout: float = 0.8) -> bool:
        """Verifica de forma ultra-rápida se o servidor Ollama está respondendo."""
        try:
            req = urllib.request.Request(f"{self.host}/api/tags")
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.status == 200
        except Exception:
            return False

    def list_models(self) -> List[Dict[str, Any]]:
        """Lista todos os modelos locais instalados no Ollama (retorno imediato se offline)."""
        if not self.is_available():
            return []
        try:
            response = self.client.list()
            raw_models = response.get("models", [])
            models_list = []
            
            for m in raw_models:
                # Tratar atributos conforme versão do SDK
                name = m.get("model", m.get("name", "unknown"))
                size_bytes = m.get("size", 0)
                size_gb = round(size_bytes / (1024**3), 2) if size_bytes else 0
                modified = m.get("modified_at", "")
                
                models_list.append({
                    "id": name,
                    "name": name,
                    "size_gb": size_gb,
                    "modified": modified,
                    "details": m.get("details", {})
                })
            return models_list
        except Exception as e:
            logger.warning(f"Erro ao listar modelos do Ollama: {e}")
            return []

    async def recebe_imagem(self, model: str) -> Optional[bool]:
        """Se o modelo enxerga imagens, perguntando ao Ollama. None = ele não respondeu."""
        if model not in self._veem:
            try:
                dados = await asyncio.wait_for(self.async_client.show(model), 5)
            except Exception as e:
                logger.info(f"Não consegui saber se {model} enxerga imagens: {e}")
                return None
            sabe = dados.get("capabilities")
            if sabe is None:  # Ollama antigo não diz; o leitor de imagem aparece entre as famílias
                familias = (dados.get("details") or {}).get("families") or []
                self._veem[model] = any(f in ("clip", "mllama") for f in familias)
            else:
                self._veem[model] = "vision" in sabe
        return self._veem[model]

    async def pull_model_stream(self, model_name: str) -> AsyncGenerator[Dict[str, Any], None]:
        """Faz o pull de um novo modelo com streaming de progresso."""
        try:
            async for progress in await self.async_client.pull(model_name, stream=True):
                # Nos passos sem tamanho (ex.: "pulling manifest") esses campos vêm vazios
                completed = progress.get("completed") or 0
                total = progress.get("total") or 0
                percent = round((completed / total * 100), 1) if total > 0 else 0
                
                self._veem.pop(model_name, None)  # a versão nova pode enxergar
                yield {
                    "status": progress.get("status", "baixando"),
                    "completed": completed,
                    "total": total,
                    "percent": percent,
                    "done": progress.get("status") == "success"
                }
        except Exception as e:
            logger.error(f"Erro no download do modelo {model_name}: {e}")
            yield {"status": "error", "done": True, **classificar(e, "ollama", model_name).dados()}

    async def chat_stream(
        self,
        model: str,
        messages: List[Dict[str, str]],
        temperature: float = 0.7,
        system_prompt: Optional[str] = None,
        image: Optional[str] = None
    ) -> AsyncGenerator[str, None]:
        """Gera resposta em streaming token por token. Problema vira AtomErro.
        `image` é a tela em base64 puro, sem o começo "data:"; vai na última mensagem."""
        full_messages = []
        if system_prompt:
            full_messages.append({"role": "system", "content": system_prompt})
        full_messages.extend(messages)
        if image and full_messages[-1]["role"] == "user":
            full_messages[-1] = {**full_messages[-1], "images": [image]}

        options = {
            "temperature": temperature,
            # Contexto maior que o padrão do Ollama (2048/4096): o padrão cortava o
            # início do prompt em conversas longas com resultados de pesquisa.
            "num_ctx": OLLAMA_NUM_CTX,
        }

        try:
            response = await self.async_client.chat(
                model=model,
                messages=full_messages,
                stream=True,
                options=options
            )
            async for chunk in response:
                content = chunk.get("message", {}).get("content", "")
                if content:
                    yield content
        except Exception as e:
            logger.error(f"Erro no chat streaming com {model}: {e}")
            raise classificar(e, "ollama", model) from e

ollama_manager = OllamaManager()
