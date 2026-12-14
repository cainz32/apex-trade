"""Varios MT5 no mesmo PC: lista salva, validacao do executavel, origin.txt e troca sem login."""
import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from app import mt5_service, terminals


class TerminalsConfigTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        base = Path(self.tmp.name)
        self.env = mock.patch.dict(os.environ, {"APEX_ENV_FILE": str(base / "apex.env")})
        self.env.start()
        self.goat = base / "GoatFunded MT5" / "terminal64.exe"
        self.pepper = base / "Pepperstone MT5" / "terminal64.exe"
        for exe in (self.goat, self.pepper):
            exe.parent.mkdir(parents=True); exe.write_bytes(b"MZ")

    def tearDown(self):
        self.env.stop(); self.tmp.cleanup()

    def test_save_and_keep_names(self):
        data = terminals.configure([{"path": str(self.goat), "name": "Goat"}, {"path": str(self.pepper)}], minimized=True)
        self.assertEqual([t["name"] for t in data["terminals"]], ["Goat", "Pepperstone MT5"])
        self.assertTrue(terminals.load()["minimized"])
        self.assertEqual(terminals.find(terminals.terminal_id(self.goat))["path"], str(self.goat))

    def test_adopts_the_connected_mt5_once(self):
        """Lista vazia + conector ligado num MT5: ele entra sozinho na lista (escondido por padrao)."""
        self.assertTrue(terminals.adopt(str(self.goat)))
        data = terminals.load()
        self.assertEqual([t["path"] for t in data["terminals"]], [str(self.goat)])
        self.assertEqual(data["active"], terminals.terminal_id(self.goat))
        self.assertTrue(terminals.hide_mode())
        self.assertFalse(terminals.adopt(str(self.pepper)))  # ja tem lista
        terminals.configure([], minimized=True)            # voce esvaziou de proposito
        self.assertFalse(terminals.adopt(str(self.pepper)))  # nao volta a colocar
        self.assertFalse(terminals.adopt(None))

    def test_discover_finds_an_open_mt5_anywhere(self):
        """MT5 de corretora instalado numa pasta qualquer: aberto, ele aparece em Encontrados."""
        odd = Path(self.tmp.name) / "Corretora X" / "bin" / "terminal64.exe"; odd.parent.mkdir(parents=True); odd.write_bytes(b"MZ")
        norm = terminals._norm(odd)
        terminals._RUNNING_ORIG[norm] = str(odd)
        with mock.patch.object(terminals.platform, "system", return_value="Windows"), \
             mock.patch.dict(os.environ, {"APPDATA": "", "LOCALAPPDATA": "", "ProgramFiles": "", "ProgramW6432": "", "ProgramFiles(x86)": ""}), \
             mock.patch.object(terminals, "running_pids", return_value={norm: {123}}):
            found = terminals.discover()
        self.assertIn(str(odd), [f["path"] for f in found])

    def test_auto_add_new_mt5_once(self):
        """MT5 novo instalado entra sozinho na lista; o que voce tirar nao volta."""
        found = [{"id": terminals.terminal_id(self.goat), "path": str(self.goat), "name": "GoatFunded MT5"},
                 {"id": terminals.terminal_id(self.pepper), "path": str(self.pepper), "name": "Pepperstone MT5"}]
        with mock.patch.object(terminals, "discover", return_value=found[:1]):
            self.assertEqual(terminals.auto_add(), [found[0]["id"]])
        with mock.patch.object(terminals, "discover", return_value=found):
            self.assertEqual(terminals.auto_add(), [found[1]["id"]])   # o novo
            self.assertEqual(terminals.auto_add(), [])                  # nada de novo
        self.assertEqual(len(terminals.load()["terminals"]), 2)
        terminals.configure([{"path": str(self.goat)}], minimized=True)  # tirou a Pepperstone
        with mock.patch.object(terminals, "discover", return_value=found):
            self.assertEqual(terminals.auto_add(), [])                  # nao volta
        self.assertEqual([t["path"] for t in terminals.load()["terminals"]], [str(self.goat)])

    def test_rejects_other_programs_and_limit(self):
        other = Path(self.tmp.name) / "evil.exe"; other.write_bytes(b"MZ")
        with self.assertRaises(ValueError):
            terminals.configure([{"path": str(other)}], minimized=True)
        with self.assertRaises(ValueError):
            terminals.launch(str(other))
        many = []
        for i in range(terminals.MAX_TERMINALS + 1):
            exe = Path(self.tmp.name) / f"MT5 {i}" / "terminal64.exe"; exe.parent.mkdir(); exe.write_bytes(b"MZ")
            many.append({"path": str(exe)})
        with self.assertRaises(ValueError):
            terminals.configure(many, minimized=True)

    def test_active_and_account_survive_reconfigure(self):
        terminals.configure([{"path": str(self.goat)}, {"path": str(self.pepper)}], minimized=False)
        gid = terminals.terminal_id(self.goat)
        terminals.set_active(gid)
        terminals.remember_account(gid, {"server": "GoatFunded-Server2", "masked_login": "••••8977"})
        terminals.configure([{"path": str(self.goat), "name": "Goat 10k"}], minimized=False)
        data = terminals.load()
        self.assertEqual(data["active"], gid)
        self.assertEqual(data["terminals"][0]["account"]["masked_login"], "••••8977")
        terminals.configure([{"path": str(self.pepper)}], minimized=False)
        self.assertIsNone(terminals.load()["active"])  # o ativo saiu da lista

    def test_origin_txt_utf16(self):
        f = Path(self.tmp.name) / "origin.txt"
        f.write_bytes("C:\\Program Files\\GoatFunded MT5".encode("utf-16"))
        self.assertEqual(terminals._read_origin(f), "C:\\Program Files\\GoatFunded MT5")

    def test_corrupt_config_falls_back(self):
        terminals._config_path().parent.mkdir(parents=True, exist_ok=True)
        terminals._config_path().write_text("{nao e json", encoding="utf-8")
        self.assertEqual(terminals.load()["terminals"], [])


