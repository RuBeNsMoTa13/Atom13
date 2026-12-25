import time
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from fastapi.testclient import TestClient

from backend import vault
from backend.core import atom as atom_core
from backend.server import app


@pytest.fixture
def github(monkeypatch):
    """GitHub de mentira: anota os pedidos e responde o mínimo."""
    monkeypatch.setenv("GITHUB_APP_CLIENT_ID", "cid")
    monkeypatch.setenv("GITHUB_APP_CLIENT_SECRET", "segredo")
    calls = []
    state = {"expires_in": 28800, "refresh_ok": True, "n": 0}

    def handler(req: httpx.Request):
        calls.append(req)
        path = req.url.path
        if path == "/login/oauth/access_token":
            form = parse_qs(req.content.decode())
            if form.get("grant_type") and not state["refresh_ok"]:
                return httpx.Response(200, json={"error": "bad_refresh_token"})
            state["n"] += 1
            return httpx.Response(200, json={"access_token": f"ghu_{state['n']}", "refresh_token": f"ghr_{state['n']}",
                                             "expires_in": state["expires_in"]})
        if path == "/user":
            return httpx.Response(200, json={"login": "ana"})
        if path == "/user/installations":
            return httpx.Response(200, json={"installations": [{"id": 7}]})
        if path == "/user/installations/7/repositories":
            return httpx.Response(200, json={"repositories": [{"full_name": "ana/notas", "private": True}]})
        if path == "/repos/ana/notas":
            return httpx.Response(200, json={"full_name": "ana/notas", "default_branch": "main"})
        if path == "/repos/ana/notas/git/trees/main":
            return httpx.Response(200, json={"tree": [
                {"type": "blob", "path": "Estudos/Python.md"}, {"type": "blob", "path": ".obsidian/x.md"},
                {"type": "blob", "path": "foto.png"}, {"type": "tree", "path": "Estudos"}]})
        if path == "/repos/ana/notas/contents/Estudos/Python.md":
            return httpx.Response(200, text="# Olá, ação")
        if path == "/search/code":
            return httpx.Response(200, json={"items": [{"path": "Estudos/Python.md"}]})
        return httpx.Response(404, json={})

    monkeypatch.setattr(vault, "_http", lambda: httpx.Client(transport=httpx.MockTransport(handler)))
    return calls, state


def connect(client):
    res = client.get("/api/vault/login", follow_redirects=False)
    query = parse_qs(urlsplit(res.headers["location"]).query)
    assert query["redirect_uri"] == ["http://testserver/api/vault/callback"]
    return client.get("/api/vault/callback", params={"code": "c", "state": query["state"][0]}, follow_redirects=False)


def test_sem_configuracao(monkeypatch):
    monkeypatch.delenv("GITHUB_APP_CLIENT_ID", raising=False)
    monkeypatch.delenv("GITHUB_APP_CLIENT_SECRET", raising=False)
    client = TestClient(app)
    assert client.get("/api/vault/status").json() == {"configured": False, "connected": False}
    assert client.get("/api/vault/notes").status_code == 401


def test_fluxo_completo_e_so_leitura(github):
    calls, _ = github
    client = TestClient(app)
    res = connect(client)
    assert res.headers["location"] == "/?vault=ok"
    cookie = next(c for c in res.headers.get_list("set-cookie") if c.startswith("atom_vault="))
    assert "HttpOnly" in cookie and "samesite=lax" in cookie.lower() and "ghu_" not in cookie
    assert client.get("/api/vault/notes").status_code == 409
    assert client.get("/api/vault/repos").json()["repos"] == [{"name": "ana/notas", "private": True}]
    assert client.post("/api/vault/repo", json={"repo": "ana/notas"}).json() == {"repo": "ana/notas"}
    assert client.get("/api/vault/notes").json()["notes"] == []  # vault novo começa todo fechado
    folders = client.get("/api/vault/folders").json()
    assert folders["folders"] == [{"path": "Estudos", "notes": 1}] and folders["looks_like_vault"] is True
    assert client.post("/api/vault/folders", json={"folders": ["Estudos"]}).json() == {"folders": ["Estudos"]}
    assert client.get("/api/vault/status").json()["folders"] == ["Estudos"]
    assert client.get("/api/vault/notes").json()["notes"] == ["Estudos/Python.md"]
    note = client.get("/api/vault/note", params={"path": "Estudos/Python.md"})
    assert note.json()["content"] == "# Olá, ação"
    assert "no-store" in note.headers["cache-control"]
    assert client.get("/api/vault/search", params={"q": "ação repo:outro/x"}).json()["notes"] == ["Estudos/Python.md"]
    assert calls[-1].url.params["q"] == "ação repo outro repo:ana/notas extension:md"
    assert all(c.method == "GET" for c in calls if c.url.host == "api.github.com")
    client.post("/api/vault/logout")
    assert client.get("/api/vault/status").json()["connected"] is False


