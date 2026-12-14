from __future__ import annotations

import os
import platform
import re
import threading
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from . import dxy
from types import SimpleNamespace
from typing import Any

try:
    import MetaTrader5 as mt5  # type: ignore[import-not-found]
except ImportError:  # Allows the API to start in demo mode without MT5 installed.
    mt5 = None  # type: ignore[assignment]

class _TimedLock:
    """Acesso ao MT5 (uma chamada por vez), mas NUNCA esperando para sempre: se o MT5 travar numa
    chamada (ex.: historico do mensal), as outras desistem em alguns segundos em vez de se acumularem
    ate esgotar o conector (o que derrubava a conta para "Demonstracao" de vez)."""

    WAIT_SECONDS = 8.0

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._depth = 0
        self.held_since = 0.0  # desde quando a chamada atual segura o MT5 (0 = livre)

    def _enter(self) -> None:
        self._depth += 1
        if self._depth == 1:
            import time as _time
            self.held_since = _time.monotonic()

    def _leave(self) -> None:
        self._depth -= 1
        if self._depth <= 0:
            self._depth = 0
            self.held_since = 0.0

    def acquire(self, blocking: bool = True, timeout: float = -1) -> bool:
        ok = self._lock.acquire(blocking, timeout)
        if ok:
            self._enter()
        return ok

    def release(self) -> None:
        self._leave()
        self._lock.release()

    def __enter__(self) -> "_TimedLock":
        if not self._lock.acquire(timeout=self.WAIT_SECONDS):
            raise RuntimeError("MT5 ocupado (carregando dados). Tentando de novo…")
        self._enter()
        return self

    def __exit__(self, *exc: object) -> None:
        self._leave()
        self._lock.release()


_LOCK = _TimedLock()
STUCK_SECONDS = 60.0
_WATCHDOG_ON = False


def stuck_for() -> float:
    """Ha quantos segundos a chamada atual ao MT5 esta presa (0 = nenhuma)."""
    import time as _time
    since = _LOCK.held_since
    return _time.monotonic() - since if since else 0.0


def start_stuck_watchdog(limit: float = STUCK_SECONDS) -> None:
    """Uma chamada ao MT5 que nunca volta (ex.: historico de um ativo novo) prendia o conector para sempre e o
    Apex ficava em "Demonstracao". O vigia encerra o conector; o Apex abre outro sozinho em segundos."""
    import time as _time
    global _WATCHDOG_ON
    if _WATCHDOG_ON:
        return
    _WATCHDOG_ON = True

    def loop() -> None:
        while True:
            _time.sleep(5)
            stuck = stuck_for()
            if stuck > limit:
                print(f"MT5 preso ha {stuck:.0f} s numa chamada: reiniciando o conector.", flush=True)
                os._exit(75)

    threading.Thread(target=loop, name="apex-mt5-vigia", daemon=True).start()
_INITIALIZED = False
_LAST_ERROR: str | None = None
_LAST_OK_AT = 0.0

TIMEFRAMES: dict[str, int] = {}
if mt5 is not None:
    # Todos os períodos do MT5.
    TIMEFRAMES = {
        name: getattr(mt5, f"TIMEFRAME_{name}")
        for name in ("M1", "M2", "M3", "M4", "M5", "M6", "M10", "M12", "M15", "M20", "M30",
                     "H1", "H2", "H3", "H4", "H6", "H8", "H12", "D1", "W1", "MN1")
        if hasattr(mt5, f"TIMEFRAME_{name}")
    }


_ACCOUNT_ID: tuple[int, str] | None = None
_LAST_INIT_AT = 0.0
# MT5 que o Apex usa agora (varios MT5 no mesmo PC: um por corretora). Vazio = o MT5 padrao do Windows.
_ACTIVE_PATH: str = os.getenv("MT5_PATH", "").strip()
_SELECTED: set[str] = set()


def _check_account_change() -> None:
    """Conta trocada no proprio MT5: esquece os nomes de ativos e o fuso da corretora anterior."""
    global _ACCOUNT_ID
    try:
        info = mt5.account_info() if mt5 is not None else None
    except Exception:
        return
    if info is None:
        return
    current = (int(getattr(info, "login", 0)), str(getattr(info, "server", "")))
    if _ACCOUNT_ID is not None and current != _ACCOUNT_ID:
        _RESOLVED.clear()
        _MISSING.clear()
        _SELECTED.clear()
        _BRIDGE_CTX.update(at=0.0, value=None)
        _OFFSET_CACHE.clear()
    _ACCOUNT_ID = current


def ensure_connected() -> tuple[bool, str | None]:
    """Attach to the locally installed MT5 terminal; never submits an order."""
    global _INITIALIZED, _LAST_ERROR

    if mt5 is None:
        _LAST_ERROR = "Pacote MetaTrader5 não instalado neste ambiente. Use Windows + Python 64-bit."
        return False, _LAST_ERROR
    if platform.system() != "Windows":
        _LAST_ERROR = "A integração oficial MetaTrader5/Python deve ser executada no Windows."
        return False, _LAST_ERROR

    if not _LOCK.acquire(timeout=3.0):
        # MT5 ocupado com outra chamada: se ja estava conectado, continua conectado.
        return (True, None) if _INITIALIZED else (False, "MT5 ocupado")
    try:
        try:
            terminal = mt5.terminal_info()
            if terminal is not None:
                _INITIALIZED = True
                _LAST_ERROR = None
                _check_account_change()
                return True, None

            # Reconectar (initialize) faz a janela do MT5 piscar: no maximo uma tentativa a cada 15 s.
            global _LAST_INIT_AT
            import time as _time
            if _time.time() - _LAST_INIT_AT < 15:
                return (False, _LAST_ERROR or "Reconectando ao MT5…")
            _LAST_INIT_AT = _time.time()
            terminal_path = _ACTIVE_PATH
            kwargs: dict[str, Any] = {"timeout": 10_000}
            if terminal_path:
                kwargs["path"] = terminal_path
            if not mt5.initialize(**kwargs):
                error = mt5.last_error()
                _LAST_ERROR = f"Não foi possível inicializar o MT5: {error}"
                _INITIALIZED = False
                return False, _LAST_ERROR

            _INITIALIZED = True
            _LAST_ERROR = None
            return True, None
        except Exception as exc:  # Keep API alive and report the connector fault.
            _LAST_ERROR = f"Falha ao consultar o terminal MT5: {exc}"
            _INITIALIZED = False
            return False, _LAST_ERROR
    finally:
        _LOCK.release()


def connected_terminal_path() -> str | None:
    """Pasta do MT5 em que este conector esta ligado agora (terminal_info().path)."""
    if mt5 is None or not _INITIALIZED:
        return None
    try:
        with _LOCK:
            info = mt5.terminal_info()
        folder = getattr(info, "path", None) if info is not None else None
        return os.path.join(str(folder), "terminal64.exe") if folder else None
    except Exception:  # noqa: BLE001
        return None


def active_path() -> str:
    return _ACTIVE_PATH


def set_active_path(path: str) -> None:
    """So define qual MT5 usar na proxima conexao (na partida do conector)."""
    global _ACTIVE_PATH
    _ACTIVE_PATH = path.strip()


def use_terminal(path: str, timeout_ms: int = 20_000) -> tuple[bool, str | None]:
    """Passa a usar outro MT5 aberto neste PC (cada um ja logado na sua conta, com a sua BoletaRisco).

    Nao faz login nem mexe no MT5 anterior: ele continua aberto e operando. So troca a qual terminal
    o conector esta ligado. Se o MT5 escolhido estiver fechado, o proprio MetaTrader5 o abre.
    """
    global _ACTIVE_PATH, _INITIALIZED, _LAST_ERROR, _LAST_STATUS, _ACCOUNT_ID, _LAST_INIT_AT
    if mt5 is None:
        return False, "Pacote MetaTrader5 não instalado neste ambiente."
    import time as _time
    with _LOCK:
        try:
            mt5.shutdown()
        except Exception:  # noqa: BLE001 - desligar o anterior nunca impede a troca
            pass
        _ACTIVE_PATH = path.strip()
        _INITIALIZED = False
        _LAST_STATUS = None
        _ACCOUNT_ID = None
        _RESOLVED.clear(); _MISSING.clear(); _SELECTED.clear(); _OFFSET_CACHE.clear(); _PREV_CLOSE.clear()
        _BRIDGE_CTX.update(at=0.0, value=None)
        _LAST_INIT_AT = _time.time()
        try:
            ok = bool(mt5.initialize(path=_ACTIVE_PATH, timeout=int(timeout_ms)))
        except Exception as exc:  # noqa: BLE001
            ok = False
            _LAST_ERROR = f"Falha ao abrir o MT5: {exc}"
        if not ok:
            if _LAST_ERROR is None or not _LAST_ERROR.startswith("Falha"):
                _LAST_ERROR = f"Não foi possível ligar ao MT5 {path}: {mt5.last_error()}"
            return False, _LAST_ERROR
        _INITIALIZED = True
        _LAST_ERROR = None
        return True, None


