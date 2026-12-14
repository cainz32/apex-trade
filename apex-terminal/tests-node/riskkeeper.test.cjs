'use strict';
// Testes da Trava do dia (node --test tests-node/riskkeeper.test.cjs).
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createKeeper } = require('../electron/riskkeeper.cjs');

const DAY = 20416;
function connector(name) {
  const st = { name, positions: [], orders: [], equity: 100000, balance: 100000, sod: 100000, day: DAY, actions: [] };
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const json = (o, c = 200) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname === '/api/mt5/positions') return json({ positions: st.positions });
    if (u.pathname === '/api/mt5/orders') return json({ orders: st.orders });
    if (u.pathname === '/api/mt5/account') return json({ login: 1, server: 'S', balance: st.balance, equity: st.equity });
    if (u.pathname === '/api/mt5/server-time') return json({ offset_seconds: 0 });
    if (u.pathname === '/api/mt5/account-stats') return json({ start_of_day_balance: st.sod, today_server_day: st.day });
    if (u.pathname === '/api/bridge/action') {
      let b = ''; req.on('data', (c) => { b += c; });
      req.on('end', () => { const body = JSON.parse(b); st.actions.push(`${body.symbol}/${body.action}`); if (body.action === 'CLOSE') st.positions = st.positions.filter((p) => p.symbol !== body.symbol); if (body.action === 'CANCEL') st.orders = st.orders.filter((o) => o.symbol !== body.symbol); json({ ok: true, message: 'ok' }); });
      return undefined;
    }
    return json({ detail: 'x' }, 404);
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ st, srv, base: `http://127.0.0.1:${srv.address().port}` })));
}
async function setup() {
  const a = await connector('Goat'); const b = await connector('Five');
  const mainSrv = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ terminals: [{ id: 'goat', name: 'Goat', active: true }, { id: 'five', name: 'Five', port: Number(new URL(b.base).port), connector: true }] }));
  });
  await new Promise((r) => mainSrv.listen(0, '127.0.0.1', r));
  // o "principal" é a conta A: a lista de terminais vem de um servidor à parte que aponta para a porta de A
  const events = [];
  let clock = DAY * 86400 * 1000 + 10 * 3600 * 1000;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trava-'));
  const fetchImpl = (url, init) => fetch(String(url).replace(/^http:\/\/127\.0\.0\.1:\d+\/api\/terminals$/, `http://127.0.0.1:${mainSrv.address().port}/`), init);
  const k = createKeeper({ dataDir, mainApi: a.base, fetchImpl, now: () => clock, onEvent: (e) => events.push(e) });
  const close = () => { for (const s of [a.srv, b.srv, mainSrv]) { s.closeAllConnections(); s.close(); } };
  return { a, b, k, events, close, dataDir, tick: (ms) => { clock += ms; }, setDay: (d) => { a.st.day = d; b.st.day = d; clock = d * 86400 * 1000 + 10 * 3600 * 1000; } };
}

test('plano opcional por padrão: sem plano a ordem sai; exigido, não sai', async () => {
  const { a, k, close } = await setup();
  await k.tick();
  assert.equal(k.settings().requirePlan, false);
  assert.equal((await k.check(a.base, 50)).ok, true);
  assert.equal((await k.state())[0].required, false);
  k.setSettings({ requirePlan: true });
  assert.match((await k.check(a.base, 50)).reason, /Defina o risco do dia/);
  assert.equal((await k.state())[0].required, true);
  close();
});

test('sem plano não opera (exigido); plano libera; risco maior que o que sobra é barrado', async () => {
  const { a, k, close } = await setup();
  k.setSettings({ requirePlan: true });
  await k.tick();
  const st = await k.state();
  assert.deepEqual(st.map((x) => [x.id, x.status]), [['goat', 'none'], ['five', 'none']]);
  assert.match((await k.check(a.base, 50)).reason, /Defina o risco do dia/);
  k.setPlan('goat', { loss: 200, target: 300 });
  assert.equal((await k.check(a.base, 50)).ok, true);
  // perdendo 120 no dia: sobram 80
  a.st.equity = 99880; await k.tick();
  const v = await k.check(a.base, 100);
  assert.equal(v.ok, false); assert.match(v.reason, /sobram US\$ 80/);
  assert.equal((await k.check(a.base, 50)).ok, true);
  // posição aberta com stop que perderia mais 40: sobram 40
  a.st.positions = [{ symbol: 'XAUUSD', type: 'BUY', volume: 0.08, price_open: 3634.8, price_current: 3635.8, profit: 8, sl: 3629.8 }];
  a.st.equity = 99888; await k.tick();
  assert.equal((await k.check(a.base, 50)).ok, false);
  assert.equal((await k.check(a.base, 30)).ok, true);
  // percentual: 0,1% de 100.000 = 100 > 40
  assert.equal((await k.check(a.base, 0.1, 'PCT')).ok, false);
  close();
});

