"""Preço dos modelos e o que cada serviço diz que gastou."""
import datetime
from types import SimpleNamespace as N

import pytest

from backend.core import precos
from backend.core.api_client import api_model_manager

ANTES, DEPOIS = datetime.date(2026, 12, 31), datetime.date(2027, 1, 1)


def test_o_preco_do_flash_dobra_em_janeiro():
    hoje = precos.preco("google", "gemini-3.6-flash", ANTES)
    assert (hoje["entrada"], hoje["saida"]) == (0.75, 3.75)
    assert hoje["depois"] == {"a_partir": "2027-01-01", "entrada": 1.5, "cache": 0.15, "saida": 7.5}
    amanha = precos.preco("google", "models/gemini-3.6-flash", DEPOIS)
    assert (amanha["entrada"], amanha["saida"]) == (1.5, 7.5) and "depois" not in amanha


def test_preco_novo_da_tabela_do_dia_vale_mais_que_a_mudanca_anotada(monkeypatch):
    monkeypatch.setattr(precos, "_nova", {"google/gemini-3.6-flash": {"entrada": 1.2, "saida": 6.0}})
    assert precos.preco("google", "gemini-3.6-flash", DEPOIS) == {"entrada": 1.2, "saida": 6.0}


def test_sem_preco_nao_e_gratis():
    assert precos.preco("nvidia", "nvidia/nemotron") is None
    assert precos.preco("google", "gemini-que-nao-existe") is None
    assert precos.preco("openrouter", "meta/llama:free") == {"entrada": 0, "saida": 0}


def test_recorte_deixa_so_o_que_o_atom_usa():
    tabela = {
        "gemini/a": {"litellm_provider": "gemini", "mode": "chat", "input_cost_per_token": 7.5e-07, "output_cost_per_token": 3.75e-06},
        "gemini/imagem": {"litellm_provider": "gemini", "mode": "image_generation", "input_cost_per_token": 1, "output_cost_per_token": 1},
        "outro/a": {"litellm_provider": "outro", "mode": "chat", "input_cost_per_token": 1, "output_cost_per_token": 1},
        "sample_spec": "texto",
    }
    assert precos.recortar(tabela) == {"google/a": {"entrada": 0.75, "saida": 3.75}}


@pytest.mark.parametrize("dados", [
    {"promptTokenCount": 100, "candidatesTokenCount": 20, "thoughtsTokenCount": 30, "cachedContentTokenCount": 40,
     "promptTokensDetails": [{"modality": "TEXT", "tokenCount": 90}, {"modality": "AUDIO", "tokenCount": 10}]},
    N(prompt_token_count=100, candidates_token_count=20, thoughts_token_count=30, cached_content_token_count=40,
      prompt_tokens_details=[N(modality=N(value="TEXT"), token_count=90), N(modality=N(value="AUDIO"), token_count=10)]),
])
def test_uso_do_gemini_pelos_dois_caminhos(dados):
    uso = precos.uso_do_gemini(dados, "gemini-flash-latest", "gemini-3.6-flash")
    assert (uso["modelo"], uso["entrada"], uso["saida"], uso["cache"], uso["audio_entrada"]) == ("gemini-3.6-flash", 100, 50, 40, 10)
    assert uso["preco"]


def test_uso_no_padrao_openai():
    uso = precos.uso_padrao_openai({"prompt_tokens": 100, "completion_tokens": 20, "total_tokens": 170,
                                    "prompt_tokens_details": {"cached_tokens": 60}}, "openai", "gpt-6-luna", "gpt-6-luna-2026-10-01")
    assert (uso["modelo"], uso["entrada"], uso["saida"], uso["cache"]) == ("gpt-6-luna", 100, 70, 60)
    assert precos.uso_padrao_openai({"prompt_tokens": 9, "completion_tokens": 1, "cost": 0.004}, "openrouter", "x/y")["custo"] == 0.004
    assert precos.uso_padrao_openai(None, "openai", "x") is None
    assert precos.uso_do_gemini(None, "x") is None


