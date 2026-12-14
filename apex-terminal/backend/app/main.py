from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path
from contextlib import asynccontextmanager
from typing import Any, Literal

from pydantic import BaseModel, Field
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

# APEX_ENV_FILE: usado pelo app instalado (configuracao na pasta do usuario).
load_dotenv(os.getenv("APEX_ENV_FILE") or (Path(__file__).resolve().parents[1] / ".env"))

from . import calendar_feed, direct, journal, mt5_service, terminals, workers

# Conector "ajudante" de uma conta extra (varias contas ao mesmo tempo): so atende o MT5 dele.
IS_WORKER = os.getenv("APEX_WORKER") == "1"
WORKER_TERMINAL = os.getenv("APEX_TERMINAL_ID", "")
from .bridge import Bridge, BridgeError


def _autostart_terminals() -> None:
    """Varios MT5: abre os que voce marcou (minimizados, se escolhido) e liga no que estava em uso."""
    try:
        config = terminals.load()
        active = next((t for t in config["terminals"] if t["id"] == config.get("active")), None)
        if active is None:
            # Sem MT5 principal (ex.: tirou a OANDA da lista): usa o 1o da lista. Sem isso o conector ligava
            # no ultimo MT5 aberto no Windows (as vezes um que nem esta mais na lista).
            active = next((t for t in config["terminals"] if terminals.valid_terminal(t["path"])), None)
            if active:
                terminals.set_active(active["id"])
        if active and terminals.valid_terminal(active["path"]):
            mt5_service.set_active_path(active["path"])
        for item in config["terminals"]:
            try:
                terminals.launch(item["path"], bool(config.get("minimized", True)))
            except (OSError, ValueError):
                continue
    except Exception:  # noqa: BLE001 - nunca impede o conector de subir
        pass


def _start_hide_watch() -> None:
    """MT5 escondidos: a cada 3 s esconde a janela principal dos MT5 da lista (inclusive os que acabaram
    de abrir). So age com o modo ligado; nunca toca em dialogos (senha, propriedades da EA)."""
    import threading
    import time as _time

    def loop() -> None:
        terminals._load_hidden()
        last_scan = 0.0
        while True:
            try:
                # Lista vazia: o MT5 em que o Apex esta ligado entra na lista (e passa a ser escondido).
                if not IS_WORKER and not terminals.load()["terminals"]:
                    terminals.adopt(mt5_service.connected_terminal_path())
                # A cada 30 s: MT5 novo instalado no PC entra sozinho na lista, abre escondido e ganha um conector;
                # e o conector de uma conta que caiu (ou travou e foi reiniciado) volta sozinho.
                if not IS_WORKER and _time.time() - last_scan > 30:
                    last_scan = _time.time()
                    added = terminals.auto_add()
                    config = _ensure_active()
                    for item in config["terminals"]:
                        if item["id"] in added:
                            try:
                                terminals.launch(item["path"], bool(config.get("minimized", True)))
                            except (OSError, ValueError):
                                pass
                    workers.sync(config, terminals.valid_terminal)
                terminals.enforce_hidden()
            except Exception:  # noqa: BLE001 - o vigia nunca derruba o conector
                pass
            _time.sleep(3)

    threading.Thread(target=loop, name="apex-mt5-escondidos", daemon=True).start()


@asynccontextmanager
async def lifespan(_: FastAPI):
    # Best effort only: the UI remains available in demo mode if MT5 is absent.
    mt5_service.start_stuck_watchdog()
    if IS_WORKER:
        workers.watch_parent()
        mt5_service.ensure_connected()
        yield
        return
    await asyncio.to_thread(_autostart_terminals)
    _start_hide_watch()
    mt5_service.ensure_connected()
    config = await asyncio.to_thread(_ensure_active)
    await asyncio.to_thread(workers.sync, config, terminals.valid_terminal)
    try:
        yield
    finally:
        await asyncio.to_thread(workers.stop_all)


app = FastAPI(
    title="Apex Terminal Local Connector",
    version="0.16.1",
    description="Local MetaTrader 5 connector: quotes, account data and the BoletaRisco EA execution bridge.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:5173",
        "http://localhost:5173",
        "file://",
        # App instalado: a tela vem do conector principal e fala com os ajudantes (8766+).
        "http://127.0.0.1:8765",
        "http://localhost:8765",
    ],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


