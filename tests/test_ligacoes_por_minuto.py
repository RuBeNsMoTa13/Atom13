"""Ao vivo cobrado por minuto: GPT Live, Grok e Gemini Duplex (serviços de mentira)."""
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

from backend.server import app

FUNCAO = {"type": "function", "name": "pesquisar_web", "description": "d", "parameters": {"type": "object", "properties": {}}}


@pytest.fixture
def servicos(monkeypatch):
    v = SimpleNamespace(pedidos=[], recusar=None)

    def post(url, headers, json, **k):
        v.pedidos.append((url, headers, json))
        if v.recusar and v.recusar(url, json):
            return SimpleNamespace(status_code=400, text="INVALID_ARGUMENT: unsupported language pt-BR")
        corpo = {"value": "curta", "id": "int_1", "auth_token": "auth_tokens/t", "transport": {"type": "webrtc", "sdp": "resposta"}}
        return SimpleNamespace(status_code=200, text="", json=lambda: corpo)
    monkeypatch.setattr(httpx, "post", post)
    return v


def ligar(modelo, provider, **corpo):
    return TestClient(app).post("/api/live/session", json={"provider": provider, "model": modelo, "session_key": "minha-chave", **corpo}).json()


def test_gpt_live_troca_os_enderecos_e_consulta_o_modelo_barato(servicos):
    r = ligar("gpt-live-1.2", "openai", sdp="oferta", voz="cedar", instrucoes="Oi", funcoes=[FUNCAO])
    assert r["sdp"] == "resposta" and r["por_minuto"] == 0.05 and r["apoio"]["preco"]["entrada"] == 0.1
    url, cabecalhos, corpo = servicos.pedidos[0]
    assert url == "https://api.openai.com/v1/live/sessions" and cabecalhos["Authorization"] == "Bearer minha-chave"
    assert corpo["transport"] == {"type": "webrtc", "sdp": "oferta"} and corpo["session"]["audio"]["output"]["voice"] == "cedar"
    assert corpo["session"]["delegation"]["responses"]["tools"] == [FUNCAO]
    assert "minha-chave" not in str(r)


def test_grok_entrega_so_a_chave_curta(servicos):
    r = ligar("grok-voice-3.0", "xai")
    assert (r["token"], r["por_minuto"], r["por_texto"]) == ("curta", 0.08, 0.004) and "minha-chave" not in str(r)


def test_duplex_abre_a_conversa_e_o_token_so_serve_para_ela(servicos):
    r = ligar("gemini-live-duplex-1", "google", instrucoes="Oi", funcoes=[FUNCAO])
    assert (r["conversa"], r["token"]) == ("int_1", "auth_tokens/t") and "minha-chave" not in str(r)
    assert servicos.pedidos[0][2]["store"] is False and servicos.pedidos[0][2]["tools"][1] == FUNCAO
    assert servicos.pedidos[1][0].endswith("/interactions/int_1/auth_tokens")


def test_duplex_liga_mesmo_se_o_google_recusar_o_idioma(servicos):
    servicos.recusar = lambda url, corpo: "speech_config" in corpo.get("generation_config", {})
    assert ligar("gemini-live-duplex-1", "google")["success"]


@pytest.mark.parametrize("modelo, provider, variavel", [
    ("gpt-live-1.2", "openai", "OPENAI_API_KEY"), ("grok-voice-3.0", "xai", "XAI_API_KEY"), ("gemini-live-duplex-1", "google", "GEMINI_API_KEY")])
def test_no_site_nunca_usa_a_chave_do_dono(servicos, monkeypatch, modelo, provider, variavel):
    from backend import server
    monkeypatch.setenv(variavel, "chave-do-dono")
    monkeypatch.setattr(server, "is_cloud_environment", lambda: True)
    r = ligar(modelo, provider, session_key=None)
    assert (r["code"], r["provider"]) == ("sem_chave", provider) and not servicos.pedidos
