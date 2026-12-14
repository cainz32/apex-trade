"""Resolucao do nome do ativo na corretora (sufixos de mesas e nomes alternativos), com MT5 simulado."""
import unittest
from types import SimpleNamespace
from unittest import mock

from app import mt5_service


def fake_mt5(names, visible=()):
    items = [SimpleNamespace(name=n, visible=n in visible, trade_mode=4) for n in names]
    by_name = {i.name: i for i in items}
    return SimpleNamespace(
        symbol_info=lambda n: by_name.get(n),
        symbols_get=lambda: items,
        SYMBOL_TRADE_MODE_DISABLED=0,
    )


class ResolveTests(unittest.TestCase):
    def resolve(self, wanted, names, visible=()):
        mt5_service._RESOLVED.clear()
        with mock.patch.object(mt5_service, "mt5", fake_mt5(names, visible)):
            return mt5_service.resolve_symbol(wanted)

    def test_exact_name(self):
        self.assertEqual(self.resolve("EURUSD", ["EURUSD", "EURUSD.x"]), "EURUSD")

    def test_prop_firm_suffixes(self):
        self.assertEqual(self.resolve("EURUSD", ["EURGBP.x", "EURUSD.x"]), "EURUSD.x")
        self.assertEqual(self.resolve("EURUSD", ["EURUSD+", "EURUSDm"], visible=["EURUSD+"]), "EURUSD+")
        self.assertEqual(self.resolve("GBPUSD", ["GBPUSD_raw"]), "GBPUSD_raw")

    def test_aliases(self):
        self.assertEqual(self.resolve("US100", ["NAS100.x", "US30.x"]), "NAS100.x")
        self.assertEqual(self.resolve("US500", ["SPX500"]), "SPX500")
        self.assertEqual(self.resolve("XAUUSD", ["GOLD.x"]), "GOLD.x")

    def test_dax_travado_usa_o_negociavel(self):
        """DAX: a corretora tem GER40 so para fechar e GER40.sml negociavel. A ordem vai no negociavel."""
        items = [SimpleNamespace(name="GER40", visible=True, trade_mode=3), SimpleNamespace(name="GER40.sml", visible=False, trade_mode=4),
                 SimpleNamespace(name="DE40", visible=True, trade_mode=0)]
        by = {i.name: i for i in items}
        fake = SimpleNamespace(symbol_info=by.get, symbols_get=lambda: items, SYMBOL_TRADE_MODE_DISABLED=0, SYMBOL_TRADE_MODE_CLOSEONLY=3)
        mt5_service._RESOLVED.clear()
        with mock.patch.object(mt5_service, "mt5", fake):
            self.assertEqual(mt5_service.resolve_symbol("GER40.cash"), "GER40.sml")
            mt5_service._RESOLVED.clear()
            self.assertEqual(mt5_service.resolve_symbol("DE40"), "GER40.sml")

    def test_name_from_another_broker(self):
        """Grafico da OANDA (GBPJPY.sml) mandando ordem para a Pepperstone (GBPJPY) e para mesas."""
        self.assertEqual(self.resolve("GBPJPY.sml", ["GBPJPY", "GBPUSD"]), "GBPJPY")
        self.assertEqual(self.resolve("GBPJPY.sml", ["GBPJPY.x", "GBPUSD.x"]), "GBPJPY.x")
        self.assertEqual(self.resolve("EURUSDm", ["EURUSD", "EURUSD.x"]), "EURUSD")
        self.assertEqual(self.resolve("XAUUSD.sml", ["GOLD"]), "GOLD")
        self.assertEqual(self.resolve("US100.cash", ["NAS100"]), "NAS100")
        self.assertEqual(self.resolve("GBPJPY.sml", ["GBPJPY.sml", "GBPJPY"]), "GBPJPY.sml")  # a propria OANDA
        self.assertIsNone(mt5_service._core_name("Gold"))

    def test_all_assets_any_direction(self):
        """Nomes alternativos valem nos dois sentidos e com o sufixo de outra corretora."""
        self.assertEqual(self.resolve("NAS100.sml", ["USTEC", "US30"]), "USTEC")
        self.assertEqual(self.resolve("USTEC", ["NAS100.x"]), "NAS100.x")
        self.assertEqual(self.resolve("DE40.sml", ["GER40.cash"]), "GER40.cash")
        self.assertEqual(self.resolve("GOLD", ["XAUUSD+"]), "XAUUSD+")
        self.assertEqual(self.resolve("WTI.sml", ["XTIUSD"]), "XTIUSD")
        self.assertEqual(self.resolve("JP225.sml", ["JPN225"]), "JPN225")
        self.assertEqual(self.resolve("AUDCAD.sml", ["AUDCAD.r", "AUDCHF.r"]), "AUDCAD.r")

    def test_oanda_index_and_commodity_names(self):
        """Nomes da OANDA com a moeda no fim (indices e commodities) para Pepperstone e mesas."""
        self.assertEqual(self.resolve("NAS100USD.sml", ["NAS100", "US30"]), "NAS100")
        self.assertEqual(self.resolve("DE30EUR.sml", ["GER40", "UK100"]), "GER40")
        self.assertEqual(self.resolve("WTICOUSD.sml", ["SpotCrude", "SpotBrent"]), "SpotCrude")
        self.assertEqual(self.resolve("BCOUSD.sml", ["SpotCrude", "SpotBrent"]), "SpotBrent")
        self.assertEqual(self.resolve("NATGASUSD.sml", ["NatGas"]), "NatGas")
        self.assertEqual(self.resolve("XCUUSD.sml", ["Copper"]), "Copper")
        self.assertEqual(self.resolve("SPX500USD.sml", ["US500.cash"]), "US500.cash")
        self.assertEqual(self.resolve("JP225USD.sml", ["JPN225"]), "JPN225")

    def test_never_sends_to_another_product(self):
        """Corretora sem o ativo: nada de cair numa acao parecida (acucar -> SBUX, gas -> NGG)."""
        with self.assertRaises(ValueError):
            self.resolve("SUGARUSD.sml", ["SBUX", "SUGARCANE.ETF2"])
        with self.assertRaises(ValueError):
            self.resolve("NATGASUSD.sml", ["NGG", "NGLOBAL"])

    def test_pairs_by_currency_when_names_differ(self):
        """Par com nome bem diferente na outra corretora: casa pela moeda base e de lucro."""
        items = [SimpleNamespace(name="FX:GBP/JPY", visible=True, trade_mode=4, currency_base="GBP", currency_profit="JPY"),
                 SimpleNamespace(name="FX:GBP/USD", visible=True, trade_mode=4, currency_base="GBP", currency_profit="USD")]
        fake = SimpleNamespace(symbol_info=lambda n: next((i for i in items if i.name == n), None), symbols_get=lambda: items, SYMBOL_TRADE_MODE_DISABLED=0)
        mt5_service._RESOLVED.clear()
        with mock.patch.object(mt5_service, "mt5", fake):
            self.assertEqual(mt5_service.resolve_symbol("GBPJPY.sml"), "FX:GBP/JPY")

    def test_does_not_match_other_products(self):
        with self.assertRaises(ValueError):
            self.resolve("EURUSD", ["EURUSDCHFINDEXFUTURES", "EURGBP"])


