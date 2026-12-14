"""Ponte local Apex -> BoletaRisco (EA no MetaTrader 5).

O Apex nao envia ordens por conta propria neste caminho. Ele grava um pedido em
``<Common>\\Files\\ApexBridge\\cmd_<login>_<ativo>.txt`` e a EA BoletaRisco, aberta no
grafico daquele ativo com ``InpApexBridge=true``, executa usando as mesmas regras dos
botoes do painel (trava diaria, pausa, noticias, spread, limites, margem, lote por risco).

A EA responde em ``ack_<login>_<ativo>.txt`` e publica seu estado a cada 500 ms em
``state_<login>_<ativo>.txt``. O formato e texto ASCII, uma ``chave=valor`` por linha.
"""
from __future__ import annotations

import math
import os
import re
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Callable

PROTOCOL_VERSION = "1"
STATE_MAX_AGE_SECONDS = 6.0  # folga para a EA ocupada por um instante (ex.: noticias)
ACK_TIMEOUT_SECONDS = 8.0
ENTRY_TYPES = {"BUY", "SELL", "BUY_LIMIT", "SELL_LIMIT", "BUY_STOP", "SELL_STOP"}
ACTIONS = {"CLOSE", "CANCEL", "BE", "PARTIAL"}
TICKET_ACTIONS = {"MODIFY_POSITION", "CLOSE_POSITION", "MODIFY_ORDER", "CANCEL_ORDER"}

_SAFE = re.compile(r"[^A-Za-z0-9._-]")
_LOCK = threading.Lock()


class BridgeError(RuntimeError):
    """Pedido nao enviado ou recusado; a mensagem e mostrada ao usuario."""


def safe_symbol(symbol: str) -> str:
    """Mesmo criterio de ApexSafe() na EA."""
    return _SAFE.sub("_", symbol)


def format_number(value: float) -> str:
    """Numero positivo sem expoente nem sinal, no formato que ApexNum() aceita."""
    if not math.isfinite(value) or value < 0:
        raise BridgeError("Valor numerico invalido.")
    text = f"{value:.10f}".rstrip("0").rstrip(".")
    return text or "0"


def _clean(value: str) -> str:
    return str(value).replace("\r", " ").replace("\n", " ")


def parse_kv(text: str) -> dict[str, str]:
    data: dict[str, str] = {}
    for line in text.splitlines():
        key, sep, value = line.partition("=")
        if sep and key:
            data[key.strip()] = value.strip()
    return data


def _read(path: Path) -> dict[str, str] | None:
    try:
        return parse_kv(path.read_text(encoding="ascii", errors="replace"))
    except FileNotFoundError:
        return None
    except OSError:
        return None


def _write_atomic(path: Path, lines: list[str]) -> None:
    temp = path.with_suffix(f".{uuid.uuid4().hex[:8]}.part")
    temp.write_text("".join(_clean(line) + "\r\n" for line in lines), encoding="ascii")
    os.replace(temp, path)


def _allowed_logins() -> set[str]:
    raw = os.getenv("APEX_BRIDGE_ALLOWED_LOGINS", "")
    return {item.strip() for item in raw.split(",") if item.strip()}


def _require_demo() -> bool:
    return os.getenv("APEX_BRIDGE_DEMO_ONLY", "false").strip().lower() in {"1", "true", "yes", "on"}


