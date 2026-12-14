import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Candle, HistoryTrade, Mt5Order, Mt5Position } from '../lib/types';
import { DEFAULT_GUARD, checkGuard } from '../lib/guard';
import SymbolIcon from '../components/SymbolIcon';
import MChart from './MChart';
import {
  AuthError, api, deviceName, digitsOf, fmt, getToken, isBuyType, isIOS, isStandalone, money, rOfPosition, setToken, usd,
  type Account, type BridgeInfo, type DayAcc, type MEvent, type Me, type OrderPlan, type Tick,
} from './api';

type Tab = 'home' | 'trade' | 'alerts';
type Sel = { kind: 'pos'; ticket: number } | { kind: 'ord'; ticket: number } | null;
interface Ask { title: string; text: string; ok: string; danger?: boolean; run: () => Promise<string> }

const ACC_KEY = 'apex-m:acc';
const LOCK_AFTER = 5 * 60 * 1000;
const orderTypeName = (t: number) => ['Compra', 'Venda', 'Compra limite', 'Venda limite', 'Compra stop', 'Venda stop'][t] ?? 'Ordem';

/** Apex Móvel: o Apex do PC no celular (Android e iPhone). */
export default function MobileApp() {
  const [authed, setAuthed] = useState(Boolean(getToken()));
  useEffect(() => {
    // Volta ao app depois de 5 min: pede o PIN de novo.
    let hiddenAt = 0;
    const onVis = () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > LOCK_AFTER) { setToken(null); setAuthed(false); }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  return authed ? <Shell onLocked={() => { setToken(null); setAuthed(false); }} /> : <Lock onOk={() => setAuthed(true)} />;
}

function Lock({ onOk }: { onOk: () => void }) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [pinSet, setPinSet] = useState<boolean | null>(null);
  useEffect(() => { void api.ping().then((r) => setPinSet(r.pinSet)).catch(() => setPinSet(null)); }, []);
  const submit = async (value = pin) => {
    if (value.length < 4 || busy) return;
    setBusy(true); setErr('');
    try { const r = await api.login(value, deviceName()); setToken(r.token); onOk(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Não foi possível entrar.'); setPin(''); }
    finally { setBusy(false); }
  };
  const press = (k: string) => {
    if (k === '⌫') { setPin((p) => p.slice(0, -1)); return; }
    if (k === 'ok') { void submit(); return; }
    setPin((p) => (p.length < 8 ? p + k : p));
  };
  return (
    <div className="m-lock">
      <div className="m-logo big">A</div>
      <h1>Apex Móvel</h1>
      <p>{pinSet === false ? 'Crie o PIN no Apex do PC: Configurações → Apex no celular.' : 'Digite o PIN que você criou no Apex do PC.'}</p>
      <div className={`m-dots ${err ? 'shake' : ''}`} aria-label={`${pin.length} números digitados`}>{Array.from({ length: Math.max(4, pin.length) }, (_, i) => <i key={i} className={i < pin.length ? 'f' : ''} />)}</div>
      {err && <p className="m-err" role="alert">{err}</p>}
      <div className="m-keys">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', 'ok'].map((k) => (
          <button key={k} onClick={() => press(k)} disabled={busy || (k === 'ok' && pin.length < 4)} className={k === 'ok' ? 'ok' : ''} aria-label={k === '⌫' ? 'Apagar' : k === 'ok' ? 'Entrar' : k}>{k === 'ok' ? 'Entrar' : k}</button>
        ))}
      </div>
    </div>
  );
}

