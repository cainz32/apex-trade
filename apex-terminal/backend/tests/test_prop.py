import unittest
from types import SimpleNamespace as NS

from app.mt5_service import add_risk, summarize_account

DAY = 86400


def deal(t, kind, profit, entry=0, ticket=None, commission=0.0):
    return NS(time=t, time_msc=t * 1000, ticket=ticket or t, type=kind, profit=profit, commission=commission, swap=0.0, fee=0.0, entry=entry)


class AccountStatsTest(unittest.TestCase):
    def test_initial_peak_start_of_day_and_days(self):
        deals = [
            deal(10 * DAY, 2, 100000.0),                 # tamanho da conta
            deal(11 * DAY + 100, 0, 0.0, entry=0),
            deal(11 * DAY + 200, 1, 2000.0, entry=1, commission=-10),
            deal(12 * DAY + 100, 0, 0.0, entry=0),
            deal(12 * DAY + 200, 1, -500.0, entry=1),
        ]
        s = summarize_account(deals, balance=101490.0, equity=101300.0, server_now=12 * DAY + 5000)
        self.assertEqual(s["initial_balance"], 100000.0)
        self.assertEqual(s["peak_balance"], 101990.0)
        self.assertEqual(s["start_of_day_balance"], 101990.0)
        self.assertEqual(s["trading_days"], 2)
        self.assertEqual([d["net"] for d in s["days"]], [1990.0, -500.0])

    def test_credit_does_not_count(self):
        s = summarize_account([deal(DAY, 2, 5000.0), deal(DAY + 1, 3, 999.0)], balance=5000.0, equity=5000.0, server_now=DAY + 10)
        self.assertEqual(s["peak_balance"], 5000.0)


class RiskTest(unittest.TestCase):
    def test_r_multiple_from_initial_stop(self):
        trade = {"position": 7, "symbol": "EURUSD", "open_price": 1.1000, "volume": 1.0, "net": 200.0}
        orders = [NS(position_id=7, time_setup=1, time_setup_msc=1000, sl=1.0990, tp=1.1020), NS(position_id=7, time_setup=2, time_setup_msc=2000, sl=1.0995, tp=0)]
        info = NS(trade_tick_size=0.00001, trade_tick_value=1.0, trade_tick_value_loss=1.0)
        out = add_risk([trade], orders, lambda name: info)[0]
        self.assertAlmostEqual(out["risk_money"], 100.0, places=2)
        self.assertAlmostEqual(out["r_multiple"], 2.0, places=2)
        self.assertAlmostEqual(out["planned_rr"], 2.0, places=2)

    def test_no_stop_no_r(self):
        out = add_risk([{"position": 1, "symbol": "X", "open_price": 1.0, "volume": 1.0, "net": 5.0}], [], lambda n: None)[0]
        self.assertIsNone(out["r_multiple"])


if __name__ == "__main__":
    unittest.main()
