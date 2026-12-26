"""
Meu vault: cada pessoa entra com o próprio GitHub e o Atom lê (só lê) as notas
Obsidian do repositório que ela escolheu.

Não há banco de dados. O acesso fica criptografado num cookie HttpOnly no aparelho
da pessoa; o servidor não guarda token nem nota. O GitHub App só tem permissão de
leitura e só enxerga os repositórios que a pessoa marcou ao instalar. Dentro do vault,
o servidor só entrega notas das pastas que ela liberou.
"""
import base64
import hashlib
import json
import logging
import os
import re
import secrets
import time
from typing import Any, Dict, List, Optional
from urllib.parse import quote, urlencode, urlsplit

import httpx
from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse
from pydantic import BaseModel

logger = logging.getLogger("atom.vault")
# O httpx anota cada endereço pedido, e nele iria o nome das notas da pessoa
logging.getLogger("httpx").setLevel(logging.WARNING)
router = APIRouter(prefix="/api/vault")

GITHUB = "https://github.com"
API = "https://api.github.com"
COOKIE = "atom_vault"
STATE_COOKIE = "atom_vault_state"
COOKIE_DAYS = 180
STATE_TTL = 600
MAX_NOTE_BYTES = 1_000_000
MAX_FOLDERS_CHARS = 1500  # a lista mora no cookie, que cabe em 4 KB
REPO_RE = re.compile(r"^[A-Za-z0-9-]{1,39}/[A-Za-z0-9._-]{1,100}$")
NO_STORE = {"Cache-Control": "no-store, private", "Vary": "Cookie"}


def _client_id() -> str:
    return os.environ.get("GITHUB_APP_CLIENT_ID", "").strip()


def _client_secret() -> str:
    return os.environ.get("GITHUB_APP_CLIENT_SECRET", "").strip()


def _install_url() -> str:
    slug = os.environ.get("GITHUB_APP_SLUG", "").strip() or "atom-vault-mota"
    return f"{GITHUB}/apps/{quote(slug, safe='')}/installations/new"


def is_configured() -> bool:
    return bool(_client_id() and _client_secret())