if __name__ == "__main__":
    unittest.main()


class ServerOffsetTests(unittest.TestCase):
    def test_offset_from_fresh_tick(self):
        import time
        now = time.time()
        items = [SimpleNamespace(name="EURUSD.x", visible=True), SimpleNamespace(name="BTCUSD", visible=True)]
        ticks = {"EURUSD.x": SimpleNamespace(time=int(now + 10800 - 30), time_msc=int((now + 10800 - 30) * 1000)),
                 "BTCUSD": SimpleNamespace(time=int(now + 10800 - 2), time_msc=int((now + 10800 - 2) * 1000))}
        fake = SimpleNamespace(symbols_get=lambda: items, symbol_info_tick=lambda n: ticks.get(n))
        mt5_service._OFFSET_CACHE.clear()
        with mock.patch.object(mt5_service, "mt5", fake), \
             mock.patch.object(mt5_service, "ensure_connected", return_value=(True, None)), \
             mock.patch.object(mt5_service, "_offset_cache_file", return_value="/nonexistent/dir/offset.json"):
            self.assertEqual(mt5_service.server_offset(), {"offset_seconds": 10800, "source": "tick"})

    def test_stale_ticks_use_cache_or_default(self):
        import time
        now = time.time()
        items = [SimpleNamespace(name="EURUSD", visible=True)]
        stale = SimpleNamespace(time=int(now - 2 * 86400), time_msc=int((now - 2 * 86400) * 1000))
        fake = SimpleNamespace(symbols_get=lambda: items, symbol_info_tick=lambda n: stale)
        mt5_service._OFFSET_CACHE.clear()
        with mock.patch.object(mt5_service, "mt5", fake), \
             mock.patch.object(mt5_service, "ensure_connected", return_value=(True, None)), \
             mock.patch.object(mt5_service, "_offset_cache_file", return_value="/nonexistent/dir/offset.json"):
            result = mt5_service.server_offset()
        self.assertEqual(result["source"], "default")
        self.assertIn(result["offset_seconds"], (7200, 10800))