function Shell({ onLocked }: { onLocked: () => void }) {
  const [me, setMe] = useState<Me | null>(null);
  const [acc, setAcc] = useState<string>(() => { try { return localStorage.getItem(ACC_KEY) ?? ''; } catch { return ''; } });
  const [tab, setTab] = useState<Tab>('home');
  const [sel, setSel] = useState<Sel>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);
  const [offline, setOffline] = useState(false);
  const flash = useCallback((text: string, ok = true) => { setToast({ text, ok }); window.setTimeout(() => setToast((t) => (t?.text === text ? null : t)), 3500); }, []);
  const guardAuth = useCallback((e: unknown) => { if (e instanceof AuthError) onLocked(); }, [onLocked]);

  useEffect(() => { void api.me().then((m) => { setMe(m); setAcc((cur) => (m.accounts.some((a) => a.id === cur) ? cur : m.accounts[0]?.id ?? '')); }).catch(guardAuth); }, [guardAuth]);
  useEffect(() => { try { if (acc) localStorage.setItem(ACC_KEY, acc); } catch { /* */ } }, [acc]);

  // ---- dados da conta (ao vivo) ----
  const [positions, setPositions] = useState<Mt5Position[]>([]);
  const [orders, setOrders] = useState<Mt5Order[]>([]);
  const [account, setAccount] = useState<Account | null>(null);
  const [history, setHistory] = useState<HistoryTrade[]>([]);
  const [offset, setOffset] = useState(0);
  const [bridge, setBridge] = useState<BridgeInfo | null>(null);
  useEffect(() => {
    if (!acc) return;
    let on = true; let n = 0;
    setPositions([]); setOrders([]); setAccount(null); setHistory([]); setBridge(null);
    void api.serverTime(acc).then((r) => on && setOffset(r.offset_seconds ?? 0)).catch(() => undefined);
    const loop = async () => {
      try {
        const [p, o, a] = await Promise.all([api.positions(acc), api.orders(acc), api.account(acc)]);
        if (!on) return;
        setPositions(p.positions ?? []); setOrders(o.orders ?? []); setAccount(a); setOffline(false);
        if (n % 4 === 0) void api.bridge(acc).then((b) => on && setBridge(b)).catch(() => undefined);
        if (n % 20 === 0) void api.history(acc, 3).then((h) => on && setHistory(h.trades ?? [])).catch(() => undefined);
      } catch (e) { guardAuth(e); if (on) setOffline(true); }
      n += 1;
      if (on) timer = window.setTimeout(loop, document.hidden ? 5000 : 1500);
    };
    let timer = window.setTimeout(loop, 0);
    return () => { on = false; window.clearTimeout(timer); };
  }, [acc, guardAuth]);

  // ---- Trava do dia (a mesma do PC) ----
  const [day, setDay] = useState<DayAcc[]>([]);
  const loadDay = useCallback(() => api.dayplan().then((r) => setDay(r.accounts)).catch(guardAuth), [guardAuth]);
  useEffect(() => { void loadDay(); const t = window.setInterval(() => void loadDay(), 5000); return () => window.clearInterval(t); }, [loadDay]);

  // ---- avisos (aparecem no app enquanto ele está aberto) ----
  const [events, setEvents] = useState<MEvent[]>([]);
  const [unread, setUnread] = useState(0);
  const lastEv = useRef(0);
  useEffect(() => {
    let on = true; let first = true;
    const loop = async () => {
      try {
        const r = await api.events(lastEv.current);
        if (!on) return;
        if (r.events.length) {
          lastEv.current = r.events[r.events.length - 1].id;
          setEvents((cur) => [...r.events.slice().reverse(), ...cur].slice(0, 120));
          if (!first) { setUnread((u) => u + r.events.length); const e = r.events[r.events.length - 1]; flash(`${e.title} — ${e.body}`); }
        } else lastEv.current = Math.max(lastEv.current, r.last);
        first = false;
      } catch (e) { guardAuth(e); }
      if (on) timer = window.setTimeout(loop, 4000);
    };
    let timer = window.setTimeout(loop, 300);
    return () => { on = false; window.clearTimeout(timer); };
  }, [flash, guardAuth]);
  useEffect(() => { if (tab === 'alerts') setUnread(0); }, [tab, events.length]);

  const run = async (a: Ask) => {
    try { const text = await a.run(); flash(text, text.startsWith('✓')); }
    catch (e) { guardAuth(e); flash(e instanceof Error ? e.message : 'Falhou.', false); }
  };

  const floating = positions.reduce((s, p) => s + p.profit, 0);
  const serverNow = Date.now() / 1000 + offset;
  const today = Math.floor(serverNow / 86400);
  const closedToday = history.filter((t) => Math.floor(t.close_time / 86400) === today).reduce((s, t) => s + t.net, 0);
  const guard = me?.guard ?? DEFAULT_GUARD;
  const accName = me?.accounts.find((a) => a.id === acc)?.name ?? '';
  const selPos = sel?.kind === 'pos' ? positions.find((p) => p.ticket === sel.ticket) ?? null : null;
  const selOrd = sel?.kind === 'ord' ? orders.find((o) => o.ticket === sel.ticket) ?? null : null;

  return (
    <div className="m-app">
      <header className="m-top">
        <div className="m-logo">A</div>
        <div className="m-acc">
          {me && me.accounts.length > 1
            ? <select value={acc} onChange={(e) => { setAcc(e.target.value); setSel(null); }} aria-label="Conta">{me.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
            : <b>{accName || 'Apex'}</b>}
          <small>{account ? `${account.login} · ${account.server}` : 'conectando ao PC…'}</small>
        </div>
        <span className={`m-live ${offline ? 'off' : ''}`}><i />{offline ? 'PC sem resposta' : 'ao vivo'}</span>
      </header>

      <main className="m-main">
        {tab === 'home' && <div className="m-stack m-stack-top"><DayCard acc={day.find((d) => d.id === acc) ?? null} all={day} allowTrading={me?.allowTrading ?? false} onSaved={() => void loadDay()} flash={flash} onAsk={setAsk} /></div>}
        {tab === 'home' && <Home account={account} floating={floating} closedToday={closedToday} positions={positions} orders={orders} history={history} guard={guard} serverNow={serverNow} onOpen={setSel} onNew={() => setTab('trade')} />}
        {tab === 'trade' && <Trade acc={acc} me={me} bridge={bridge} history={history} serverNow={serverNow} balance={account?.balance ?? null} onAsk={setAsk} onDone={() => setTab('home')} />}
        {tab === 'alerts' && <Alerts events={events} device={me?.device ?? ''} onLogout={async () => { await api.logout().catch(() => undefined); onLocked(); }} flash={flash} />}
      </main>

      <nav className="m-tabs" aria-label="Telas">
        <button className={tab === 'home' ? 'on' : ''} onClick={() => setTab('home')}><svg viewBox="0 0 24 24"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" /></svg>Início{positions.length > 0 && <em className="n">{positions.length}</em>}</button>
        <button className={tab === 'trade' ? 'on' : ''} onClick={() => setTab('trade')}><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>Nova ordem</button>
        <button className={tab === 'alerts' ? 'on' : ''} onClick={() => setTab('alerts')}><svg viewBox="0 0 24 24"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 21h4" /></svg>Avisos{unread > 0 && <em>{unread}</em>}</button>
      </nav>

      {(selPos || selOrd) && <Detail acc={acc} pos={selPos} ord={selOrd} offset={offset} positions={positions} allowTrading={me?.allowTrading ?? false} onClose={() => setSel(null)} onAsk={setAsk} />}
      {ask && <Sheet ask={ask} onClose={() => setAsk(null)} onRun={async () => { const a = ask; setAsk(null); await run(a); }} />}
      {toast && <div className={`m-toast ${toast.ok ? '' : 'bad'}`} role="status">{toast.text}</div>}
    </div>
  );
}

