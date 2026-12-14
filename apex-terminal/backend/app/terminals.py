"""Varios MT5 no mesmo PC (um por corretora/mesa): descobrir, abrir e escolher qual o Apex usa.

Cada MT5 fica sempre logado na sua conta, com a sua BoletaRisco no grafico. Trocar no Apex nao faz
login: so liga o conector a outro terminal. Assim a boleta nunca sai do grafico e o Algo Trading nao
desliga (as duas coisas que acontecem quando um MT5 so troca de conta).
"""
from __future__ import annotations

import hashlib
import json
import os
import platform
import re
import subprocess
import threading
from pathlib import Path
from typing import Any

MAX_TERMINALS = 6
_LOCK = threading.Lock()


def _config_path() -> Path:
    env_file = os.getenv("APEX_ENV_FILE", "").strip()
    base = Path(env_file).parent if env_file else Path.home() / ".apex-terminal"
    return base / "apex-terminals.json"


def _norm(path: str | Path) -> str:
    return os.path.normcase(os.path.abspath(str(path)))


def terminal_id(path: str | Path) -> str:
    return hashlib.sha1(_norm(path).encode("utf-8")).hexdigest()[:10]


def valid_terminal(path: str) -> bool:
    """So aceita o executavel do MT5 (o Apex nunca abre outro programa)."""
    try:
        p = Path(path)
        return p.name.lower() == "terminal64.exe" and p.is_file()
    except OSError:
        return False


def _read_origin(file: Path) -> str:
    raw = file.read_bytes()
    for encoding in ("utf-16", "utf-8-sig", "latin-1"):
        try:
            text = raw.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:  # pragma: no cover - latin-1 sempre decodifica
        text = ""
    return text.replace("\x00", "").strip()


