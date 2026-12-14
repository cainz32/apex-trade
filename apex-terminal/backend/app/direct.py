"""Ordens diretas: o conector envia ao MT5 sem a BoletaRisco no grafico.

So e usado quando o usuario liga "Ordens diretas" nas Configuracoes do Apex E a BoletaRisco
nao esta aberta no grafico do ativo (com a EA presente, ela continua executando e as regras dela valem).
As regras de entrada sao as mesmas da BoletaRisco (MakePlan): lote pelo risco em dinheiro com
order_calc_profit, lote arredondado para baixo, nunca acima do risco, stop obrigatorio no modo risco,
alvo em US$ convertido em preco, distancia minima da corretora, margem com reserva de 10%.
A Trava do dia e o Guarda-costas do Apex conferem a entrada antes de ela chegar aqui.

As respostas tem o mesmo formato das da ponte (ok, message, ticket, volume, entry, sl, tp, loss).
"""
from __future__ import annotations

import json
import math
import os
import time
import uuid
from pathlib import Path
from typing import Any

from . import mt5_service as svc

MAGIC = 17102026  # o mesmo da BoletaRisco: se a EA for aberta depois, ela reconhece as ordens
DEVIATION = 10
MAX_RISK_PERCENT = 5.0
MARGIN_RESERVE = 0.10
STOP_SPREAD_WARN = 3.0  # stop a menos de 3 spreads do preco de fechamento: avisa na boleta
PARTIAL_PERCENT = 50.0
COMMENT = "Apex direto"
ENTRY_TYPES = {"BUY", "SELL", "BUY_LIMIT", "SELL_LIMIT", "BUY_STOP", "SELL_STOP"}


class DirectError(RuntimeError):
    """Pedido recusado antes de chegar a corretora; a mensagem e mostrada ao usuario."""


# ---------- configuracao (liga/desliga) ----------
def _settings_file() -> Path:
    env_file = os.getenv("APEX_ENV_FILE", "").strip()
    base = Path(env_file).parent if env_file else Path.home() / ".apex-terminal"
    return base / "ordens-diretas.json"


def settings() -> dict[str, Any]:
    try:
        raw = json.loads(_settings_file().read_text(encoding="utf-8"))
        return {"enabled": bool(raw.get("enabled", True)), "changed_at": raw.get("changed_at")}
    except (OSError, ValueError):
        return {"enabled": True, "changed_at": None}  # Apex 2.0: executa direto por padrao


def enabled() -> bool:
    return bool(settings()["enabled"])


def save_settings(on: bool) -> dict[str, Any]:
    path = _settings_file()
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(f".{uuid.uuid4().hex[:6]}.part")
    temp.write_text(json.dumps({"enabled": bool(on), "changed_at": int(time.time())}), encoding="utf-8")
    os.replace(temp, path)
    return settings()


# ---------- ajudantes ----------
def _m():
    if svc.mt5 is None:
        raise DirectError("MetaTrader5 indisponivel neste PC.")
    return svc.mt5


def _const(name: str, default: int) -> int:
    return int(getattr(svc.mt5, name, default))


def _ok_codes() -> set[int]:
    return {_const("TRADE_RETCODE_DONE", 10009), _const("TRADE_RETCODE_PLACED", 10008),
            _const("TRADE_RETCODE_DONE_PARTIAL", 10010), _const("TRADE_RETCODE_NO_CHANGES", 10025)}


def _round_tick(price: float, tick: float, digits: int) -> float:
    if tick > 0:
        price = round(price / tick) * tick
    return round(price, digits)


def _floor_step(volume: float, step: float) -> float:
    return round(math.floor(volume / step + 1e-9) * step, 8)


def _filling(info: Any) -> int:
    mode = int(getattr(info, "filling_mode", 0) or 0)
    if mode & _const("SYMBOL_FILLING_FOK", 1):
        return _const("ORDER_FILLING_FOK", 0)
    if mode & _const("SYMBOL_FILLING_IOC", 2):
        return _const("ORDER_FILLING_IOC", 1)
    return _const("ORDER_FILLING_RETURN", 2)