def test_so_tira_do_pedido_o_campo_que_o_servico_recusou():
    def erro(texto, codigo=400):
        e = Exception(texto)
        e.status_code = codigo
        return e
    pedido = {"temperature": 0.7, "stream_options": {}}
    recusado = api_model_manager._campo_recusado
    assert recusado(erro("Unsupported value: 'temperature'"), pedido) == "temperature"
    assert recusado(erro("extra fields: stream_options", 422), pedido) == "stream_options"
    assert recusado(erro("stream_options"), {}) is None
    assert recusado(erro("temperature", 500), pedido) is None
    assert recusado(erro("conversa longa demais"), pedido) is None


def test_endereco_do_preco():
    from fastapi.testclient import TestClient
    from backend.server import app
    cliente = TestClient(app)
    assert cliente.get("/api/models/price", params={"provider": "google", "model": "gemini-3.6-flash"}).json()["preco"]["saida"]
    assert cliente.get("/api/models/price", params={"provider": "nvidia", "model": "x"}).json() == {"preco": None}


def test_a_conta_nao_conta_como_resposta(monkeypatch):
    """Um serviço que só diz quanto gastou não respondeu: continua sendo "vazio"."""
    import asyncio
    from backend.core.erros import AtomErro

    async def ouvir(pedacos):
        async def falar(*_):
            for p in pedacos:
                yield p
        monkeypatch.setattr(api_model_manager, "_falar_gemini", falar)
        vistos = []
        try:
            async for p in api_model_manager.chat_stream({"provider": "google", "model_id": "gemini-3.6-flash"},
                                                         [{"role": "user", "content": "a" * 400}], session_key="chave"):
                vistos.append(p)
        except AtomErro as e:
            vistos.append(e.codigo)
        return vistos

    conta = {"type": "uso"}
    com_texto = asyncio.run(ouvir(["oi", conta]))
    assert com_texto[0]["type"] == "uso_previsto" and com_texto[0]["entrada"] == 100
    assert com_texto[1:] == ["oi", conta]
    assert asyncio.run(ouvir([conta]))[1:] == [conta, "vazio"]


# --- MODELOS QUE SAEM DO AR ---
def test_modelo_aposentado_custa_o_preco_de_quem_responde():
    """O Google responde o 2.5 Pro com o 3.8 Flash desde 1º de dezembro."""
    assert precos.situacao("google", "gemini-2.5-pro", DEPOIS) == {"fora": True, "vira": "gemini-3.8-flash", "sai": "2026-12-01"}
    assert precos.preco("google", "gemini-2.5-pro", DEPOIS) == precos.preco("google", "gemini-3.8-flash", DEPOIS)
    assert precos.preco("google", "gemini-2.5-pro", datetime.date(2026, 11, 1))["saida"] == 10


def test_data_de_saida_do_ar(monkeypatch):
    monkeypatch.setattr(precos, "_nova", {"claude/x": {"entrada": 1, "saida": 2, "sai": "2027-01-01"}})
    assert precos.situacao("claude", "x", ANTES) == {"sai": "2027-01-01", "fora": False}
    assert precos.situacao("claude", "x", DEPOIS)["fora"] is True
    assert precos.preco("claude", "x", DEPOIS) == {"entrada": 1, "saida": 2}  # a data não é preço
    assert precos.situacao("google", "gemini-3.6-flash", DEPOIS) == {} == precos.situacao("nvidia", "x")


def test_data_nova_na_tabela_nao_desfaz_o_aumento(monkeypatch):
    velho = precos._guardado["modelos"]["google/gemini-3.6-flash"]
    monkeypatch.setattr(precos, "_nova", {"google/gemini-3.6-flash": {**velho, "sai": "2027-09-01"}})
    assert precos.preco("google", "gemini-3.6-flash", DEPOIS)["entrada"] == 1.5


def test_lista_com_precos():
    lista = precos.com_precos("google", [{"model_id": "gemini-3.5-flash-lite"}, {"model_id": "gemini-que-nao-existe"}])
    assert lista[0]["preco"]["entrada"] == 0.3 and lista[1] == {"model_id": "gemini-que-nao-existe", "preco": None}
    assert precos.com_precos("openai", [{"model_id": "gpt-6-luna-2026-10-01"}])[0]["preco"] == precos.preco("openai", "gpt-6-luna")
    assert precos.com_precos("nvidia", [{"model_id": "x"}]) == [{"model_id": "x"}]