def _registry_installs() -> list[str]:
    """Pastas de instalacao de MetaTrader 5 listadas em 'Aplicativos instalados' (HKLM/HKCU, 32 e 64 bits)."""
    if platform.system() != "Windows":
        return []
    try:
        import winreg  # type: ignore[import-not-found]
    except ImportError:
        return []
    folders: list[str] = []
    roots = [(winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
             (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
             (winreg.HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall")]
    for hive, base in roots:
        try:
            with winreg.OpenKey(hive, base) as key:
                count = winreg.QueryInfoKey(key)[0]
                for i in range(count):
                    try:
                        with winreg.OpenKey(key, winreg.EnumKey(key, i)) as app:
                            def val(name: str) -> str:
                                try:
                                    return str(winreg.QueryValueEx(app, name)[0] or "")
                                except OSError:
                                    return ""
                            name = val("DisplayName")
                            if not re.search(r"meta\s*trader\s*5|\bmt5\b", name, re.IGNORECASE):
                                continue
                            place = val("InstallLocation") or os.path.dirname(val("DisplayIcon").split(",")[0].strip('"'))
                            if place:
                                folders.append(place.strip('"'))
                    except OSError:
                        continue
        except OSError:
            continue
    return folders


def discover() -> list[dict[str, Any]]:
    """MT5 instalados: pastas de dados do MetaQuotes (origin.txt) e Arquivos de Programas."""
    if platform.system() != "Windows":
        return []
    found: dict[str, Path] = {}

    def add(exe: Path) -> None:
        try:
            if exe.is_file():
                found.setdefault(_norm(exe), exe)
        except OSError:
            pass

    appdata = os.getenv("APPDATA", "")
    if appdata:
        root = Path(appdata) / "MetaQuotes" / "Terminal"
        try:
            for data_dir in root.iterdir():
                origin = data_dir / "origin.txt"
                if origin.is_file():
                    install = _read_origin(origin)
                    if install:
                        add(Path(install) / "terminal64.exe")
        except OSError:
            pass
    local = os.getenv("LOCALAPPDATA", "")
    for base in [os.getenv(env, "") for env in ("ProgramFiles", "ProgramW6432", "ProgramFiles(x86)")] + ([str(Path(local) / "Programs")] if local else []):
        if not base:
            continue
        try:
            for child in Path(base).iterdir():
                if child.is_dir():
                    add(child / "terminal64.exe")
        except OSError:
            continue
    # Programas instalados (registro do Windows): todo instalador de corretora registra a pasta do MT5.
    for folder in _registry_installs():
        add(Path(folder) / "terminal64.exe")
    # Qualquer MT5 ABERTO agora entra, esteja instalado onde estiver (instaladores de corretora variam).
    for norm in running_paths():
        add(Path(_RUNNING_ORIG.get(norm, norm)))
    items = [{"id": terminal_id(exe), "path": str(exe), "name": exe.parent.name} for exe in found.values()]
    return sorted(items, key=lambda item: item["name"].lower())


_RUNNING_ORIG: dict[str, str] = {}  # caminho normalizado -> caminho como o Windows mostra


def running_paths() -> set[str]:
    """Executaveis do MT5 abertos agora (caminho completo normalizado)."""
    return set(running_pids())


def running_pids() -> dict[str, set[int]]:
    """Caminho normalizado do terminal64.exe -> PIDs abertos dele."""
    if platform.system() != "Windows":
        return {}
    try:
        import ctypes
        from ctypes import wintypes

        psapi = ctypes.WinDLL("psapi")
        kernel32 = ctypes.WinDLL("kernel32")
        pids = (wintypes.DWORD * 4096)()
        needed = wintypes.DWORD()
        if not psapi.EnumProcesses(ctypes.byref(pids), ctypes.sizeof(pids), ctypes.byref(needed)):
            return {}
        result: dict[str, set[int]] = {}
        for pid in pids[: needed.value // ctypes.sizeof(wintypes.DWORD)]:
            handle = kernel32.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
            if not handle:
                continue
            try:
                size = wintypes.DWORD(1024)
                buffer = ctypes.create_unicode_buffer(1024)
                if kernel32.QueryFullProcessImageNameW(handle, 0, buffer, ctypes.byref(size)):
                    if buffer.value.lower().endswith("terminal64.exe"):
                        result.setdefault(_norm(buffer.value), set()).add(int(pid))
                        _RUNNING_ORIG[_norm(buffer.value)] = buffer.value
            finally:
                kernel32.CloseHandle(handle)
        return result
    except Exception:  # noqa: BLE001 - sem a lista, o Apex so nao sabe dizer se esta aberto
        return {}


def load() -> dict[str, Any]:
    try:
        data = json.loads(_config_path().read_text(encoding="utf-8"))
        if isinstance(data, dict) and isinstance(data.get("terminals"), list):
            data.setdefault("active", None)
            data.setdefault("minimized", True)
            data["terminals"] = [t for t in data["terminals"] if isinstance(t, dict) and t.get("path")][:MAX_TERMINALS]
            return data
    except (OSError, ValueError):
        pass
    return {"terminals": [], "active": None, "minimized": True}


def save(data: dict[str, Any]) -> None:
    path = _config_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(temp, path)


def configure(terminals: list[dict[str, Any]], minimized: bool) -> dict[str, Any]:
    """Grava quais MT5 o Apex usa (ate 6), com apelido. Mantem a conta vista por ultimo em cada um."""
    with _LOCK:
        current = load()
        known = {t.get("id"): t for t in current["terminals"]}
        clean: list[dict[str, Any]] = []
        for item in terminals:
            path = str(item.get("path", "")).strip()
            if not valid_terminal(path):
                raise ValueError(f"Não é um MT5 (terminal64.exe) deste PC: {path}")
            tid = terminal_id(path)
            if any(t["id"] == tid for t in clean):
                continue
            name = str(item.get("name") or Path(path).parent.name).strip()[:40]
            clean.append({"id": tid, "path": path, "name": name, "account": known.get(tid, {}).get("account")})
        if len(clean) > MAX_TERMINALS:
            raise ValueError(f"O Apex usa até {MAX_TERMINALS} MT5 ao mesmo tempo.")
        active = current.get("active") if any(t["id"] == current.get("active") for t in clean) else None
        data = {"terminals": clean, "active": active, "minimized": bool(minimized), "hide_mt5": bool(current.get("hide_mt5", True)),
                "auto_adopted": bool(current.get("auto_adopted")), "auto_add": bool(current.get("auto_add", True)),
                "seen": list(dict.fromkeys([*current.get("seen", []), *[t["id"] for t in clean]]))}
        save(data)
        return data


def adopt(path: str | None) -> bool:
    """Apex 2.0: lista vazia e o conector ja ligado num MT5 → poe esse MT5 na lista (uma vez so).
    Assim ele fica escondido e pode entrar sozinho na conta sem passar por Gerenciar.
    Se depois voce esvaziar a lista de proposito, o Apex nao coloca de novo."""
    if not path or not valid_terminal(path):
        return False
    current = load()
    if current["terminals"] or current.get("auto_adopted"):
        return False
    data = configure([{"path": path, "name": Path(path).parent.name}], bool(current.get("minimized", True)))
    with _LOCK:
        data = load()
        data["auto_adopted"] = True
        data["active"] = terminal_id(path)
        save(data)
    return True


def auto_add() -> list[str]:
    """Apex 2.0: todo MT5 instalado que o Apex ainda nao viu entra sozinho na lista (ate o limite).
    Os que voce tirar da lista ficam em 'seen' e nao voltam. Devolve os ids adicionados."""
    current = load()
    if not current.get("auto_add", True):
        return []
    seen = set(current.get("seen", [])) | {t["id"] for t in current["terminals"]}
    fresh = [d for d in discover() if d["id"] not in seen]
    if not fresh:
        return []
    room = MAX_TERMINALS - len(current["terminals"])
    take = fresh[:max(0, room)]
    if take:
        configure([*({"path": t["path"], "name": t["name"]} for t in current["terminals"]), *({"path": t["path"], "name": t["name"]} for t in take)],
                  bool(current.get("minimized", True)))
    with _LOCK:
        data = load()
        data["seen"] = list(dict.fromkeys([*data.get("seen", []), *(d["id"] for d in fresh)]))
        save(data)
    return [t["id"] for t in take]


def find(tid: str) -> dict[str, Any] | None:
    return next((t for t in load()["terminals"] if t["id"] == tid), None)


def launch(path: str, minimized: bool = True) -> None:
    """Abre o MT5 sem prender ao conector (continua aberto se o Apex fechar)."""
    if not valid_terminal(path):
        raise ValueError("Não é um MT5 (terminal64.exe) deste PC.")
    if _norm(path) in running_paths():
        return
    kwargs: dict[str, Any] = {"cwd": str(Path(path).parent), "close_fds": True}
    if platform.system() == "Windows":
        info = subprocess.STARTUPINFO()  # type: ignore[attr-defined]
        info.dwFlags |= subprocess.STARTF_USESHOWWINDOW  # type: ignore[attr-defined]
        info.wShowWindow = 7 if minimized else 1  # SW_SHOWMINNOACTIVE / SW_SHOWNORMAL
        kwargs["startupinfo"] = info
        kwargs["creationflags"] = 0x00000008 | 0x00000200  # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
    subprocess.Popen([path], **kwargs)  # noqa: S603 - so terminal64.exe validado acima


def set_active(tid: str | None) -> None:
    with _LOCK:
        data = load()
        data["active"] = tid
        save(data)


def remember_account(tid: str, account: dict[str, Any]) -> None:
    """Guarda a conta vista em cada MT5 (para a lista mostrar 'Goat · ••••8977' mesmo sem estar ligado)."""
    with _LOCK:
        data = load()
        for t in data["terminals"]:
            if t["id"] == tid and t.get("account") != account:
                t["account"] = account
                save(data)
                return


def listing() -> dict[str, Any]:
    data = load()
    running = running_paths()
    configured_ids = {t["id"] for t in data["terminals"]}
    terminals = [{**t, "running": _norm(t["path"]) in running, "active": t["id"] == data.get("active")} for t in data["terminals"]]
    others = [{**d, "running": _norm(d["path"]) in running} for d in discover() if d["id"] not in configured_ids]
    return {"terminals": terminals, "discovered": others, "minimized": data.get("minimized", True), "max": MAX_TERMINALS,
            "windows": platform.system() == "Windows"}


# ---------- MT5 escondidos: so o Apex na tela, os MT5 rodando por tras ----------
# Esconde apenas a JANELA PRINCIPAL de cada MT5 (titulo "login - servidor - Hedge - ... - [ATIVO,M15]"
# ou "MetaTrader 5"). Dialogos (senha, propriedades da EA, avisos) nunca sao escondidos.
_SHOWN: set[str] = set()        # MT5 que voce pediu para mostrar nesta sessao (o vigia nao esconde)
_HIDDEN_HWNDS: dict[str, list[int]] = {}


def _is_main_window(title: str, cls: str) -> bool:
    if cls == "#32770" or not title:
        return False
    return ("MetaTrader" in title) or (" - [" in title) or ("Hedge" in title) or ("Netting" in title)


def _windows_of(pids: set[int]) -> list[tuple[int, str, str, bool]]:
    """Janelas de topo, sem dono, desses processos: (hwnd, titulo, classe, visivel)."""
    import ctypes
    from ctypes import wintypes
    user32 = ctypes.WinDLL("user32")
    found: list[tuple[int, str, str, bool]] = []
    proc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    def callback(hwnd, _lparam):
        pid = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if pid.value not in pids or user32.GetWindow(hwnd, 4):  # GW_OWNER: janela com dono = dialogo/popup
            return True
        if user32.GetWindowLongW(hwnd, -20) & 0x80:  # WS_EX_TOOLWINDOW
            return True
        title = ctypes.create_unicode_buffer(512)
        user32.GetWindowTextW(hwnd, title, 512)
        cls = ctypes.create_unicode_buffer(256)
        user32.GetClassNameW(hwnd, cls, 256)
        found.append((int(hwnd), title.value, cls.value, bool(user32.IsWindowVisible(hwnd))))
        return True

    user32.EnumWindows(proc(callback), 0)
    return found


def set_window(path: str, show: bool) -> bool:
    """Mostra ou esconde a janela principal do MT5 deste caminho. Devolve se achou a janela."""
    if platform.system() != "Windows":
        return False
    import ctypes
    user32 = ctypes.WinDLL("user32")
    key = _norm(path)
    if show:
        _SHOWN.add(key)
        hwnds = [h for h in _HIDDEN_HWNDS.pop(key, []) if user32.IsWindow(h)]
        if not hwnds:  # conector reiniciado: procura a principal escondida pelo titulo
            hwnds = [h for h, title, cls, visible in _windows_of(running_pids().get(key, set())) if not visible and _is_main_window(title, cls)]
        for hwnd in hwnds:
            user32.ShowWindow(hwnd, 9)  # SW_RESTORE
            user32.SetForegroundWindow(hwnd)
        _save_hidden()
        return bool(hwnds)
    _SHOWN.discard(key)
    return _hide(key)


def _hide(key: str) -> bool:
    import ctypes
    user32 = ctypes.WinDLL("user32")
    done = False
    for hwnd, title, cls, visible in _windows_of(running_pids().get(key, set())):
        if visible and _is_main_window(title, cls):
            user32.ShowWindow(hwnd, 0)  # SW_HIDE (sai da barra de tarefas; o MT5 continua rodando)
            _HIDDEN_HWNDS.setdefault(key, [])
            if hwnd not in _HIDDEN_HWNDS[key]:
                _HIDDEN_HWNDS[key].append(hwnd)
            done = True
    if done:
        _save_hidden()
    return done


def _hidden_file() -> Path:
    return _config_path().with_name("apex-mt5-escondidos.json")


def _save_hidden() -> None:
    try:
        _hidden_file().write_text(json.dumps(_HIDDEN_HWNDS), encoding="utf-8")
    except OSError:
        pass


def _load_hidden() -> None:
    try:
        data = json.loads(_hidden_file().read_text(encoding="utf-8"))
        if isinstance(data, dict):
            for key, hwnds in data.items():
                _HIDDEN_HWNDS[key] = [int(h) for h in hwnds if isinstance(h, int)]
    except (OSError, ValueError):
        pass


def set_hide_mode(on: bool) -> None:
    with _LOCK:
        data = load()
        data["hide_mt5"] = bool(on)
        save(data)
    if on:
        _SHOWN.clear()
        enforce_hidden()
    else:
        show_all()


def hide_mode() -> bool:
    """Apex 2.0: MT5 escondidos por padrao (so o Apex na tela); desliga em Contas e MT5."""
    return bool(load().get("hide_mt5", True))


def window_hidden(path: str) -> bool:
    return hide_mode() and _norm(path) not in _SHOWN


def enforce_hidden() -> None:
    """Vigia: com o modo ligado, esconde a janela principal dos MT5 da lista (menos os que voce mostrou)."""
    if platform.system() != "Windows":
        return
    data = load()
    if not data.get("hide_mt5", True):
        return
    for item in data.get("terminals", []):
        key = _norm(item["path"])
        if key not in _SHOWN:
            try:
                _hide(key)
            except Exception:  # noqa: BLE001 - nunca derruba o conector
                continue


def show_all() -> None:
    """Mostra de novo todos os MT5 escondidos (modo desligado ou Apex fechando)."""
    if platform.system() != "Windows":
        _HIDDEN_HWNDS.clear()
        return
    import ctypes
    user32 = ctypes.WinDLL("user32")
    _load_hidden()
    for key, hwnds in list(_HIDDEN_HWNDS.items()):
        for hwnd in hwnds:
            if user32.IsWindow(hwnd):
                user32.ShowWindow(hwnd, 6)  # SW_MINIMIZE: volta para a barra de tarefas, sem pular na frente
        _HIDDEN_HWNDS.pop(key, None)
    _save_hidden()
