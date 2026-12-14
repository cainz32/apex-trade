"""Watchlist (varias cotacoes de uma vez, com variacao do dia) e saldo/margem ao vivo, com MT5 simulado."""
import unittest
from types import SimpleNamespace
from unittest import mock

from app import mt5_service


def fake_mt5():
    infos = {"EURUSD.x": SimpleNamespace(name="EURUSD.x", visible=True, trade_mode=4, digits=5, select=True)}
    return SimpleNamespace(
        symbol_info=lambda n: infos.get(n),
        symbols_get=lambda: list(infos.values()),
        symbol_select=lambda n, on=True: n in infos,
        symbol_info_tick=lambda n: SimpleNamespace(time=1, time_msc=1000, bid=1.1100, ask=1.1102, last=0.0, volume=0) if n in infos else None,
        copy_rates_from_pos=lambda n, tf, start, count: [{"close": 1.1000}, {"close": 1.1100}],
        account_info=lambda: SimpleNamespace(currency="USD", balance=100000.0, equity=99500.55, profit=-499.45,
                                             margin=1200.0, margin_free=98300.55, margin_level=8291.7, leverage=100),
        TIMEFRAME_D1=16408, SYMBOL_TRADE_MODE_DISABLED=0, last_error=lambda: (0, ""),
    )


class QuotesTests(unittest.TestCase):
    def setUp(self):
        mt5_service._RESOLVED.clear(); mt5_service._PREV_CLOSE.clear()

    def test_quotes_resolve_suffix_and_daily_change(self):
        with mock.patch.object(mt5_service, "mt5", fake_mt5()), \
             mock.patch.object(mt5_service, "ensure_connected", return_value=(True, None)):
            found = mt5_service.quotes(["EURUSD", "XYZABC"])
        self.assertEqual(found[0]["broker_symbol"], "EURUSD.x")
        self.assertAlmostEqual(found[0]["change_pct"], 0.91, places=2)
        self.assertIn("error", found[1])

    def test_account_live(self):
        with mock.patch.object(mt5_service, "mt5", fake_mt5()):
            live = mt5_service.account_live()
        self.assertEqual(live["margin"], 1200.0)
        self.assertEqual(live["margin_level"], 8291.7)
        self.assertEqual(live["equity"], 99500.55)


if __name__ == "__main__":
    unittest.main()


class LatestRatesTests(unittest.TestCase):
    """Diario/semanal: o MT5 devolve vazio enquanto baixa o historico ou quando a corretora tem menos velas."""

    def fake(self, behaviour):
        calls = []
        def copy(name, tf, start, count):
            calls.append(count)
            return behaviour(len(calls), count)
        infos = {"EURUSD": SimpleNamespace(name="EURUSD", visible=True, trade_mode=4, digits=5, select=True)}
        return calls, SimpleNamespace(symbol_info=lambda n: infos.get(n), symbols_get=lambda: list(infos.values()),
                                      symbol_select=lambda n, on=True: True, copy_rates_from_pos=copy,
                                      last_error=lambda: (-1, "Terminal: Call failed"))

    def bars(self, n):
        return [{"time": 86400 * i, "open": 1.0, "high": 1.1, "low": 0.9, "close": 1.05} for i in range(n)]

    def run_rates(self, fake):
        mt5_service._RESOLVED.clear()
        with mock.patch.object(mt5_service, "mt5", fake), \
             mock.patch.object(mt5_service, "ensure_connected", return_value=(True, None)), \
             mock.patch.object(mt5_service, "TIMEFRAMES", {"D1": 16408}), \
             mock.patch("time.sleep", lambda s: None):
            return mt5_service._rates("EURUSD", "D1", 2000)

    def test_waits_for_history_download(self):
        calls, fake = self.fake(lambda n, count: None if n < 3 else self.bars(count))
        self.assertEqual(len(self.run_rates(fake)), 2000)  # so o download: nao perde historico
        self.assertEqual(calls, [2000, 2000, 2000])

    def test_broker_with_few_daily_bars(self):
        calls, fake = self.fake(lambda n, count: None if count > 300 else self.bars(250))
        self.assertEqual(len(self.run_rates(fake)), 250)

    def test_rates_before_a_date_returns_bars(self):
        # Replay / histórico ao rolar: com `before` a função devolvia None (o replay dizia "sem velas").
        _, fake = self.fake(lambda n, count: self.bars(count))
        got = []
        fake.copy_rates_from = lambda sym, tf, when, count: (got.append(1) or self.bars(count))
        mt5_service._RESOLVED.clear()
        with mock.patch.object(mt5_service, "mt5", fake), \
             mock.patch.object(mt5_service, "ensure_connected", return_value=(True, None)), \
             mock.patch.object(mt5_service, "TIMEFRAMES", {"D1": 16408}), \
             mock.patch("time.sleep", lambda s: None):
            bars = mt5_service._rates("EURUSD", "D1", 100, before=86400 * 50)
        self.assertIsInstance(bars, list)
        self.assertEqual(len(bars), 50)  # só as velas antes da data
        self.assertTrue(all(b["time"] < 86400 * 50 for b in bars))

    def test_rates_before_waits_for_download(self):
        _, fake = self.fake(lambda n, count: self.bars(count))
        calls = []
        fake.copy_rates_from = lambda sym, tf, when, count: (calls.append(1) or (None if len(calls) < 3 else self.bars(count)))
        mt5_service._RESOLVED.clear()
        with mock.patch.object(mt5_service, "mt5", fake), \
             mock.patch.object(mt5_service, "ensure_connected", return_value=(True, None)), \
             mock.patch.object(mt5_service, "TIMEFRAMES", {"D1": 16408}), \
             mock.patch("time.sleep", lambda s: None):
            bars = mt5_service._rates("EURUSD", "D1", 100, before=86400 * 200)
        self.assertEqual(len(calls), 3)
        self.assertEqual(len(bars), 100)

    def test_gives_up_with_clear_message(self):
        _, fake = self.fake(lambda n, count: None)
        with mock.patch("time.monotonic", side_effect=[0.0] + [10.0] * 50):
            with self.assertRaises(RuntimeError) as ctx:
                self.run_rates(fake)
        self.assertIn("baixando o histórico", str(ctx.exception))
