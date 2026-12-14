"""Modelo virtual do protocolo BRC2. Nao importa MetaTrader5 nem executa MQL5.
Apenas biblioteca padrao. Nao representa latencia/liquidez/servidor de corretora.
"""
from __future__ import annotations
import csv
import io
import math
from dataclasses import dataclass, field, asdict, replace
from decimal import Decimal, ROUND_FLOOR
from typing import Optional


def floor_lots(value: float, step: float) -> float:
    if step <= 0 or not math.isfinite(value):
        return 0.0
    return float((Decimal(str(value)) / Decimal(str(step)) + Decimal('0.000000001')).quantize(Decimal('1'), rounding=ROUND_FLOOR) * Decimal(str(step)))


@dataclass
class Row:
    id: int
    symbol: str = 'EURUSD'
    type: int = 0  # MT5: BUY=0, SELL=1, BUY/SELL_LIMIT=2/3, BUY/SELL_STOP=4/5
    volume: float = .10
    entry: float = 1.10000
    sl: float = 1.09500
    tp: float = 1.11000
    time_type: int = 0
    expiration: int = 0

    @property
    def buy(self):
        return self.type in (0, 2, 4)

    @property
    def pending(self):
        return self.type >= 2

    def validate(self):
        if self.id <= 0 or not self.symbol or self.type not in range(6) or self.time_type not in range(4):
            raise ValueError('Identidade/tipo invalido')
        if not all(math.isfinite(v) for v in (self.volume, self.entry, self.sl, self.tp)):
            raise ValueError('Numero nao finito')
        if self.volume <= 0 or self.entry <= 0 or min(self.sl, self.tp) < 0:
            raise ValueError('Preco/volume invalido')


@dataclass
class Snapshot:
    group: str
    server: str
    login: int
    stamp: int
    ready: bool
    rows: list[Row]

    def dumps(self):
        out = io.StringIO(newline='')
        writer = csv.writer(out, delimiter=';', lineterminator='\r\n')
        writer.writerow(['BRC2', self.group, self.server, self.login, self.stamp, int(self.ready), len(self.rows)])
        for r in self.rows:
            writer.writerow([r.id, r.symbol, r.type, f'{r.volume:.8f}', f'{r.entry:.10f}', f'{r.sl:.10f}', f'{r.tp:.10f}', r.time_type, r.expiration])
        writer.writerow(['END', len(self.rows)])
        return out.getvalue()

    @classmethod
    def loads(cls, wire: str):
        lines = list(csv.reader(io.StringIO(wire), delimiter=';'))
        if not lines or len(lines[0]) != 7 or lines[0][0] != 'BRC2':
            raise ValueError('Cabecalho invalido')
        _, group, server, login, stamp, ready, count = lines[0]
        count = int(count)
        if ready not in ('0', '1') or not 0 <= count <= 200 or len(lines) != count + 2:
            raise ValueError('Snapshot incompleto')
        if lines[-1] != ['END', str(count)]:
            raise ValueError('Rodape invalido')
        rows = []
        for line in lines[1:-1]:
            if len(line) != 9:
                raise ValueError('Registro incompleto')
            r = Row(int(line[0]), line[1], int(line[2]), *map(float, line[3:7]), int(line[7]), int(line[8]))
            r.validate()
            if str(r.id) != line[0] or any(x.id == r.id for x in rows):
                raise ValueError('ID duplicado/invalido')
            rows.append(r)
        return cls(group, server, int(login), int(stamp), ready == '1', rows)


@dataclass
class Spec:
    price: float = 1.10000
    contract: float = 100000
    step: float = .01
    minimum: float = .01
    maximum: float = 100
    leverage: float = 100
    point: float = .00001


