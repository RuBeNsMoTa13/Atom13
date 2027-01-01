import io
import json
import logging
import os
import time
from collections import defaultdict, deque
from pathlib import Path
from typing import List, Dict, Any, Optional
from fastapi import FastAPI, HTTPException, UploadFile, File, Form, Request
from fastapi.responses import JSONResponse, Response, StreamingResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool
try:
    import speech_recognition as sr
except ImportError:
    sr = None

from .core.ollama_client import ollama_manager
from .core.api_client import api_model_manager, modelo_recomendado
from .core.erros import AtomErro, classificar
from .core.precos import com_precos, preco, uso_do_gemini
from .core.ligacoes import POR_MINUTO, Abertura, abrir_por_minuto
from .core.jarvis import jarvis_brain
from .seguranca import SoAPropriaTela
from .vault import router as vault_router
from .live_muse import rota as rota_do_muse, sessao_do_muse
from .tools.comandos import rodar_confirmado, rodar_ou_pedir
from .tools.markdown_tool import list_researches, read_research, open_research_file, get_research_file_path, save_research_markdown
from .tools.system_tool import get_system_telemetry, get_environment_info, is_cloud_environment, get_active_window

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
logger = logging.getLogger("atom.server")

BASE_DIR = Path(__file__).resolve().parent.parent
# O cockpit fica em public/ (a Vercel serve essa pasta direto pela CDN).
FRONTEND_DIR = BASE_DIR / "public"
if not FRONTEND_DIR.exists():
    FRONTEND_DIR = BASE_DIR / "frontend"

# --- LIMITE DE USO DA CHAVE DO SERVIDOR (MODO NUVEM) ---
# Uma chave colocada no painel da Vercel ou do Render é usada por qualquer visitante, e a conta é do dono.
# Desligado por padrão (0 = sem limite, como está em docs/todo.md). Para ligar, defina
# ATOM_RATE_LIMIT_PER_HOUR com quantos pedidos por hora cada visitante sem chave própria pode fazer.
RATE_LIMIT_PER_HOUR = int(os.environ.get("ATOM_RATE_LIMIT_PER_HOUR") or 0)
_usage: Dict[str, deque] = defaultdict(deque)


def _client_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for", "")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "desconhecido"


