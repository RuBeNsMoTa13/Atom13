"""Erros com nome, modelos que a chave libera e servidor que não para enquanto a IA responde."""
import asyncio
import json
import time

import pytest
from fastapi.testclient import TestClient

from backend import server
from backend.core import api_client, atom as atom_core, ollama_client
from backend.core.api_client import api_model_manager as gerente, modelo_recomendado
from backend.core.erros import AtomErro, classificar
from backend.server import app


class Resposta(Exception):
    def __init__(self, status_code, texto=""):
        super().__init__(texto)
        self.status_code = status_code


# --- ERROS ---
@pytest.mark.parametrize("provedor, erro, codigo", [
    ("google", Resposta(400, "API key not valid. Please pass a valid API key."), "chave_recusada"),
    ("google", Resposta(403, "Your API key was reported as leaked."), "chave_recusada"),
    ("openai", Resposta(401, "Incorrect API key provided"), "chave_recusada"),
    ("google", Resposta(404, "models/gemini-x is not found for API version v1beta"), "modelo_indisponivel"),
    ("groq", Resposta(400, "The model `llama-4` has been decommissioned"), "modelo_indisponivel"),
    ("deepseek", Resposta(400, "Model Not Exist"), "modelo_indisponivel"),
    ("google", Resposta(429, "Quota exceeded for metric: free_tier_requests, limit: 0, model: gemini-pro"), "modelo_pago"),
    ("openai", Resposta(429, "You exceeded your current quota. insufficient_quota"), "sem_saldo"),
    ("deepseek", Resposta(402, "Insufficient Balance"), "sem_saldo"),
    ("groq", Resposta(413, "Request too large for model"), "conversa_longa"),
    ("openai", Resposta(400, "maximum context length is 128000 tokens"), "conversa_longa"),
    ("deepseek", Resposta(422, "unknown variant `image_url`, expected `text`"), "sem_imagem"),
    ("openrouter", Resposta(404, "No endpoints found that support image input"), "sem_imagem"),
    ("google", Resposta(503, "The model is overloaded."), "servico_fora"),
    ("ollama", ConnectionError("Failed to connect to Ollama"), "ollama_fechado"),
    ("ollama", Resposta(404, "model 'gemma9' not found"), "modelo_indisponivel"),
    ("google", ValueError("algo novo"), "desconhecido"),
])
def test_cada_erro_tem_um_nome(provedor, erro, codigo):
    assert classificar(erro, provedor).codigo == codigo


def test_limite_diz_se_e_do_dia_e_quanto_esperar():
    dia = classificar(Resposta(429, "GenerateRequestsPerDayPerProjectPerModel-FreeTier"), "google").dados()
    minuto = classificar(Resposta(429, "PerMinute. Please retry in 23.5s."), "google").dados()
    groq = classificar(Resposta(429, "on tokens per day (TPD). Please try again in 7m12s."), "groq").dados()
    assert (dia["code"], dia["per_day"], dia["seconds"]) == ("limite", True, None)
    assert (minuto["per_day"], minuto["seconds"]) == (False, 24)
    assert (groq["per_day"], groq["seconds"]) == (True, 432)


def test_sem_rede_no_pc_e_diferente_de_servico_fora(monkeypatch):
    monkeypatch.setattr("backend.core.erros.is_cloud_environment", lambda: False)
    assert classificar(ConnectionError("getaddrinfo failed"), "google").codigo == "sem_internet"
    monkeypatch.setattr("backend.core.erros.is_cloud_environment", lambda: True)
    assert classificar(ConnectionError("getaddrinfo failed"), "google").codigo == "servico_fora"


def test_a_chave_nunca_vai_no_texto_do_erro():
    erro = classificar(Resposta(401, "Incorrect API key provided: sk-segredo-123"), "openai", chave="sk-segredo-123")
    assert "segredo" not in json.dumps(erro.dados())