class BridgeFields(BaseModel):
    symbol: str = Field(min_length=1, max_length=64)
    risk: float | None = Field(default=None, ge=0, le=1_000_000, allow_inf_nan=False)
    risk_unit: Literal["USD", "PCT"] = "USD"
    stop: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    target: float | None = Field(default=None, ge=0, le=10_000_000, allow_inf_nan=False)
    entry: float | None = Field(default=None, gt=0, allow_inf_nan=False)
    lot: float | None = Field(default=None, ge=0, le=100_000, allow_inf_nan=False)
    # Apex 2.0: stop e alvo como distancia (o grafico pode ser de outra corretora) e alvo em R.
    stop_distance: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    target_rr: float | None = Field(default=None, ge=0, le=100, allow_inf_nan=False)


class BridgeEntryInput(BridgeFields):
    order_type: Literal["BUY", "SELL", "BUY_LIMIT", "SELL_LIMIT", "BUY_STOP", "SELL_STOP"]


class LoginInput(BaseModel):
    login: int = Field(gt=0)
    server: str = Field(min_length=1, max_length=128)
    password: str | None = Field(default=None, max_length=128)


class BridgeTicketInput(BaseModel):
    symbol: str = Field(min_length=1, max_length=64)
    action: Literal["MODIFY_POSITION", "CLOSE_POSITION", "MODIFY_ORDER", "CANCEL_ORDER"]
    ticket: int = Field(gt=0)
    sl: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    tp: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    price: float | None = Field(default=None, gt=0, allow_inf_nan=False)


class BridgeActionInput(BaseModel):
    symbol: str = Field(min_length=1, max_length=64)
    action: Literal["CLOSE", "CANCEL", "BE", "PARTIAL"]


def _bridge() -> tuple[int, Bridge]:
    try:
        login, common = mt5_service.bridge_context()
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return login, Bridge(Path(common))


def _broker_symbol(symbol: str) -> str:
    """Nome do ativo na corretora (ex.: EURUSD -> EURUSD.x). Sem MT5, devolve o nome pedido."""
    try:
        return mt5_service.resolve(symbol)
    except (RuntimeError, ValueError):
        return symbol


def _bridge_call(call):
    try:
        return call()
    except BridgeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except OSError as exc:
        raise HTTPException(status_code=503, detail=f"Falha ao acessar a pasta da ponte: {exc}") from exc


def _ea_present(state: dict[str, Any] | None) -> bool:
    return bool(state and state.get("alive"))


def _direct_balance() -> tuple[float | None, int | None]:
    try:
        with mt5_service._LOCK:
            account = mt5_service.mt5.account_info() if mt5_service.mt5 is not None else None
        return (float(account.balance) if account is not None else None), None
    except Exception:  # noqa: BLE001
        return None, None


@app.get("/api/bridge/status")
def bridge_status(symbol: str = Query(default="", max_length=64)) -> dict[str, Any]:
    direct_on = direct.enabled()
    try:
        login, common = mt5_service.bridge_context()
    except (RuntimeError, ValueError) as exc:
        return {"available": False, "message": str(exc), "eas": [], "symbol_state": None, "direct_enabled": direct_on, "route": None}
    bridge = Bridge(Path(common))
    eas = bridge.states(login)
    symbol = _broker_symbol(symbol) if symbol else symbol
    state = bridge.state(login, symbol) if symbol else None
    can_execute, reason, route = False, None, None
    balance = None
    if symbol:
        if not direct_on:
            try:
                bridge.check_execution(state, symbol)
                can_execute, route = True, "ea"
            except BridgeError as exc:
                reason = str(exc)
                if not _ea_present(state):
                    reason += " Ou ligue as Ordens diretas em Configuracoes para operar sem a BoletaRisco."
        else:
            why = direct.block_reason()
            can_execute, reason, route = why is None, why, "direct" if why is None else None
            balance, _ = _direct_balance()
    return {
        "available": True,
        "login": login,
        "eas": [{"symbol": item.get("symbol"), "alive": item["alive"], "accepting": item["accepting"]} for item in eas],
        "symbol_state": state,
        "broker_symbol": symbol or None,
        "can_execute": can_execute,
        "reason": reason,
        "route": route,
        "direct_enabled": direct_on,
        "balance": balance,
    }


class DirectSettingsInput(BaseModel):
    enabled: bool


# async: responde na hora mesmo com o MT5 ocupado (nao usa a fila de chamadas ao MT5).
@app.get("/api/direct/settings")
async def direct_settings() -> dict[str, Any]:
    return direct.settings()