def _check_rate_limit(request: Request, session_key: Optional[str], uso: str = "conversa") -> None:
    """Levanta AtomErro quando o visitante sem chave própria passou do limite da hora.
    Uma conversa falada faz vários pedidos de voz, então a voz tem uma conta à parte, 5 vezes maior."""
    if (session_key or "").strip() or not is_cloud_environment() or RATE_LIMIT_PER_HOUR <= 0:
        return
    now = time.time()
    hits = _usage[f"{uso}:{_client_ip(request)}"]
    while hits and now - hits[0] > 3600:
        hits.popleft()
    if len(hits) >= RATE_LIMIT_PER_HOUR * (5 if uso == "voz" else 1):
        raise AtomErro("limite_do_site", minutes=max(1, int((3600 - (now - hits[0])) // 60) + 1))
    hits.append(now)


def _falha(e: Exception, status: int = 502, provider: str = "google", key: Optional[str] = None) -> JSONResponse:
    """Resposta de erro com o código que a tela sabe explicar."""
    erro = classificar(e, provider, chave=key or "")
    logger.warning(f"{provider}: {erro.codigo} ({erro.detalhe})")
    return JSONResponse({"success": False, **erro.dados()}, status_code=status)


def _block_in_cloud():
    if is_cloud_environment():
        raise HTTPException(status_code=403, detail="Isso só funciona no Atom instalado no PC.")

app = FastAPI(title="Atom", version="2.0.0")

app.add_middleware(SoAPropriaTela)
app.include_router(vault_router)
app.include_router(rota_do_muse)

MAX_VAULT_CONTEXT = 16000

# --- MODELOS PYDANTIC ---
class ChatMessage(BaseModel):
    role: str
    content: str

class ChatRequest(BaseModel):
    messages: List[ChatMessage]
    model: Optional[str] = None
    temperature: Optional[float] = 0.7
    autonomous: Optional[bool] = False
    session_key: Optional[str] = None
    image_base64: Optional[str] = None
    vault_context: Optional[str] = None  # trechos das notas da própria pessoa, enviados pelo navegador
    command_id: Optional[str] = None  # comando que a pessoa confirmou na tela

class PullModelRequest(BaseModel):
    model_name: str

class AddApiModelRequest(BaseModel):
    name: str
    provider: str
    model_id: str
    base_url: Optional[str] = None
    description: Optional[str] = None

class TestApiModelRequest(BaseModel):
    provider: str
    model_id: Optional[str] = None  # sem nome, testa com o recomendado da chave
    api_key: Optional[str] = None  # sem chave, testa a guardada no servidor
    base_url: Optional[str] = None

class ConfirmCmdRequest(BaseModel):
    id: str

class OpenResearchRequest(BaseModel):
    filename: Optional[str] = None

class FocusReportRequest(BaseModel):
    title: str
    content: str

# --- ROTAS DA API ---

@app.get("/api/health")
def health_check():
    ollama_ok = ollama_manager.is_available()
    return {
        "status": "online",
        "system": "Atom",
        "ollama_connected": ollama_ok,
        "environment": get_environment_info()
    }

@app.get("/api/models")
def get_models():
    """Lista todos os modelos locais (Ollama) e modelos de nuvem (API)."""
    local_models = ollama_manager.list_models()
    api_models = api_model_manager.list_models()
    return {
        "success": True,
        "local_models": local_models,
        "api_models": api_models,
        "env_providers": api_model_manager.providers_with_env_key(),
        "default_model": jarvis_brain.default_model,
        # Quem usa a chave do site tem esse tanto por hora; a tela avisa. 0 = sem limite.
        "limite_por_hora": max(0, RATE_LIMIT_PER_HOUR) if is_cloud_environment() else 0
    }

class TTSRequest(BaseModel):
    text: str
    voice: str = "Fenrir"
    session_key: Optional[str] = None


def _pcm_to_wav(pcm: bytes, rate: int = 24000) -> bytes:
    import struct
    return (b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVE" + b"fmt " +
            struct.pack("<IHHIIHH", 16, 1, 1, rate, rate * 2, 2, 16) + b"data" + struct.pack("<I", len(pcm)) + pcm)


@app.post("/api/tts")
def text_to_speech(req: TTSRequest, request: Request):
    """Voz natural do Gemini. Devolve WAV; se não der, o navegador usa a voz dele."""
    text = (req.text or "").strip()[:1500]
    if not text:
        return JSONResponse({"success": False, "error": "Texto vazio."}, status_code=400)
    key = api_model_manager.resolve_api_key({"provider": "google"}, req.session_key)
    if not key:
        return _falha(AtomErro("sem_chave", "google"), 400)
    voice = "".join(ch for ch in (req.voice or "Fenrir") if ch.isalpha())[:32] or "Fenrir"
    try:
        _check_rate_limit(request, req.session_key, "voz")
        from google.genai import types
        from .core.api_client import genai_client, best_tts_model
        client = genai_client(key)
        modelo = best_tts_model(client, key)
        resp = client.models.generate_content(
            model=modelo,
            contents=text,
            config=types.GenerateContentConfig(
                response_modalities=["AUDIO"],
                speech_config=types.SpeechConfig(
                    voice_config=types.VoiceConfig(prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=voice))
                ),
            ),
        )
        part = resp.candidates[0].content.parts[0]
        data = part.inline_data.data
        mime = (part.inline_data.mime_type or "").lower()
        if isinstance(data, str):
            import base64
            data = base64.b64decode(data)
        if "wav" not in mime:
            import re as _re
            m = _re.search(r"rate=(\d+)", mime)
            data = _pcm_to_wav(data, int(m.group(1)) if m else 24000)
        uso = uso_do_gemini(getattr(resp, "usage_metadata", None), modelo, getattr(resp, "model_version", None))
        return Response(content=data, media_type="audio/wav",
                        headers={"Cache-Control": "no-store", **({"X-Atom-Uso": json.dumps(uso)} if uso else {})})
    except Exception as e:
        return _falha(e, key=key)


class LiveSessionRequest(BaseModel):
    session_key: Optional[str] = None
    provider: str = "google"
    model: Optional[str] = None  # o que a pessoa escolheu; vazio = o Gemini mais novo
    reserva: bool = False  # o modelo mais novo não abriu com esta chave: tenta o seguinte
    # Só nas ligações que o servidor abre (core/ligacoes.py)
    instrucoes: str = Field("", max_length=60000)
    voz: str = Field("", max_length=40)
    funcoes: List[Dict[str, Any]] = Field(default_factory=list, max_length=30)
    sdp: Optional[str] = Field(None, max_length=40000)


@app.post("/api/live/session")
def live_session(req: LiveSessionRequest, request: Request):
    """Prepara o Ao vivo (voz em tempo real com o Gemini). O navegador conecta direto no Google:
    com a chave colada na aba ele usa a própria chave; com a chave da Vercel recebe um token de uso único."""
    if req.model in POR_MINUTO:
        return _ligacao_por_minuto(req)
    if req.provider == "openai":
        return _ligacao_do_gpt(req, request)
    if req.provider == "meta":
        try:
            return sessao_do_muse(req.session_key or "")
        except AtomErro as e:
            return _falha(e, 400, "meta")
    if req.provider != "google":
        return _falha(AtomErro("modelo_indisponivel", req.provider), 400)
    key = api_model_manager.resolve_api_key({"provider": "google"}, req.session_key)
    if not key:
        return _falha(AtomErro("sem_chave", "google"), 400)
    try:
        _check_rate_limit(request, req.session_key, "live")
        from .core.api_client import genai_client, best_live_model, live_ephemeral_token, recursos_do_live
        model = best_live_model(genai_client(key), key, reserva=req.reserva, pedido=req.model or "")
        info = {"success": True, "model": model, "preco": preco("google", model, esperar=2), **recursos_do_live(model)}
        if req.session_key:
            return {**info, "auth": "key"}
        return {**info, "auth": "token", "token": live_ephemeral_token(key)}
    except Exception as e:
        return _falha(e, key=key)


def _chave_de_quem_liga(req: LiveSessionRequest, provider: str) -> Optional[str]:
    """Ligação paga: no site, só com a chave da própria pessoa, nunca com a do dono."""
    return (req.session_key or "").strip() or (None if is_cloud_environment() else api_model_manager.resolve_api_key({"provider": provider}))


def _ligacao_por_minuto(req: LiveSessionRequest):
    provider = POR_MINUTO[req.model][0]
    key = _chave_de_quem_liga(req, provider)
    if not key:
        return _falha(AtomErro("sem_chave", provider), 400, provider)
    try:
        return abrir_por_minuto(key, req.model, Abertura(req.instrucoes, req.voz, req.funcoes, req.sdp))
    except Exception as e:
        return _falha(e, provider=provider, key=key)


def _ligacao_do_gpt(req: LiveSessionRequest, request: Request):
    from .core.api_client import GPT_DA_LIGACAO, TRANSCRICAO_DO_GPT, gpt_client_secret
    key = _chave_de_quem_liga(req, "openai")
    if not key:
        return _falha(AtomErro("sem_chave", "openai"), 400, "openai")
    model = req.model or GPT_DA_LIGACAO[0]
    if model not in GPT_DA_LIGACAO:
        return _falha(AtomErro("modelo_indisponivel", "openai", model), 400, "openai")
    try:
        return {"success": True, "model": model, "preco": preco("openai", model, esperar=2), "transcricao": TRANSCRICAO_DO_GPT,
                "auth": "token", "token": gpt_client_secret(key, model)}
    except Exception as e:
        return _falha(e, provider="openai", key=key)


class LiveToolRequest(BaseModel):
    name: str
    args: Optional[dict] = None
    session_key: Optional[str] = None
    autonomous: bool = False


@app.post("/api/live/tool")
def live_tool(req: LiveToolRequest):
    """Executa as funções que o Gemini Live pede (artigos, web, arquivo Markdown, apps...).
    São as mesmas ferramentas do modo normal; o resultado volta para o Gemini continuar falando."""
    from .core.atom import english_query
    from .tools.search_tool import search_web, search_arxiv, read_url_content
    from .tools.markdown_tool import save_research_markdown
    from .tools.system_tool import open_application
    a = req.args or {}
    name = (req.name or "").strip()
    local_only = {"abrir_aplicativo_no_pc", "telemetria_do_pc", "executar_comando_no_pc"}
    try:
        if name in local_only and is_cloud_environment():
            return {"ok": False, "erro": "Isso só funciona no Atom instalado no PC."}
        if name == "buscar_artigos":
            assunto = str(a.get("assunto", "")).strip()
            usos: List[Dict[str, Any]] = []
            q_en = english_query(assunto, req.session_key, usos)
            res = search_arxiv(q_en, max_results=int(a.get("quantidade", 3) or 3))
            if res.get("da_web"):
                return {"ok": True, "usos": usos, "fonte": "internet", "aviso": "O arXiv não respondeu. Diga isso e conte o que achou na internet.",
                        "resultados": [{"titulo": r.get("title"), "site": r.get("url"), "trecho": (r.get("snippet") or "")[:400]}
                                       for r in res["da_web"]]}
            papers = [{
                "titulo": p.get("title"), "autores": ", ".join((p.get("authors") or [])[:4]),
                "ano": str(p.get("published", ""))[:4], "resumo": (p.get("summary") or "")[:600], "link": p.get("url"),
            } for p in (res.get("papers") or [])]
            return {"ok": bool(papers), "usos": usos, "fonte": "arXiv (arxiv.org)", "busca_em_ingles": q_en, "artigos": papers,
                    "erro": None if papers else res.get("error", "Nenhum artigo encontrado.")}
        if name == "pesquisar_web":
            res = search_web(str(a.get("consulta", "")), max_results=5)
            itens = [{"titulo": r.get("title"), "site": r.get("url"), "trecho": (r.get("snippet") or r.get("body") or "")[:400]}
                     for r in (res.get("results") or [])]
            return {"ok": bool(itens), "resultados": itens, "erro": None if itens else res.get("error")}
        if name == "ler_pagina":
            res = read_url_content(str(a.get("url", "")), max_chars=4000)
            return {"ok": res.get("success", False), "url": res.get("url"), "conteudo": res.get("content"), "erro": res.get("error")}
        if name == "salvar_arquivo_markdown":
            titulo = str(a.get("titulo") or "Anotação do Atom")[:120]
            res = save_research_markdown(titulo, str(a.get("conteudo") or ""), query=titulo)
            return {"ok": True, "arquivo": res.get("filename"), "tamanho": res.get("size"),
                    "download_url": res.get("download_url"), "content": res.get("content"), "titulo": titulo}
        if name == "abrir_aplicativo_no_pc":
            return open_application(str(a.get("nome", "")))
        if name == "abrir_site":
            url = str(a.get("url", "")).strip()
            if not url.startswith("http"):
                url = "https://" + url
            return {"ok": True, "client_action": "open_url", "url": url}
        if name == "telemetria_do_pc":
            return get_system_telemetry()
        if name == "executar_comando_no_pc":
            return rodar_ou_pedir(str(a.get("comando", "")), autonomo=req.autonomous)
        return {"ok": False, "erro": f"Função desconhecida: {name}"}
    except Exception as e:
        logger.warning(f"[LIVE TOOL {name}]: {e}")
        return {"ok": False, "erro": str(e)[:300]}


class ListModelsRequest(BaseModel):
    provider: str
    session_key: Optional[str] = None
    check: bool = False  # a pessoa acabou de colar a chave: confere se ela vale


@app.post("/api/models/list")
async def list_models_for_key(req: ListModelsRequest):
    """Modelos que a chave libera e o recomendado para conversar (chave vai no corpo, nunca na URL)."""
    try:
        models = await run_in_threadpool(api_model_manager.list_provider_models, req.provider, req.session_key, req.check)
        recomendado = modelo_recomendado(req.provider, [m["model_id"] for m in models])
        if req.check and req.provider == "nvidia":  # a NVIDIA mostra a lista até para chave errada
            teste = await api_model_manager.test_connection(req.provider, recomendado, req.session_key)
            if not teste["success"]:
                return {**teste, "models": []}
        models = await run_in_threadpool(com_precos, req.provider, models)
        return {"success": True, "models": models, "recommended": recomendado and f"api:{req.provider}:{recomendado}"}
    except AtomErro as e:
        return {"success": False, "models": [], **e.dados()}


@app.post("/api/models/api")
def add_api_model(req: AddApiModelRequest):
    """Cadastra um novo modelo de API (apenas metadados e provedor, sem chaves)."""
    _block_in_cloud()
    return api_model_manager.add_model(req.model_dump())

@app.delete("/api/models/api/{model_id:path}")
def delete_api_model(model_id: str):
    """Remove um modelo que a pessoa cadastrou."""
    _block_in_cloud()
    success = api_model_manager.delete_model(model_id)
    if not success:
        raise HTTPException(status_code=404, detail="Esse modelo não está cadastrado.")
    return {"success": True}

@app.post("/api/models/api/test")
async def test_api_model(req: TestApiModelRequest):
    """Testa uma chave e conexão com a API sem salvar nada no servidor."""
    return await api_model_manager.test_connection(
        provider=req.provider,
        model_id=req.model_id or "",
        api_key=req.api_key or "",
        base_url=req.base_url
    )

@app.post("/api/models/pull")
async def pull_model(req: PullModelRequest):
    """Baixa um novo modelo do repositório Ollama com streaming de progresso SSE."""
    _block_in_cloud()
    async def event_generator():
        async for progress in ollama_manager.pull_model_stream(req.model_name):
            yield f"data: {json.dumps(progress, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no"
        }
    )