# --- QUAL MODELO USAR ---
@pytest.mark.parametrize("provedor, nomes, melhor", [
    ("google", ["gemini-flash-latest", "gemini-3.6-flash", "gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-4-flash-preview", "gemini-3.1-pro-preview"], "gemini-3.8-flash"),
    ("google", ["gemini-3.1-pro-preview"], "gemini-3.1-pro-preview"),
    ("openai", ["gpt-6.1-terra", "gpt-6-luna", "gpt-4o-mini"], "gpt-6-luna"),
    ("claude", ["claude-haiku-5-5", "claude-sonnet-4-5-20250929", "claude-sonnet-5-6", "claude-opus-5-6"], "claude-sonnet-5-6"),
    ("groq", ["qwen/qwen3.8-27b", "openai/gpt-oss-120b"], "openai/gpt-oss-120b"),
    ("deepseek", ["deepseek-v4-pro", "deepseek-flash"], "deepseek-flash"),
    ("xai", ["grok-4", "grok-4.7", "grok-code-fast-1"], "grok-4.7"),
    ("meta", ["muse-wonder-1.0", "muse-spark-1.3", "muse-ember-1.0", "muse-ember-1.1"], "muse-ember-1.1"),
    ("custom", ["meu-modelo", "outro"], "meu-modelo"),
    ("deepseek", ["deepseek-v4-flash", "deepseek-v4-pro"], "deepseek-v4-pro"),  # o primeiro já saiu do ar
    ("google", [], None),
])
def test_modelo_recomendado(provedor, nomes, melhor):
    assert modelo_recomendado(provedor, nomes) == melhor


def test_endereco_digitado_do_openrouter_nao_vira_modelo_do_google():
    achado = gerente.get_model("api:openrouter:google/gemini-3.6-flash")
    assert (achado["provider"], achado["model_id"]) == ("openrouter", "google/gemini-3.6-flash")
    assert gerente.get_model("gpt-oss:20b") is None  # nome do Ollama


def test_colar_chave_devolve_modelos_ou_o_motivo(monkeypatch):
    def listar(provedor, chave, conferir):
        assert (chave, conferir) == ("chave", True)
        if provedor == "groq":
            raise AtomErro("chave_recusada", "groq")
        return [api_client._modelo("google", n) for n in ("gemini-3.6-flash", "gemini-3.8-flash")]

    monkeypatch.setattr(gerente, "list_provider_models", listar)
    cliente = TestClient(app)
    certo = cliente.post("/api/models/list", json={"provider": "google", "session_key": "chave", "check": True}).json()
    assert certo["success"] and certo["recommended"] == "api:google:gemini-3.8-flash" and len(certo["models"]) == 2
    errado = cliente.post("/api/models/list", json={"provider": "groq", "session_key": "chave", "check": True}).json()
    assert errado["success"] is False and errado["code"] == "chave_recusada" and errado["models"] == []


def test_chave_do_google_nunca_vai_no_endereco(monkeypatch):
    vistos = []

    class Corpo:
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def read(self): return b'{"models": [{"name": "models/gemini-3.8-flash", "supportedGenerationMethods": ["generateContent"]}]}'

    def abrir(req, timeout=0):
        vistos.append(req)
        return Corpo()

    monkeypatch.setattr(api_client.urllib.request, "urlopen", abrir)
    monkeypatch.setattr(api_client, "_gemini_da_chave", lambda c: (_ for _ in ()).throw(ImportError()))
    assert [m["model_id"] for m in gerente.list_provider_models("google", "segredo")] == ["gemini-3.8-flash"]
    assert "segredo" not in vistos[0].full_url and vistos[0].headers["X-goog-api-key"] == "segredo"
    assert TestClient(app).get("/api/models/google", params={"session_key": "x"}).status_code == 404


# --- CADASTRAR E EXCLUIR ---
def test_cadastrar_e_excluir_modelo_no_pc(monkeypatch):
    monkeypatch.setattr(server, "is_cloud_environment", lambda: False)
    cliente = TestClient(app)
    novo = cliente.post("/api/models/api", json={"name": "", "provider": "groq", "model_id": "openai/gpt-oss-120b"}).json()
    assert novo["success"] and novo["model"]["id"] == "api:groq:openai/gpt-oss-120b"
    meu = next(m for m in cliente.get("/api/models").json()["api_models"] if m.get("mine"))
    assert meu["name"] == "openai/gpt-oss-120b"
    assert cliente.delete(f"/api/models/api/{novo['model']['id']}").json() == {"success": True}
    assert cliente.delete(f"/api/models/api/{novo['model']['id']}").status_code == 404