def test_pasta_fechada_nao_abre_nem_aparece_na_busca(github):
    calls, _ = github
    client = TestClient(app)
    connect(client)
    client.post("/api/vault/repo", json={"repo": "ana/notas"})
    for folders in ([], ["Outra"], ["Estud"], [""]):
        client.post("/api/vault/folders", json={"folders": folders})
        calls.clear()
        assert client.get("/api/vault/note", params={"path": "Estudos/Python.md"}).status_code == 403
        assert calls == []  # nem chega a pedir ao GitHub
        assert client.get("/api/vault/search", params={"q": "python"}).json()["notes"] == []
        assert client.get("/api/vault/notes").json()["notes"] == []
    client.post("/api/vault/folders", json={"folders": ["Estudos"]})
    assert client.get("/api/vault/note", params={"path": "Estudos/../Cofre/x.md"}).status_code in (400, 403)
    assert client.post("/api/vault/folders", json={"folders": ["Estudos", "Estudos/Python", "Ideias"]}).json() == {"folders": ["Estudos", "Ideias"]}
    assert client.post("/api/vault/folders", json={"folders": ["x" * 2000]}).status_code == 400


def test_cookie_de_uma_pessoa_nao_vale_para_outra(github):
    ana, outra = TestClient(app), TestClient(app)
    connect(ana)
    assert ana.get("/api/vault/status").json()["login"] == "ana"
    assert outra.get("/api/vault/status").json()["connected"] is False
    assert outra.get("/api/vault/repos").status_code == 401


def test_callback_com_state_errado(github):
    client = TestClient(app)
    client.get("/api/vault/login", follow_redirects=False)
    res = client.get("/api/vault/callback", params={"code": "c", "state": "é"}, follow_redirects=False)
    assert res.headers["location"] == "/?vault=erro"
    assert client.get("/api/vault/status").json()["connected"] is False


def test_outro_site_e_recusado(github):
    client = TestClient(app)
    connect(client)
    assert client.get("/api/vault/repos", headers={"Origin": "https://mal.example"}).status_code == 403
    assert client.get("/api/vault/status", headers={"Sec-Fetch-Site": "cross-site"}).status_code == 403


@pytest.mark.parametrize("path", ["../x.md", "a/../../b.md", ".obsidian/x.md", "a.png", "/x.md"])
def test_caminho_invalido(github, path):
    client = TestClient(app)
    connect(client)
    client.post("/api/vault/repo", json={"repo": "ana/notas"})
    assert client.get("/api/vault/note", params={"path": path}).status_code == 400


def test_renova_token_vencido_so_no_status(github):
    calls, state = github
    client = TestClient(app)
    state["expires_in"] = 1
    connect(client)
    assert client.get("/api/vault/repos").status_code == 401
    state["expires_in"] = 28800
    assert client.get("/api/vault/status").json()["connected"] is True
    assert client.get("/api/vault/repos").status_code == 200
    assert calls[-1].headers["authorization"] == "Bearer ghu_2"


def test_refresh_recusado_desconecta(github):
    _, state = github
    client = TestClient(app)
    state.update(expires_in=1, refresh_ok=False)
    connect(client)
    assert client.get("/api/vault/status").json()["connected"] is False


def test_notas_entram_no_chat_sem_disparar_busca_na_web(monkeypatch):
    seen = {}

    async def fake_stream(**kw):
        seen.update(kw)
        yield "ok"

    monkeypatch.setattr(atom_core.api_model_manager, "chat_stream", fake_stream)
    monkeypatch.setattr(atom_core, "deep_search", lambda *a, **k: pytest.fail("não devia buscar na web"), raising=False)
    body = {"messages": [{"role": "user", "content": "procura nas minhas notas sobre python"}],
            "model": "api:google:gemini", "session_key": "x", "vault_context": "### Python\nabrir a calculadora"}
    res = TestClient(app).post("/api/chat/stream", json=body)
    assert '"web_search"' not in res.text and '"open_app"' not in res.text
    assert "### Python" in seen["messages"][-1]["content"]


@pytest.mark.parametrize("files, expected", [
    (["Nota.md", ".obsidian/app.json", "a.js", "b.js"], True),
    (["Estudos/A.md", "B.md", "img/foto.png", ".gitignore"], True),
    (["README.md", "src/a.py", "src/b.py"], False),
    (["src/a.py"], False),
])
def test_reconhece_repositorio_que_nao_e_vault(files, expected):
    assert vault._looks_like_vault(files, [f for f in files if vault._is_note(f)]) is expected
