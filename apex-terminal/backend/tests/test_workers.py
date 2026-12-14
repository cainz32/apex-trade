"""Varias contas ao mesmo tempo: o principal sobe um conector ajudante por MT5 extra."""
import json
import os
import tempfile
import time
import unittest
import urllib.request
from pathlib import Path
from unittest import mock

from app import workers


class WorkerProcessTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.env = mock.patch.dict(os.environ, {"APEX_ENV_FILE": str(Path(self.tmp.name) / "apex.env")})
        self.env.start()

    def tearDown(self):
        workers.stop_all()
        self.env.stop(); self.tmp.cleanup()

    def get(self, port, path):
        with urllib.request.urlopen(f"http://127.0.0.1:{port}{path}", timeout=2) as response:
            return json.loads(response.read())

    def wait_up(self, port):
        deadline = time.time() + 25
        while time.time() < deadline:
            try:
                return self.get(port, "/api/mt5/status")
            except OSError:
                time.sleep(0.3)
        self.fail(f"ajudante nao subiu na porta {port}")

    def test_worker_serves_its_own_terminal_and_stops(self):
        port = workers.start("abc123", "C:\\Goat\\terminal64.exe")
        status = self.wait_up(port)
        self.assertEqual(status["terminal_id"], "abc123")
        self.assertEqual(workers.start("abc123", "C:\\Goat\\terminal64.exe"), port)  # nao duplica
        with self.assertRaises(Exception):
            self.get(port, "/api/terminals")  # ajudante nao gerencia a lista
        self.assertTrue(workers.ports()["abc123"]["alive"])
        workers.stop("abc123")
        self.assertNotIn("abc123", workers.ports())

    def test_sync_skips_active_and_removed(self):
        valid = lambda path: True
        cfg = {"active": "a", "terminals": [{"id": "a", "path": "A"}, {"id": "b", "path": "B"}]}
        with mock.patch.object(workers, "start") as start:
            workers.sync(cfg, valid)
        start.assert_called_once_with("b", "B")

    def test_sync_without_main_starts_no_helper(self):
        """Tirou o MT5 principal da lista: nenhum ajudante sobe ate haver um principal (senao dois falam com o mesmo MT5)."""
        cfg = {"active": None, "terminals": [{"id": "alpha", "path": "A"}]}
        with mock.patch.object(workers, "start") as start:
            workers.sync(cfg, lambda path: True)
        start.assert_not_called()


if __name__ == "__main__":
    unittest.main()