# --- COOKIE CRIPTOGRAFADO ---
def _fernet() -> Fernet:
    digest = hashlib.sha256(b"atom-vault-cookie-v1:" + _client_secret().encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def _seal(data: Dict[str, Any]) -> str:
    return _fernet().encrypt(json.dumps(data, separators=(",", ":")).encode()).decode()


def _unseal(value: Optional[str], ttl: Optional[int] = None) -> Optional[Dict[str, Any]]:
    if not value or not is_configured():
        return None
    try:
        return json.loads(_fernet().decrypt(value.encode(), ttl=ttl))
    except (InvalidToken, ValueError):
        return None


def _is_https(request: Request) -> bool:
    proto = request.headers.get("x-forwarded-proto", request.url.scheme)
    return proto.split(",")[0].strip() == "https"


def _set_cookie(response, request: Request, name: str, data: Dict[str, Any], max_age: int):
    response.set_cookie(name, _seal(data), max_age=max_age, httponly=True,
                        secure=_is_https(request), samesite="lax", path="/api/vault")


def _drop_cookie(response, name: str):
    response.delete_cookie(name, path="/api/vault")


# --- PROTEÇÕES ---
def _same_site(request: Request):
    """A portaria (seguranca.py) já recusa outros sites; aqui o vault confere de novo antes de mostrar notas."""
    if request.headers.get("sec-fetch-site", "same-origin") not in ("same-origin", "none"):
        raise HTTPException(403, "Pedido de outro site recusado.")
    origin = request.headers.get("origin")
    if origin and urlsplit(origin).netloc != request.headers.get("host"):
        raise HTTPException(403, "Pedido de outro site recusado.")


def _session(request: Request, need_repo: bool = False) -> Dict[str, Any]:
    _same_site(request)
    session = _unseal(request.cookies.get(COOKIE))
    if not session:
        raise HTTPException(401, "Conecte seu GitHub primeiro.")
    if session.get("exp") and session["exp"] < time.time() + 30:
        raise HTTPException(401, "expirado")
    if need_repo and not session.get("repo"):
        raise HTTPException(409, "Escolha o repositório do seu vault.")
    return session


# --- GITHUB ---
def _http() -> httpx.Client:
    return httpx.Client(timeout=20, follow_redirects=True)


def _get(session: Dict[str, Any], path: str, params: Optional[dict] = None,
         accept: str = "application/vnd.github+json") -> httpx.Response:
    try:
        with _http() as client:
            res = client.get(API + path, params=params, headers={
                "Accept": accept,
                "Authorization": f"Bearer {session['token']}",
                "User-Agent": "atom-vault",
            })
    except httpx.HTTPError:
        raise HTTPException(502, "Não consegui falar com o GitHub agora. Tente de novo.")
    if res.status_code == 401:
        raise HTTPException(401, "expirado")
    if res.status_code in (403, 429):
        if res.headers.get("x-ratelimit-remaining") == "0" or res.status_code == 429:
            raise HTTPException(429, "O GitHub pediu para esperar um minuto antes de continuar.")
        raise HTTPException(403, "O Atom não tem acesso a isso no seu GitHub.")
    if res.status_code == 404:
        raise HTTPException(404, "Não encontrei isso no seu vault.")
    if res.status_code >= 400:
        raise HTTPException(502, "O GitHub não respondeu como esperado.")
    return res


def _token_request(fields: Dict[str, str]) -> Optional[Dict[str, Any]]:
    """Troca código ou refresh token por um token novo. None = o GitHub recusou."""
    try:
        with _http() as client:
            res = client.post(f"{GITHUB}/login/oauth/access_token",
                              headers={"Accept": "application/json"},
                              data={"client_id": _client_id(), "client_secret": _client_secret(), **fields})
        res.raise_for_status()
        data = res.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(502, "Não consegui falar com o GitHub agora. Tente de novo.")
    if not data.get("access_token"):
        logger.warning("[VAULT]: GitHub recusou o login (%s)", data.get("error"))
        return None
    expires = data.get("expires_in")
    return {
        "token": data["access_token"],
        "refresh": data.get("refresh_token"),
        "exp": int(time.time() + int(expires)) if expires else None,
    }


# --- LOGIN ---
@router.get("/login")
def vault_login(request: Request):
    if not is_configured():
        return RedirectResponse("/?vault=erro", 302)
    redirect_uri = f"{'https' if _is_https(request) else 'http'}://{request.headers.get('host')}/api/vault/callback"
    state, verifier = secrets.token_urlsafe(24), secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    query = urlencode({
        "client_id": _client_id(), "redirect_uri": redirect_uri, "state": state,
        "scope": "offline_access", "code_challenge": challenge, "code_challenge_method": "S256",
    })
    response = RedirectResponse(f"{GITHUB}/login/oauth/authorize?{query}", 302, headers=NO_STORE)
    _set_cookie(response, request, STATE_COOKIE,
                {"state": state, "verifier": verifier, "redirect_uri": redirect_uri}, STATE_TTL)
    return response


@router.get("/callback")
def vault_callback(request: Request, code: str = "", state: str = ""):
    def finish(result: str):
        response = RedirectResponse(f"/?vault={result}", 302, headers=NO_STORE)
        _drop_cookie(response, STATE_COOKIE)
        return response

    saved = _unseal(request.cookies.get(STATE_COOKIE), ttl=STATE_TTL)
    if not saved or not code or not secrets.compare_digest(saved["state"].encode(), state.encode()):
        return finish("erro")
    try:
        session = _token_request({"code": code, "redirect_uri": saved["redirect_uri"],
                                  "code_verifier": saved["verifier"]})
        if not session:
            return finish("erro")
        session["login"] = _get(session, "/user").json()["login"]
    except HTTPException:
        return finish("erro")
    # Entrou de novo com a mesma conta: mantém o vault escolhido
    old = _unseal(request.cookies.get(COOKIE)) or {}
    if old.get("login") == session["login"]:
        session.update({k: old[k] for k in ("repo", "branch", "folders") if old.get(k)})
    response = finish("ok")
    _set_cookie(response, request, COOKIE, session, COOKIE_DAYS * 86400)
    return response


@router.get("/status")
def vault_status(request: Request):
    """Diz se está conectado e renova o acesso vencido. Só esta rota renova:
    o refresh token do GitHub vale uma vez, e dois pedidos juntos se atropelariam."""
    _same_site(request)
    if not is_configured():
        return JSONResponse({"configured": False, "connected": False}, headers=NO_STORE)
    session = _unseal(request.cookies.get(COOKIE))
    renewed = False
    if session and session.get("exp") and session["exp"] < time.time() + 300:
        fresh = _token_request({"grant_type": "refresh_token", "refresh_token": session["refresh"]}) \
            if session.get("refresh") else None
        session = {**session, **fresh} if fresh else None
        renewed = True
    if not session:
        response = JSONResponse({"configured": True, "connected": False}, headers=NO_STORE)
        if request.cookies.get(COOKIE):
            _drop_cookie(response, COOKIE)
        return response
    response = JSONResponse({
        "configured": True, "connected": True, "login": session["login"],
        "repo": session.get("repo"), "folders": session.get("folders") or [], "install_url": _install_url(),
    }, headers=NO_STORE)
    if renewed:
        _set_cookie(response, request, COOKIE, session, COOKIE_DAYS * 86400)
    return response


@router.post("/logout")
def vault_logout(request: Request):
    _same_site(request)
    response = JSONResponse({"connected": False}, headers=NO_STORE)
    _drop_cookie(response, COOKIE)
    return response


# --- REPOSITÓRIOS ---
@router.get("/repos")
def vault_repos(request: Request):
    session = _session(request)
    repos = []
    installations = _get(session, "/user/installations", {"per_page": 100}).json().get("installations", [])
    for inst in installations:
        for page in range(1, 6):
            batch = _get(session, f"/user/installations/{int(inst['id'])}/repositories",
                         {"per_page": 100, "page": page}).json().get("repositories", [])
            repos += [{"name": r["full_name"], "private": bool(r.get("private"))} for r in batch]
            if len(batch) < 100:
                break
    repos.sort(key=lambda r: r["name"].lower())
    return JSONResponse({"repos": repos}, headers=NO_STORE)


class VaultRepoRequest(BaseModel):
    repo: str


@router.post("/repo")
def vault_choose_repo(req: VaultRepoRequest, request: Request):
    session = _session(request)
    if not REPO_RE.match(req.repo):
        raise HTTPException(400, "Repositório inválido.")
    info = _get(session, f"/repos/{req.repo}").json()
    if info["full_name"] != session.get("repo"):
        session["folders"] = []  # vault novo começa com tudo fechado
    session.update({"repo": info["full_name"], "branch": info["default_branch"]})
    response = JSONResponse({"repo": session["repo"]}, headers=NO_STORE)
    _set_cookie(response, request, COOKIE, session, COOKIE_DAYS * 86400)
    return response


# --- NOTAS (SÓ LEITURA) ---
def _is_note(path: str) -> bool:
    """Só .md, sem pastas escondidas (.obsidian, .trash) nem caminhos com '..'."""
    parts = path.split("/")
    return path.lower().endswith(".md") and all(p and not p.startswith(".") for p in parts)


ATTACHMENT_RE = re.compile(r"\.(png|jpe?g|gif|webp|svg|bmp|pdf|mp3|mp4|m4a|wav|webm|ogg|mov|canvas|excalidraw)$", re.IGNORECASE)


def _looks_like_vault(files: list, notes: list) -> bool:
    """Tem a pasta .obsidian ou é feito principalmente de notas (muita gente não envia a .obsidian)."""
    if any(".obsidian" in f.split("/")[:-1] for f in files):
        return True
    others = [f for f in files if not f.lower().endswith(".md") and not ATTACHMENT_RE.search(f)
              and not any(p.startswith(".") for p in f.split("/"))]
    return bool(notes) and len(notes) >= len(others)


def _allowed(session: Dict[str, Any], path: str) -> bool:
    """A nota está numa pasta liberada? "" libera só as notas soltas, fora de qualquer pasta."""
    return any(path.startswith(f + "/") if f else "/" not in path for f in session.get("folders") or [])


def _tree(session: Dict[str, Any]) -> Dict[str, Any]:
    try:
        return _get(session, f"/repos/{session['repo']}/git/trees/{quote(session['branch'], safe='')}",
                    {"recursive": "1"}).json()
    except HTTPException as e:
        if e.status_code == 404:
            raise HTTPException(404, "Não consegui abrir esse repositório. Ele está vazio ou o Atom perdeu o acesso.")
        raise


@router.get("/folders")
def vault_folders(request: Request):
    """Pastas e subpastas com quantas notas cada uma tem, para a pessoa escolher o que liberar."""
    session = _session(request, need_repo=True)
    files = [i["path"] for i in _tree(session).get("tree", []) if i.get("type") == "blob"]
    notes = [f for f in files if _is_note(f)]
    counts: Dict[str, int] = {}
    for note in notes:
        parts = note.split("/")[:-1]
        for key in {"/".join(parts[:1]), "/".join(parts[:2])}:
            counts[key] = counts.get(key, 0) + 1
    return JSONResponse({
        "folders": [{"path": k, "notes": counts[k]} for k in sorted(counts, key=lambda k: (k == "", k.lower()))],
        "allowed": session.get("folders") or [], "looks_like_vault": _looks_like_vault(files, notes),
    }, headers=NO_STORE)


class VaultFoldersRequest(BaseModel):
    folders: List[str]


@router.post("/folders")
def vault_choose_folders(req: VaultFoldersRequest, request: Request):
    session = _session(request, need_repo=True)
    folders = sorted({f.strip("/") for f in req.folders})
    # Pasta liberada já inclui as de dentro
    folders = [f for f in folders if not any(p and f.startswith(p + "/") for p in folders)]
    if sum(len(f) for f in folders) > MAX_FOLDERS_CHARS:
        raise HTTPException(400, "São pastas demais. Libere a pasta de cima em vez de cada uma de dentro.")
    session["folders"] = folders
    response = JSONResponse({"folders": folders}, headers=NO_STORE)
    _set_cookie(response, request, COOKIE, session, COOKIE_DAYS * 86400)
    return response


@router.get("/notes")
def vault_notes(request: Request):
    session = _session(request, need_repo=True)
    tree = _tree(session)
    notes = [i["path"] for i in tree.get("tree", []) if i.get("type") == "blob" and _is_note(i["path"]) and _allowed(session, i["path"])]
    return JSONResponse({"notes": notes, "truncated": bool(tree.get("truncated"))}, headers=NO_STORE)


@router.get("/note")
def vault_note(path: str, request: Request):
    session = _session(request, need_repo=True)
    if not _is_note(path):
        raise HTTPException(400, "Só dá para abrir notas .md.")
    if ".." in path.split("/") or not _allowed(session, path):
        raise HTTPException(403, "Essa nota está numa pasta que você não liberou para o Atom.")
    res = _get(session, f"/repos/{session['repo']}/contents/{quote(path, safe='/')}",
               {"ref": session["branch"]}, accept="application/vnd.github.raw+json")
    if len(res.content) > MAX_NOTE_BYTES:
        raise HTTPException(413, "Essa nota é grande demais para abrir aqui.")
    return JSONResponse({"path": path, "content": res.content.decode("utf-8", "replace")}, headers=NO_STORE)


@router.get("/search")
def vault_search(q: str, request: Request):
    """Procura dentro do texto das notas pelo índice de busca do GitHub."""
    session = _session(request, need_repo=True)
    words = " ".join(re.findall(r"\w{2,}", q)[:8])
    if not words:
        return JSONResponse({"notes": []}, headers=NO_STORE)
    items = _get(session, "/search/code",
                 {"q": f"{words} repo:{session['repo']} extension:md", "per_page": 20}).json().get("items", [])
    return JSONResponse({"notes": [i["path"] for i in items if _is_note(i["path"]) and _allowed(session, i["path"])]}, headers=NO_STORE)
