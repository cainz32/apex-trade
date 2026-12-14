import os
import unittest
from unittest import mock

from app import workers


class AdoptTest(unittest.TestCase):
    def setUp(self):
        workers._WORKERS.clear()

    def tearDown(self):
        workers._WORKERS.clear()

    def test_reaproveita_ajudante_que_ficou_de_pe(self):
        info = {"worker": "pep", "path": "C:/MT5/pep/terminal64.exe", "pid": os.getpid()}
        with mock.patch.object(workers, "_port_free", side_effect=lambda p: p != 8767), \
                mock.patch.object(workers, "_probe", return_value=info), \
                mock.patch.object(workers.subprocess, "Popen") as popen:
            port = workers.start("pep", "C:/MT5/pep/terminal64.exe")
        self.assertEqual(port, 8767)
        popen.assert_not_called()
        self.assertEqual(workers.ports()["pep"], {"port": 8767, "alive": True})

    def test_ajudante_de_outra_conta_nao_e_usado(self):
        info = {"worker": "outro", "path": "C:/x", "pid": os.getpid()}
        with mock.patch.object(workers, "_port_free", side_effect=lambda p: p != 8766), \
                mock.patch.object(workers, "_probe", return_value=info), \
                mock.patch.object(workers, "_log_file", return_value=os.devnull), \
                mock.patch.object(workers.subprocess, "Popen") as popen:
            port = workers.start("pep", "C:/MT5/pep/terminal64.exe")
        self.assertEqual(port, 8767)
        popen.assert_called_once()


if __name__ == "__main__":
    unittest.main()
