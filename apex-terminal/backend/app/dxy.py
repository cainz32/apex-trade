"""DXY calculado com os pares da corretora (formula oficial da ICE, a mesma do DXY do TradingView).

DXY = 50.14348112 x EURUSD^-0.576 x USDJPY^0.136 x GBPUSD^-0.119 x USDCAD^0.091 x USDSEK^0.042 x USDCHF^0.036

Sem USDSEK na corretora (ex.: mesas proprietarias), a coroa sueca e aproximada pelo euro
(USDSEK = EURSEK / EURUSD, com EURSEK da corretora ou 11,0): diferenca de centesimos no indice.
"""
from __future__ import annotations

import re
import time
import urllib.request
from typing import Any, Callable

CONSTANT = 50.14348112
WEIGHTS: dict[str, float] = {"EURUSD": -0.576, "USDJPY": 0.136, "GBPUSD": -0.119, "USDCAD": 0.091, "USDSEK": 0.042, "USDCHF": 0.036}
EURSEK_FALLBACK = 11.0
NAMES = {"DXY", "USDX", "DX", "USDOLLAR"}


ECB_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml"
_ecb: dict[str, Any] = {"at": 0.0, "eursek": None}


def parse_ecb(xml: str) -> float | None:
    match = re.search(r"currency=['\"]SEK['\"]\s+rate=['\"]([\d.]+)['\"]", xml)
    return float(match.group(1)) if match else None


def ecb_eursek(fetch: Callable[[], str] | None = None, clock: Callable[[], float] = time.time) -> float | None:
    """EUR/SEK oficial do dia (Banco Central Europeu), em cache por 6 h. Sem internet: o ultimo conhecido."""
    if _ecb["eursek"] is not None and clock() - _ecb["at"] < 6 * 3600:
        return _ecb["eursek"]
    try:
        if fetch is None:
            request = urllib.request.Request(ECB_URL, headers={"User-Agent": "ApexTerminal/1.0"})
            with urllib.request.urlopen(request, timeout=6) as response:  # noqa: S310 (URL fixa)
                xml = response.read().decode("utf-8")
        else:
            xml = fetch()
        value = parse_ecb(xml)
        if value and 5 < value < 20:
            _ecb.update(at=clock(), eursek=value)
    except Exception:
        _ecb["at"] = clock() - 5 * 3600  # tenta de novo em ~1 h
    return _ecb["eursek"]


def is_dxy(symbol: str) -> bool:
    return symbol.strip().upper() in NAMES


def index(prices: dict[str, float]) -> float:
    value = CONSTANT
    for pair, weight in WEIGHTS.items():
        value *= prices[pair] ** weight
    return value


def fill_sek(prices: dict[str, float], eursek: float | None) -> dict[str, float]:
    if "USDSEK" in prices:
        return prices
    return {**prices, "USDSEK": (eursek or EURSEK_FALLBACK) / prices["EURUSD"]}


def build_bars(series: dict[str, list[dict[str, Any]]], eursek: float | None = None) -> list[dict[str, Any]]:
    """Candles do DXY a partir dos candles de cada par (mesmo periodo). Usa os horarios do EURUSD e
    repete o ultimo valor conhecido dos outros pares quando faltar uma vela."""
    master = series.get("EURUSD") or []
    others = {pair: {bar["time"]: bar for bar in bars} for pair, bars in series.items() if pair != "EURUSD"}
    last: dict[str, dict[str, Any]] = {}
    # Valor inicial de cada par: a primeira vela dele (evita perder o comeco do grafico).
    for pair, bars in series.items():
        if pair != "EURUSD" and bars:
            last[pair] = bars[0]
    out = []
    for bar in master:
        for pair, by_time in others.items():
            if bar["time"] in by_time:
                last[pair] = by_time[bar["time"]]
        if any(pair not in last for pair in others):
            continue
        def at(field: str, eur_field: str | None = None) -> float:
            prices = {pair: float(last[pair][field]) for pair in others}
            prices["EURUSD"] = float(bar[eur_field or field])
            return index(fill_sek(prices, eursek))
        o, c = at("open"), at("close")
        # Maxima/minima: o euro manda (57,6% do indice); o resto entra pelo fechamento.
        h = max(o, c, at("close", "low"))
        low = min(o, c, at("close", "high"))
        out.append({"time": bar["time"], "open": round(o, 3), "high": round(h, 3), "low": round(low, 3), "close": round(c, 3)})
    return out


def rates(fetch: Callable[[str], list[dict[str, Any]]], available: Callable[[str], bool]) -> tuple[list[dict[str, Any]], bool]:
    """fetch(par) -> candles; available(par) -> a corretora tem o par. Devolve (candles, aproximado)."""
    pairs = [p for p in WEIGHTS if p != "USDSEK" or available("USDSEK")]
    missing = [p for p in pairs if not available(p)]
    if missing:
        raise ValueError(f"Para calcular o DXY faltam na corretora: {', '.join(missing)}")
    series = {pair: fetch(pair) for pair in pairs}
    eursek = None
    approx = "USDSEK" not in pairs
    if approx and available("EURSEK"):
        sek = fetch("EURSEK")
        eursek = float(sek[-1]["close"]) if sek else None
    if approx and eursek is None:
        eursek = ecb_eursek()
    return build_bars(series, eursek), approx


def tick(price: Callable[[str], float], available: Callable[[str], bool]) -> tuple[float, bool]:
    prices = {pair: price(pair) for pair in WEIGHTS if pair != "USDSEK" or available("USDSEK")}
    approx = "USDSEK" not in prices
    eursek = price("EURSEK") if approx and available("EURSEK") else (ecb_eursek() if approx else None)
    return index(fill_sek(prices, eursek)), approx
