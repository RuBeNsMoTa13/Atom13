import os
import json
import logging
from pathlib import Path
from typing import List, Dict, Any, AsyncGenerator, Optional

logger = logging.getLogger("jarvis.core.api_client")

BASE_DIR = Path(__file__).resolve().parent.parent.parent
CONFIG_DIR = BASE_DIR / "config"
CONFIG_FILE = CONFIG_DIR / "api_models.json"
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
    "google": {
        "env_var": "GEMINI_API_KEY",
        "default_model": "gemini-flash-latest",
        "base_url": None
    },
    "openai": {
        "env_var": "OPENAI_API_KEY",
        "default_model": "gpt-4o-mini",
        "base_url": "https://api.openai.com/v1"
    },
    "groq": {
        "env_var": "GROQ_API_KEY",
        "default_model": "llama-3.3-70b-versatile",
        "base_url": "https://api.groq.com/openai/v1"
    },
    "openrouter": {
        "env_var": "OPENROUTER_API_KEY",
        "default_model": "anthropic/claude-3.5-sonnet",
        "base_url": "https://openrouter.ai/api/v1"
    },
    "deepseek": {
        "env_var": "DEEPSEEK_API_KEY",
        "default_model": "deepseek-chat",
        "base_url": "https://api.deepseek.com/v1"
    },
    "claude": {
        "env_var": "ANTHROPIC_API_KEY",
        "default_model": "claude-sonnet-4-5",
        "base_url": "https://api.anthropic.com/v1"
    },
    "xai": {
        "env_var": "XAI_API_KEY",
        "default_model": "grok-4",
        "base_url": "https://api.x.ai/v1"
    },
    "mistral": {
        "env_var": "MISTRAL_API_KEY",
        "default_model": "mistral-large-latest",
        "base_url": "https://api.mistral.ai/v1"
    },
    "nvidia": {
        # build.nvidia.com (NIM): API compatível com OpenAI, chaves começam com "nvapi-"
        "env_var": "NVIDIA_API_KEY",
        "default_model": "nvidia/nemotron-3.5-lightning-30b-a3b",
        "base_url": "https://integrate.api.nvidia.com/v1"
    },
    "custom": {
        "env_var": "CUSTOM_API_KEY",
        "default_model": "custom-model",
        "base_url": "http://localhost:8080/v1"
    }
}


# Modelos baratos/rápidos preferidos para o botão "testar conexão", por provedor
TEST_MODEL_PREFS = {
    "openai": ["gpt-4o-mini", "gpt-4.1-mini", "gpt-4o"],
    "groq": ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"],
    "deepseek": ["deepseek-chat"],
    "claude": ["haiku", "sonnet"],
    "xai": ["mini", "grok"],
    "mistral": ["mistral-small-latest", "mistral-large-latest"],
    "nvidia": ["nvidia/nemotron-3.5-lightning-30b-a3b", "nemotron"],
    "openrouter": [":free"],
}


def pick_test_model(provider: str, requested: Optional[str], available: List[str]) -> str:
    """Modelo para testar a chave: o pedido se existir, senão um preferido da lista, senão o primeiro."""
    default = PROVIDER_DEFAULTS.get(provider, {}).get("default_model")
    if not available:
        return requested or default or "gpt-4o-mini"
    if requested and requested in available:
        return requested
    for pref in TEST_MODEL_PREFS.get(provider, []):
        hit = next((m for m in available if m == pref), None) or next((m for m in available if pref in m), None)
        if hit:
            return hit
    if default and default in available:
        return default
    return available[0]

