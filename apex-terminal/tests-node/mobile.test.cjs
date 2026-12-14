'use strict';
// Testes do porteiro do Apex no celular (node --test tests-node/).
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createMobile } = require('../electron/mobile.cjs');

/** Conector falso: posições, ordens, histórico, conta e a ponte da BoletaRisco. */
function fakeConnector() {
  const st = {
    positions: [], orders: [], history: [], posted: [],
    account: { login: 5012345, server: 'Demo-Server', balance: 100000, equity: 100000 },
    stats: { initial_balance: 100000, balance: 100000, equity: 100000, start_of_day_balance: 100000, today_server_day: 20000, days: [], trading_days: 1, deposits: 100000, withdrawals: 0, peak_balance: 100000 },
  };
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const json = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname === '/api/terminals') return json({ terminals: [{ id: 't1', name: 'GoatFunded', active: true, port: null, connector: true }] });
    if (u.pathname === '/api/mt5/positions') return json({ count: st.positions.length, positions: st.positions });
    if (u.pathname === '/api/mt5/orders') return json({ orders: st.orders });
    if (u.pathname === '/api/mt5/history') return json({ trades: st.history });
    if (u.pathname === '/api/mt5/account') return json(st.account);
    if (u.pathname === '/api/mt5/account-stats') return json(st.stats);
    if (u.pathname === '/api/mt5/tick') return json({ symbol: u.searchParams.get('symbol'), bid: 1, ask: 1.1, q: [...u.searchParams.keys()] });
    if (u.pathname.startsWith('/api/bridge/') && req.method === 'POST') {
      let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { st.posted.push({ path: u.pathname, body: JSON.parse(b) }); json({ ok: true, message: 'Request executed', ticket: 777 }); });
      return undefined;
    }
    if (u.pathname === '/api/terminals/release') return json({ hacked: true });
    return json({ detail: 'nope' }, 404);
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve({ st, srv, base: `http://127.0.0.1:${srv.address().port}` })));
}

async function setup(extra = {}) {
  const c = await fakeConnector();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apexm-'));
  const webRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apexw-'));
  fs.writeFileSync(path.join(webRoot, 'mobile.html'), '<html>apex</html>');
  fs.writeFileSync(path.join(dataDir, 'segredo.json'), '{"senha":"x"}');
  const telegram = [];
  const fetchImpl = async (url, init) => {
    if (String(url).startsWith('https://api.telegram.org/')) {
      telegram.push({ url: String(url), body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), { status: 200 });
    }
    return fetch(url, init);
  };
  let clock = 1_800_000_000_000;
  const m = createMobile({ dataDir, webRoot, mainApi: c.base, port: 0, fetchImpl, now: () => clock, ...extra });
  const call = async (p, { method = 'GET', token, body } = {}) => {
    const req = { method, url: p, headers: token ? { authorization: `Bearer ${token}` } : {} };
    // usa o handler direto (sem abrir porta)
    return new Promise((resolve) => {
      const chunks = [];
      const res = { headers: {}, writeHead(code, h) { this.code = code; this.headers = h; }, end(b) { if (b) chunks.push(Buffer.from(b)); const text = Buffer.concat(chunks).toString(); let data; try { data = JSON.parse(text); } catch { data = text; } resolve({ status: this.code, data, headers: this.headers }); } };
      const { Readable } = require('node:stream');
      const stream = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
      Object.assign(stream, req);
      void m._handle(stream, res);
    });
  };
  return { c, m, call, telegram, dataDir, tick: (ms) => { clock += ms; } };
}

