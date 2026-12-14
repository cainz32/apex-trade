"""Calendario economico do Apex: o melhor dos dois mundos.

1. MT5 (publicado pela EA BoletaRisco 2.10 em Common\\Files\\ApexBridge\\calendar_<login>.txt):
   tempo real (o valor "Atual" chega segundos apos a divulgacao) e horarios iguais aos candles.
2. Forex Factory (agenda publica da semana): classificacao de impacto que todo trader conhece;
   e a reserva quando a EA nao esta rodando (sem "Atual" em tempo real).

Horarios devolvidos no horario do SERVIDOR da corretora (como os candles); a interface converte
para o fuso escolhido usando o mesmo deslocamento dos graficos.
"""
from __future__ import annotations

import json
import time
import urllib.request
from datetime import datetime
from pathlib import Path
from typing import Any, Callable

FF_URL = "https://nfs.faireconomy.media/ff_calendar_thisweek.json"
FF_TTL = 30 * 60
MT5_FRESH_SECONDS = 45 * 60
IMPORTANCE = {0: "none", 1: "low", 2: "medium", 3: "high"}
FF_IMPACT = {"high": "high", "medium": "medium", "low": "low", "holiday": "holiday", "non-economic": "none"}

_ff_cache: dict[str, Any] = {"at": 0.0, "events": []}


def parse_mt5_calendar(text: str) -> tuple[list[dict[str, Any]], float | None]:
    events: list[dict[str, Any]] = []
    updated: float | None = None
    for raw in text.splitlines():
        if raw.startswith("updated="):
            try:
                updated = float(raw.split("=", 1)[1])
            except ValueError:
                updated = None
        if not raw.startswith("ev="):
            continue
        parts = raw[3:].split("|")
        if len(parts) < 9:
            continue
        try:
            when = int(parts[0])
            importance = int(parts[2])
        except ValueError:
            continue
        events.append({
            "id": f"mt5-{parts[8]}", "time": when, "currency": parts[1].upper(), "impact": IMPORTANCE.get(importance, "low"),
            "title": parts[3], "actual": parts[4], "forecast": parts[5], "previous": parts[6], "country": parts[7].upper(),
            "source": "mt5", "ff_impact": None,
        })
    return events, updated


def read_mt5_calendar(bridge_dir: Path, login: int | str, clock: Callable[[], float] = time.time) -> list[dict[str, Any]] | None:
    """Lista completa (a cada 30 min) + arquivo curto do "Atual" (EA 2.11, a cada 10-60 s) por cima."""
    try:
        text = (Path(bridge_dir) / f"calendar_{login}.txt").read_text(encoding="latin-1")
    except OSError:
        return None
    events, updated = parse_mt5_calendar(text)
    try:
        live, live_updated = parse_mt5_calendar((Path(bridge_dir) / f"calendar_live_{login}.txt").read_text(encoding="latin-1"))
    except OSError:
        live, live_updated = [], None
    newest = max(u for u in (updated, live_updated) if u is not None) if (updated or live_updated) else None
    if newest is None or clock() - newest > MT5_FRESH_SECONDS:
        return None  # EA parada: dados velhos nao contam como tempo real
    if live and live_updated is not None and clock() - live_updated <= MT5_FRESH_SECONDS:
        by_id = {e["id"]: e for e in events}
        for item in live:
            if item["id"] in by_id:
                by_id[item["id"]].update(actual=item["actual"], forecast=item["forecast"] or by_id[item["id"]]["forecast"], previous=item["previous"] or by_id[item["id"]]["previous"])
            else:
                events.append(item)
    return events


def parse_ff(payload: list[dict[str, Any]], server_offset: int) -> list[dict[str, Any]]:
    events = []
    for i, item in enumerate(payload):
        try:
            when_utc = datetime.fromisoformat(str(item.get("date", ""))).timestamp()
        except ValueError:
            continue
        impact = FF_IMPACT.get(str(item.get("impact", "")).strip().lower(), "low")
        events.append({
            "id": f"ff-{i}-{int(when_utc)}", "time": int(when_utc) + int(server_offset), "currency": str(item.get("country", "")).upper(),
            "impact": impact, "title": str(item.get("title", "")), "actual": str(item.get("actual", "") or ""),
            "forecast": str(item.get("forecast", "") or ""), "previous": str(item.get("previous", "") or ""),
            "country": "", "source": "ff", "ff_impact": impact,
        })
    return events


def fetch_ff(server_offset: int, fetch: Callable[[], list[dict[str, Any]]] | None = None, clock: Callable[[], float] = time.time) -> list[dict[str, Any]]:
    now = clock()
    if _ff_cache["events"] and now - _ff_cache["at"] < FF_TTL and _ff_cache.get("offset") == server_offset:
        return _ff_cache["events"]
    try:
        if fetch is None:
            request = urllib.request.Request(FF_URL, headers={"User-Agent": "ApexTerminal/1.0"})
            with urllib.request.urlopen(request, timeout=8) as response:  # noqa: S310 (URL fixa)
                payload = json.loads(response.read().decode("utf-8"))
        else:
            payload = fetch()
        events = parse_ff(payload if isinstance(payload, list) else [], server_offset)
        _ff_cache.update(at=now, events=events, offset=server_offset)
        return events
    except Exception:
        return _ff_cache["events"]  # sem internet: usa o que ja tinha


def merge(mt5_events: list[dict[str, Any]] | None, ff_events: list[dict[str, Any]]) -> tuple[str, list[dict[str, Any]]]:
    """MT5 manda (tempo real); o impacto do FF entra nos eventos que batem (mesma moeda, ate 2 min)."""
    if not mt5_events:
        return ("ff" if ff_events else "none"), sorted(ff_events, key=lambda e: e["time"])
    by_currency: dict[str, list[dict[str, Any]]] = {}
    for ev in ff_events:
        by_currency.setdefault(ev["currency"], []).append(ev)
    used: set[str] = set()
    for ev in mt5_events:
        candidates = [f for f in by_currency.get(ev["currency"], []) if abs(f["time"] - ev["time"]) <= 120 and f["id"] not in used]
        if candidates:
            # Mais de um no mesmo horario: o de nome mais parecido.
            words = set(ev["title"].lower().split())
            best = max(candidates, key=lambda f: len(words & set(f["title"].lower().split())))
            used.add(best["id"])
            ev["ff_impact"] = best["impact"]
            if not ev["forecast"] and best["forecast"]:
                ev["forecast"] = best["forecast"]
    # Eventos que o MT5 nao tem (ex.: discursos do Fed): entram do Forex Factory (alto/medio impacto),
    # desde que nao haja um evento da mesma moeda no mesmo horario (evita duplicar com nome diferente).
    extra = [f for f in ff_events if f["id"] not in used and f["impact"] in ("high", "medium")
             and not any(m["currency"] == f["currency"] and abs(m["time"] - f["time"]) <= 120 for m in mt5_events)]
    return ("mt5+ff" if ff_events else "mt5"), sorted(mt5_events + extra, key=lambda e: e["time"])