@app.get("/api/models/price")
def model_price(provider: str, model: str):
    """Preço do modelo em dólares por 1 milhão de tokens. `preco` vazio = ninguém informou."""
    return {"preco": preco(provider, model, esperar=2)}


STT_MODEL = os.environ.get("ATOM_STT_MODEL", "gemini-flash-latest")


def _transcribe_with_gemini(content: bytes, mime: str, session_key: Optional[str],
                            usos: Optional[List[Dict[str, Any]]] = None) -> Optional[str]:
    """Transcreve a fala com o Gemini (funciona online, sem ffmpeg). Devolve None se não houver chave.
    O que gastou entra em `usos`."""
    key = api_model_manager.resolve_api_key({"provider": "google"}, session_key)
    if not key:
        return None
    from google.genai import types
    from .core.api_client import genai_client, best_flash_model
    client = genai_client(key)
    def ask(model):
        return client.models.generate_content(model=model, contents=parts, config=types.GenerateContentConfig(temperature=0))
    parts = [types.Content(role="user", parts=[
            types.Part.from_bytes(data=content, mime_type=mime),
            types.Part.from_text(text=(
                "Transcreva exatamente o que a pessoa fala neste áudio, em português do Brasil. "
                "Responda só com o texto falado, sem aspas e sem comentários. "
                "Se não houver fala compreensível, responda apenas: [silencio]"
            )),
        ])]
    modelo = STT_MODEL
    try:
        resp = ask(modelo)
    except Exception as e:
        logger.warning(f"[TRANSCRIÇÃO] {STT_MODEL} falhou ({e}); tentando o Flash mais novo")
        modelo = best_flash_model(client, key)
        resp = ask(modelo)
    uso = uso_do_gemini(getattr(resp, "usage_metadata", None), modelo, getattr(resp, "model_version", None))
    if uso and usos is not None:
        usos.append(uso)
    text = (getattr(resp, "text", "") or "").strip()
    return "" if text.lower().strip("[] .") == "silencio" else text


