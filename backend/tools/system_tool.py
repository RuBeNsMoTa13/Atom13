import subprocess
import os
import platform
import shlex
import shutil
import re
import time
import unicodedata
from functools import lru_cache
from pathlib import Path
from typing import Dict, Any, List, Optional


# ==========================================================================
# DETECÇÃO DE AMBIENTE HÍBRIDO (LOCAL WINDOWS x NUVEM)
# ==========================================================================

@lru_cache(maxsize=1)
def is_cloud_environment() -> bool:
    """
    Detecta se o A.T.O.M. está rodando em nuvem/container.
    Critérios: variável RENDER (Render.com), CONTAINER/DOCKER, ATOM_CLOUD=1
    ou qualquer sistema operacional que não seja Windows.
    ATOM_FORCE_LOCAL=1 força o modo local (útil para desenvolvimento).
    """
    if os.environ.get("ATOM_FORCE_LOCAL", "").strip() in ("1", "true", "yes"):
        return False
    if os.environ.get("ATOM_CLOUD", "").strip() in ("1", "true", "yes"):
        return True
    if os.environ.get("RENDER") or os.environ.get("CONTAINER") or os.environ.get("DOCKER"):
        return True
    if os.path.exists("/.dockerenv"):
        return True
    return platform.system() != "Windows"


def get_environment_info() -> Dict[str, Any]:
    """Resumo do ambiente de execução para o HUD e para o cérebro do A.T.O.M."""
    cloud = is_cloud_environment()
    return {
        "mode": "cloud" if cloud else "local",
        "is_cloud": cloud,
        "os": platform.system(),
        "platform": "Render" if os.environ.get("RENDER") else ("Container" if cloud else "Windows Desktop"),
    }

# Comandos de alta periculosidade que exigem confirmação explícita no modo seguro
DANGEROUS_PATTERNS = [
    # Formatar disco ("format d:", "format.com", "Format-Volume"). Ficam de fora "Get-Date -Format", "--format",
    # "'{0}'.Format(", "Format-Table" e afins, "npm run format" e arquivos como format.py, que só mexem com texto.
    r"(?<![-.])(?<!::)(?<!\brun )\bformat\b(?!-(?:table|list|wide|custom|hex)\b)(?!\.(?!(?:com|exe)\b)\w)",
    r"\bdel\s+/[sfq]",
    r"\brmdir\s+/[sq]",
    r"\bRemove-Item\b.*(-Recurse|-Force)",
    r"\bStop-Computer\b",
    r"\bRestart-Computer\b",
    r"\bshutdown\b",
    r"\bClear-Disk\b",
    r"\bdiskpart\b",
    r"\brm\s+-r[f]?",
    r"\bDrop-Database\b"
]

APP_SHORTCUTS = {
    "notepad": "notepad.exe",
    "bloco de notas": "notepad.exe",
    "calc": "calc.exe",
    "calculadora": "calc.exe",
    "explorer": "explorer.exe",
    "explorador": "explorer.exe",
    "gerenciador de tarefas": "taskmgr.exe",
    "taskmgr": "taskmgr.exe",
    "cmd": "cmd.exe",
    "powershell": "powershell.exe",
    "code": "code",
    "vscode": "code",
    "paint": "mspaint.exe",
    "edge": "msedge.exe",
    "chrome": "chrome.exe"
}

# Nome no Menu Iniciar, quando é diferente do que a pessoa fala
APP_MENU_NAMES = {"code": "visual studio code", "vscode": "visual studio code", "vs code": "visual studio code"}

# Equivalentes web usados no modo nuvem (o navegador do operador abre a aba)
CLOUD_WEB_EQUIVALENTS = {
    "calc": "https://www.google.com/search?q=calculadora",
    "calculadora": "https://www.google.com/search?q=calculadora",
    "notepad": "https://docs.new",
    "bloco de notas": "https://docs.new",
    "code": "https://vscode.dev",
    "vscode": "https://vscode.dev",
    "paint": "https://www.tldraw.com",
    "edge": "https://www.bing.com",
    "chrome": "https://www.google.com",
}