# Modelos do Gemini que o Atom consegue usar para conversar (texto + imagem da tela, com streaming).
# A chave do Google libera muitos outros (imagem, vídeo, voz, agentes de IDE como o Antigravity,
# computer use, deep research...) que não funcionam no chat do Atom: esses ficam fora da lista.
GEMINI_SKIP = (
    "embedding", "bison", "aqa", "imagen", "veo", "lyria", "robotics", "transcribe", "tts",
    "image", "nano-banana", "audio", "live", "gemma", "antigravity", "computer-use", "deep-research",
    "learnlm", "agent", "codegen", "-code-", "search", "vision", "medlm", "embed",
)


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
    import re as _re
    best, best_ver = os.environ.get("ATOM_TTS_MODEL", "gemini-2.5-flash-preview-tts"), -1.0
    if not os.environ.get("ATOM_TTS_MODEL"):
        try:
            for m in client.models.list():
                name = (getattr(m, "name", "") or "").replace("models/", "")
                low = name.lower()
                if "tts" not in low:
                    continue
                mv = _re.search(r"gemini-(\d+(?:\.\d+)?)", low)
                ver = (float(mv.group(1)) if mv else 0.0) + (0.01 if "flash" in low else 0.0)
                if ver > best_ver:
                    best, best_ver = name, ver
        except Exception as e:
            logger.warning(f"Não consegui listar modelos de voz do Gemini: {e}")
    _tts_model_cache[key] = best
    return best

_live_model_cache: Dict[str, str] = {}


def best_live_model(client, key: str = "", native: bool = True) -> str:
    """Modelo do Gemini Live (conversa por voz em tempo real) mais novo que a chave libera.
    Prefere os de áudio nativo, que soam mais naturais e deixam interromper falando."""
    if os.environ.get("ATOM_LIVE_MODEL"):
        return os.environ["ATOM_LIVE_MODEL"]
    ck = f"{key}|{native}"
    if ck in _live_model_cache:
        return _live_model_cache[ck]
    import re as _re
    best, best_score = ("gemini-2.5-flash-native-audio-preview-09-2025" if native else "gemini-live-2.5-flash-preview"), -1.0
    try:
        for m in client.models.list():
            name = (getattr(m, "name", "") or "").replace("models/", "")
            actions = getattr(m, "supported_actions", None) or []
            low = name.lower()
            if "bidiGenerateContent" not in actions or not low.startswith("gemini"):
                continue
            mv = _re.search(r"gemini-(\d+(?:\.\d+)?)", low)
            is_native = "native-audio" in low
            # nativo: voz gerada direto pelo modelo (mais natural); sem nativo: usa as mesmas vozes do modo normal
            score = (float(mv.group(1)) if mv else 0.0) + (5 if is_native == native else 0) + (0.01 if "flash" in low else 0)
            if score > best_score:
                best, best_score = name, score
    except Exception as e:
        logger.warning(f"Não consegui listar modelos Live do Gemini: {e}")
    _live_model_cache[ck] = best
    return best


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
    """Escolhe o Gemini Flash mais novo que a chave consegue usar (reserva quando um modelo some)."""
    if key in _best_flash_cache:
        return _best_flash_cache[key]
    import re as _re
    best, best_ver = "gemini-flash-latest", -1.0
    try:
        for m in client.models.list():
            name = (getattr(m, "name", "") or "").replace("models/", "")
            actions = getattr(m, "supported_actions", None) or []
            if actions and "generateContent" not in actions:
                continue
            low = name.lower()
            if "flash" not in low or any(x in low for x in ("lite", "image", "tts", "live", "audio", "thinking", "exp", "preview")):
                continue
            mv = _re.search(r"gemini-(\d+(?:\.\d+)?)", low)
            ver = float(mv.group(1)) if mv else 0.0
            if ver > best_ver:
                best, best_ver = name, ver
    except Exception as e:
        logger.warning(f"Não consegui listar modelos do Gemini para achar a reserva: {e}")
    _best_flash_cache[key] = best
    return best