function Home({ account, floating, closedToday, positions, orders, history, guard, serverNow, onOpen, onNew }: {
  account: Account | null; floating: number; closedToday: number; positions: Mt5Position[]; orders: Mt5Order[]; history: HistoryTrade[];
  guard: typeof DEFAULT_GUARD; serverNow: number; onOpen: (s: Sel) => void; onNew: () => void;
}) {
  const verdict = checkGuard(guard, history, serverNow, { stop: 1, riskMoney: null });
  const day = closedToday + floating;
  return (
    <div className="m-stack">
      {!isStandalone() && <InstallHint />}
      <section className="m-card">
        <h4>Resultado do dia</h4>
        <div className={`m-big ${day >= 0 ? 'up' : 'down'}`}>{money(day)}</div>
        <div className="m-kv"><span>Fechado hoje</span><b>{money(closedToday)}</b></div>
        <div className="m-kv"><span>Em aberto</span><b className={floating >= 0 ? 'up' : 'down'}>{money(floating)}</b></div>
        {account && <div className="m-kv"><span>Saldo · patrimônio</span><b>{usd(account.balance)} · {usd(account.equity)}</b></div>}
      </section>
      <section className={`m-card guard ${verdict.ok ? '' : 'bad'}`}>
        <h4>Guarda-costas {guard.enabled ? '' : '(desligado no PC)'}</h4>
        <p>{verdict.ok ? `✓ ${verdict.info}` : verdict.reason}</p>
      </section>
      <section className="m-card">
        <h4>Posições abertas <span>{positions.length}</span></h4>
        {positions.length === 0 && <p className="m-mute">Nenhuma posição aberta.</p>}
        {positions.map((p) => { const r = rOfPosition(p); const buy = isBuyType(p.type); return (
          <button key={p.ticket} className="m-pos" onClick={() => onOpen({ kind: 'pos', ticket: p.ticket })}>
            <span className="l1"><SymbolIcon symbol={p.symbol} size={20} /><b>{p.symbol}</b><span className={`m-side ${buy ? 'buy' : 'sell'}`}>{buy ? 'Compra' : 'Venda'}</span><span className={`pl ${p.profit >= 0 ? 'up' : 'down'}`}>{money(p.profit)}</span></span>
            <span className="l2"><span>{fmt(p.volume)} lote · entrada {p.price_open} · stop {p.sl || '—'}</span><span>{r === null ? 'sem stop' : `${r >= 0 ? '+' : '−'}${fmt(Math.abs(r))}R`}</span></span>
          </button>); })}
      </section>
      {orders.length > 0 && <section className="m-card">
        <h4>Ordens pendentes <span>{orders.length}</span></h4>
        {orders.map((o) => (
          <button key={o.ticket} className="m-pos" onClick={() => onOpen({ kind: 'ord', ticket: o.ticket })}>
            <span className="l1"><SymbolIcon symbol={o.symbol} size={20} /><b>{o.symbol}</b><span className={`m-side ${o.type % 2 === 0 ? 'buy' : 'sell'}`}>{orderTypeName(o.type)}</span><span className="pl">{o.price_open}</span></span>
            <span className="l2"><span>{fmt(o.volume_current)} lote · stop {o.sl || '—'} · alvo {o.tp || '—'}</span></span>
          </button>))}
      </section>}
      <button className="m-cta" onClick={onNew}>+ Nova ordem</button>
    </div>
  );
}

function InstallHint() {
  const [hide, setHide] = useState(() => { try { return localStorage.getItem('apex-m:hint') === '1'; } catch { return false; } });
  if (hide) return null;
  return (
    <section className="m-card hint">
      <h4>Deixe o Apex na tela inicial <button onClick={() => { setHide(true); try { localStorage.setItem('apex-m:hint', '1'); } catch { /* */ } }} aria-label="Fechar">✕</button></h4>
      <p>{isIOS() ? 'No Safari: toque em Compartilhar (quadrado com seta) → “Adicionar à Tela de Início”. No iPhone os avisos só chegam com o Apex aberto pela tela inicial.' : 'No Chrome: toque em ⋮ → “Adicionar à tela inicial” (ou “Instalar app”).'}</p>
    </section>
  );
}