@app.post("/api/direct/settings")
async def direct_settings_save(payload: DirectSettingsInput) -> dict[str, Any]:
    try:
        return direct.save_settings(payload.enabled)
    except OSError as exc:
        raise HTTPException(status_code=500, detail=f"Nao foi possivel salvar: {exc}") from exc


def _route(symbol: str, reduces_risk: bool = False) -> tuple[str, int, Bridge | None]:
    """BoletaRisco no grafico do ativo: ela executa (e as regras dela valem). Sem ela: ordens diretas, se ligadas.
    Fechar/cancelar so reduzem o risco: com a EA presente mas recusando (trava da EA, etc.), saem direto."""
    try:
        login, common = mt5_service.bridge_context()
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    bridge = Bridge(Path(common))
    if direct.enabled():
        return "direct", login, None  # Apex 2.0: o Apex executa sozinho, com ou sem EA no grafico
    state = bridge.state(login, symbol)
    if _ea_present(state) and (state.get("accepting") or not reduces_risk):
        return "ea", login, bridge
    if reduces_risk:
        return "direct", login, None
    return "ea", login, bridge  # a ponte devolve o motivo (EA ausente) e o Apex mostra


def _direct_call(call):
    try:
        return call()
    except direct.DirectError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


def _missing_hint(call):
    try:
        return _bridge_call(call)
    except HTTPException as exc:
        if exc.status_code == 409 and "nao detectada" in str(exc.detail):
            raise HTTPException(status_code=409, detail=f"{exc.detail} Ou ligue as Ordens diretas em Configuracoes para operar sem a BoletaRisco.") from exc
        raise


@app.post("/api/bridge/entry")
def bridge_entry(payload: BridgeEntryInput) -> dict[str, Any]:
    symbol = _broker_symbol(payload.symbol)
    route, login, bridge = _route(symbol)
    if route == "direct":
        return _direct_call(lambda: direct.entry(symbol, payload.order_type, payload.risk, payload.risk_unit,
                                                 payload.stop, payload.target, payload.entry, payload.lot,
                                                 payload.stop_distance, payload.target_rr))
    stop, target = _ea_prices(symbol, payload)
    return _missing_hint(lambda: bridge.entry(login, symbol, payload.order_type, payload.risk,
                                              payload.risk_unit, stop, target, payload.entry, payload.lot))


def _ea_prices(symbol: str, payload: BridgeEntryInput) -> tuple[float | None, float | None]:
    """BoletaRisco (modo antigo) so entende stop em preco e alvo em US$: converte distancia e R."""
    stop, target = payload.stop, payload.target
    if (not stop) and payload.stop_distance:
        tick = mt5_service.tick(symbol)
        buy = payload.order_type.startswith("BUY")
        base = payload.entry or (float(tick["ask"]) if buy else float(tick["bid"]))
        stop = base - payload.stop_distance if buy else base + payload.stop_distance
    if (not target) and payload.target_rr and payload.risk and payload.risk_unit == "USD":
        target = payload.risk * payload.target_rr
    return stop, target


@app.post("/api/order/plan")
def order_plan(payload: BridgeEntryInput) -> dict[str, Any]:
    """Lote, stop, alvo, perda e ganho que sairiam NESTA conta, sem enviar (a boleta mostra por conta)."""
    symbol = _broker_symbol(payload.symbol)
    try:
        return direct.plan_view(symbol, payload.order_type, payload.risk, payload.risk_unit, payload.stop, payload.target,
                                payload.entry, payload.lot, payload.stop_distance, payload.target_rr)
    except direct.DirectError as exc:
        return {"ok": False, "message": str(exc), "broker_symbol": symbol}


@app.post("/api/bridge/preview")
def bridge_preview(payload: BridgeFields) -> dict[str, Any]:
    symbol = _broker_symbol(payload.symbol)
    route, login, bridge = _route(symbol)
    if route == "direct":
        return _direct_call(lambda: direct.preview(symbol, payload.risk, payload.risk_unit, payload.stop,
                                                   payload.target, payload.entry, payload.lot))
    return _bridge_call(lambda: bridge.preview(login, symbol, payload.risk, payload.risk_unit,
                                               payload.stop, payload.target, payload.entry, payload.lot))