class UseTerminalTests(unittest.TestCase):
    def test_switch_without_login_and_clears_caches(self):
        calls = []
        fake = SimpleNamespace(shutdown=lambda: calls.append("shutdown"),
                               initialize=lambda **kw: calls.append(("init", kw["path"])) or True,
                               last_error=lambda: (0, ""))
        mt5_service._RESOLVED["EURUSD"] = "EURUSD.x"
        old = mt5_service.active_path()
        try:
            with mock.patch.object(mt5_service, "mt5", fake):
                ok, error = mt5_service.use_terminal("C:\\Pepper\\terminal64.exe")
            self.assertTrue(ok, error)
            self.assertEqual(calls, ["shutdown", ("init", "C:\\Pepper\\terminal64.exe")])
            self.assertEqual(mt5_service._RESOLVED, {})
            self.assertEqual(mt5_service.active_path(), "C:\\Pepper\\terminal64.exe")
        finally:
            mt5_service.set_active_path(old)

    def test_switch_failure_reports(self):
        fake = SimpleNamespace(shutdown=lambda: None, initialize=lambda **kw: False, last_error=lambda: (-10005, "IPC timeout"))
        old = mt5_service.active_path()
        try:
            with mock.patch.object(mt5_service, "mt5", fake):
                ok, error = mt5_service.use_terminal("C:\\X\\terminal64.exe")
            self.assertFalse(ok)
            self.assertIn("IPC timeout", error)
        finally:
            mt5_service.set_active_path(old)


if __name__ == "__main__":
    unittest.main()


class HiddenWindowsTests(unittest.TestCase):
    """MT5 escondidos: so a janela principal some; dialogos (senha, EA) nunca."""

    def test_only_main_window(self):
        main = terminals._is_main_window
        self.assertTrue(main("87654321 - GoatFunded-Server2 - Hedge - Goat Funded Ltd. - [AUS200.x,M15]", "MetaQuotes::MetaTrader::5.00"))
        self.assertTrue(main("MetaTrader 5", "AnyClass"))
        self.assertTrue(main("55555555 - AUSCommercial-Demo: Conta Demo - Netting - X", "C"))
        self.assertFalse(main("Login", "#32770"))                       # dialogo de senha
        self.assertFalse(main("BoletaRisco 2.15 (NDX,M15)", "#32770"))  # propriedades da EA
        self.assertFalse(main("", "MetaQuotes::MetaTrader::5.00"))       # janela auxiliar sem titulo
        self.assertFalse(main("Navegador", "Afx:123"))

    def test_mode_saved_and_shown_set(self):
        with tempfile.TemporaryDirectory() as tmp, mock.patch.dict(os.environ, {"APEX_ENV_FILE": str(Path(tmp) / "apex.env")}):
            exe = Path(tmp) / "MT5" / "terminal64.exe"; exe.parent.mkdir(); exe.write_bytes(b"MZ")
            terminals.configure([{"path": str(exe)}], minimized=True)
            terminals.set_hide_mode(True)
            self.assertTrue(terminals.load()["hide_mt5"])
            self.assertTrue(terminals.window_hidden(str(exe)))
            terminals._SHOWN.add(terminals._norm(exe))        # "Mostrar" nesta sessao
            self.assertFalse(terminals.window_hidden(str(exe)))
            terminals.set_hide_mode(False)
            self.assertFalse(terminals.window_hidden(str(exe)))
            terminals.set_hide_mode(True)
            terminals.configure([{"path": str(exe), "name": "Goat"}], minimized=True)
            self.assertTrue(terminals.load().get("hide_mt5"))  # salvar a lista nao desliga o modo
