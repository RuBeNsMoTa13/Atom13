"""Muse, da Meta: lista só o que conversa, pede pouco raciocínio e mostra o preço."""
import asyncio
import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread

import pytest

from backend.core import api_client, precos
from backend.core.api_client import api_model_manager as gerente


@pytest.fixture
def servico(monkeypatch):
    """Um servidor de mentira no formato da Meta. `recusa` = campo que ele não aceita."""
    estado = {"pedidos": [], "recusa": None}

    class Meta(BaseHTTPRequestHandler):
        def log_message(self, *_): pass

        def responder(self, codigo, tipo, corpo):
            self.send_response(codigo)
            self.send_header("Content-Type", tipo)
            self.send_header("Content-Length", str(len(corpo)))
            self.end_headers()
            self.wfile.write(corpo)

        def do_GET(self):
            nomes = ("muse-ember-1.1", "muse-spark-1.3", "muse-image-2.0", "muse-video-2.0", "muse-voice-transcribe-1.0",
                     "muse-realtime-voice-1.0", "sam-3.1")
            self.responder(200, "application/json", json.dumps({"data": [{"id": n} for n in nomes]}).encode())

        def do_POST(self):
            pedido = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            estado["pedidos"].append((self.headers["Authorization"], pedido))
            if estado["recusa"] in pedido:
                return self.responder(400, "application/json", json.dumps({"error": {"message": f"Unsupported: {estado['recusa']}"}}).encode())
            base = {"id": "1", "object": "chat.completion.chunk", "created": 1, "model": "muse-ember-1.1"}
            partes = [{**base, "choices": [{"index": 0, "delta": {"content": "Oi"}}]},
                      {**base, "choices": [], "usage": {"prompt_tokens": 1000, "completion_tokens": 200, "total_tokens": 1200,
                                                        "completion_tokens_details": {"reasoning_tokens": 150}}}]
            texto = "".join(f"data: {json.dumps(p)}\n\n" for p in partes) + "data: [DONE]\n\n"
            self.responder(200, "text/event-stream", texto.encode())

    servidor = HTTPServer(("127.0.0.1", 0), Meta)
    Thread(target=servidor.serve_forever, daemon=True).start()
    monkeypatch.setitem(api_client.PROVIDER_DEFAULTS, "meta",
                        {"env_var": "META_API_KEY", "base_url": f"http://127.0.0.1:{servidor.server_port}/v1"})
    yield estado
    servidor.shutdown()


def conversar():
    async def ouvir():
        return [p async for p in gerente.chat_stream({"provider": "meta", "model_id": "muse-ember-1.1"},
                                                     [{"role": "user", "content": "Oi"}], session_key="LLM_1_x")]
    return asyncio.run(ouvir())


def test_so_lista_os_modelos_que_conversam(servico):
    assert [m["model_id"] for m in gerente.list_provider_models("meta", "LLM_1_x")] == ["muse-ember-1.1", "muse-spark-1.3"]


def test_conversa_pede_pouco_raciocinio_e_conta_o_gasto(servico):
    previsto, texto, uso = conversar()
    (chave, pedido), = servico["pedidos"]
    assert chave == "Bearer LLM_1_x" and pedido["reasoning_effort"] == "low"
    assert texto == "Oi" and previsto["preco"]
    assert (uso["provider"], uso["entrada"], uso["saida"]) == ("meta", 1000, 200)  # o raciocínio já está dentro da saída
    assert (uso["preco"]["entrada"], uso["preco"]["saida"]) == (0.07, 0.35)


def test_se_recusar_o_nivel_de_raciocinio_responde_mesmo_assim(servico):
    servico["recusa"] = "reasoning_effort"
    assert "Oi" in conversar()
    assert "reasoning_effort" not in servico["pedidos"][-1][1]


def test_precos_do_muse():
    assert precos.preco("meta", "muse-spark-1.3")["saida"] == 4.25
    assert precos.preco("meta", "muse-wonder-1.0")["entrada"] == 4
