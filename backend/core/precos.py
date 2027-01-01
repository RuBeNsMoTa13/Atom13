"""
Quanto custa cada modelo, em dólares por 1 milhão de tokens.

A tabela é a do projeto LiteLLM (licença MIT). Um recorte dela vai junto, em config/precos.json, e uma vez por dia
o Atom busca a versão nova. Só o preço sai daqui: quem soma o gasto é a tela (public/js/gasto.js).
Para refazer o recorte: python -m backend.core.precos
"""
import datetime
import json
import logging
import os
import re
import threading
import time
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional

logger = logging.getLogger("atom.core.precos")

RECORTE = Path(__file__).resolve().parent.parent.parent / "config" / "precos.json"
TABELA = "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json"
UM_DIA = 24 * 3600

# Como cada serviço aparece na tabela: o nome do dono e o começo do nome do modelo
SERVICOS = {
    "google": ("gemini", "gemini/"), "openai": ("openai", ""), "claude": ("anthropic", ""), "groq": ("groq", "groq/"),
    "openrouter": ("openrouter", "openrouter/"), "deepseek": ("deepseek", "deepseek/"), "xai": ("xai", "xai/"),
    "mistral": ("mistral", "mistral/"), "meta": ("meta", "meta/"),
}
CAMPOS = {
    "entrada": "input_cost_per_token", "cache": "cache_read_input_token_cost", "cache_audio": "cache_read_input_audio_token_cost", "saida": "output_cost_per_token",
    "audio_entrada": "input_cost_per_audio_token", "audio_saida": "output_cost_per_audio_token",
    "imagem_entrada": "input_cost_per_image_token",
}
CONVERSAM = {"chat", "responses", "realtime", "audio_speech"}
VERSAO_COM_DATA = re.compile(r"-(?:\d{4}-\d{2}-\d{2}|\d{8})$")

_nova: Dict[str, Dict[str, float]] = {}
_quando = 0.0
_busca: Optional[threading.Thread] = None
_trava = threading.Lock()


def recortar(tabela: Dict[str, Any]) -> Dict[str, Dict[str, float]]:
    """Da tabela inteira, só os modelos que o Atom usa: {"google/gemini-3.8-flash": {"entrada": 0.75, ...}}"""
    recorte = {}
    for servico, (dono, comeco) in SERVICOS.items():
        for nome, dados in tabela.items():
            if not isinstance(dados, dict) or dados.get("litellm_provider") != dono or dados.get("mode") not in CONVERSAM:
                continue
            if not nome.startswith(comeco) or dados.get("input_cost_per_token") is None or dados.get("output_cost_per_token") is None:
                continue
            recorte[f"{servico}/{nome[len(comeco):]}"] = {
                campo: round(dados[original] * 1e6, 6) for campo, original in CAMPOS.items() if dados.get(original) is not None}
            if re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(dados.get("deprecation_date") or "")):
                recorte[f"{servico}/{nome[len(comeco):]}"]["sai"] = dados["deprecation_date"]  # o dia em que sai do ar
    return recorte


