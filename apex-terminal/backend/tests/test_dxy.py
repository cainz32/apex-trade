import unittest

from app import dxy

# Fechamento de referência (valores redondos): o índice tem que bater com a fórmula da ICE.
PRICES = {"EURUSD": 1.08, "USDJPY": 150.0, "GBPUSD": 1.27, "USDCAD": 1.36, "USDSEK": 10.5, "USDCHF": 0.88}


def bar(t, price):
    return {"time": t, "open": price, "high": price * 1.001, "low": price * 0.999, "close": price}


class DxyTest(unittest.TestCase):
    def test_formula_matches_ice_weights(self) -> None:
        expected = 50.14348112 * 1.08 ** -0.576 * 150 ** 0.136 * 1.27 ** -0.119 * 1.36 ** 0.091 * 10.5 ** 0.042 * 0.88 ** 0.036
        self.assertAlmostEqual(dxy.index(PRICES), expected, places=9)
        self.assertTrue(100 < expected < 110)

    def test_candles_from_pairs_and_forward_fill(self) -> None:
        series = {pair: [bar(60, p), bar(120, p * 1.002)] for pair, p in PRICES.items()}
        series["USDCHF"] = [bar(60, PRICES["USDCHF"])]  # faltou a 2ª vela: repete a anterior
        bars, approx = dxy.rates(lambda pair: series[pair], lambda pair: pair in series)
        self.assertFalse(approx)
        self.assertEqual([b["time"] for b in bars], [60, 120])
        self.assertAlmostEqual(bars[0]["close"], round(dxy.index(PRICES), 3), places=3)
        self.assertTrue(all(b["low"] <= min(b["open"], b["close"]) and b["high"] >= max(b["open"], b["close"]) for b in bars))

    def test_without_usdsek_is_close_and_flagged(self) -> None:
        series = {pair: [bar(60, p)] for pair, p in PRICES.items() if pair != "USDSEK"}
        bars, approx = dxy.rates(lambda pair: series[pair], lambda pair: pair in series)
        self.assertTrue(approx)
        # EURSEK padrão 11,0 => USDSEK ≈ 10,19 (real 10,5): erro bem pequeno no índice.
        self.assertLess(abs(bars[0]["close"] - dxy.index(PRICES)) / dxy.index(PRICES), 0.0015)

    def test_missing_major_pair_is_explained(self) -> None:
        with self.assertRaisesRegex(ValueError, "USDJPY"):
            dxy.rates(lambda pair: [], lambda pair: pair != "USDJPY")


    def test_ecb_eursek_parsed_and_cached(self) -> None:
        xml = "<Cube><Cube time='2026-11-13'><Cube currency='USD' rate='1.0812'/><Cube currency='SEK' rate='11.2345'/></Cube></Cube>"
        self.assertEqual(dxy.parse_ecb(xml), 11.2345)
        dxy._ecb.update(at=0.0, eursek=None)
        self.assertEqual(dxy.ecb_eursek(fetch=lambda: xml, clock=lambda: 1000.0), 11.2345)
        self.assertEqual(dxy.ecb_eursek(fetch=lambda: "", clock=lambda: 2000.0), 11.2345)  # cache
        dxy._ecb.update(at=0.0, eursek=None)


if __name__ == "__main__":
    unittest.main()