def block_reason() -> str | None:
    """Mesmas permissoes que a BoletaRisco confere (TradingBlockReason), para o caminho direto."""
    if not enabled():
        return "Ordens diretas desligadas (Configuracoes > Ordens diretas)."
    connected, error = svc.ensure_connected()
    if not connected:
        return error or "MT5 desconectado."
    mt5 = _m()
    with svc._LOCK:
        terminal = mt5.terminal_info()
        account = mt5.account_info()
    if terminal is None or account is None:
        return "Nao foi possivel ler o MT5."
    if not getattr(terminal, "connected", True):
        return "O MT5 esta sem conexao com a corretora."
    if not getattr(terminal, "trade_allowed", False):
        return "Algo Trading desligado neste MT5. Ligue o botao Algo Trading no topo do MT5."
    if not getattr(account, "trade_allowed", True):
        return "Conta sem permissao para negociar."
    if not getattr(account, "trade_expert", True):
        return "Conta sem permissao de negociacao automatica (EA/API)."
    return None


def _result(ok: bool, action: str, message: str, **extra: Any) -> dict[str, Any]:
    out = {"ok": ok, "id": "dir-" + uuid.uuid4().hex[:20], "action": action, "message": message, "ticket": 0,
           "volume": None, "entry": None, "sl": None, "tp": None, "loss": None, "route": "direct"}
    out.update(extra)
    return out


def _send(request: dict[str, Any]) -> Any:
    mt5 = _m()
    result = mt5.order_send(request)
    if result is None:
        raise DirectError(f"O MT5 nao respondeu ao pedido: {mt5.last_error()}. Confira as posicoes antes de repetir.")
    return result


INVALID_FILL = 10030
PRICE_MOVED = {10004, 10015, 10020, 10021}  # requote, preco invalido, precos mudaram, sem preco


def _send_market(request: dict[str, Any]) -> Any:
    """Ordem a mercado: se a corretora recusar o tipo de execucao (comum em indices, ex.: DAX), tenta os
    outros (FOK, IOC, RETURN); se o preco andou no meio do caminho, tenta de novo com o preco atual."""
    mt5 = _m()
    result = _send(request)
    code = int(getattr(result, "retcode", 0))
    if code == INVALID_FILL:
        for fill in (_const("ORDER_FILLING_FOK", 0), _const("ORDER_FILLING_IOC", 1), _const("ORDER_FILLING_RETURN", 2)):
            if fill == request.get("type_filling"):
                continue
            result = _send({**request, "type_filling": fill})
            code = int(getattr(result, "retcode", 0))
            if code != INVALID_FILL:
                request = {**request, "type_filling": fill}
                break
    if code in PRICE_MOVED:
        tick = mt5.symbol_info_tick(request["symbol"])
        if tick is not None:
            sell = int(request.get("type", 0)) == _const("ORDER_TYPE_SELL", 1)
            result = _send({**request, "price": float(tick.bid if sell else tick.ask), "deviation": max(DEVIATION, 30)})
    return result


def _refused(result: Any) -> str:
    return f"Recusado pela corretora: {int(getattr(result, 'retcode', 0))} {getattr(result, 'comment', '')}".strip()


