"""Trade Journal no navegador, servido pelo conector do Apex.

http://127.0.0.1:8765/journal/  abre o diário.
O diário lê e grava o MESMO arquivo do app do Windows (journal.json na pasta de dados do Trade Journal),
com uma cópia por dia (guarda 30). Só responde a pedidos feitos neste computador.
"""
from __future__ import annotations

import asyncio
import json
import os
import sys
import time
import urllib.request
from pathlib import Path
from urllib.parse import urlparse

from fastapi import APIRouter, FastAPI, HTTPException, Request, Response
from fastapi.responses import RedirectResponse

router = APIRouter(prefix="/journal/api")
_LOCAL_HOSTS = {"127.0.0.1", "localhost", "[::1]"}
_MAX_BYTES = 256 * 1024 * 1024
_lock = asyncio.Lock()


def data_dir() -> Path:
    """Mesma pasta que o app do Windows usa (app.getPath('userData') com o nome 'Trade Journal')."""
    own = os.getenv("TJ_DATA_DIR", "").strip()
    if own:
        return Path(own)
    if sys.platform.startswith("win"):
        base = Path(os.getenv("APPDATA") or Path.home() / "AppData" / "Roaming")
    elif sys.platform == "darwin":
        base = Path.home() / "Library" / "Application Support"
    else:
        base = Path(os.getenv("XDG_CONFIG_HOME") or Path.home() / ".config")
    return base / "Trade Journal"


def _file() -> Path:
    return data_dir() / "journal.json"


def _stamp() -> int:
    try:
        return _file().stat().st_mtime_ns
    except OSError:
        return 0


def _guard(request: Request) -> None:
    """Só este computador, e só a página do diário (o cabeçalho X-TJ não sai de outro site sem permissão)."""
    host = (request.headers.get("host") or "").rsplit(":", 1)[0].lower()
    if host not in _LOCAL_HOSTS:
        raise HTTPException(status_code=403, detail="só neste computador")
    if request.headers.get("x-tj") != "1":
        raise HTTPException(status_code=403, detail="pedido recusado")


def _write(raw: bytes) -> None:
    folder = data_dir()
    folder.mkdir(parents=True, exist_ok=True)
    tmp = folder / "journal.json.tmp"
    tmp.write_bytes(raw)
    os.replace(tmp, _file())
    try:  # uma cópia por dia, guarda as últimas 30 (igual ao app)
        backups = folder / "backups"
        backups.mkdir(exist_ok=True)
        target = backups / f"journal-{time.strftime('%Y-%m-%d', time.gmtime())}.json"
        if not target.exists():
            target.write_bytes(raw)
        old = sorted(p for p in backups.iterdir() if p.name.startswith("journal-"))
        for p in old[: max(0, len(old) - 30)]:
            p.unlink(missing_ok=True)
    except OSError:
        pass


@router.get("/ping")
async def ping(request: Request) -> dict:
    _guard(request)
    return {"journal": True, "folder": str(data_dir())}


@router.get("/data")
async def read_data(request: Request) -> Response:
    _guard(request)
    async with _lock:
        try:
            raw = await asyncio.to_thread(_file().read_bytes)
        except OSError:
            raw = b"null"
        stamp = _stamp()
    return Response(raw, media_type="application/json", headers={"X-TJ-Stamp": str(stamp), "Cache-Control": "no-store"})


@router.put("/data")
async def write_data(request: Request) -> Response:
    _guard(request)
    raw = await request.body()
    if len(raw) > _MAX_BYTES:
        raise HTTPException(status_code=413, detail="arquivo grande demais")
    try:
        parsed = json.loads(raw)
    except ValueError:
        raise HTTPException(status_code=400, detail="dados inválidos")
    if not isinstance(parsed, dict) or parsed.get("version") != 1:
        raise HTTPException(status_code=400, detail="dados inválidos")
    try:
        base = int(request.headers.get("x-tj-base") or 0)
    except ValueError:
        base = 0
    async with _lock:
        now = _stamp()
        if base and now and base != now:  # outra janela (ou o app) gravou depois que esta abriu
            raise HTTPException(status_code=409, detail="alterado em outro lugar")
        await asyncio.to_thread(_write, raw)
        stamp = _stamp()
    return Response(b'{"ok":true}', media_type="application/json", headers={"X-TJ-Stamp": str(stamp)})


@router.get("/candles")
async def candles(request: Request, url: str) -> Response:
    """Cotações do Yahoo para o gráfico de cada operação (o navegador sozinho é bloqueado por CORS)."""
    _guard(request)
    u = urlparse(url)
    if u.scheme != "https" or u.hostname != "query1.finance.yahoo.com" or not u.path.startswith("/v8/finance/chart/"):
        raise HTTPException(status_code=400, detail="endereço não permitido")

    def get() -> bytes:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=15) as r:  # noqa: S310 (endereço conferido acima)
            return r.read()

    try:
        raw = await asyncio.to_thread(get)
    except Exception:
        raise HTTPException(status_code=502, detail="cotações indisponíveis")
    return Response(raw, media_type="application/json")


def journal_dir() -> Path | None:
    own = os.getenv("APEX_JOURNAL_DIR", "").strip()
    if own and Path(own).is_dir():
        return Path(own)
    dev = Path(__file__).resolve().parents[3] / "trade-journal" / "dist"  # rodando do código-fonte
    return dev if dev.is_dir() else None


def mount(app: FastAPI) -> None:
    """Liga as rotas do diário. Chamar ANTES de montar a tela do Apex em "/"."""
    app.include_router(router)
    folder = journal_dir()
    if not folder:
        return
    from fastapi.staticfiles import StaticFiles

    class _Files(StaticFiles):
        async def get_response(self, path: str, scope):  # type: ignore[override]
            response = await super().get_response(path, scope)
            if not path.startswith(("assets/", "bg/")):
                response.headers["Cache-Control"] = "no-cache"
            return response

    @app.get("/journal", include_in_schema=False)
    async def _slash() -> RedirectResponse:
        return RedirectResponse("/journal/")

    app.mount("/journal", _Files(directory=str(folder), html=True), name="journal")
