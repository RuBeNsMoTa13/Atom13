import sys
import types
from unittest.mock import MagicMock
from fastapi.testclient import TestClient

from backend.server import app
from backend.tools import system_tool, markdown_tool


def test_get_active_window_cloud(monkeypatch):
    monkeypatch.setattr(system_tool, "is_cloud_environment", lambda: True)
    res = system_tool.get_active_window()
    assert res["success"] is False
    assert res["supported"] is False
    assert res["reason"] == "cloud"
    assert res["title"] == ""


def test_get_active_window_mocked_windows(monkeypatch):
    monkeypatch.setattr(system_tool, "is_cloud_environment", lambda: False)
    monkeypatch.setattr(system_tool.platform, "system", lambda: "Windows")

    fake_user32 = MagicMock()
    fake_user32.GetForegroundWindow.return_value = 12345
    fake_user32.GetWindowTextLengthW.return_value = 17

    def fill_window_text(hwnd, buf, size):
        buf.value = "VS Code - Atom13"
        return len(buf.value)

    def fill_pid(hwnd, pid_ptr):
        pid_ptr._obj.value = 4321
        return 1

    fake_user32.GetWindowTextW.side_effect = fill_window_text
    fake_user32.GetWindowThreadProcessId.side_effect = fill_pid

    fake_ctypes = MagicMock()
    fake_ctypes.windll = types.SimpleNamespace(user32=fake_user32)
    fake_ctypes.create_unicode_buffer = lambda n: types.SimpleNamespace(value="")
    fake_ctypes.byref = lambda obj: types.SimpleNamespace(_obj=obj)

    class FakeDword:
        def __init__(self, v=0):
            self.value = v

    fake_wintypes = types.SimpleNamespace(DWORD=FakeDword)

    fake_psutil = types.SimpleNamespace(
        Process=lambda pid: types.SimpleNamespace(name=lambda: "Code.exe")
    )

    monkeypatch.setitem(sys.modules, "ctypes", fake_ctypes)
    monkeypatch.setitem(sys.modules, "ctypes.wintypes", fake_wintypes)
    monkeypatch.setitem(sys.modules, "psutil", fake_psutil)
    # garantir acesso ao atributo wintypes via fake_ctypes.wintypes se importado
    fake_ctypes.wintypes = fake_wintypes

    res = system_tool.get_active_window()
    assert res["success"] is True
    assert res["supported"] is True
    assert res["title"] == "VS Code - Atom13"
    assert res["process"] == "Code.exe"
    assert res["pid"] == 4321


def test_focus_active_window_endpoint():
    client = TestClient(app)
    resp = client.get("/api/focus/active-window")
    assert resp.status_code == 200
    data = resp.json()
    assert "supported" in data
    assert "title" in data


def test_focus_report_endpoint(monkeypatch, tmp_path):
    monkeypatch.setattr(markdown_tool, "RESEARCHES_DIR", tmp_path)
    client = TestClient(app)
    resp = client.post(
        "/api/focus/report",
        json={
            "title": "Sessão de Foco Teste",
            "content": "## Resumo\nEstudo com 95% de foco.",
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["success"] is True
    assert data["filename"].endswith(".md")
    assert "Sessão de Foco Teste" in data["content"]
    saved = markdown_tool.get_research_file_path(data["filename"])
    assert saved is not None
    assert saved.is_file()