@app.post("/api/bridge/ticket")
def bridge_ticket(payload: BridgeTicketInput) -> dict[str, Any]:
    symbol = _broker_symbol(payload.symbol)
    route, login, bridge = _route(symbol, reduces_risk=payload.action in {"CLOSE_POSITION", "CANCEL_ORDER"})
    if route == "direct":
        return _direct_call(lambda: direct.ticket_action(symbol, payload.action, payload.ticket, payload.sl, payload.tp, payload.price))
    return _missing_hint(lambda: bridge.ticket_action(login, symbol, payload.action, payload.ticket, payload.sl, payload.tp, payload.price))


@app.post("/api/bridge/action")
def bridge_action(payload: BridgeActionInput) -> dict[str, Any]:
    symbol = _broker_symbol(payload.symbol)
    route, login, bridge = _route(symbol, reduces_risk=payload.action in {"CLOSE", "CANCEL"})
    if route == "direct":
        return _direct_call(lambda: direct.action(symbol, payload.action))
    return _missing_hint(lambda: bridge.action(login, symbol, payload.action))


class DemoOrderInput(BaseModel):
    symbol: str = Field(min_length=1, max_length=64)
    order_type: Literal["BUY_MARKET", "SELL_MARKET", "BUY_LIMIT", "SELL_LIMIT", "BUY_STOP", "SELL_STOP"]
    volume: float = Field(gt=0, le=1000)
    entry_price: float | None = Field(default=None, gt=0)
    stop_loss: float | None = Field(default=None, ge=0)
    take_profit: float | None = Field(default=None, ge=0)
    deviation: int = Field(default=20, ge=0, le=100)


@app.get("/api/health")
async def health() -> dict[str, Any]:
    return {"ok": True, "service": "apex-local-connector", "version": os.getenv("APEX_APP_VERSION", "dev"),
            "worker": WORKER_TERMINAL if IS_WORKER else "", "path": mt5_service._ACTIVE_PATH if IS_WORKER else "",
            "pid": os.getpid()}


_REMEMBERED: dict[str, Any] = {}


@app.get("/api/mt5/status")
async def mt5_status() -> dict[str, Any]:
    # MT5 ocupado (ex.: baixando o historico de um ativo novo): responde na hora com o ultimo estado bom,
    # sem esperar uma linha livre do conector. Antes, com tudo esperando o MT5, o Apex caia para "Demonstracao".
    result = mt5_service.status_if_busy() or await asyncio.to_thread(mt5_service.status)
    if IS_WORKER:
        result["terminal_id"] = WORKER_TERMINAL
        return result
    # Varios MT5: guarda a conta de cada terminal para a lista no topo (so quando muda).
    try:
        active = terminals.load().get("active") if result.get("connected") else None
        if active:
            account = {"server": result.get("server"), "masked_login": result.get("masked_login"), "trade_mode": result.get("trade_mode")}
            if _REMEMBERED.get(active) != account and account["masked_login"]:
                terminals.remember_account(active, account)
                _REMEMBERED[active] = account
            result["terminal_id"] = active
    except (OSError, ValueError):
        pass
    return result


class TerminalItem(BaseModel):
    path: str = Field(min_length=1, max_length=400)
    name: str | None = Field(default=None, max_length=40)


class TerminalsConfigInput(BaseModel):
    terminals: list[TerminalItem] = Field(max_length=terminals.MAX_TERMINALS)
    minimized: bool = True


class TerminalIdInput(BaseModel):
    id: str = Field(min_length=4, max_length=40)


def _ensure_active() -> dict[str, Any]:
    """Sempre ha um MT5 principal (o deste conector) antes de subir ajudantes: assim dois conectores
    nunca falam com o mesmo MT5."""
    config = terminals.load()
    if not config["terminals"] or any(t["id"] == config.get("active") for t in config["terminals"]):
        return config
    here = mt5_service.connected_terminal_path()
    match = next((t for t in config["terminals"] if here and terminals.terminal_id(t["path"]) == terminals.terminal_id(here)), None)
    if match is None:
        match = config["terminals"][0]
        ok, _ = mt5_service.use_terminal(match["path"])
        if not ok:
            return config
    terminals.set_active(match["id"])
    return terminals.load()


def _no_worker() -> None:
    if IS_WORKER:
        raise HTTPException(status_code=404, detail="Use o conector principal (porta 8765).")


