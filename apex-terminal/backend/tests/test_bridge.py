"""Testes da ponte Apex -> BoletaRisco com uma EA simulada (sem MetaTrader).

Rodar a partir de apex-terminal/backend:  python -m unittest discover -s tests -v
"""
from __future__ import annotations

import os
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

from app.bridge import Bridge, BridgeError, format_number, parse_kv, safe_symbol

LOGIN = 123456


def write_state(base: Path, symbol: str = "EURUSD", **overrides: str) -> None:
    state = {
        "v": "1", "updated": str(int(time.time())), "login": str(LOGIN), "symbol": symbol,
        "trade_mode": "DEMO", "accepting": "1", "gate_reason": "", "risk_unit": "USD",
    }
    state.update(overrides)
    folder = base / "ApexBridge"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"state_{LOGIN}_{safe_symbol(symbol)}.txt").write_text(
        "".join(f"{k}={v}\r\n" for k, v in state.items()), encoding="ascii")


class FakeEA(threading.Thread):
    """Le cmd_*.txt como a EA e responde em ack_*.txt."""

    def __init__(self, base: Path, symbol: str = "EURUSD", ok: bool = True, delay: float = 0.05):
        super().__init__(daemon=True)
        self.folder = base / "ApexBridge"
        self.tag = f"{LOGIN}_{safe_symbol(symbol)}"
        self.ok, self.delay = ok, delay
        self.received: list[dict[str, str]] = []
        self.stop_event = threading.Event()

    def run(self) -> None:
        cmd = self.folder / f"cmd_{self.tag}.txt"
        while not self.stop_event.is_set():
            if cmd.exists():
                work = self.folder / f"work_{self.tag}.txt"
                os.replace(cmd, work)
                data = parse_kv(work.read_text(encoding="ascii"))
                work.unlink()
                self.received.append(data)
                time.sleep(self.delay)
                (self.folder / f"ack_{self.tag}.txt").write_text(
                    f"v=1\r\nid={data['id']}\r\naction={data['action']}\r\nok={'1' if self.ok else '0'}\r\n"
                    f"message={'10009: done | lote 0.42' if self.ok else 'Trava diaria ativa.'}\r\n"
                    f"ticket={'987654' if self.ok else '0'}\r\nvolume=0.42000000\r\n", encoding="ascii")
            time.sleep(0.01)


class BridgeTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name)
        self.bridge = Bridge(self.base)
        self.ea: FakeEA | None = None
        self.env = mock.patch.dict(os.environ, {"APEX_BRIDGE_DEMO_ONLY": "true", "APEX_BRIDGE_ALLOWED_LOGINS": ""})
        self.env.start()

    def tearDown(self) -> None:
        if self.ea:
            self.ea.stop_event.set()
            self.ea.join(timeout=2)
        self.env.stop()
        self.tmp.cleanup()

    def start_ea(self, **kwargs) -> FakeEA:
        self.ea = FakeEA(self.base, **kwargs)
        self.ea.start()
        return self.ea

    def test_entry_round_trip(self) -> None:
        write_state(self.base)
        ea = self.start_ea()
        result = self.bridge.entry(LOGIN, "EURUSD", "BUY", 50, "USD", 1.0842, 100, None)
        self.assertTrue(result["ok"])
        self.assertEqual(result["ticket"], 987654)
        sent = ea.received[0]
        self.assertEqual(sent["action"], "ENTRY")
        self.assertEqual(sent["order_type"], "BUY")
        self.assertEqual(sent["risk"], "50")
        self.assertEqual(sent["stop"], "1.0842")
        self.assertEqual(sent["entry"], "")  # mercado: entrada vazia
        self.assertEqual(sent["login"], str(LOGIN))
        self.assertTrue(sent["id"].startswith("apx-") and 8 <= len(sent["id"]) <= 40)

    def test_refusal_from_ea_is_reported(self) -> None:
        write_state(self.base)
        self.start_ea(ok=False)
        result = self.bridge.entry(LOGIN, "EURUSD", "SELL", 50, "USD", 1.09, 100, None)
        self.assertFalse(result["ok"])
        self.assertIn("Trava", result["message"])

    def test_missing_or_stale_ea_blocks(self) -> None:
        with self.assertRaises(BridgeError):
            self.bridge.entry(LOGIN, "EURUSD", "BUY", 50, "USD", 1.08, 100, None)
        write_state(self.base, updated=str(int(time.time()) - 30))
        with self.assertRaises(BridgeError):
            self.bridge.entry(LOGIN, "EURUSD", "BUY", 50, "USD", 1.08, 100, None)
        self.assertFalse((self.base / "ApexBridge" / f"cmd_{LOGIN}_EURUSD.txt").exists())

    def test_ea_not_accepting_shows_its_reason(self) -> None:
        write_state(self.base, accepting="0", gate_reason="Ponte Apex desligada (InpApexBridge=false).")
        with self.assertRaisesRegex(BridgeError, "InpApexBridge"):
            self.bridge.action(LOGIN, "EURUSD", "CLOSE")

    def test_real_account_needs_allow_list(self) -> None:
        write_state(self.base, trade_mode="REAL")
        self.start_ea()
        with self.assertRaisesRegex(BridgeError, "DEMO"):
            self.bridge.entry(LOGIN, "EURUSD", "BUY", 50, "USD", 1.08, 100, None)
        self.assertEqual(self.ea.received, [])
        with mock.patch.dict(os.environ, {"APEX_BRIDGE_ALLOWED_LOGINS": f"111, {LOGIN}"}):
            self.assertTrue(self.bridge.entry(LOGIN, "EURUSD", "BUY", 50, "USD", 1.08, 100, None)["ok"])

    def test_real_account_allowed_by_default(self) -> None:
        write_state(self.base, trade_mode="REAL")
        self.start_ea()
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("APEX_BRIDGE_DEMO_ONLY", None)
            self.assertTrue(self.bridge.entry(LOGIN, "EURUSD", "BUY", 50, "USD", 1.08, 100, None)["ok"])

    def test_preview_allowed_on_real_account(self) -> None:
        write_state(self.base, trade_mode="REAL")
        ea = self.start_ea()
        self.assertTrue(self.bridge.preview(LOGIN, "EURUSD", 0.5, "PCT", 1.08, 100, None)["ok"])
        self.assertEqual(ea.received[0]["action"], "PREVIEW")

    def test_lot_entry_without_stop_or_target(self) -> None:
        write_state(self.base, ea_version="2.09")
        ea = self.start_ea()
        self.assertTrue(self.bridge.entry(LOGIN, "EURUSD", "BUY", None, "USD", None, None, None, lot=0.1)["ok"])
        sent = ea.received[0]
        self.assertEqual((sent["lot"], sent["stop"], sent["target"], sent["risk"]), ("0.1", "", "", ""))

    def test_risk_entry_without_target(self) -> None:
        write_state(self.base, ea_version="2.09")
        ea = self.start_ea()
        self.assertTrue(self.bridge.entry(LOGIN, "EURUSD", "BUY", 50, "USD", 1.08, None, None)["ok"])
        self.assertEqual(ea.received[0]["target"], "")

    def test_lot_or_risk_required_and_old_ea_rejected(self) -> None:
        write_state(self.base, ea_version="2.08")
        with self.assertRaises(BridgeError):
            self.bridge.entry(LOGIN, "EURUSD", "BUY", 50, "USD", None, 100, None)
        with self.assertRaisesRegex(BridgeError, "2.09"):
            self.bridge.entry(LOGIN, "EURUSD", "BUY", None, "USD", None, None, None, lot=0.1)

    def test_pending_requires_entry(self) -> None:
        write_state(self.base)
        with self.assertRaises(BridgeError):
            self.bridge.entry(LOGIN, "EURUSD", "BUY_LIMIT", 50, "USD", 1.08, 100, None)
        ea = self.start_ea()
        self.bridge.entry(LOGIN, "EURUSD", "BUY_LIMIT", 50, "USD", 1.08, 100, 1.085)
        self.assertEqual(ea.received[0]["entry"], "1.085")

    def test_timeout_withdraws_command(self) -> None:
        write_state(self.base)
        bridge = Bridge(self.base)
        with self.assertRaisesRegex(BridgeError, "Nada foi enviado"):
            bridge.send(LOGIN, "EURUSD", "CLOSE", {}, timeout=0.3)
        self.assertFalse((self.base / "ApexBridge" / f"cmd_{LOGIN}_EURUSD.txt").exists())

    def test_symbol_with_suffix(self) -> None:
        write_state(self.base, symbol="US100.cash")
        ea = self.start_ea(symbol="US100.cash")
        self.assertTrue(self.bridge.action(LOGIN, "US100.cash", "BE")["ok"])
        self.assertEqual(ea.received[0]["symbol"], "US100.cash")
        self.assertEqual(safe_symbol("GER40+#/x"), "GER40___x")

    def test_ticket_action_requires_208(self) -> None:
        write_state(self.base, ea_version="2.07")
        with self.assertRaisesRegex(BridgeError, "2.08"):
            self.bridge.ticket_action(LOGIN, "EURUSD", "CLOSE_POSITION", 11)
        write_state(self.base, ea_version="2.08")
        ea = self.start_ea()
        self.assertTrue(self.bridge.ticket_action(LOGIN, "EURUSD", "MODIFY_POSITION", 11, sl=1.075, tp=0)["ok"])
        sent = ea.received[0]
        self.assertEqual((sent["action"], sent["ticket"], sent["sl"], sent["tp"]), ("MODIFY_POSITION", "11", "1.075", "0"))
        self.assertNotIn("price", sent)

    def test_numbers_have_no_exponent(self) -> None:
        self.assertEqual(format_number(0.00001), "0.00001")
        self.assertEqual(format_number(18240.5), "18240.5")
        self.assertEqual(format_number(1e7), "10000000")
        with self.assertRaises(BridgeError):
            format_number(float("nan"))