# ---------- plano de entrada (igual ao MakePlan da BoletaRisco) ----------
def plan(symbol: str, order_type: str, risk: float | None, risk_unit: str, stop: float | None,
         target: float | None, entry: float | None, lot: float | None,
         stop_distance: float | None = None, target_rr: float | None = None) -> dict[str, Any]:
    """stop_distance/target_rr: stop e alvo como DISTANCIA do preco de entrada desta conta (o grafico pode ser
    de outra corretora, com preco um pouco diferente; a distancia e o que o trader escolheu)."""
    if order_type not in ENTRY_TYPES:
        raise DirectError("Tipo de ordem invalido.")
    mt5 = _m()
    buy = order_type.startswith("BUY")
    market = order_type in {"BUY", "SELL"}
    fixed = bool(lot and lot > 0)
    if not fixed and not (risk and risk > 0):
        raise DirectError("Informe o risco, maior que zero.")
    has_distance = bool(stop_distance and stop_distance > 0)
    if not fixed and not (stop and stop > 0) and not has_distance:
        raise DirectError("Informe um stop maior que zero.")
    if risk_unit not in {"USD", "PCT"}:
        raise DirectError("Unidade de risco invalida.")
    info = mt5.symbol_info(symbol)
    tick = mt5.symbol_info_tick(symbol)
    if info is not None and tick is None and hasattr(mt5, "symbol_select"):
        # Ativo fora do Market Watch (comum em indices como o DAX): habilita e pede a cotacao de novo.
        mt5.symbol_select(symbol, True)
        for _ in range(10):
            tick = mt5.symbol_info_tick(symbol)
            if tick is not None and float(getattr(tick, "bid", 0) or 0) > 0:
                break
            time.sleep(0.05)
    account = mt5.account_info()
    if info is None or tick is None or account is None:
        raise DirectError(f"Nao foi possivel consultar {symbol}: {mt5.last_error()}")
    if getattr(info, "trade_mode", 4) == _const("SYMBOL_TRADE_MODE_DISABLED", 0):
        raise DirectError(f"Negociacao nao permitida para {symbol}.")
    bid, ask = float(tick.bid), float(tick.ask)
    if bid <= 0 or ask <= 0:
        raise DirectError("Sem cotacao valida.")
    digits = int(getattr(info, "digits", 5))
    point = float(getattr(info, "point", 0) or 0)
    tick_size = float(getattr(info, "trade_tick_size", 0) or point or 0)
    if market:
        price = ask if buy else bid
    else:
        if not entry or entry <= 0:
            raise DirectError("Informe o preco da ordem pendente.")
        price = _round_tick(float(entry), tick_size, digits)
    side = _const("ORDER_TYPE_BUY", 0) if buy else _const("ORDER_TYPE_SELL", 1)
    min_distance = float(getattr(info, "trade_stops_level", 0) or 0) * point
    reference = (bid if buy else ask) if market else price

    if stop and stop > 0:
        sl = _round_tick(float(stop), tick_size, digits)
    elif has_distance:
        sl = _round_tick(price - float(stop_distance) if buy else price + float(stop_distance), tick_size, digits)
    else:
        sl = 0.0
    if sl:
        distance = price - sl if buy else sl - price
        if distance <= 0:
            raise DirectError("Stop deve ficar abaixo da compra ou acima da venda.")
        if (reference - sl if buy else sl - reference) + 1e-10 < min_distance:
            raise DirectError("Stop muito proximo para as regras do ativo.")
    # Stop curto para o spread desta conta: a posicao abre ja perto do stop e pode fechar em segundos.
    warn = None
    spread = max(0.0, ask - bid)
    if sl and spread > 0:
        gap = (reference - sl) if buy else (sl - reference)
        if gap < STOP_SPREAD_WARN * spread:
            unit = point if point > 0 else (10 ** -digits)
            pts = lambda v: f"{max(0.0, v) / unit:.0f}"  # noqa: E731
            warn = (f"Stop curto: fica a {pts(gap)} pontos do preço de fechamento e o spread aqui é de {pts(spread)} pontos. "
                    "Pode fechar em segundos.")
    if not market:
        gap = {"BUY_LIMIT": ask - price, "SELL_LIMIT": price - bid, "BUY_STOP": price - ask, "SELL_STOP": bid - price}[order_type]
        if gap <= 0 or gap + 1e-10 < min_distance:
            raise DirectError("Preco pendente no lado errado ou perto do mercado.")

    minvol = float(getattr(info, "volume_min", 0) or 0)
    maxvol = float(getattr(info, "volume_max", 0) or 0)
    step = float(getattr(info, "volume_step", 0) or 0)
    if minvol <= 0 or step <= 0:
        raise DirectError("Especificacao de lote invalida no ativo.")

    budget = 0.0
    if fixed:
        volume = _floor_step(float(lot), step)
        if volume < minvol - 1e-12:
            raise DirectError(f"Lote abaixo do minimo do ativo ({minvol:g}).")
        if maxvol and volume > maxvol + 1e-12:
            raise DirectError(f"Lote acima do maximo do ativo ({maxvol:g}).")
        loss = 0.0
        if sl:
            result = mt5.order_calc_profit(side, symbol, volume, price, sl)
            loss = -float(result) if result is not None else 0.0
    else:
        if risk_unit == "PCT":
            if risk > MAX_RISK_PERCENT:
                raise DirectError(f"Risco de {risk:.2f}% acima do teto de {MAX_RISK_PERCENT:.2f}%.")
            budget = float(account.balance) * float(risk) / 100.0
        else:
            budget = float(risk)
        if budget <= 0:
            raise DirectError("Saldo insuficiente para o risco em %.")
        # Referencia em 1 lote (o MT5 arredonda o valor a centavos: no lote minimo o erro e grande).
        ref = mt5.order_calc_profit(side, symbol, 1.0, price, sl)
        if ref is None or float(ref) >= 0:
            raise DirectError("Nao foi possivel calcular a perda no stop.")
        raw = budget / -float(ref)
        volume = _floor_step(min(raw, maxvol) if maxvol else raw, step)
        loss = math.inf
        for _ in range(50):  # nunca acima do risco: desce de passo em passo ate caber
            if volume < minvol - 1e-12:
                raise DirectError("Lote minimo excede o risco informado. Ordem bloqueada.")
            result = mt5.order_calc_profit(side, symbol, volume, price, sl)
            if result is None:
                raise DirectError("Falha ao conferir o risco calculado.")
            loss = -float(result)
            if loss <= budget + 1e-7:
                break
            volume = round(volume - step, 8)
        if loss > budget + 1e-7:
            raise DirectError("Lote calculado excedeu o risco. Ordem bloqueada.")

    tp = 0.0
    reward = None
    if target_rr and target_rr > 0 and sl:
        dist = abs(price - sl) * float(target_rr)
        tp = _round_tick(price + dist if buy else price - dist, tick_size, digits)
        gain = mt5.order_calc_profit(side, symbol, volume, price, tp)
        reward = round(float(gain), 2) if gain is not None else None
        if (tp - reference if buy else reference - tp) + 1e-10 < min_distance:
            raise DirectError("Alvo muito proximo para as regras do ativo.")
    elif target and target > 0:
        tp, reward = _dollar_target(mt5, side, symbol, volume, price, buy, float(target), tick_size, digits)
        if (tp - reference if buy else reference - tp) + 1e-10 < min_distance:
            raise DirectError("Alvo em US$ muito proximo para as regras do ativo.")

    margin = mt5.order_calc_margin(side, symbol, volume, price) if hasattr(mt5, "order_calc_margin") else 0.0
    if margin is None:
        raise DirectError("Falha ao estimar a margem necessaria.")
    usable = float(getattr(account, "margin_free", 0) or 0) * (1.0 - MARGIN_RESERVE)
    if float(margin) > usable or usable <= 0:
        raise DirectError("Margem livre insuficiente, considerando a reserva.")
    return {"buy": buy, "market": market, "price": round(price, digits), "sl": sl, "tp": tp, "volume": volume,
            "loss": round(loss, 2), "reward": reward, "budget": round(budget, 2), "digits": digits, "info": info,
            "warn": warn}