def _listing() -> dict[str, Any]:
    if not terminals.load()["terminals"]:
        terminals.adopt(mt5_service.connected_terminal_path())
    data = terminals.listing()
    data["hide_mt5"] = terminals.hide_mode()
    for item in data["terminals"]:
        item["window_hidden"] = terminals.window_hidden(item["path"]) and bool(item.get("running"))
    live = workers.ports()
    for item in data["terminals"]:
        if item.get("active"):
            item["port"], item["connector"] = 8765, True
        else:
            info = live.get(item["id"])
            item["port"] = info["port"] if info else None
            item["connector"] = bool(info and info["alive"])
    return data


@app.get("/api/terminals")
def terminals_list() -> dict[str, Any]:
    _no_worker()
    return _listing()


@app.post("/api/terminals/config")
def terminals_config(payload: TerminalsConfigInput) -> dict[str, Any]:
    _no_worker()
    try:
        config = terminals.configure([item.model_dump() for item in payload.terminals], payload.minimized)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    workers.sync(_ensure_active(), terminals.valid_terminal)
    return _listing()


class HideModeInput(BaseModel):
    on: bool


class WindowInput(BaseModel):
    id: str = Field(min_length=4, max_length=40)
    show: bool


@app.post("/api/terminals/hide-mode")
def terminals_hide_mode(payload: HideModeInput) -> dict[str, Any]:
    """Liga/desliga 'MT5 escondidos' (so o Apex na tela; os MT5 seguem rodando por tras)."""
    _no_worker()
    terminals.set_hide_mode(payload.on)
    return _listing()


@app.post("/api/terminals/window")
def terminals_window(payload: WindowInput) -> dict[str, Any]:
    """Mostra (para configurar a boleta, ver o Diario) ou esconde de novo um MT5."""
    _no_worker()
    item = terminals.find(payload.id)
    if item is None:
        raise HTTPException(status_code=404, detail="MT5 não está na lista do Apex.")
    found = terminals.set_window(item["path"], payload.show)
    if payload.show and not found:
        raise HTTPException(status_code=404, detail="Não achei a janela desse MT5. Ele está aberto?")
    return _listing()


@app.post("/api/terminals/release")
def terminals_release() -> dict[str, Any]:
    """Apex fechando: devolve os MT5 escondidos para a barra de tarefas (minimizados), para nunca
    ficarem rodando invisiveis sem o Apex."""
    _no_worker()
    terminals.show_all()
    return {"ok": True}