class Bridge:
    def __init__(self, files_dir: Path, clock: Callable[[], float] = time.time, sleep: Callable[[float], None] = time.sleep):
        self.dir = Path(files_dir) / "ApexBridge"
        self.clock = clock
        self.sleep = sleep

    def _path(self, kind: str, login: int | str, symbol: str) -> Path:
        return self.dir / f"{kind}_{login}_{safe_symbol(symbol)}.txt"

    # ---------- estado publicado pela EA ----------
    def _decorate(self, state: dict[str, str]) -> dict[str, Any]:
        try:
            age = self.clock() - float(state.get("updated", "0"))
        except ValueError:
            age = math.inf
        result: dict[str, Any] = dict(state)
        result["age_seconds"] = round(age, 2) if math.isfinite(age) else None
        result["alive"] = math.isfinite(age) and -5 <= age <= STATE_MAX_AGE_SECONDS
        result["accepting"] = result["alive"] and state.get("accepting") == "1"
        return result

    def state(self, login: int | str, symbol: str) -> dict[str, Any] | None:
        raw = _read(self._path("state", login, symbol))
        if raw is None or raw.get("v") != PROTOCOL_VERSION or raw.get("login") != str(login):
            return None
        return self._decorate(raw)

    def states(self, login: int | str) -> list[dict[str, Any]]:
        if not self.dir.is_dir():
            return []
        found = []
        for path in sorted(self.dir.glob(f"state_{login}_*.txt")):
            raw = _read(path)
            if raw and raw.get("v") == PROTOCOL_VERSION and raw.get("login") == str(login):
                found.append(self._decorate(raw))
        return found

    # ---------- pedidos ----------
    def _gate(self, state: dict[str, Any] | None, symbol: str, executes: bool) -> dict[str, Any]:
        if state is None or not state["alive"]:
            raise BridgeError(
                f"BoletaRisco nao detectada no grafico {symbol}. Abra a EA nesse grafico do MT5 "
                "com InpApexBridge=true e confira se o Algo Trading esta ligado."
            )
        if not state["accepting"]:
            raise BridgeError(state.get("gate_reason") or "A BoletaRisco nao esta aceitando pedidos do Apex.")
        if executes and _require_demo() and state.get("trade_mode") != "DEMO" and state.get("login") not in _allowed_logins():
            raise BridgeError(
                f"Conta {state.get('trade_mode')}: o Apex so executa em DEMO. Para uma conta de mesa, "
                "inclua o login em APEX_BRIDGE_ALLOWED_LOGINS (backend/.env) e em InpApexAllowedLogins na EA."
            )
        return state

    def check_execution(self, state: dict[str, Any] | None, symbol: str) -> None:
        """Mesmas condicoes usadas antes de enviar uma entrada ou acao."""
        self._gate(state, symbol, True)

    def send(self, login: int | str, symbol: str, action: str, fields: dict[str, str], timeout: float = ACK_TIMEOUT_SECONDS) -> dict[str, Any]:
        executes = action != "PREVIEW"
        with _LOCK:
            self._gate(self.state(login, symbol), symbol, executes)
            request_id = "apx-" + uuid.uuid4().hex[:24]
            lines = [
                f"v={PROTOCOL_VERSION}",
                f"id={request_id}",
                f"login={login}",
                f"symbol={symbol}",
                f"created={int(self.clock())}",
                f"action={action}",
                *[f"{key}={value}" for key, value in fields.items()],
            ]
            command = self._path("cmd", login, symbol)
            ack_path = self._path("ack", login, symbol)
            _write_atomic(command, lines)
            deadline = self.clock() + timeout
            while self.clock() < deadline:
                ack = _read(ack_path)
                if ack and ack.get("id") == request_id:
                    return {
                        "ok": ack.get("ok") == "1",
                        "id": request_id,
                        "action": ack.get("action", action),
                        "message": ack.get("message", ""),
                        "ticket": int(ack["ticket"]) if ack.get("ticket", "").isdigit() else 0,
                        "volume": ack.get("volume") or None,
                        "entry": ack.get("entry") or None,
                        "sl": ack.get("sl") or None,
                        "tp": ack.get("tp") or None,
                        "loss": ack.get("loss") or None,
                    }
                self.sleep(0.02)
            # Sem resposta: se a EA ainda nao pegou o pedido, ele e retirado e nada acontece.
            try:
                command.unlink()
                raise BridgeError("A BoletaRisco nao respondeu e o pedido foi cancelado. Nada foi enviado.")
            except FileNotFoundError:
                raise BridgeError(
                    "A BoletaRisco recebeu o pedido mas nao respondeu a tempo. Confira posicoes e o Diario "
                    "do MT5 antes de repetir."
                ) from None

    def entry(self, login: int | str, symbol: str, order_type: str, risk: float | None, risk_unit: str,
              stop: float | None, target: float | None, entry: float | None, lot: float | None = None) -> dict[str, Any]:
        if order_type not in ENTRY_TYPES:
            raise BridgeError("Tipo de ordem invalido.")
        pending = order_type not in {"BUY", "SELL"}
        if pending and not entry:
            raise BridgeError("Informe o preco da ordem pendente.")
        fields = self._fields(risk, risk_unit, stop, target, entry if pending else None, lot)
        if fields["lot"] or not fields["target"]:
            self._require(login, symbol, (2, 9), "enviar ordem sem stop/alvo ou por lote")
        return self.send(login, symbol, "ENTRY", {"order_type": order_type, **fields})

    def preview(self, login: int | str, symbol: str, risk: float | None, risk_unit: str, stop: float | None,
                target: float | None, entry: float | None, lot: float | None = None) -> dict[str, Any]:
        return self.send(login, symbol, "PREVIEW", self._fields(risk, risk_unit, stop, target, entry, lot), timeout=3.0)

    def _require(self, login: int | str, symbol: str, minimum: tuple[int, int], what: str) -> None:
        state = self.state(login, symbol)
        version = (state or {}).get("ea_version", "0")
        try:
            too_old = tuple(int(part) for part in version.split(".")[:2]) < minimum
        except ValueError:
            too_old = True
        if state and state.get("alive") and too_old:
            raise BridgeError(f"A BoletaRisco {version} ainda nao sabe {what}. Instale a {minimum[0]}.{minimum[1]:02d}.")

    def action(self, login: int | str, symbol: str, action: str) -> dict[str, Any]:
        if action not in ACTIONS:
            raise BridgeError("Acao invalida.")
        return self.send(login, symbol, action, {})

    def ticket_action(self, login: int | str, symbol: str, action: str, ticket: int,
                      sl: float | None = None, tp: float | None = None, price: float | None = None) -> dict[str, Any]:
        """Linhas de ordem do grafico (BoletaRisco 2.08+): mover SL/TP, fechar posicao, mover/cancelar pendente."""
        if action not in TICKET_ACTIONS:
            raise BridgeError("Acao invalida.")
        if ticket <= 0:
            raise BridgeError("Ticket invalido.")
        state = self.state(login, symbol)
        version = (state or {}).get("ea_version", "0")
        try:
            too_old = tuple(int(part) for part in version.split(".")[:2]) < (2, 8)
        except ValueError:
            too_old = True
        if state and state.get("alive") and too_old:
            raise BridgeError(f"A BoletaRisco {version} ainda nao aceita mover ordens pelo grafico. Instale a 2.08.")
        fields = {"ticket": str(int(ticket))}
        # Vazio = manter; 0 = remover (stop/alvo).
        if sl is not None:
            fields["sl"] = format_number(sl)
        if tp is not None:
            fields["tp"] = format_number(tp)
        if price is not None:
            fields["price"] = format_number(price)
        return self.send(login, symbol, action, fields)

    @staticmethod
    def _fields(risk: float | None, risk_unit: str, stop: float | None, target: float | None,
                entry: float | None, lot: float | None = None) -> dict[str, str]:
        """Risco + stop calculam o lote na EA; ou lote fixo (stop/alvo opcionais). Alvo vazio = sem alvo."""
        if risk_unit not in {"USD", "PCT"}:
            raise BridgeError("Unidade de risco invalida.")
        for value in (risk, stop, target, lot):
            if value is not None and value < 0:
                raise BridgeError("Valores nao podem ser negativos.")
        if not lot and (not risk or not stop):
            raise BridgeError("Informe risco e stop, ou um lote fixo.")
        return {
            "risk": format_number(risk) if risk and not lot else "",
            "risk_unit": risk_unit,
            "target": format_number(target) if target else "",
            "stop": format_number(stop) if stop else "",
            "entry": format_number(entry) if entry else "",
            "lot": format_number(lot) if lot else "",
        }