# Comandos somente-leitura permitidos dentro do container de nuvem
CLOUD_SAFE_COMMANDS = {
    "date", "get-date", "echo", "write-output", "whoami", "hostname", "uname",
    "pwd", "get-location", "ls", "dir", "get-childitem", "uptime", "df", "free",
    "python", "python3", "pip", "nproc", "get-process", "ps"
}
CLOUD_FORBIDDEN_TOKENS = re.compile(r"[;&|`$<>]|\.\.|\.env|/etc/|/proc/|\bsudo\b|\bcurl\b|\bwget\b", re.IGNORECASE)


def is_dangerous_command(command: str) -> bool:
    """Verifica se o comando contém padrões potencialmente destrutivos."""
    for pattern in DANGEROUS_PATTERNS:
        if re.search(pattern, command, re.IGNORECASE):
            return True
    return False


def is_cloud_safe_command(command: str) -> bool:
    """Allowlist restrita: apenas comandos de leitura sem encadeamento/redirecionamento."""
    if CLOUD_FORBIDDEN_TOKENS.search(command) or is_dangerous_command(command):
        return False
    first = command.strip().split()[0].lower() if command.strip() else ""
    if first not in CLOUD_SAFE_COMMANDS:
        return False
    # python/pip apenas para consultas de versão/listagem
    if first in ("python", "python3"):
        return command.strip().lower() in ("python --version", "python3 --version", "python -v")
    if first == "pip":
        return command.strip().lower() in ("pip list", "pip --version", "pip freeze")
    return True


# O PowerShell responde na tabela de acentos da janela que abriu o Atom, quase sempre a antiga: "maçã" chegava quebrada.
# Fica numa linha separada, para não aparecer na mensagem quando o comando da pessoa dá erro.
RESPONDER_EM_UTF8 = "try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}\n"
TABELA_ANTIGA = "oem" if os.name == "nt" else "cp850"  # "oem" é a tabela antiga deste Windows; no Brasil, a cp850


def _resolve_shell_command(command: str) -> Optional[List[str]]:
    """Retorna o comando para o shell disponível (PowerShell no Windows, pwsh ou sh no Linux)."""
    for exe in ("powershell.exe", "powershell", "pwsh"):
        if shutil.which(exe):
            return [exe, "-NoProfile", "-NonInteractive", "-Command", RESPONDER_EM_UTF8 + command]
    if shutil.which("sh"):
        # Sem shell interpretando o texto: separação segura dos argumentos
        try:
            return shlex.split(command)
        except ValueError:
            return None
    return None


def _ler_saida(dados: bytes) -> str:
    """Programa antigo pode ignorar o UTF-8. Linha por linha, porque um comando só pode misturar as duas tabelas."""
    linhas = []
    for linha in (dados or b"").splitlines():
        try:
            linhas.append(linha.decode("utf-8-sig"))
        except UnicodeDecodeError:
            linhas.append(linha.decode(TABELA_ANTIGA, errors="replace"))
    return "\n".join(linhas).strip()


def _simples(texto: str) -> str:
    """Sem acento, sem pontuação e em minúsculas, para comparar nomes de programas."""
    sem_acento = unicodedata.normalize("NFKD", texto or "").encode("ascii", "ignore").decode()
    return " ".join(re.findall(r"[a-z0-9]+", sem_acento.lower()))


def _atalho_do_menu_iniciar(nome: str) -> Optional[str]:
    """Atalho do Menu Iniciar com esse nome, o mais parecido primeiro."""
    procurado = _simples(nome)
    achados = []
    for variavel in ("APPDATA", "PROGRAMDATA"):
        raiz = os.environ.get(variavel)
        if not raiz or not procurado:
            continue
        for atalho in (Path(raiz) / "Microsoft" / "Windows" / "Start Menu" / "Programs").rglob("*.lnk"):
            titulo = _simples(atalho.stem)
            if re.search(r"\b(?:uninstall|desinstalar|remover)\b", titulo):
                continue
            if titulo == procurado:
                achados.append((0, len(titulo), str(atalho)))
            elif titulo.startswith(procurado + " "):
                achados.append((1, len(titulo), str(atalho)))
            elif set(procurado.split()) <= set(titulo.split()):
                achados.append((2, len(titulo), str(atalho)))
    return min(achados)[2] if achados else None


