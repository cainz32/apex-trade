'use strict';
/**
 * Trava do dia (roda no Apex do PC, vale para todas as contas, para a tela do PC e para o celular).
 *  - Antes de operar: você define o risco do dia (perda máxima em US$) e, se quiser, a meta de lucro.
 *    Sem plano para hoje, nenhuma entrada sai.
 *  - Durante o dia: só dá para apertar (diminuir) o risco e a meta, nunca afrouxar.
 *  - Cada entrada é conferida: o risco dela + o que as posições abertas perdem nos stops não pode
 *    passar do que sobra no dia.
 *  - Bateu a perda ou a meta (patrimônio − saldo do início do dia): fecha tudo da conta e trava até
 *    o dia seguinte da corretora. Travada, qualquer posição ou pendente que aparecer é fechada.
 *  - Zerar tudo: fecha as posições e cancela as pendentes de todas as contas.
 * Não depende do Electron (testável com o Node).
 */
const fs = require('node:fs');
const path = require('node:path');

const money = (v) => `${v >= 0 ? '+' : '−'}US$ ${Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const usd = (v) => `US$ ${Math.round(v).toLocaleString('pt-BR')}`;
const isBuy = (t) => /BUY/i.test(String(t)) || t === 0;

function createKeeper(opts) {
  const { dataDir, mainApi = 'http://127.0.0.1:8765', fetchImpl = globalThis.fetch, now = () => Date.now(), log = () => {}, onEvent = () => {}, onChange = () => {} } = opts;
  const file = path.join(dataDir, 'trava-do-dia.json');
  // settings.requirePlan: sem plano, nenhuma ordem sai (Apex 2.0: opcional, desligado por padrão).
  let db = { plans: {}, last: {}, settings: { requirePlan: false } };
  try { const raw = JSON.parse(fs.readFileSync(file, 'utf8')); db = { plans: raw.plans ?? {}, last: raw.last ?? {}, settings: { requirePlan: Boolean(raw.settings?.requirePlan) } }; } catch { /* primeiro uso */ }
  const save = () => { try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(db, null, 2)); } catch (e) { log(`trava: ${e.message}`); } };

  async function getJson(url, ms = 5000, init) {
    const r = await fetchImpl(url, { ...(init ?? {}), signal: AbortSignal.timeout(ms) });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof body.detail === 'string' ? body.detail : `HTTP ${r.status}`);
    return body;
  }

  // ---------- contas ----------
  let accCache = { at: 0, list: [] };
  async function accounts() {
    if (now() - accCache.at < 5000 && accCache.list.length) return accCache.list;
    let list = [];
    try {
      const body = await getJson(`${mainApi}/api/terminals`, 3000);
      const main = new URL(mainApi);
      list = (body?.terminals ?? []).flatMap((t) => {
        const isMain = Boolean(t.active);
        const p = isMain ? Number(main.port || 80) : t.port;
        if (!p || (!isMain && !t.connector)) return [];
        return [{ id: String(t.id), name: String(t.name ?? t.id), base: `http://127.0.0.1:${p}` }];
      });
    } catch { /* conector principal fora do ar */ }
    if (!list.length) list = [{ id: 'main', name: 'MT5', base: mainApi }];
    accCache = { at: now(), list };
    return list;
  }

  // ---------- estado ao vivo por conta ----------
  const live = new Map(); // id → { name, base, connected, day, sod, sodAt, offsetAt, equity, balance, positions, orders, at }
  async function refresh(acc) {
    let s = live.get(acc.id);
    if (!s) { s = { positions: [], orders: [], day: null, sod: null, sodAt: 0, offset: null, offsetAt: 0 }; live.set(acc.id, s); }
    s.name = acc.name; s.base = acc.base;
    try {
      const [p, o, a] = await Promise.all([getJson(`${acc.base}/api/mt5/positions`, 4000), getJson(`${acc.base}/api/mt5/orders`, 4000), getJson(`${acc.base}/api/mt5/account`, 4000)]);
      s.positions = p.positions ?? []; s.orders = o.orders ?? []; s.equity = Number(a.equity); s.balance = Number(a.balance); s.login = a.login; s.connected = true; s.at = now();
    } catch { s.connected = false; return s; }
    if (s.offset === null || now() - s.offsetAt > 300000) {
      try { s.offset = Number((await getJson(`${acc.base}/api/mt5/server-time`, 4000)).offset_seconds) || 0; s.offsetAt = now(); } catch { /* tenta depois */ }
    }
    const day = s.offset === null ? null : Math.floor((now() / 1000 + s.offset) / 86400);
    if (day !== s.day || s.sod === null || now() - s.sodAt > 60000) {
      try {
        const st = await getJson(`${acc.base}/api/mt5/account-stats`, 15000);
        if (typeof st.start_of_day_balance === 'number') { s.sod = st.start_of_day_balance; s.sodAt = now(); }
        if (typeof st.today_server_day === 'number') s.day = st.today_server_day; else s.day = day;
      } catch { s.day = day; }
    }
    return s;
  }

  // ---------- plano ----------
  function planOf(id, s) {
    const p = db.plans[id];
    return p && s && s.day !== null && p.day === s.day ? p : null;
  }
  function netOf(s) { return s && Number.isFinite(s.equity) && s.sod !== null ? s.equity - s.sod : null; }
  /** Quanto as posições abertas perderiam se todos os stops forem atingidos (a partir do fechado do dia). */
  function worstNet(s) {
    const net = netOf(s); if (net === null) return null;
    const floating = s.positions.reduce((a, p) => a + (Number(p.profit) || 0), 0);
    let atStops = 0;
    for (const p of s.positions) {
      const dir = isBuy(p.type) ? 1 : -1; const move = p.price_current - p.price_open;
      if (p.sl > 0 && Math.abs(move) > 1e-12) { const perUnit = Math.abs(p.profit / move); atStops += (p.sl - p.price_open) * dir * perUnit; }
      else atStops += Math.min(0, Number(p.profit) || 0); // sem stop: conta o que já está perdendo
    }
    return net - floating + atStops;
  }
  function view(acc) {
    const s = live.get(acc.id); const p = planOf(acc.id, s); const net = netOf(s);
    const status = !s?.connected ? 'offline' : s.day === null ? 'loading' : !p ? 'none' : p.lockedAt ? 'locked' : 'active';
    const worst = p ? worstNet(s) : null;
    return {
      id: acc.id, name: acc.name, base: acc.base, status, day: s?.day ?? null, required: db.settings.requirePlan,
      plan: p ? { loss: p.loss, target: p.target, setAt: p.setAt, lockedAt: p.lockedAt ?? null, reason: p.reason ?? null, lockNet: p.lockNet ?? null } : null,
      suggestion: db.last[acc.id] ?? null,
      net, equity: s?.equity ?? null, balance: s?.balance ?? null,
      room: p && worst !== null ? Math.max(0, p.loss + worst) : null,
      positions: s?.positions?.length ?? 0, orders: s?.orders?.length ?? 0,
    };
  }
  async function state() { const list = await accounts(); return list.map(view); }

  function setPlan(id, input) {
    const loss = Math.round(Number(input?.loss) * 100) / 100;
    const target = Math.max(0, Math.round(Number(input?.target || 0) * 100) / 100);
    if (!(loss >= 1)) throw new Error('Defina a perda máxima do dia (em US$).');
    const s = live.get(id);
    if (!s || s.day === null) throw new Error('Ainda lendo a conta no MT5. Tente de novo em alguns segundos.');
    const cur = planOf(id, s);
    if (cur?.lockedAt) throw new Error('Esta conta está travada até amanhã.');
    if (cur) {
      if (loss > cur.loss) throw new Error(`Hoje você já definiu ${usd(cur.loss)}. Dá para diminuir, não aumentar. Amanhã você escolhe de novo.`);
      if (cur.target > 0 && (target === 0 || target > cur.target)) throw new Error(`A meta de hoje é ${usd(cur.target)}. Dá para diminuir, não aumentar nem tirar.`);
    }
    db.plans[id] = { day: s.day, loss, target, setAt: cur?.setAt ?? now(), changedAt: now(), warned: cur?.warned ?? false };
    db.last[id] = { loss, target };
    save(); onChange();
    if (!cur) onEvent({ kind: 'plan', account: s.name, title: 'Plano do dia definido', body: `Perda máxima ${usd(loss)}${target ? ` · meta ${usd(target)}` : ' · sem meta'}` });
    return view({ id, name: s.name, base: s.base });
  }

  /** A entrada pode sair? (risco em US$ desta entrada; null = sem como medir, por exemplo lote fixo sem stop) */
  async function check(base, riskIn, unit = 'USD') {
    const list = await accounts();
    const acc = list.find((a) => a.base === base) ?? list.find((a) => base && new URL(a.base).port === new URL(base).port);
    if (!acc) return { ok: true };
    let s = live.get(acc.id);
    if (!s || now() - (s.at ?? 0) > 5000) s = await refresh(acc);
    const v = view(acc);
    const risk = typeof riskIn === 'number' && riskIn > 0 ? (unit === 'PCT' ? (Number.isFinite(s?.balance) ? s.balance * riskIn / 100 : null) : riskIn) : null;
    if (v.status === 'none') return db.settings.requirePlan ? { ok: false, reason: 'Defina o risco do dia antes de operar: Plano do dia, no topo do Apex.' } : { ok: true };
    if (v.status === 'locked') return { ok: false, reason: v.plan.reason === 'target' ? `Meta do dia batida (${money(v.plan.lockNet ?? 0)}). Conta travada até amanhã: proteja o lucro.` : `Perda do dia atingida (${money(v.plan.lockNet ?? 0)}). Conta travada até amanhã.` };
    if (v.status !== 'active') return { ok: true };
    if (typeof risk === 'number' && risk > 0 && v.room !== null && risk > v.room + 0.5) {
      return { ok: false, reason: `Essa entrada arrisca ${usd(risk)}, mas sobram ${usd(v.room)} do seu risco do dia (contando os stops das posições abertas). Diminua o risco.` };
    }
    return { ok: true, room: v.room };
  }

  // ---------- fechar ----------
  async function flatten(acc, s) {
    s = s ?? live.get(acc.id) ?? await refresh(acc);
    const out = [];
    const bySymbol = new Map();
    for (const p of s.positions) bySymbol.set(p.symbol, { ...(bySymbol.get(p.symbol) ?? {}), pos: true });
    for (const o of s.orders) bySymbol.set(o.symbol, { ...(bySymbol.get(o.symbol) ?? {}), ord: true });
    for (const [symbol, k] of bySymbol) {
      for (const action of [k.pos ? 'CLOSE' : null, k.ord ? 'CANCEL' : null].filter(Boolean)) {
        try {
          const r = await getJson(`${acc.base}/api/bridge/action`, 15000, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ symbol, action }) });
          out.push({ account: acc.name, symbol, action, ok: Boolean(r.ok), message: String(r.message ?? '') });
        } catch (e) { out.push({ account: acc.name, symbol, action, ok: false, message: e.message }); }
      }
    }
    return out;
  }
  async function flattenAll(reason = 'manual') {
    const list = await accounts();
    const all = [];
    for (const acc of list) { const s = await refresh(acc); if (s.connected) all.push(...await flatten(acc, s)); }
    if (reason === 'manual') onEvent({ kind: 'closed', account: '', title: 'Zerar tudo', body: all.length ? `${all.filter((r) => r.ok).length} de ${all.length} pedidos fechados (${[...new Set(all.map((r) => r.account))].join(', ')}).` : 'Nada aberto nas contas.' });
    setTimeout(() => { void tick(); }, 1500);
    return all;
  }

  // ---------- vigia ----------
  const lastSweep = new Map();
  async function enforce(acc, s) {
    const p = planOf(acc.id, s); const net = netOf(s);
    if (!p || net === null) return;
    if (!p.lockedAt) {
      const reason = net <= -p.loss ? 'loss' : p.target > 0 && net >= p.target ? 'target' : null;
      if (!reason) {
        if (!p.warned && net <= -0.7 * p.loss) { p.warned = true; save(); onEvent({ kind: 'daily', account: acc.name, title: `Atenção: ${Math.round((-net / p.loss) * 100)}% do risco do dia`, body: `Você está ${money(net)} hoje. Sobram ${usd(p.loss + net)} até a conta travar.` }); }
        return;
      }
      p.lockedAt = now(); p.reason = reason; p.lockNet = Math.round(net * 100) / 100; save(); onChange();
      onEvent({ kind: 'daily', account: acc.name, title: reason === 'loss' ? 'Conta travada: perda do dia atingida' : 'Conta travada: meta do dia batida', body: `${money(net)} hoje. Fechando tudo e travando até amanhã.` });
    }
    if ((s.positions.length || s.orders.length) && now() - (lastSweep.get(acc.id) ?? 0) > 5000) {
      lastSweep.set(acc.id, now());
      const res = await flatten(acc, s);
      log(`trava ${acc.name}: fechando ${res.map((r) => `${r.symbol}/${r.action}=${r.ok}`).join(' ')}`);
      const failed = res.filter((r) => !r.ok);
      if (failed.length) onEvent({ kind: 'daily', account: acc.name, title: 'Não consegui fechar tudo', body: `${failed.map((r) => `${r.symbol}: ${r.message}`).join(' · ')}. Feche no MT5 (a BoletaRisco precisa estar no gráfico do ativo).` });
    }
  }
  let timer = null; let busy = false;
  async function tick() {
    if (busy) return; busy = true;
    try {
      const list = await accounts();
      for (const acc of list) { const s = await refresh(acc); if (s.connected) await enforce(acc, s); }
      onChange();
    } catch (e) { log(`trava: ${e.message}`); } finally { busy = false; }
  }
  function start(ms = 2000) { if (timer) return; const loop = async () => { await tick(); timer = setTimeout(loop, ms); }; timer = setTimeout(loop, 300); }
  function stop() { clearTimeout(timer); timer = null; }

  const settings = () => ({ ...db.settings });
  function setSettings(patch) {
    if (typeof patch?.requirePlan === 'boolean') db.settings.requirePlan = patch.requirePlan;
    save(); onChange();
    return settings();
  }
  return { start, stop, tick, state, setPlan, check, flattenAll, accounts, settings, setSettings, _live: live };
}

module.exports = { createKeeper };
