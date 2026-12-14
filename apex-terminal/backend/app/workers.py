"""Varias contas ao mesmo tempo: um conector "ajudante" para cada MT5 alem do principal.

O pacote MetaTrader5 do Python so fala com UM terminal por processo. Entao cada MT5 extra ganha
uma copia deste mesmo conector (mesmo codigo, mesmas rotas) numa porta propria (8766, 8767...),
ligada so a ele. A tela fala com a porta da conta de cada grafico. O principal (8765) continua
sendo o MT5 "em uso" e e quem gerencia os ajudantes.

Seguranca: so abre terminal64.exe validado; o ajudante morre sozinho se o principal fechar.
"""
from __future__ import annotations

import os
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any

BASE_PORT = 8766
_LOCK = threading.Lock()
_WORKERS: dict[str, dict[str, Any]] = {}  # id -> {"proc", "port", "path", "started"}


def _port_free(port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.3)
        return sock.connect_ex(("127.0.0.1", port)) != 0


def _next_port() -> int:
    used = {w["port"] for w in _WORKERS.values()}
    for port in range(BASE_PORT, BASE_PORT + 20):
        if port not in used and _port_free(port):
            return port
    raise RuntimeError("Sem porta livre para o conector da conta (8766-8785).")


def _log_file(tid: str) -> Path:
    env_file = os.getenv("APEX_ENV_FILE", "").strip()
    base = Path(env_file).parent if env_file else Path.home() / ".apex-terminal"
    base.mkdir(parents=True, exist_ok=True)
    return base / f"conector-{tid}.log"


class _Adopted:
    """Ajudante que sobreviveu ao reinicio do conector principal: continua de pe e e reaproveitado."""

    def __init__(self, pid: int) -> None:
        self.pid = pid

    def poll(self) -> int | None:
        return None if _pid_alive(self.pid) else 0

    def terminate(self) -> None:
        try:
            if os.name == "nt":
                subprocess.run(["taskkill", "/pid", str(self.pid), "/F"], capture_output=True, timeout=10,
                               creationflags=0x08000000)
            else:
                os.kill(self.pid, 15)
        except (OSError, subprocess.SubprocessError):
            pass

    kill = terminate

    def wait(self, timeout: float | None = None) -> int:
        end = time.time() + (timeout or 0)
        while self.poll() is None:
            if time.time() > end:
                raise subprocess.TimeoutExpired("ajudante", timeout or 0)
            time.sleep(0.2)
        return 0


def _pid_alive(pid: int) -> bool:
    if os.name == "nt":
        import ctypes
        handle = ctypes.windll.kernel32.OpenProcess(0x100000, False, pid)  # SYNCHRONIZE
        if not handle:
            return False
        try:
            return ctypes.windll.kernel32.WaitForSingleObject(handle, 0) == 0x102  # WAIT_TIMEOUT = vivo
        finally:
            ctypes.windll.kernel32.CloseHandle(handle)
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def _probe(port: int) -> dict[str, Any] | None:
    import json
    import urllib.request
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/health", timeout=1.5) as resp:  # noqa: S310 - local
            return json.loads(resp.read().decode("utf-8"))
    except Exception:  # noqa: BLE001 - porta de outro programa ou ajudante ocupado
        return None


def _adopt_locked(tid: str, path: str) -> int | None:
    """O conector principal reiniciou: o ajudante desta conta continua aberto. Reaproveita em vez de derrubar
    (derrubar no meio de uma operacao deixava a conta sem ordens por alguns segundos)."""
    used = {w["port"] for w in _WORKERS.values()}
    for port in range(BASE_PORT, BASE_PORT + 20):
        if port in used or _port_free(port):
            continue
        info = _probe(port)
        if not info or info.get("worker") != tid or not info.get("pid"):
            continue
        if os.path.normcase(str(info.get("path") or "")) != os.path.normcase(path):
            _Adopted(int(info["pid"])).terminate()  # ajudante de um caminho antigo: fecha
            continue
        _WORKERS[tid] = {"proc": _Adopted(int(info["pid"])), "port": port, "path": path, "started": time.time(),
                         "log": None}
        return port
    return None