_LAST_STATUS: dict[str, Any] | None = None


def status() -> dict[str, Any]:
    """Estado do MT5. Se o MT5 estiver ocupado (ex.: baixando o historico do mensal), devolve o ultimo
    estado conhecido em vez de esperar: assim o Apex nao acha que a conta caiu."""
    global _LAST_STATUS, _LAST_OK_AT
    import time as _time
    if _LAST_STATUS is not None and _LAST_STATUS.get("connected"):
        if not _LOCK.acquire(timeout=0.8):
            return {**_LAST_STATUS, "busy": True}
        _LOCK.release()
    try:
        result = _status_now()
    except RuntimeError:
        # MT5 ocupado no meio da leitura: segue com o ultimo estado bom.
        if _LAST_STATUS is not None and _LAST_STATUS.get("connected"):
            return {**_LAST_STATUS, "busy": True}
        raise
    now = _time.monotonic()
    if result.get("connected"):
        _LAST_OK_AT = now
    elif _LAST_STATUS is not None and _LAST_STATUS.get("connected") and now - _LAST_OK_AT < 20:
        # Uma leitura "desconectado" logo depois de estar conectado quase sempre e o MT5 ocupado
        # (baixando historico do diario/semanal). Nao derruba a conta por ate 20 s.
        return {**_LAST_STATUS, "busy": True}
    _LAST_STATUS = result
    return result


def status_if_busy() -> dict[str, Any] | None:
    """Ultimo estado bom, na hora, quando o MT5 esta ocupado com outra chamada; None se estiver livre."""
    if _LAST_STATUS is None or not _LAST_STATUS.get("connected"):
        return None
    if _LOCK.acquire(blocking=False):
        _LOCK.release()
        return None
    return {**_LAST_STATUS, "busy": True}


def _status_now() -> dict[str, Any]:
    connected, error = ensure_connected()
    if not connected or mt5 is None:
        return {"connected": False, "message": error or _LAST_ERROR or "MT5 offline"}

    with _LOCK:
        terminal = mt5.terminal_info()
        account = mt5.account_info()
        if terminal is None:
            return {"connected": False, "message": str(mt5.last_error())}

        masked_login = None
        if account is not None:
            login_text = str(account.login)
            masked_login = f"••••{login_text[-4:]}"

        return {
            "connected": bool(getattr(terminal, "connected", True)),
            "terminal": getattr(terminal, "name", "MetaTrader 5"),
            "company": getattr(terminal, "company", None),
            "server": getattr(account, "server", None) if account is not None else None,
            "account_currency": getattr(account, "currency", None) if account is not None else None,
            "masked_login": masked_login,
            "trade_mode": _trade_mode_name(getattr(account, "trade_mode", None)) if account is not None else "UNKNOWN",
            # Botao "Algo Trading" do MT5: desligado, nenhuma EA (nem a BoletaRisco) consegue operar.
            "algo_trading": bool(getattr(terminal, "trade_allowed", True)),
            "message": None,
        }


def account_live() -> dict[str, Any] | None:
    """Saldo, patrimônio e margem agora (para o topo do Apex, como a aba Negociação do MT5)."""
    if mt5 is None:
        return None
    with _LOCK:
        account = mt5.account_info()
    if account is None:
        return None
    return {
        "currency": account.currency,
        "balance": round(float(account.balance), 2),
        "equity": round(float(account.equity), 2),
        "profit": round(float(account.profit), 2),
        "margin": round(float(account.margin), 2),
        "margin_free": round(float(account.margin_free), 2),
        "margin_level": round(float(getattr(account, "margin_level", 0.0) or 0.0), 1),
        "leverage": int(getattr(account, "leverage", 0) or 0),
    }


def account_info() -> dict[str, Any]:
    connected, error = ensure_connected()
    if not connected or mt5 is None:
        raise RuntimeError(error or "MT5 desconectado")
    with _LOCK:
        account = mt5.account_info()
        if account is None:
            raise RuntimeError(f"account_info indisponível: {mt5.last_error()}")
        login_text = str(account.login)
        return {
            "login": int(account.login),
            "name": str(getattr(account, "name", "")),
            "company": str(getattr(account, "company", "")),
            "login_masked": f"••••{login_text[-4:]}",
            "server": account.server,
            "currency": account.currency,
            "balance": float(account.balance),
            "equity": float(account.equity),
            "margin": float(account.margin),
            "margin_free": float(account.margin_free),
            "profit": float(account.profit),
            "leverage": int(account.leverage),
            "trade_mode": _trade_mode_name(getattr(account, "trade_mode", None)),
        }


def _trade_mode_name(mode: Any) -> str:
    if mt5 is None or mode is None:
        return "UNKNOWN"
    if mode == mt5.ACCOUNT_TRADE_MODE_DEMO:
        return "DEMO"
    if mode == mt5.ACCOUNT_TRADE_MODE_CONTEST:
        return "CONTEST"
    if mode == mt5.ACCOUNT_TRADE_MODE_REAL:
        return "REAL"
    return "UNKNOWN"


def trading_capabilities() -> dict[str, Any]:
    connected, error = ensure_connected()
    enabled_by_operator = os.getenv("APEX_ENABLE_DEMO_TRADING", "false").strip().lower() in {"1", "true", "yes", "on"}
    if not connected or mt5 is None:
        return {"connected": False, "account_is_demo": False, "enabled": False, "trade_mode": "UNKNOWN", "reason": error or "MT5 desconectado"}
    with _LOCK:
        account = mt5.account_info()
        terminal = mt5.terminal_info()
        if account is None or terminal is None:
            return {"connected": False, "account_is_demo": False, "enabled": False, "trade_mode": "UNKNOWN", "reason": f"Não foi possível ler a conta: {mt5.last_error()}"}
        mode = _trade_mode_name(getattr(account, "trade_mode", None))
        account_is_demo = mode == "DEMO"
        login_text = str(account.login)
        enabled = bool(enabled_by_operator and account_is_demo and getattr(terminal, "trade_allowed", False) and getattr(account, "trade_allowed", True))
        reason = None
        if not account_is_demo:
            reason = "Por segurança, o envio direto do Apex só aceita contas DEMO."
        elif not enabled_by_operator:
            reason = "Envio de ordens desativado. Após confirmar que o MT5 está em uma conta DEMO, habilite APEX_ENABLE_DEMO_TRADING=true no arquivo backend/.env."
        elif not getattr(terminal, "trade_allowed", False) or not getattr(account, "trade_allowed", True):
            reason = "O terminal ou a conta MT5 está com a negociação permitida desativada."
        return {
            "connected": bool(getattr(terminal, "connected", True)),
            "account_is_demo": account_is_demo,
            "enabled": enabled,
            "trade_mode": mode,
            "server": str(getattr(account, "server", "")),
            "company": str(getattr(terminal, "company", "")),
            "login_masked": f"••••{login_text[-4:]}",
            "balance": float(account.balance),
            "equity": float(account.equity),
            "currency": str(account.currency),
            "reason": reason,
        }