class ApiModelManager:
    def __init__(self):
        try:
            CONFIG_DIR.mkdir(parents=True, exist_ok=True)
            if not CONFIG_FILE.exists():
                with open(CONFIG_FILE, "w", encoding="utf-8") as f:
                    json.dump([], f, indent=2)
        except OSError as e:
            # Pasta somente leitura (Vercel): segue com o catálogo versionado
            logger.warning(f"Catálogo de modelos somente leitura: {e}")

    def list_models(self) -> List[Dict[str, Any]]:
        """
        Retorna a lista de modelos de API cadastrados.
        Informa se a chave está configurada no ambiente do sistema operacional/dotenv.
        NENHUMA CHAVE É EXPOSTA.
        """
        load_dotenv_if_present()
        try:
            if not CONFIG_FILE.exists():
                return []
            with open(CONFIG_FILE, "r", encoding="utf-8") as f:
                models = json.load(f)
            
            result = []
            for m in models:
                env_var = m.get("env_var", "")
                has_env = bool(os.environ.get(env_var)) if env_var else False
                
                result.append({
                    "id": m["id"],
                    "name": m["name"],
                    "provider": m["provider"],
                    "model_id": m["model_id"],
                    "base_url": m.get("base_url"),
                    "env_var": env_var,
                    "has_env_key": has_env,
                    "description": m.get("description", ""),
                    "type": "api"
                })
            return result
        except Exception as e:
            logger.error(f"Erro ao ler {CONFIG_FILE}: {e}")
            return []

    def get_model(self, model_id: str) -> Optional[Dict[str, Any]]:
        # 1. Procurar no catalogo cadastrado
        models = self.list_models()
        for m in models:
            if m["id"] == model_id or m["model_id"] == model_id:
                return m
            # Tratar caso de api:google:gemini-3.6-flash vs gemini-3.6-flash
            if model_id.endswith(m["model_id"]):
                return m

        # 2. Resolução dinâmica de modelo digitado manualmente pelo usuário
        clean_id = model_id.strip()
        
        # Casos explícitos com prefixo
        if clean_id.startswith("api:"):
            parts = clean_id.split(":", 2)
            if len(parts) == 3:
                prov, m_id = parts[1], parts[2]
                env_v = PROVIDER_DEFAULTS.get(prov, {}).get("env_var", "API_KEY")
                base_u = PROVIDER_DEFAULTS.get(prov, {}).get("base_url")
                return {
                    "id": clean_id,
                    "name": f"{prov.upper()}: {m_id}",
                    "provider": prov,
                    "model_id": m_id,
                    "base_url": base_u,
                    "env_var": env_v,
                    "type": "api"
                }

        # Detecção inteligente por prefixo do nome do modelo
        lower = clean_id.lower()
        if lower.startswith("gemini-") or "gemini" in lower:
            # Modelo Google
            clean_m = lower.replace("google:", "").replace("api:google:", "").strip()
            return {
                "id": f"api:google:{clean_m}",
                "name": f"Google {clean_m}",
                "provider": "google",
                "model_id": clean_m,
                "env_var": "GEMINI_API_KEY",
                "type": "api"
            }
        elif lower.startswith("gpt-") or lower.startswith("o1") or lower.startswith("o3"):
            # Modelo OpenAI
            clean_m = lower.replace("openai:", "").replace("api:openai:", "").strip()
            return {
                "id": f"api:openai:{clean_m}",
                "name": f"OpenAI {clean_m}",
                "provider": "openai",
                "model_id": clean_m,
                "env_var": "OPENAI_API_KEY",
                "base_url": "https://api.openai.com/v1",
                "type": "api"
            }
        elif lower.startswith("groq:") or lower.startswith("llama-"):
            clean_m = lower.replace("groq:", "").replace("api:groq:", "").strip()
            return {
                "id": f"api:groq:{clean_m}",
                "name": f"Groq {clean_m}",
                "provider": "groq",
                "model_id": clean_m,
                "env_var": "GROQ_API_KEY",
                "base_url": "https://api.groq.com/openai/v1",
                "type": "api"
            }

        return None

    def list_provider_models(self, provider: str, session_key: Optional[str] = None) -> List[Dict[str, Any]]:
        """Todos os modelos de conversa que a chave do provedor libera (Google ou APIs no padrão OpenAI)."""
        provider = (provider or "").lower()
        if provider == "google":
            return [m for m in self.list_google_models(session_key) if gemini_usable(m["model_id"])]

        cfg = PROVIDER_DEFAULTS.get(provider)
        if not cfg or not cfg.get("base_url"):
            return []
        key = self.resolve_api_key({"provider": provider, "env_var": cfg["env_var"]}, session_key)
        if not key:
            return []
        import urllib.request
        if provider == "claude":
            headers = {"x-api-key": key, "anthropic-version": "2023-06-01", "User-Agent": "atom"}
        else:
            headers = {"Authorization": f"Bearer {key}", "User-Agent": "atom"}
        req = urllib.request.Request(cfg["base_url"].rstrip("/") + "/models" + ("?limit=100" if provider == "claude" else ""),
                                     headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=15) as r:
                data = json.loads(r.read().decode("utf-8"))
        except Exception as e:
            logger.warning(f"Não consegui listar modelos de {provider}: {e}")
            return []
        skip = ("embedding", "whisper", "tts", "dall-e", "moderation", "image", "audio", "transcribe",
                "realtime", "search", "guard", "davinci", "babbage")
        if provider == "nvidia":
            # O catálogo da NVIDIA mistura modelos que não conversam (embeddings, detectores, tradutor...)
            skip = skip + ("embed", "retriever", "rerank", "nvclip", "detector", "translate", "safety",
                           "gliner", "calibration", "reward", "parse", "starcoder", "cosmos", "decision")
        out = []
        for m in data.get("data", []):
            mid = str(m.get("id", ""))
            if not mid or any(x in mid.lower() for x in skip):
                continue
            out.append({
                "id": f"api:{provider}:{mid}",
                "name": m.get("name") or m.get("display_name") or mid,
                "model_id": mid,
                "provider": provider,
                "description": (m.get("description") or "")[:150],
            })
        if provider == "nvidia":
            # Nemotron primeiro
            out.sort(key=lambda x: (not x["model_id"].startswith("nvidia/nemotron"), x["model_id"]))
        else:
            out.sort(key=lambda x: x["model_id"])
        return out

    def list_google_models(self, session_key: Optional[str] = None) -> List[Dict[str, Any]]:
        """
        Consulta a API do Google Gemini em tempo real e retorna todos os modelos disponíveis para a chave.
        Funciona nativamente mesmo se o pacote google-genai não estiver instalado.
        """
        key = self.resolve_api_key({"provider": "google", "env_var": "GEMINI_API_KEY"}, session_key)
        if not key:
            return []

        ignored_keywords = [
            "embedding", "bison", "aqa", "imagen", "veo", "lyria", "robotics", "transcribe"
        ]

        try:
            from google import genai
            client = genai_client(key)
            result = []
            for m in client.models.list():
                m_name = getattr(m, 'name', '') or ''
                clean_name = m_name.replace("models/", "")
                if not gemini_usable(clean_name):
                    continue

                actions = getattr(m, 'supported_actions', None) or []
                if actions and "generateContent" not in actions:
                    continue

                display_name = getattr(m, 'display_name', clean_name) or clean_name
                desc = getattr(m, 'description', '') or ''

                result.append({
                    "id": f"api:google:{clean_name}",
                    "name": display_name,
                    "model_id": clean_name,
                    "provider": "google",
                    "description": desc[:150]
                })
            return result
        except (ImportError, ModuleNotFoundError, Exception) as sdk_err:
            logger.info(f"Tentando listagem de modelos Google via REST nativo (motivo: {sdk_err})")
            try:
                import urllib.request
                import json
                req = urllib.request.Request(
                    f"https://generativelanguage.googleapis.com/v1beta/models?key={key}",
                    headers={"User-Agent": "JARVIS-OS/1.0"}
                )
                with urllib.request.urlopen(req, timeout=10) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                    result = []
                    for m in data.get("models", []):
                        m_name = m.get("name", "")
                        clean_name = m_name.replace("models/", "")
                        methods = m.get("supportedGenerationMethods", [])
                        if "generateContent" not in methods:
                            continue
                        if not gemini_usable(clean_name):
                            continue
                        result.append({
                            "id": f"api:google:{clean_name}",
                            "name": m.get("displayName", clean_name),
                            "model_id": clean_name,
                            "provider": "google",
                            "description": (m.get("description") or "")[:150]
                        })
                    return result
            except Exception as rest_err:
                logger.warning(f"Não foi possível listar modelos do Google via API REST: {rest_err}")
                return []

    def add_model(self, data: Dict[str, Any]) -> Dict[str, Any]:
        """
        Cadastra um novo modelo.
        IMPORTANTE: remove qualquer chave 'api_key' antes de salvar no disco!
        """
        provider = data.get("provider", "openai").lower()
        model_name = data.get("name", "").strip() or data.get("model_id", "Modelo API")
        model_ref = data.get("model_id", "").strip()
        base_url = data.get("base_url", "").strip() or PROVIDER_DEFAULTS.get(provider, {}).get("base_url")
        env_var = data.get("env_var", "").strip() or PROVIDER_DEFAULTS.get(provider, {}).get("env_var", "API_KEY")
        
        entry_id = f"api:{provider}:{model_ref}".lower().replace("/", "_")

        new_entry = {
            "id": entry_id,
            "name": model_name,
            "provider": provider,
            "model_id": model_ref,
            "base_url": base_url,
            "env_var": env_var,
            "description": data.get("description", f"Modelo {provider} ({model_ref})")
        }

        # Carregar existentes e atualizar ou adicionar
        current = self.list_models()
        # Filtrar se já existia com o mesmo ID
        filtered = [m for m in current if m["id"] != entry_id]
        filtered.append(new_entry)

        with open(CONFIG_FILE, "w", encoding="utf-8") as f:
            json.dump(filtered, f, indent=2, ensure_ascii=False)

        return {"success": True, "model": new_entry}

    def delete_model(self, model_id: str) -> bool:
        current = self.list_models()
        filtered = [m for m in current if m["id"] != model_id]
        if len(filtered) < len(current):
            with open(CONFIG_FILE, "w", encoding="utf-8") as f:
                json.dump(filtered, f, indent=2, ensure_ascii=False)
            return True
        return False

    def resolve_api_key(self, model_cfg: Dict[str, Any], session_key: Optional[str] = None) -> Optional[str]:
        """
        Resolve a chave na seguinte ordem de prioridade:
        1. Chave da sessão enviada pelo navegador (volátil).
        2. Variável de ambiente configurada no SO ou no arquivo .env.
        """
        if session_key and session_key.strip():
            return session_key.strip()

        env_var = model_cfg.get("env_var")
        if env_var and os.environ.get(env_var):
            return os.environ.get(env_var).strip()

        # Fallbacks comuns
        provider = model_cfg.get("provider", "")
        if provider == "google":
            return os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
        elif provider == "openai":
            return os.environ.get("OPENAI_API_KEY")
        elif provider == "groq":
            return os.environ.get("GROQ_API_KEY")
        elif provider == "openrouter":
            return os.environ.get("OPENROUTER_API_KEY")
        elif provider == "deepseek":
            return os.environ.get("DEEPSEEK_API_KEY")
        elif provider in PROVIDER_DEFAULTS:
            return os.environ.get(PROVIDER_DEFAULTS[provider]["env_var"])

        return None

    async def test_connection(
        self,
        provider: str,
        model_id: str,
        api_key: str,
        base_url: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Testa a conectividade com a API sem salvar nada no disco.
        """
        if not api_key or not api_key.strip():
            return {"success": False, "error": "Chave de API não informada."}

        key = api_key.strip()
        provider = provider.lower()

        try:
            if provider == "google":
                use_sdk = False
                try:
                    from google import genai
                    use_sdk = True
                except (ImportError, ModuleNotFoundError):
                    use_sdk = False

                if use_sdk:
                    client = genai_client(key)
                    target_model = model_id or "gemini-flash-latest"
                    try:
                        response = client.models.generate_content(
                            model=target_model,
                            contents="Responda apenas: OK"
                        )
                    except Exception:
                        response = client.models.generate_content(
                            model=best_flash_model(client, key),
                            contents="Responda apenas: OK"
                        )
                    text = response.text or "OK"
                    return {"success": True, "message": f"Conexão com Google Gemini bem-sucedida! Resposta: {text.strip()}"}
                else:
                    # REST nativo via urllib (sem dependências externas)
                    import urllib.request
                    import urllib.error
                    import json
                    real_model = model_id or "gemini-flash-latest"
                    payload = json.dumps({"contents": [{"parts": [{"text": "Responda apenas: OK"}]}]}).encode("utf-8")

                    def try_gemini_test(m_name):
                        url = f"https://generativelanguage.googleapis.com/v1beta/models/{m_name}:generateContent?key={key}"
                        req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json", "User-Agent": "ATOM-OS/2.0"})
                        with urllib.request.urlopen(req, timeout=15) as resp:
                            data = json.loads(resp.read().decode("utf-8"))
                            return data["candidates"][0]["content"]["parts"][0]["text"]

                    try:
                        ans = try_gemini_test(real_model)
                        return {"success": True, "message": f"Conexão com Google Gemini (REST) bem-sucedida! Resposta: {ans.strip()}"}
                    except urllib.error.HTTPError as he:
                        if he.code == 404 and real_model != "gemini-flash-latest":
                            ans = try_gemini_test("gemini-flash-latest")
                            return {"success": True, "message": f"Conexão com Google Gemini (gemini-flash-latest) bem-sucedida! Resposta: {ans.strip()}"}
                        raise
            else:
                from openai import AsyncOpenAI
                url = base_url or PROVIDER_DEFAULTS.get(provider, {}).get("base_url") or "https://api.openai.com/v1"
                client = AsyncOpenAI(api_key=key, base_url=url)

                # Escolhe um modelo que exista nesse provedor (antes ia "gpt-4o-mini" para todos,
                # e o teste falhava em DeepSeek, Claude, xAI, Mistral, OpenRouter e NVIDIA)
                if provider != "custom" and not base_url:
                    import asyncio
                    listed = await asyncio.to_thread(self.list_provider_models, provider, key)
                    model_id = pick_test_model(provider, model_id, [m["model_id"] for m in listed])

                try:
                    resp = await client.chat.completions.create(
                        model=model_id,
                        messages=[{"role": "user", "content": "Diga OK"}],
                        max_tokens=16
                    )
                except Exception as e:
                    if "max_tokens" not in str(e):
                        raise
                    # modelos novos da OpenAI só aceitam max_completion_tokens
                    resp = await client.chat.completions.create(
                        model=model_id,
                        messages=[{"role": "user", "content": "Diga OK"}],
                    )
                content = resp.choices[0].message.content or "OK"
                return {"success": True, "message": f"Conexão com {provider.upper()} ({model_id}) bem-sucedida! Resposta: {content.strip()}"}
        except Exception as e:
            logger.error(f"Falha no teste de conexão com {provider}: {e}")
            return {"success": False, "error": str(e)}

    async def chat_stream(
        self,
        model_cfg: Dict[str, Any],
        messages: List[Dict[str, str]],
        image_base64: Optional[str] = None,
        session_key: Optional[str] = None,
        temperature: float = 0.7,
        system_prompt: Optional[str] = None
    ) -> AsyncGenerator[str, None]:
        """
        Executa streaming token-por-token de provedores de API externos.
        Suporta visão multimodal injetando frame JPEG (base64) no Google Gemini e Groq/OpenAI.
        Possui fallback automático para REST nativo (urllib) caso google-genai não esteja instalado.
        """
        import base64

        api_key = self.resolve_api_key(model_cfg, session_key)
        if not api_key:
            env_var = model_cfg.get("env_var", "sua chave de API")
            yield f"\n[ERRO]: Chave de API não encontrada para o modelo '{model_cfg.get('name')}'.\nPor favor, insira a chave no menu de Configurações (Sessão) ou defina a variável de ambiente '{env_var}' no seu sistema."
            return

        provider = model_cfg.get("provider", "openai").lower()
        model_id = model_cfg.get("model_id") or "gemini-flash-latest"
        parsed_image = _parse_image_base64(image_base64)

        try:
            if provider == "google":
                use_sdk = False
                try:
                    from google import genai
                    from google.genai import types
                    use_sdk = True
                except (ImportError, ModuleNotFoundError):
                    use_sdk = False

                if use_sdk:
                    client = genai_client(api_key)
                    contents_list: List[Any] = []

                    for idx, m in enumerate(messages):
                        role = "user" if m.get("role") == "user" else "model"
                        parts: List[Any] = [types.Part.from_text(text=m.get("content", ""))]

                        # Injetar frame da tela na última mensagem do operador
                        if idx == len(messages) - 1 and role == "user" and parsed_image:
                            raw_b64, mime_t = parsed_image
                            try:
                                img_bytes = base64.b64decode(raw_b64)
                                parts.append(types.Part.from_bytes(data=img_bytes, mime_type=mime_t))
                            except Exception as b64_err:
                                logger.warning(f"Falha ao decodificar base64 da imagem: {b64_err}")

                        contents_list.append(types.Content(role=role, parts=parts))

                    config = types.GenerateContentConfig(
                        temperature=temperature,
                        system_instruction=system_prompt if system_prompt else None
                    )

                    try:
                        response_stream = client.models.generate_content_stream(
                            model=model_id,
                            contents=contents_list,
                            config=config
                        )
                        for chunk in response_stream:
                            if chunk.text:
                                yield chunk.text
                    except Exception as sdk_call_err:
                        # Fallback se o modelo selecionado for inexistente/descontinuado
                        fallback_model = best_flash_model(client, api_key)
                        if fallback_model != model_id:
                            logger.warning(f"Gemini '{model_id}' falhou ({sdk_call_err}); usando {fallback_model}")
                            yield f"*(Modelo '{model_id}' indisponível. Usando {fallback_model}.)*\n\n"
                            fb_stream = client.models.generate_content_stream(
                                model=fallback_model,
                                contents=contents_list,
                                config=config
                            )
                            for chunk in fb_stream:
                                if chunk.text:
                                    yield chunk.text
                        else:
                            raise sdk_call_err
                else:
                    # Streaming nativo via API REST Google Gemini com SSE
                    import urllib.request
                    import urllib.error
                    import json

                    contents_payload = []
                    for idx, m in enumerate(messages):
                        role = "user" if m.get("role") == "user" else "model"
                        parts = [{"text": m.get("content", "")}]

                        # Injetar frame de visão no payload REST
                        if idx == len(messages) - 1 and role == "user" and parsed_image:
                            raw_b64, mime_t = parsed_image
                            parts.append({
                                "inline_data": {
                                    "mime_type": mime_t,
                                    "data": raw_b64
                                }
                            })

                        contents_payload.append({
                            "role": role,
                            "parts": parts
                        })

                    body_dict = {
                        "contents": contents_payload,
                        "generationConfig": {
                            "temperature": temperature
                        }
                    }
                    if system_prompt:
                        body_dict["system_instruction"] = {
                            "parts": [{"text": system_prompt}]
                        }

                    def build_request(target_model):
                        stream_url = f"https://generativelanguage.googleapis.com/v1beta/models/{target_model}:streamGenerateContent?alt=sse&key={api_key}"
                        req_bytes = json.dumps(body_dict).encode("utf-8")
                        return urllib.request.Request(
                            stream_url,
                            data=req_bytes,
                            headers={"Content-Type": "application/json", "User-Agent": "ATOM-OS/2.0"}
                        )

                    req = build_request(model_id)
                    try:
                        with urllib.request.urlopen(req, timeout=60) as resp:
                            for raw_line in resp:
                                line = raw_line.decode("utf-8")
                                if line.startswith("data: "):
                                    json_str = line[6:].strip()
                                    if not json_str:
                                        continue
                                    try:
                                        chunk_obj = json.loads(json_str)
                                        candidates = chunk_obj.get("candidates", [])
                                        if candidates:
                                            p_list = candidates[0].get("content", {}).get("parts", [])
                                            for p in p_list:
                                                t = p.get("text")
                                                if t:
                                                    yield t
                                    except Exception:
                                        pass
                    except urllib.error.HTTPError as http_err:
                        err_body = http_err.read().decode("utf-8", errors="ignore")
                        logger.error(f"Erro HTTP Gemini ({http_err.code}): {err_body}")
                        if http_err.code == 404 and model_id != "gemini-flash-latest":
                            fallback_model = "gemini-flash-latest"
                            yield f"*(Modelo '{model_id}' não disponível. Alternando automaticamente para {fallback_model}...)*\n\n"
                            fb_req = build_request(fallback_model)
                            with urllib.request.urlopen(fb_req, timeout=60) as fb_resp:
                                for fb_raw in fb_resp:
                                    fb_line = fb_raw.decode("utf-8")
                                    if fb_line.startswith("data: "):
                                        fb_json = fb_line[6:].strip()
                                        if fb_json:
                                            try:
                                                chunk_obj = json.loads(fb_json)
                                                candidates = chunk_obj.get("candidates", [])
                                                if candidates:
                                                    p_list = candidates[0].get("content", {}).get("parts", [])
                                                    for p in p_list:
                                                        t = p.get("text")
                                                        if t:
                                                            yield t
                                            except Exception:
                                                pass
                        else:
                            yield f"\n[Erro na API Google Gemini ({http_err.code})]: {err_body}"

            else:
                # Provedores compatíveis com OpenAI (Groq Vision, OpenAI, OpenRouter, DeepSeek)
                from openai import AsyncOpenAI
                url = model_cfg.get("base_url") or PROVIDER_DEFAULTS.get(provider, {}).get("base_url")
                client = AsyncOpenAI(api_key=api_key, base_url=url)

                formatted_messages: List[Dict[str, Any]] = []
                if system_prompt:
                    formatted_messages.append({"role": "system", "content": system_prompt})

                # Na NVIDIA só os modelos de visão (VL/omni) aceitam imagem; nos outros, manda só o texto
                if provider == "nvidia" and parsed_image and not any(
                        t in str(model_id).lower() for t in ("-vl", "omni", "vision", "vlm")):
                    parsed_image = None

                for idx, m in enumerate(messages):
                    is_last = (idx == len(messages) - 1)
                    if is_last and m.get("role") == "user" and parsed_image:
                        raw_b64, mime_t = parsed_image
                        formatted_messages.append({
                            "role": m.get("role", "user"),
                            "content": [
                                {"type": "text", "text": m.get("content", "")},
                                {
                                    "type": "image_url",
                                    "image_url": {
                                        "url": f"data:{mime_t};base64,{raw_b64}"
                                    }
                                }
                            ]
                        })
                    else:
                        formatted_messages.append({
                            "role": m.get("role", "user"),
                            "content": m.get("content", "")
                        })

                response = await client.chat.completions.create(
                    model=model_id,
                    messages=formatted_messages,
                    stream=True,
                    temperature=temperature
                )
                async for chunk in response:
                    if chunk.choices and len(chunk.choices) > 0:
                        delta = chunk.choices[0].delta
                        if delta and delta.content:
                            yield delta.content

        except Exception as e:
            logger.error(f"Erro no streaming de API com {provider}/{model_id}: {e}", exc_info=True)
            yield f"\n[Erro na comunicação com a API {provider.upper()}: {str(e)}]"

api_model_manager = ApiModelManager()