def _dollar_target(mt5: Any, side: int, symbol: str, volume: float, entry: float, buy: bool, target: float,
                   tick_size: float, digits: int) -> tuple[float, float]:
    """Preco do alvo para lucrar `target` (o tick inteiro mais proximo que alcanca o valor), como DollarTarget()."""
    if tick_size <= 0:
        raise DirectError("Nao foi possivel calcular o preco do alvo em US$.")
    probe = max(1, round(entry * 0.01 / tick_size))
    edge = entry + (probe if buy else -probe) * tick_size
    sample = mt5.order_calc_profit(side, symbol, volume, entry, edge) if edge > 0 else None
    if sample is None or float(sample) <= 0:
        raise DirectError("Nao foi possivel calcular o preco do alvo em US$.")
    ticks = max(1, math.ceil(target / (float(sample) / probe) - 1e-9))
    tolerance = max(1e-8, target * 1e-10)
    for _ in range(20):  # corrige arredondamentos da conversao de moeda
        price = round(entry + (ticks if buy else -ticks) * tick_size, digits)
        if price <= 0:
            break
        profit = mt5.order_calc_profit(side, symbol, volume, entry, price)
        if profit is None:
            break
        if float(profit) + tolerance >= target:
            if ticks > 1:
                back = round(entry + ((ticks - 1) if buy else -(ticks - 1)) * tick_size, digits)
                prev = mt5.order_calc_profit(side, symbol, volume, entry, back)
                if prev is not None and float(prev) + tolerance >= target:
                    ticks -= 1
                    continue
            return price, round(float(profit), 2)
        ticks += 1
    raise DirectError("Nao foi possivel calcular o preco do alvo em US$.")


