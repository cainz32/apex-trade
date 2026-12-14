"""Ordens diretas (sem a BoletaRisco) com um MT5 simulado.

Rodar a partir de apex-terminal/backend:  python -m unittest tests.test_direct -v
"""
from __future__ import annotations

import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace as NS
from unittest import mock

from tests.test_bridge import LOGIN, write_state

K = 1.0959  # US$ por 1,00 de preco por lote (indice com conversao de moeda, como no print do usuario)


class FakeMT5:
    ORDER_TYPE_BUY, ORDER_TYPE_SELL, ORDER_TYPE_BUY_LIMIT, ORDER_TYPE_SELL_LIMIT, ORDER_TYPE_BUY_STOP, ORDER_TYPE_SELL_STOP = 0, 1, 2, 3, 4, 5
    TRADE_ACTION_DEAL, TRADE_ACTION_PENDING, TRADE_ACTION_SLTP, TRADE_ACTION_MODIFY, TRADE_ACTION_REMOVE = 1, 5, 6, 7, 8
    TRADE_RETCODE_DONE, TRADE_RETCODE_PLACED, TRADE_RETCODE_DONE_PARTIAL, TRADE_RETCODE_NO_CHANGES = 10009, 10008, 10010, 10025
    POSITION_TYPE_BUY, POSITION_TYPE_SELL = 0, 1
    SYMBOL_FILLING_FOK, SYMBOL_FILLING_IOC = 1, 2
    ORDER_FILLING_FOK, ORDER_FILLING_IOC, ORDER_FILLING_RETURN = 0, 1, 2
    ORDER_TIME_GTC = 0
    SYMBOL_TRADE_MODE_DISABLED = 0
    ACCOUNT_MARGIN_MODE_RETAIL_HEDGING = 2

    def __init__(self) -> None:
        self.bid, self.ask = 25153.10, 25153.60
        self.info = NS(name="US100", visible=True, trade_mode=4, digits=2, point=0.01, trade_tick_size=0.01,
                       trade_tick_value=0.01, trade_tick_value_loss=0.01, trade_contract_size=1, volume_min=0.01,
                       volume_max=50, volume_step=0.01, trade_stops_level=0, trade_freeze_level=0, filling_mode=2)
        self.algo = True
        self.margin_mode = 2
        self.positions: list[NS] = []
        self.orders: list[NS] = []
        self.sent: list[dict] = []
        self.next_ticket = 1000

    # leitura
    def symbol_info(self, name):
        return self.info if name == "US100" else None

    def symbols_get(self):
        return [self.info]

    def symbol_select(self, name, on):
        return True

    def symbol_info_tick(self, name):
        return NS(bid=self.bid, ask=self.ask, last=0, time=0)

    def account_info(self):
        return NS(login=LOGIN, balance=100000.0, equity=100000.0, margin_free=90000.0, currency="USD",
                  trade_allowed=True, trade_expert=True, margin_mode=self.margin_mode)

    def terminal_info(self):
        return NS(connected=True, trade_allowed=self.algo)

    def last_error(self):
        return (1, "ok")

    def order_calc_profit(self, side, name, volume, a, b):
        return round((b - a) * volume * K * (1 if side == 0 else -1), 2)

    def order_calc_margin(self, side, name, volume, price):
        return volume * 500.0

    def order_check(self, request):
        return NS(retcode=0, comment="")

    def positions_get(self, symbol=None, ticket=None):
        return [p for p in self.positions if (symbol is None or p.symbol == symbol) and (ticket is None or p.ticket == ticket)]

    def orders_get(self, symbol=None, ticket=None):
        return [o for o in self.orders if (symbol is None or o.symbol == symbol) and (ticket is None or o.ticket == ticket)]

    # envio
    def order_send(self, r):
        self.sent.append(dict(r))
        self.next_ticket += 1
        if r["action"] == self.TRADE_ACTION_DEAL and "position" not in r:
            self.positions.append(NS(ticket=self.next_ticket, symbol=r["symbol"], type=0 if r["type"] == 0 else 1, volume=r["volume"],
                                     price_open=r["price"], sl=r["sl"], tp=r["tp"], magic=r["magic"]))
            return NS(retcode=self.TRADE_RETCODE_DONE, order=self.next_ticket, price=r["price"], comment="done")
        if r["action"] == self.TRADE_ACTION_DEAL:
            p = self.positions_get(ticket=r["position"])[0]
            p.volume = round(p.volume - r["volume"], 8)
            if p.volume <= 0:
                self.positions.remove(p)
            return NS(retcode=self.TRADE_RETCODE_DONE, order=self.next_ticket, price=r["price"], comment="done")
        if r["action"] == self.TRADE_ACTION_PENDING:
            self.orders.append(NS(ticket=self.next_ticket, symbol=r["symbol"], type=r["type"], volume_current=r["volume"],
                                  price_open=r["price"], sl=r["sl"], tp=r["tp"], type_time=0, time_expiration=0))
            return NS(retcode=self.TRADE_RETCODE_PLACED, order=self.next_ticket, price=r["price"], comment="placed")
        if r["action"] == self.TRADE_ACTION_SLTP:
            p = self.positions_get(ticket=r["position"])[0]
            p.sl, p.tp = r["sl"], r["tp"]
            return NS(retcode=self.TRADE_RETCODE_DONE, order=0, price=0, comment="done")
        if r["action"] == self.TRADE_ACTION_MODIFY:
            o = self.orders_get(ticket=r["order"])[0]
            o.price_open, o.sl, o.tp = r["price"], r["sl"], r["tp"]
            return NS(retcode=self.TRADE_RETCODE_DONE, order=0, price=0, comment="done")
        if r["action"] == self.TRADE_ACTION_REMOVE:
            self.orders = [o for o in self.orders if o.ticket != r["order"]]
            return NS(retcode=self.TRADE_RETCODE_DONE, order=0, price=0, comment="done")
        return NS(retcode=10013, order=0, price=0, comment="invalid")