def test_servidor_da_pessoa_atende_no_endereco_cadastrado_e_sem_chave(monkeypatch):
    monkeypatch.setattr(api_client, "is_cloud_environment", lambda: False)
    pedidos = []
    monkeypatch.setattr(api_client, "_pedir_json", lambda url, cabecalhos: pedidos.append((url, cabecalhos)) or {"data": [{"id": "qwen3"}]})
    gerente.list_provider_models("custom")
    assert gerente.add_model({"provider": "custom", "model_id": "qwen3", "base_url": "http://127.0.0.1:1234/v1"})["success"]
    assert [m["model_id"] for m in gerente.list_provider_models("custom")] == ["qwen3"]
    gerente.list_provider_models("custom", "minha")
    assert [url for url, _ in pedidos] == ["http://localhost:8080/v1/models"] + ["http://127.0.0.1:1234/v1/models"] * 2
    assert [c["Authorization"] for _, c in pedidos] == ["Bearer sem-chave", "Bearer sem-chave", "Bearer minha"]


def test_no_site_o_servidor_da_pessoa_continua_fora(monkeypatch):
    monkeypatch.setattr(api_client, "is_cloud_environment", lambda: True)
    for chave, codigo in ((None, "sem_chave"), ("minha", "so_no_pc")):
        with pytest.raises(AtomErro) as e:
            gerente.list_provider_models("custom", chave)
        assert e.value.codigo == codigo


def test_no_site_diz_por_que_nao_cadastra(monkeypatch):
    monkeypatch.setattr(server, "is_cloud_environment", lambda: True)
    res = TestClient(app).post("/api/models/api", json={"name": "a", "provider": "groq", "model_id": "b"})
    assert res.status_code == 403 and "instalado no PC" in res.json()["detail"]


# --- RESPOSTA ---
def eventos(cliente, **extra):
    corpo = {"messages": [{"role": "user", "content": "oi"}], "model": "api:google:gemini-velho", "session_key": "x", **extra}
    res = cliente.post("/api/chat/stream", json=corpo)
    return [json.loads(linha[6:]) for linha in res.text.splitlines() if linha.startswith("data: ")]


@pytest.fixture
def google(monkeypatch):
    """Google de mentira: `respostas` diz o que cada modelo faz."""
    estado = {"respostas": {}, "temperaturas": []}

    def falar(modelo, mensagens, imagem, chave, temperatura, sistema):
        estado["temperaturas"].append(temperatura)
        for pedaco in estado["respostas"][modelo]:
            if isinstance(pedaco, Exception):
                raise pedaco
            yield pedaco

    monkeypatch.setattr(gerente, "_gemini_pela_biblioteca", falar)
    monkeypatch.setattr(gerente, "list_provider_models",
                        lambda provedor, chave=None, check=False: [api_client._modelo("google", n) for n in ("gemini-velho", "gemini-3.8-flash")])
    return estado


def test_modelo_desligado_troca_e_avisa(google):
    google["respostas"] = {"gemini-velho": [Resposta(404, "is not found for API version")], "gemini-3.8-flash": ["Oi", "!"]}
    lista = eventos(TestClient(app))
    aviso = next(e for e in lista if e["type"] == "model_changed")
    assert (aviso["from"], aviso["to"]) == ("gemini-velho", "gemini-3.8-flash")
    assert "".join(e["content"] for e in lista if e["type"] == "token") == "Oi!"


@pytest.mark.parametrize("erro, codigo", [(Resposta(429, "PerDay"), "limite"), (Resposta(400, "API key not valid"), "chave_recusada")])
def test_outros_erros_nao_trocam_de_modelo_nem_viram_texto(google, erro, codigo):
    google["respostas"] = {"gemini-velho": [erro]}
    lista = eventos(TestClient(app))
    assert lista[-1]["type"] == "error" and lista[-1]["code"] == codigo and lista[-1]["model"] == "gemini-velho"
    assert not any(e["type"] in ("token", "model_changed") for e in lista)


