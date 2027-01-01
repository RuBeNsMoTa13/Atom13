"""Ao vivo no servidor: modelo escolhido, artigos quando o arXiv falha e o que o Atom diz ao abrir um site."""
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from backend.core import api_client
from backend.server import app
from backend.tools import search_tool


@pytest.fixture(autouse=True)
def sem_guardado(monkeypatch):
    monkeypatch.delenv("ATOM_LIVE_MODEL", raising=False)
    monkeypatch.setattr(api_client, "_live_model_cache", {})
    search_tool._arxiv_cache.clear()


def google_com(*nomes):
    modelos = [SimpleNamespace(name=f"models/{n}", supported_actions=["bidiGenerateContent"]) for n in nomes]
    return SimpleNamespace(models=SimpleNamespace(list=lambda: modelos))


TODOS = ("gemini-2.5-flash-native-audio-preview-09-2025", "gemini-3.1-flash-live-preview", "gemini-3.8-live",
         "gemini-4-live", "gemini-live-1", "gemini-live-duplex-1", "gemini-4-live-translate",
         "gemini-live-1-transcribe", "gemini-4-live-extended-thinking")


def test_escolhe_o_modelo_mais_novo_e_o_seguinte_como_reserva():
    assert api_client.best_live_model(google_com(*TODOS), "k") == "gemini-live-1"
    assert api_client.best_live_model(None, "k", reserva=True) == "gemini-4-live"  # a lista ficou guardada


@pytest.mark.parametrize("nomes, melhor", [
    (TODOS[:3], "gemini-3.8-live"),
    (TODOS[:2], "gemini-3.1-flash-live-preview"),
    (TODOS[:1], TODOS[0]),
    (("gemini-4-live-translate", TODOS[0]), TODOS[0]),
    (("gemini-live-2.5-flash-preview", "gemini-3.8-live"), "gemini-3.8-live"),
])
def test_modelo_com_o_que_a_chave_libera(nomes, melhor):
    assert api_client.best_live_model(google_com(*nomes), "k") == melhor


def test_um_modelo_so_serve_de_reserva_dele_mesmo():
    assert api_client.best_live_model(google_com("gemini-3.8-live"), "k", reserva=True) == "gemini-3.8-live"


def test_lista_que_falhou_nao_fica_guardada():
    assert api_client.best_live_model(google_com(), "k") == "gemini-live-1"
    assert api_client.best_live_model(google_com("gemini-3.8-live"), "k") == "gemini-3.8-live"


@pytest.mark.parametrize("modelo, paralelo, idioma", [
    ("gemini-live-1", True, "pt-BR"), ("gemini-4-live", True, "pt-BR"), ("gemini-3.8-live", True, "pt-BR"),
    ("gemini-3.1-flash-live-preview", False, None), (TODOS[0], True, None),
])
def test_o_que_cada_modelo_aceita(modelo, paralelo, idioma):
    assert api_client.recursos_do_live(modelo) == {"paralelo": paralelo, "idioma": idioma}


ARTIGO = """<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Atenção</title><summary>Resumo</summary>
<id>http://arxiv.org/abs/1</id><published>2017-06-12</published><author><name>Ana</name></author></entry></feed>"""


def arxiv_que(monkeypatch, *respostas):
    fila = list(respostas)

    def pega(url, timeout):
        r = fila.pop(0)
        if isinstance(r, Exception):
            raise r
        return r
    monkeypatch.setattr(search_tool, "_http_get", pega)
    monkeypatch.setattr(search_tool.time, "sleep", lambda s: None)
    monkeypatch.setattr(search_tool, "search_web", lambda q, max_results: {
        "results": [{"title": "Artigo na web", "url": "https://arxiv.org/abs/2", "snippet": "trecho"}]})
    return fila


def test_arxiv_lento_tem_segunda_chance(monkeypatch):
    fila = arxiv_que(monkeypatch, TimeoutError(), ARTIGO)
    res = search_tool.search_arxiv("atenção")
    assert res["papers"][0]["title"] == "Atenção" and not fila and "da_web" not in res


