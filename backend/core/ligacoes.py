"""
Ligações do Ao vivo cobradas por minuto ligado, inclusive o silêncio: GPT Live, Grok e Gemini Duplex.
Aqui o servidor só abre a porta, com a chave da pessoa. A conversa vai direto do navegador para o serviço.
Preços de 01/01/2027, nas páginas oficiais de cada um.
"""
from typing import Any, Dict, List, NamedTuple, Optional

import httpx

from .precos import preco

APOIO_DO_GPT = "gpt-6-luna"  # quem pesquisa e usa as funções enquanto o GPT Live conversa


class Abertura(NamedTuple):
    """O que a tela manda para abrir a ligação."""
    instrucoes: str = ""
    voz: str = ""
    funcoes: List[Dict[str, Any]] = []
    sdp: Optional[str] = None


def _pedir(url: str, cabecalhos: Dict[str, str], corpo: Dict[str, Any]) -> Dict[str, Any]:
    r = httpx.post(url, timeout=25, headers=cabecalhos, json=corpo)
    if r.status_code >= 400:
        erro = RuntimeError(r.text[:500])
        erro.status_code = r.status_code  # classificar() usa o número para dizer o que houve
        raise erro
    return r.json()


def _gpt_live(key: str, modelo: str, a: Abertura) -> Dict[str, Any]:
    """https://developers.openai.com/api/docs/guides/voice-webrtc?api=live"""
    d = _pedir("https://api.openai.com/v1/live/sessions", {"Authorization": f"Bearer {key}"}, {
        "session": {
            "model": modelo,
            "instructions": f"{a.instrucoes}\n\nQuem usa as funções e pesquisa é o modelo de apoio: delegue a ele sempre que precisar de uma.",
            "audio": {"output": {"voice": a.voz or "marin"}},
            "delegation": {"type": "responses", "responses": {
                "model": APOIO_DO_GPT, "instructions": a.instrucoes, "reasoning": {"effort": "low"}, "tools": a.funcoes}},
        },
        "transport": {"type": "webrtc", "sdp": a.sdp or ""},
    })
    return {"sdp": d["transport"]["sdp"], "por_minuto": 0.05,
            "apoio": {"modelo": APOIO_DO_GPT, "preco": preco("openai", APOIO_DO_GPT, esperar=2)}}


def _grok(key: str, modelo: str, a: Abertura) -> Dict[str, Any]:
    """https://docs.grok.com/developers/model-capabilities/audio/ephemeral-tokens"""
    d = _pedir("https://api.grok.com/v1/realtime/client_secrets", {"Authorization": f"Bearer {key}"}, {"expires_after": {"seconds": 120}})
    return {"token": d.get("value") or d["client_secret"]["value"], "por_minuto": 0.08, "por_texto": 0.004}


def _duplex(key: str, modelo: str, a: Abertura) -> Dict[str, Any]:
    """https://aistudio.google.com/docs/live-api/live-interactions"""
    base, cabecalhos = "https://generativelanguage.googleapis.com/v1beta/interactions", {"x-goog-api-key": key}
    corpo = {
        "model": modelo, "store": False, "system_instruction": a.instrucoes,
        "generation_config": {"thinking_level": "low", "audio_config": {"input_stream": "audio/pcm;rate=16000"},
                              "speech_config": {"voice": "Fola", "language": "pt-BR"}},
        "tools": [{"type": "google_search"}, *a.funcoes],
    }
    try:
        conversa = _pedir(base, cabecalhos, corpo)["id"]
    except RuntimeError as e:
        # O Google não publica a lista de idiomas do Duplex: se recusar o português, as instruções bastam
        if getattr(e, "status_code", 0) != 400 or not any(p in str(e).lower() for p in ("language", "speech_config")):
            raise
        del corpo["generation_config"]["speech_config"]
        conversa = _pedir(base, cabecalhos, corpo)["id"]
    token = _pedir(f"{base}/{conversa}/auth_tokens", cabecalhos, {})["auth_token"]
    return {"conversa": conversa, "token": token, "por_minuto": 0.09, "video_por_minuto": 0.015,
            "raciocinio": {"entrada": 1.5, "cache": 0.075, "saida": 7.5}}


# modelo: (serviço, como abrir). Só estes: um nome qualquer vindo da tela poderia custar bem mais.
POR_MINUTO = {
    "gpt-live-1.2": ("openai", _gpt_live),
    "grok-voice-3.0": ("xai", _grok),
    "gemini-live-duplex-1": ("google", _duplex),
}


def abrir_por_minuto(key: str, modelo: str, abertura: Abertura) -> Dict[str, Any]:
    return {"success": True, "model": modelo, "preco": None, **POR_MINUTO[modelo][1](key, modelo, abertura)}
