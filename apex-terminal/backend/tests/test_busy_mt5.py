import threading
import unittest
from types import SimpleNamespace
from unittest import mock

from app import mt5_service


class BusyMt5Test(unittest.TestCase):
    """Uma chamada travada no MT5 não pode travar o conector inteiro (bug do gráfico mensal)."""

    def hold_lock(self):
        held, release = threading.Event(), threading.Event()
        def worker():
            with mt5_service._LOCK:
                held.set(); release.wait(5)
        t = threading.Thread(target=worker); t.start(); held.wait(2)
        return t, release

    def test_status_answers_at_once_and_stuck_time_is_known(self) -> None:
        """MT5 preso numa chamada: o status responde na hora com o ultimo estado bom e o vigia sabe ha quanto tempo."""
        known = {"connected": True, "server": "OANDA-Demo", "masked_login": "••••2113"}
        self.assertEqual(mt5_service.stuck_for(), 0.0)
        t, release = self.hold_lock()
        try:
            with mock.patch.object(mt5_service, "_LAST_STATUS", known):
                busy = mt5_service.status_if_busy()
                self.assertTrue(busy["connected"]); self.assertTrue(busy["busy"])
            self.assertGreater(mt5_service.stuck_for(), 0.0)
        finally:
            release.set(); t.join()
        self.assertEqual(mt5_service.stuck_for(), 0.0)
        with mock.patch.object(mt5_service, "_LAST_STATUS", known):
            self.assertIsNone(mt5_service.status_if_busy())  # livre: le o MT5 de verdade

    def test_other_calls_give_up_instead_of_waiting_forever(self) -> None:
        t, release = self.hold_lock()
        try:
            with mock.patch.object(mt5_service._TimedLock, "WAIT_SECONDS", 0.2):
                with self.assertRaisesRegex(RuntimeError, "ocupado"):
                    with mt5_service._LOCK:
                        pass
        finally:
            release.set(); t.join()

    def test_connected_stays_connected_while_busy(self) -> None:
        fake = SimpleNamespace(terminal_info=lambda: None)
        t, release = self.hold_lock()
        try:
            with mock.patch.object(mt5_service, "mt5", fake), mock.patch.object(mt5_service.platform, "system", return_value="Windows"), \
                    mock.patch.object(mt5_service, "_INITIALIZED", True):
                self.assertEqual(mt5_service.ensure_connected(), (True, None))
        finally:
            release.set(); t.join()

    def test_reinitialize_at_most_every_15_seconds(self) -> None:
        calls = []
        fake = SimpleNamespace(terminal_info=lambda: None, initialize=lambda **kw: calls.append(kw) or False, last_error=lambda: (-10004, "No IPC"))
        with mock.patch.object(mt5_service, "mt5", fake), mock.patch.object(mt5_service.platform, "system", return_value="Windows"), \
                mock.patch.object(mt5_service, "_LAST_INIT_AT", 0.0):
            mt5_service.ensure_connected(); mt5_service.ensure_connected(); mt5_service.ensure_connected()
        self.assertEqual(len(calls), 1)


if __name__ == "__main__":
    unittest.main()


class FlakyStatusTest(unittest.TestCase):
    """Um "desconectado" isolado logo depois de estar conectado (MT5 baixando o diario) nao derruba a conta."""

    def test_single_disconnected_read_keeps_last_good_status(self) -> None:
        good = {"connected": True, "terminal": "MT5", "message": None}
        bad = {"connected": False, "message": "MT5 ocupado"}
        with mock.patch.object(mt5_service, "_status_now", side_effect=[good, bad]):
            mt5_service._LAST_STATUS = None
            self.assertTrue(mt5_service.status()["connected"])
            second = mt5_service.status()
            self.assertTrue(second["connected"])
            self.assertTrue(second.get("busy"))

    def test_long_disconnect_is_reported(self) -> None:
        good = {"connected": True, "terminal": "MT5", "message": None}
        bad = {"connected": False, "message": "MT5 fechado"}
        with mock.patch.object(mt5_service, "_status_now", side_effect=[good, bad]):
            mt5_service._LAST_STATUS = None
            mt5_service.status()
            mt5_service._LAST_OK_AT -= 60  # a ultima leitura boa foi ha 1 minuto
            self.assertFalse(mt5_service.status()["connected"])
