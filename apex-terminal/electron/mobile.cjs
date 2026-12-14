'use strict';
/**
 * Apex no celular: um porteiro (servidor HTTP só em 127.0.0.1) que
 *  - entrega o Apex Móvel (app web para Android e iPhone, salvo na tela inicial);
 *  - só deixa passar quem digitou o PIN (sessão por aparelho, pode desconectar no PC);
 *  - repassa ao conector do MT5 apenas uma lista fechada de rotas (posições, preço, gráfico,
 *    e as ordens da BoletaRisco: entrada, zero a zero, parcial, mover stop/alvo, fechar);
 *  - acompanha as operações e manda avisos no próprio app (Web Push) e no Telegram.
 * O celular chega aqui pela rede privada do Tailscale ("tailscale serve" publica em HTTPS só para os
 * seus aparelhos). Nada fica aberto para a internet. Não depende do Electron (testável com o Node).
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const net = require('node:net');

const EVENT_KINDS = ['opened', 'closed', 'stop', 'partial', 'pending', 'r1', 'daily'];
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.map': 'application/json',
};
// Rotas de leitura liberadas (nome no celular → rota do conector) e os parâmetros aceitos.
const GET_MAP = {
  status: '/api/mt5/status', account: '/api/mt5/account', 'account-stats': '/api/mt5/account-stats',
  positions: '/api/mt5/positions', orders: '/api/mt5/orders', tick: '/api/mt5/tick', quotes: '/api/mt5/quotes',
  rates: '/api/mt5/rates', 'symbol-spec': '/api/mt5/symbol-spec', 'server-time': '/api/mt5/server-time',
  history: '/api/mt5/history', 'bridge-status': '/api/bridge/status',
};
const QUERY_KEYS = new Set(['symbol', 'symbols', 'timeframe', 'count', 'before', 'days']);
// Apex online (navegador de qualquer PC): a tela completa do Apex, SÓ ANÁLISE. Só leitura (GET) destas rotas,
// em qualquer conector do Apex (8765 principal, 8766+ das outras contas). Ordens nunca passam.
const WEB_GET = new Set(['/api/health', '/api/mt5/status', '/api/mt5/symbol-spec', '/api/mt5/server-time', '/api/mt5/account',
  '/api/mt5/account-stats', '/api/mt5/symbols', '/api/mt5/rates', '/api/mt5/tick', '/api/mt5/quotes', '/api/mt5/positions',
  '/api/mt5/history', '/api/mt5/orders', '/api/mt5/excursion', '/api/mt5/ea-status', '/api/mt5/trading-capabilities',
  '/api/calendar', '/api/terminals', '/api/bridge/status', '/api/direct/settings']);
const WEB_WS = /^\/ws\/(?:account|market\/[^/]{1,40})$/;
const webPort = (v) => { const n = Number(v); return Number.isInteger(n) && n >= 8765 && n <= 8785 ? n : null; };
// Na tela do PC servida no navegador: troca http://127.0.0.1:PORTA pelo porteiro e bloqueia o que não for leitura.
const REMOTE_JS = `(()=>{const RX=/^(?:https?|wss?):\\/\\/(?:127\\.0\\.0\\.1|localhost):(\\d+)(\\/.*)?$/;
const map=(u)=>{u=String(u);const m=RX.exec(u);if(m)return{port:m[1],path:m[2]||'/'};if(/^\\/(?:api|ws)\\//.test(u))return{port:'8765',path:u};return null;};
window.__APEX_REMOTE__={analysisOnly:true};
const of=window.fetch.bind(window);
window.fetch=(input,init)=>{const url=typeof input==='string'?input:input instanceof URL?input.href:input.url;const m=map(url);
if(!m)return of(input,init);const method=String((init&&init.method)||(input instanceof Request?input.method:'GET')).toUpperCase();
if(method!=='GET'&&method!=='HEAD')return Promise.resolve(new Response(JSON.stringify({detail:'Apex online: só análise. Ordens só no Apex do PC.'}),{status:403,headers:{'Content-Type':'application/json'}}));
return of('/web/p/'+m.port+m.path,{...(init||{}),credentials:'same-origin'});};
const OW=window.WebSocket;window.WebSocket=class extends OW{constructor(u,p){const m=map(u);super(m?(location.protocol==='https:'?'wss://':'ws://')+location.host+'/web/p/'+m.port+m.path:u,p);}};})();`;
const LOGIN_HTML = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Apex online</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0e14;color:#e6e9ef;font:15px/1.5 system-ui,Segoe UI,sans-serif}
form{width:min(340px,90vw);background:#121722;border:1px solid #222a38;border-radius:12px;padding:24px}h1{font-size:20px;margin:0 0 4px}p{color:#8a93a6;margin:0 0 16px;font-size:13px}
input{width:100%;box-sizing:border-box;font:600 22px system-ui;letter-spacing:.3em;text-align:center;padding:10px;border-radius:8px;border:1px solid #2b3445;background:#0b0e14;color:#fff}
button{margin-top:12px;width:100%;padding:11px;border:0;border-radius:8px;background:#2962FF;color:#fff;font:600 15px system-ui;cursor:pointer}#msg{color:#F23645;min-height:20px;margin-top:10px;font-size:13px}</style></head>
<body><form id="f"><h1>Apex online</h1><p>Só análise. Digite o PIN do Apex Móvel (Configurações do Apex no PC).</p>
<input id="pin" type="password" inputmode="numeric" autocomplete="current-password" maxlength="8" autofocus aria-label="PIN"><button>Entrar</button><div id="msg"></div></form>
<script src="/web/login.js"></script></body></html>`;
const LOGIN_JS = `document.getElementById('f').addEventListener('submit',async(e)=>{e.preventDefault();const msg=document.getElementById('msg');msg.textContent='';
try{const r=await fetch('/web/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pin:document.getElementById('pin').value,device:navigator.userAgent.includes('Linux')?'Navegador (Linux)':navigator.userAgent.includes('Windows')?'Navegador (Windows)':'Navegador'})});
const j=await r.json().catch(()=>({}));if(r.ok){location.href='/web/';}else msg.textContent=j.detail||'Não deu certo.';}catch{msg.textContent='Sem conexão com o Apex do PC.';}});`;

// Ordens: só pela BoletaRisco (mesmas travas do PC).
const POST_MAP = { entry: '/api/bridge/entry', preview: '/api/bridge/preview', ticket: '/api/bridge/ticket', action: '/api/bridge/action', plan: '/api/order/plan' };

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const esc = (s) => String(s ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const money = (v) => `${v >= 0 ? '+' : '−'}US$ ${Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const px = (v) => (typeof v === 'number' && v > 0 ? String(Number(v.toFixed(6))) : '—');
const isBuy = (type) => /BUY/i.test(String(type)) || type === 0;

function createMobile(opts) {
  const {
    dataDir, webRoot, mainApi = 'http://127.0.0.1:8765', port = 8790,
    encrypt = (s) => `plain:${Buffer.from(s).toString('base64')}`,
    decrypt = (s) => (String(s).startsWith('plain:') ? Buffer.from(String(s).slice(6), 'base64').toString() : ''),
    log = () => {}, fetchImpl = globalThis.fetch, now = () => Date.now(), keeper = null,
  } = opts;
  const file = path.join(dataDir, 'mobile.json');
  const eventsFile = path.join(dataDir, 'mobile-events.json');

  // ---------- configuração ----------
  const DEFAULTS = {
    enabled: false, allowTrading: true, pin: null, sessions: [], url: null,
    telegram: { token: null, chatId: null, offset: 0 },
    events: Object.fromEntries(EVENT_KINDS.map((k) => [k, true])),
    push: { publicKey: null, privateKey: null, subs: [] },
  };
  let cfg = load();
  function load() {
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      return { ...DEFAULTS, ...raw, telegram: { ...DEFAULTS.telegram, ...(raw.telegram ?? {}) }, events: { ...DEFAULTS.events, ...(raw.events ?? {}) }, push: { ...DEFAULTS.push, ...(raw.push ?? {}) }, sessions: Array.isArray(raw.sessions) ? raw.sessions : [] };
    } catch { return JSON.parse(JSON.stringify(DEFAULTS)); }
  }
  function save() {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(cfg, null, 2), 'utf8');
  }
  let synced = { guard: null, props: {} }; // vem da tela do Apex no PC (guarda-costas e regras da mesa)

  // ---------- PIN e sessões ----------
  const fails = { n: 0, until: 0 };
  function setPin(pin) {
    if (!/^\d{4,8}$/.test(String(pin))) throw new Error('O PIN precisa ter de 4 a 8 números.');
    const salt = crypto.randomBytes(16).toString('hex');
    cfg.pin = { salt, hash: crypto.scryptSync(String(pin), salt, 32).toString('hex') };
    cfg.sessions = []; // PIN novo desconecta os aparelhos
    save();
  }
  function checkPin(pin) {
    if (!cfg.pin) return false;
    const a = crypto.scryptSync(String(pin ?? ''), cfg.pin.salt, 32);
    const b = Buffer.from(cfg.pin.hash, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  function login(pin, device) {
    if (now() < fails.until) return { ok: false, status: 429, message: `Muitas tentativas. Tente de novo em ${Math.ceil((fails.until - now()) / 60000)} min.` };
    if (!checkPin(pin)) {
      fails.n += 1;
      if (fails.n >= 5) { fails.until = now() + 5 * 60000; fails.n = 0; }
      return { ok: false, status: 401, message: 'PIN errado.' };
    }
    fails.n = 0;
    const token = crypto.randomBytes(32).toString('base64url');
    const s = { id: crypto.randomBytes(6).toString('hex'), hash: sha(token), name: String(device || 'Celular').slice(0, 60), created: now(), seen: now() };
    cfg.sessions = [...cfg.sessions.filter((x) => now() - x.seen < 30 * 864e5), s].slice(-10);
    save();
    return { ok: true, token, id: s.id };
  }
  function session(req) {
    const m = /^Bearer (.+)$/.exec(String(req.headers.authorization ?? ''));
    if (!m) return null;
    const h = sha(m[1]);
    const s = cfg.sessions.find((x) => x.hash === h && !x.web); // sessão do navegador (só análise) não vale no celular
    if (!s || now() - s.seen > 30 * 864e5) return null;
    if (now() - s.seen > 60000) { s.seen = now(); save(); }
    return s;
  }

  // ---------- contas (um conector por MT5) ----------
  let accCache = { at: 0, list: [] };
  async function getJson(url, ms = 4000, init) {
    const r = await fetchImpl(url, { ...(init ?? {}), signal: AbortSignal.timeout(ms) });
    const text = await r.text();
    let body = null; try { body = JSON.parse(text); } catch { body = { detail: text.slice(0, 200) }; }
    return { status: r.status, body };
  }
  async function accounts() {
    if (now() - accCache.at < 5000 && accCache.list.length) return accCache.list;
    let list = [];
    try {
      const { body } = await getJson(`${mainApi}/api/terminals`, 3000);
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

  // ---------- avisos ----------
  let events = [];
  try { events = JSON.parse(fs.readFileSync(eventsFile, 'utf8')); if (!Array.isArray(events)) events = []; } catch { events = []; }
  let seq = events.reduce((m, e) => Math.max(m, e.id || 0), 0);
  let saveTimer = null;
  function emit(kind, account, title, body, extra = {}) {
    const e = { id: ++seq, at: now(), kind, account, title, body, ...extra };
    events = [...events, e].slice(-200);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(eventsFile, JSON.stringify(events)); } catch { /* disco */ } }, 500);
    if (cfg.events[kind] !== false) { void sendTelegram(e); void sendPush(e); }
    return e;
  }

  async function telegramApi(method, payload, ms = 10000) {
    const token = cfg.telegram.token ? decrypt(cfg.telegram.token) : '';
    if (!token) throw new Error('Robô do Telegram não configurado.');
    const r = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload ?? {}), signal: AbortSignal.timeout(ms) });
    const data = await r.json().catch(() => ({}));
    if (!data.ok) throw new Error(data.description || `Telegram respondeu ${r.status}`);
    return data.result;
  }
  async function sendTelegram(e) {
    if (!cfg.telegram.token || !cfg.telegram.chatId) return;
    try { await telegramApi('sendMessage', { chat_id: cfg.telegram.chatId, text: `<b>${esc(e.title)}</b>\n${esc(e.body)}${e.account ? `\n<i>${esc(e.account)}</i>` : ''}`, parse_mode: 'HTML', disable_web_page_preview: true }); }
    catch (err) { log(`telegram: ${err.message}`); }
  }
  /** Espera o /start no robô (até ~90 s) e guarda o chat. */
  async function telegramConnect(waitMs = 90000) {
    const me = await telegramApi('getMe', {});
    const end = now() + waitMs;
    while (now() < end) {
      const ups = await telegramApi('getUpdates', { offset: cfg.telegram.offset || 0, timeout: 20, allowed_updates: ['message'] }, 30000);
      for (const u of ups) {
        cfg.telegram.offset = u.update_id + 1;
        const msg = u.message;
        if (msg?.chat?.id && /^\/start\b/.test(String(msg.text ?? ''))) {
          cfg.telegram.chatId = msg.chat.id; save();
          await telegramApi('sendMessage', { chat_id: msg.chat.id, text: '<b>Apex ligado ✓</b>\nA partir de agora eu aviso aqui quando uma operação abrir, fechar, mexer no stop, fizer parcial ou chegar perto da perda diária.', parse_mode: 'HTML' });
          return { ok: true, bot: me.username };
        }
      }
      save();
    }
    return { ok: false, bot: me.username, message: `Não recebi o /start. Abra o @${me.username} no Telegram e toque em Começar.` };
  }

  let webpush = null;
  function vapid() {
    if (!webpush) webpush = require('web-push');
    if (!cfg.push.publicKey || !cfg.push.privateKey) {
      const k = webpush.generateVAPIDKeys();
      cfg.push.publicKey = k.publicKey; cfg.push.privateKey = encrypt(k.privateKey); save();
    }
    return { publicKey: cfg.push.publicKey, privateKey: decrypt(cfg.push.privateKey) };
  }
  async function sendPush(e) {
    if (!cfg.push.subs.length) return;
    let keys; try { keys = vapid(); } catch (err) { log(`push: ${err.message}`); return; }
    const subject = cfg.url && /^https:\/\//.test(cfg.url) ? cfg.url : 'https://apex-terminal.app';
    const payload = JSON.stringify({ title: e.title, body: `${e.body}${e.account ? ` · ${e.account}` : ''}`, tag: `apex-${e.kind}-${e.ticket ?? e.id}`, id: e.id });
    const dead = [];
    await Promise.all(cfg.push.subs.map(async (s) => {
      try { await webpush.sendNotification(s.sub, payload, { TTL: 900, urgency: 'high', vapidDetails: { subject, publicKey: keys.publicKey, privateKey: keys.privateKey } }); }
      catch (err) { if (err.statusCode === 404 || err.statusCode === 410) dead.push(s.id); else log(`push: ${err.statusCode ?? ''} ${err.message}`); }
    }));
    if (dead.length) { cfg.push.subs = cfg.push.subs.filter((s) => !dead.includes(s.id)); save(); }
  }

  // ---------- acompanhamento das operações (gera os avisos) ----------
  const watch = new Map(); // conta → { ready, pos: Map, ord: Map, daily: {day, sent:Set} }
  let watchTimer = null; let dailyTick = 0;
  async function pollAccount(acc) {
    let st = watch.get(acc.id);
    if (!st) { st = { ready: false, pos: new Map(), ord: new Map(), daily: { day: null, sent: new Set() } }; watch.set(acc.id, st); }
    let positions; let orders;
    try {
      const [p, o] = await Promise.all([getJson(`${acc.base}/api/mt5/positions`, 3000), getJson(`${acc.base}/api/mt5/orders`, 3000)]);
      if (p.status !== 200 || o.status !== 200) return;
      positions = p.body?.positions ?? []; orders = o.body?.orders ?? [];
    } catch { return; }
    const name = acc.name;
    const nextPos = new Map(); const nextOrd = new Map(orders.map((o) => [o.ticket, o]));
    for (const p of positions) {
      const prev = st.pos.get(p.ticket);
      const cur = { symbol: p.symbol, buy: isBuy(p.type), volume: p.volume, open: p.price_open, sl: p.sl, tp: p.tp, sl0: prev ? prev.sl0 : p.sl, r1: prev ? prev.r1 : false, price: p.price_current, profit: p.profit };
      if (!cur.sl0 && cur.sl) cur.sl0 = cur.sl;
      nextPos.set(p.ticket, cur);
      if (!st.ready) continue;
      const side = cur.buy ? 'Compra' : 'Venda';
      if (!prev) {
        const fromOrder = st.ord.has(p.ticket);
        emit('opened', name, `${fromOrder ? 'Ordem executada' : `${side} aberta`} · ${p.symbol}`, `${side} ${p.volume} lote · entrada ${px(p.price_open)} · stop ${px(p.sl)} · alvo ${px(p.tp)}`, { ticket: p.ticket, symbol: p.symbol });
        continue;
      }
      if (cur.volume < prev.volume - 1e-9) emit('partial', name, `Parcial · ${p.symbol}`, `Fechou ${Number((prev.volume - cur.volume).toFixed(2))} lote, ficou ${cur.volume} · resultado aberto ${money(p.profit)}`, { ticket: p.ticket, symbol: p.symbol });
      if (Math.abs((cur.sl || 0) - (prev.sl || 0)) > 1e-9) {
        const be = cur.sl && Math.abs(cur.sl - cur.open) <= Math.max(1e-9, cur.open * 2e-5);
        emit('stop', name, be ? `Stop no zero a zero · ${p.symbol}` : `Stop movido · ${p.symbol}`, be ? `Stop em ${px(cur.sl)} (entrada). Se voltar, sai sem perda.` : `Stop de ${px(prev.sl)} para ${px(cur.sl)}`, { ticket: p.ticket, symbol: p.symbol });
      }
      if (Math.abs((cur.tp || 0) - (prev.tp || 0)) > 1e-9) emit('stop', name, `Alvo movido · ${p.symbol}`, `Alvo de ${px(prev.tp)} para ${px(cur.tp)}`, { ticket: p.ticket, symbol: p.symbol });
      const risk = cur.sl0 ? Math.abs(cur.open - cur.sl0) : 0;
      if (!cur.r1 && risk > 0) {
        const r = (cur.buy ? p.price_current - cur.open : cur.open - p.price_current) / risk;
        if (r >= 1) { cur.r1 = true; emit('r1', name, `+1R · ${p.symbol}`, `${side} chegou a +1R (${money(p.profit)}). Quer pôr o stop no zero a zero?`, { ticket: p.ticket, symbol: p.symbol }); }
      }
    }
    if (st.ready) {
      for (const [ticket, prev] of st.pos) {
        if (nextPos.has(ticket)) continue;
        const done = await closedTrade(acc, ticket);
        const net = done?.net ?? prev.profit ?? 0;
        const close = done?.close_price ?? prev.price;
        const near = (a, b) => a && b && Math.abs(a - b) <= Math.max(1e-9, b * 3e-5);
        const why = near(close, prev.tp) ? 'Alvo atingido' : near(close, prev.sl) ? (prev.sl && ((prev.buy && prev.sl >= prev.open) || (!prev.buy && prev.sl <= prev.open)) ? 'Saiu no stop protegido' : 'Stop atingido') : 'Posição fechada';
        const r = typeof done?.r_multiple === 'number' ? ` (${done.r_multiple >= 0 ? '+' : '−'}${Math.abs(done.r_multiple).toFixed(2).replace('.', ',')}R)` : '';
        emit('closed', name, `${why} · ${prev.symbol}`, `${prev.buy ? 'Compra' : 'Venda'} fechada em ${px(close)} · ${money(net)}${r}`, { ticket, symbol: prev.symbol, net });
      }
      for (const [ticket, o] of nextOrd) if (!st.ord.has(ticket)) emit('pending', name, `Ordem pendente · ${o.symbol}`, `Preço ${px(o.price_open)} · ${o.volume_current} lote · stop ${px(o.sl)} · alvo ${px(o.tp)}`, { ticket, symbol: o.symbol });
      for (const [ticket, o] of st.ord) if (!nextOrd.has(ticket) && !nextPos.has(ticket)) emit('pending', name, `Ordem cancelada · ${o.symbol}`, `A pendente em ${px(o.price_open)} saiu do MT5.`, { ticket, symbol: o.symbol });
    }
    st.pos = nextPos; st.ord = nextOrd; st.ready = true;
  }
  async function closedTrade(acc, ticket) {
    try {
      const { body } = await getJson(`${acc.base}/api/mt5/history?days=2`, 6000);
      return (body?.trades ?? []).find((t) => t.position === ticket) ?? null;
    } catch { return null; }
  }
  /** Perda diária pelas regras da mesa configuradas no Apex (avisa em 50% e 80% do limite). */
  async function pollDaily(acc) {
    const st = watch.get(acc.id); if (!st?.ready) return;
    try {
      const [a, s] = await Promise.all([getJson(`${acc.base}/api/mt5/account`, 3000), getJson(`${acc.base}/api/mt5/account-stats`, 8000)]);
      const account = a.body; const stats = s.body;
      if (!account?.login || !stats || typeof stats.start_of_day_balance !== 'number') return;
      const pc = synced.props?.[`${account.login}@${account.server}`];
      if (!pc?.enabled || !(pc.program?.dailyLossPct > 0)) return;
      const size = pc.size > 0 ? pc.size : stats.initial_balance || stats.balance;
      const limit = size * pc.program.dailyLossPct / 100;
      const used = Math.max(0, stats.start_of_day_balance - (account.equity ?? stats.equity));
      if (st.daily.day !== stats.today_server_day) st.daily = { day: stats.today_server_day, sent: new Set() };
      const ratio = limit > 0 ? used / limit : 0;
      const level = [0.8, 0.5].find((l) => ratio >= l);
      if (level && !st.daily.sent.has(level)) {
        for (const l of [0.5, 0.8]) if (l <= level) st.daily.sent.add(l);
        emit('daily', acc.name, `Atenção: perda diária em ${Math.round(ratio * 100)}%`, `Já foram US$ ${used.toFixed(0)} de US$ ${limit.toFixed(0)} hoje (${pc.program.name}). Restam US$ ${(limit - used).toFixed(0)}.`);
      }
    } catch { /* tenta no próximo ciclo */ }
  }
  async function pollAll() {
    const list = await accounts();
    await Promise.all(list.map((a) => pollAccount(a)));
    if (++dailyTick % 12 === 1) await Promise.all(list.map((a) => pollDaily(a)));
  }
  function startWatch() {
    if (watchTimer) return;
    const loop = async () => { try { await pollAll(); } catch (err) { log(`watch: ${err.message}`); } watchTimer = setTimeout(loop, 2500); };
    watchTimer = setTimeout(loop, 500);
  }
  function stopWatch() { clearTimeout(watchTimer); watchTimer = null; watch.clear(); }

  // ---------- servidor ----------
  let server = null;
  const send = (res, status, data, headers = {}) => {
    const body = typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data);
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SEC, ...headers });
    res.end(body);
  };
  const SEC = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' };
  const CSP = "default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
  function readBody(req, limit = 16384) {
    return new Promise((resolve, reject) => {
      let size = 0; const chunks = [];
      req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('grande demais')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new Error('JSON inválido')); } });
      req.on('error', reject);
    });
  }
  function serveStatic(res, urlPath) {
    let rel = decodeURIComponent(urlPath.split('?')[0]);
    if (rel === '/' || rel === '' || rel === '/index.html') rel = '/mobile.html';
    const target = path.normalize(path.join(webRoot, rel));
    if (!target.startsWith(path.normalize(webRoot + path.sep)) || !MIME[path.extname(target)]) { send(res, 404, { detail: 'não encontrado' }); return; }
    fs.readFile(target, (err, buf) => {
      if (err) { send(res, 404, { detail: 'não encontrado' }); return; }
      const ext = path.extname(target);
      const cache = rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
      res.writeHead(200, { 'Content-Type': MIME[ext], 'Cache-Control': cache, ...SEC, ...(ext === '.html' ? { 'Content-Security-Policy': CSP } : {}), ...(rel === '/m-sw.js' ? { 'Service-Worker-Allowed': '/' } : {}) });
      res.end(buf);
    });
  }
  async function handle(req, res) {
    const url = new URL(req.url, 'http://apex.local');
    const p = url.pathname;
    if (p === '/web' || p.startsWith('/web/')) { await handleWeb(req, res, url); return; }
    if (!p.startsWith('/m/api/')) { if (req.method === 'GET' || req.method === 'HEAD') serveStatic(res, p); else send(res, 405, { detail: 'método' }); return; }
    if (p === '/m/api/ping') { send(res, 200, { ok: true, pinSet: Boolean(cfg.pin), app: 'apex-mobile' }); return; }
    if (p === '/m/api/login' && req.method === 'POST') {
      const body = await readBody(req).catch(() => ({}));
      const r = login(body.pin, body.device);
      if (!r.ok) { send(res, r.status, { detail: r.message }); return; }
      send(res, 200, { token: r.token }); return;
    }
    const s = session(req);
    if (!s) { send(res, 401, { detail: 'Digite o PIN do Apex.' }); return; }

    if (p === '/m/api/me') { send(res, 200, { allowTrading: cfg.allowTrading, guard: synced.guard, accounts: (await accounts()).map((a) => ({ id: a.id, name: a.name })), device: s.name }); return; }
    if (p === '/m/api/logout' && req.method === 'POST') { cfg.sessions = cfg.sessions.filter((x) => x.id !== s.id); save(); send(res, 200, { ok: true }); return; }
    if (p === '/m/api/events') { const after = Number(url.searchParams.get('after') || 0); send(res, 200, { events: events.filter((e) => e.id > after).slice(-80), last: seq }); return; }
    if (p === '/m/api/push/key') { try { send(res, 200, { key: vapid().publicKey }); } catch (err) { send(res, 500, { detail: err.message }); } return; }
    if (p === '/m/api/push/subscribe' && req.method === 'POST') {
      const body = await readBody(req).catch(() => null);
      const sub = body?.subscription;
      if (!sub?.endpoint || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth) { send(res, 400, { detail: 'Inscrição inválida.' }); return; }
      cfg.push.subs = [...cfg.push.subs.filter((x) => x.sub.endpoint !== sub.endpoint && x.session !== s.id), { id: crypto.randomBytes(6).toString('hex'), session: s.id, name: s.name, sub, at: now() }].slice(-10);
      save(); send(res, 200, { ok: true }); return;
    }
    if (p === '/m/api/push/unsubscribe' && req.method === 'POST') { cfg.push.subs = cfg.push.subs.filter((x) => x.session !== s.id); save(); send(res, 200, { ok: true }); return; }
    if (p === '/m/api/push/test' && req.method === 'POST') { emit('opened', '', 'Teste do Apex', 'Os avisos estão chegando neste celular.'); send(res, 200, { ok: true }); return; }

    // Trava do dia (mesma do PC): ver, definir o plano e Zerar tudo.
    if (p === '/m/api/dayplan' && keeper) {
      if (req.method === 'GET') { send(res, 200, { accounts: await keeper.state() }); return; }
      if (req.method === 'POST') {
        const body = await readBody(req).catch(() => ({}));
        try { send(res, 200, { account: keeper.setPlan(String(body.account ?? ''), body) }); } catch (err) { send(res, 409, { detail: err.message }); }
        return;
      }
    }
    if (p === '/m/api/flatten-all' && req.method === 'POST' && keeper) {
      if (!cfg.allowTrading) { send(res, 403, { detail: 'Ordens pelo celular estão desligadas no Apex do PC.' }); return; }
      log(`celular ${s.name}: ZERAR TUDO`);
      send(res, 200, { results: await keeper.flattenAll('manual') }); return;
    }
    const m = /^\/m\/api\/a\/([^/]+)\/(.+)$/.exec(p);
    if (m) {
      const acc = (await accounts()).find((a) => a.id === decodeURIComponent(m[1]));
      if (!acc) { send(res, 404, { detail: 'Conta não encontrada no Apex.' }); return; }
      const route = m[2];
      try {
        if (req.method === 'GET' && Object.prototype.hasOwnProperty.call(GET_MAP, route)) {
          const q = new URLSearchParams();
          for (const [k, v] of url.searchParams) if (QUERY_KEYS.has(k)) q.set(k, v.slice(0, 2000));
          const r = await getJson(`${acc.base}${GET_MAP[route]}${q.toString() ? `?${q}` : ''}`, route === 'history' || route === 'rates' || route === 'account-stats' ? 20000 : 6000);
          send(res, r.status, r.body); return;
        }
        const post = /^(?:bridge|order)\/(entry|preview|ticket|action|plan)$/.exec(route);
        if (req.method === 'POST' && post) {
          if (!cfg.allowTrading) { send(res, 403, { detail: 'Ordens pelo celular estão desligadas no Apex do PC (Configurações → Apex no celular).' }); return; }
          const body = await readBody(req, 4096);
          if (post[1] === 'entry' && keeper) {
            const v = await keeper.check(acc.base, Number(body?.risk), body?.risk_unit === 'PCT' ? 'PCT' : 'USD');
            if (!v.ok) { send(res, 409, { detail: v.reason }); return; }
          }
          const r = await getJson(`${acc.base}${POST_MAP[post[1]]}`, 15000, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
          log(`celular ${s.name}: ${post[1]} ${body?.symbol ?? ''} ${body?.order_type ?? body?.action ?? ''} → ${r.status}`);
          send(res, r.status, r.body); return;
        }
      } catch (err) { send(res, 502, { detail: `O MT5 não respondeu (${err.message}).` }); return; }
    }
    send(res, 404, { detail: 'Rota não liberada para o celular.' });
  }
  // ---------- Apex online (navegador), só análise ----------
  const cookieToken = (req) => { const m = /(?:^|;\s*)apexweb=([A-Za-z0-9_-]{20,})/.exec(String(req.headers.cookie ?? '')); return m ? m[1] : null; };
  function webSession(req) {
    const token = cookieToken(req);
    if (!token) return null;
    const h = sha(token);
    const s = cfg.sessions.find((x) => x.hash === h && x.web);
    if (!s || now() - s.seen > 30 * 864e5) return null;
    if (now() - s.seen > 60000) { s.seen = now(); save(); }
    return s;
  }
  const isLocalHost = (req) => /^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(String(req.headers.host ?? ''));
  const WEB_CSP = "default-src 'self'; script-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
  function webProxy(req, res, port, target) {
    const up = http.request({ host: '127.0.0.1', port, path: target, method: req.method, headers: { accept: req.headers.accept ?? '*/*' }, timeout: 30000 }, (r) => {
      res.writeHead(r.statusCode ?? 502, { 'Content-Type': r.headers['content-type'] ?? 'application/json', 'Cache-Control': 'no-store', ...SEC });
      r.pipe(res);
    });
    up.on('timeout', () => up.destroy(new Error('tempo esgotado')));
    up.on('error', (err) => { try { send(res, 502, { detail: `O conector do MT5 não respondeu (${err.message}).` }); } catch { /* fechado */ } });
    up.end();
  }
  async function handleWeb(req, res, url) {
    const p = url.pathname;
    if (p === '/web/login') { res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store', ...SEC, 'Content-Security-Policy': WEB_CSP }); res.end(LOGIN_HTML); return; }
    if (p === '/web/login.js') { res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-store', ...SEC }); res.end(LOGIN_JS); return; }
    if (p === '/web/api/login' && req.method === 'POST') {
      const body = await readBody(req).catch(() => ({}));
      const r = login(body.pin, body.device || 'Navegador');
      if (!r.ok) { send(res, r.status, { detail: r.message }); return; }
      const sess = cfg.sessions.find((x) => x.id === r.id);
      if (sess) { sess.web = true; save(); }
      const secure = isLocalHost(req) ? '' : '; Secure';
      send(res, 200, { ok: true }, { 'Set-Cookie': `apexweb=${r.token}; Path=/web; HttpOnly; SameSite=Strict; Max-Age=${30 * 86400}${secure}` });
      log(`navegador ${sess?.name ?? ''}: entrou (só análise)`);
      return;
    }
    const s = webSession(req);
    if (!s) {
      if (p.startsWith('/web/p/') || p.startsWith('/web/api/')) send(res, 401, { detail: 'Entre com o PIN do Apex.' });
      else { res.writeHead(302, { Location: '/web/login', ...SEC }); res.end(); }
      return;
    }
    if (p === '/web/api/logout' && req.method === 'POST') { cfg.sessions = cfg.sessions.filter((x) => x.id !== s.id); save(); send(res, 200, { ok: true }, { 'Set-Cookie': 'apexweb=; Path=/web; Max-Age=0' }); return; }
    const m = /^\/web\/p\/(\d+)(\/.*)$/.exec(p);
    if (m) {
      const port = webPort(m[1]);
      if (!port) { send(res, 404, { detail: 'Conector não encontrado.' }); return; }
      if (req.method !== 'GET' && req.method !== 'HEAD') { send(res, 403, { detail: 'Apex online: só análise. Ordens só no Apex do PC.' }); return; }
      if (!WEB_GET.has(m[2])) { send(res, 404, { detail: 'Rota não liberada no Apex online.' }); return; }
      webProxy(req, res, port, `${m[2]}${url.search}`);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { send(res, 405, { detail: 'método' }); return; }
    if (p === '/web') { res.writeHead(302, { Location: '/web/', ...SEC }); res.end(); return; }
    if (p === '/web/remote.js') { res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-store', ...SEC }); res.end(REMOTE_JS); return; }
    if (p === '/web/' || p === '/web/index.html') {
      fs.readFile(path.join(webRoot, 'index.html'), 'utf8', (err, html) => {
        if (err) { send(res, 404, { detail: 'Tela do Apex não encontrada.' }); return; }
        const page = html.replace(/<head>/i, '<head><script src="/web/remote.js"></script>');
        res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store', ...SEC, 'Content-Security-Policy': WEB_CSP });
        res.end(page);
      });
      return;
    }
    const rel = p.slice('/web'.length);
    if (/^\/(?:mobile\.html|m-)/.test(rel)) { send(res, 404, { detail: 'não encontrado' }); return; }
    serveStatic(res, rel);
  }
  function webUpgrade(req, socket, head) {
    const fail = (code, text) => { try { socket.end(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\n\r\n`); } catch { /* fechado */ } };
    const url = new URL(req.url, 'http://apex.local');
    const m = /^\/web\/p\/(\d+)(\/.*)$/.exec(url.pathname);
    const port = m && webPort(m[1]);
    if (!m || !port || !WEB_WS.test(m[2])) { fail(404, 'Not Found'); return; }
    const origin = String(req.headers.origin ?? '');
    if (origin && origin.replace(/^https?:\/\//, '') !== String(req.headers.host ?? '')) { fail(403, 'Forbidden'); return; }
    if (!webSession(req)) { fail(401, 'Unauthorized'); return; }
    const up = net.connect(port, '127.0.0.1', () => {
      const keep = ['upgrade', 'connection', 'sec-websocket-key', 'sec-websocket-version', 'sec-websocket-extensions', 'sec-websocket-protocol'];
      const lines = [`GET ${m[2]}${url.search} HTTP/1.1`, `Host: 127.0.0.1:${port}`];
      for (const k of keep) if (req.headers[k]) lines.push(`${k}: ${req.headers[k]}`);
      up.write(`${lines.join('\r\n')}\r\n\r\n`);
      if (head && head.length) up.write(head);
      up.pipe(socket); socket.pipe(up);
    });
    up.on('error', () => socket.destroy());
    socket.on('error', () => up.destroy());
  }

  function start() {
    if (server) return Promise.resolve(true);
    return new Promise((resolve) => {
      const srv = http.createServer((req, res) => { handle(req, res).catch((err) => { log(`mobile: ${err.stack || err}`); try { send(res, 500, { detail: 'Erro no Apex.' }); } catch { /* fechado */ } }); });
      srv.on('upgrade', webUpgrade);
      srv.on('error', (err) => { log(`mobile: porta ${port}: ${err.message}`); server = null; resolve(false); });
      srv.listen(port, '127.0.0.1', () => { server = srv; startWatch(); resolve(true); });
    });
  }
  function stop() { stopWatch(); if (server) { server.close(); server = null; } }

  // ---------- Tailscale (rede privada) ----------
  function tailscaleExe() {
    const win = 'C:\\Program Files\\Tailscale\\tailscale.exe';
    return process.platform === 'win32' && fs.existsSync(win) ? win : 'tailscale';
  }
  const run = (args, ms = 15000) => new Promise((resolve) => {
    execFile(tailscaleExe(), args, { timeout: ms, windowsHide: true }, (err, stdout, stderr) => resolve({ err, out: `${stdout ?? ''}${stderr ?? ''}` }));
  });
  async function tailscaleStatus() {
    const r = await run(['status', '--json'], 8000);
    if (r.err && r.err.code === 'ENOENT') return { installed: false };
    try {
      const j = JSON.parse(r.out.slice(r.out.indexOf('{')));
      const dns = String(j.Self?.DNSName ?? '').replace(/\.$/, '');
      return { installed: true, running: j.BackendState === 'Running', loggedIn: j.BackendState !== 'NeedsLogin', dnsName: dns || null, ip: j.Self?.TailscaleIPs?.[0] ?? null };
    } catch { return { installed: true, running: false, loggedIn: false, message: r.out.trim().slice(0, 200) }; }
  }
  async function publish() {
    const st = await tailscaleStatus();
    if (!st.installed) return { ok: false, need: 'install', message: 'Instale o Tailscale no PC e no celular.' };
    if (!st.running || !st.dnsName) return { ok: false, need: 'login', message: 'Abra o Tailscale no PC e entre na sua conta.' };
    const r = await run(['serve', '--bg', `http://127.0.0.1:${port}`], 25000);
    const link = /(https:\/\/login\.tailscale\.com\/[^\s]+)/.exec(r.out)?.[1];
    if (link) return { ok: false, need: 'https', link, message: 'Falta ligar o HTTPS na sua rede do Tailscale (um clique no site).' };
    if (r.err) return { ok: false, message: r.out.trim().slice(0, 300) || r.err.message };
    cfg.url = `https://${st.dnsName}/`; save();
    return { ok: true, url: cfg.url };
  }
  async function unpublish() { await run(['serve', '--https=443', 'off'], 15000); cfg.url = null; save(); }

  // ---------- painel do PC ----------
  function publicState() {
    return {
      enabled: cfg.enabled, running: Boolean(server), port, allowTrading: cfg.allowTrading, pinSet: Boolean(cfg.pin), url: cfg.url,
      telegram: { configured: Boolean(cfg.telegram.token), linked: Boolean(cfg.telegram.chatId) },
      events: cfg.events,
      devices: cfg.sessions.map((x) => ({ id: x.id, name: x.name, created: x.created, seen: x.seen, push: cfg.push.subs.some((p) => p.session === x.id) })),
    };
  }
  async function setEnabled(on) {
    if (on && !cfg.pin) throw new Error('Crie um PIN antes de ligar.');
    cfg.enabled = Boolean(on); save();
    if (on) { const ok = await start(); if (!ok) { cfg.enabled = false; save(); throw new Error(`A porta ${port} está ocupada. Feche outro programa que use essa porta.`); } }
    else stop();
    return publicState();
  }
  function update(patch) {
    if (typeof patch.allowTrading === 'boolean') cfg.allowTrading = patch.allowTrading;
    if (patch.events && typeof patch.events === 'object') for (const k of EVENT_KINDS) if (typeof patch.events[k] === 'boolean') cfg.events[k] = patch.events[k];
    save(); return publicState();
  }
  function telegramSave(token) {
    const t = String(token ?? '').trim();
    if (t && !/^\d{5,15}:[A-Za-z0-9_-]{25,60}$/.test(t)) throw new Error('Esse não parece o código de um robô do Telegram (formato 123456789:AA…).');
    cfg.telegram = { token: t ? encrypt(t) : null, chatId: null, offset: 0 }; save();
    return publicState();
  }
  async function telegramTest() { await sendTelegram({ title: 'Teste do Apex', body: 'Os avisos do Telegram estão funcionando.', account: '' }); return { ok: true }; }
  function revoke(id) { cfg.sessions = cfg.sessions.filter((x) => x.id !== id); cfg.push.subs = cfg.push.subs.filter((x) => x.session !== id); save(); return publicState(); }
  function sync(info) { if (info && typeof info === 'object') synced = { guard: info.guard ?? null, props: info.props && typeof info.props === 'object' ? info.props : {} }; }

  return {
    start, stop, publicState, setEnabled, update, setPin, telegramSave, telegramConnect, telegramTest, revoke, sync,
    tailscaleStatus, publish, unpublish, emit, pollAll, get enabled() { return cfg.enabled; }, _handle: handle,
  };
}

module.exports = { createMobile, EVENT_KINDS };