class SymbolSpecTests(unittest.TestCase):
    def test_spec_uses_broker_name_and_account(self):
        info = SimpleNamespace(name="EURUSD.x", visible=True, trade_mode=4, digits=5, point=0.00001, trade_tick_size=0.00001,
                               trade_tick_value=1.0, trade_tick_value_loss=1.0, trade_contract_size=100000,
                               volume_min=0.01, volume_max=50, volume_step=0.01)
        fake = SimpleNamespace(symbol_info=lambda n: info if n == "EURUSD.x" else None, symbols_get=lambda: [info],
                               symbol_select=lambda n, v: True, account_info=lambda: SimpleNamespace(currency="USD", balance=5000.0),
                               SYMBOL_TRADE_MODE_DISABLED=0)
        mt5_service._RESOLVED.clear()
        with mock.patch.object(mt5_service, "mt5", fake), mock.patch.object(mt5_service, "ensure_connected", return_value=(True, None)):
            spec = mt5_service.symbol_spec("EURUSD")
        self.assertEqual(spec["broker_symbol"], "EURUSD.x")
        self.assertEqual(spec["tick_value"], 1.0)
        self.assertEqual(spec["balance"], 5000.0)
        self.assertEqual(spec["volume_step"], 0.01)

    def test_spec_uses_mt5_profit_calc_like_the_ea(self):
        # indice cujo trade_tick_value vem 0.01, mas o MT5 calcula 0.010959 por tick (conversao de moeda)
        info = SimpleNamespace(name="US100", visible=True, trade_mode=4, digits=2, point=0.01, trade_tick_size=0.01,
                               trade_tick_value=0.01, trade_tick_value_loss=0.01, trade_contract_size=1,
                               volume_min=0.1, volume_max=50, volume_step=0.01)
        calls = []
        def calc(kind, name, vol, a, b):
            calls.append((name, vol))
            return round((b - a) * vol * 1.0959, 2)
        fake = SimpleNamespace(symbol_info=lambda n: info, symbols_get=lambda: [info], symbol_select=lambda n, v: True,
                               symbol_info_tick=lambda n: SimpleNamespace(bid=25153.1, ask=25154.0, last=0),
                               order_calc_profit=calc, ORDER_TYPE_BUY=0,
                               account_info=lambda: SimpleNamespace(currency="USD", balance=100000.0), SYMBOL_TRADE_MODE_DISABLED=0)
        mt5_service._RESOLVED.clear()
        with mock.patch.object(mt5_service, "mt5", fake), mock.patch.object(mt5_service, "ensure_connected", return_value=(True, None)):
            spec = mt5_service.symbol_spec("US100")
        self.assertEqual(calls[0], ("US100", 1.0))
        # stop de 2973,5 pontos com 3,65 lotes: US$ 118,94 (igual a BoletaRisco), e nao 108,53
        loss = 2973.5 * spec["tick_value"] * 3.65
        self.assertAlmostEqual(loss, 118.94, delta=0.05)