test('durante o dia só dá para apertar: risco e meta não aumentam, meta não some', async () => {
  const { k, close } = await setup();
  await k.tick();
  k.setPlan('goat', { loss: 200, target: 300 });
  assert.throws(() => k.setPlan('goat', { loss: 300, target: 300 }), /Dá para diminuir, não aumentar/);
  assert.throws(() => k.setPlan('goat', { loss: 150, target: 0 }), /não aumentar nem tirar/);
  assert.throws(() => k.setPlan('goat', { loss: 150, target: 400 }), /não aumentar nem tirar/);
  assert.equal(k.setPlan('goat', { loss: 150, target: 250 }).plan.loss, 150);
  assert.throws(() => k.setPlan('goat', { loss: 0 }), /Defina a perda máxima/);
  close();
});

test('bateu a perda: fecha tudo, trava até amanhã e fecha o que abrir de novo', async () => {
  const { a, b, k, events, close, tick, setDay } = await setup();
  await k.tick();
  k.setPlan('goat', { loss: 200, target: 0 });
  k.setPlan('five', { loss: 100, target: 0 });
  a.st.positions = [{ symbol: 'XAUUSD', type: 'SELL', volume: 0.1, price_open: 3600, price_current: 3615, profit: -150, sl: 3620 }];
  a.st.orders = [{ symbol: 'EURUSD', type: 2, price_open: 1.08 }];
  a.st.equity = 99860; await k.tick();
  assert.equal((await k.state())[0].status, 'active'); // −140: ainda não
  assert.ok(events.some((e) => /70% do risco do dia/.test(e.title)));
  a.st.equity = 99795; await k.tick(); // −205
  const s1 = (await k.state())[0];
  assert.equal(s1.status, 'locked'); assert.equal(s1.plan.reason, 'loss');
  assert.deepEqual(a.st.actions.sort(), ['EURUSD/CANCEL', 'XAUUSD/CLOSE']);
  assert.match((await k.check(a.base, 10)).reason, /travada até amanhã/);
  assert.ok(events.some((e) => /Conta travada: perda do dia/.test(e.title)));
  assert.throws(() => k.setPlan('goat', { loss: 100 }), /travada/);
  // outra conta segue livre
  assert.equal((await k.check(b.base, 50)).ok, true);
  // abriu algo direto no MT5 com a conta travada: fecha
  a.st.positions = [{ symbol: 'US100', type: 'BUY', volume: 1, price_open: 1, price_current: 1, profit: 0, sl: 0 }];
  tick(6000); await k.tick();
  assert.ok(a.st.actions.includes('US100/CLOSE'));
  // dia seguinte da corretora: pede o plano de novo
  setDay(DAY + 1); await k.tick();
  assert.equal((await k.state())[0].status, 'none');
  close();
});

test('bateu a meta: trava e protege o lucro', async () => {
  const { a, k, close } = await setup();
  await k.tick();
  k.setPlan('goat', { loss: 200, target: 300 });
  a.st.positions = [{ symbol: 'XAUUSD', type: 'BUY', volume: 0.1, price_open: 3600, price_current: 3630, profit: 300, sl: 3605 }];
  a.st.equity = 100310; await k.tick();
  const s = (await k.state())[0];
  assert.equal(s.status, 'locked'); assert.equal(s.plan.reason, 'target');
  assert.deepEqual(a.st.actions, ['XAUUSD/CLOSE']);
  assert.match((await k.check(a.base, 10)).reason, /Meta do dia batida/);
  close();
});

test('Zerar tudo: fecha posições e cancela pendentes de todas as contas', async () => {
  const { a, b, k, events, close } = await setup();
  a.st.positions = [{ symbol: 'XAUUSD', type: 'BUY', volume: 0.1, price_open: 1, price_current: 1, profit: 1, sl: 0 }, { symbol: 'EURUSD', type: 'SELL', volume: 1, price_open: 1, price_current: 1, profit: -1, sl: 0 }];
  b.st.positions = [{ symbol: 'GBPUSD', type: 'BUY', volume: 1, price_open: 1, price_current: 1, profit: 2, sl: 0 }];
  b.st.orders = [{ symbol: 'USDJPY', type: 3, price_open: 150 }];
  const res = await k.flattenAll('manual');
  assert.equal(res.length, 4); assert.ok(res.every((r) => r.ok));
  assert.deepEqual(a.st.actions.sort(), ['EURUSD/CLOSE', 'XAUUSD/CLOSE']);
  assert.deepEqual(b.st.actions.sort(), ['GBPUSD/CLOSE', 'USDJPY/CANCEL']);
  assert.ok(events.some((e) => e.title === 'Zerar tudo'));
  close();
});