@dataclass
class VirtualBroker:
    name: str
    login: int
    balance: float = 10000
    specs: dict[str, Spec] = field(default_factory=lambda: {'EURUSD': Spec()})
    items: dict[int, Row] = field(default_factory=dict)
    sent: int = 0
    next_outcome: str = 'ok'  # reject / uncertain (accepted but reply lost)

    @property
    def pnl(self):
        return sum((self.specs[r.symbol].price-r.entry) * (1 if r.buy else -1) * r.volume * self.specs[r.symbol].contract for r in self.items.values() if not r.pending)

    @property
    def margin_free(self):
        used = sum(r.entry*r.volume*self.specs[r.symbol].contract/self.specs[r.symbol].leverage for r in self.items.values())
        return self.balance + self.pnl - used

    def send(self, row: Row):
        self.sent += 1
        outcome, self.next_outcome = self.next_outcome, 'ok'
        if outcome == 'reject':
            return False
        self.items[row.id] = replace(row)
        if outcome == 'uncertain':
            return None
        return True

    def close(self, id: int, remaining: float = 0):
        r = self.items[id]
        if not r.pending:
            self.balance += (self.specs[r.symbol].price-r.entry) * (1 if r.buy else -1) * (r.volume-remaining) * self.specs[r.symbol].contract
        if remaining <= 0:
            del self.items[id]
        else:
            self.items[id] = replace(r, volume=remaining)

    def fill(self, id: int):
        r = self.items[id]
        self.items[id] = replace(r, type=0 if r.buy else 1)


