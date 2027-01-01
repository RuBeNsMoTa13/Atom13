"""Ao vivo com o Muse: a ponte leva e traz, troca de conexão no prazo e diz por que não ligou."""
import json
import threading

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect
from websockets.sync.server import serve

from backend import live_muse
from backend.server import app


@pytest.fixture
def meta(monkeypatch):
    estado = {"aberturas": [], "recebidos": [], "recusa": None}

    def atender(ws):
        estado["aberturas"].append(json.loads(ws.recv()))
        if estado["recusa"]:
            ws.send(json.dumps({"type": "error", "message": {"type": "error", "error": estado["recusa"]}}))
            return
        ws.send(json.dumps({"type": "session.created", "message": {"type": "session.created"}}))
        for quadro in ws:
            estado["recebidos"].append(json.loads(quadro)["type"])
            if "response.create" in quadro:
                ws.send(json.dumps({"type": "response.created", "message": {}}))

    servidor = serve(atender, "127.0.0.1", 0)
    threading.Thread(target=servidor.serve_forever, daemon=True).start()
    monkeypatch.setattr(live_muse, "ENDERECO", f"ws://127.0.0.1:{servidor.socket.getsockname()[1]}")
    monkeypatch.setattr(live_muse, "is_cloud_environment", lambda: False)
    monkeypatch.delenv("META_API_KEY", raising=False)
    yield estado
    servidor.shutdown()


def ligar(**pedido):
    tela = TestClient(app).websocket_connect("/api/live/muse")
    return tela, {"session_key": "LLM_1_segredo", "voice": "elm", "instructions": "Seja breve.", **pedido}


def test_abre_com_a_chave_e_so_passa_o_que_a_tela_pode_pedir(meta):
    tela, pedido = ligar(historico=[{"role": "user", "text": "Oi"}, {"role": "developer", "text": "não"}, {"role": "assistant", "text": "Olá"}])
    with tela as ws:
        ws.send_json(pedido)
        pronto = ws.receive_json()
        assert (pronto["type"], pronto["por_minuto"]) == ("atom.pronto", 0.02) and "segredo" not in json.dumps(pronto)
        ws.send_json({"type": "delegation.item.create", "message": {}})  # custaria à parte
        ws.send_json({"type": "response.create", "message": {"type": "response.create"}})
        assert ws.receive_json()["type"] == "response.created"
    abertura, = meta["aberturas"]
    assert abertura["authorization"] == {"access_token": "LLM_1_segredo"}
    assert abertura["session"]["audio"]["output"]["voice"] == "elm" and "delegation" not in abertura["session"]
    assert abertura["session"]["preseeded_history"] == [{"role": "user", "text": "Oi"}, {"role": "assistant", "text": "Olá"}]
    assert meta["recebidos"] == ["response.create"]


def test_no_fim_do_prazo_avisa_que_pode_abrir_outra(meta, monkeypatch):
    monkeypatch.setattr(live_muse, "TEMPO_NO_PC", .3)
    tela, pedido = ligar()
    with tela as ws:
        ws.send_json(pedido)
        ws.receive_json()
        with pytest.raises(WebSocketDisconnect) as fim:
            ws.receive_json()
    assert fim.value.code == 4000


@pytest.mark.parametrize("recusa, chave, codigo", [
    ({"type": "authentication_error", "message": "Invalid API key LLM_1_segredo"}, "LLM_1_segredo", "chave_recusada"),
    ({"type": "billing_error", "message": "Payment required"}, "LLM_1_segredo", "sem_saldo"),
    ({"type": "server_error", "message": "algo novo"}, "LLM_1_segredo", "servico_fora"),
    (None, "", "sem_chave"),
])
def test_diz_por_que_nao_ligou(meta, recusa, chave, codigo):
    meta["recusa"] = recusa
    tela, pedido = ligar(session_key=chave)
    with tela as ws:
        ws.send_json(pedido)
        erro = ws.receive_json()
    assert (erro["type"], erro["code"], erro["provider"]) == ("atom.erro", codigo, "meta")
    assert "segredo" not in json.dumps(erro)


def test_no_site_a_chave_do_dono_nao_paga_a_ligacao(meta, monkeypatch):
    monkeypatch.setenv("META_API_KEY", "LLM_do_dono")
    pedir = lambda: TestClient(app).post("/api/live/session", json={"provider": "meta"})
    assert pedir().json()["por_minuto"] == 0.02
    monkeypatch.setattr(live_muse, "is_cloud_environment", lambda: True)
    assert pedir().json()["code"] == "sem_chave"


def test_outro_site_nao_abre_a_ligacao(meta):
    with pytest.raises(WebSocketDisconnect):
        with TestClient(app).websocket_connect("/api/live/muse", headers={"origin": "https://outro.com"}):
            pass
    assert meta["aberturas"] == []