function Detail({ acc, pos, ord, offset, positions, allowTrading, onClose, onAsk }: {
  acc: string; pos: Mt5Position | null; ord: Mt5Order | null; offset: number; positions: Mt5Position[]; allowTrading: boolean; onClose: () => void; onAsk: (a: Ask) => void;
}) {
  const symbol = pos?.symbol ?? ord?.symbol ?? '';
  const [tf, setTf] = useState('M5');
  const [bars, setBars] = useState<Candle[]>([]);
  const [edit, setEdit] = useState<null | 'sl' | 'tp'>(null);
  const [value, setValue] = useState('');
  useEffect(() => {
    let on = true;
    const load = () => api.rates(acc, symbol, tf, 160).then((r) => on && setBars((r.rates ?? []).map((b) => ({ time: Number(b.time), open: b.open, high: b.high, low: b.low, close: b.close })))).catch(() => undefined);
    void load(); const t = window.setInterval(load, 30000);
    return () => { on = false; window.clearInterval(t); };
  }, [acc, symbol, tf]);
  const digits = digitsOf(pos?.price_open ?? ord?.price_open ?? 1.1);
  const sameSymbol = positions.filter((p) => p.symbol === symbol).length;
  const r = pos ? rOfPosition(pos) : null;
  const buy = pos ? isBuyType(pos.type) : ord ? ord.type % 2 === 0 : true;
  const step = 10 ** -digits * (digits >= 3 ? 100 : 10);
  const res = (x: { ok: boolean; message: string }) => (x.ok ? `✓ ${x.message}` : `Erro: ${x.message}`);
  const no = !allowTrading;

  const startEdit = (which: 'sl' | 'tp') => { setEdit(which); setValue(String((which === 'sl' ? pos?.sl : pos?.tp) || pos?.price_current || '')); };
  const saveEdit = () => {
    if (!pos || !edit) return;
    const v = Number(value.replace(',', '.'));
    if (!(v > 0)) return;
    const wrong = edit === 'sl' ? (buy ? v >= pos.price_current : v <= pos.price_current) : (buy ? v <= pos.price_current : v >= pos.price_current);
    onAsk({
      title: edit === 'sl' ? 'Mover stop' : 'Mover alvo',
      text: `${symbol}: ${edit === 'sl' ? 'stop' : 'alvo'} de ${(edit === 'sl' ? pos.sl : pos.tp) || '—'} para ${v.toFixed(digits)}.${wrong ? ' Atenção: esse preço já está do outro lado do preço atual.' : ''}`,
      ok: 'Confirmar',
      run: async () => res(await api.ticket(acc, { symbol, action: 'MODIFY_POSITION', ticket: pos.ticket, sl: edit === 'sl' ? v : pos.sl || null, tp: edit === 'tp' ? v : pos.tp || null })),
    });
    setEdit(null);
  };

  return (
    <div className="m-detail" role="dialog" aria-label={`${symbol} detalhes`}>
      <header className="m-dhead">
        <button className="m-back" onClick={onClose} aria-label="Voltar">‹</button>
        <SymbolIcon symbol={symbol} size={22} />
        <div><b>{symbol}</b><small>{pos ? `${buy ? 'Compra' : 'Venda'} · ${fmt(pos.volume)} lote` : ord ? `${orderTypeName(ord.type)} · ${fmt(ord.volume_current)} lote` : 'Fechada'}</small></div>
        {pos && <div className="m-dpl"><b className={pos.profit >= 0 ? 'up' : 'down'}>{money(pos.profit)}</b><small>{r === null ? 'sem stop' : `${r >= 0 ? '+' : '−'}${fmt(Math.abs(r))}R`}</small></div>}
      </header>
      <div className="m-dbody">
        <div className="m-tfs">{['M1', 'M5', 'M15', 'H1'].map((f) => <button key={f} className={tf === f ? 'on' : ''} onClick={() => setTf(f)}>{f}</button>)}</div>
        <MChart bars={bars} last={pos?.price_current ?? null} entry={pos?.price_open ?? ord?.price_open} stop={pos?.sl ?? ord?.sl} target={pos?.tp ?? ord?.tp} digits={digits} offset={offset} />
        {!pos && !ord && <p className="m-mute">Esta operação não está mais aberta.</p>}
        {pos && <>
          <div className="m-levels">
            <div><small>ENTRADA</small><b>{pos.price_open}</b></div>
            <div><small>STOP</small><b className="down">{pos.sl || '—'}</b></div>
            <div><small>ALVO</small><b className="up">{pos.tp || '—'}</b></div>
            <div><small>AGORA</small><b>{pos.price_current}</b></div>
          </div>
          {edit && <div className="m-edit">
            <label>{edit === 'sl' ? 'Novo stop' : 'Novo alvo'}<input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} /></label>
            <div className="m-steps">
              <button onClick={() => setValue((v) => (Number(v.replace(',', '.')) - step).toFixed(digits))}>−</button>
              <button onClick={() => setValue((v) => (Number(v.replace(',', '.')) + step).toFixed(digits))}>+</button>
              {edit === 'sl' && <button onClick={() => setValue(pos.price_open.toFixed(digits))}>na entrada</button>}
            </div>
            <div className="m-two"><button onClick={() => setEdit(null)}>Cancelar</button><button className="go" onClick={saveEdit}>Revisar</button></div>
          </div>}
          {no && <p className="m-warn">Ordens pelo celular estão desligadas no Apex do PC. Você só acompanha.</p>}
          <div className="m-acts">
            <button disabled={no} onClick={() => onAsk({ title: 'Stop no zero a zero', text: `Mover o stop ${sameSymbol > 1 ? `das ${sameSymbol} posições de ` : 'do '}${symbol} para a entrada. Se voltar, sai sem perda.`, ok: 'Confirmar', run: async () => res(await api.action(acc, symbol, 'BE')) })}>Zero a zero</button>
            <button disabled={no} onClick={() => onAsk({ title: 'Parcial', text: `Fechar parte ${sameSymbol > 1 ? `das ${sameSymbol} posições de ` : 'do '}${symbol} pela parcial da BoletaRisco (o % configurado nela) e garantir ${money(pos.profit / 2)} aprox.`, ok: 'Fazer parcial', run: async () => res(await api.action(acc, symbol, 'PARTIAL')) })}>Parcial</button>
            <button disabled={no} onClick={() => startEdit('sl')}>Mover stop</button>
            <button disabled={no} onClick={() => startEdit('tp')}>Mover alvo</button>
            <button disabled={no} className="danger" onClick={() => onAsk({ title: 'Fechar posição', text: `Fechar ${fmt(pos.volume)} lote de ${symbol} a mercado agora: ${money(pos.profit)}.`, ok: 'Fechar agora', danger: true, run: async () => res(await api.ticket(acc, { symbol, action: 'CLOSE_POSITION', ticket: pos.ticket })) })}>Fechar posição</button>
          </div>
        </>}
        {ord && <>
          <div className="m-levels"><div><small>PREÇO</small><b>{ord.price_open}</b></div><div><small>STOP</small><b className="down">{ord.sl || '—'}</b></div><div><small>ALVO</small><b className="up">{ord.tp || '—'}</b></div></div>
          <div className="m-acts"><button disabled={no} className="danger" onClick={() => onAsk({ title: 'Cancelar ordem', text: `Cancelar a ${orderTypeName(ord.type).toLowerCase()} de ${symbol} em ${ord.price_open}.`, ok: 'Cancelar ordem', danger: true, run: async () => res(await api.ticket(acc, { symbol, action: 'CANCEL_ORDER', ticket: ord.ticket })) })}>Cancelar ordem</button></div>
        </>}
      </div>
    </div>
  );
}