test('PIN: sem PIN não entra; PIN errado 5x bloqueia por 5 min; token libera', async () => {
  const { c, m, call, tick } = await setup();
  assert.equal((await call('/m/api/me')).status, 401);
  m.setPin('2468');
  for (let i = 0; i < 5; i++) assert.equal((await call('/m/api/login', { method: 'POST', body: { pin: '0000' } })).status, 401);
  const blocked = await call('/m/api/login', { method: 'POST', body: { pin: '2468' } });
  assert.equal(blocked.status, 429);
  tick(5 * 60000 + 1);
  const ok = await call('/m/api/login', { method: 'POST', body: { pin: '2468', device: 'iPhone · Safari' } });
  assert.equal(ok.status, 200);
  const me = await call('/m/api/me', { token: ok.data.token });
  assert.equal(me.status, 200);
  assert.deepEqual(me.data.accounts, [{ id: 't1', name: 'GoatFunded' }]);
  // trocar o PIN desconecta
  m.setPin('1357');
  assert.equal((await call('/m/api/me', { token: ok.data.token })).status, 401);
  c.srv.closeAllConnections(); c.srv.close();
});

test('rotas: só a lista liberada passa; parâmetros filtrados; nada de rotas do PC', async () => {
  const { c, m, call } = await setup();
  m.setPin('2468');
  const { token } = (await call('/m/api/login', { method: 'POST', body: { pin: '2468' } })).data;
  const t = await call('/m/api/a/t1/tick?symbol=XAUUSD&evil=1', { token });
  assert.equal(t.status, 200);
  assert.deepEqual(t.data.q, ['symbol']);
  assert.equal((await call('/m/api/a/t1/terminals/release', { token, method: 'POST' })).status, 404);
  assert.equal((await call('/m/api/a/nao-existe/positions', { token })).status, 404);
  assert.equal((await call('/m/api/a/t1/bridge/entry', { token })).status, 404); // GET não envia ordem
  // arquivos fora da pasta do app não saem
  assert.equal((await call('/../segredo.json')).status, 404);
  assert.equal((await call('/%2e%2e/segredo.json')).status, 404);
  assert.equal((await call('/')).status, 200);
  c.srv.closeAllConnections(); c.srv.close();
});

test('ordens: passam para a BoletaRisco; desligadas no PC, o celular só acompanha', async () => {
  const { c, m, call } = await setup();
  m.setPin('2468');
  const { token } = (await call('/m/api/login', { method: 'POST', body: { pin: '2468' } })).data;
  const body = { symbol: 'XAUUSD', order_type: 'BUY', risk: 50, risk_unit: 'USD', stop: 3628.55, target: 100 };
  const r = await call('/m/api/a/t1/bridge/entry', { token, method: 'POST', body });
  assert.equal(r.status, 200);
  assert.equal(r.data.ticket, 777);
  assert.deepEqual(c.st.posted[0], { path: '/api/bridge/entry', body });
  m.update({ allowTrading: false });
  assert.equal((await call('/m/api/a/t1/bridge/action', { token, method: 'POST', body: { symbol: 'XAUUSD', action: 'CLOSE' } })).status, 403);
  assert.equal(c.st.posted.length, 1);
  c.srv.closeAllConnections(); c.srv.close();
});