class ApiTests(unittest.TestCase):
    def setUp(self) -> None:
        from fastapi.testclient import TestClient
        from app import main, mt5_service
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name)
        self.patch = mock.patch.object(mt5_service, "bridge_context", return_value=(LOGIN, str(self.base)))
        self.patch.start()
        self.env = mock.patch.dict(os.environ, {"APEX_BRIDGE_DEMO_ONLY": "true", "APEX_BRIDGE_ALLOWED_LOGINS": ""})
        self.env.start()
        # Estes testes sao do caminho antigo (BoletaRisco): ordens diretas desligadas.
        from app import direct
        self.direct_off = mock.patch.object(direct, "enabled", return_value=False)
        self.direct_off.start()
        self.client = TestClient(main.app)

    def tearDown(self) -> None:
        self.direct_off.stop()
        self.env.stop()
        self.patch.stop()
        self.tmp.cleanup()

    def test_status_and_entry(self) -> None:
        response = self.client.get("/api/bridge/status", params={"symbol": "EURUSD"})
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()["can_execute"])
        write_state(self.base)
        status = self.client.get("/api/bridge/status", params={"symbol": "EURUSD"}).json()
        self.assertTrue(status["can_execute"])
        self.assertEqual(status["eas"][0]["symbol"], "EURUSD")
        ea = FakeEA(self.base)
        ea.start()
        try:
            response = self.client.post("/api/bridge/entry", json={
                "symbol": "EURUSD", "order_type": "BUY", "risk": 50, "risk_unit": "USD", "stop": 1.0842, "target": 100})
            self.assertEqual(response.status_code, 200, response.text)
            self.assertTrue(response.json()["ok"])
        finally:
            ea.stop_event.set()
            ea.join(timeout=2)

    def test_validation_and_gate_errors(self) -> None:
        bad = self.client.post("/api/bridge/entry", json={
            "symbol": "EURUSD", "order_type": "BUY", "risk": -1, "risk_unit": "USD", "stop": 1.08, "target": 100})
        self.assertEqual(bad.status_code, 422)
        bad = self.client.post("/api/bridge/action", json={"symbol": "EURUSD", "action": "DELETE_ALL"})
        self.assertEqual(bad.status_code, 422)
        write_state(self.base, trade_mode="REAL")
        refused = self.client.post("/api/bridge/action", json={"symbol": "EURUSD", "action": "CLOSE"})
        self.assertEqual(refused.status_code, 409)
        self.assertIn("DEMO", refused.json()["detail"])

    def test_direct_order_path_stays_blocked(self) -> None:
        response = self.client.post("/api/mt5/order", json={"symbol": "EURUSD", "order_type": "BUY_MARKET", "volume": 0.01})
        self.assertEqual(response.status_code, 403)


if __name__ == "__main__":
    unittest.main()
