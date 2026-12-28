"""Os testes não usam as chaves nem mexem nos arquivos de quem tem o Atom instalado neste PC."""
import pytest

from backend.core import api_client


@pytest.fixture(autouse=True)
def longe_do_que_e_da_pessoa(monkeypatch, tmp_path):
    monkeypatch.setattr(api_client, "MEUS_MODELOS", tmp_path / "meus_modelos.json")
    monkeypatch.setattr(api_client, "ENV_FILE", tmp_path / ".env")
    monkeypatch.setenv("ATOM_PRECOS_ONLINE", "0")
    for servico in api_client.PROVIDER_DEFAULTS.values():
        monkeypatch.delenv(servico["env_var"], raising=False)