def _transcribe_without_key(content: bytes, is_wav: bool) -> str:
    """Reserva sem chave: o reconhecimento de fala aberto do Google. Devolve "" quando não há fala."""
    if sr is None:
        raise AtomErro("sem_chave", "google")
    buf = io.BytesIO(content)
    if not is_wav:
        from pydub import AudioSegment
        convertido = io.BytesIO()
        AudioSegment.from_file(buf).export(convertido, format="wav")
        convertido.seek(0)
        buf = convertido
    recognizer = sr.Recognizer()
    with sr.AudioFile(buf) as source:
        audio_data = recognizer.record(source)
    try:
        return recognizer.recognize_google(audio_data, language="pt-BR")
    except sr.UnknownValueError:
        return ""
    except sr.RequestError as e:
        raise AtomErro("servico_fora", "google", detalhe=str(e)) from e


@app.post("/api/audio/transcribe")
def transcribe_audio(request: Request, audio: UploadFile = File(...), session_key: Optional[str] = Form(None)):
    """Transcreve o áudio do microfone. O navegador manda WAV; usa o Gemini quando há chave e o
    SpeechRecognition (Google Web Speech) como reserva."""
    content = audio.file.read()
    is_wav = content.startswith(b'RIFF')
    mime = "audio/wav" if is_wav else (audio.content_type or "audio/webm").split(";")[0]
    text, erro = "", None
    usos: List[Dict[str, Any]] = []
    if len(content) >= 400:
        try:
            _check_rate_limit(request, session_key, "voz")
            text = _transcribe_with_gemini(content, mime, session_key, usos)
        except Exception as e:
            text, erro = None, classificar(e, "google", STT_MODEL, session_key or "")
            logger.warning(f"[TRANSCRIÇÃO]: Gemini falhou ({erro.codigo}), tentando a reserva")
        if text is None:
            try:
                text = _transcribe_without_key(content, is_wav)
            except Exception as e:
                erro = erro or classificar(e, "google")
                logger.warning(f"[TRANSCRIÇÃO]: reserva falhou ({e})")
                return {"success": False, **erro.dados()}
    return {"usos": usos, **({"success": True, "text": text} if text else {"success": False, "code": "sem_fala"})}


