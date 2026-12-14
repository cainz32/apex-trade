import unittest
from types import SimpleNamespace
from unittest import mock

from app import mt5_service


class AccountChangeTest(unittest.TestCase):
    def test_switching_account_in_mt5_forgets_symbol_names(self) -> None:
        current = {"login": 87654321, "server": "GoatFunded-Server2"}
        fake = SimpleNamespace(account_info=lambda: SimpleNamespace(**current))
        with mock.patch.object(mt5_service, "mt5", fake), mock.patch.object(mt5_service, "_ACCOUNT_ID", None):
            mt5_service._RESOLVED.clear()
            mt5_service._check_account_change()
            mt5_service._RESOLVED["EURUSD"] = "EURUSD.x"
            mt5_service._check_account_change()  # mesma conta: mantém
            self.assertEqual(mt5_service._RESOLVED.get("EURUSD"), "EURUSD.x")
            current.update(login=12345678, server="Pepperstone-Demo")
            mt5_service._check_account_change()  # trocou no MT5: esquece
            self.assertNotIn("EURUSD", mt5_service._RESOLVED)


class BusyStatusTest(unittest.TestCase):
    def test_status_returns_last_known_while_mt5_is_busy(self) -> None:
        import threading
        known = {"connected": True, "server": "GoatFunded-Server2", "masked_login": "••••8977"}
        with mock.patch.object(mt5_service, "_LAST_STATUS", known):
            holder = threading.Event(); release = threading.Event()
            def busy() -> None:
                with mt5_service._LOCK:
                    holder.set(); release.wait(3)
            t = threading.Thread(target=busy); t.start(); holder.wait(2)
            try:
                result = mt5_service.status()
            finally:
                release.set(); t.join()
        self.assertTrue(result["connected"])
        self.assertTrue(result.get("busy"))


if __name__ == "__main__":
    unittest.main()