@dataclass
class Follower:
    broker: VirtualBroker
    risk: float
    group: str = 'GRUPO01'
    leader_login: int = 1001
    leader_server: str = 'SERVIDOR_VIRTUAL'
    target: float = 150
    loss: float = 100
    paused: bool = True
    initialized: bool = False
    receipts: dict[int, dict] = field(default_factory=dict)
    mapping: dict[str, str] = field(default_factory=dict)
    locked: bool = False
    daily_realized: float = 0
    events: list[str] = field(default_factory=list)
    max_age: int = 10
    deviation_points: int = 100
    uncertain_checks: int = 0

    def note(self, value):
        self.events.append(value)

    def daily_guard(self):
        pnl = self.daily_realized + self.broker.pnl
        if (self.target > 0 and pnl >= self.target) or (self.loss > 0 and pnl <= -self.loss):
            self.locked = True
        if self.locked:
            for id in list(self.broker.items):
                self.broker.close(id)
                self.receipts.setdefault(id, {})['state'] = 3
            self.note('TRAVA DIARIA: exposicao virtual encerrada')

    def cycle(self, wire: str, now: int):
        self.daily_guard()  # independent of source heartbeat
        try:
            snap = Snapshot.loads(wire)
            if (snap.group, snap.login, snap.server) != (self.group, self.leader_login, self.leader_server):
                raise ValueError('Outro grupo/lider/servidor')
            if snap.stamp > now + 2 or now - snap.stamp > self.max_age:
                raise ValueError('Snapshot antigo ou futuro')
        except (ValueError, OverflowError) as ex:
            self.note(f'SEM ACAO DE COPIA: {ex}')
            return
        if not self.initialized:
            for r in snap.rows:
                self.receipts[r.id] = {'state': 9}
            self.initialized = True
            self.note('BASELINE: operacoes antigas ignoradas')
            return
        source = {r.id: r for r in snap.rows}
        for id in list(self.broker.items):
            # An unrelated virtual manual position has no copier receipt.
            if id not in self.receipts or id in source:
                continue
            self.broker.close(id)
            self.receipts[id]['state'] = 3
            self.note(f'SAIDA/CANCELAMENTO #{id}')
        for r in snap.rows:
            receipt = self.receipts.get(r.id, {'state': 0})
            local = self.broker.items.get(r.id)
            if local is not None and r.id in self.receipts:
                self.sync(r, local)
                continue
            if receipt['state'] == 1:
                self.uncertain_checks += 1
                self.note(f'INCERTO #{r.id}: nao reenviado')
                continue
            if receipt['state'] == 2:
                receipt['state'] = 3
            if receipt['state'] != 0:
                continue
            if self.paused or not snap.ready or self.locked:
                self.receipts[r.id] = {'state': 9}
                self.note(f'IGNORADA #{r.id}: pausada/travada')
                continue
            self.open(r)

    def open(self, r: Row):
        symbol = self.mapping.get(r.symbol, r.symbol)
        spec = self.broker.specs.get(symbol)
        def reject(reason):
            self.receipts[r.id] = {'state': 9}
            self.note(f'REJEITADA #{r.id}: {reason}')
        if not spec:
            reject('ativo ausente; exige mapeamento explicito')
            return
        price = r.entry if r.pending else spec.price
        if abs(price-r.entry)/spec.point > self.deviation_points + 1e-8:
            reject('desvio de preco')
            return
        perlot = (price-r.sl)*(1 if r.buy else -1)*spec.contract
        if r.sl <= 0 or perlot <= 0:
            reject('stop inicial ausente/invalido')
            return
        lots = floor_lots(min(spec.maximum, self.risk/perlot), spec.step)
        if lots < spec.minimum or lots*perlot > self.risk+1e-7:
            reject('lote minimo excede risco')
            return
        if price*lots*spec.contract/spec.leverage > self.broker.margin_free*.90:
            reject('margem insuficiente')
            return
        if r.tp and (r.tp-price)*(1 if r.buy else -1) <= 0:
            reject('alvo invalido')
            return
        # This receipt is persisted BEFORE sending in the EA.
        self.receipts[r.id] = {'state': 1, 'source_base': r.volume, 'local_base': lots}
        outcome = self.broker.send(replace(r, symbol=symbol, volume=lots, entry=price))
        if outcome is True:
            self.receipts[r.id]['state'] = 2
            self.note(f'ACEITA VIRTUAL #{r.id}: {lots:.2f} lote, risco US$ {lots*perlot:.2f}')
        else:
            self.note(f'RETORNO INCERTO/REJEITADO #{r.id}: sem reenvio automatico')

    def sync(self, source: Row, local: Row):
        receipt = self.receipts[source.id]
        if local.pending and not source.pending:
            self.broker.close(source.id)
            receipt['state'] = 3
            self.note(f'PENDENTE #{source.id}: lider executou antes; nao perseguir entrada')
            return
        if source.buy != local.buy or source.sl <= 0:
            self.note(f'AJUSTE RECUSADO #{source.id}')
            return
        new = replace(local, sl=source.sl, tp=source.tp, time_type=source.time_type, expiration=source.expiration)
        if local.pending:
            new = replace(new, entry=source.entry)
        self.broker.items[source.id] = new
        if (local.sl, local.tp, local.entry) != (new.sl, new.tp, new.entry):
            self.note(f'AJUSTE #{source.id}: SL {new.sl:.5f}, TP {new.tp:.5f}')
        if not new.pending:
            if not receipt.get('source_base') or not receipt.get('local_base'):
                return
            if source.volume > receipt['source_base']+1e-8:
                self.note(f'AUMENTO #{source.id}: nao replicado')
                return
            spec = self.broker.specs[new.symbol]
            desired = floor_lots(receipt['local_base']*source.volume/receipt['source_base'], spec.step)
            if desired < spec.minimum:
                desired = 0
            delta = floor_lots(new.volume-desired+1e-10, spec.step)
            if delta >= spec.minimum:
                self.broker.close(source.id, desired)
                self.note(f'PARCIAL #{source.id}: restante {desired:.2f} lote')

    def restart(self):
        # Simulates terminal restart: broker and durable receipts remain; new entries pause.
        return Follower(self.broker, self.risk, self.group, self.leader_login, self.leader_server,
                        self.target, self.loss, True, self.initialized,
                        {k: dict(v) for k, v in self.receipts.items()}, dict(self.mapping), self.locked,
                        self.daily_realized, list(self.events), self.max_age, self.deviation_points)

    def view(self):
        return {'nome': self.broker.name, 'login_virtual': self.broker.login, 'risco': self.risk,
                'saldo': round(self.broker.balance, 2), 'flutuante': round(self.broker.pnl, 2),
                'margem_livre': round(self.broker.margin_free, 2), 'travada': self.locked,
                'pausada': self.paused, 'envios': self.broker.sent,
                'operacoes': [asdict(r) for r in self.broker.items.values()], 'eventos': self.events[-5:]}
