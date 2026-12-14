import tempfile
import unittest
from pathlib import Path

from app import calendar_feed


MT5_FILE = """v=1
updated=1000
server_time=1007200
ev=1700000000|USD|3|Nonfarm Payrolls|256K|160K|212K|US|11
ev=1700000000|USD|2|Unemployment Rate||4.2%|4.2%|US|12
ev=1700003600|EUR|1|ECB Speech||||EU|13
"""


class CalendarTest(unittest.TestCase):
    def test_mt5_file_parsed_and_stale_file_ignored(self) -> None:
        folder = Path(tempfile.mkdtemp())
        (folder / "calendar_123.txt").write_text(MT5_FILE, encoding="latin-1")
        events = calendar_feed.read_mt5_calendar(folder, 123, clock=lambda: 1100)
        self.assertEqual([e["impact"] for e in events], ["high", "medium", "low"])
        self.assertEqual(events[0]["actual"], "256K")
        self.assertIsNone(calendar_feed.read_mt5_calendar(folder, 123, clock=lambda: 1000 + 3 * 3600))

    def test_live_file_updates_actual(self) -> None:
        folder = Path(tempfile.mkdtemp())
        (folder / "calendar_123.txt").write_text(MT5_FILE, encoding="latin-1")
        (folder / "calendar_live_123.txt").write_text("v=1\nupdated=1090\nev=1700000000|USD|2|Unemployment Rate|4.3%|4.2%|4.2%|US|12\n", encoding="latin-1")
        events = calendar_feed.read_mt5_calendar(folder, 123, clock=lambda: 1100)
        self.assertEqual(next(e for e in events if e["id"] == "mt5-12")["actual"], "4.3%")

    def test_merge_uses_mt5_and_adds_ff_impact(self) -> None:
        mt5, _ = calendar_feed.parse_mt5_calendar(MT5_FILE)
        # FF em UTC-5; servidor da corretora em UTC+2 (offset 7200).
        ff = calendar_feed.parse_ff([
            {"title": "Non-Farm Employment Change", "country": "USD", "date": "2023-11-14T17:13:20-05:00", "impact": "High", "forecast": "160K", "previous": "212K"},
            {"title": "Unemployment Rate", "country": "USD", "date": "2023-11-14T17:13:20-05:00", "impact": "High", "forecast": "4.2%", "previous": "4.2%"},
        ], server_offset=7200)
        shifted = [{**e, "time": e["time"] - 7200} for e in ff]  # os eventos MT5 do teste usam o mesmo instante sem deslocamento
        source, events = calendar_feed.merge(mt5, shifted)
        self.assertEqual(source, "mt5+ff")
        self.assertEqual(events[1]["ff_impact"], "high")  # Unemployment: medio no MT5, alto no FF
        self.assertEqual(events[0]["actual"], "256K")

    def test_ff_only_events_are_added(self) -> None:
        mt5, _ = calendar_feed.parse_mt5_calendar(MT5_FILE)
        ff = calendar_feed.parse_ff([{"title": "Fed Chairman Warsh Speaks", "country": "USD", "date": "2026-11-16T12:00:00-05:00", "impact": "High"},
                                     {"title": "Bank Holiday", "country": "JPY", "date": "2026-11-16T00:00:00-05:00", "impact": "Holiday"}], server_offset=7200)
        _, events = calendar_feed.merge(mt5, ff)
        titles = [e["title"] for e in events]
        self.assertIn("Fed Chairman Warsh Speaks", titles)
        self.assertNotIn("Bank Holiday", titles)

    def test_ff_is_the_fallback_without_ea(self) -> None:
        ff = calendar_feed.parse_ff([{"title": "CPI m/m", "country": "USD", "date": "2026-11-13T08:30:00-05:00", "impact": "High"}], server_offset=7200)
        source, events = calendar_feed.merge(None, ff)
        self.assertEqual((source, events[0]["impact"]), ("ff", "high"))
        self.assertEqual(events[0]["time"], int(__import__("datetime").datetime.fromisoformat("2026-11-13T08:30:00-05:00").timestamp()) + 7200)


if __name__ == "__main__":
    unittest.main()
