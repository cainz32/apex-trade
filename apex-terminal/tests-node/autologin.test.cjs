'use strict';
// Login automático por MT5 (node --test tests-node/autologin.test.cjs).
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAutoLogin } = require('../electron/autologin.cjs');

function connector(start) {
  const st = { ...start, logins: [] };
  const srv = http.createServer((req, res) => {
    const json = (o, c = 200) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url === '/api/mt5/status') return json({ connected: st.connected, masked_login: st.login ? `••••${String(st.login).slice(-4)}` : null, server: st.server });
    if (req.url === '/api/mt5/login') {
      let b = ''; req.on('data', (c) => { b += c; });
      req.on('end', () => {
        const body = JSON.parse(b); st.logins.push(body);
        if (st.badPassword && body.password !== st.goodPassword) return json({ detail: 'Senha recusada.' }, 409);
        st.connected = true; st.login = body.login; st.server = body.server; return json({ ok: true });
      });
      return undefined;
    }
    return json({}, 404);
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ st, srv, port: srv.address().port })));
}

async function setup(goatStart, oandaStart) {
  const goat = await connector(goatStart);
  const oanda = await connector(oandaStart);
  // o principal (OANDA) também responde a lista de terminais
  const listSrv = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ terminals: [{ id: 'oanda', name: 'OANDA', active: true }, { id: 'goat', name: 'Goat', port: goat.port, connector: true }] }));
  });
  await new Promise((r) => listSrv.listen(0, '127.0.0.1', r));
  let clock = 1_000_000;
  const mainApi = `http://127.0.0.1:${oanda.port}`;
  const fetchImpl = (url, init) => fetch(String(url).replace(`${mainApi}/api/terminals`, `http://127.0.0.1:${listSrv.address().port}/`), init);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'entrar-'));
  const pw = { '2002@Goat-Server': 'segredo', '1001@OANDA-Demo': 'demo123' };
  const a = createAutoLogin({ dataDir, mainApi, fetchImpl, now: () => clock, password: (l, s) => pw[`${l}@${s}`] ?? null });
  const close = () => { for (const s of [goat.srv, oanda.srv, listSrv]) { s.closeAllConnections(); s.close(); } };
  return { a, goat, oanda, close, dataDir, tick: (ms) => { clock += ms; } };
}

test('MT5 aberto deslogado: entra sozinho com a senha guardada; já na conta, não mexe', async () => {
  const { a, goat, oanda, close } = await setup({ connected: false }, { connected: true, login: 1001, server: 'OANDA-Demo' });
  a.set('goat', 2002, 'Goat-Server');
  a.set('oanda', 1001, 'OANDA-Demo');
  await a.tick();
  assert.deepEqual(goat.st.logins, [{ login: 2002, server: 'Goat-Server', password: 'segredo' }]);
  assert.equal(oanda.st.logins.length, 0); // já estava na conta
  assert.equal(goat.st.connected, true);
  await a.tick();
  assert.equal(goat.st.logins.length, 1); // não repete
  close();
});

test('MT5 em outra conta: volta para a conta ligada', async () => {
  const { a, goat, close } = await setup({ connected: true, login: 7777, server: 'Goat-Server' }, { connected: true, login: 1001, server: 'OANDA-Demo' });
  a.set('goat', 2002, 'Goat-Server');
  const r = await a.loginNow('goat');
  assert.equal(r.ok, true);
  assert.equal(goat.st.login, 2002);
  close();
});

test('senha errada: não fica batendo na corretora (espera 3 min)', async () => {
  const { a, goat, close, tick } = await setup({ connected: false, badPassword: true, goodPassword: 'outra' }, { connected: true, login: 1001, server: 'OANDA-Demo' });
  a.set('goat', 2002, 'Goat-Server');
  await a.tick(); await a.tick();
  assert.equal(goat.st.logins.length, 1);
  assert.match(a.list().goat.last.message, /Senha recusada/);
  tick(181000); await a.tick();
  assert.equal(goat.st.logins.length, 2);
  close();
});

test('lista guarda só login e servidor (nunca a senha) e sobrevive a reinício', async () => {
  const { a, close, dataDir } = await setup({ connected: false }, { connected: true, login: 1001, server: 'OANDA-Demo' });
  a.set('goat', 2002, 'Goat-Server');
  const raw = fs.readFileSync(path.join(dataDir, 'mt5-entrar.json'), 'utf8');
  assert.ok(!/segredo/.test(raw));
  const b = createAutoLogin({ dataDir });
  assert.deepEqual(b.list().goat, { login: 2002, server: 'Goat-Server', last: null });
  assert.throws(() => a.set('goat', 0, 'x'), /obrigatórios/);
  close();
});
