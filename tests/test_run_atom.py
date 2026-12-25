"""O run_atom.bat é a porta de entrada no Windows: dois cliques têm que ligar o servidor e abrir o Atom."""

import os
import re
import socket
import subprocess
import sys
from pathlib import Path

import pytest

RAIZ = Path(__file__).parent.parent
ARQUIVO = (RAIZ / "run_atom.bat").read_text(encoding="utf-8")


def test_python_sempre_com_call():
    """No pyenv o python é um .bat, e um .bat chamado sem call não volta: a janela fecharia sem abrir o Atom."""
    chamadas = re.findall(r"^\s*((?:call )?python .*)", ARQUIVO, re.M)
    assert len(chamadas) == 3 and all(linha.startswith("call ") for linha in chamadas)


def test_parentese_no_texto_nao_fecha_o_if():
    """O Windows lê o ")" de um aviso como o fim do if e encerra o arquivo inteiro."""
    blocos = re.findall(r"\(\n(.*?)^\)", ARQUIVO, re.M | re.S)
    assert len(blocos) == 3 and not re.search(r"(?<!\^)\)", "".join(blocos))


SERVIDOR_LENTO = """
import http.server, sys, time
time.sleep(3)
print("SERVIDOR", flush=True)
http.server.HTTPServer(("127.0.0.1", int(sys.argv[1])), http.server.BaseHTTPRequestHandler).handle_request()
"""


@pytest.mark.skipif(os.name != "nt", reason="precisa do Windows")
@pytest.mark.parametrize("falta_biblioteca", [False, True])
def test_navegador_so_abre_com_o_atom_pronto(tmp_path, falta_biblioteca):
    """Com python.bat, como no pyenv. Nada abre de verdade: navegador e instalação viram texto, e o servidor é de mentira."""
    with socket.socket() as livre:
        livre.bind(("127.0.0.1", 0))
        porta = livre.getsockname()[1]
    (tmp_path / "servidor.py").write_text(SERVIDOR_LENTO, encoding="utf-8")
    # -S esconde as bibliotecas instaladas
    (tmp_path / "python.bat").write_text(f'@"{sys.executable}" {"-S" if falta_biblioteca else ""} %*\n', encoding="utf-8")
    roteiro = ARQUIVO
    for original, no_teste in {
        'cd /d "%~dp0"': f'cd /d "{RAIZ}"',
        "call python -m pip install -r requirements.txt": "echo INSTALAR",
        "http://127.0.0.1:8000/": f"http://127.0.0.1:{porta}/",
        "start http://localhost:8000": "echo NAVEGADOR",
        "call python -m uvicorn backend.server:app --host 127.0.0.1 --port 8000 --reload":
            f'call python "{tmp_path / "servidor.py"}" {porta}',
    }.items():
        assert roteiro.count(original) == 1
        roteiro = roteiro.replace(original, no_teste)
    (tmp_path / "run_atom.bat").write_text(roteiro, encoding="utf-8")

    saida = subprocess.run(
        ["cmd", "/c", str(tmp_path / "run_atom.bat")], stdin=subprocess.DEVNULL, capture_output=True, text=True,
        errors="replace", timeout=60, creationflags=subprocess.CREATE_NO_WINDOW,
        env={**os.environ, "PATH": f"{tmp_path}{os.pathsep}{os.environ['PATH']}"})
    passos = re.findall(r"INSTALAR|NAVEGADOR|SERVIDOR", saida.stdout)
    assert passos == ["INSTALAR"] * falta_biblioteca + ["SERVIDOR", "NAVEGADOR"], saida.stdout + saida.stderr
