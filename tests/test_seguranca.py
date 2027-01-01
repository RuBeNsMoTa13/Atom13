"""Portaria da API, comandos com confirmação e abertura de programas."""
import json
import os
import socket
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend import seguranca
from backend.core import atom as atom_core
from backend.server import app
from backend.tools import comandos, system_tool

PC = "http://localhost:8000"


@pytest.fixture
def no_pc(monkeypatch):
    """Faz de conta que o Atom está instalado no PC."""
    monkeypatch.setattr(system_tool, "is_cloud_environment", lambda: False)
    monkeypatch.setattr("backend.server.is_cloud_environment", lambda: False)
    return TestClient(app, base_url=PC)


@pytest.fixture
def no_site(monkeypatch):
    """Faz de conta que o Atom está no ar, na internet."""
    monkeypatch.setattr(system_tool, "is_cloud_environment", lambda: True)
    monkeypatch.setattr("backend.server.is_cloud_environment", lambda: True)
    return TestClient(app)


# --- PORTARIA ---
@pytest.mark.parametrize("cabecalhos", [
    {"Origin": "http://localhost:3000"},  # outra página aberta no mesmo PC
    {"Origin": "https://site-qualquer.com"},
    {"Origin": "null"},
    {"Sec-Fetch-Site": "same-site"},
    {"Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "no-cors"},
])
def test_outra_pagina_nao_fala_com_a_api(no_pc, cabecalhos):
    assert no_pc.get("/api/researches", headers=cabecalhos).status_code == 403
    assert no_pc.post("/api/cmd/execute", json={"id": "x"}, headers=cabecalhos).status_code == 403


def test_a_propria_tela_passa(no_pc):
    assert no_pc.get("/api/researches", headers={"Origin": PC, "Sec-Fetch-Site": "same-origin"}).status_code == 200
    assert no_pc.get("/api/researches").status_code == 200


def test_voltar_do_login_do_github_e_um_link_e_passa(no_pc):
    volta = {"Sec-Fetch-Site": "cross-site", "Sec-Fetch-Mode": "navigate"}
    assert no_pc.get("/api/vault/callback", headers=volta, follow_redirects=False).status_code == 302
    assert no_pc.post("/api/vault/logout", headers=volta).status_code == 403


def test_nenhum_site_recebe_permissao_de_cors(no_pc):
    res = no_pc.get("/api/health", headers={"Origin": PC})
    assert "access-control-allow-origin" not in res.headers


@pytest.mark.parametrize("host, passa", [
    ("localhost:8000", True), ("127.0.0.1:8000", True), ("[::1]:8000", True), ("192.168.0.12:8000", True),
    ("meu-pc:8000", True), ("meu-pc.local:8000", True), ("site-que-aponta-para-o-pc.com:8000", False), ("", False),
])
def test_endereco_de_fora_nao_abre_o_atom_do_pc(host, passa):
    assert seguranca.host_local(host) is passa


def test_endereco_liberado_no_env(monkeypatch):
    monkeypatch.setenv("ATOM_HOSTS", "atom.exemplo.com, outro.com")
    assert seguranca.host_local("atom.exemplo.com") and not seguranca.host_local("exemplo.com")


@pytest.mark.parametrize("url, ip, no_site", [
    ("https://api.exemplo.com/v1", "93.184.216.34", True),
    ("http://api.exemplo.com/v1", "93.184.216.34", False),
    ("https://interno.exemplo.com", "10.0.0.5", False),
    ("https://169.254.169.254/latest", "169.254.169.254", False),
    ("https://localhost/v1", "127.0.0.1", False),
    ("https://banco.internal", "93.184.216.34", False),
    ("https://a:b@api.exemplo.com", "93.184.216.34", False),
    ("ftp://api.exemplo.com", "93.184.216.34", False),
    ("", "", False),
])
def test_endereco_de_api_na_nuvem(monkeypatch, url, ip, no_site):
    monkeypatch.setattr(socket, "getaddrinfo", lambda *a, **k: [(2, 1, 6, "", (ip, 443))])
    assert seguranca.endereco_permitido(url, nuvem=True) is no_site


def test_no_pc_vale_servidor_local():
    assert seguranca.endereco_permitido("http://localhost:8080/v1", nuvem=False)
    assert not seguranca.endereco_permitido("file:///etc/passwd", nuvem=False)


# --- O QUE É PEDIDO DE COMANDO ---
@pytest.mark.parametrize("frase, comando", [
    ("execute o comando ipconfig", "ipconfig"),
    ("Atom, pode rodar o comando ping 8.8.8.8?", "ping 8.8.8.8"),
    ("rode ipconfig no terminal", "ipconfig"),
    ("rode `Get-Process | Sort CPU`", "Get-Process | Sort CPU"),
    ("powershell: Get-ChildItem -Recurse", "Get-ChildItem -Recurse"),
    ("rode python --version no meu pc, por favor.", "python --version"),
    ("execute minha rotina de estudos", None),
    ("rode um treino leve comigo", None),
    ("me explique o comando git rebase", None),
    ("como rodar o comando dir?", None),
    ("execute o comando de voz", None),
    ("rode no windows jogos antigos", None),
    ("rode o comando dir\ne depois apague tudo", None),
])
def test_so_pedido_claro_vira_comando(frase, comando):
    assert comandos.comando_pedido(frase) == comando
    assert atom_core.atom_brain.detect_intent(frase).get("command") == comando


@pytest.mark.parametrize("comando", [
    "format d:", "format.com d: /q", 'cmd /c "format e: /y"', "Format-Volume -DriveLetter D",
    "C:\\Windows\\System32\\format.com d:", "echo y|format d:", "ls;FORMAT d:", "(format d:)", "shutdown /s",
])
def test_formatar_disco_e_perigoso(comando):
    assert system_tool.is_dangerous_command(comando)


@pytest.mark.parametrize("comando", [
    "Get-Date -Format yyyy", "docker ps --format json", "Get-Process | Format-Table", "ps | format-list", "npm run format",
    "python format.py", "'{0}'.Format(1)", "[string]::Format('a')",
])
def test_formatar_texto_nao_e_perigoso(comando):
    assert not system_tool.is_dangerous_command(comando)


# --- CONFIRMAÇÃO ---
@pytest.fixture
def rodados(monkeypatch):
    """Anota os comandos que rodariam, sem rodar nada."""
    lista = []

    def rodar(comando, timeout=15, autonomous=False):
        lista.append(comando)
        return {"success": True, "exit_code": 0, "command": comando, "stdout": "ok", "stderr": ""}

    monkeypatch.setattr(system_tool, "execute_os_command", rodar)
    return lista


def conversa(cliente, texto, **extra):
    corpo = {"messages": [{"role": "user", "content": texto}], "model": "api:google:gemini", "session_key": "x", **extra}
    res = cliente.post("/api/chat/stream", json=corpo)
    return [json.loads(linha[6:]) for linha in res.text.splitlines() if linha.startswith("data: ")]


@pytest.fixture
def modelo(monkeypatch):
    """IA de mentira: responde "ok" e guarda o que recebeu."""
    recebido = []

    async def responder(**pedido):
        recebido.append(pedido["messages"][-1]["content"])
        yield "ok"

    monkeypatch.setattr(atom_core.api_model_manager, "chat_stream", responder)
    return recebido


def test_comando_espera_a_pessoa_confirmar(no_pc, rodados, modelo):
    eventos = conversa(no_pc, "rode o comando ipconfig")
    pedido = next(e for e in eventos if e["type"] == "confirm_command")
    assert pedido["command"] == "ipconfig" and pedido["dangerous"] is False
    assert rodados == [] and modelo == []

    eventos = conversa(no_pc, "rode o comando ipconfig", command_id=pedido["id"])
    assert rodados == ["ipconfig"]
    assert "COMANDO EXECUTADO NO PC DA PESSOA" in modelo[-1]
    assert any(e["type"] == "token" for e in eventos)


def test_confirmacao_vale_uma_vez_e_so_para_o_que_o_atom_propos(no_pc, rodados):
    codigo = comandos.pendentes.guardar("dir")
    assert no_pc.post("/api/cmd/execute", json={"id": codigo}).json()["success"] is True
    assert no_pc.post("/api/cmd/execute", json={"id": codigo}).json()["success"] is False
    assert no_pc.post("/api/cmd/execute", json={"id": "inventado"}).json()["success"] is False
    assert no_pc.post("/api/cmd/execute", json={"command": "dir"}).status_code == 422
    assert rodados == ["dir"]


def test_confirmacao_vence(monkeypatch):
    pendentes = comandos.ComandosPendentes()
    codigo = pendentes.guardar("dir")
    monkeypatch.setattr(comandos.time, "time", lambda agora=comandos.time.time(): agora + 301)
    assert pendentes.retirar(codigo) is None


def test_modo_autonomo_roda_direto(no_pc, rodados, modelo):
    eventos = conversa(no_pc, "rode o comando ipconfig", autonomous=True)
    assert rodados == ["ipconfig"] and not any(e["type"] == "confirm_command" for e in eventos)


def test_live_tambem_espera_confirmar(no_pc, rodados):
    res = no_pc.post("/api/live/tool", json={"name": "executar_comando_no_pc", "args": {"comando": "shutdown /s"}}).json()
    assert res["requires_confirmation"] and res["dangerous"] and rodados == []


def test_conta_a_verdade_quando_nao_rodou(no_site, modelo):
    eventos = conversa(no_site, "rode o comando ipconfig")  # no site, comando do Windows não roda
    assert "NÃO FOI EXECUTADO" in modelo[-1] and "COMANDO EXECUTADO" not in modelo[-1]
    assert not any(e["type"] == "tool_start" for e in eventos)  # a tela não diz "Rodando o comando"


# --- ACENTO NA RESPOSTA DO COMANDO ---
@pytest.mark.parametrize("tabela", ["utf-8", "utf-8-sig", system_tool.TABELA_ANTIGA])
def test_resposta_chega_com_acento_em_qualquer_tabela(no_pc, monkeypatch, tabela):
    programa = ("import sys; sys.stdout.buffer.write('José\\r\\npreço'.encode('%s')); "
                "sys.stderr.buffer.write('água'.encode('%s'))" % (tabela, tabela))
    monkeypatch.setattr(system_tool, "_resolve_shell_command", lambda comando: [sys.executable, "-c", programa])
    res = system_tool.execute_os_command("qualquer")
    assert res["success"] and (res["stdout"], res["stderr"]) == ("José\npreço", "água")


def test_powershell_responde_em_utf8_sem_mudar_o_comando(monkeypatch):
    monkeypatch.setattr(system_tool.shutil, "which", lambda nome: nome)
    programa, *_, pedido = system_tool._resolve_shell_command("echo maçã; dir")
    preparo, comando = pedido.splitlines()
    assert programa == "powershell.exe" and "UTF8" in preparo and comando == "echo maçã; dir"


@pytest.mark.skipif(os.name != "nt", reason="precisa do PowerShell do Windows")
def test_powershell_de_verdade_devolve_o_acento():
    """Numa janela nova e escondida, que o Windows abre com a tabela de acentos antiga."""
    codigo = ("import json; from backend.tools.system_tool import execute_os_command as rodar; "
              "print(json.dumps([rodar('echo maçã')['stdout'], rodar('comando-que-nao-existe')['stderr']]))")
    saida = subprocess.run([sys.executable, "-c", codigo], capture_output=True, text=True, timeout=60,
                           cwd=Path(__file__).parent.parent, creationflags=subprocess.CREATE_NO_WINDOW)
    certo, errado = json.loads(saida.stdout)
    assert certo == "maçã"
    assert "comando-que-nao-existe" in errado and "OutputEncoding" not in errado and "\ufffd" not in errado


# --- ABRIR PROGRAMAS ---
@pytest.fixture
def abertos(monkeypatch, tmp_path):
    lista = []

    def abrir(alvo):
        if alvo == "calc.exe" or alvo.endswith(".lnk"):
            return lista.append(alvo)
        raise FileNotFoundError(alvo)

    menu = tmp_path / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Música"
    menu.mkdir(parents=True)
    for nome in ("Spotify", "Desinstalar Spotify", "Google Chrome", "Visual Studio Code"):
        (menu / f"{nome}.lnk").touch()
    monkeypatch.setenv("APPDATA", str(tmp_path))
    monkeypatch.delenv("PROGRAMDATA", raising=False)
    monkeypatch.setattr(system_tool, "is_cloud_environment", lambda: False)
    monkeypatch.setattr(system_tool.os, "startfile", abrir, raising=False)
    monkeypatch.setattr(system_tool.shutil, "which", lambda nome: None)
    monkeypatch.setattr(system_tool.subprocess, "Popen", lambda *a, **k: pytest.fail("não pode passar pelo terminal"))
    return lista


@pytest.mark.parametrize("nome, alvo", [
    ("calculadora", "calc.exe"), ("Spotify", "Spotify.lnk"), ("chrome", "Google Chrome.lnk"), ("code", "Visual Studio Code.lnk"),
])
def test_abre_programa_instalado(abertos, nome, alvo):
    assert system_tool.open_application(nome)["success"] is True
    assert abertos[-1].endswith(alvo)


@pytest.mark.parametrize("nome", ["calc & del x", "powershell -c algo", "C:\\Windows\\System32\\cmd.exe /c dir", "programa que não existe", ""])
def test_texto_qualquer_nao_abre_nada(abertos, nome):
    res = system_tool.open_application(nome)
    assert res["success"] is False and "Não achei" in res["error"] and abertos == []