# ---------- pedidos ----------
def entry(symbol: str, order_type: str, risk: float | None, risk_unit: str, stop: float | None,
          target: float | None, entry_price: float | None, lot: float | None,
          stop_distance: float | None = None, target_rr: float | None = None) -> dict[str, Any]:
    why = block_reason()
    if why:
        raise DirectError(why)
    mt5 = _m()
    with svc._LOCK:
        if _netting_conflict(mt5, symbol):
            raise DirectError("Conta netting: encerre a posicao ou cancele as pendentes deste ativo primeiro.")
        p = plan(symbol, order_type, risk, risk_unit, stop, target, entry_price, lot, stop_distance, target_rr)
        types = {"BUY": "ORDER_TYPE_BUY", "SELL": "ORDER_TYPE_SELL", "BUY_LIMIT": "ORDER_TYPE_BUY_LIMIT",
                 "SELL_LIMIT": "ORDER_TYPE_SELL_LIMIT", "BUY_STOP": "ORDER_TYPE_BUY_STOP", "SELL_STOP": "ORDER_TYPE_SELL_STOP"}
        defaults = {"BUY": 0, "SELL": 1, "BUY_LIMIT": 2, "SELL_LIMIT": 3, "BUY_STOP": 4, "SELL_STOP": 5}
        request = {
            "action": _const("TRADE_ACTION_DEAL", 1) if p["market"] else _const("TRADE_ACTION_PENDING", 5),
            "symbol": symbol, "volume": p["volume"], "type": _const(types[order_type], defaults[order_type]),
            "price": p["price"], "sl": p["sl"], "tp": p["tp"], "deviation": DEVIATION, "magic": MAGIC,
            "comment": COMMENT, "type_time": _const("ORDER_TIME_GTC", 0),
            "type_filling": _filling(p["info"]) if p["market"] else _const("ORDER_FILLING_RETURN", 2),
        }
        if hasattr(mt5, "order_check"):
            check = mt5.order_check(request)
            if check is not None and int(getattr(check, "retcode", 0)) not in _ok_codes() | {0}:
                raise DirectError(f"OrderCheck: {int(check.retcode)} {getattr(check, 'comment', '')}".strip())
        result = _send_market(request) if p["market"] else _send(request)
    ok = int(result.retcode) in _ok_codes()
    digits = p["digits"]
    fmt = lambda v: f"{v:.{digits}f}" if v else None  # noqa: E731
    pt = lambda v, d=2: f"{v:,.{d}f}".replace(",", "X").replace(".", ",").replace("X", ".")  # noqa: E731 - 1.234,56
    kind = "" if p["market"] else (" limite" if "LIMIT" in order_type else " stop")
    message = (f"{'Compra' if p['buy'] else 'Venda'}{kind} enviada · lote {pt(p['volume'])}"
               + (f" · risco US$ {pt(p['loss'])}" if p["loss"] else "")
               + (f" · alvo +US$ {pt(p['reward'])}" if p.get("reward") else "")) if ok else _refused(result)
    return _result(ok, f"ENTRY {order_type}", message, ticket=int(getattr(result, "order", 0) or 0),
                   volume=f"{p['volume']:g}", entry=fmt(float(getattr(result, "price", 0) or p["price"])),
                   sl=fmt(p["sl"]), tp=fmt(p["tp"]), loss=f"{p['loss']:.2f}" if p["loss"] else None)


def plan_view(symbol: str, order_type: str, risk: float | None, risk_unit: str, stop: float | None,
              target: float | None, entry_price: float | None, lot: float | None,
              stop_distance: float | None = None, target_rr: float | None = None) -> dict[str, Any]:
    """O que sairia nesta conta agora (lote, stop, alvo, perda e ganho), sem enviar nada. Erros voltam como texto."""
    mt5 = _m()
    with svc._LOCK:
        try:
            p = plan(symbol, order_type, risk, risk_unit, stop, target, entry_price, lot, stop_distance, target_rr)
        except DirectError as exc:
            return {"ok": False, "message": str(exc), "broker_symbol": symbol}
        account = mt5.account_info()
    return {"ok": True, "message": "", "broker_symbol": symbol, "volume": p["volume"], "price": p["price"], "sl": p["sl"],
            "tp": p["tp"], "loss": p["loss"], "reward": p["reward"], "budget": p["budget"], "digits": p["digits"], "warn": p["warn"],
            "currency": str(getattr(account, "currency", "USD")) if account is not None else "USD"}