const RRS = [1, 1.5, 2, 3];
function Trade({ acc, me, bridge, history, serverNow, balance, onAsk, onDone }: {
  acc: string; me: Me | null; bridge: BridgeInfo | null; history: HistoryTrade[]; serverNow: number; balance: number | null; onAsk: (a: Ask) => void; onDone: () => void;
}) {
  // Apex 2.0: com as ordens diretas, qualquer ativo da conta (sem EA no gráfico). Sem elas, só onde a BoletaRisco está aberta.
  const direct = Boolean(bridge?.direct_enabled);
  const [extra, setExtra] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('apex-m:symbols') ?? '[]') as string[]; } catch { return []; } });
  const symbolsList = direct ? Array.from(new Set([...extra, 'XAUUSD', 'US100', 'US500', 'US30', 'EURUSD', 'GBPUSD', 'GBPJPY', 'XAGUSD'])) : (bridge?.eas ?? []).filter((e) => e.alive).map((e) => e.symbol);
  const live = symbolsList.map((symbol) => ({ symbol }));
  const [symbol, setSymbol] = useState('');
  const [typed, setTyped] = useState('');
  useEffect(() => { if (!symbolsList.includes(symbol)) setSymbol(symbolsList[0] ?? ''); }, [symbolsList.join(','), symbol]); // eslint-disable-line react-hooks/exhaustive-deps
  const addSymbol = () => {
    const v = typed.trim().toUpperCase().replace(/[^A-Z0-9._-]/g, '').slice(0, 20);
    if (!v) return;
    const next = [v, ...extra.filter((x) => x !== v)].slice(0, 8);
    setExtra(next); setSymbol(v); setTyped('');
    try { localStorage.setItem('apex-m:symbols', JSON.stringify(next)); } catch { /* */ }
  };
  const [kind, setKind] = useState<'MARKET' | 'LIMIT' | 'STOP'>('MARKET');
  const [buy, setBuy] = useState(true);
  const [risk, setRisk] = useState(() => { try { return localStorage.getItem('apex-m:risk') ?? '50'; } catch { return '50'; } });
  const [unit, setUnit] = useState<'USD' | 'PCT'>('USD');
  const [stop, setStop] = useState('');
  const [price, setPrice] = useState('');
  const [rr, setRr] = useState<number | null>(2);
  const [tick, setTick] = useState<Tick | null>(null);
  const [state, setState] = useState<BridgeInfo['symbol_state']>(null);
  useEffect(() => { try { localStorage.setItem('apex-m:risk', risk); } catch { /* */ } }, [risk]);
  // Stop automático igual ao da boleta do PC: 1,5× o ATR(14) do M15 quando o campo fica vazio.
  const [atr, setAtr] = useState<number | null>(null);
  useEffect(() => {
    if (!symbol) return;
    let on = true; setAtr(null);
    void api.rates(acc, symbol, 'M15', 40).then((r) => {
      const bars = r.rates ?? []; if (!on || bars.length < 16) return;
      const ranges = bars.slice(1).map((b, i) => Math.max(b.high - b.low, Math.abs(b.high - bars[i].close), Math.abs(b.low - bars[i].close)));
      const v = ranges.slice(-14).reduce((a, x) => a + x, 0) / 14;
      setAtr(Number.isFinite(v) && v > 0 ? v : null);
    }).catch(() => undefined);
    return () => { on = false; };
  }, [acc, symbol]);
  useEffect(() => {
    if (!symbol) return;
    let on = true;
    const loop = () => { void api.tick(acc, symbol).then((t) => on && setTick(t)).catch(() => undefined); void api.bridge(acc, symbol).then((b) => on && setState(b.symbol_state)).catch(() => undefined); };
    loop(); const t = window.setInterval(loop, 1500);
    return () => { on = false; window.clearInterval(t); };
  }, [acc, symbol]);
  const n = (s: string) => { const v = Number(s.replace(',', '.')); return s.trim() && Number.isFinite(v) && v > 0 ? v : null; };
  const riskV = n(risk); const stopV = n(stop); const priceV = n(price);
  const riskMoney = riskV === null ? null : unit === 'USD' ? riskV : balance ? balance * riskV / 100 : null;
  const target = rr && riskMoney ? Number((riskMoney * rr).toFixed(2)) : null;
  const [plan, setPlan] = useState<OrderPlan | null>(null);
  const entryPx = kind === 'MARKET' ? (buy ? tick?.ask : tick?.bid) ?? null : priceV;
  const digits = Number(state?.digits ?? 0) || (tick ? digitsOf(tick.ask) : 2);
  const autoStop = stopV === null && atr !== null && entryPx !== null ? Number((buy ? entryPx - atr * 1.5 : entryPx + atr * 1.5).toFixed(digits)) : null;
  const stopSend = stopV ?? autoStop;
  const wrongStop = stopV !== null && entryPx !== null && (buy ? stopV >= entryPx : stopV <= entryPx);
  const orderType = kind === 'MARKET' ? (buy ? 'BUY' : 'SELL') : `${buy ? 'BUY' : 'SELL'}_${kind}`;
  const verdict = checkGuard(me?.guard ?? DEFAULT_GUARD, history, serverNow, { stop: stopSend, riskMoney });
  const can = Boolean(me?.allowTrading && symbol && riskV && stopSend && !wrongStop && (kind === 'MARKET' || priceV) && verdict.ok);

  // Stop como distância do preço de entrada (igual ao PC): a conta calcula o lote pelo risco.
  const stopDist = stopSend !== null && entryPx !== null ? Math.abs(entryPx - stopSend) : null;
  const body = { symbol, order_type: orderType, risk_unit: unit, risk: riskV, lot: null, stop: null, stop_distance: stopDist, target_rr: rr && stopDist ? rr : null, target: null, entry: kind === 'MARKET' ? null : priceV };
  // Prévia: lote, perda e ganho calculados pela própria conta (direto) ou pela BoletaRisco (modo antigo).
  const previewKey = `${symbol}|${risk}|${unit}|${stopSend !== null ? Math.round(stopDist ?? 0) : ''}|${kind}|${price}|${rr}|${buy}`;
  useEffect(() => {
    if (!symbol || !riskV || !me?.allowTrading) return;
    const t = window.setTimeout(() => {
      if (direct) { void api.plan(acc, body).then(setPlan).catch(() => setPlan(null)); return; }
      void api.preview(acc, { symbol, risk: riskV, risk_unit: unit, stop: stopSend, target, entry: kind === 'MARKET' ? null : priceV }).catch(() => undefined);
    }, 600);
    return () => window.clearTimeout(t);
  }, [previewKey, direct]); // eslint-disable-line react-hooks/exhaustive-deps
  const pvEa = state?.preview_ok === '1' ? state : null;
  const pv = direct
    ? (plan?.ok ? { preview_volume: String(plan.volume ?? ''), preview_loss: String(plan.loss ?? ''), preview_tp: plan.tp ? String(plan.tp) : '' } : null)
    : pvEa;

  if (!me?.allowTrading) return <div className="m-stack"><section className="m-card"><h4>Nova ordem</h4><p>Ordens pelo celular estão desligadas no Apex do PC. Para ligar: Configurações → Apex no celular → “Permitir ordens pelo celular”.</p></section></div>;
  if (!live.length) return <div className="m-stack"><section className="m-card"><h4>Nova ordem</h4><p>As ordens diretas estão desligadas no Apex do PC e nenhum gráfico tem a BoletaRisco. Ligue as ordens diretas em Configurações do Apex.</p></section></div>;

  const review = () => onAsk({
    title: `${buy ? 'Comprar' : 'Vender'} ${symbol}`,
    text: `${kind === 'MARKET' ? 'A mercado' : `${kind === 'LIMIT' ? 'Limite' : 'Stop'} em ${priceV}`} · risco ${unit === 'USD' ? usd(riskV ?? 0) : `${riskV}%`}${stopSend ? ` · stop ${stopSend}${stopV === null ? ' (automático, 1,5× ATR)' : ''}` : ''}${target ? ` · alvo ${usd(target)} (1:${fmt(rr ?? 0, rr && rr % 1 ? 1 : 0)})` : ' · sem alvo'}${pv?.preview_volume ? ` · lote ${fmt(Number(pv.preview_volume))}` : ''}.`,
    ok: buy ? 'Confirmar compra' : 'Confirmar venda',
    danger: !buy,
    run: async () => {
      const t0 = performance.now();
      const r = await api.entry(acc, direct ? body : { symbol, order_type: orderType, risk_unit: unit, risk: riskV, lot: null, stop: stopSend, target, entry: kind === 'MARKET' ? null : priceV });
      if (r.ok) { setStop(''); setPrice(''); onDone(); }
      return r.ok ? `✓ ${r.message}${r.ticket ? ` · ticket ${r.ticket}` : ''} · ${Math.round(performance.now() - t0)} ms` : `Erro: ${r.message}`;
    },
  });

  return (
    <div className="m-stack">
      <section className="m-card">
        <h4>Ativo <span>{direct ? 'qualquer ativo da conta' : 'com a BoletaRisco ligada'}</span></h4>
        <div className="m-chips">{live.map((e) => <button key={e.symbol} className={symbol === e.symbol ? 'on' : ''} onClick={() => setSymbol(e.symbol)}><SymbolIcon symbol={e.symbol} size={16} />{e.symbol}</button>)}</div>
        {direct && <div className="m-row2"><label className="m-field">Outro ativo<input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="ex.: USDJPY" autoCapitalize="characters" /></label><button className="m-addsym" onClick={addSymbol} disabled={!typed.trim()}>Usar</button></div>}
        <div className="m-quote">
          <button className={`sell ${!buy ? 'on' : ''}`} onClick={() => setBuy(false)}><small>VENDER</small><b>{tick ? tick.bid.toFixed(digits) : '—'}</b></button>
          <span>{tick ? Math.round((tick.ask - tick.bid) * 10 ** digits) : ''}</span>
          <button className={`buy ${buy ? 'on' : ''}`} onClick={() => setBuy(true)}><small>COMPRAR</small><b>{tick ? tick.ask.toFixed(digits) : '—'}</b></button>
        </div>
      </section>
      <section className="m-card">
        <div className="m-seg">{(['MARKET', 'LIMIT', 'STOP'] as const).map((k) => <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{k === 'MARKET' ? 'Mercado' : k === 'LIMIT' ? 'Limite' : 'Stop'}</button>)}</div>
        {kind !== 'MARKET' && <label className="m-field">Preço da ordem<input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder={entryPx ? String(entryPx) : ''} /></label>}
        <div className="m-row2">
          <label className="m-field">Risco<span className="m-in"><input inputMode="decimal" value={risk} onChange={(e) => setRisk(e.target.value)} /><button onClick={() => setUnit(unit === 'USD' ? 'PCT' : 'USD')}>{unit === 'USD' ? 'US$' : '%'}</button></span></label>
          <label className="m-field">Stop (preço)<input inputMode="decimal" value={stop} onChange={(e) => setStop(e.target.value)} placeholder={autoStop ? `auto ${autoStop}` : 'automático'} /></label>
        </div>
        {wrongStop && <p className="m-warn">O stop de uma {buy ? 'compra' : 'venda'} fica {buy ? 'abaixo' : 'acima'} do preço de entrada.</p>}
        <div className="m-field">Alvo pelo risco-retorno
          <div className="m-chips">{RRS.map((v) => <button key={v} className={rr === v ? 'on' : ''} onClick={() => setRr(v)}>1:{fmt(v, v % 1 ? 1 : 0)}</button>)}<button className={rr === null ? 'on' : ''} onClick={() => setRr(null)}>Sem alvo</button></div>
        </div>
        <div className="m-preview">
          <span>Lote <b>{pv?.preview_volume ? fmt(Number(pv.preview_volume)) : '—'}</b></span>
          <span>Perde <b className="down">{pv?.preview_loss ? usd(Number(pv.preview_loss)) : riskMoney ? usd(riskMoney) : '—'}</b></span>
          <span>Ganha <b className="up">{target ? usd(target) : '—'}</b></span>
          {pv?.preview_tp && Number(pv.preview_tp) > 0 && <span>Alvo em <b>{pv.preview_tp}</b></span>}
        </div>
        {!verdict.ok && <p className="m-warn">{verdict.reason}</p>}
        {direct && plan && !plan.ok && <p className="m-warn">{plan.message}</p>}
        {!direct && state?.daily_locked === '1' && <p className="m-warn">Trava diária da BoletaRisco ativa: entradas bloqueadas hoje.</p>}
        <button className={`m-send ${buy ? 'buy' : 'sell'}`} disabled={!can || (direct ? Boolean(plan && !plan.ok) : state?.daily_locked === '1')} onClick={review}>{buy ? 'Comprar' : 'Vender'} {symbol}</button>
        <p className="m-mute small">Antes de enviar, o Apex mostra o resumo e pede confirmação. A ordem sai {direct ? 'direto pelo Apex do seu PC' : 'pela BoletaRisco no seu PC'}, com as mesmas travas.</p>
      </section>
    </div>
  );
}

