# Rodar: python backend/tests/stress_mt5_travado.py backend   (precisa de httpx, numpy, websockets, uvicorn)
# Passa se: status_desconectado == 0, status_falhas == 0 e mn1/m5_depois == 200.
"""Teste de estresse: MT5 falso que TRAVA 20 s no mensal; o conector precisa continuar respondendo."""
import asyncio, sys, threading, time
from types import SimpleNamespace
sys.path.insert(0, sys.argv[1])
import numpy as np
from app import mt5_service
mt5_service.platform.system = lambda: "Windows"

now = int(time.time())
def bars(n, step):
    dt = np.dtype([("time", "i8"), ("open", "f8"), ("high", "f8"), ("low", "f8"), ("close", "f8")])
    return np.array([(now - (n - i) * step, 1.1, 1.2, 1.0, 1.15) for i in range(n)], dtype=dt)
TF = {k: i for i, k in enumerate(["M1", "M5", "M15", "M30", "H1", "H4", "D1", "W1", "MN1"])}
def copy_rates_from_pos(sym, tf, start, count):
    if tf == TF["MN1"]:
        time.sleep(20)  # o "travamento" do mensal
    return bars(min(count, 300), 60)
acc = SimpleNamespace(login=1, server="Goat", currency="USD", trade_mode=0, balance=1000.0, name="x", company="y")
fake = SimpleNamespace(
    terminal_info=lambda: SimpleNamespace(connected=True, name="MT5", company="y", data_path="/tmp"),
    account_info=lambda: acc, initialize=lambda **k: True, last_error=lambda: (1, "ok"),
    symbol_info=lambda s: SimpleNamespace(visible=True, digits=5, name=s),
    symbol_info_tick=lambda s: SimpleNamespace(time=now, time_msc=now * 1000, bid=1.1, ask=1.1001, last=0, volume=0),
    symbol_select=lambda s, v: True, positions_get=lambda: [], orders_get=lambda: [],
    copy_rates_from_pos=copy_rates_from_pos, ACCOUNT_TRADE_MODE_DEMO=0, ACCOUNT_TRADE_MODE_CONTEST=1, ACCOUNT_TRADE_MODE_REAL=2,
    **{f"TIMEFRAME_{k}": v for k, v in TF.items()})
mt5_service.mt5 = fake
mt5_service.TIMEFRAMES = dict(TF)
mt5_service.resolve_symbol = lambda s: s
from app import main
import uvicorn, httpx, websockets

def serve():
    uvicorn.run(main.app, host="127.0.0.1", port=8799, log_level="error")
threading.Thread(target=serve, daemon=True).start()
time.sleep(2)

async def run():
    async with httpx.AsyncClient(base_url="http://127.0.0.1:8799", timeout=2.0) as c:
        await c.get("/api/mt5/status")  # 1º status (conectado)
        mn1 = asyncio.create_task(c.get("/api/mt5/rates", params={"symbol": "EURUSD", "timeframe": "MN1", "count": 400}, timeout=40))
        ws_frames = 0
        async def ws_reader(path):
            nonlocal ws_frames
            async with websockets.connect(f"ws://127.0.0.1:8799{path}") as w:
                end = time.time() + 30
                while time.time() < end:
                    try:
                        await asyncio.wait_for(w.recv(), 3); ws_frames += 1
                    except asyncio.TimeoutError:
                        pass
        readers = [asyncio.create_task(ws_reader(p)) for p in ("/ws/market/EURUSD?timeframe=M1", "/ws/market/GBPUSD?timeframe=M5", "/ws/account")]
        worst, fails, disconnected = 0.0, 0, 0
        t_end = time.time() + 30
        while time.time() < t_end:
            t0 = time.time()
            try:
                r = await c.get("/api/mt5/status")
                if not r.json().get("connected"): disconnected += 1
            except Exception:
                fails += 1
            worst = max(worst, time.time() - t0)
            for path in ("/api/mt5/positions", "/api/mt5/orders"):
                try: await c.get(path)
                except Exception: pass
            await asyncio.sleep(0.5)
        r = await mn1
        after = await c.get("/api/mt5/rates", params={"symbol": "EURUSD", "timeframe": "M5", "count": 100})
        for t in readers: t.cancel()
        print({"status_pior_s": round(worst, 2), "status_falhas": fails, "status_desconectado": disconnected,
               "mn1": r.status_code, "m5_depois": after.status_code, "ticks_ws": ws_frames})
asyncio.run(run())
