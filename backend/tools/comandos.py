"""
Comandos no PC: o que conta como pedido de comando e a confirmação antes de rodar.

Sem o Modo autônomo, nenhum comando roda sozinho. O servidor guarda o comando exato que
propôs e só ele pode ser confirmado na tela, uma vez, por alguns minutos.
"""
import re
import secrets
import threading
import time
from typing import Any, Dict, Optional, Tuple

from . import system_tool

GENTILEZA = (r"(?:(?:ei|oi|ok|atom|agora|por favor|pode|poderia|consegue|voc[êe]|me|quero que|preciso que|"
             r"pra mim|para mim|a[ií])[\s,]+)*")
PEDIDO = re.compile(rf"^{GENTILEZA}(?:execut(?:e|a|ar)|rod(?:e|a|ar))\b[\s:]*(.+)$", re.IGNORECASE)
DIRETO = re.compile(rf"^{GENTILEZA}(?:comando|powershell|cmd|terminal|prompt de comando)\s*:\s*(.+)$", re.IGNORECASE)
TERMINAL = r"(?:powershell|cmd|terminal|prompt(?: de comando)?)"
NO_PC = re.compile(r"^no (?:meu )?(?:pc|computador|windows|sistema)[\s:,]+", re.IGNORECASE)
FALOU_ANTES = re.compile(rf"^(?:(?:o |esse |este |um )?comando|(?:no )?{TERMINAL})\b[\s:\-]*", re.IGNORECASE)
FALOU_DEPOIS = re.compile(rf"\s+(?:no|pelo) {TERMINAL}$", re.IGNORECASE)
SOBRA_NO_FIM = re.compile(r"(?:[\s,]+(?:por favor|no (?:meu )?(?:pc|computador|windows))|(?<=\w)[.!?]+)+$", re.IGNORECASE)
CONHECIDO = re.compile(
    r"^(?:(?:ipconfig|ping|dir|ls|cd|echo|python3?|py|pip|node|npm|npx|git|whoami|hostname|systeminfo|tasklist|taskkill|"
    r"netstat|tracert|nslookup|shutdown|del|rmdir|mkdir|copy|xcopy|robocopy|move|ren|type|cls|ver|winget|choco|docker|"
    r"powershell|pwsh|cmd|wsl|curl|sfc|chkdsk|date|where|ollama|ps|pwd|uname|uptime|df|free)(?:\.exe)?(?=\s|$)|"
    r"(?:get|set|new|remove|start|stop|restart|test|write|select|clear|copy|move|rename)-[a-z]+|"
    r"\S+\.(?:exe|bat|cmd|ps1|py)(?=\s|$)|[a-z]:\\|\.[\\/])", re.IGNORECASE)
PALAVRA_COMUM = re.compile(r"^(?:de|da|do|das|dos|para|pra|que|com|em|um|uma|o|a|os|as|meu|minha|esse|essa|este|esta|isso)\b",
                           re.IGNORECASE)
MAX_COMANDO = 300


def comando_pedido(mensagem: str) -> Optional[str]:
    """O comando que a pessoa pediu para rodar, ou None. "Execute minha rotina de estudos" não é
    comando: é preciso falar em comando ou terminal, usar crases ou começar por um programa conhecido."""
    msg = (mensagem or "").strip()
    if "\n" in msg:
        return None
    direto = DIRETO.match(msg)
    pedido = direto or PEDIDO.match(msg)
    if not pedido:
        return None
    resto = pedido.group(1).strip()
    entre_crases = re.search(r"`([^`]+)`", resto)
    if entre_crases:
        cmd = entre_crases.group(1).strip()
    else:
        resto = SOBRA_NO_FIM.sub("", NO_PC.sub("", resto))
        cmd = FALOU_DEPOIS.sub("", FALOU_ANTES.sub("", resto))
        falou_em_comando = bool(direto) or cmd != resto
        cmd = cmd.strip().strip("'\"").strip()
        if not CONHECIDO.match(cmd) and (not falou_em_comando or PALAVRA_COMUM.match(cmd)):
            return None
    return cmd if cmd and len(cmd) <= MAX_COMANDO else None


class ComandosPendentes:
    """Comandos propostos que a pessoa ainda não confirmou. Cada um vale uma vez só."""
    VALIDADE = 300

    def __init__(self):
        self._itens: Dict[str, Tuple[str, float]] = {}
        self._trava = threading.Lock()

    def guardar(self, comando: str) -> str:
        agora, codigo = time.time(), secrets.token_urlsafe(16)
        with self._trava:
            self._itens = {k: v for k, v in self._itens.items() if v[1] > agora}
            self._itens[codigo] = (comando, agora + self.VALIDADE)
        return codigo

    def retirar(self, codigo: str) -> Optional[str]:
        with self._trava:
            comando, validade = self._itens.pop(codigo or "", (None, 0.0))
        return comando if validade > time.time() else None


pendentes = ComandosPendentes()


def rodar_ou_pedir(comando: str, autonomo: bool) -> Dict[str, Any]:
    """Com o Modo autônomo ligado, roda. Sem ele, guarda o comando e espera a pessoa confirmar na tela."""
    comando = (comando or "").strip()
    if not comando or autonomo or system_tool.is_cloud_environment():
        return system_tool.execute_os_command(comando, autonomous=autonomo)
    return {
        "success": False, "requires_confirmation": True, "confirm_id": pendentes.guardar(comando),
        "command": comando, "dangerous": system_tool.is_dangerous_command(comando),
        "error": "Esperando a pessoa confirmar o comando na tela.",
    }


def rodar_confirmado(codigo: str) -> Dict[str, Any]:
    """Roda o comando que a pessoa confirmou. Só aceita o que o próprio Atom propôs."""
    comando = pendentes.retirar(codigo)
    if not comando:
        return {"success": False, "error": "Esse pedido venceu. Peça o comando de novo."}
    return system_tool.execute_os_command(comando, autonomous=True)


def relato(res: Dict[str, Any]) -> str:
    """Conta ao modelo o que aconteceu de verdade, para ele não dizer que rodou o que não rodou."""
    cmd = res.get("command", "")
    if res.get("exit_code") is None:
        return (f"\n[O COMANDO NÃO FOI EXECUTADO]: `{cmd}`\nMotivo: {res.get('error', 'desconhecido')}\n"
                "Diga em uma frase que o comando não rodou e por quê. Não diga que foi feito.\n")
    onde = "NO SERVIDOR DO SITE, NÃO NO PC DA PESSOA" if system_tool.is_cloud_environment() else "NO PC DA PESSOA"
    return (f"\n[COMANDO EXECUTADO {onde}]: `{cmd}`\n"
            f"Código de saída: {res['exit_code']} (0 quer dizer que deu certo)\n"
            f"Saída:\n{(res.get('stdout') or '(sem saída)')[:6000]}\n"
            f"Erros:\n{(res.get('stderr') or '(nenhum)')[:2000]}\n")