def test_resposta_vazia_avisa(google):
    google["respostas"] = {"gemini-velho": []}
    assert eventos(TestClient(app))[-1]["code"] == "vazio"


def test_sem_chave_avisa(monkeypatch):
    for nome in ("GEMINI_API_KEY", "GOOGLE_API_KEY"):
        monkeypatch.delenv(nome, raising=False)
    assert eventos(TestClient(app), session_key=None)[-1]["code"] == "sem_chave"


@pytest.mark.parametrize("enviada, usada", [(0, 0), (None, 0.7), (1.2, 1.2)])
def test_criatividade_zero_e_zero(google, enviada, usada):
    google["respostas"] = {"gemini-velho": ["ok"]}
    eventos(TestClient(app), temperature=enviada)
    assert google["temperaturas"] == [usada]


def test_atom_atende_outras_telas_enquanto_a_ia_pensa(google):
    """A IA leva 0,6 s para responder; nesse tempo o servidor continua andando."""
    def devagar():
        time.sleep(0.6)
        yield "ok"

    google["respostas"] = {"gemini-velho": devagar()}

    async def conferir():
        async def responder():
            pedido = {"messages": [{"role": "user", "content": "oi"}], "model": "api:google:gemini-velho", "session_key": "x"}
            return [e async for e in atom_core.atom_brain.process_conversation_stream(**pedido)]

        tarefa = asyncio.create_task(responder())
        voltas = 0
        while not tarefa.done():
            await asyncio.sleep(0.01)
            voltas += 1
        return voltas, tarefa.result()

    voltas, lista = asyncio.run(conferir())
    assert voltas > 20 and lista[-1]["full_content"] == "ok"


def test_arquivo_pronto_avisa_uma_vez(google, monkeypatch, tmp_path):
    from backend.tools import markdown_tool
    monkeypatch.setattr(markdown_tool, "RESEARCHES_DIR", tmp_path)
    monkeypatch.setattr(atom_core, "search_web", lambda *a, **k: {"success": True, "query": "sono", "results": []})
    google["respostas"] = {"gemini-velho": ["## Sono\nDurma bem."]}
    lista = eventos(TestClient(app), messages=[{"role": "user", "content": "crie um resumo sobre sono"}])
    prontos = [e for e in lista if e["type"] in ("report_created", "file_created")]
    assert len(prontos) == 1
    assert "Metadado" not in prontos[0]["content"] and "📋" not in prontos[0]["content"]


# --- LIMITE DA CHAVE DO SITE ---
def test_sem_configurar_nada_nao_ha_limite(google, monkeypatch):
    """O limite só liga com ATOM_RATE_LIMIT_PER_HOUR (docs/todo.md)."""
    google["respostas"] = {"gemini-velho": ["ok"]}
    monkeypatch.setenv("GEMINI_API_KEY", "chave-do-dono")
    monkeypatch.setattr(server, "is_cloud_environment", lambda: True)
    cliente = TestClient(app)
    assert cliente.get("/api/models").json()["limite_por_hora"] == 0
    assert [eventos(cliente, session_key=None)[-1]["type"] for _ in range(25)] == ["stream_end"] * 25


def test_visitante_sem_chave_tem_limite_por_hora(google, monkeypatch):
    google["respostas"] = {"gemini-velho": ["ok"]}
    monkeypatch.setenv("GEMINI_API_KEY", "chave-do-dono")
    monkeypatch.setattr(server, "is_cloud_environment", lambda: True)
    monkeypatch.setattr(server, "RATE_LIMIT_PER_HOUR", 2)
    monkeypatch.setattr(server, "_usage", server.defaultdict(server.deque))
    cliente = TestClient(app)
    assert [eventos(cliente, session_key=None)[-1]["type"] for _ in range(2)] == ["stream_end"] * 2
    ultimo = eventos(cliente, session_key=None)[-1]
    assert ultimo["code"] == "limite_do_site" and 1 <= ultimo["minutes"] <= 61
    assert eventos(cliente, session_key="minha")[-1]["type"] == "stream_end"  # com chave própria não tem limite