def send_demo_order(
    symbol: str,
    order_type: str,
    volume: float,
    entry_price: float | None = None,
    stop_loss: float | None = None,
    take_profit: float | None = None,
    deviation: int = 20,
) -> dict[str, Any]:
    """Submit a market or pending order only on an explicitly enabled DEMO account."""
    capabilities = trading_capabilities()
    if not capabilities.get("enabled"):
        raise RuntimeError(str(capabilities.get("reason") or "Execução não autorizada"))
    if mt5 is None:
        raise RuntimeError("MetaTrader5 indisponível")

    normalized_type = order_type.strip().upper()
    order_types = {
        "BUY_MARKET": mt5.ORDER_TYPE_BUY,
        "SELL_MARKET": mt5.ORDER_TYPE_SELL,
        "BUY_LIMIT": mt5.ORDER_TYPE_BUY_LIMIT,
        "SELL_LIMIT": mt5.ORDER_TYPE_SELL_LIMIT,
        "BUY_STOP": mt5.ORDER_TYPE_BUY_STOP,
        "SELL_STOP": mt5.ORDER_TYPE_SELL_STOP,
    }
    if normalized_type not in order_types:
        raise ValueError("Tipo de ordem não suportado")
    if volume <= 0:
        raise ValueError("O volume precisa ser maior que zero")

    is_buy = normalized_type.startswith("BUY_")
    is_market = normalized_type.endswith("_MARKET")
    side = "BUY" if is_buy else "SELL"

    with _LOCK:
        symbol = _select_symbol(symbol)
        info = mt5.symbol_info(symbol)
        tick_info = mt5.symbol_info_tick(symbol)
        account = mt5.account_info()
        terminal = mt5.terminal_info()
        if info is None or tick_info is None or account is None or terminal is None:
            raise RuntimeError(f"Não foi possível consultar {symbol}: {mt5.last_error()}")
        if _trade_mode_name(getattr(account, "trade_mode", None)) != "DEMO":
            raise RuntimeError("A conta conectada não é DEMO. Ordem bloqueada pelo Apex.")
        if not getattr(terminal, "trade_allowed", False) or not getattr(account, "trade_allowed", True):
            raise RuntimeError("O MetaTrader 5 não está autorizando negociação nesta sessão.")
        if getattr(info, "trade_mode", mt5.SYMBOL_TRADE_MODE_DISABLED) == mt5.SYMBOL_TRADE_MODE_DISABLED:
            raise RuntimeError(f"Negociação não permitida para {symbol}")

        min_volume = Decimal(str(info.volume_min))
        max_volume = Decimal(str(info.volume_max))
        step = Decimal(str(info.volume_step))
        requested_volume = Decimal(str(volume))
        if requested_volume < min_volume or requested_volume > max_volume:
            raise ValueError(f"Volume fora do intervalo do ativo: mínimo {min_volume}, máximo {max_volume}")
        if step > 0 and (requested_volume / step) % 1 != 0:
            raise ValueError(f"Volume deve respeitar o passo de {step}")

        bid = float(tick_info.bid)
        ask = float(tick_info.ask)
        if bid <= 0 or ask <= 0:
            raise RuntimeError("Cotação Bid/Ask inválida para o ativo")
        if is_market:
            price = ask if is_buy else bid
            action = mt5.TRADE_ACTION_DEAL
        else:
            if entry_price is None or entry_price <= 0:
                raise ValueError("Informe o preço de entrada para uma ordem pendente")
            price = float(entry_price)
            action = mt5.TRADE_ACTION_PENDING
            if normalized_type == "BUY_LIMIT" and price >= ask:
                raise ValueError("Buy Limit precisa ficar abaixo do Ask atual")
            if normalized_type == "SELL_LIMIT" and price <= bid:
                raise ValueError("Sell Limit precisa ficar acima do Bid atual")
            if normalized_type == "BUY_STOP" and price <= ask:
                raise ValueError("Buy Stop precisa ficar acima do Ask atual")
            if normalized_type == "SELL_STOP" and price >= bid:
                raise ValueError("Sell Stop precisa ficar abaixo do Bid atual")

        sl = float(stop_loss or 0)
        tp = float(take_profit or 0)
        if sl and ((is_buy and sl >= price) or (not is_buy and sl <= price)):
            raise ValueError("Stop Loss está do lado incorreto do preço de entrada")
        if tp and ((is_buy and tp <= price) or (not is_buy and tp >= price)):
            raise ValueError("Take Profit está do lado incorreto do preço de entrada")
        point = float(info.point or 0)
        minimum_distance = float(getattr(info, "trade_stops_level", 0)) * point
        if minimum_distance > 0:
            if sl and abs(price - sl) < minimum_distance:
                raise ValueError(f"Stop Loss muito próximo. Distância mínima: {minimum_distance}")
            if tp and abs(price - tp) < minimum_distance:
                raise ValueError(f"Take Profit muito próximo. Distância mínima: {minimum_distance}")
        tick_size = float(getattr(info, "trade_tick_size", 0) or point or 0)
        if tick_size > 0:
            for label, value in (("entrada", price), ("Stop Loss", sl), ("Take Profit", tp)):
                if value and abs((value / tick_size) - round(value / tick_size)) > 1e-6:
                    raise ValueError(f"Preço de {label} não respeita o tick size do ativo ({tick_size}).")

        # Pending orders use RETURN; market orders honor the symbol's supported FOK/IOC modes.
        filling = mt5.ORDER_FILLING_RETURN
        if is_market:
            filling_mode = int(getattr(info, "filling_mode", 0))
            if filling_mode & getattr(mt5, "SYMBOL_FILLING_FOK", 1):
                filling = mt5.ORDER_FILLING_FOK
            elif filling_mode & getattr(mt5, "SYMBOL_FILLING_IOC", 2):
                filling = mt5.ORDER_FILLING_IOC

        request: dict[str, Any] = {
            "action": action,
            "symbol": symbol,
            "volume": float(requested_volume),
            "type": order_types[normalized_type],
            "price": round(price, int(info.digits)),
            "sl": round(sl, int(info.digits)) if sl else 0.0,
            "tp": round(tp, int(info.digits)) if tp else 0.0,
            "deviation": max(0, min(int(deviation), 100)),
            "magic": 260514,
            "comment": "Apex Terminal DEMO",
            "type_time": mt5.ORDER_TIME_GTC,
            "type_filling": filling,
        }
        result = mt5.order_send(request)
        if result is None:
            raise RuntimeError(f"MT5 não retornou resultado: {mt5.last_error()}")
        success_codes = {mt5.TRADE_RETCODE_DONE, mt5.TRADE_RETCODE_PLACED, getattr(mt5, 'TRADE_RETCODE_DONE_PARTIAL', -1)}
        if result.retcode not in success_codes:
            raise RuntimeError(f"MT5 recusou a ordem ({result.retcode}): {getattr(result, 'comment', 'sem detalhe')}")
        return {
            "ok": True,
            "order": int(getattr(result, "order", 0)),
            "deal": int(getattr(result, "deal", 0)),
            "retcode": int(result.retcode),
            "comment": str(getattr(result, "comment", "")),
            "price": float(getattr(result, "price", price)),
            "volume": float(getattr(result, "volume", requested_volume)),
            "message": f"Ordem {side} enviada à conta DEMO {capabilities.get('login_masked', '')}.",
        }


def resolve(symbol: str) -> str:
    connected, error = ensure_connected()
    if not connected or mt5 is None:
        raise RuntimeError(error or "MT5 desconectado")
    with _LOCK:
        try:
            # Habilita no Market Watch: sem isso o MT5 nao da cotacao e a ordem nao sai (ex.: DAX escondido).
            return _select_symbol(symbol)
        except RuntimeError:
            return resolve_symbol(symbol)


_OFFSET_CACHE: dict[str, Any] = {}


def _offset_cache_file() -> str:
    base = os.path.dirname(os.getenv("APEX_ENV_FILE", "")) or os.path.join(os.path.dirname(__file__), "..")
    return os.path.join(base, "server_offset.json")


def _ny_close_offset(now: float) -> int:
    """Padrao das mesas/corretoras 'fechamento de NY': servidor = Nova York + 7 h."""
    try:
        from datetime import datetime, timezone
        from zoneinfo import ZoneInfo

        ny = datetime.fromtimestamp(now, tz=timezone.utc).astimezone(ZoneInfo("America/New_York"))
        return int(ny.utcoffset().total_seconds()) + 7 * 3600
    except Exception:
        return 2 * 3600


def server_offset() -> dict[str, Any]:
    """Diferenca (s) entre o horario do servidor da corretora e o UTC real. So muda rotulos no Apex."""
    import json
    import time as _time

    now = _time.time()
    connected, _ = ensure_connected()
    if connected and mt5 is not None:
        with _LOCK:
            newest = None
            for item in (mt5.symbols_get() or [])[:400]:
                if not getattr(item, "visible", False):
                    continue
                tick_info = mt5.symbol_info_tick(item.name)
                if tick_info is None:
                    continue
                tick_time = float(getattr(tick_info, "time_msc", 0)) / 1000 or float(tick_info.time)
                if newest is None or tick_time > newest:
                    newest = tick_time
        if newest:
            diff = newest - now
            offset = int(round(diff / 900) * 900)
            # Tick com menos de 5 minutos: o mercado esta aberto e a medida e confiavel.
            if abs(diff - offset) < 300 and abs(offset) <= 14 * 3600:
                _OFFSET_CACHE.update(offset=offset, measured=now)
                try:
                    with open(_offset_cache_file(), "w", encoding="utf-8") as handle:
                        json.dump({"offset": offset, "measured": now}, handle)
                except OSError:
                    pass
                return {"offset_seconds": offset, "source": "tick"}
    if not _OFFSET_CACHE:
        try:
            with open(_offset_cache_file(), encoding="utf-8") as handle:
                _OFFSET_CACHE.update(json.load(handle))
        except (OSError, ValueError):
            pass
    if _OFFSET_CACHE.get("offset") is not None and now - float(_OFFSET_CACHE.get("measured", 0)) < 10 * 86400:
        return {"offset_seconds": int(_OFFSET_CACHE["offset"]), "source": "cache"}
    return {"offset_seconds": _ny_close_offset(now), "source": "default"}