@app.post("/api/chat/stream")
async def chat_stream(req: ChatRequest, request: Request):
    """Processa a conversa em tempo real com execução de ferramentas, visão de tela e streaming SSE."""
    messages_payload = [{"role": m.role, "content": m.content} for m in req.messages]

    def evento(dados: Dict[str, Any]) -> str:
        return f"data: {json.dumps(dados, ensure_ascii=False)}\n\n"

    async def sse_generator():
        try:
            _check_rate_limit(request, req.session_key)
            async for event in jarvis_brain.process_conversation_stream(
                messages=messages_payload,
                model=req.model,
                temperature=0.7 if req.temperature is None else req.temperature,
                autonomous=req.autonomous or False,
                session_key=req.session_key,
                image_base64=req.image_base64,
                vault_context=(req.vault_context or "")[:MAX_VAULT_CONTEXT],
                command_id=req.command_id
            ):
                yield evento(event)
        except Exception as e:
            erro = classificar(e)
            if erro.codigo == "desconhecido":
                logger.error(f"Erro no streaming do chat: {e}", exc_info=True)
            yield evento({"type": "error", **erro.dados()})

    return StreamingResponse(
        sse_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no"
        }
    )

@app.get("/api/telemetry")
def get_telemetry():
    """Retorna métricas em tempo real de hardware e status do Ollama."""
    telemetry = get_system_telemetry()
    telemetry["ollama_connected"] = ollama_manager.is_available()
    return telemetry