def start(tid: str, path: str) -> int:
    """Sobe o ajudante deste MT5 (se ainda nao estiver de pe). Devolve a porta."""
    with _LOCK:
        current = _WORKERS.get(tid)
        if current and current["proc"].poll() is None and current["path"] == path:
            return int(current["port"])
        if current:
            _stop_locked(tid)
        else:
            adopted = _adopt_locked(tid, path)
            if adopted:
                return adopted
        port = _next_port()
        env = {**os.environ, "MT5_PATH": path, "APEX_WORKER": "1", "APEX_TERMINAL_ID": tid,
               "APEX_PARENT_PID": os.getenv("APEX_APP_PID") or str(os.getpid())}
        env.pop("APEX_STATIC_DIR", None)
        app_dir = str(Path(__file__).resolve().parents[1])
        kwargs: dict[str, Any] = {"env": env, "cwd": app_dir}
        if os.name == "nt":
            kwargs["creationflags"] = 0x08000000  # CREATE_NO_WINDOW
        log = open(_log_file(tid), "ab", buffering=0)  # noqa: SIM115 - fica aberto com o processo
        kwargs["stdout"] = log
        kwargs["stderr"] = subprocess.STDOUT
        proc = subprocess.Popen(  # noqa: S603 - o proprio python do Apex com o proprio conector
            [sys.executable, "-m", "uvicorn", "app.main:app", "--app-dir", app_dir,
             "--host", "127.0.0.1", "--port", str(port), "--log-level", "warning"], **kwargs)
        _WORKERS[tid] = {"proc": proc, "port": port, "path": path, "started": time.time(), "log": log}
        return port


def _stop_locked(tid: str) -> None:
    worker = _WORKERS.pop(tid, None)
    if not worker:
        return
    proc = worker["proc"]
    if proc.poll() is None:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
    try:
        if worker["log"]:
            worker["log"].close()
    except OSError:
        pass


def stop(tid: str) -> None:
    with _LOCK:
        _stop_locked(tid)


def stop_all() -> None:
    with _LOCK:
        for tid in list(_WORKERS):
            _stop_locked(tid)


def sync(config: dict[str, Any], valid) -> None:
    """Um ajudante para cada MT5 da lista, menos o principal (que o conector 8765 ja atende)."""
    active = config.get("active")
    if not active:
        # Ainda sem MT5 principal: nenhum ajudante. Senao um ajudante e o principal falam com o MESMO MT5,
        # brigam pela ligacao e o Apex cai para "Demonstracao".
        with _LOCK:
            for tid in list(_WORKERS):
                _stop_locked(tid)
        return
    wanted = {t["id"]: t["path"] for t in config.get("terminals", []) if t["id"] != active and valid(t["path"])}
    with _LOCK:
        for tid in list(_WORKERS):
            if tid not in wanted:
                _stop_locked(tid)
    for tid, path in wanted.items():
        try:
            start(tid, path)
        except (OSError, RuntimeError):
            continue


def ports() -> dict[str, dict[str, Any]]:
    """Porta e situacao de cada ajudante (para a tela saber onde falar com cada conta)."""
    with _LOCK:
        return {tid: {"port": w["port"], "alive": w["proc"].poll() is None} for tid, w in _WORKERS.items()}


def watch_parent() -> None:
    """No ajudante: fecha junto com o Apex. Vigia o app (nao o conector principal), assim um reinicio do principal
    nao derruba as contas que executam as ordens."""
    parent = int(os.getenv("APEX_PARENT_PID", "0") or 0)
    if not parent:
        return

    def loop() -> None:
        while True:
            time.sleep(3)
            if not _pid_alive(parent):
                os._exit(0)

    threading.Thread(target=loop, name="apex-parent-watch", daemon=True).start()