def _calc_tick_value(real: str, info: Any, tick_size: float) -> float | None:
    """Valor de 1 tick para 1 lote pela conta do proprio MT5 (order_calc_profit), igual a BoletaRisco.
    O trade_tick_value de alguns indices/CFDs vem desatualizado ou sem a conversao de moeda;
    o calculo do MT5 e o mesmo que ele usa para o lucro real."""
    calc = getattr(mt5, "order_calc_profit", None)
    if calc is None or tick_size <= 0:
        return None
    tick = mt5.symbol_info_tick(real) if hasattr(mt5, "symbol_info_tick") else None
    price = float(getattr(tick, "bid", 0) or getattr(tick, "last", 0) or getattr(info, "bid", 0) or 0)
    if price <= 0:
        return None
    ticks = max(1.0, round(price * 0.01 / tick_size))  # 1% do preco, em ticks inteiros
    distance = ticks * tick_size
    try:
        loss = calc(getattr(mt5, "ORDER_TYPE_BUY", 0), real, 1.0, price, price - distance)
    except Exception:  # noqa: BLE001
        return None
    if loss is None or not loss < 0:
        return None
    return abs(float(loss)) / ticks


def symbol_spec(symbol: str) -> dict[str, Any]:
    """Especificacoes do ativo e saldo da conta, para calcular lote e valores da ferramenta Long/Short."""
    connected, error = ensure_connected()
    if not connected or mt5 is None:
        raise RuntimeError(error or "MT5 desconectado")
    with _LOCK:
        real = _select_symbol(symbol)
        info = mt5.symbol_info(real)
        account = mt5.account_info()
        if info is None:
            raise RuntimeError(f"Especificacao indisponivel para {real}: {mt5.last_error()}")
        tick_size = float(getattr(info, "trade_tick_size", 0) or getattr(info, "point", 0) or 0)
        tick_value = float(getattr(info, "trade_tick_value_loss", 0) or getattr(info, "trade_tick_value", 0) or 0)
        calc = _calc_tick_value(real, info, tick_size)
        if calc:
            tick_value = calc
        return {
            "symbol": symbol,
            "broker_symbol": real,
            "digits": int(getattr(info, "digits", 5)),
            "tick_size": tick_size,
            "tick_value": tick_value,
            "contract_size": float(getattr(info, "trade_contract_size", 0) or 0),
            "volume_min": float(getattr(info, "volume_min", 0.01) or 0.01),
            "volume_max": float(getattr(info, "volume_max", 100) or 100),
            "volume_step": float(getattr(info, "volume_step", 0.01) or 0.01),
            "currency": str(getattr(account, "currency", "USD")) if account is not None else "USD",
            "balance": float(getattr(account, "balance", 0)) if account is not None else None,
        }


_NOT_SERVERS = {"default", "signals", "custom", "symbols", "history", "trades", "mail", "news"}


def known_servers() -> list[str]:
    """Servidores que este MT5 ja conhece (pastas em <dados>/bases): so nesses o login pelo Apex funciona."""
    connected, error = ensure_connected()
    if not connected or mt5 is None:
        raise RuntimeError(error or "MT5 desconectado")
    with _LOCK:
        info = mt5.terminal_info()
        account = mt5.account_info()
    found: set[str] = set()
    data_path = str(getattr(info, "data_path", "") or "")
    bases = os.path.join(data_path, "bases") if data_path else ""
    if bases and os.path.isdir(bases):
        for name in os.listdir(bases):
            if os.path.isdir(os.path.join(bases, name)) and name.lower() not in _NOT_SERVERS:
                found.add(name)
    if account is not None and getattr(account, "server", ""):
        found.add(str(account.server))
    return sorted(found, key=str.lower)


def login_account(login: int, server: str, password: str | None = None) -> dict[str, Any]:
    """Troca a conta do MT5 aberto (como em Arquivo > Conectar). Sem senha, o MT5 usa a senha que ele ja salvou."""
    connected, error = ensure_connected()
    if not connected or mt5 is None:
        raise RuntimeError(error or "MT5 desconectado")
    with _LOCK:
        kwargs: dict[str, Any] = {"server": server, "timeout": 20_000}
        if password:
            kwargs["password"] = password
        if not mt5.login(int(login), **kwargs):
            code = mt5.last_error()
            try:
                known = [name.lower() for name in known_servers()]
            except Exception:  # lista e so uma dica: nunca esconde o erro do login
                known = []
            if isinstance(code, tuple) and code and code[0] == -7:
                raise RuntimeError(
                    f"O servidor de {server} não aceita entrar sem a senha (ou pede código OTP/certificado). "
                    "Digite a senha e clique em 'Salvar e entrar'. Com OTP, entre pelo próprio MT5. "
                    "Usando um MT5 para cada conta (lista 'MT5 neste PC'), você não precisa trocar de conta.")
            if known and server.lower() not in known:
                hint = (" O MT5 ainda nao conhece esse servidor. Faca uma vez no MT5: Arquivo > Abrir uma conta > procure a"
                        " empresa > 'Conectar-se a uma conta de negociacao existente' > login, senha e servidor."
                        " Depois disso o Apex troca para essa conta sozinho.")
            else:
                hint = "" if password else " Se a senha nao estiver salva no MT5, informe a senha."
            raise RuntimeError(f"O MT5 nao conseguiu entrar na conta {login} ({server}): {code}.{hint}")
        _RESOLVED.clear()  # nomes dos ativos mudam de uma corretora para outra
        _OFFSET_CACHE.clear()
        account = mt5.account_info()
        return {
            "ok": True,
            "login": int(getattr(account, "login", login)),
            "server": str(getattr(account, "server", server)),
            "name": str(getattr(account, "name", "")),
            "company": str(getattr(account, "company", "")),
            "trade_mode": _trade_mode_name(getattr(account, "trade_mode", None)),
            "balance": float(getattr(account, "balance", 0)),
            "currency": str(getattr(account, "currency", "")),
        }


_BRIDGE_CTX: dict[str, Any] = {"at": 0.0, "value": None}


def bridge_context() -> tuple[int, str]:
    """Login da conta aberta e a pasta Common\\Files do terminal, usada pela ponte com a BoletaRisco.
    Fica em cache por 5 s e, com o MT5 ocupado, usa o ultimo valor: a boleta nao "perde" a EA a toa."""
    import time as _time
    cached = _BRIDGE_CTX["value"]
    if cached is not None and _time.time() - _BRIDGE_CTX["at"] < 5:
        return cached
    try:
        value = _bridge_context_now()
    except RuntimeError:
        if cached is not None:
            return cached
        raise
    _BRIDGE_CTX.update(at=_time.time(), value=value)
    return value


def _bridge_context_now() -> tuple[int, str]:
    connected, error = ensure_connected()
    if not connected or mt5 is None:
        raise RuntimeError(error or "MT5 desconectado")
    with _LOCK:
        account = mt5.account_info()
        terminal = mt5.terminal_info()
        if account is None or terminal is None:
            raise RuntimeError(f"Nao foi possivel ler a conta/terminal: {mt5.last_error()}")
        override = os.getenv("APEX_COMMON_FILES", "").strip()
        common = override or os.path.join(str(getattr(terminal, "commondata_path", "")), "Files")
        return int(account.login), common


_CURRENCIES = {"USD", "EUR", "GBP", "JPY", "CHF", "AUD", "NZD", "CAD", "SEK", "NOK", "DKK", "PLN", "HUF", "CZK",
               "TRY", "ZAR", "MXN", "SGD", "HKD", "CNH", "BRL", "ILS", "THB", "RUB"}