# --- OLLAMA ---
def test_baixar_modelo_do_ollama_aguenta_passo_sem_tamanho(monkeypatch):
    class Cliente:
        async def pull(self, nome, stream):
            async def passos():
                yield {"status": "pulling manifest", "completed": None, "total": None}
                yield {"status": "pulling abc", "completed": 50, "total": 200}
                yield {"status": "success", "completed": None, "total": None}
            return passos()

    monkeypatch.setattr(ollama_client.ollama_manager, "async_client", Cliente())

    async def baixar():
        return [p async for p in ollama_client.ollama_manager.pull_model_stream("gemma")]

    passos = asyncio.run(baixar())
    assert [p["percent"] for p in passos] == [0, 25.0, 0] and passos[-1]["done"] is True


class OllamaDeMentira:
    def __init__(self, **dados):
        self.dados, self.perguntas, self.mensagens = dados, 0, None

    async def show(self, modelo):
        self.perguntas += 1
        if "erro" in self.dados:
            raise self.dados["erro"]
        return self.dados

    async def chat(self, model, messages, **_):
        self.mensagens = messages

        async def falar():
            yield {"message": {"content": "ok"}}
        return falar()


@pytest.mark.parametrize("dados, ve", [
    ({"capabilities": ["completion", "vision"]}, True), ({"capabilities": ["completion"]}, False),
    ({"details": {"families": ["llama", "clip"]}}, True), ({"details": {"families": ["llama"]}}, False),
    ({"erro": ConnectionError("fechado")}, None),
])
def test_tela_so_vai_para_o_modelo_do_ollama_que_enxerga(monkeypatch, dados, ve):
    cliente = OllamaDeMentira(**dados)
    monkeypatch.setattr(ollama_client.ollama_manager, "async_client", cliente)
    monkeypatch.setattr(ollama_client.ollama_manager, "_veem", {})
    pedido = {"model": "gemma4", "image_base64": "data:image/jpeg;base64,QUJD"}
    lista = eventos(TestClient(app), **pedido)
    eventos(TestClient(app), **pedido)
    rotulos = [e["label"] for e in lista if e["type"] == "tool_start"]
    ultima = cliente.mensagens[-1]
    assert cliente.perguntas == (2 if ve is None else 1)  # sem resposta, pergunta de novo
    assert ultima.get("images") == (["QUJD"] if ve else None)
    assert rotulos == {True: ["Olhando a sua tela"], False: ["Este modelo não vê a tela. Respondo só ao texto"], None: []}[ve]
    assert ("A TELA NÃO CHEGOU" in ultima["content"]) is (ve is False)


@pytest.mark.parametrize("modelo, ve", [("nvidia/nemotron-3.5-lightning-30b-a3b", False), ("qwen/qwen3-vl", True)])
def test_nvidia_que_so_le_texto_nao_diz_que_viu_a_tela(monkeypatch, modelo, ve):
    recebido = {}

    async def responder(**pedido):
        recebido.update(pedido)
        yield "ok"

    monkeypatch.setattr(gerente, "chat_stream", responder)
    # Com uma busca junto, o aviso da tela não pode se perder
    monkeypatch.setattr(atom_core, "deep_search", lambda *a, **k: {"success": True, "results": []})
    lista = eventos(TestClient(app), model=f"api:nvidia:{modelo}", image_base64="QUJD",
                    messages=[{"role": "user", "content": "pesquise na internet sobre átomos"}])
    assert any(e.get("label") == "Olhando a sua tela" for e in lista) is ve
    assert bool(recebido["image_base64"]) is ve
    assert ("A TELA NÃO CHEGOU" in recebido["messages"][-1]["content"]) is not ve


# --- ARQUIVOS ---
def test_lista_de_arquivos_nao_mostra_o_leia_me(monkeypatch, tmp_path):
    from backend.tools import markdown_tool, system_tool
    monkeypatch.setattr(markdown_tool, "RESEARCHES_DIR", tmp_path)
    monkeypatch.setattr(system_tool, "is_cloud_environment", lambda: False)
    (tmp_path / "README.md").write_text("# Central")
    markdown_tool.save_research_markdown('Sono "bom"', "Durma cedo.")
    itens = markdown_tool.list_researches()
    assert [i["title"] for i in itens] == ['Sono "bom"']