@app.post("/api/terminals/open")
def terminals_open(payload: TerminalIdInput) -> dict[str, Any]:
    _no_worker()
    item = terminals.find(payload.id)
    if item is None:
        raise HTTPException(status_code=404, detail="MT5 não está na lista do Apex.")
    try:
        terminals.launch(item["path"], bool(terminals.load().get("minimized", True)))
    except (OSError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Não foi possível abrir o MT5: {exc}") from exc
    return {"ok": True}


@app.post("/api/terminals/activate")
def terminals_activate(payload: TerminalIdInput) -> dict[str, Any]:
    """Passa a usar outro MT5 (sem login: ele continua na conta dele, com a BoletaRisco dele)."""
    _no_worker()
    item = terminals.find(payload.id)
    if item is None:
        raise HTTPException(status_code=404, detail="MT5 não está na lista do Apex.")
    if not terminals.valid_terminal(item["path"]):
        raise HTTPException(status_code=400, detail=f"MT5 não encontrado em {item['path']}. Ele foi desinstalado ou mudou de pasta?")
    try:
        terminals.launch(item["path"], bool(terminals.load().get("minimized", True)))
    except (OSError, ValueError):
        pass  # o initialize abaixo tambem abre o MT5
    # O ajudante desse MT5 sai antes (um MT5 fala com um conector por vez); o principal assume.
    workers.stop(item["id"])
    previous = terminals.load().get("active")
    ok, error = mt5_service.use_terminal(item["path"])
    if not ok:
        if previous:
            back = terminals.find(previous)
            if back:
                mt5_service.use_terminal(back["path"])
        workers.sync(terminals.load(), terminals.valid_terminal)
        raise HTTPException(status_code=503, detail=error or "O MT5 não respondeu.")
    terminals.set_active(item["id"])
    workers.sync(terminals.load(), terminals.valid_terminal)  # o MT5 anterior ganha um ajudante
    return {"ok": True, "status": mt5_status()}


@app.get("/api/mt5/symbol-spec")
def mt5_symbol_spec(symbol: str = Query(min_length=1, max_length=64)) -> dict[str, Any]:
    try:
        return mt5_service.symbol_spec(symbol)
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/mt5/server-time")
def mt5_server_time() -> dict[str, Any]:
    return mt5_service.server_offset()


@app.get("/api/mt5/account")
def mt5_account() -> dict[str, Any]:
    try:
        return mt5_service.account_info()
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/mt5/account-stats")
def mt5_account_stats() -> dict[str, Any]:
    try:
        return mt5_service.account_stats()
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/mt5/servers")
def mt5_servers() -> dict[str, Any]:
    try:
        return {"servers": mt5_service.known_servers()}
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/mt5/login")
def mt5_login(payload: LoginInput) -> dict[str, Any]:
    try:
        return mt5_service.login_account(payload.login, payload.server, payload.password)
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc


@app.get("/api/mt5/trading-capabilities")
def mt5_trading_capabilities() -> dict[str, Any]:
    return mt5_service.trading_capabilities()


@app.post("/api/mt5/order")
def mt5_send_order(payload: DemoOrderInput) -> dict[str, Any]:
    try:
        return mt5_service.send_demo_order(
            symbol=payload.symbol,
            order_type=payload.order_type,
            volume=payload.volume,
            entry_price=payload.entry_price,
            stop_loss=payload.stop_loss,
            take_profit=payload.take_profit,
            deviation=payload.deviation,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc


@app.get("/api/mt5/symbols")
def mt5_symbols(search: str = Query(default="", max_length=64), limit: int = Query(default=250, ge=1, le=5000)) -> dict[str, Any]:
    try:
        items = mt5_service.symbols(search=search, limit=limit)
        return {"count": len(items), "symbols": items}
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/mt5/rates")
def mt5_rates(
    symbol: str = Query(min_length=1, max_length=64),
    timeframe: str = Query(default="M5", max_length=4),
    count: int = Query(default=300, ge=20, le=5000),
    before: int | None = Query(default=None, gt=0),
) -> dict[str, Any]:
    try:
        result = mt5_service.rates(symbol=symbol, timeframe=timeframe, count=count, before=before)
        return {"symbol": symbol, "broker_symbol": _broker_symbol(symbol), "timeframe": timeframe.upper(), "rates": result}
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/mt5/tick")
def mt5_tick(symbol: str = Query(min_length=1, max_length=64)) -> dict[str, Any]:
    try:
        return mt5_service.tick(symbol)
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/mt5/quotes")
def mt5_quotes(symbols: str = Query(min_length=1, max_length=2000)) -> dict[str, Any]:
    names = [part.strip() for part in symbols.split(",") if part.strip()]
    connected, error = mt5_service.ensure_connected()
    if not connected:
        raise HTTPException(status_code=503, detail=error or "MT5 desconectado")
    return {"quotes": mt5_service.quotes(names)}


@app.get("/api/mt5/positions")
def mt5_positions() -> dict[str, Any]:
    try:
        items = mt5_service.positions()
        return {"count": len(items), "positions": items}
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/mt5/history")
def mt5_history(days: int = Query(default=30, ge=1, le=3650)) -> dict[str, Any]:
    try:
        return {"days": days, "trades": mt5_service.history(days)}
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/calendar")
def economic_calendar() -> dict[str, Any]:
    """Calendario economico: MT5 em tempo real (pela EA 2.10) + impacto do Forex Factory."""
    mt5_events = None
    offset = 0
    try:
        offset = int(mt5_service.server_offset().get("offset_seconds", 0))
    except (RuntimeError, ValueError):
        offset = 0
    try:
        login, common = mt5_service.bridge_context()
        mt5_events = calendar_feed.read_mt5_calendar(Path(common) / "ApexBridge", login)
    except (RuntimeError, ValueError, OSError):
        mt5_events = None
    ff_events = calendar_feed.fetch_ff(offset)
    source, events = calendar_feed.merge(mt5_events, ff_events)
    return {"source": source, "server_offset": offset, "events": events}


@app.get("/api/mt5/excursion")
def mt5_excursion(symbol: str = Query(min_length=1, max_length=64), start: int = Query(gt=0), end: int = Query(gt=0),
                  side: Literal["BUY", "SELL"] = "BUY") -> dict[str, Any]:
    try:
        return {"excursion": mt5_service.excursion(symbol, start, end, side)}
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/mt5/orders")
def mt5_orders() -> dict[str, Any]:
    try:
        items = mt5_service.orders()
        return {"count": len(items), "orders": items}
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/mt5/ea-status")
def mt5_ea_status() -> dict[str, Any]:
    return {
        "available": False,
        "mode": "read-only-preview",
        "message": (
            "A API Python do MT5 não fornece uma lista confiável do estado de execução de cada EA. "
            "A detecção e os comandos individuais exigem um ApexBridge em MQL5, instalado e autorizado "
            "em cada gráfico/terminal."
        ),
    }


@app.websocket("/ws/market/{symbol}")
async def market_stream(websocket: WebSocket, symbol: str, timeframe: str = "M1") -> None:
    await websocket.accept()
    if timeframe.upper() not in mt5_service.TIMEFRAMES:
        await websocket.send_json({"type": "error", "message": "Timeframe não suportado"})
        await websocket.close(code=1008)
        return

    # Chamadas ao MT5 rodam fora do laço do servidor: um MT5 lento nunca trava o conector.
    connected, error = await asyncio.to_thread(mt5_service.ensure_connected)
    if not connected:
        await websocket.send_json({"type": "error", "message": error or "MT5 desconectado"})
        await websocket.close(code=1013)
        return

    last_tick: tuple[Any, ...] | None = None
    last_bars: list[dict[str, Any]] | None = None
    next_bars = 0.0
    try:
        while True:
            try:
                item = await asyncio.to_thread(mt5_service.tick, symbol)
                # So envia tick novo (preco ou horario mudou): menos atraso e menos trafego.
                key = (item.get("time_msc"), item.get("time"), item.get("bid"), item.get("ask"))
                if key != last_tick:
                    last_tick = key
                    await websocket.send_json(item)
                # A cada ~1 s: as 2 ultimas velas OFICIAIS do MT5 (maxima/minima/fechamento exatos,
                # mesmo os picos que acontecem entre duas leituras de preco).
                now = asyncio.get_running_loop().time()
                if now >= next_bars:
                    next_bars = now + 1.0
                    bars = await asyncio.to_thread(mt5_service.rates, symbol, timeframe, 2)
                    bars = bars[-2:]
                    if bars and bars != last_bars:
                        last_bars = bars
                        await websocket.send_json({"type": "bars", "bars": bars})
            except (RuntimeError, ValueError) as exc:
                await websocket.send_json({"type": "error", "message": str(exc)})
                await asyncio.sleep(1.0)
                continue
            await asyncio.sleep(0.15)
    except WebSocketDisconnect:
        return


@app.websocket("/ws/account")
async def account_stream(websocket: WebSocket) -> None:
    """Posicoes e ordens em tempo real (resultado acompanha o MT5): envia so quando algo muda."""
    await websocket.accept()
    last = ""
    try:
        while True:
            connected, _ = await asyncio.to_thread(mt5_service.ensure_connected)
            if connected:
                try:
                    positions, orders, account = await asyncio.to_thread(
                        lambda: (mt5_service.positions(), mt5_service.orders(), mt5_service.account_live()))
                    payload = {"positions": positions, "orders": orders, "account": account}
                    key = json.dumps(payload, sort_keys=True)
                    if key != last:
                        last = key
                        await websocket.send_text(key)
                except RuntimeError:
                    pass
            await asyncio.sleep(0.4 if connected else 2.0)
    except WebSocketDisconnect:
        return


# Trade Journal no navegador: /journal/ (antes da tela do Apex em "/", que pega todo o resto).
journal.mount(app)

# App instalado: a interface e servida pelo proprio conector (mesma origem, sem CORS).
_static = os.getenv("APEX_STATIC_DIR", "").strip()
if _static and Path(_static).is_dir():
    from fastapi.staticfiles import StaticFiles

    class _WebFiles(StaticFiles):
        """A pagina (index.html) nunca fica em cache: depois de atualizar, a tela nova aparece na hora.
        Os arquivos de assets/ tem o nome com hash, entao podem ficar em cache a vontade."""

        async def get_response(self, path: str, scope):  # type: ignore[override]
            response = await super().get_response(path, scope)
            if not path.startswith("assets/"):
                response.headers["Cache-Control"] = "no-cache"
            return response

    app.mount("/", _WebFiles(directory=_static, html=True), name="web")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host=os.getenv("APEX_HOST", "127.0.0.1"), port=int(os.getenv("APEX_PORT", "8765")))
