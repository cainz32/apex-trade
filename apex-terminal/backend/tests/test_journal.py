"""Trade Journal no navegador: só responde neste PC, grava no arquivo do app e avisa quando outro gravou no meio."""
import json
import os
import tempfile
import unittest

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import journal

H = {"X-TJ": "1"}


class JournalApiTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        os.environ["TJ_DATA_DIR"] = self.dir.name
        app = FastAPI()
        journal.mount(app)
        self.app = app
        self.c = TestClient(app, base_url="http://127.0.0.1:8765")

    def tearDown(self):
        os.environ.pop("TJ_DATA_DIR", None)
        self.dir.cleanup()

    def test_refuses_without_header_or_from_other_host(self):
        self.assertEqual(self.c.get("/journal/api/data").status_code, 403)
        other = TestClient(self.app, base_url="http://exemplo.com")
        self.assertEqual(other.get("/journal/api/data", headers=H).status_code, 403)

    def test_write_read_and_conflict(self):
        r = self.c.get("/journal/api/data", headers=H)
        self.assertEqual(r.text, "null")
        r = self.c.put("/journal/api/data", headers={**H, "X-TJ-Base": "0"}, content=json.dumps({"version": 1, "trades": []}))
        self.assertEqual(r.status_code, 200)
        stamp = r.headers["x-tj-stamp"]
        self.assertEqual(self.c.get("/journal/api/data", headers=H).json()["version"], 1)
        self.assertEqual(self.c.put("/journal/api/data", headers={**H, "X-TJ-Base": "1"}, content='{"version": 1}').status_code, 409)
        self.assertEqual(self.c.put("/journal/api/data", headers={**H, "X-TJ-Base": stamp}, content='{"version": 1}').status_code, 200)
        self.assertTrue(os.listdir(os.path.join(self.dir.name, "backups")))

    def test_rejects_bad_data_and_foreign_candle_urls(self):
        self.assertEqual(self.c.put("/journal/api/data", headers=H, content='{"x": 1}').status_code, 400)
        self.assertEqual(self.c.get("/journal/api/candles", params={"url": "https://exemplo.com/a"}, headers=H).status_code, 400)


if __name__ == "__main__":
    unittest.main()