class LoginTests(unittest.TestCase):
    def test_login_uses_saved_password_when_missing(self):
        calls = []
        account = SimpleNamespace(login=777, server="Prop-Server", name="Conta Mesa", company="Mesa", trade_mode=2, balance=25000.0, currency="USD")
        fake = SimpleNamespace(login=lambda login, **kw: calls.append((login, kw)) or True, account_info=lambda: account, last_error=lambda: (1, "ok"),
                               ACCOUNT_TRADE_MODE_DEMO=0, ACCOUNT_TRADE_MODE_CONTEST=1, ACCOUNT_TRADE_MODE_REAL=2)
        mt5_service._RESOLVED["EURUSD"] = "EURUSD.old"
        with mock.patch.object(mt5_service, "mt5", fake), mock.patch.object(mt5_service, "ensure_connected", return_value=(True, None)):
            result = mt5_service.login_account(777, "Prop-Server")
        self.assertEqual(calls[0][0], 777)
        self.assertNotIn("password", calls[0][1])
        self.assertEqual(result["trade_mode"], "REAL")
        self.assertEqual(mt5_service._RESOLVED, {})

    def test_login_failure_message(self):
        fake = SimpleNamespace(login=lambda login, **kw: False, last_error=lambda: (-6, "Authorization failed"))
        with mock.patch.object(mt5_service, "mt5", fake), mock.patch.object(mt5_service, "ensure_connected", return_value=(True, None)):
            with self.assertRaisesRegex(RuntimeError, "informe a senha"):
                mt5_service.login_account(777, "Prop-Server")


    def test_unknown_server_explains_broker_search(self):
        import os, tempfile
        data = tempfile.mkdtemp()
        for name in ("GoatFunded-Server2", "Default"):
            os.makedirs(os.path.join(data, "bases", name))
        fake = SimpleNamespace(login=lambda login, **kw: False, last_error=lambda: (-6, "Authorization failed"),
                               terminal_info=lambda: SimpleNamespace(data_path=data), account_info=lambda: SimpleNamespace(server="GoatFunded-Server2"))
        with mock.patch.object(mt5_service, "mt5", fake), mock.patch.object(mt5_service, "ensure_connected", return_value=(True, None)):
            self.assertEqual(mt5_service.known_servers(), ["GoatFunded-Server2"])
            with self.assertRaisesRegex(RuntimeError, "procure a empresa"):
                mt5_service.login_account(12345678, "Pepperstone-Demo", "x")

class CategoryTests(unittest.TestCase):
    def test_categories(self):
        c = mt5_service.categorize
        self.assertEqual(c("EURUSD.x", "Forex\\Majors"), "forex")
        self.assertEqual(c("EURUSD+", ""), "forex")
        self.assertEqual(c("NAS100", "Indices\\Cash"), "indices")
        self.assertEqual(c("US30.cash", ""), "indices")
        self.assertEqual(c("XAUUSD", "Metals"), "commodities")
        self.assertEqual(c("XAUUSD", ""), "commodities")
        self.assertEqual(c("BTCUSD", "Crypto"), "crypto")
        self.assertEqual(c("ETHUSD.x", ""), "crypto")
        self.assertEqual(c("AAPL.US", "Stocks\\US"), "stocks")
        self.assertEqual(c("SPY", "ETFs"), "funds")
        self.assertEqual(c("WEIRD", ""), "other")