class DirectApiTests(unittest.TestCase):
    def setUp(self) -> None:
        from fastapi.testclient import TestClient
        from app import main, mt5_service
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name)
        self.mt5 = FakeMT5()
        mt5_service._RESOLVED.clear()
        mt5_service._SELECTED.clear()
        self.patches = [
            mock.patch.object(mt5_service, "bridge_context", return_value=(LOGIN, str(self.base))),
            mock.patch.object(mt5_service, "mt5", self.mt5),
            mock.patch.object(mt5_service, "ensure_connected", return_value=(True, None)),
            mock.patch.dict(os.environ, {"APEX_ENV_FILE": str(self.base / "apex.env")}),
        ]
        for p in self.patches:
            p.start()
        self.client = TestClient(main.app)

    def tearDown(self) -> None:
        for p in reversed(self.patches):
            p.stop()
        self.tmp.cleanup()

    def turn_on(self, on: bool = True) -> None:
        r = self.client.post("/api/direct/settings", json={"enabled": on})
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(r.json()["enabled"], on)

    def buy(self, **extra):
        body = {"symbol": "US100", "order_type": "BUY", "risk": 118.94, "risk_unit": "USD", "stop": 25123.37, "target": 662.22}
        body.update(extra)
        return self.client.post("/api/bridge/entry", json=body)

    def test_padrao_e_ligado(self) -> None:
        self.assertTrue(self.client.get("/api/direct/settings").json()["enabled"])

    def test_desligado_e_sem_boleta_nao_envia_e_explica(self) -> None:
        self.turn_on(False)
        status = self.client.get("/api/bridge/status", params={"symbol": "US100"}).json()
        self.assertFalse(status["can_execute"])
        self.assertIn("Ordens diretas", status["reason"])
        r = self.buy()
        self.assertEqual(r.status_code, 409)
        self.assertIn("Ordens diretas", r.json()["detail"])
        self.assertEqual(self.mt5.sent, [])

    def test_ligado_calcula_o_lote_como_a_boleta_e_envia(self) -> None:
        self.turn_on()
        status = self.client.get("/api/bridge/status", params={"symbol": "US100"}).json()
        self.assertTrue(status["can_execute"])
        self.assertEqual(status["route"], "direct")
        self.assertEqual(status["balance"], 100000.0)
        r = self.buy()
        self.assertEqual(r.status_code, 200, r.text)
        out = r.json()
        self.assertTrue(out["ok"], out)
        req = self.mt5.sent[-1]
        # compra no ask 25153,60: stop a 30,23 x 1,0959 = 33,13 por lote -> 118,94 / 33,13 = 3,59 lotes
        self.assertAlmostEqual(req["volume"], 3.59, places=8)
        loss = -self.mt5.order_calc_profit(0, "US100", req["volume"], req["price"], req["sl"])
        self.assertLessEqual(loss, 118.94)
        bigger = -self.mt5.order_calc_profit(0, "US100", req["volume"] + 0.01, req["price"], req["sl"])
        self.assertGreater(bigger, 118.94)  # o maior lote que cabe no risco
        gain = self.mt5.order_calc_profit(0, "US100", req["volume"], req["price"], req["tp"])
        self.assertGreaterEqual(gain, 662.22)
        self.assertLess(gain - 662.22, 3.65 * K * 0.01 + 0.01)  # o tick mais proximo que alcanca o alvo
        self.assertEqual(req["magic"], 17102026)
        self.assertEqual(req["sl"], 25123.37)
        self.assertEqual(out["route"], "direct")

    def test_regras_da_boleta_valem(self) -> None:
        self.turn_on()
        r = self.buy(stop=25160.0)  # stop acima da compra
        self.assertEqual(r.status_code, 409)
        self.assertIn("Stop deve ficar abaixo", r.json()["detail"])
        r = self.buy(risk=6, risk_unit="PCT")
        self.assertIn("teto", r.json()["detail"])
        r = self.buy(risk=0.10)
        self.assertIn("Lote minimo excede o risco", r.json()["detail"])
        r = self.client.post("/api/bridge/entry", json={"symbol": "US100", "order_type": "BUY", "risk": 50, "risk_unit": "USD"})
        self.assertEqual(r.status_code, 409)
        self.mt5.algo = False
        r = self.buy()
        self.assertIn("Algo Trading", r.json()["detail"])
        self.assertEqual(self.mt5.sent, [])

    def test_pendente_e_mover_e_cancelar(self) -> None:
        self.turn_on()
        r = self.buy(order_type="BUY_LIMIT", entry=25100.0, stop=25080.0, target=200)
        self.assertTrue(r.json()["ok"], r.text)
        order = self.mt5.orders[0]
        r = self.client.post("/api/bridge/ticket", json={"symbol": "US100", "action": "MODIFY_ORDER", "ticket": order.ticket, "price": 25105.004})
        self.assertTrue(r.json()["ok"], r.text)
        self.assertEqual(order.price_open, 25105.0)
        self.assertEqual(order.sl, 25080.0)  # vazio = manter
        r = self.client.post("/api/bridge/ticket", json={"symbol": "US100", "action": "CANCEL_ORDER", "ticket": order.ticket})
        self.assertTrue(r.json()["ok"])
        self.assertEqual(self.mt5.orders, [])

    def test_gerenciar_posicao_be_parcial_stop_e_fechar(self) -> None:
        self.turn_on()
        self.assertTrue(self.buy().json()["ok"])
        pos = self.mt5.positions[0]
        self.mt5.bid, self.mt5.ask = 25190.0, 25190.5
        r = self.client.post("/api/bridge/action", json={"symbol": "US100", "action": "BE"})
        self.assertTrue(r.json()["ok"], r.text)
        self.assertEqual(pos.sl, round(pos.price_open, 2))
        r = self.client.post("/api/bridge/action", json={"symbol": "US100", "action": "PARTIAL"})
        self.assertTrue(r.json()["ok"])
        self.assertAlmostEqual(pos.volume, 1.80, places=8)  # 3,59 - 1,79 (50% para baixo no passo)
        r = self.client.post("/api/bridge/ticket", json={"symbol": "US100", "action": "MODIFY_POSITION", "ticket": pos.ticket, "tp": 0})
        self.assertTrue(r.json()["ok"])
        self.assertEqual(pos.tp, 0.0)
        r = self.client.post("/api/bridge/action", json={"symbol": "US100", "action": "CLOSE"})
        self.assertTrue(r.json()["ok"])
        self.assertEqual(self.mt5.positions, [])

    def test_fechar_e_cancelar_funcionam_mesmo_desligado(self) -> None:
        """Zerar tudo: fechar so reduz o risco, entao nao depende da chave nem da BoletaRisco."""
        self.turn_on()
        self.assertTrue(self.buy().json()["ok"])
        self.assertTrue(self.buy(order_type="SELL_LIMIT", entry=25200.0, stop=25230.0, target=100).json()["ok"])
        self.turn_on(False)
        self.assertEqual(self.buy().status_code, 409)  # entrada nao sai
        self.assertEqual(self.client.post("/api/bridge/action", json={"symbol": "US100", "action": "BE"}).status_code, 409)
        self.assertTrue(self.client.post("/api/bridge/action", json={"symbol": "US100", "action": "CLOSE"}).json()["ok"])
        self.assertTrue(self.client.post("/api/bridge/action", json={"symbol": "US100", "action": "CANCEL"}).json()["ok"])
        self.assertEqual((self.mt5.positions, self.mt5.orders), ([], []))

    def test_ligado_ignora_a_boleta_no_grafico(self) -> None:
        self.turn_on()
        write_state(self.base, symbol="US100")
        status = self.client.get("/api/bridge/status", params={"symbol": "US100"}).json()
        self.assertEqual(status["route"], "direct")
        self.assertTrue(self.buy().json()["ok"])

    def test_desligado_a_boleta_no_grafico_executa(self) -> None:
        self.turn_on(False)
        write_state(self.base, symbol="US100")
        status = self.client.get("/api/bridge/status", params={"symbol": "US100"}).json()
        self.assertEqual(status["route"], "ea")
        # EA presente mas recusando (trava dela): entrada NAO contorna pelo caminho direto
        write_state(self.base, symbol="US100", accepting="0", gate_reason="Trava diaria da boleta atingida.")
        r = self.buy()
        self.assertEqual(r.status_code, 409)
        self.assertIn("Trava diaria", r.json()["detail"])
        self.assertEqual(self.mt5.sent, [])

    def test_stop_e_alvo_por_distancia_e_r(self) -> None:
        """Grafico de outra corretora: o stop vai como distancia e o alvo como R, a partir do preco DESTA conta."""
        self.turn_on()
        body = {"symbol": "US100", "order_type": "SELL", "risk": 100, "risk_unit": "USD", "stop_distance": 20, "target_rr": 3}
        plan = self.client.post("/api/order/plan", json=body).json()
        self.assertTrue(plan["ok"], plan)
        self.assertEqual(plan["price"], 25153.10)          # venda no bid desta conta
        self.assertEqual(plan["sl"], 25173.10)             # +20
        self.assertEqual(plan["tp"], 25093.10)             # -60 (3R)
        self.assertLessEqual(plan["loss"], 100)
        self.assertAlmostEqual(plan["reward"], plan["loss"] * 3, delta=0.05)
        self.assertEqual(self.mt5.sent, [])                # o plano nao envia nada
        r = self.client.post("/api/bridge/entry", json=body).json()
        self.assertTrue(r["ok"], r)
        self.assertEqual((self.mt5.sent[-1]["sl"], self.mt5.sent[-1]["tp"]), (25173.10, 25093.10))

    def test_avisa_stop_curto_para_o_spread(self) -> None:
        """Spread 0,50: stop de 1,00 na compra fica a 0,50 do bid (1 spread) -> aviso; stop de 20 -> sem aviso."""
        body = {"symbol": "US100", "order_type": "BUY", "risk": 100, "risk_unit": "USD", "stop_distance": 1.0, "target_rr": 1}
        plan = self.client.post("/api/order/plan", json=body).json()
        self.assertTrue(plan["ok"], plan)
        self.assertIn("Stop curto", plan["warn"])
        self.assertIn("50 pontos", plan["warn"])
        body["stop_distance"] = 20
        self.assertIsNone(self.client.post("/api/order/plan", json=body).json()["warn"])

    def test_ativo_fora_do_market_watch(self) -> None:
        """DAX escondido no Market Watch: sem cotacao ate habilitar. O Apex habilita e a ordem sai."""
        selected = []
        real_tick = self.mt5.symbol_info_tick
        self.mt5.symbol_select = lambda name, on: selected.append(name) or True
        self.mt5.symbol_info_tick = lambda name: real_tick(name) if selected else None
        self.turn_on()
        r = self.buy().json()
        self.assertTrue(r["ok"], r)
        self.assertIn("US100", selected)

    def test_indice_recusa_tipo_de_execucao(self) -> None:
        """DAX numa mesa: a corretora recusa IOC (10030). O Apex tenta FOK sozinho e a ordem entra."""
        self.turn_on()
        real = self.mt5.order_send
        def picky(r):
            if r.get("action") == 1 and r.get("type_filling") == 1:
                self.mt5.sent.append(dict(r))
                return NS(retcode=10030, order=0, price=0, comment="Unsupported filling mode")
            return real(r)
        self.mt5.order_send = picky
        r = self.buy().json()
        self.assertTrue(r["ok"], r)
        self.assertEqual([x["type_filling"] for x in self.mt5.sent], [1, 0])

    def test_plano_explica_o_erro(self) -> None:
        plan = self.client.post("/api/order/plan", json={"symbol": "US100", "order_type": "BUY", "risk": 0.05, "risk_unit": "USD", "stop_distance": 30}).json()
        self.assertFalse(plan["ok"])
        self.assertIn("Lote minimo", plan["message"])

    def test_netting_bloqueia_segunda_entrada(self) -> None:
        self.turn_on()
        self.mt5.margin_mode = 0
        self.assertTrue(self.buy().json()["ok"])
        r = self.buy()
        self.assertIn("netting", r.json()["detail"])


if __name__ == "__main__":
    unittest.main()