def _ler_recorte() -> Dict[str, Any]:
    try:
        return json.loads(RECORTE.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        logger.error(f"Não consegui ler a tabela de preços: {e}")
        return {"modelos": {}, "mudancas": [], "trocados": {"modelos": {}}}


_guardado = _ler_recorte()


def _buscar() -> None:
    global _nova, _quando
    try:
        with urllib.request.urlopen(urllib.request.Request(TABELA, headers={"User-Agent": "atom"}), timeout=20) as r:
            achados = recortar(json.loads(r.read().decode("utf-8")))
        if achados:
            _nova = achados
    except Exception as e:
        logger.info(f"Sem a tabela de preços nova, uso a guardada: {e}")
    _quando = time.time()  # também quando falha: tenta de novo só amanhã


def atualizar() -> Optional[threading.Thread]:
    """Busca a tabela do dia sem fazer ninguém esperar. ATOM_PRECOS_ONLINE=0 desliga."""
    global _busca
    if os.environ.get("ATOM_PRECOS_ONLINE") == "0" or time.time() - _quando < UM_DIA:
        return None
    with _trava:
        if not _busca or not _busca.is_alive():
            _busca = threading.Thread(target=_buscar, daemon=True)
            _busca.start()
        return _busca


def _linha(chave: str) -> Dict[str, Any]:
    return _nova.get(chave) or _guardado["modelos"].get(chave) or {}


def _na_tabela(chave: str) -> Optional[Dict[str, float]]:
    return {campo: valor for campo, valor in _linha(chave).items() if campo != "sai"} or None


def _trocado(chave: str, hoje: datetime.date) -> Optional[Dict[str, Any]]:
    """O Google aposentou o modelo, mas continua respondendo por ele com outro, e cobra o preço do outro."""
    troca = _guardado["trocados"]["modelos"].get(chave)
    return troca if troca and hoje.isoformat() >= troca.get("desde", "") else None


def situacao(provider: str, modelo: str, hoje: Optional[datetime.date] = None) -> Dict[str, Any]:
    """Se o modelo saiu ou vai sair do ar: {"fora": True, "sai": "2026-12-01", "vira": "gemini-3.8-flash"}. Vazio = segue no ar."""
    hoje = hoje or datetime.date.today()
    chave = f"{provider}/{(modelo or '').replace('models/', '')}"
    troca = _trocado(chave, hoje)
    if troca:
        return {"fora": True, "vira": troca["vira"], **({"sai": troca["desde"]} if troca.get("desde") else {})}
    sai = _linha(chave).get("sai")
    return {"sai": sai, "fora": hoje.isoformat() >= sai} if sai else {}


def com_precos(provider: str, modelos: List[Dict[str, Any]], esperar: float = 2) -> List[Dict[str, Any]]:
    """A lista de modelos com o preço e a situação de cada um. `preco` vazio = ninguém informou."""
    if provider not in SERVICOS:
        return modelos
    busca = atualizar()
    if busca and any(not preco(provider, m["model_id"]) for m in modelos):
        busca.join(esperar)  # modelo novo: o preço pode estar na tabela de hoje

    def quanto(nome: str) -> Optional[Dict[str, Any]]:
        return preco(provider, nome) or preco(provider, VERSAO_COM_DATA.sub("", nome))  # "gpt-6-luna-2026-10-01" é o gpt-6-luna

    return [{**m, "preco": quanto(m["model_id"]), **situacao(provider, m["model_id"])} for m in modelos]


def preco(provider: str, modelo: str, hoje: Optional[datetime.date] = None, esperar: float = 0) -> Optional[Dict[str, Any]]:
    """O preço de hoje, e em "depois" o que já tem data para mudar. None = ninguém informou: nunca é o mesmo que grátis."""
    nome = (modelo or "").replace("models/", "")
    if provider == "ollama" or (provider == "openrouter" and (nome.endswith(":free") or nome == "openrouter/free")):
        return {"entrada": 0, "saida": 0}
    if provider not in SERVICOS:
        return None
    hoje = hoje or datetime.date.today()
    chave = f"{provider}/{nome}"
    troca = _trocado(chave, hoje)
    if troca:
        chave = f"{provider}/{troca['vira']}"
    busca = atualizar()
    if busca and esperar and not _na_tabela(chave):
        busca.join(esperar)
    achado = _na_tabela(chave)
    if not achado:
        return None
    for mudanca in _guardado["mudancas"]:
        antigo, novo = _guardado["modelos"].get(chave), mudanca["modelos"].get(chave)
        if not novo or not antigo or any(achado[c] != antigo[c] for c in ("entrada", "saida")):  # a tabela do dia já traz outro preço: vale ela
            continue
        if hoje.isoformat() >= mudanca["a_partir"]:
            return {**achado, **novo}
        return {**achado, "depois": {"a_partir": mudanca["a_partir"], **novo}}
    return achado


# ---------- o que cada serviço diz que gastou ----------

def _campo(dados: Any, *nomes: str) -> Any:
    """O mesmo campo com o nome da biblioteca (prompt_token_count) ou o da internet (promptTokenCount)."""
    for nome in nomes:
        valor = dados.get(nome) if isinstance(dados, dict) else getattr(dados, nome, None)
        if valor is not None:
            return valor
    return None


def _de_audio(detalhes: Any) -> int:
    total = 0
    for d in detalhes or []:
        tipo = _campo(d, "modality")
        if str(getattr(tipo, "value", tipo)).upper() == "AUDIO":
            total += _campo(d, "token_count", "tokenCount") or 0
    return total


def _montar(provider: str, modelo: str, pedido: str, **quanto) -> Dict[str, Any]:
    """`modelo` é quem respondeu; `pedido`, o nome chamado, que pode ser um apelido ("gemini-flash-latest")."""
    nome = (modelo or pedido).replace("models/", "")
    valor = preco(provider, nome)
    if valor is None and pedido != nome and (valor := preco(provider, pedido)) is not None:
        nome = pedido  # "gpt-6-luna-2026-10-01" é o gpt-6-luna
    return {"type": "uso", "provider": provider, "modelo": nome, **{k: v for k, v in quanto.items() if v}, "preco": valor}


def uso_do_gemini(dados: Any, pedido: str, modelo: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """O gasto de uma resposta do Gemini. O raciocínio é cobrado como saída."""
    if not dados:
        return None
    entrada = (_campo(dados, "prompt_token_count", "promptTokenCount") or 0) + (
        _campo(dados, "tool_use_prompt_token_count", "toolUsePromptTokenCount") or 0)
    saida = (_campo(dados, "candidates_token_count", "candidatesTokenCount") or 0) + (
        _campo(dados, "thoughts_token_count", "thoughtsTokenCount") or 0)
    if not entrada and not saida:
        return None
    return _montar("google", modelo or "", pedido, entrada=entrada, saida=saida,
                   cache=_campo(dados, "cached_content_token_count", "cachedContentTokenCount"),
                   audio_entrada=_de_audio(_campo(dados, "prompt_tokens_details", "promptTokensDetails")),
                   audio_saida=_de_audio(_campo(dados, "candidates_tokens_details", "candidatesTokensDetails")))


def uso_padrao_openai(dados: Any, provider: str, pedido: str, modelo: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """O gasto de uma resposta no padrão da OpenAI. Alguns deixam o raciocínio só no total."""
    if not dados:
        return None
    entrada = _campo(dados, "prompt_tokens") or 0
    saida = max(_campo(dados, "completion_tokens") or 0, (_campo(dados, "total_tokens") or 0) - entrada)
    if not entrada and not saida:
        return None
    detalhes = _campo(dados, "prompt_tokens_details")
    cache = (_campo(detalhes, "cached_tokens") if detalhes else None) or _campo(dados, "prompt_cache_hit_tokens")
    uso = _montar(provider, modelo or "", pedido, entrada=entrada, saida=saida, cache=cache)
    cobrado = _campo(dados, "cost") if provider == "openrouter" else None  # o OpenRouter já diz quanto cobrou
    return {**uso, "custo": cobrado} if isinstance(cobrado, (int, float)) else uso


def previsao(provider: str, modelo: str, textos: List[str], com_imagem: bool = False) -> Dict[str, Any]:
    """Sai antes da resposta, para a tela estimar o gasto se a pessoa interromper e o serviço não chegar a dizer.
    Conta por alto: uns 4 caracteres por token, e cerca de 1.100 tokens por imagem."""
    entrada = sum(len(t or "") for t in textos) // 4 + (1100 if com_imagem else 0)
    return {"type": "uso_previsto", "provider": provider, "modelo": modelo, "entrada": entrada,
            "preco": preco(provider, modelo)}


if __name__ == "__main__":
    with urllib.request.urlopen(TABELA, timeout=60) as resposta:
        modelos = recortar(json.loads(resposta.read().decode("utf-8")))
    linhas = ",\n".join(f"    {json.dumps(k)}: {json.dumps(v)}" for k, v in sorted(modelos.items()))
    mudancas = json.dumps(_guardado["mudancas"], ensure_ascii=False, indent=2).replace("\n", "\n  ")
    trocados = json.dumps(_guardado["trocados"], ensure_ascii=False, indent=2).replace("\n", "\n  ")
    RECORTE.write_text(
        f'{{\n  "fonte": "{TABELA}",\n  "de": "{datetime.date.today()}",\n'
        f'  "mudancas": {mudancas},\n  "trocados": {trocados},\n  "modelos": {{\n{linhas}\n  }}\n}}\n', encoding="utf-8")
    print(f"{len(modelos)} modelos em {RECORTE}")