def test_arxiv_fora_do_ar_busca_na_internet_e_diz_isso(monkeypatch):
    arxiv_que(monkeypatch, TimeoutError(), TimeoutError())
    corpo = TestClient(app).post("/api/live/tool", json={"name": "buscar_artigos", "args": {"assunto": "attention"}}).json()
    assert corpo["ok"] and corpo["fonte"] == "internet" and "não respondeu" in corpo["aviso"]
    assert corpo["resultados"][0]["site"] == "https://arxiv.org/abs/2"

    arxiv_que(monkeypatch, TimeoutError(), TimeoutError())
    texto = search_tool.format_arxiv_context(search_tool.search_arxiv("attention"))
    assert "não respondeu" in texto and "https://arxiv.org/abs/2" in texto


def test_gemini_escolhido_vale_ele_e_nunca_troca_sem_avisar():
    from backend.core.erros import AtomErro
    assert api_client.best_live_model(google_com(*TODOS), "k", pedido="gemini-3.8-live") == "gemini-3.8-live"
    with pytest.raises(AtomErro) as e:
        api_client.best_live_model(google_com("gemini-live-1"), "outra", pedido="gemini-4-live")
    assert e.value.codigo == "modelo_indisponivel"


@pytest.fixture
def openai(monkeypatch):
    import httpx
    pedidos = []
    resposta = SimpleNamespace(status_code=200, text="", json=lambda: {"value": "ek_curta"})
    monkeypatch.setattr(httpx, "post", lambda url, **k: pedidos.append((url, k)) or resposta)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    return SimpleNamespace(pedidos=pedidos, resposta=resposta)


def ligar(**corpo):
    return TestClient(app).post("/api/live/session", json={"provider": "openai", **corpo})


def test_gpt_atende_com_chave_curta_e_preco(openai):
    corpo = ligar(session_key="sk-minha").json()
    assert corpo["model"] == "gpt-realtime-2.1-mini" and corpo["token"] == "ek_curta"
    assert (corpo["preco"]["audio_entrada"], corpo["preco"]["cache_audio"], corpo["preco"]["audio_saida"]) == (10, 0.3, 20)
    assert "sk-minha" not in str(corpo)
    url, k = openai.pedidos[0]
    assert url.endswith("/realtime/client_secrets") and k["json"]["session"] == {"type": "realtime", "model": "gpt-realtime-2.1-mini"}
    assert ligar(session_key="sk-minha", model="gpt-realtime-2.1").json()["preco"]["audio_saida"] == 64


def test_gpt_so_liga_modelo_da_lista_e_servico_conhecido(openai):
    assert ligar(session_key="k", model="gpt-caro").json()["code"] == "modelo_indisponivel"
    assert ligar(provider="outro", session_key="k").json()["code"] == "modelo_indisponivel"
    assert not openai.pedidos


def test_no_site_o_gpt_nunca_usa_a_chave_do_dono(openai, monkeypatch):
    from backend import server
    monkeypatch.setenv("OPENAI_API_KEY", "sk-do-dono")
    monkeypatch.setattr(server, "is_cloud_environment", lambda: False)
    assert ligar().json()["token"] == "ek_curta"  # no PC é a chave da própria pessoa
    monkeypatch.setattr(server, "is_cloud_environment", lambda: True)
    assert ligar().json()["code"] == "sem_chave"


@pytest.mark.parametrize("status, texto, codigo", [
    (401, "Incorrect API key provided", "chave_recusada"), (429, "insufficient_quota", "sem_saldo"), (500, "", "servico_fora")])
def test_gpt_diz_por_que_nao_ligou(openai, status, texto, codigo):
    openai.resposta.status_code, openai.resposta.text = status, texto
    corpo = ligar(session_key="k").json()
    assert corpo["code"] == codigo and corpo["provider"] == "openai"