_CRYPTO = ("BTC", "ETH", "XRP", "LTC", "SOL", "ADA", "DOGE", "DOT", "BNB", "AVAX", "LINK", "BCH", "XLM", "TRX", "SHIB", "MATIC", "UNI")
_INDEX = ("US30", "US100", "US500", "NAS", "SPX", "SP500", "DJ", "DOW", "USTEC", "GER", "DAX", "DE40", "UK100", "FTSE", "JP225",
          "NIKKEI", "AUS200", "FRA40", "CAC", "EU50", "STOXX", "HK50", "HSI", "CHINA", "ESP35", "IBEX", "VIX", "US2000", "RUSSELL")
_COMMODITY = ("XAU", "XAG", "XPT", "XPD", "GOLD", "SILVER", "OIL", "WTI", "BRENT", "UKOIL", "USOIL", "NGAS", "NATGAS", "COPPER",
              "XCU", "COFFEE", "COCOA", "SUGAR", "CORN", "WHEAT", "SOY", "COTTON")


def categorize(name: str, path: str = "", description: str = "") -> str:
    """Categoria do catalogo (como no TV): pela pasta do MT5 e, se preciso, pelo nome do ativo."""
    p = path.lower()
    n = re.sub(r"[^A-Z0-9]", "", name.upper())
    if any(word in p for word in ("crypto", "cripto", "coin")):
        return "crypto"
    if any(word in p for word in ("forex", "currenc", "moeda", "fx\\", "fx/", "majors", "minors", "exotic")):
        return "forex"
    if any(word in p for word in ("metal", "energ", "commodit", "agri", "soft")):
        return "commodities"
    if any(word in p for word in ("indic", "index", "indices", "índice", "cash")):
        return "indices"
    if any(word in p for word in ("future", "futur")):
        return "futures"
    if any(word in p for word in ("etf", "fund", "fundo", "fii")):
        return "funds"
    if any(word in p for word in ("bond", "treasur", "tesouro", "titulo", "título")):
        return "bonds"
    if any(word in p for word in ("option", "opç", "opc")):
        return "options"
    if any(word in p for word in ("stock", "share", "acoes", "ações", "equit", "nasdaq", "nyse", "b3", "bovespa")):
        return "stocks"
    if n.startswith(_CRYPTO) or any(c in n for c in ("BTC", "ETH")):
        return "crypto"
    if n.startswith(_COMMODITY):
        return "commodities"
    if n.startswith(_INDEX):
        return "indices"
    if len(n) >= 6 and n[:3] in _CURRENCIES and n[3:6] in _CURRENCIES:
        return "forex"
    return "other"


def symbols(search: str = "", limit: int = 250) -> list[dict[str, Any]]:
    connected, error = ensure_connected()
    if not connected or mt5 is None:
        raise RuntimeError(error or "MT5 desconectado")
    with _LOCK:
        found = mt5.symbols_get()
        if found is None:
            raise RuntimeError(f"symbols_get indisponível: {mt5.last_error()}")
        needle = search.casefold().strip()
        result = []
        for item in found:
            name = str(item.name)
            if needle and needle not in name.casefold():
                continue
            result.append({
                "name": name,
                "description": str(getattr(item, "description", "")),
                "category": categorize(name, str(getattr(item, "path", "")), str(getattr(item, "description", ""))),
                "path": str(getattr(item, "path", "")),
                "visible": bool(getattr(item, "visible", False)),
                "digits": int(getattr(item, "digits", 0)),
            })
            if len(result) >= limit:
                break
    # DXY calculado pelos pares da corretora quando ela nao tem o indice.
    if not needle or "dxy" in needle or "dolar" in needle or "dollar" in needle:
        if not any(dxy.is_dxy(item["name"]) for item in result) and all(_has_symbol(p) for p in ("EURUSD", "USDJPY", "GBPUSD", "USDCAD", "USDCHF")):
            result.insert(0, {"name": "DXY", "description": "Índice do Dólar (calculado com os pares da corretora)", "category": "indices",
                              "path": "Apex\\Índices", "visible": True, "digits": 3})
    return result


# Nomes alternativos comuns entre corretoras e mesas (o Apex usa os nomes da esquerda). Sem siglas de 2 letras:
# "SB" (acucar) casaria com SBUX (acao) numa corretora sem acucar.
SYMBOL_ALIASES: dict[str, list[str]] = {
    "US100": ["US100", "NAS100", "USTEC", "NDX100", "NQ100", "NASDAQ", "USTECH100", "NASDAQ100", "USTECH"],
    "US500": ["US500", "SPX500", "SP500", "US500CASH", "SPX", "USA500"],
    "US30": ["US30", "DJ30", "WALLST30", "DOW30", "USA30", "DJI30", "WS30"],
    "US2000": ["US2000", "RUSSELL2000", "US2K", "RTY", "USSC2000"],
    "GER40": ["GER40", "DE40", "DAX40", "GER30", "DE30", "DAX", "GERMANY40"],
    "UK100": ["UK100", "FTSE100", "FTSE", "UKX"],
    "FRA40": ["FRA40", "FR40", "CAC40", "F40", "FRANCE40"],
    "EU50": ["EU50", "EUSTX50", "STOXX50", "STOXX50E", "EUROSTOXX50", "EUR50"],
    "ESP35": ["ESP35", "SPA35", "IBEX35", "ES35"],
    "JP225": ["JP225", "JPN225", "NIKKEI225", "NIKKEI", "JAPAN225", "NI225"],
    "HK50": ["HK50", "HSI50", "HSI", "HONGKONG50", "HK33"],
    "AUS200": ["AUS200", "AU200", "ASX200", "AUSTRALIA200"],
    "XAUUSD": ["XAUUSD", "GOLD", "GOLDUSD"],
    "XAGUSD": ["XAGUSD", "SILVER", "SILVERUSD"],
    "XPTUSD": ["XPTUSD", "PLATINUM"],
    "XPDUSD": ["XPDUSD", "PALLADIUM"],
    "USOIL": ["USOIL", "WTI", "XTIUSD", "CRUDEOIL", "OILUSD", "CLOIL", "USCRUDE", "WTIUSD", "SPOTCRUDE", "WTICO", "WTICOUSD", "CRUDE"],
    "UKOIL": ["UKOIL", "BRENT", "XBRUSD", "BRENTOIL", "UKBRENT", "SPOTBRENT", "BCO", "BCOUSD"],
    "NATGAS": ["NATGAS", "XNGUSD", "NGAS", "NATURALGAS", "NATGASUSD"],
    "COPPER": ["COPPER", "XCUUSD", "COPPERUSD"],
    "CORN": ["CORN", "CORNUSD"],
    "WHEAT": ["WHEAT", "WHEATUSD"],
    "SOYBEAN": ["SOYBEAN", "SOYBEANS", "SOYBN", "SOYBNUSD"],
    "SUGAR": ["SUGAR", "SUGARUSD"],
    "COFFEE": ["COFFEE", "COFFEEUSD"],
    "COCOA": ["COCOA", "COCOAUSD"],
    "CN50": ["CN50", "CHINA50", "CHINAA50", "CHN50"],
    "SWI20": ["SWI20", "SMI", "CH20", "SWISS20", "SMI20"],
    "NETH25": ["NETH25", "AEX", "NL25", "AEX25"],
    "DXY": ["DXY", "USDX", "USDINDEX", "DOLLARINDEX"],
    "BTCUSD": ["BTCUSD", "BITCOIN", "BTCUSDT", "XBTUSD"],
    "ETHUSD": ["ETHUSD", "ETHEREUM", "ETHUSDT"],
}


def _aliases(name: str) -> list[str]:
    """Todos os nomes do mesmo ativo, em qualquer sentido (NAS100 -> US100, USTEC...; GOLD -> XAUUSD...)."""
    key = _norm(name)
    if key in SYMBOL_ALIASES:
        return SYMBOL_ALIASES[key]
    for names in SYMBOL_ALIASES.values():
        if key in (_norm(n) for n in names):
            return [name, *[n for n in names if _norm(n) != key]]
    return [name]
_RESOLVED: dict[str, str] = {}


def _tradeable(info: Any) -> bool:
    """Aceita abrir posicao: nao esta desligado nem em 'so fechamento' (SYMBOL_TRADE_MODE 0 e 3)."""
    mode = getattr(info, "trade_mode", 4)
    off = {getattr(mt5, "SYMBOL_TRADE_MODE_DISABLED", 0), getattr(mt5, "SYMBOL_TRADE_MODE_CLOSEONLY", 3)}
    return not isinstance(mode, int) or mode not in off