@app.get("/api/researches")
def get_researches():
    """Lista todos os arquivos de pesquisa Markdown criados."""
    items = list_researches()
    return {"success": True, "count": len(items), "items": items}

@app.get("/api/researches/{filename}")
def get_research_content(filename: str):
    """Retorna o conteúdo do arquivo Markdown solicitado."""
    res = read_research(filename)
    if not res:
        raise HTTPException(status_code=404, detail="Não achei esse arquivo.")
    return res

@app.get("/api/researches/{filename}/download")
def download_research(filename: str):
    """Permite o download direto do arquivo de pesquisa Markdown (.md)."""
    file_path = get_research_file_path(filename)
    if not file_path:
        raise HTTPException(status_code=404, detail="Não achei esse arquivo.")
    return FileResponse(
        path=str(file_path),
        filename=file_path.name,
        media_type="text/markdown",
        headers={"Content-Disposition": f'attachment; filename="{file_path.name}"'}
    )

@app.post("/api/researches/open")
def open_research(req: OpenResearchRequest):
    """Abre o arquivo ou a pasta no Windows Explorer."""
    return open_research_file(req.filename)

@app.post("/api/cmd/execute")
def execute_command(req: ConfirmCmdRequest):
    """Roda o comando que a pessoa confirmou na tela. Só vale o código de um comando que o Atom propôs."""
    _block_in_cloud()
    return rodar_confirmado(req.id)

@app.get("/api/focus/active-window")
def focus_active_window():
    """Retorna a janela ativa no Windows local (ou supported=False na nuvem)."""
    return get_active_window()

@app.post("/api/focus/report")
def focus_save_report(req: FocusReportRequest):
    """Salva o relatório Markdown de uma sessão de foco."""
    title = (req.title or "Sessão de Foco").strip()[:120] or "Sessão de Foco"
    res = save_research_markdown(
        title,
        req.content or "",
        query="Sessão de Foco",
        tags=["Foco", "Estudo", "Atom"]
    )
    return {
        "success": bool(res.get("success", True)),
        "filename": res.get("filename"),
        "title": res.get("title"),
        "download_url": res.get("download_url"),
        "content": res.get("content"),
    }

# --- ARQUIVOS ESTÁTICOS DO FRONTEND ---
# Na Vercel a pasta public/ já é servida pela CDN; o mount fica só para o uso local/Render.
if os.environ.get("VERCEL"):
    pass
elif FRONTEND_DIR.exists():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")
else:
    logger.warning(f"Diretório frontend não encontrado em: {FRONTEND_DIR}")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("backend.server:app", host="0.0.0.0", port=8000, reload=False)
