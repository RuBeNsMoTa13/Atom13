"""
Erros com nome. Cada serviço de IA reclama do seu jeito, em inglês e com texto técnico.
Aqui a reclamação vira um código curto; a tela escolhe a frase e os botões (public/js/avisos.js).
"""
import re
from typing import Any, Dict, Optional

from ..tools.system_tool import is_cloud_environment


class AtomErro(Exception):
    """Um problema que a tela sabe explicar."""

    def __init__(self, codigo: str, provedor: str = "", modelo: str = "", detalhe: str = "", **extra):
        super().__init__(detalhe or codigo)
        self.codigo, self.provedor, self.modelo, self.detalhe, self.extra = codigo, provedor, modelo, detalhe, extra

    def dados(self) -> Dict[str, Any]:
        return {"code": self.codigo, "provider": self.provedor, "model": self.modelo,
                "error": self.detalhe or self.codigo, **self.extra}


CHAVE = ("api key not valid", "api_key_invalid", "invalid_api_key", "incorrect api key", "invalid x-api-key",
         "invalid api key", "authentication_error", "api key expired", "reported as leaked", "no auth credentials")
SALDO = ("insufficient_quota", "insufficient balance", "insufficient credits", "credit balance is too low", "payment required")
MODELO = ("model_not_found", "model_decommissioned", "decommissioned", "not a valid model", "model not exist",
          "invalid model", "no endpoints found", "is not found for api version", "no longer available", "unknown model",
          "does not have access to", "manifest: file does not exist")
CONVERSA_LONGA = ("context_length_exceeded", "maximum context length", "context window", "maximum number of tokens",
                  "prompt is too long", "request too large", "reduce the length")
SEM_IMAGEM = ("support", "modality", "not enabled", "must be a string", "unknown variant")
TIPOS_DE_CONEXAO = {"TransportError", "APIConnectionError", "URLError", "ConnectionError", "gaierror", "TimeoutError"}


def _segundos(texto: str) -> Optional[int]:
    """Quanto esperar, quando o serviço diz: "retry in 23.5s", "'retryDelay': '23s'", "try again in 7m12s"."""
    m = re.search(r"(?:retry|try again) in (?:(\d+)h)?(?:(\d+)m(?!s))?(?:(\d+(?:\.\d+)?)s)?|retrydelay\W+(\d+)", texto)
    if not m:
        return None
    h, minutos, s, atraso = m.groups()
    total = int(atraso) if atraso else int(h or 0) * 3600 + int(minutos or 0) * 60 + int(float(s or 0) + .99)
    return total or None


def classificar(exc: Exception, provedor: str = "", modelo: str = "", chave: str = "") -> AtomErro:
    """Descobre o que aconteceu pelo número do erro e pelo texto. O texto original vai junto, sem a chave."""
    if isinstance(exc, AtomErro):
        return exc
    detalhe = str(exc)
    if chave:
        detalhe = detalhe.replace(chave, "***")
    texto = detalhe.lower()
    status = getattr(exc, "status_code", None) or getattr(exc, "code", None)
    status = status if isinstance(status, int) and status > 0 else 0
    tipos = {c.__name__ for c in type(exc).__mro__}

    def tem(partes) -> bool:
        return any(p in texto for p in partes)

    def erro(codigo: str, **extra) -> AtomErro:
        return AtomErro(codigo, provedor, modelo, detalhe[:300], **extra)

    if not status and tipos & TIPOS_DE_CONEXAO:
        if provedor == "ollama":
            return erro("ollama_fechado")
        demorou = any("Timeout" in t for t in tipos)
        return erro("servico_fora" if demorou or provedor == "custom" or is_cloud_environment() else "sem_internet")
    if status == 402 or tem(SALDO):
        return erro("sem_saldo")
    if status == 429:
        if re.search(r"limit: 0\b", texto):  # modelo que não existe no uso grátis
            return erro("modelo_pago")
        por_dia = "perday" in texto or "per day" in texto
        return erro("limite", per_day=por_dia, seconds=_segundos(texto))
    if tem(CHAVE) or status == 401:
        return erro("chave_recusada")
    if status in (400, 404, 415, 422) and "image" in texto and tem(SEM_IMAGEM):
        return erro("sem_imagem")
    if status == 404 or tem(MODELO) or ("model" in texto and "does not exist" in texto):
        return erro("modelo_indisponivel")
    if status == 403:
        return erro("chave_recusada")
    if status == 413 or tem(CONVERSA_LONGA):
        return erro("conversa_longa")
    if status >= 500 or status == 408:
        return erro("servico_fora")
    return erro("desconhecido")