def preview(symbol: str, risk: float | None, risk_unit: str, stop: float | None, target: float | None,
            entry_price: float | None, lot: float | None) -> dict[str, Any]:
    mt5 = _m()
    with svc._LOCK:
        tick = mt5.symbol_info_tick(symbol)
        buy = not (stop and tick is not None and stop > float(tick.ask))
        kind = ("BUY" if buy else "SELL") if not entry_price else ("BUY_LIMIT" if buy else "SELL_LIMIT")
        try:
            p = plan(symbol, kind, risk, risk_unit, stop, target, entry_price, lot)
        except DirectError as exc:
            return _result(False, "PREVIEW", str(exc))
    return _result(True, "PREVIEW", f"Lote {p['volume']:g} | risco US$ {p['loss']:.2f}. Nenhuma ordem enviada.",
                   volume=f"{p['volume']:g}", loss=f"{p['loss']:.2f}")


def _netting_conflict(mt5: Any, symbol: str) -> bool:
    account = mt5.account_info()
    hedging = _const("ACCOUNT_MARGIN_MODE_RETAIL_HEDGING", 2)
    if account is None or int(getattr(account, "margin_mode", hedging)) == hedging:
        return False
    return bool(mt5.positions_get(symbol=symbol)) or bool(mt5.orders_get(symbol=symbol))


def _is_buy_position(position: Any) -> bool:
    return int(getattr(position, "type", 0)) == _const("POSITION_TYPE_BUY", 0)


def _close(mt5: Any, position: Any, volume: float | None = None) -> Any:
    symbol = position.symbol
    info = mt5.symbol_info(symbol)
    tick = mt5.symbol_info_tick(symbol)
    if info is None or tick is None:
        raise DirectError(f"Sem cotacao para fechar {symbol}.")
    buy = _is_buy_position(position)
    return _send_market({
        "action": _const("TRADE_ACTION_DEAL", 1), "symbol": symbol, "position": int(position.ticket),
        "volume": float(volume or position.volume), "type": _const("ORDER_TYPE_SELL", 1) if buy else _const("ORDER_TYPE_BUY", 0),
        "price": float(tick.bid if buy else tick.ask), "deviation": DEVIATION, "magic": int(getattr(position, "magic", 0) or MAGIC),
        "comment": COMMENT, "type_time": _const("ORDER_TIME_GTC", 0), "type_filling": _filling(info),
    })


def action(symbol: str, what: str) -> dict[str, Any]:
    """CLOSE, CANCEL, BE e PARTIAL em todas as posicoes/pendentes deste ativo (como os botoes da boleta)."""
    closing = what in {"CLOSE", "CANCEL"}
    why = _close_block() if closing else block_reason()
    if why:
        raise DirectError(why)
    mt5 = _m()
    ok = skip = fail = 0
    with svc._LOCK:
        if what == "CANCEL":
            for order in mt5.orders_get(symbol=symbol) or []:
                res = _send({"action": _const("TRADE_ACTION_REMOVE", 8), "order": int(order.ticket)})
                ok, fail = (ok + 1, fail) if int(res.retcode) in _ok_codes() else (ok, fail + 1)
            return _result(fail == 0, what, f"Pendentes canceladas: {ok} | falhas: {fail}")
        for position in mt5.positions_get(symbol=symbol) or []:
            if what == "CLOSE":
                res = _close(mt5, position)
            elif what == "PARTIAL":
                info = mt5.symbol_info(symbol)
                part = _partial_volume(float(position.volume), float(info.volume_step), float(info.volume_min)) if info else 0
                if part <= 0:
                    skip += 1
                    continue
                res = _close(mt5, position, part)
            else:  # BE
                target = _be_price(mt5, position)
                if target is None:
                    skip += 1
                    continue
                res = _send({"action": _const("TRADE_ACTION_SLTP", 6), "symbol": symbol, "position": int(position.ticket),
                             "sl": target, "tp": float(position.tp or 0)})
            ok, fail = (ok + 1, fail) if int(res.retcode) in _ok_codes() else (ok, fail + 1)
    labels = {"CLOSE": "Fechamentos aceitos", "PARTIAL": f"Parcial {PARTIAL_PERCENT:.0f}%", "BE": "Zero a zero"}
    tail = f" | sem alteracao: {skip}" if what in {"BE", "PARTIAL"} else ""
    return _result(fail == 0, what, f"{labels[what]}: {ok}{tail} | falhas: {fail}")


def _close_block() -> str | None:
    """Fechar e cancelar so reduzem o risco: dispensam o liga/desliga das ordens diretas."""
    connected, error = svc.ensure_connected()
    if not connected:
        return error or "MT5 desconectado."
    mt5 = _m()
    with svc._LOCK:
        terminal = mt5.terminal_info()
    if terminal is not None and not getattr(terminal, "trade_allowed", False):
        return "Algo Trading desligado neste MT5. Ligue o botao Algo Trading no topo do MT5."
    return None