def _norm(name: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", name.upper())


def _core_name(symbol: str) -> str | None:
    """Nome sem o sufixo de OUTRA corretora: GBPJPY.sml -> GBPJPY, EURUSDm -> EURUSD, US100.cash -> US100.
    Assim o grafico de uma corretora manda a ordem certa para a outra."""
    core = re.split(r"[._\-+#!]", symbol.strip(), maxsplit=1)[0]
    match = re.fullmatch(r"([A-Z0-9]{3,})[a-z]{1,4}", core)
    if match:
        core = match.group(1)
    return core if core and core != symbol else None


_QUOTE_CCY = ("USD", "EUR", "GBP", "JPY", "AUD", "HKD", "CAD", "CHF", "CNH", "SGD")


def _name_candidates(symbol: str) -> list[str]:
    """Nomes para procurar na outra corretora: o pedido, sem o sufixo e sem a moeda no fim dos indices e
    commodities (NAS100USD -> NAS100, DE30EUR -> DE30, WTICOUSD -> WTICO). Pares de 6 letras ficam inteiros."""
    out = [symbol]
    core = _core_name(symbol) or symbol
    out.append(core)
    upper = _norm(core)
    if len(upper) > 6:
        for ccy in _QUOTE_CCY:
            if upper.endswith(ccy) and len(upper) - 3 >= 2:
                out.append(upper[:-3])
                break
    return list(dict.fromkeys(n for n in out if n))


def resolve_symbol(symbol: str) -> str:
    """Nome real do ativo na corretora. Mesas costumam usar sufixos (EURUSD.x, EURUSD+, EURUSDm)."""
    if mt5 is None:
        raise RuntimeError("MetaTrader5 indisponível")
    cached = _RESOLVED.get(symbol)
    if cached and mt5.symbol_info(cached) is not None:
        return cached
    candidates = _name_candidates(symbol)
    fallback = None
    for name in candidates:
        info = mt5.symbol_info(name)
        if info is None:
            continue
        if _tradeable(info):
            _RESOLVED[symbol] = name
            return name
        fallback = fallback or name  # existe, mas travado para abrir: procura um irmao negociavel (GER40 -> GER40.cash)
    found = mt5.symbols_get()
    if not found:
        if fallback:
            return fallback
        raise ValueError(f"Ativo não encontrado na corretora: {symbol}")
    names = [alias for name in candidates for alias in _aliases(name)]
    wanted = list(dict.fromkeys(_norm(alias) for alias in names))
    best = None
    for item in found:
        name = str(item.name)
        norm = _norm(name)
        for rank, alias in enumerate(wanted):
            if norm.startswith(alias) and len(norm) - len(alias) <= 6:
                disabled = 0 if _tradeable(item) else 1
                # Preferencia: negociavel, nome da lista acima, visivel no Market Watch, sufixo mais curto.
                key = (disabled, rank, 0 if getattr(item, "visible", False) else 1, len(norm), name)
                if best is None or key < best[0]:
                    best = (key, name)
                break
    if best is None:
        best = _by_currencies(found, candidates)
    if best is None:
        raise ValueError(f"Ativo não encontrado na corretora: {symbol}. Confira o nome no Market Watch do MT5.")
    _RESOLVED[symbol] = best[1]
    return best[1]


def _by_currencies(found: Any, candidates: list[str]) -> tuple[tuple, str] | None:
    """Ultimo recurso para pares e metais: mesma moeda base e de lucro (GBP/JPY), qualquer que seja o nome."""
    pair = next((_norm(n) for n in candidates if re.fullmatch(r"[A-Z]{6}", _norm(n))), None)
    if not pair:
        return None
    base, quote = pair[:3], pair[3:]
    best = None
    for item in found:
        if str(getattr(item, "currency_base", "")).upper() != base or str(getattr(item, "currency_profit", "")).upper() != quote:
            continue
        name = str(item.name)
        disabled = getattr(item, "trade_mode", 1) == getattr(mt5, "SYMBOL_TRADE_MODE_DISABLED", 0)
        key = (0, 0 if getattr(item, "visible", False) else 1, 1 if disabled else 0, len(name), name)
        if best is None or key < best[0]:
            best = (key, name)
    return best


def _select_symbol(symbol: str) -> str:
    """Resolve o nome na corretora, habilita no Market Watch e devolve o nome real."""
    real = resolve_symbol(symbol)
    if real in _SELECTED:
        return real  # ja conferido: nao mexe no Market Watch de novo (evita o MT5 piscar)
    info = mt5.symbol_info(real)
    if info is None:
        raise ValueError(f"Ativo não encontrado no catálogo do MT5: {symbol}")
    if not info.visible and not mt5.symbol_select(real, True):
        raise RuntimeError(f"Não foi possível habilitar {real} no Market Watch: {mt5.last_error()}")
    _SELECTED.add(real)
    return real


_MISSING: dict[str, float] = {}


def _has_symbol(name: str) -> bool:
    """A corretora tem o ativo? Ausencias ficam em cache por 10 min (nao procurar a cada tick)."""
    import time as _time
    if name in _RESOLVED:
        return True
    if _time.time() - _MISSING.get(name, 0) < 600:
        return False
    try:
        with _LOCK:
            resolve_symbol(name)
        return True
    except (RuntimeError, ValueError):
        _MISSING[name] = _time.time()
        return False


_DXY_RATES: dict[tuple[Any, ...], tuple[float, list[dict[str, Any]]]] = {}
_DXY_TICK: dict[str, Any] = {"at": 0.0, "value": None}


def _real_dxy() -> bool:
    """Algumas corretoras tem o indice de verdade (DXY/USDX): nesse caso usa o delas."""
    return any(_has_symbol(name) for name in ("DXY", "USDX"))


def rates(symbol: str, timeframe: str, count: int = 300, before: int | None = None) -> list[dict[str, Any]]:
    if dxy.is_dxy(symbol) and not _real_dxy():
        import time as _time
        count = min(int(count), 1500)
        key = (timeframe.upper(), count, before)
        cached = _DXY_RATES.get(key)
        if cached and _time.time() - cached[0] < (5 if before is None else 300):
            return cached[1]
        bars, _approx = dxy.rates(lambda pair: _rates(pair, timeframe, count, before), _has_symbol)
        if len(_DXY_RATES) > 40:
            _DXY_RATES.clear()
        _DXY_RATES[key] = (_time.time(), bars)
        return bars
    return _rates(symbol, timeframe, count, before)


def _latest_rates(symbol: str, key: str, count: int) -> tuple[Any, str]:
    """Velas mais recentes, insistindo do jeito certo quando o MT5 devolve vazio.

    No diário/semanal/mensal isso acontece quando o MT5 ainda está baixando o histórico daquele período
    (a primeira chamada só dispara o download) ou quando a corretora tem menos velas do que o pedido.
    Tenta de novo por até ~4 s, pedindo menos velas a cada rodada, antes de desistir.
    """
    import time as _time
    # Primeiro insiste no pedido completo (MT5 baixando); depois pede menos (corretora com pouco histórico).
    counts = [count, count, count] + [c for c in (1000, 500, 300, 100) if c < count]
    deadline = _time.monotonic() + 4.0
    last_error: Any = None
    real = symbol
    attempt = 0
    while True:
        with _LOCK:
            real = _select_symbol(symbol)
            raw = mt5.copy_rates_from_pos(real, TIMEFRAMES[key], 0, counts[min(attempt, len(counts) - 1)])
            if raw is None or len(raw) == 0:
                last_error = mt5.last_error()
        if raw is not None and len(raw) > 0:
            return raw, real
        attempt += 1
        if _time.monotonic() >= deadline:
            break
        _time.sleep(0.35)  # fora da trava: o resto do Apex continua respondendo enquanto o MT5 baixa
    raise RuntimeError(f"O MT5 ainda não entregou as velas de {real} ({key}); normalmente ele está "
                       f"baixando o histórico na primeira vez (MT5: {last_error}).")


def _rates(symbol: str, timeframe: str, count: int = 300, before: int | None = None) -> list[dict[str, Any]]:
    """Candles mais recentes; com `before` (horario do servidor), os candles anteriores a ele (historico ao rolar)."""
    connected, error = ensure_connected()
    if not connected or mt5 is None:
        raise RuntimeError(error or "MT5 desconectado")
    key = timeframe.upper()
    if key not in TIMEFRAMES:
        raise ValueError(f"Timeframe não suportado: {timeframe}")
    count = max(20, min(int(count), 5000))
    if before:
        import time as _time
        # Velas antes de uma data (replay, histórico ao rolar, Trade Brain). Na primeira vez o MT5
        # pode só disparar o download daquele período e devolver vazio: insiste por até ~3 s.
        deadline = _time.monotonic() + 3.0
        while True:
            with _LOCK:
                symbol = _select_symbol(symbol)
                raw = mt5.copy_rates_from(symbol, TIMEFRAMES[key], datetime.fromtimestamp(int(before) - 1, tz=timezone.utc), count)
            if (raw is not None and len(raw) > 0) or _time.monotonic() >= deadline:
                break
            _time.sleep(0.35)  # fora da trava
        if raw is None:
            return []  # sem mais historico na corretora
    else:
        raw, symbol = _latest_rates(symbol, key, count)
    # Antes este "return" ficava dentro do "else": com `before` a função devolvia None
    # e o replay dizia "a corretora não tem velas nesse período".
    return [
        {
            "time": int(row["time"]),
            "open": float(row["open"]),
            "high": float(row["high"]),
            "low": float(row["low"]),
            "close": float(row["close"]),
        }
        for row in raw
        if not before or int(row["time"]) < int(before)
    ]


def tick(symbol: str) -> dict[str, Any]:
    connected, error = ensure_connected()
    if not connected or mt5 is None:
        raise RuntimeError(error or "MT5 desconectado")
    if dxy.is_dxy(symbol) and not _real_dxy():
        import time as _time
        # DXY ao vivo: no maximo 2 calculos por segundo (7 pares = 7 consultas ao MT5).
        if _DXY_TICK["value"] is not None and _time.time() - _DXY_TICK["at"] < 0.5:
            return _DXY_TICK["value"]
        parts = {pair: tick(pair) for pair in list(dxy.WEIGHTS) + ["EURSEK"] if _has_symbol(pair)}
        value, approx = dxy.tick(lambda pair: parts[pair]["bid"], lambda pair: pair in parts)
        newest = max(parts.values(), key=lambda t: t["time_msc"])
        result = {"symbol": "DXY", "broker_symbol": "DXY (calculado)" + (" ≈" if approx else ""), "digits": 3,
                  "time": newest["time"], "time_msc": newest["time_msc"], "bid": round(value, 3), "ask": round(value, 3), "last": 0.0, "volume": 0.0}
        _DXY_TICK.update(at=_time.time(), value=result)
        return result
    with _LOCK:
        real = _select_symbol(symbol)
        item = mt5.symbol_info_tick(real)
        if item is None:
            raise RuntimeError(f"Cotação indisponível para {symbol}: {mt5.last_error()}")
        info = mt5.symbol_info(real)
        return {
            "symbol": symbol,
            "broker_symbol": real,
            "digits": int(getattr(info, "digits", 5)) if info is not None else 5,
            "time": int(item.time),
            "time_msc": int(getattr(item, "time_msc", int(item.time) * 1000)),
            "bid": float(item.bid),
            "ask": float(item.ask),
            "last": float(item.last),
            "volume": float(getattr(item, "volume", 0)),
        }


_PREV_CLOSE: dict[str, tuple[float, float]] = {}


def _prev_close(real: str) -> float | None:
    """Fechamento do dia anterior (D1), guardado por 10 min: base da variação do dia na watchlist."""
    import time as _time
    cached = _PREV_CLOSE.get(real)
    if cached and _time.time() - cached[1] < 600:
        return cached[0]
    with _LOCK:
        rates = mt5.copy_rates_from_pos(real, mt5.TIMEFRAME_D1, 0, 2) if mt5 is not None else None
    if rates is None or len(rates) < 2:
        return None
    value = float(rates[-2]["close"])
    _PREV_CLOSE[real] = (value, _time.time())
    return value


def quotes(symbols: list[str]) -> list[dict[str, Any]]:
    """Cotação de vários ativos de uma vez (watchlist), com a variação do dia. Ativo que a conta não tem volta com erro."""
    result: list[dict[str, Any]] = []
    for symbol in symbols[:60]:
        try:
            item = tick(symbol)
            real = item.get("broker_symbol", symbol)
            prev = None if dxy.is_dxy(symbol) else _prev_close(real)
            change = (item["bid"] - prev) / prev * 100 if prev else None
            result.append({"symbol": symbol, "broker_symbol": real, "digits": int(item.get("digits", 5)),
                           "bid": item["bid"], "ask": item["ask"], "change_pct": round(change, 2) if change is not None else None})
        except Exception as exc:  # noqa: BLE001 - um ativo com problema nao derruba a lista inteira
            result.append({"symbol": symbol, "error": str(exc) or exc.__class__.__name__})
    return result


def positions() -> list[dict[str, Any]]:
    connected, error = ensure_connected()
    if not connected or mt5 is None:
        raise RuntimeError(error or "MT5 desconectado")
    with _LOCK:
        found = mt5.positions_get()
        if found is None:
            raise RuntimeError(f"positions_get indisponível: {mt5.last_error()}")
        result = []
        for item in found:
            side = "BUY" if item.type == mt5.POSITION_TYPE_BUY else "SELL"
            result.append({
                "ticket": int(item.ticket),
                "symbol": str(item.symbol),
                "type": side,
                "volume": float(item.volume),
                "price_open": float(item.price_open),
                "price_current": float(item.price_current),
                "profit": float(item.profit),
                "sl": float(item.sl),
                "tp": float(item.tp),
                "magic": int(getattr(item, "magic", 0)),
                "comment": str(getattr(item, "comment", "")),
            })
        return result


def group_deals(deals: list[Any]) -> list[dict[str, Any]]:
    """Junta os negocios (deals) do MT5 em operacoes: entrada(s) + saida(s) da mesma posicao."""
    by_position: dict[int, dict[str, Any]] = {}
    for deal in sorted(deals, key=lambda d: (int(getattr(d, "time_msc", 0) or int(d.time) * 1000), int(d.ticket))):
        kind = int(getattr(deal, "type", -1))
        if kind not in (0, 1):  # 0 = compra, 1 = venda; o resto e saldo, credito, etc.
            continue
        position_id = int(getattr(deal, "position_id", 0) or 0)
        if not position_id:
            continue
        trade = by_position.setdefault(position_id, {
            "position": position_id, "symbol": str(deal.symbol), "type": None, "volume": 0.0,
            "open_time": None, "open_price": 0.0, "close_time": None, "close_price": 0.0,
            "closed_volume": 0.0, "profit": 0.0, "commission": 0.0, "swap": 0.0, "fee": 0.0,
            "magic": 0, "comment": "", "_in_value": 0.0, "_out_value": 0.0,
        })
        volume = float(deal.volume)
        price = float(deal.price)
        entry = int(getattr(deal, "entry", 0))
        trade["profit"] += float(getattr(deal, "profit", 0.0))
        trade["commission"] += float(getattr(deal, "commission", 0.0))
        trade["swap"] += float(getattr(deal, "swap", 0.0))
        trade["fee"] += float(getattr(deal, "fee", 0.0))
        if entry == 0:  # entrada
            if trade["type"] is None:
                trade["type"] = "BUY" if kind == 0 else "SELL"
                trade["open_time"] = int(deal.time)
                trade["magic"] = int(getattr(deal, "magic", 0))
                trade["comment"] = str(getattr(deal, "comment", ""))
            trade["volume"] += volume
            trade["_in_value"] += volume * price
        else:  # saida (1), reversao (2) ou fechamento por outra (3)
            trade["closed_volume"] += volume
            trade["_out_value"] += volume * price
            trade["close_time"] = int(deal.time)
    result = []
    for trade in by_position.values():
        if trade["type"] is None or trade["close_time"] is None:
            continue  # ainda aberta ou sem a entrada no periodo
        trade["open_price"] = trade.pop("_in_value") / trade["volume"] if trade["volume"] else 0.0
        out_value = trade.pop("_out_value")
        trade["close_price"] = out_value / trade["closed_volume"] if trade["closed_volume"] else 0.0
        trade["closed"] = trade["closed_volume"] + 1e-9 >= trade["volume"]
        trade["net"] = round(trade["profit"] + trade["commission"] + trade["swap"] + trade["fee"], 2)
        for key in ("profit", "commission", "swap", "fee"):
            trade[key] = round(trade[key], 2)
        result.append(trade)
    result.sort(key=lambda t: t["close_time"], reverse=True)
    return result


def history(days: int = 30) -> list[dict[str, Any]]:
    """Operacoes fechadas dos ultimos `days` dias (horario do servidor, como no MT5)."""
    connected, error = ensure_connected()
    if not connected or mt5 is None:
        raise RuntimeError(error or "MT5 desconectado")
    now = datetime.now(tz=timezone.utc).timestamp()
    # Folga de 2 dias no fim: o horario do servidor costuma estar a frente do UTC.
    date_from = datetime.fromtimestamp(now - (int(days) + 1) * 86400, tz=timezone.utc)
    date_to = datetime.fromtimestamp(now + 2 * 86400, tz=timezone.utc)
    with _LOCK:
        deals = mt5.history_deals_get(date_from, date_to)
        if deals is None:
            raise RuntimeError(f"history_deals_get indisponível: {mt5.last_error()}")
        trades = group_deals(list(deals))
        try:
            orders = mt5.history_orders_get(date_from - timedelta(days=7), date_to) or []
        except Exception:  # noqa: BLE001 - historico de ordens e opcional (so serve para o R)
            orders = []
        specs: dict[str, Any] = {}
        def spec(name: str) -> Any:
            if name not in specs:
                try:
                    info = mt5.symbol_info(name)
                    size = float(getattr(info, "trade_tick_size", 0) or 0) if info is not None else 0.0
                    calc = _calc_tick_value(name, info, size) if info is not None else None
                    # mesmo calculo do MT5 (como a BoletaRisco): o R do Trade Brain bate com o dinheiro real
                    specs[name] = SimpleNamespace(trade_tick_size=size, trade_tick_value=calc, trade_tick_value_loss=calc) if calc else info
                except Exception:  # noqa: BLE001
                    specs[name] = None
            return specs[name]
        return add_risk(trades, list(orders), spec)


def add_risk(trades: list[dict[str, Any]], orders: list[Any], spec: Any) -> list[dict[str, Any]]:
    """Stop e alvo INICIAIS de cada operacao (ordem de entrada) e o resultado em R.
    1R = perda se o stop inicial fosse atingido (pelo valor do tick do ativo)."""
    first: dict[int, Any] = {}
    for order in sorted(orders, key=lambda o: int(getattr(o, "time_setup_msc", 0) or int(getattr(o, "time_setup", 0)) * 1000)):
        pid = int(getattr(order, "position_id", 0) or 0)
        if pid and pid not in first and float(getattr(order, "sl", 0) or 0) > 0:
            first[pid] = order
    for trade in trades:
        order = first.get(int(trade["position"]))
        sl = float(getattr(order, "sl", 0) or 0) if order is not None else 0.0
        tp = float(getattr(order, "tp", 0) or 0) if order is not None else 0.0
        trade["sl_initial"] = sl or None
        trade["tp_initial"] = tp or None
        trade["risk_money"] = None
        trade["r_multiple"] = None
        trade["planned_rr"] = None
        distance = abs(trade["open_price"] - sl) if sl else 0.0
        info = spec(trade["symbol"]) if sl else None
        tick_size = float(getattr(info, "trade_tick_size", 0) or 0) if info is not None else 0.0
        tick_value = float(getattr(info, "trade_tick_value_loss", 0) or getattr(info, "trade_tick_value", 0) or 0) if info is not None else 0.0
        if distance > 0 and tick_size > 0 and tick_value > 0:
            risk = distance / tick_size * tick_value * float(trade["volume"])
            if risk > 0:
                trade["risk_money"] = round(risk, 2)
                trade["r_multiple"] = round(float(trade["net"]) / risk, 2)
        if distance > 0 and tp:
            trade["planned_rr"] = round(abs(tp - trade["open_price"]) / distance, 2)
    return trades


def account_stats() -> dict[str, Any]:
    """Numeros da conta para as regras da mesa: saldo inicial, saldo no inicio do dia (servidor),
    pico do saldo, resultado por dia e dias operados — tudo pelos negocios (deals) do MT5."""
    connected, error = ensure_connected()
    if not connected or mt5 is None:
        raise RuntimeError(error or "MT5 desconectado")
    now = datetime.now(tz=timezone.utc).timestamp()
    with _LOCK:
        deals = mt5.history_deals_get(datetime(2010, 1, 1, tzinfo=timezone.utc), datetime.fromtimestamp(now + 2 * 86400, tz=timezone.utc))
        account = mt5.account_info()
    try:
        server_now = int(now) + int(server_offset().get("offset_seconds") or 0)
    except Exception:  # noqa: BLE001
        server_now = None
    if deals is None or account is None:
        raise RuntimeError(f"Historico indisponivel: {mt5.last_error()}")
    return summarize_account(list(deals), float(account.balance), float(account.equity), server_now=server_now)


def summarize_account(deals: list[Any], balance: float, equity: float, server_now: int | None = None) -> dict[str, Any]:
    running = 0.0
    initial = None
    deposits = 0.0
    withdrawals = 0.0
    peak = 0.0
    per_day: dict[int, float] = {}
    trade_days: set[int] = set()
    last_time = 0
    for deal in sorted(deals, key=lambda d: (int(getattr(d, "time_msc", 0) or int(d.time) * 1000), int(d.ticket))):
        kind = int(getattr(deal, "type", -1))
        amount = float(getattr(deal, "profit", 0.0)) + float(getattr(deal, "commission", 0.0)) + float(getattr(deal, "swap", 0.0)) + float(getattr(deal, "fee", 0.0))
        day = int(deal.time) // 86400
        last_time = max(last_time, int(deal.time))
        if kind == 2:  # DEAL_TYPE_BALANCE: deposito/saque (na mesa: o tamanho da conta)
            if amount > 0:
                deposits += amount
                if initial is None:
                    initial = amount
            else:
                withdrawals += -amount
        elif kind in (0, 1):
            per_day[day] = per_day.get(day, 0.0) + amount
            if int(getattr(deal, "entry", 0)) == 0:
                trade_days.add(day)
        else:
            continue  # credito, bonus etc. nao contam
        running += amount
        peak = max(peak, running)
    today = (server_now if server_now else max(last_time, 0)) // 86400 if (server_now or last_time) else 0
    today_net = per_day.get(today, 0.0)
    start_of_day = balance - today_net
    return {
        "initial_balance": round(initial if initial is not None else deposits, 2),
        "deposits": round(deposits, 2),
        "withdrawals": round(withdrawals, 2),
        "balance": round(balance, 2),
        "equity": round(equity, 2),
        "peak_balance": round(max(peak, balance), 2),
        "start_of_day_balance": round(start_of_day, 2),
        "today_server_day": today,
        "days": [{"day": d, "net": round(v, 2)} for d, v in sorted(per_day.items())],
        "trading_days": len(trade_days),
    }


def excursion(symbol: str, start: int, end: int, side: str) -> dict[str, Any] | None:
    """Melhor e pior preco durante a operacao pelos TICKS (preciso para trades curtos).
    Compra sai pelo bid; venda sai pelo ask. Operacoes acima de 6 h: None (o grafico usa as velas)."""
    if end <= start or end - start > 6 * 3600:
        return None
    connected, error = ensure_connected()
    if not connected or mt5 is None:
        raise RuntimeError(error or "MT5 desconectado")
    with _LOCK:
        real = _select_symbol(symbol)
        ticks = mt5.copy_ticks_range(real, datetime.fromtimestamp(int(start), tz=timezone.utc),
                                     datetime.fromtimestamp(int(end) + 1, tz=timezone.utc), mt5.COPY_TICKS_INFO)
    if ticks is None or len(ticks) == 0:
        return None
    key = "bid" if side.upper() == "BUY" else "ask"
    prices = [float(t[key]) for t in ticks if float(t[key]) > 0]
    if not prices:
        return None
    return {"high": max(prices), "low": min(prices), "ticks": len(prices)}


def orders() -> list[dict[str, Any]]:
    connected, error = ensure_connected()
    if not connected or mt5 is None:
        raise RuntimeError(error or "MT5 desconectado")
    with _LOCK:
        found = mt5.orders_get()
        if found is None:
            raise RuntimeError(f"orders_get indisponível: {mt5.last_error()}")
        return [
            {
                "ticket": int(item.ticket),
                "symbol": str(item.symbol),
                "type": int(item.type),
                "volume_current": float(item.volume_current),
                "price_open": float(item.price_open),
                "sl": float(item.sl),
                "tp": float(item.tp),
                "comment": str(getattr(item, "comment", "")),
            }
            for item in found
        ]
