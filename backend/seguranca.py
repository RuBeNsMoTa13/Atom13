"""
Portaria do Atom: decide quem pode falar com a API.

No PC o Atom fica num endereço local que qualquer página aberta no navegador consegue
chamar. Sem esta checagem, um site qualquer poderia rodar comandos no computador ou ler
os arquivos salvos. Só a própria tela do Atom passa.
"""
import ipaddress
import os
import socket
from typing import Mapping, Optional
from urllib.parse import urlsplit

from starlette.responses import JSONResponse

from .tools import system_tool

OUTRO_SITE = "Pedido de outro site recusado."
NOME_LOCAL = (".local", ".localhost")
NOME_INTERNO = (".local", ".localhost", ".internal", ".lan", ".home.arpa")


def _sem_porta(host: str) -> str:
    try:
        return (urlsplit("//" + host).hostname or "").rstrip(".")
    except ValueError:
        return ""


def _ip(nome: str):
    try:
        return ipaddress.ip_address(nome)
    except ValueError:
        return None


def host_local(host: str) -> bool:
    """O endereço digitado é deste PC ou da rede da casa? Um site de fora que aponta para
    127.0.0.1 chega aqui com o nome dele (truque conhecido como DNS rebinding) e não passa."""
    nome = _sem_porta(host)
    liberados = {h.strip().lower() for h in os.environ.get("ATOM_HOSTS", "").split(",") if h.strip()}
    return bool(nome) and (_ip(nome) is not None or "." not in nome or nome.endswith(NOME_LOCAL) or nome in liberados)


def motivo_da_recusa(cabecalhos: Mapping[str, str], metodo: str, nuvem: bool) -> Optional[str]:
    """None quando o pedido veio da própria tela do Atom; senão, o motivo da recusa."""
    host = cabecalhos.get("host", "")
    if not nuvem and not host_local(host):
        return "Este endereço não está liberado para o Atom deste PC. Para liberar, coloque ATOM_HOSTS no arquivo .env."
    origem = cabecalhos.get("origin")
    if origem and urlsplit(origem).netloc.lower() != host.lower():
        return OUTRO_SITE
    if cabecalhos.get("sec-fetch-site", "same-origin") not in ("same-origin", "none"):
        # Abrir um link é permitido: é assim que o GitHub devolve a pessoa depois do login
        if metodo != "GET" or cabecalhos.get("sec-fetch-mode") != "navigate":
            return OUTRO_SITE
    return None


class SoAPropriaTela:
    """Barra na entrada os pedidos à API que não vieram da tela do Atom."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] in ("http", "websocket") and scope["path"].startswith("/api/"):
            cabecalhos = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in scope["headers"]}
            motivo = motivo_da_recusa(cabecalhos, scope.get("method", "GET"), system_tool.is_cloud_environment())
            if motivo and scope["type"] == "websocket":
                return await send({"type": "websocket.close", "code": 1008, "reason": ""})  # antes de aceitar: vira 403
            if motivo:
                return await JSONResponse({"detail": motivo}, status_code=403)(scope, receive, send)
        await self.app(scope, receive, send)


def endereco_permitido(url: Optional[str], nuvem: bool) -> bool:
    """O Atom pode chamar este endereço de API? No PC vale também um servidor local.
    Na nuvem, só https e para fora: nada da rede interna de quem hospeda o site."""
    try:
        partes = urlsplit(url or "")
        nome, porta = (partes.hostname or "").rstrip("."), partes.port
    except ValueError:
        return False
    if not nome or partes.username or partes.password or partes.scheme not in ("http", "https"):
        return False
    if not nuvem:
        return True
    if partes.scheme != "https" or nome.endswith(NOME_INTERNO) or ("." not in nome and ":" not in nome):
        return False
    try:
        enderecos = {info[4][0].split("%")[0] for info in socket.getaddrinfo(nome, porta or 443, proto=socket.IPPROTO_TCP)}
    except (OSError, UnicodeError):
        return False
    return bool(enderecos) and all(ipaddress.ip_address(e).is_global for e in enderecos)