def _partial_volume(volume: float, step: float, minvol: float) -> float:
    if step <= 0 or minvol <= 0 or volume <= 0:
        return 0.0
    want = math.floor(volume * PARTIAL_PERCENT / 100.0 / step + 1e-9) * step
    if want < minvol - 1e-9 or volume - want < minvol - 1e-9:
        return 0.0
    return round(want, 8)


def _be_price(mt5: Any, position: Any) -> float | None:
    info = mt5.symbol_info(position.symbol)
    tick = mt5.symbol_info_tick(position.symbol)
    if info is None or tick is None:
        return None
    buy = _is_buy_position(position)
    size = float(getattr(info, "trade_tick_size", 0) or 0)
    point = float(getattr(info, "point", 0) or 0)
    digits = int(getattr(info, "digits", 5))
    if size <= 0:
        return None
    open_price = float(position.price_open)
    desired = round((math.ceil(open_price / size - 1e-9) if buy else math.floor(open_price / size + 1e-9)) * size, digits)
    levels = max(int(getattr(info, "trade_stops_level", 0) or 0), int(getattr(info, "trade_freeze_level", 0) or 0))
    distance = float(tick.bid) - desired if buy else desired - float(tick.ask)
    old = float(position.sl or 0)
    if distance <= 0 or distance < levels * point or (old > 0 and (old >= desired if buy else old <= desired)):
        return None  # nao piora um stop existente nem coloca o BE alem do mercado
    return desired


def ticket_action(symbol: str, what: str, ticket: int, sl: float | None = None, tp: float | None = None,
                  price: float | None = None) -> dict[str, Any]:
    """Linhas do grafico: mover stop/alvo, fechar uma posicao, mover/cancelar uma pendente. Vazio = manter, 0 = tirar."""
    closing = what in {"CLOSE_POSITION", "CANCEL_ORDER"}
    why = _close_block() if closing else block_reason()
    if why:
        raise DirectError(why)
    mt5 = _m()
    with svc._LOCK:
        info = mt5.symbol_info(symbol)
        digits = int(getattr(info, "digits", 5)) if info is not None else 5
        size = float(getattr(info, "trade_tick_size", 0) or 0) if info is not None else 0.0
        norm = lambda v: _round_tick(float(v), size, digits) if v and v > 0 else 0.0  # noqa: E731
        if what in {"MODIFY_POSITION", "CLOSE_POSITION"}:
            found = [p for p in (mt5.positions_get(ticket=int(ticket)) or []) if p.symbol == symbol]
            if not found:
                raise DirectError("Posicao nao encontrada neste ativo.")
            position = found[0]
            if what == "CLOSE_POSITION":
                res, done = _close(mt5, position), "Posicao encerrada"
            else:
                res = _send({"action": _const("TRADE_ACTION_SLTP", 6), "symbol": symbol, "position": int(ticket),
                             "sl": norm(sl) if sl is not None else float(position.sl or 0),
                             "tp": norm(tp) if tp is not None else float(position.tp or 0)})
                done = "Stop/alvo atualizados"
        else:
            found = [o for o in (mt5.orders_get(ticket=int(ticket)) or []) if o.symbol == symbol]
            if not found:
                raise DirectError("Ordem pendente nao encontrada neste ativo.")
            order = found[0]
            if what == "CANCEL_ORDER":
                res, done = _send({"action": _const("TRADE_ACTION_REMOVE", 8), "order": int(ticket)}), "Ordem cancelada"
            else:
                res = _send({"action": _const("TRADE_ACTION_MODIFY", 7), "order": int(ticket), "symbol": symbol,
                             "price": norm(price) if price else float(order.price_open),
                             "sl": norm(sl) if sl is not None else float(order.sl or 0),
                             "tp": norm(tp) if tp is not None else float(order.tp or 0),
                             "type_time": int(getattr(order, "type_time", 0) or 0),
                             "expiration": int(getattr(order, "time_expiration", 0) or 0)})
                done = "Ordem atualizada"
    ok = int(res.retcode) in _ok_codes()
    return _result(ok, what, f"{done} (ticket {int(ticket)})." if ok else _refused(res), ticket=int(ticket))
