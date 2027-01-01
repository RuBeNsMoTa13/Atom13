import base64
import json
import logging
import os
import re
import urllib.error
import urllib.request
from pathlib import Path
from typing import List, Dict, Any, AsyncGenerator, Iterator, Optional, Union

from starlette.concurrency import iterate_in_threadpool, run_in_threadpool

from ..seguranca import endereco_permitido
from ..tools.system_tool import is_cloud_environment
from .erros import AtomErro, classificar
from .precos import previsao, situacao, uso_do_gemini, uso_padrao_openai

logger = logging.getLogger("atom.core.api_client")

BASE_DIR = Path(__file__).resolve().parent.parent.parent
CONFIG_FILE = BASE_DIR / "config" / "api_models.json"
# Modelos que a pessoa cadastrou neste PC. Fica fora do git para não atrapalhar as atualizações.
MEUS_MODELOS = BASE_DIR / "config" / "meus_modelos.json"
ENV_FILE = BASE_DIR / ".env"

# Carregar arquivo .env manualmente se existir para nao depender de pacote externo
def load_dotenv_if_present():
    if ENV_FILE.exists():
        try:
            with open(ENV_FILE, "r", encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if line and not line.startswith("#") and "=" in line:
                        k, v = line.split("=", 1)
                        k = k.strip()
                        v = v.strip().strip("'\"")
                        if k and v and k not in os.environ:
                            os.environ[k] = v
        except Exception as e:
            logger.warning(f"Erro ao ler .env: {e}")

load_dotenv_if_present()

PROVIDER_DEFAULTS = {
    "google": {"env_var": "GEMINI_API_KEY", "base_url": None},
    "openai": {"env_var": "OPENAI_API_KEY", "base_url": "https://api.openai.com/v1"},
    "groq": {"env_var": "GROQ_API_KEY", "base_url": "https://api.groq.com/openai/v1"},
    "openrouter": {"env_var": "OPENROUTER_API_KEY", "base_url": "https://openrouter.ai/api/v1"},
    "deepseek": {"env_var": "DEEPSEEK_API_KEY", "base_url": "https://api.deepseek.com/v1"},
    "claude": {"env_var": "ANTHROPIC_API_KEY", "base_url": "https://api.anthropic.com/v1"},
    "xai": {"env_var": "XAI_API_KEY", "base_url": "https://api.x.ai/v1"},
    "mistral": {"env_var": "MISTRAL_API_KEY", "base_url": "https://api.mistral.ai/v1"},
    # dev.meta.ai: os modelos Muse. As chaves começam com "LLM_"
    "meta": {"env_var": "META_API_KEY", "base_url": "https://api.meta.ai/v1"},
    # build.nvidia.com (NIM): API compatível com OpenAI, chaves começam com "nvapi-"
    "nvidia": {"env_var": "NVIDIA_API_KEY", "base_url": "https://integrate.api.nvidia.com/v1"},
    "custom": {"env_var": "CUSTOM_API_KEY", "base_url": "http://localhost:8080/v1"},
}

# Com qual modelo começar em cada serviço, e qual usar quando o escolhido sai do ar. Vale o primeiro
# pedaço de nome que existir na lista da chave; entre os que servem, o de versão mais nova.
PREFERIDOS = {
    "google": ["flash", "gemini"],
    "openai": ["gpt-6-luna", "mini", "gpt"],
    "groq": ["openai/gpt-oss-120b", "gpt-oss", "qwen", "llama"],
    "openrouter": ["openrouter/free", ":free"],
    "deepseek": ["deepseek-flash", "flash", "chat"],
    "claude": ["sonnet", "haiku"],
    "xai": ["grok"],
    "mistral": ["mistral-5-flash", "mistral-small", "mistral-large", "mistral"],
    "meta": ["muse-ember", "muse-spark", "muse"],  # o Ember é o mais barato
    "nvidia": ["nvidia/nemotron-3.5-lightning", "nemotron"],
}
SO_SE_NAO_HOUVER_OUTRO = ("lite", "preview", "exp", "thinking", "reasoning", "code")


def _versao(nome: str) -> float:
    m = re.search(r"(\d+)(?:[.\-](\d{1,2}))?(?!\d)", nome)
    return float(f"{m.group(1)}.{m.group(2) or 0}") if m else 0.0


def modelo_recomendado(provider: str, nomes: List[str]) -> Optional[str]:
    """O melhor modelo para conversar entre os que a chave libera. Os que já saíram do ar só na falta de outro."""
    nomes = [n for n in nomes if not situacao(provider, n).get("fora")] or nomes
    for pedaco in PREFERIDOS.get(provider, []):
        servem = [n for n in nomes if pedaco in n.lower()]
        servem = [n for n in servem if not any(x in n.lower() for x in SO_SE_NAO_HOUVER_OUTRO)] or servem
        if servem:
            return max(servem, key=lambda n: (_versao(n), -len(n)))
    return nomes[0] if nomes else None


# Modelos do Gemini que o Atom consegue usar para conversar (texto + imagem da tela, com streaming).
# A chave do Google libera muitos outros (imagem, vídeo, voz, agentes de IDE como o Antigravity,
# computer use, deep research...) que não funcionam no chat do Atom: esses ficam fora da lista.
GEMINI_SKIP = (
    "embedding", "bison", "aqa", "imagen", "veo", "lyria", "robotics", "transcribe", "tts",
    "image", "nano-banana", "audio", "live", "gemma", "antigravity", "computer-use", "deep-research",
    "learnlm", "agent", "codegen", "-code-", "search", "vision", "medlm", "embed",
)


def recebe_imagem(provider: str, model_id: str) -> bool:
    """Na NVIDIA só os modelos de visão (VL/omni) aceitam imagem. Nos outros serviços, tenta: quem não aceita responde com erro."""
    return provider != "nvidia" or any(t in (model_id or "").lower() for t in ("-vl", "omni", "vision", "vlm"))


# Motivos do Google para cortar a resposta
BLOQUEADO = {"SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "RECITATION", "SPII", "IMAGE_SAFETY"}


def gemini_usable(model_id: str) -> bool:
    mid = (model_id or "").lower().replace("models/", "")
    return mid.startswith("gemini-") and not any(x in mid for x in GEMINI_SKIP)


def _parse_image_base64(image_data: Optional[str]) -> Optional[tuple[str, str]]:
    """
    Extrai (raw_base64, mime_type) de strings de imagem recebidas da UI.
    Suporta tanto Data URLs ('data:image/jpeg;base64,...') quanto strings base64 puras.
    """
    if not image_data or not isinstance(image_data, str) or not image_data.strip():
        return None
    data = image_data.strip()
    mime_type = "image/jpeg"
    if data.startswith("data:") and ";base64," in data:
        header, b64_part = data.split(";base64,", 1)
        mime_type = header.replace("data:", "").strip() or "image/jpeg"
        raw_b64 = b64_part.strip()
    else:
        raw_b64 = data
    if not raw_b64:
        return None
    return raw_b64, mime_type


def genai_client(key: str):
    """Cliente do Gemini sempre na API v1beta: os apelidos (gemini-flash-latest) e modelos novos só existem nela.
    Versões novas do pacote google-genai passaram a usar v1 por padrão, o que dava 404."""
    from google import genai
    from google.genai import types
    return genai.Client(api_key=key, http_options=types.HttpOptions(api_version="v1beta"))


_tts_model_cache: Dict[str, str] = {}


def best_tts_model(client, key: str = "") -> str:
    """Modelo de voz (TTS) do Gemini mais novo que a chave libera."""
    if key in _tts_model_cache:
        return _tts_model_cache[key]
    best, best_ver = os.environ.get("ATOM_TTS_MODEL", "gemini-2.5-flash-preview-tts"), -1.0
    if not os.environ.get("ATOM_TTS_MODEL"):
        try:
            for m in client.models.list():
                name = (getattr(m, "name", "") or "").replace("models/", "")
                low = name.lower()
                if "tts" not in low:
                    continue
                mv = re.search(r"gemini-(\d+(?:\.\d+)?)", low)
                ver = (float(mv.group(1)) if mv else 0.0) + (0.01 if "flash" in low else 0.0)
                if ver > best_ver:
                    best, best_ver = name, ver
        except Exception as e:
            logger.warning(f"Não consegui listar modelos de voz do Gemini: {e}")
    _tts_model_cache[key] = best
    return best

_live_model_cache: Dict[str, List[str]] = {}

# Também conversam por voz, mas não servem para o Ao vivo: só traduzem, só escrevem ou usam outra ligação.
_LIVE_DE_OUTRO_TIPO = ("translate", "transcribe", "duplex", "extended-thinking", "tts")


def _ordem_do_live(nome: str) -> tuple:
    """O mais novo primeiro. A família nova recomeçou a conta: "gemini-live-1" veio depois do "gemini-4-live"."""
    nova = re.search(r"gemini-live-(\d+(?:\.\d+)?)(?!.*(?:flash|preview))", nome)
    if nova:
        return (1, float(nova.group(1)), nome)
    antiga = re.search(r"gemini-(?:live-)?(\d+(?:\.\d+)?)", nome)
    return (0, float(antiga.group(1)) if antiga else 0.0, nome)


def best_live_model(client, key: str = "", reserva: bool = False, pedido: str = "") -> str:
    """Modelo do Gemini Live (conversa por voz em tempo real) mais novo que a chave libera. `reserva` = o seguinte.
    `pedido` = a pessoa escolheu um: vale ele, ou um erro se a chave não libera. Nunca troca sem avisar."""
    if os.environ.get("ATOM_LIVE_MODEL"):
        return os.environ["ATOM_LIVE_MODEL"]
    if key not in _live_model_cache:
        nomes = []
        try:
            for m in client.models.list():
                nome = (getattr(m, "name", "") or "").replace("models/", "")
                if ("bidiGenerateContent" in (getattr(m, "supported_actions", None) or [])
                        and nome.lower().startswith("gemini") and not any(t in nome.lower() for t in _LIVE_DE_OUTRO_TIPO)):
                    nomes.append(nome)
        except Exception as e:
            logger.warning(f"Não consegui listar modelos Live do Gemini: {e}")
        if not nomes:
            if pedido:
                return pedido
            return "gemini-3.8-live" if reserva else "gemini-live-1"  # sem guardar: a lista pode voltar
        _live_model_cache[key] = sorted(nomes, key=lambda n: _ordem_do_live(n.lower()), reverse=True)
    nomes = _live_model_cache[key]
    if pedido:
        if pedido not in nomes:
            raise AtomErro("modelo_indisponivel", "google", pedido)
        return pedido
    return nomes[min(int(reserva), len(nomes) - 1)]


def recursos_do_live(modelo: str) -> Dict[str, Any]:
    """`paralelo`: a conversa segue enquanto uma função roda (o 3.1 não sabe fazer isso).
    `idioma`: sem ele a voz sai com sotaque de inglês; os 2.x descobrem sozinhos e recusam o campo."""
    familia, versao, _ = _ordem_do_live(modelo.lower())
    return {"paralelo": bool(familia) or versao != 3.1, "idioma": "pt-BR" if familia or versao >= 3.8 else None}


# Os modelos do GPT que atendem ligação. Só estes: um nome qualquer vindo da tela poderia custar bem mais.
GPT_DA_LIGACAO = ("gpt-realtime-2.1-mini", "gpt-realtime-2.1")
# Quem escreve na tela o que a pessoa falou. É cobrado à parte, por minuto de fala.
# Preço de 31/12/2026: https://developers.openai.com/api/docs/pricing
TRANSCRICAO_DO_GPT = {"modelo": "gpt-transcribe", "por_minuto": 0.0045}


def gpt_client_secret(key: str, modelo: str) -> str:
    """Chave de curta duração (2 min para conectar) para o navegador ligar direto na OpenAI sem ver a chave de verdade."""
    import httpx
    r = httpx.post("https://api.openai.com/v1/realtime/client_secrets", timeout=20,
                   headers={"Authorization": f"Bearer {key}"},
                   json={"expires_after": {"anchor": "created_at", "seconds": 120}, "session": {"type": "realtime", "model": modelo}})
    if r.status_code >= 400:
        erro = RuntimeError(r.text[:500])
        erro.status_code = r.status_code  # classificar() usa o número para dizer o que houve
        raise erro
    return r.json()["value"]


def live_ephemeral_token(key: str) -> str:
    """Token de uso único (vale 30 min, precisa conectar em 2 min) para o navegador abrir o Live
    sem nunca ver a chave guardada na Vercel."""
    import datetime as _dt
    from google import genai
    from google.genai import types
    client = genai.Client(api_key=key, http_options=types.HttpOptions(api_version="v1alpha"))
    now = _dt.datetime.now(tz=_dt.timezone.utc)
    token = client.auth_tokens.create(config={
        "uses": 1,
        "expire_time": now + _dt.timedelta(minutes=30),
        "new_session_expire_time": now + _dt.timedelta(minutes=2),
        "http_options": {"api_version": "v1alpha"},
    })
    return token.name


_best_flash_cache: Dict[str, str] = {}


def best_flash_model(client, key: str = "") -> str:
    """O Gemini Flash mais novo que a chave consegue usar (reserva quando um modelo some)."""
    if key not in _best_flash_cache:
        try:
            nomes = [m["model_id"] for m in _gemini_da_chave(client)]
        except Exception as e:
            logger.warning(f"Não consegui listar modelos do Gemini para achar a reserva: {e}")
            return "gemini-flash-latest"
        _best_flash_cache[key] = modelo_recomendado("google", nomes) or "gemini-flash-latest"
    return _best_flash_cache[key]


def _modelo(provider: str, nome: str, titulo: str = "", descricao: str = "") -> Dict[str, Any]:
    return {"id": f"api:{provider}:{nome}", "name": titulo or nome, "model_id": nome,
            "provider": provider, "description": (descricao or "")[:150]}


def _gemini_da_chave(client) -> List[Dict[str, Any]]:
    """Modelos de conversa do Google que a chave libera."""
    achados = []
    for m in client.models.list():
        nome = (getattr(m, "name", "") or "").replace("models/", "")
        acoes = getattr(m, "supported_actions", None) or []
        if gemini_usable(nome) and (not acoes or "generateContent" in acoes):
            achados.append(_modelo("google", nome, getattr(m, "display_name", ""), getattr(m, "description", "")))
    return achados


class RespostaRuim(Exception):
    """Resposta de erro de um serviço chamado sem biblioteca própria."""

    def __init__(self, code: int, corpo: str):
        super().__init__(corpo)
        self.code = code


def _abrir(url: str, cabecalhos: Dict[str, str], corpo: Optional[dict] = None, timeout: int = 15):
    """Faz o pedido e guarda o texto do erro, que é onde o serviço explica o motivo."""
    req = urllib.request.Request(url, headers={"User-Agent": "atom", "Content-Type": "application/json", **cabecalhos},
                                 data=json.dumps(corpo).encode("utf-8") if corpo is not None else None)
    try:
        return urllib.request.urlopen(req, timeout=timeout)
    except urllib.error.HTTPError as e:
        raise RespostaRuim(e.code, e.read().decode("utf-8", "ignore")) from e


def _pedir_json(url: str, cabecalhos: Dict[str, str]) -> Dict[str, Any]:
    with _abrir(url, cabecalhos) as r:
        return json.loads(r.read().decode("utf-8"))


GEMINI_REST = "https://generativelanguage.googleapis.com/v1beta"

class ApiModelManager:
    # --- CATÁLOGO ---
    @staticmethod
    def _ler(arquivo: Path) -> List[Dict[str, Any]]:
        try:
            return json.loads(arquivo.read_text(encoding="utf-8")) if arquivo.exists() else []
        except (OSError, ValueError) as e:
            logger.error(f"Não consegui ler {arquivo.name}: {e}")
            return []

    def list_models(self) -> List[Dict[str, Any]]:
        """Modelos sugeridos e os que a pessoa cadastrou. Diz se há chave no servidor, sem mostrar a chave."""
        load_dotenv_if_present()
        meus = {m["id"]: {**m, "mine": True} for m in self._ler(MEUS_MODELOS)}
        todos = {**{m["id"]: m for m in self._ler(CONFIG_FILE)}, **meus}
        return [{**m, "has_env_key": bool(self.resolve_api_key(m)), "type": "api"} for m in todos.values()]

    def providers_with_env_key(self) -> List[str]:
        """Serviços com chave guardada no servidor (.env ou painel de quem hospeda)."""
        load_dotenv_if_present()
        return [p for p in PROVIDER_DEFAULTS if self.resolve_api_key({"provider": p})]

    def get_model(self, model_id: str) -> Optional[Dict[str, Any]]:
        """Dados de um modelo de API. None quer dizer modelo do Ollama."""
        achado = next((m for m in self.list_models() if m["id"] == model_id), None)
        if achado:
            return achado
        partes = (model_id or "").strip().split(":", 2)
        if len(partes) == 3 and partes[0] == "api":
            return {"id": model_id, "name": partes[2], "provider": partes[1], "model_id": partes[2], "type": "api"}
        return None

    def add_model(self, data: Dict[str, Any]) -> Dict[str, Any]:
        """Cadastra um modelo neste PC. Só nome e endereço: chave nunca é gravada."""
        provider = (data.get("provider") or "").strip().lower()
        nome = (data.get("model_id") or "").strip()
        endereco = (data.get("base_url") or "").strip()
        if provider not in PROVIDER_DEFAULTS or not nome:
            return {"success": False, "error": "Escolha o serviço e escreva o nome do modelo."}
        if endereco and not endereco_permitido(endereco, is_cloud_environment()):
            return {"success": False, "error": "Esse endereço não serve. Ele começa com http:// ou https://."}
        novo = {
            "id": f"api:{provider}:{nome}",
            "name": (data.get("name") or "").strip() or nome,
            "provider": provider,
            "model_id": nome,
            "base_url": endereco or None,
            "description": (data.get("description") or "").strip(),
        }
        self._gravar([m for m in self._ler(MEUS_MODELOS) if m["id"] != novo["id"]] + [novo])
        return {"success": True, "model": novo}

    def delete_model(self, model_id: str) -> bool:
        meus = self._ler(MEUS_MODELOS)
        restantes = [m for m in meus if m["id"] != model_id]
        if len(restantes) == len(meus):
            return False
        self._gravar(restantes)
        return True

    @staticmethod
    def _gravar(modelos: List[Dict[str, Any]]) -> None:
        MEUS_MODELOS.parent.mkdir(parents=True, exist_ok=True)
        MEUS_MODELOS.write_text(json.dumps(modelos, indent=2, ensure_ascii=False), encoding="utf-8")

    # --- CHAVES ---
    def resolve_api_key(self, model_cfg: Dict[str, Any], session_key: Optional[str] = None) -> Optional[str]:
        """A chave colada no navegador vale primeiro; depois a guardada no servidor."""
        if session_key and session_key.strip():
            return session_key.strip()
        provider = model_cfg.get("provider", "")
        nomes = [model_cfg.get("env_var"), PROVIDER_DEFAULTS.get(provider, {}).get("env_var")]
        if provider == "google":
            nomes.append("GOOGLE_API_KEY")
        return next((os.environ[n].strip() for n in nomes if n and os.environ.get(n, "").strip()), None)

    def _chave_para_usar(self, model_cfg: Dict[str, Any], session_key: Optional[str] = None) -> Optional[str]:
        """O servidor da própria pessoa (LM Studio, llama.cpp) costuma não pedir chave."""
        sem_chave = "sem-chave" if model_cfg.get("provider") == "custom" and not is_cloud_environment() else None
        return self.resolve_api_key(model_cfg, session_key) or sem_chave

    def _endereco(self, provider: str, base_url: Optional[str] = None) -> Optional[str]:
        """Onde o serviço atende. No servidor da pessoa, vale o endereço que ela cadastrou."""
        cadastrados = self._ler(MEUS_MODELOS) if provider == "custom" and not base_url else []
        dela = next((m["base_url"] for m in cadastrados if m.get("provider") == "custom" and m.get("base_url")), None)
        return base_url or dela or PROVIDER_DEFAULTS.get(provider, {}).get("base_url")

    # --- O QUE A CHAVE LIBERA ---
    def list_provider_models(self, provider: str, session_key: Optional[str] = None,
                             check: bool = False) -> List[Dict[str, Any]]:
        """Modelos de conversa que a chave libera. Levanta AtomErro quando a chave não serve.
        `check` confere a chave também nos serviços que mostram a lista para qualquer um."""
        provider = (provider or "").lower()
        cfg = PROVIDER_DEFAULTS.get(provider)
        if not cfg:
            raise AtomErro("desconhecido", provider, detalhe=f"Serviço desconhecido: {provider}")
        key = self._chave_para_usar({"provider": provider}, session_key)
        if not key:
            raise AtomErro("sem_chave", provider)
        try:
            if provider == "google":
                return self._listar_google(key)
            return self._listar_padrao_openai(provider, self._endereco(provider), key, check)
        except Exception as e:
            erro = classificar(e, provider, chave=key)
            logger.warning(f"Não consegui listar modelos de {provider} ({erro.codigo})")
            raise erro from e

    @staticmethod
    def _listar_google(key: str) -> List[Dict[str, Any]]:
        try:
            return _gemini_da_chave(genai_client(key))
        except ImportError:
            data = _pedir_json(f"{GEMINI_REST}/models?pageSize=1000", {"x-goog-api-key": key})
            return [_modelo("google", nome, m.get("displayName", ""), m.get("description", ""))
                    for m in data.get("models", [])
                    for nome in [m.get("name", "").replace("models/", "")]
                    if gemini_usable(nome) and "generateContent" in m.get("supportedGenerationMethods", [])]

    @staticmethod
    def _listar_padrao_openai(provider: str, base_url: str, key: str, check: bool) -> List[Dict[str, Any]]:
        if provider == "custom" and is_cloud_environment():
            raise AtomErro("so_no_pc", provider)
        if provider == "claude":
            cabecalhos, busca = {"x-api-key": key, "anthropic-version": "2023-06-01"}, "?limit=100"
        else:
            cabecalhos, busca = {"Authorization": f"Bearer {key}"}, ""
        if check and provider == "openrouter":
            _pedir_json(f"{base_url}/key", cabecalhos)
        data = _pedir_json(f"{base_url}/models{busca}", cabecalhos)
        skip = ("embedding", "whisper", "tts", "dall-e", "moderation", "image", "audio", "transcribe",
                "realtime", "search", "guard", "davinci", "babbage")
        if provider == "meta":
            skip = skip + ("video", "voice", "sam-")
        if provider == "nvidia":
            # O catálogo da NVIDIA mistura modelos que não conversam (embeddings, detectores, tradutor...)
            skip = skip + ("embed", "retriever", "rerank", "nvclip", "detector", "translate", "safety",
                           "gliner", "calibration", "reward", "parse", "starcoder", "cosmos", "decision")
        achados = [_modelo(provider, str(m["id"]), m.get("name") or m.get("display_name") or "", m.get("description") or "")
                   for m in data.get("data", []) if m.get("id") and not any(x in str(m["id"]).lower() for x in skip)]
        # Nemotron primeiro na NVIDIA; nos outros, ordem alfabética
        return sorted(achados, key=lambda m: (provider == "nvidia" and not m["model_id"].startswith("nvidia/nemotron"), m["model_id"]))

    async def test_connection(self, provider: str, model_id: str = "", api_key: str = "",
                              base_url: Optional[str] = None) -> Dict[str, Any]:
        """Pergunta uma coisa curta com a chave, pelo mesmo caminho da conversa. Nada é gravado."""
        provider = (provider or "").lower()
        try:
            nome = (model_id or "").strip()
            if not nome:
                lista = await run_in_threadpool(self.list_provider_models, provider, api_key)
                nome = modelo_recomendado(provider, [m["model_id"] for m in lista]) or ""
            cfg = {"provider": provider, "model_id": nome, "base_url": (base_url or "").strip() or None}
            async for pedaco in self.chat_stream(cfg, [{"role": "user", "content": "Responda apenas: OK"}], session_key=api_key):
                if isinstance(pedaco, str):
                    break
                nome = pedaco.get("to", nome)
            return {"success": True, "model": nome}
        except Exception as e:
            return {"success": False, **classificar(e, provider, model_id, api_key).dados()}

    # --- CONVERSA ---
    async def chat_stream(
        self,
        model_cfg: Dict[str, Any],
        messages: List[Dict[str, str]],
        image_base64: Optional[str] = None,
        session_key: Optional[str] = None,
        temperature: float = 0.7,
        system_prompt: Optional[str] = None
    ) -> AsyncGenerator[Union[str, Dict[str, Any]], None]:
        """
        Resposta aos pedaços. Problema vira AtomErro, nunca texto no meio da resposta.
        Quando o modelo escolhido não existe mais, avisa (`model_changed`) e segue com o recomendado da chave.
        O que foi gasto chega em `uso`; `uso_previsto` vem antes, para o caso de a pessoa interromper.
        """
        provider = (model_cfg.get("provider") or "openai").lower()
        model_id = model_cfg.get("model_id") or "gemini-flash-latest"
        api_key = self._chave_para_usar({**model_cfg, "provider": provider}, session_key)
        if not api_key:
            raise AtomErro("sem_chave", provider, model_id)
        image = _parse_image_base64(image_base64)
        falar = self._falar_gemini if provider == "google" else self._falar_padrao_openai

        for ultima in (False, True):
            falou = False
            yield await run_in_threadpool(previsao, provider, model_id,
                                          [system_prompt or ""] + [m.get("content", "") for m in messages], bool(image))
            try:
                async for pedaco in falar({**model_cfg, "provider": provider, "model_id": model_id},
                                          messages, image, api_key, temperature, system_prompt):
                    falou = falou or isinstance(pedaco, str)
                    yield pedaco
                if not falou:
                    raise AtomErro("vazio", provider, model_id)
                return
            except Exception as e:
                erro = classificar(e, provider, model_id, api_key)
                logger.warning(f"{provider}/{model_id} falhou ({erro.codigo}): {erro.detalhe}")
                novo = None
                if erro.codigo == "modelo_indisponivel" and not falou and not ultima:
                    novo = await run_in_threadpool(self._reserva, provider, model_id, session_key)
                if not novo:
                    raise erro from e
                yield {"type": "model_changed", "provider": provider, "from": model_id, "to": novo}
                model_id = novo

    def _reserva(self, provider: str, model_id: str, session_key: Optional[str]) -> Optional[str]:
        try:
            nomes = [m["model_id"] for m in self.list_provider_models(provider, session_key) if m["model_id"] != model_id]
        except AtomErro:
            return None
        return modelo_recomendado(provider, nomes)

    async def _falar_gemini(self, cfg, messages, image, api_key, temperature, system_prompt) -> AsyncGenerator[Union[str, Dict[str, Any]], None]:
        # A biblioteca do Google espera a resposta parada; numa thread, o Atom atende as outras telas enquanto isso
        try:
            import google.genai  # noqa: F401
            falar = self._gemini_pela_biblioteca
        except ImportError:
            falar = self._gemini_pelo_rest
        async for pedaco in iterate_in_threadpool(falar(cfg["model_id"], messages, image, api_key, temperature, system_prompt)):
            yield pedaco

    @staticmethod
    def _gemini_pela_biblioteca(model_id, messages, image, api_key, temperature, system_prompt) -> Iterator[Union[str, Dict[str, Any]]]:
        from google.genai import types
        client = genai_client(api_key)
        contents = []
        for i, m in enumerate(messages):
            role = "user" if m.get("role") == "user" else "model"
            parts = [types.Part.from_text(text=m.get("content", ""))]
            if image and i == len(messages) - 1 and role == "user":  # a imagem da tela vai na última mensagem
                parts.append(types.Part.from_bytes(data=base64.b64decode(image[0]), mime_type=image[1]))
            contents.append(types.Content(role=role, parts=parts))
        config = types.GenerateContentConfig(temperature=temperature, system_instruction=system_prompt or None)
        uso, bloqueado = None, False
        for chunk in client.models.generate_content_stream(model=model_id, contents=contents, config=config):
            if chunk.text:
                yield chunk.text
            # A conta vem em todo pedaço, sempre com o total até ali: vale a última
            uso = uso_do_gemini(getattr(chunk, "usage_metadata", None), model_id, getattr(chunk, "model_version", None)) or uso
            bloqueio = getattr(chunk.prompt_feedback, "block_reason", None)
            fim = getattr(chunk.candidates[0], "finish_reason", None) if chunk.candidates else None
            if bloqueio or getattr(fim, "name", "") in BLOQUEADO:
                bloqueado = True
                break
        if uso:
            yield uso
        if bloqueado:
            raise AtomErro("bloqueado", "google", model_id)

    @staticmethod
    def _gemini_pelo_rest(model_id, messages, image, api_key, temperature, system_prompt) -> Iterator[Union[str, Dict[str, Any]]]:
        """O mesmo pedido sem a biblioteca google-genai instalada."""
        contents = [{"role": "user" if m.get("role") == "user" else "model", "parts": [{"text": m.get("content", "")}]}
                    for m in messages]
        if image and contents[-1]["role"] == "user":
            contents[-1]["parts"].append({"inline_data": {"mime_type": image[1], "data": image[0]}})
        corpo = {"contents": contents, "generationConfig": {"temperature": temperature}}
        if system_prompt:
            corpo["system_instruction"] = {"parts": [{"text": system_prompt}]}
        uso, bloqueado = None, False
        with _abrir(f"{GEMINI_REST}/models/{model_id}:streamGenerateContent?alt=sse", {"x-goog-api-key": api_key}, corpo, 60) as resp:
            for linha in resp:
                if not linha.startswith(b"data: "):
                    continue
                pedaco = json.loads(linha[6:].decode("utf-8"))
                uso = uso_do_gemini(pedaco.get("usageMetadata"), model_id, pedaco.get("modelVersion")) or uso
                candidato = (pedaco.get("candidates") or [{}])[0]
                for parte in (candidato.get("content") or {}).get("parts", []):
                    if parte.get("text"):
                        yield parte["text"]
                if (pedaco.get("promptFeedback") or {}).get("blockReason") or candidato.get("finishReason") in BLOQUEADO:
                    bloqueado = True
                    break
        if uso:
            yield uso
        if bloqueado:
            raise AtomErro("bloqueado", "google", model_id)

    async def _falar_padrao_openai(self, cfg, messages, image, api_key, temperature, system_prompt) -> AsyncGenerator[Union[str, Dict[str, Any]], None]:
        """OpenAI e todos os serviços que copiam a API dela."""
        from openai import AsyncOpenAI
        provider, model_id = cfg["provider"], cfg["model_id"]
        url = self._endereco(provider, cfg.get("base_url"))
        if provider not in PROVIDER_DEFAULTS or not url:
            raise AtomErro("modelo_indisponivel", provider, model_id)
        if url != PROVIDER_DEFAULTS[provider]["base_url"] or provider == "custom":
            if not await run_in_threadpool(endereco_permitido, url, is_cloud_environment()):
                raise AtomErro("so_no_pc", provider, model_id)

        if not recebe_imagem(provider, model_id):
            image = None
        conversa: List[Dict[str, Any]] = [{"role": "system", "content": system_prompt}] if system_prompt else []
        conversa += [{"role": m.get("role", "user"), "content": m.get("content", "")} for m in messages]
        if image and conversa[-1]["role"] == "user":
            conversa[-1]["content"] = [
                {"type": "text", "text": conversa[-1]["content"]},
                {"type": "image_url", "image_url": {"url": f"data:{image[1]};base64,{image[0]}"}},
            ]

        pedido = {"model": model_id, "messages": conversa, "stream": True, "temperature": temperature,
                  "stream_options": {"include_usage": True}}  # no fim, o serviço diz quanto gastou
        if provider == "meta":  # o Muse sempre pensa antes, cobra isso como saída e vem no nível mais alto
            pedido["reasoning_effort"] = "low"
        async with AsyncOpenAI(api_key=api_key, base_url=url) as client:
            while True:
                try:
                    resposta = await client.chat.completions.create(**pedido)
                    break
                except Exception as e:
                    recusado = self._campo_recusado(e, pedido)
                    if not recusado:
                        raise
                    del pedido[recusado]
            uso = None
            async for chunk in resposta:
                if chunk.choices and chunk.choices[0].delta and chunk.choices[0].delta.content:
                    yield chunk.choices[0].delta.content
                uso = uso_padrao_openai(getattr(chunk, "usage", None), provider, model_id, getattr(chunk, "model", None)) or uso
            if uso:
                yield uso

    @staticmethod
    def _campo_recusado(erro: Exception, pedido: Dict[str, Any]) -> Optional[str]:
        """Nem todo modelo deixa escolher a criatividade, e nem todo servidor sabe dizer quanto gastou: tira e pede de novo."""
        if getattr(erro, "status_code", None) not in (400, 422):
            return None
        for campo, sinais in (("temperature", ("temperature",)), ("stream_options", ("stream_options", "include_usage")),
                              ("reasoning_effort", ("reasoning",))):
            if campo in pedido and any(s in str(erro) for s in sinais):
                return campo
        return None


api_model_manager = ApiModelManager()