function Alerts({ events, device, onLogout, flash }: { events: MEvent[]; device: string; onLogout: () => void; flash: (t: string, ok?: boolean) => void }) {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const [perm, setPerm] = useState<string>(supported ? Notification.permission : 'unsupported');
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!supported) return;
    void navigator.serviceWorker.getRegistration('/').then((reg) => reg?.pushManager.getSubscription()).then((s) => setSubscribed(Boolean(s))).catch(() => undefined);
  }, [supported]);
  const enable = async () => {
    setBusy(true);
    try {
      const p = await Notification.requestPermission(); setPerm(p);
      if (p !== 'granted') { flash('Permissão de notificação negada. Libere nas configurações do celular.', false); return; }
      const reg = await navigator.serviceWorker.register('/m-sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;
      const { key } = await api.pushKey();
      const raw = atob(key.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (key.length % 4)) % 4));
      const appKey = Uint8Array.from(raw, (c) => c.charCodeAt(0));
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: appKey }));
      await api.pushSubscribe(sub.toJSON());
      setSubscribed(true); flash('Avisos ligados neste celular.');
    } catch (e) { flash(e instanceof Error ? e.message : 'Não foi possível ligar os avisos.', false); }
    finally { setBusy(false); }
  };
  const disable = async () => {
    try { const reg = await navigator.serviceWorker.getRegistration('/'); const s = await reg?.pushManager.getSubscription(); await s?.unsubscribe(); await api.pushUnsubscribe(); setSubscribed(false); flash('Avisos desligados neste celular.'); }
    catch (e) { flash(e instanceof Error ? e.message : 'Falhou.', false); }
  };
  const needsHome = isIOS() && !isStandalone();
  return (
    <div className="m-stack">
      <section className="m-card">
        <h4>Avisos neste celular</h4>
        {needsHome ? <p>No iPhone, os avisos funcionam com o Apex aberto pela tela inicial. No Safari: Compartilhar → “Adicionar à Tela de Início”, abra pelo ícone e volte aqui.</p>
          : !supported ? <p>Este navegador não recebe avisos. Use o Chrome no Android ou o Apex pela tela inicial no iPhone (iOS 16.4 ou mais novo).</p>
            : <>
              <p>{subscribed ? '✓ Ligados: chegam mesmo com o celular bloqueado.' : perm === 'denied' ? 'Notificações bloqueadas para o Apex. Libere nas configurações do celular.' : 'Receba aviso quando abrir, fechar, mexer no stop, fizer parcial, chegar a +1R ou perto da perda diária.'}</p>
              <div className="m-two">
                {subscribed ? <button onClick={() => void disable()}>Desligar</button> : <button className="go" disabled={busy || perm === 'denied'} onClick={() => void enable()}>Ligar avisos</button>}
                <button onClick={() => void api.pushTest().then(() => flash('Aviso de teste enviado.')).catch((e: Error) => flash(e.message, false))}>Enviar teste</button>
              </div>
            </>}
      </section>
      <section className="m-card">
        <h4>Últimos avisos <span>{events.length}</span></h4>
        {events.length === 0 && <p className="m-mute">Nada ainda. Quando uma operação abrir ou fechar, aparece aqui.</p>}
        <div className="m-events">{events.map((e) => (
          <div key={e.id} className={`m-ev ${e.kind}`}><b>{e.title}</b><span>{e.body}</span><small>{new Date(e.at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}{e.account ? ` · ${e.account}` : ''}</small></div>))}
        </div>
      </section>
      <section className="m-card">
        <h4>Este aparelho</h4>
        <p className="m-mute">{device}. Para tirar o acesso, toque em Sair ou desconecte pelo Apex do PC.</p>
        <button className="m-ghost" onClick={onLogout}>Sair deste celular</button>
      </section>
    </div>
  );
}