test('avisos: abriu, zero a zero, parcial, +1R, fechou no alvo, pendente; Telegram recebe', async () => {
  const { c, m, call, telegram } = await setup();
  m.telegramSave('123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
  m.setPin('2468');
  const { token } = (await call('/m/api/login', { method: 'POST', body: { pin: '2468' } })).data;
  await m.pollAll(); // primeira leitura: só registra
  const pos = { ticket: 11, symbol: 'XAUUSD', type: 'BUY', volume: 0.08, price_open: 3634.8, price_current: 3635, profit: 1.6, sl: 3628.55, tp: 3647.3 };
  c.st.positions = [pos]; await m.pollAll();
  c.st.positions = [{ ...pos, price_current: 3641.2, profit: 51.2 }]; await m.pollAll(); // +1R
  c.st.positions = [{ ...pos, price_current: 3641.2, profit: 51.2, sl: 3634.8 }]; await m.pollAll(); // zero a zero
  c.st.positions = [{ ...pos, volume: 0.04, price_current: 3642, profit: 28.8, sl: 3634.8 }]; await m.pollAll(); // parcial
  c.st.history = [{ position: 11, net: 50, close_price: 3647.3, r_multiple: 2 }];
  c.st.positions = []; await m.pollAll(); // fechou no alvo
  c.st.orders = [{ ticket: 21, symbol: 'EURUSD', type: 2, volume_current: 0.5, price_open: 1.08, sl: 1.07, tp: 1.1 }]; await m.pollAll();
  c.st.orders = []; await m.pollAll();
  const ev = (await call('/m/api/events?after=0', { token })).data.events;
  const titles = ev.map((e) => e.title);
  assert.deepEqual(titles, ['Compra aberta · XAUUSD', '+1R · XAUUSD', 'Stop no zero a zero · XAUUSD', 'Parcial · XAUUSD', 'Alvo atingido · XAUUSD', 'Ordem pendente · EURUSD', 'Ordem cancelada · EURUSD']);
  assert.match(ev[4].body, /\+US\$ 50,00 \(\+2,00R\)/);
  assert.equal(telegram.length, 0); // chat ainda não ligado
  c.srv.closeAllConnections(); c.srv.close();
});

test('perda diária da mesa: avisa em 50% e 80%, uma vez por dia', async () => {
  const { c, m, call } = await setup();
  m.setPin('2468');
  const { token } = (await call('/m/api/login', { method: 'POST', body: { pin: '2468' } })).data;
  m.sync({ guard: { enabled: true }, props: { '5012345@Demo-Server': { enabled: true, size: 100000, program: { name: '2 fases — fase 1', dailyLossPct: 5 } } } });
  await m.pollAll();
  c.st.account.equity = 97400; await m.pollAll(); // 52%
  c.st.account.equity = 97300; await m.pollAll(); // ainda 54%: não repete
  for (let i = 0; i < 11; i++) await m.pollAll(); // o diário roda a cada 12 voltas
  c.st.account.equity = 95900; for (let i = 0; i < 12; i++) await m.pollAll(); // 82%
  const ev = (await call('/m/api/events?after=0', { token })).data.events.filter((e) => e.kind === 'daily');
  assert.equal(ev.length, 2);
  assert.match(ev[0].title, /5\d%/); assert.match(ev[1].title, /8\d%/);
  assert.equal((await call('/m/api/me', { token })).data.guard.enabled, true);
  c.srv.closeAllConnections(); c.srv.close();
});

test('Telegram: com o chat ligado, cada aviso vira mensagem (sem HTML injetado)', async () => {
  const { c, m, telegram, dataDir } = await setup();
  m.telegramSave('123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
  const cfg = JSON.parse(fs.readFileSync(path.join(dataDir, 'mobile.json'), 'utf8'));
  assert.ok(!JSON.stringify(cfg).includes('AAAAAAAAAAAAAAAA')); // código guardado criptografado/codificado
  cfg.telegram.chatId = 42; fs.writeFileSync(path.join(dataDir, 'mobile.json'), JSON.stringify(cfg));
  const m2 = createMobile({ dataDir, webRoot: dataDir, mainApi: c.base, port: 0, fetchImpl: async (url, init) => { telegram.push({ url: String(url), body: JSON.parse(init.body) }); return new Response('{"ok":true,"result":{}}'); } });
  m2.emit('closed', 'Conta <b>', 'Alvo <script>', 'fechou');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(telegram.length, 1);
  assert.match(telegram[0].url, /bot123456789:A+\/sendMessage$/);
  assert.equal(telegram[0].body.chat_id, 42);
  assert.ok(telegram[0].body.text.includes('Alvo &lt;script&gt;'));
  assert.ok(telegram[0].body.text.includes('Conta &lt;b&gt;'));
  c.srv.closeAllConnections(); c.srv.close();
});
