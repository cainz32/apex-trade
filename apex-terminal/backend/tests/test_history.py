import unittest
from types import SimpleNamespace as D

from app.mt5_service import group_deals


def deal(ticket, time, kind, entry, volume, price, position, profit=0.0, commission=0.0, swap=0.0, symbol="EURUSD"):
    return D(ticket=ticket, time=time, time_msc=time * 1000, type=kind, entry=entry, volume=volume, price=price,
             position_id=position, profit=profit, commission=commission, swap=swap, fee=0.0, symbol=symbol, magic=7, comment="x")


class GroupDealsTest(unittest.TestCase):
    def test_groups_entry_and_partial_exits(self) -> None:
        trades = group_deals([
            D(ticket=1, time=50, time_msc=50000, type=2, entry=0, volume=0, price=0, position_id=0, profit=1000, symbol=""),  # deposito
            deal(10, 100, 0, 0, 1.0, 1.1000, 555, commission=-3),
            deal(11, 200, 1, 1, 0.5, 1.1020, 555, profit=100),
            deal(12, 300, 1, 1, 0.5, 1.1040, 555, profit=200, commission=-3),
            deal(20, 400, 1, 0, 0.2, 1.2000, 777),  # ainda aberta
        ])
        self.assertEqual(len(trades), 1)
        t = trades[0]
        self.assertEqual((t["type"], t["volume"], t["open_time"], t["close_time"], t["closed"]), ("BUY", 1.0, 100, 300, True))
        self.assertAlmostEqual(t["close_price"], 1.1030)
        self.assertEqual(t["net"], 294.0)

    def test_sell_loss_sorted_newest_first(self) -> None:
        trades = group_deals([
            deal(1, 100, 1, 0, 0.1, 2.0, 1), deal(2, 150, 0, 1, 0.1, 2.1, 1, profit=-50),
            deal(3, 500, 0, 0, 0.1, 2.0, 2), deal(4, 600, 1, 1, 0.1, 2.1, 2, profit=50),
        ])
        self.assertEqual([t["position"] for t in trades], [2, 1])
        self.assertEqual((trades[1]["type"], trades[1]["net"]), ("SELL", -50.0))


if __name__ == "__main__":
    unittest.main()


class ExcursionTest(unittest.TestCase):
    def test_ticks_give_precise_high_low_and_skip_long_trades(self) -> None:
        from unittest import mock
        from app import mt5_service
        ticks = [{"bid": 100.0, "ask": 100.2}, {"bid": 101.5, "ask": 101.7}, {"bid": 99.4, "ask": 99.6}]
        fake = D(copy_ticks_range=lambda *a: ticks, COPY_TICKS_INFO=1)
        with mock.patch.object(mt5_service, "mt5", fake), mock.patch.object(mt5_service, "ensure_connected", return_value=(True, None)), \
                mock.patch.object(mt5_service, "_select_symbol", side_effect=lambda s: s):
            self.assertEqual(mt5_service.excursion("BTCUSD", 1000, 1057, "BUY"), {"high": 101.5, "low": 99.4, "ticks": 3})
            self.assertEqual(mt5_service.excursion("BTCUSD", 1000, 1057, "SELL")["high"], 101.7)
            self.assertIsNone(mt5_service.excursion("BTCUSD", 1000, 1000 + 7 * 3600, "BUY"))