function Sheet({ ask, onClose, onRun }: { ask: Ask; onClose: () => void; onRun: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { okRef.current?.focus(); }, []);
  const go = useMemo(() => async () => { setBusy(true); try { await onRun(); } finally { setBusy(false); } }, [onRun]);
  return (
    <div className="m-shade" onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="m-sheet" role="dialog" aria-modal="true" aria-label={ask.title}>
        <h3>{ask.title}</h3>
        <p>{ask.text}</p>
        <div className="m-two"><button onClick={onClose} disabled={busy}>Cancelar</button><button ref={okRef} className={`go ${ask.danger ? 'danger' : ''}`} disabled={busy} onClick={() => void go()}>{busy ? 'Enviando…' : ask.ok}</button></div>
      </div>
    </div>
  );
}

const LOSSES = [100, 150, 200, 300];
/** Plano do dia no celular: definir antes de operar, ver quanto sobra, travada; e Zerar tudo. */
function DayCard({ acc, all, allowTrading, onSaved, flash, onAsk }: { acc: DayAcc | null; all: DayAcc[]; allowTrading: boolean; onSaved: () => void; flash: (t: string, ok?: boolean) => void; onAsk: (a: Ask) => void }) {
  const [loss, setLoss] = useState<number>(acc?.suggestion?.loss ?? 200);
  const [mult, setMult] = useState<number>(acc?.suggestion?.target && acc.suggestion.loss ? acc.suggestion.target / acc.suggestion.loss : 2);
  const [busy, setBusy] = useState(false);
  const open = all.reduce((n, a) => n + a.positions + a.orders, 0);
  const zero = allowTrading && <button className="m-zero" onClick={() => onAsk({
    title: 'Zerar tudo', danger: true, ok: 'Zerar tudo agora',
    text: open ? `Fechar todas as posições e cancelar todas as pendentes de todas as contas (${open} no total).` : 'Não há nada aberto agora. Mesmo assim, conferir e fechar tudo?',
    run: async () => { const r = await api.flattenAll(); const bad = r.results.filter((x) => !x.ok); return bad.length ? `Erro: ${bad.length} não fecharam (${bad.map((x) => `${x.account} ${x.symbol}`).join(', ')})` : `✓ Zerar tudo: ${r.results.length} pedido(s) executado(s)`; },
  })}>Zerar tudo</button>;
  if (!acc || acc.status === 'offline' || acc.status === 'loading') return <>{zero}</>;
  if (acc.status === 'none') {
    const save = async () => {
      setBusy(true);
      try { await api.setDayplan(acc.id, loss, Math.round(loss * mult)); flash('✓ Plano do dia definido. Bons trades.'); onSaved(); }
      catch (e) { flash(e instanceof Error ? e.message : 'Não foi possível salvar.', false); }
      finally { setBusy(false); }
    };
    return (
      <section className="m-card m-day need">
        <h4>Antes de operar: risco de hoje</h4>
        <p>Ao bater a perda ou a meta, o Apex fecha tudo desta conta e trava até amanhã. Depois, só dá para apertar.</p>
        <div className="m-field">Perda máxima do dia<div className="m-chips">{LOSSES.map((v) => <button key={v} className={loss === v ? 'on' : ''} onClick={() => setLoss(v)}>US$ {v}</button>)}</div></div>
        <div className="m-field">Meta de lucro<div className="m-chips">{[0, 1, 1.5, 2].map((m) => <button key={m} className={mult === m ? 'on' : ''} onClick={() => setMult(m)}>{m ? `US$ ${Math.round(loss * m)}` : 'Sem meta'}</button>)}</div></div>
        <button className="m-cta" disabled={busy} onClick={() => void save()}>Começar o dia</button>
        {zero}
      </section>
    );
  }
  const p = acc.plan!;
  const used = Math.max(0, -(acc.net ?? 0)) / (p.loss || 1);
  return (
    <section className={`m-card m-day ${acc.status}`}>
      <h4>Trava do dia {acc.status === 'locked' ? <span className="lock">travada</span> : <span>{acc.room !== null ? `sobram US$ ${Math.round(acc.room)}` : ''}</span>}</h4>
      {acc.status === 'locked'
        ? <p className="m-lockmsg">{p.reason === 'target' ? `Meta batida (${money(p.lockNet ?? 0)}). Lucro protegido: a conta volta amanhã.` : `Perda do dia atingida (${money(p.lockNet ?? 0)}). Pare por hoje: a conta volta amanhã.`}</p>
        : <>
          <div className="m-kv"><span>Hoje</span><b className={(acc.net ?? 0) >= 0 ? 'up' : 'down'}>{money(acc.net ?? 0)}</b></div>
          <div className="m-daybar"><i style={{ width: `${Math.min(100, used * 100)}%` }} /></div>
          <div className="m-kv"><span>Perda máxima · meta</span><b>US$ {p.loss} · {p.target ? `US$ ${p.target}` : 'sem meta'}</b></div>
        </>}
      {zero}
    </section>
  );
}