def _iniciar(alvo: str) -> bool:
    """Abre um programa pelo nome ou caminho, sem passar o texto por um terminal."""
    try:
        if hasattr(os, "startfile"):
            os.startfile(alvo)
            return True
        caminho = shutil.which(alvo)
        if not caminho:
            return False
        subprocess.Popen([caminho], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return True
    except OSError:
        return False


def open_application(app_name: str) -> Dict[str, Any]:
    """
    Abre um programa instalado ou um site.
    - Local (Windows): só programa conhecido, do Menu Iniciar ou do PATH, e endereço http(s).
      O nome nunca vira comando: "calc & del x" não abre nada.
    - Nuvem: devolve a intenção `client_action` para o navegador da pessoa abrir o link.
    """
    pedido = (app_name or "").strip()
    cleaned = pedido.lower()
    is_url = cleaned.startswith("http://") or cleaned.startswith("https://")

    # --- MODO NUVEM: nunca executa binários no container ---
    if is_cloud_environment():
        url = pedido if is_url else CLOUD_WEB_EQUIVALENTS.get(cleaned)
        if url:
            return {"success": True, "client_action": "open_url", "url": url, "message": f"O navegador vai abrir {url}"}
        return {
            "success": False,
            "cloud_blocked": True,
            "error": f"Só o Atom instalado no PC abre programas. '{pedido}' não abre pelo site."
        }

    # --- MODO LOCAL (WINDOWS) ---
    if is_url:
        if hasattr(os, "startfile") and _iniciar(pedido):
            return {"success": True, "message": f"Abri {pedido} no navegador."}
        return {"success": True, "client_action": "open_url", "url": pedido, "message": f"O navegador vai abrir {pedido}"}

    conhecido = APP_SHORTCUTS.get(cleaned)
    atalho = _atalho_do_menu_iniciar(APP_MENU_NAMES.get(cleaned, pedido))
    if conhecido and conhecido.endswith(".exe"):
        candidatos = [conhecido, atalho]
    else:
        no_path = shutil.which(conhecido or cleaned) if re.fullmatch(r"[\w.\-]+", conhecido or cleaned) else None
        candidatos = [atalho, no_path]
    if any(_iniciar(alvo) for alvo in candidatos if alvo):
        return {"success": True, "message": f"Abri {pedido} no PC."}
    return {"success": False, "error": f"Não achei o programa '{pedido}' neste PC."}


def execute_os_command(command: str, timeout: int = 15, autonomous: bool = False) -> Dict[str, Any]:
    """
    Executa comandos do sistema operacional de forma controlada.
    - Local (Windows): PowerShell. `autonomous` quer dizer que a pessoa confirmou este comando ou ligou o Modo autônomo.
    - Nuvem: sandbox com allowlist somente-leitura, mesmo no modo autônomo.
    """
    if not command or not command.strip():
        return {"success": False, "error": "Comando vazio"}

    command = command.strip()
    cloud = is_cloud_environment()

    # Proteção do container: allowlist estrita, independente do modo autônomo
    if cloud and not is_cloud_safe_command(command):
        return {
            "success": False,
            "blocked": True,
            "cloud_blocked": True,
            "command": command,
            "error": "Comandos só rodam no Atom instalado no PC."
        }

    # Checagem de segurança
    if not autonomous and is_dangerous_command(command):
        return {
            "success": False,
            "blocked": True,
            "requires_confirmation": True,
            "command": command,
            "error": "Esse comando pode apagar dados ou desligar o PC e precisa de confirmação."
        }

    argv = _resolve_shell_command(command)
    if not argv:
        return {
            "success": False,
            "command": command,
            "error": "Não achei o PowerShell neste computador."
        }

    start_time = time.time()
    try:
        # Executar com o shell disponível (PowerShell no Windows)
        process = subprocess.run(
            argv,
            capture_output=True,
            timeout=timeout,
            env={**os.environ, "PYTHONIOENCODING": "utf-8"}  # o Python que a pessoa rodar também responde em UTF-8
        )
        elapsed = round(time.time() - start_time, 2)
        
        stdout = _ler_saida(process.stdout)
        stderr = _ler_saida(process.stderr)
        
        return {
            "success": process.returncode == 0,
            "exit_code": process.returncode,
            "command": command,
            "stdout": stdout,
            "stderr": stderr,
            "elapsed_seconds": elapsed
        }
    except subprocess.TimeoutExpired:
        return {
            "success": False,
            "timeout": True,
            "command": command,
            "error": f"O comando passou de {timeout} segundos e foi interrompido."
        }
    except Exception as e:
        return {
            "success": False,
            "command": command,
            "error": f"O comando não abriu: {e}"
        }

_CURRENT_PROCESS = None
_CPU_COUNT = None

def _get_process():
    global _CURRENT_PROCESS, _CPU_COUNT
    try:
        import psutil
        if _CPU_COUNT is None:
            _CPU_COUNT = psutil.cpu_count() or 1
        if _CURRENT_PROCESS is None:
            _CURRENT_PROCESS = psutil.Process(os.getpid())
            _CURRENT_PROCESS.cpu_percent(interval=None)
    except Exception:
        pass
    return _CURRENT_PROCESS

def get_system_telemetry() -> Dict[str, Any]:
    """
    Coleta métricas em tempo real do A.T.O.M. (processo Python + Ollama)
    em relação aos recursos totais do computador ou container.
    """
    try:
        import psutil

        proc = _get_process()
        virtual_mem = psutil.virtual_memory()
        total_pc_ram_bytes = virtual_mem.total
        total_pc_ram_gb = round(total_pc_ram_bytes / (1024**3), 1)
        pc_ram_used_gb = round((total_pc_ram_bytes - virtual_mem.available) / (1024**3), 2)
        pc_cpu_total = round(psutil.cpu_percent(interval=None), 1)

        # 1. Medir consumo do processo Python do JARVIS e seus filhos
        jarvis_cpu_raw = 0.0
        jarvis_ram_bytes = 0
        if proc:
            try:
                jarvis_cpu_raw = proc.cpu_percent(interval=None)
                jarvis_ram_bytes = proc.memory_info().rss
                for child in proc.children(recursive=True):
                    try:
                        jarvis_cpu_raw += child.cpu_percent(interval=None)
                        jarvis_ram_bytes += child.memory_info().rss
                    except (psutil.NoSuchProcess, psutil.AccessDenied):
                        pass
            except Exception:
                pass

        # 2. Medir consumo do motor Ollama (caso esteja em execução)
        ollama_ram_bytes = 0
        ollama_running = False
        try:
            for p in psutil.process_iter(['name', 'memory_info']):
                try:
                    p_name = (p.info.get('name') or '').lower()
                    if 'ollama' in p_name:
                        ollama_running = True
                        mem_info = p.info.get('memory_info')
                        if mem_info:
                            ollama_ram_bytes += mem_info.rss
                except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
                    pass
        except Exception:
            pass

        # Valores consolidados do JARVIS
        total_jarvis_ram_bytes = jarvis_ram_bytes + ollama_ram_bytes
        total_jarvis_ram_mb = round(total_jarvis_ram_bytes / (1024**2), 1)
        jarvis_core_ram_mb = round(jarvis_ram_bytes / (1024**2), 1)
        ollama_ram_mb = round(ollama_ram_bytes / (1024**2), 1)

        # Percentual de uso em relação ao computador
        cores = _CPU_COUNT or 1
        jarvis_cpu_percent = round(jarvis_cpu_raw / cores, 1)
        jarvis_ram_percent = round((total_jarvis_ram_bytes / total_pc_ram_bytes) * 100, 2)

        # 3. Espaço em disco (projeto JARVIS e disco do computador)
        base_dir = Path(__file__).resolve().parent.parent.parent
        disk = psutil.disk_usage(str(base_dir.anchor or "/"))
        disk_free_gb = round(disk.free / (1024**3), 1)
        disk_total_gb = round(disk.total / (1024**3), 1)
        disk_percent = round(disk.percent, 1)

        # Cálculo leve do diretório do projeto (apenas primeiro nível e arquivos essenciais)
        project_bytes = 0
        try:
            for root, dirs, files in os.walk(base_dir):
                dirs[:] = [d for d in dirs if d not in ('.git', '__pycache__', 'node_modules', '.venv', 'venv')]
                for f in files:
                    try:
                        project_bytes += os.path.getsize(os.path.join(root, f))
                    except Exception:
                        pass
        except Exception:
            pass
        project_mb = round(project_bytes / (1024**2), 1)

        return {
            "success": True,
            "environment": get_environment_info(),
            # Métricas específicas do A.T.O.M. (chaves jarvis_* mantidas por compatibilidade)
            "jarvis_cpu_percent": jarvis_cpu_percent,
            "jarvis_cpu_raw": round(jarvis_cpu_raw, 1),
            "jarvis_ram_mb": total_jarvis_ram_mb,
            "jarvis_core_ram_mb": jarvis_core_ram_mb,
            "ollama_ram_mb": ollama_ram_mb,
            "jarvis_ram_percent": jarvis_ram_percent,
            "project_mb": project_mb,
            "ollama_running": ollama_running,

            # Métricas do Computador como referência
            "pc_cpu_total": pc_cpu_total,
            "pc_ram_total_gb": total_pc_ram_gb,
            "pc_ram_used_gb": pc_ram_used_gb,
            "pc_ram_percent": virtual_mem.percent,
            "disk_free_gb": disk_free_gb,
            "disk_total_gb": disk_total_gb,
            "disk_percent": disk_percent,

            # Compatibilidade legada
            "cpu_percent": jarvis_cpu_percent,
            "ram_percent": jarvis_ram_percent,
            "ram_used_gb": round(total_jarvis_ram_bytes / (1024**3), 2),
            "ram_total_gb": total_pc_ram_gb
        }
    except Exception as e:
        return {
            "success": False,
            "error": str(e)
        }


def get_active_window() -> Dict[str, Any]:
    """
    Retorna título e processo da janela em foco no Windows local.
    Em ambiente nuvem ou sistemas não-Windows retorna supported=False sem erro.
    """
    if is_cloud_environment():
        return {
            "success": False,
            "supported": False,
            "reason": "cloud",
            "title": "",
            "process": "",
            "pid": None,
        }

    if platform.system() != "Windows":
        return {
            "success": False,
            "supported": False,
            "reason": "unsupported_os",
            "title": "",
            "process": "",
            "pid": None,
        }

    try:
        import ctypes
        from ctypes import wintypes

        user32 = ctypes.windll.user32
        hwnd = user32.GetForegroundWindow()
        if not hwnd:
            return {
                "success": True,
                "supported": True,
                "title": "",
                "process": "",
                "pid": None,
            }

        length = user32.GetWindowTextLengthW(hwnd)
        title = ""
        if length > 0:
            buf = ctypes.create_unicode_buffer(length + 1)
            user32.GetWindowTextW(hwnd, buf, length + 1)
            title = buf.value

        pid_val = wintypes.DWORD(0)
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid_val))
        pid = int(pid_val.value) if pid_val.value else None

        proc_name = ""
        if pid:
            try:
                import psutil
                proc_name = psutil.Process(pid).name() or ""
            except Exception:
                proc_name = ""

        return {
            "success": True,
            "supported": True,
            "title": title,
            "process": proc_name,
            "pid": pid,
        }
    except Exception as e:
        return {
            "success": False,
            "supported": False,
            "reason": f"error: {e}",
            "title": "",
            "process": "",
            "pid": None,
        }

