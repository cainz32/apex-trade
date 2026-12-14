'use strict';
// Login automático por MT5 (Apex 2.0): cada MT5 da lista tem a SUA conta (login + servidor; a senha fica
// criptografada em contas.json pelo main.cjs). O Apex confere de tempos em tempos e, se um MT5 abriu
// deslogado ou em outra conta, entra sozinho. Assim você nunca precisa abrir o MT5 para logar.
const fs = require('node:fs');
const path = require('node:path');

function createAutoLogin(opts) {
  const { dataDir, mainApi = 'http://127.0.0.1:8765', fetchImpl = globalThis.fetch, now = () => Date.now(), log = () => {}, password = () => null } = opts;
  const file = path.join(dataDir, 'mt5-entrar.json');
  let map = {};
  try { const raw = JSON.parse(fs.readFileSync(file, 'utf8')); if (raw && typeof raw === 'object') map = raw; } catch { /* primeiro uso */ }
  const save = () => { try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(map, null, 2)); } catch (e) { log(`autologin: ${e.message}`); } };
  const last = new Map(); // id → { at, ok, message }
  let timer = null; let first = null; let running = false;

  async function getJson(url, ms = 5000, init) {
    const r = await fetchImpl(url, { ...(init ?? {}), signal: AbortSignal.timeout(ms) });
    const body = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, body };
  }
  async function terminals() {
    try { const r = await getJson(`${mainApi}/api/terminals`, 5000); return r.ok ? (r.body?.terminals ?? []) : []; } catch { return []; }
  }
  const baseOf = (t) => (t.active ? mainApi : t.port ? `http://127.0.0.1:${t.port}` : null);
  const same = (st, bind) => {
    const tail = String(bind.login).slice(-4);
    const loginOk = typeof st?.masked_login === 'string' && st.masked_login.endsWith(tail);
    const serverOk = !st?.server || String(st.server).toLowerCase() === String(bind.server).toLowerCase();
    return Boolean(st?.connected) && loginOk && serverOk;
  };

  /** Entra na conta deste MT5 agora (force: mesmo se já parecer estar nela). */
  async function loginNow(id, force = false) {
    const bind = map[id];
    if (!bind) return { ok: false, message: 'Nenhuma conta ligada a este MT5.' };
    const t = (await terminals()).find((x) => x.id === id);
    if (!t) return { ok: false, message: 'Este MT5 não está mais na lista do Apex.' };
    const base = baseOf(t);
    if (!base || (!t.active && !t.connector)) return { ok: false, message: 'O MT5 ainda está abrindo. O Apex tenta de novo sozinho.' };
    try {
      const st = await getJson(`${base}/api/mt5/status`, 5000);
      if (!force && st.ok && same(st.body, bind)) return { ok: true, already: true, message: 'Já está na conta.' };
    } catch { /* ocupado: tenta o login mesmo assim */ }
    const pwd = password(bind.login, bind.server);
    try {
      const r = await getJson(`${base}/api/mt5/login`, 30000, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: bind.login, server: bind.server, password: pwd || null }) });
      if (!r.ok) return { ok: false, message: typeof r.body?.detail === 'string' ? r.body.detail : `O MT5 recusou o login (${r.status}).` };
      log(`autologin: ${t.name} entrou em ${bind.server} ••••${String(bind.login).slice(-4)}`);
      return { ok: true, message: `Entrou na conta ${bind.server} ••••${String(bind.login).slice(-4)}.` };
    } catch (e) { return { ok: false, message: `O MT5 não respondeu (${e.message}).` }; }
  }

  /** Confere todos os MT5 com conta ligada. Depois de uma falha, espera 3 min antes de tentar de novo
   *  (senha errada não fica batendo na corretora). */
  async function tick() {
    if (running) return; running = true;
    try {
      for (const id of Object.keys(map)) {
        const prev = last.get(id);
        if (prev && !prev.ok && now() - prev.at < 180000) continue;
        const r = await loginNow(id);
        last.set(id, { at: now(), ok: r.ok, message: r.message });
      }
    } finally { running = false; }
  }

  return {
    list: () => Object.fromEntries(Object.entries(map).map(([id, b]) => [id, { login: b.login, server: b.server, last: last.get(id) ?? null }])),
    set(id, login, server) {
      const n = Number(login); const s = String(server || '').trim();
      if (!id || !Number.isInteger(n) || n <= 0 || !s) throw new Error('Login e servidor são obrigatórios.');
      map[id] = { login: n, server: s }; last.delete(id); save();
      return map[id];
    },
    remove(id) { delete map[id]; last.delete(id); save(); },
    loginNow,
    tick,
    start() { if (timer) return; first = setTimeout(() => void tick(), 12000); timer = setInterval(() => void tick(), 45000); },
    stop() { clearTimeout(first); clearInterval(timer); timer = null; },
  };
}

module.exports = { createAutoLogin };
