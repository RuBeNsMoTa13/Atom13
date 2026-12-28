import json
import os
import re
import datetime
from pathlib import Path
from typing import List, Dict, Any, Optional

BASE_DIR = Path(__file__).resolve().parent.parent.parent
RESEARCHES_DIR = BASE_DIR / "researches"
# Na Vercel o código fica em pasta somente leitura: os dossiês vão para /tmp.
if os.environ.get("VERCEL") or not os.access(BASE_DIR, os.W_OK):
    RESEARCHES_DIR = Path(os.environ.get("ATOM_RESEARCHES_DIR", "/tmp/atom-researches"))
try:
    RESEARCHES_DIR.mkdir(parents=True, exist_ok=True)
except OSError:
    pass

def sanitize_filename(name: str) -> str:
    """Sanitiza string para uso seguro como nome de arquivo."""
    name = re.sub(r'[\\/*?:"<>|]', "", name)
    name = re.sub(r'\s+', '_', name.strip())
    return name[:60] or "pesquisa"


def get_research_file_path(filename: str) -> Optional[Path]:
    """
    Resolve com segurança o caminho de um relatório dentro de /researches.
    Bloqueia path traversal (../), caminhos absolutos e extensões diferentes de .md.
    Retorna None se o arquivo não existir ou for inválido.
    """
    if not filename or not isinstance(filename, str):
        return None
    name = Path(filename).name  # descarta qualquer componente de diretório
    if name != filename or not name.lower().endswith(".md"):
        return None
    candidate = (RESEARCHES_DIR / name).resolve()
    try:
        candidate.relative_to(RESEARCHES_DIR.resolve())
    except ValueError:
        return None
    if not candidate.is_file():
        return None
    return candidate

def save_research_markdown(title: str, content: str, query: str = "", tags: Optional[List[str]] = None) -> Dict[str, Any]:
    """
    Cria um arquivo Markdown: os dados técnicos ficam no cabeçalho, que a tela do Atom não mostra
    e o Obsidian entende como propriedades. O texto começa direto no título.
    """
    now = datetime.datetime.now()
    filename = f"{now.strftime('%Y-%m-%d_%H-%M-%S')}_{sanitize_filename(title)}.md"
    file_path = RESEARCHES_DIR / filename

    def entre_aspas(texto: str) -> str:
        return json.dumps(texto, ensure_ascii=False)

    cabecalho = [
        "---",
        f"title: {entre_aspas(title)}",
        f"date: {entre_aspas(now.strftime('%d/%m/%Y %H:%M:%S'))}",
        *([f"query: {entre_aspas(query)}"] if query else []),
        f"tags: [{', '.join(tags or ['Pesquisa Geral', 'Atom'])}]",
        "---",
    ]
    texto = (content or "").strip()
    if not texto.startswith("# "):
        texto = f"# {title}\n\n{texto}"
    markdown_document = "\n".join(cabecalho) + f"\n\n{texto}\n"

    with open(file_path, "w", encoding="utf-8") as f:
        f.write(markdown_document)

    return {
        "success": True,
        "filename": filename,
        "path": str(file_path),
        "title": title,
        "size": len(markdown_document),
        "created_at": now.isoformat(),
        "download_url": f"/api/researches/{filename}/download",
        # Conteúdo junto: o navegador consegue baixar mesmo se o servidor for outro
        "content": markdown_document
    }

def list_researches() -> List[Dict[str, Any]]:
    """
    Lista todos os relatórios e resumos Markdown existentes na pasta de pesquisas.
    """
    items = []
    if not RESEARCHES_DIR.exists():
        return items
    # Online, a pasta é compartilhada entre visitantes: não lista dossiês de outras pessoas.
    from .system_tool import is_cloud_environment
    if is_cloud_environment():
        return items

    for path in sorted(RESEARCHES_DIR.glob("*.md"), key=os.path.getmtime, reverse=True):
        if path.name.lower() == "readme.md":
            continue
        stat = path.stat()
        try:
            texto = path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            texto = ""
        titulo = re.search(r"^# (.+)$", texto, re.MULTILINE)

        items.append({
            "filename": path.name,
            "title": titulo.group(1).strip() if titulo else path.stem,
            "preview": texto[:1500],  # a tela tira os dados técnicos e mostra o começo do texto
            "size": stat.st_size,
            "modified": datetime.datetime.fromtimestamp(stat.st_mtime).strftime("%d/%m/%Y %H:%M:%S"),
            "path": str(path)
        })
    return items

def read_research(filename: str) -> Optional[Dict[str, Any]]:
    """
    Lê o conteúdo de um arquivo Markdown específico (com resolução segura de caminho).
    """
    file_path = get_research_file_path(filename)
    if not file_path:
        return None

    try:
        with open(file_path, "r", encoding="utf-8") as f:
            content = f.read()
        return {
            "success": True,
            "filename": filename,
            "content": content,
            "path": str(file_path),
            "download_url": f"/api/researches/{filename}/download"
        }
    except Exception as e:
        return {
            "success": False,
            "filename": filename,
            "error": str(e)
        }

def open_research_file(filename: Optional[str] = None) -> Dict[str, Any]:
    """
    Abre o arquivo Markdown ou a pasta de pesquisas.
    - Local (Windows): abre no Explorer / visualizador padrão.
    - Nuvem: não há desktop no container; orienta o download HTTP do relatório.
    """
    from .system_tool import is_cloud_environment

    if filename:
        target = get_research_file_path(filename)
        if not target:
            return {"success": False, "error": "Arquivo não encontrado ou nome inválido"}
    else:
        target = RESEARCHES_DIR

    if is_cloud_environment() or not hasattr(os, "startfile"):
        if filename:
            return {
                "success": True,
                "cloud": True,
                "action": "download",
                "download_url": f"/api/researches/{filename}/download",
                "message": "Use o botão Baixar para salvar o arquivo."
            }
        return {
            "success": False,
            "cloud": True,
            "error": "A pasta só abre no Atom instalado no PC. Aqui, use o botão Baixar de cada arquivo."
        }

    try:
        os.startfile(str(target))
        return {"success": True, "opened": str(target)}
    except Exception as e:
        return {"success": False, "error": str(e)}
