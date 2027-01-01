"""
Ao vivo com o Muse, da Meta: uma ponte entre o navegador e a Meta.

A Meta só aceita a chave dentro da conexão e pede que ela nunca seja aberta direto de uma página. Então o navegador
fala com o Atom, e o Atom fala com a Meta. Nada do que passa aqui é guardado.
Protocolo: https://dev.meta.ai/docs/muse-realtime-voice
"""
import asyncio
import json
import logging
from typing import Any, Dict

import websockets
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from .core.api_client import api_model_manager
from .core.erros import AtomErro, classificar
from .tools.system_tool import is_cloud_environment

logger = logging.getLogger("atom.live_muse")

ENDERECO = "wss://api.meta.ai/v1/voice/realtime"
MODELO = "muse-realtime-voice-1.0"
DOLARES_POR_MINUTO = 0.02  # conta o tempo ligado, inclusive o silêncio: https://dev.meta.ai/docs/pricing-rate-limits
# A Vercel derruba a conexão aos 5 minutos, e a Meta aos 60. O navegador troca de conexão antes, sem a pessoa notar.
TEMPO_NA_NUVEM, TEMPO_NO_PC = 285, 58 * 60
FOLGA = 30  # segundos que o navegador tem para achar uma pausa na conversa
SOM = {"type": "audio/pcm", "rate": 24000}
DO_NAVEGADOR = {"input_audio_buffer.append", "conversation.item.create", "response.create", "response.cancel"}


def chave_da_ligacao(da_aba: str) -> str:
    """No site, a ligação é paga só por quem ligou: a chave do dono do site não serve."""
    chave = (da_aba or "").strip() if is_cloud_environment() else api_model_manager.resolve_api_key({"provider": "meta"}, da_aba)
    if not chave:
        raise AtomErro("sem_chave", "meta", MODELO)
    return chave


def sessao_do_muse(da_aba: str) -> Dict[str, Any]:
    """O que a tela precisa saber antes de ligar."""
    chave_da_ligacao(da_aba)
    return {"success": True, "model": MODELO, "preco": None, "por_minuto": DOLARES_POR_MINUTO}


def _abertura(chave: str, pedido: Dict[str, Any]) -> str:
    sessao: Dict[str, Any] = {
        "instructions": str(pedido.get("instructions") or "")[:40000],
        "audio": {
            "input": {"format": SOM, "turn_detection": {"create_response": True}},
            "output": {"format": SOM, "voice": str(pedido.get("voice") or "alloy")},
        },
    }
    historico = [{"role": h["role"], "text": str(h["text"])} for h in pedido.get("historico") or []
                 if isinstance(h, dict) and h.get("role") in ("user", "assistant") and h.get("text")]
    if historico:
        sessao["preseeded_history"] = historico
    return json.dumps({"model": MODELO, "authorization": {"access_token": chave}, "session": sessao})


def _reclamacao(evento: Dict[str, Any]) -> str:
    erro = (evento.get("message") or {}).get("error") or {}
    return f"{erro.get('type', '')}: {erro.get('message', '')}" if isinstance(erro, dict) else str(erro)


async def _esperar_a_meta(meta, chave: str) -> None:
    """Até a Meta dizer que está pronta. Se recusar, o motivo vira AtomErro."""
    ultima = ""
    try:
        async for quadro in meta:
            evento = json.loads(quadro)
            if evento.get("type") == "session.created":
                return
            if evento.get("type") == "error":
                ultima = _reclamacao(evento)
                break
    except websockets.ConnectionClosed:
        pass
    motivo = ultima or meta.close_reason or "a Meta fechou a conexão"
    motivo = motivo.replace(chave, "***")
    erro = classificar(Exception(motivo), "meta", MODELO)
    raise erro if erro.codigo != "desconhecido" else AtomErro("servico_fora", "meta", MODELO, motivo[:300])


async def _do_navegador(tela: WebSocket, meta) -> None:
    while True:
        quadro = await tela.receive_text()
        try:
            tipo = json.loads(quadro).get("type")
        except (ValueError, AttributeError):
            continue
        if tipo in DO_NAVEGADOR:
            await meta.send(quadro)


async def _da_meta(tela: WebSocket, meta) -> None:
    async for quadro in meta:
        await tela.send_text(quadro if isinstance(quadro, str) else quadro.decode("utf-8"))


async def _conversar(tela: WebSocket, meta, tempo: float) -> None:
    """Leva e traz até um dos lados sair ou o tempo acabar. 4000 = acabou o tempo, pode abrir outra."""
    lados = [asyncio.create_task(_do_navegador(tela, meta)), asyncio.create_task(_da_meta(tela, meta))]
    try:
        prontos, _ = await asyncio.wait(lados, timeout=tempo, return_when=asyncio.FIRST_COMPLETED)
    finally:
        for lado in lados:
            lado.cancel()
        await asyncio.gather(*lados, return_exceptions=True)
    if not prontos:
        await tela.close(4000)
    elif lados[1] in prontos:
        logger.info(f"A Meta encerrou a ligação: {meta.close_code}")
        await tela.close(4001, (meta.close_reason or "")[:100])


rota = APIRouter()


@rota.websocket("/api/live/muse")
async def ligacao(tela: WebSocket):
    await tela.accept()
    chave = None
    try:
        pedido = json.loads(await asyncio.wait_for(tela.receive_text(), 15))
        da_aba = str(pedido.get("session_key") or "").strip()
        chave = chave_da_ligacao(da_aba)
        async with websockets.connect(ENDERECO, open_timeout=12, max_size=None) as meta:
            await meta.send(_abertura(chave, pedido))
            await asyncio.wait_for(_esperar_a_meta(meta, chave), 12)
            tempo = TEMPO_NA_NUVEM if is_cloud_environment() else TEMPO_NO_PC
            await tela.send_text(json.dumps({"type": "atom.pronto", "model": MODELO, "por_minuto": DOLARES_POR_MINUTO,
                                             "renovar_em": tempo - FOLGA}))
            await _conversar(tela, meta, tempo)
    except WebSocketDisconnect:
        return
    except Exception as e:
        erro = classificar(e, "meta", MODELO, chave or "")
        logger.warning(f"Ligação do Muse: {erro.codigo} ({erro.detalhe})")
        try:
            await tela.send_text(json.dumps({"type": "atom.erro", **erro.dados()}))
            await tela.close(4002)
        except (RuntimeError, WebSocketDisconnect):
            pass  # a pessoa já tinha desligado
