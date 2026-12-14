import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Check, ChevronLeft, ChevronRight, Eye, EyeOff, X, Zap } from 'lucide-react';
import SymbolIcon from './SymbolIcon';
import type { BoletaPreview, PreviewDragKind } from './PreviewLines';
import { checkGuard, loadGuard, type GuardSettings } from '../lib/guard';
import type { BridgeResult, HistoryTrade } from '../lib/types';
import type { DayPlanAccount } from '../desktop';
import './boleta2.css';

/** Conta que pode receber a ordem (um MT5 com o seu conector). */
export interface ExecAccount { id: string; name: string; color: string; api: string; chartOnly?: boolean }
type Kind = 'MARKET' | 'LIMIT' | 'STOP';
type Unit = 'USD' | 'PCT' | 'LOT';
interface Plan { ok: boolean; message: string; volume?: number; price?: number; sl?: number; tp?: number; loss?: number; reward?: number | null; currency?: string; broker_symbol?: string; warn?: string | null }
interface SendResult { account: ExecAccount; ok: boolean; text: string; ticket?: number }

/** Depois de enviar a mercado: se a posição fechar logo (stop ou alvo batidos em segundos), a boleta conta
 *  o que houve. Sem isso a ordem "some" do gráfico e parece que não foi. */
function followPosition(a: ExecAccount, ticket: number, onClosed: (text: string) => void): () => void {
  let seen = false; let tries = 0; let stopped = false;
  const timer = window.setInterval(async () => {
    if (stopped) return;
    tries += 1;
    if (tries > 45) { stop(); return; } // ~90 s
    try {
      const r = await fetch(`${a.api}/api/mt5/positions`, { signal: AbortSignal.timeout(2500) });
      if (!r.ok || stopped) return;
      const open = (((await r.json()) as { positions?: { ticket: number }[] }).positions ?? []).some((p) => p.ticket === ticket);
      if (open) { seen = true; return; }
      if (!seen && tries < 2) return;
      stop();
      const h = await fetch(`${a.api}/api/mt5/history?days=1`, { signal: AbortSignal.timeout(8000) });
      if (!h.ok) return;
      const t = (((await h.json()) as { trades?: HistoryTrade[] }).trades ?? []).find((x) => x.position === ticket && x.closed);
      if (!t) return;
      const secs = t.close_time > 0 && t.open_time > 0 ? Math.max(1, Math.round(t.close_time - t.open_time)) : null;
      const span = t.sl_initial ? Math.abs(t.open_price - t.sl_initial) : 0;
      const near = (price?: number | null) => Boolean(price && span > 0 && Math.abs(t.close_price - price) <= span * 0.25);
      const how = near(t.sl_initial) ? 'bateu o stop' : near(t.tp_initial) ? 'bateu o alvo' : 'fechou';
      const money = `${t.net < 0 ? '−' : '+'}US$ ${br(Math.abs(t.net))}`;
      onClosed(`A posição já ${how === 'fechou' ? 'fechou' : `fechou: ${how}`}${secs ? ` em ${secs} s` : ''} (${money}). Por isso ela não aparece no gráfico.`);
    } catch { /* conta ocupada: tenta de novo */ }
  }, 2000);
  const stop = () => { stopped = true; window.clearInterval(timer); };
  return stop;
}

interface Props {
  symbol: string;
  /** Conector do gráfico: de onde vêm preço, ATR e a prévia (pode ser uma conta só de gráfico, ex.: OANDA). */
  chartApi: string;
  chartName?: string;
  connected: boolean;
  accounts: ExecAccount[];
  execIds: string[];
  onExecIds: (ids: string[]) => void;
  dayPlans: DayPlanAccount[] | null;
  guardTrades: HistoryTrade[];
  serverOffset: number;
  /** Botão direito no gráfico: pendente já preenchida (não envia sozinha). */
  prefill?: { kind: 'LIMIT' | 'STOP'; side: 'BUY' | 'SELL'; entry: number; nonce: number } | null;
  mini?: boolean;
  onExpand?: () => void;
  onMinimize?: () => void;
  onClose: () => void;
  onExecuted: () => void;
}

const RISKS = [50, 100, 150, 200, 300];
const PCTS = [0.25, 0.5, 1, 1.5, 2];
const RRS = [1, 1.5, 2, 3, 5];

const pref = <T,>(key: string, fallback: T): T => { try { const raw = localStorage.getItem(key); return raw === null ? fallback : JSON.parse(raw) as T; } catch { return fallback; } };
const savePref = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* sem armazenamento */ } };
const br = (v: number, d = 2) => v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const usd = (v: number) => `US$ ${br(v, v >= 1000 ? 0 : 2)}`;
const lotText = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (text: string) => { const v = Number(text.trim().replace(',', '.')); return Number.isFinite(v) && v > 0 ? v : null; };
const orderType = (kind: Kind, buy: boolean) => (kind === 'MARKET' ? (buy ? 'BUY' : 'SELL') : kind === 'LIMIT' ? (buy ? 'BUY_LIMIT' : 'SELL_LIMIT') : (buy ? 'BUY_STOP' : 'SELL_STOP'));

async function post<T>(base: string, path: string, body: unknown, ms = 15000): Promise<T> {
  const response = await fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });
  const data = await response.json().catch(() => ({})) as T & { detail?: unknown };
  if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : `Erro ${response.status}`);
  return data;
}

/** ATR(14) do M15 (stop automático). */
async function fetchAtr(base: string, symbol: string): Promise<number | null> {
  const r = await fetch(`${base}/api/mt5/rates?symbol=${encodeURIComponent(symbol)}&timeframe=M15&count=40`, { signal: AbortSignal.timeout(5000) });
  if (!r.ok) return null;
  const bars = ((await r.json()) as { rates: { high: number; low: number; close: number }[] }).rates ?? [];
  if (bars.length < 16) return null;
  const tr = bars.slice(1).map((b, i) => Math.max(b.high - b.low, Math.abs(b.high - bars[i].close), Math.abs(b.low - bars[i].close))).slice(-14);
  const atr = tr.reduce((s, v) => s + v, 0) / tr.length;
  return Number.isFinite(atr) && atr > 0 ? atr : null;
}

/** Boleta do Apex 2.0: risco primeiro, prévia arrastável no gráfico, uma ou várias contas, direto no MT5 (sem EA). */
export default function Boleta2({ symbol, chartApi, chartName, connected, accounts, execIds, onExecIds, dayPlans, guardTrades, serverOffset, prefill, mini = false, onExpand, onMinimize, onClose, onExecuted }: Props) {
  const [kind, setKind] = useState<Kind>('MARKET');
  const [entry, setEntry] = useState('');
  const [unit, setUnit] = useState<Unit>(() => pref<Unit>('apex2:unit', 'USD'));
  const [risk, setRisk] = useState<string>(() => String(pref<number>('apex2:risk', 100)));
  const [lot, setLot] = useState<string>(() => String(pref<number>('apex2:lot', 0.1)));
  const [stopMode, setStopMode] = useState<'auto' | 'price'>('auto');
  const [stopPrice, setStopPrice] = useState('');
  const [atrMult, setAtrMult] = useState<number>(() => pref('apex2:atr', 1.5));
  const [rr, setRr] = useState<number | null>(() => pref<number | null>('apex2:rr', 2));
  const [rrCustom, setRrCustom] = useState(false);
  const [oneClick, setOneClick] = useState<boolean>(() => pref('apex2:1click', true));
  const [showPreview, setShowPreview] = useState<boolean>(() => pref('apex2:preview', true));
  const [side, setSide] = useState<boolean>(true); // lado da prévia (true = compra)
  const [hover, setHover] = useState<boolean | null>(null);
  const [quote, setQuote] = useState<{ bid: number; ask: number } | null>(null);
  const [digits, setDigits] = useState(2);
  const [atr, setAtr] = useState<number | null>(null);
  const [mids, setMids] = useState<Record<string, number>>({});
  const [plans, setPlans] = useState<Record<string, Plan>>({});
  const [confirm, setConfirm] = useState<boolean | null>(null); // lado aguardando confirmação
  const [sending, setSending] = useState(false);
  const [results, setResults] = useState<{ at: number; list: SendResult[] } | null>(null);
  const [follow, setFollow] = useState<Record<string, string>>({});
  const followStops = useRef<(() => void)[]>([]);
  useEffect(() => () => followStops.current.forEach((fn) => fn()), []);
  const [guard, setGuard] = useState<GuardSettings>(loadGuard);
  const [checks, setChecks] = useState<boolean[]>([]);
  useEffect(() => { const on = (e: Event) => setGuard((e as CustomEvent<GuardSettings>).detail); window.addEventListener('apex:guard', on); return () => window.removeEventListener('apex:guard', on); }, []);
  useEffect(() => { savePref('apex2:unit', unit); }, [unit]);
  useEffect(() => { const v = num(risk); if (v) savePref('apex2:risk', v); }, [risk]);
  useEffect(() => { const v = num(lot); if (v) savePref('apex2:lot', v); }, [lot]);
  useEffect(() => { savePref('apex2:atr', atrMult); }, [atrMult]);
  useEffect(() => { savePref('apex2:rr', rr); }, [rr]);
  useEffect(() => { savePref('apex2:1click', oneClick); }, [oneClick]);
  useEffect(() => { savePref('apex2:preview', showPreview); }, [showPreview]);

  const exec = useMemo(() => accounts.filter((a) => execIds.includes(a.id)), [accounts, execIds]);
  const execKey = exec.map((a) => `${a.id}@${a.api}`).join(',');

  // Troca de ativo: começa limpo (stop/entrada de outra ordem nunca ficam presos).
  useEffect(() => { setKind('MARKET'); setEntry(''); setStopMode('auto'); setStopPrice(''); setConfirm(null); setPlans({}); setQuote(null); }, [symbol]);

  // Preço ao vivo do gráfico (o mesmo canal do gráfico) + casas decimais.
  useEffect(() => {
    if (!connected) { setQuote(null); return; }
    let closed = false; let socket: WebSocket | null = null; let retry = 0; let frame = 0; let latest: { bid: number; ask: number } | null = null; let lastLive = 0;
    const open = () => {
      socket = new WebSocket(`${chartApi.replace(/^http/, 'ws')}/ws/market/${encodeURIComponent(symbol)}?timeframe=M1`);
      socket.onmessage = (event) => {
        try {
          const t = JSON.parse(event.data) as { type?: string; bid?: number; ask?: number };
          if (t.type || !(Number(t.bid) > 0) || !(Number(t.ask) > 0)) return;
          latest = { bid: Number(t.bid), ask: Number(t.ask) };
          lastLive = Date.now();
          if (!frame) frame = requestAnimationFrame(() => { frame = 0; const q = latest; if (q) setQuote((c) => (c && c.bid === q.bid && c.ask === q.ask ? c : q)); });
        } catch { /* mensagem inválida */ }
      };
      socket.onclose = () => { if (!closed) retry = window.setTimeout(open, 2000); };
    };
    open();
    void fetch(`${chartApi}/api/mt5/symbol-spec?symbol=${encodeURIComponent(symbol)}`, { signal: AbortSignal.timeout(5000) })
      .then((r) => (r.ok ? r.json() : null)).then((d: { digits?: number } | null) => { if (!closed && d?.digits !== undefined) setDigits(d.digits); }).catch(() => undefined);
    const loadAtr = () => { void fetchAtr(chartApi, symbol).then((v) => { if (!closed) setAtr(v); }).catch(() => undefined); };
    loadAtr();
    const t = window.setInterval(loadAtr, 60000);
    // Reserva: canal ao vivo mudo por 2 s → busca o preço direto (nunca fica sem preço).
    const poll = window.setInterval(() => {
      if (Date.now() - lastLive < 2000) return;
      void fetch(`${chartApi}/api/mt5/tick?symbol=${encodeURIComponent(symbol)}`, { signal: AbortSignal.timeout(1500) })
        .then((r) => (r.ok ? r.json() : null)).then((q: { bid?: number; ask?: number } | null) => { if (!closed && q && Number(q.bid) > 0 && Number(q.ask) > 0) setQuote((c) => (c && c.bid === q.bid && c.ask === q.ask ? c : { bid: Number(q.bid), ask: Number(q.ask) })); })
        .catch(() => undefined);
    }, 1000);
    return () => { closed = true; window.clearTimeout(retry); window.clearInterval(t); window.clearInterval(poll); cancelAnimationFrame(frame); socket?.close(); };
  }, [connected, chartApi, symbol]);

  // Preço de cada conta (outra corretora tem preço um pouco diferente): só para traduzir a entrada pendente.
  useEffect(() => {
    const others = exec.filter((a) => a.api !== chartApi);
    if (!others.length || kind === 'MARKET') { setMids({}); return; }
    let closed = false;
    const load = async () => {
      const next: Record<string, number> = {};
      await Promise.all(others.map(async (a) => {
        try {
          const r = await fetch(`${a.api}/api/mt5/tick?symbol=${encodeURIComponent(symbol)}`, { signal: AbortSignal.timeout(2500) });
          if (r.ok) { const t = await r.json() as { bid: number; ask: number }; if (t.bid > 0 && t.ask > 0) next[a.id] = (t.bid + t.ask) / 2; }
        } catch { /* conta ocupada */ }
      }));
      if (!closed) setMids(next);
    };
    void load();
    const t = window.setInterval(() => void load(), 2000);
    return () => { closed = true; window.clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [execKey, chartApi, symbol, kind]);

  // Pré-preenchido pelo botão direito do gráfico.
  const lastPrefill = useRef(0);
  useEffect(() => {
    if (!prefill || prefill.nonce === lastPrefill.current) return;
    lastPrefill.current = prefill.nonce;
    setKind(prefill.kind); setEntry(String(Number(prefill.entry.toFixed(digits)))); setSide(prefill.side === 'BUY'); setShowPreview(true); setConfirm(null);
  }, [prefill, digits]);

  // ---------- números da ordem ----------
  const buyNow = hover ?? side;
  const riskValue = unit !== 'LOT' ? num(risk) : null;
  const lotValue = unit === 'LOT' ? num(lot) : null;
  const entryValue = kind === 'MARKET' ? null : num(entry);
  const chartMid = quote ? (quote.bid + quote.ask) / 2 : null;
  const entryFor = (buy: boolean) => (kind === 'MARKET' ? (quote ? (buy ? quote.ask : quote.bid) : null) : entryValue);
  const distFor = (buy: boolean): number | null => {
    const e = entryFor(buy);
    if (stopMode === 'price') { const s = num(stopPrice); if (!s || e === null) return null; const d = buy ? e - s : s - e; return d > 0 ? d : null; }
    return atr !== null ? atr * atrMult : null;
  };
  const stopWrong = stopMode === 'price' && num(stopPrice) !== null && entryFor(buyNow) !== null && distFor(buyNow) === null;
  const bodyFor = (a: ExecAccount, buy: boolean) => {
    const d = distFor(buy);
    let e = entryValue;
    if (e !== null && a.api !== chartApi && chartMid !== null && mids[a.id]) e = e + (mids[a.id] - chartMid);
    return {
      symbol, order_type: orderType(kind, buy), risk_unit: unit === 'PCT' ? 'PCT' : 'USD',
      risk: unit === 'LOT' ? null : riskValue, lot: unit === 'LOT' ? lotValue : null,
      stop_distance: d, target_rr: rr && d ? rr : null, entry: e !== null ? Number(e.toFixed(digits)) : null,
    };
  };

  // Sempre os valores atuais (o plano de mercado é refeito a cada 3 s e o envio usa o preço do clique).
  const bodyRef = useRef(bodyFor);
  bodyRef.current = bodyFor;
  const buyRef = useRef(buyNow);
  buyRef.current = buyNow;

  // Plano de cada conta (lote, perda no stop, ganho no alvo), sem enviar nada.
  const planKey = `${execKey}|${symbol}|${kind}|${entry}|${unit}|${risk}|${lot}|${stopMode}|${stopPrice}|${atrMult}|${atr ?? ''}|${rr}|${buyNow}|${digits}|${Object.values(mids).map((m) => m.toFixed(digits)).join(',')}`;
  const planTick = useRef(0);
  useEffect(() => {
    if (!connected || !exec.length || !quote) return;
    const id = ++planTick.current;
    const run = async () => {
      const next: Record<string, Plan> = {};
      await Promise.all(exec.map(async (a) => {
        const body = bodyRef.current(a, buyRef.current);
        if ((unit !== 'LOT' && !body.risk) || (unit === 'LOT' && !body.lot)) { next[a.id] = { ok: false, message: unit === 'LOT' ? 'Informe o lote.' : 'Informe o risco.' }; return; }
        if (unit !== 'LOT' && !body.stop_distance) { next[a.id] = { ok: false, message: stopWrong ? 'Stop do lado errado.' : 'Esperando o stop (ATR do gráfico).' }; return; }
        if (kind !== 'MARKET' && !body.entry) { next[a.id] = { ok: false, message: 'Informe o preço da pendente.' }; return; }
        try { next[a.id] = await post<Plan>(a.api, '/api/order/plan', body, 6000); } catch (e) { next[a.id] = { ok: false, message: e instanceof Error ? e.message : 'Conta sem resposta.' }; }
      }));
      if (id === planTick.current) setPlans(next);
    };
    const t = window.setTimeout(() => void run(), 250);
    // Mercado: o preço anda, o plano é refeito de tempos em tempos.
    const again = kind === 'MARKET' ? window.setInterval(() => void run(), 3000) : 0;
    return () => { window.clearTimeout(t); if (again) window.clearInterval(again); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planKey, connected, quote !== null]);

  const primary = exec[0] ? plans[exec[0].id] : undefined;
  const riskMoney = unit === 'USD' ? riskValue : primary?.ok ? primary.loss ?? null : null;

  // Trava do dia: quanto sobra em cada conta.
  const planOf = (a: ExecAccount) => dayPlans?.find((d) => d.base === a.api) ?? null;
  const roomIssues = exec.flatMap((a) => {
    const d = planOf(a); const p = plans[a.id];
    if (!d) return [];
    if (d.status === 'none') return d.required ? [`${a.name}: defina o risco do dia antes de operar.`] : [];
    if (d.status === 'locked') return [`${a.name}: conta travada até amanhã.`];
    const lossHere = p?.ok ? p.loss ?? null : unit === 'USD' ? riskValue : null;
    if (d.status === 'active' && d.room !== null && lossHere !== null && lossHere > d.room + 0.5) return [`${a.name}: essa entrada arrisca ${usd(lossHere)}, sobram ${usd(d.room)} hoje.`];
    return [];
  });
  const guardVerdict = guard.enabled ? checkGuard(guard, guardTrades, Date.now() / 1000 + serverOffset, { stop: distFor(buyNow), riskMoney }) : null;
  const planErrors = exec.flatMap((a) => (plans[a.id] && !plans[a.id].ok ? [`${a.name}: ${plans[a.id].message}`] : []));
  const planWarns = exec.flatMap((a) => (plans[a.id]?.ok && plans[a.id].warn ? [`${exec.length > 1 ? `${a.name}: ` : ''}${plans[a.id].warn}`] : []));
  const blockers = [...(exec.length ? [] : [accounts.length ? 'Escolha pelo menos uma conta para a ordem.' : 'Sem conta de operação: adicione o MT5 da sua mesa ou corretora.']), ...roomIssues, ...(guardVerdict && !guardVerdict.ok ? [guardVerdict.reason ?? 'Guarda-costas bloqueou.'] : [])];
  const ready = connected && quote !== null && !blockers.length && exec.every((a) => plans[a.id]?.ok);

  // ---------- prévia no gráfico ----------
  const previewRef = useRef<BoletaPreview | null>(null);
  const previewData: BoletaPreview | null = (() => {
    if (!(showPreview || hover !== null) || !quote) return null;
    const e = entryFor(buyNow); const d = distFor(buyNow);
    if (e === null || d === null) return null;
    const stop = buyNow ? e - d : e + d;
    const tp = rr ? (buyNow ? e + d * rr : e - d * rr) : null;
    const loss = primary?.ok ? primary.loss ?? null : riskMoney;
    const per = loss && d > 0 ? loss / d : null;
    const lots = exec.map((a) => plans[a.id]).filter((p): p is Plan => Boolean(p?.ok && p.volume)).map((p) => lotText(p.volume!));
    return { symbol, buy: buyNow, entry: e, stop, tp, risk: loss, target: loss && rr ? (primary?.ok && primary.reward ? primary.reward : loss * rr) : null, auto: stopMode === 'auto', perPrice: per, kind, lot: lots.join(' + '), digits };
  })();
  const previewSig = previewData ? JSON.stringify(previewData) : '';
  useEffect(() => {
    previewRef.current = previewData;
    window.dispatchEvent(new CustomEvent('apex:boleta-preview', { detail: previewData }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewSig]);
  useEffect(() => {
    const ask = () => window.dispatchEvent(new CustomEvent('apex:boleta-preview', { detail: previewRef.current }));
    window.addEventListener('apex:boleta-preview-ask', ask);
    return () => { window.removeEventListener('apex:boleta-preview-ask', ask); window.dispatchEvent(new CustomEvent('apex:boleta-preview', { detail: null })); };
  }, []);

  // Linhas arrastadas no gráfico voltam para a boleta.
  const dragState = useRef({ buy: buyNow, entry: entryFor(buyNow), dist: distFor(buyNow), quote });
  dragState.current = { buy: buyNow, entry: entryFor(buyNow), dist: distFor(buyNow), quote };
  useEffect(() => {
    const on = (event: Event) => {
      const d = (event as CustomEvent<{ symbol: string; kind: PreviewDragKind; price: number }>).detail;
      if (!d || d.symbol !== symbol) return;
      const s = dragState.current;
      const price = Number(d.price.toFixed(digits));
      setConfirm(null);
      if (d.kind === 'stop') {
        if (s.entry !== null && (s.buy ? price < s.entry : price > s.entry)) { setStopMode('price'); setStopPrice(String(price)); }
      } else if (d.kind === 'tp') {
        if (s.entry !== null && s.dist) { const v = Math.abs(price - s.entry) / s.dist; if ((s.buy ? price > s.entry : price < s.entry) && v >= 0.2) { setRr(Math.round(v * 10) / 10); setRrCustom(true); } }
      } else if (d.kind === 'entry' && s.quote) {
        // Arrastou a entrada: vira pendente. Abaixo do preço na compra = limite; acima = stop (e o contrário na venda).
        const ref = s.buy ? s.quote.ask : s.quote.bid;
        const better = s.buy ? price < ref : price > ref;
        if (stopMode === 'price' && s.entry !== null) { const sp = num(stopPrice); if (sp) setStopPrice(String(Number((sp + (price - s.entry)).toFixed(digits)))); }
        setKind(better ? 'LIMIT' : 'STOP'); setEntry(String(price)); setSide(s.buy);
      }
    };
    window.addEventListener('apex:boleta-preview-drag', on);
    return () => window.removeEventListener('apex:boleta-preview-drag', on);
  }, [symbol, digits, stopMode, stopPrice]);

  // ---------- enviar ----------
  const send = useCallback(async (buy: boolean) => {
    setSending(true); setResults(null); setConfirm(null); setFollow({});
    followStops.current.forEach((fn) => fn()); followStops.current = [];
    const started = performance.now();
    const market = kind === 'MARKET';
    const list = await Promise.all(exec.map(async (a): Promise<SendResult> => {
      try {
        const r = await post<BridgeResult>(a.api, '/api/bridge/entry', bodyRef.current(a, buy), 20000);
        return { account: a, ok: r.ok, text: r.message, ticket: r.ticket };
      } catch (e) { return { account: a, ok: false, text: e instanceof Error ? e.message : 'Falha ao enviar.' }; }
    }));
    const ms = Math.round(performance.now() - started);
    setResults({ at: ms, list });
    setSending(false);
    if (market) for (const r of list) {
      if (r.ok && r.ticket) followStops.current.push(followPosition(r.account, r.ticket, (text) => setFollow((f) => ({ ...f, [r.account.id]: text }))));
    }
    if (list.some((r) => r.ok)) {
      onExecuted();
      // Stop e entrada digitados valem para UMA ordem: a próxima começa limpa.
      setStopMode('auto'); setStopPrice(''); setKind('MARKET'); setEntry('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [execKey, kind]);

  const request = (buy: boolean) => {
    setSide(buy); setResults(null);
    if (!ready) return;
    const checklist = guard.enabled && guard.checklistOn && guard.checklist.length > 0;
    if (checklist) { setChecks(guard.checklist.map(() => false)); setConfirm(buy); return; }
    if (oneClick) void send(buy); else setConfirm(buy);
  };
  const requestRef = useRef(request);
  requestRef.current = request;

  const actOn = async (action: 'BE' | 'PARTIAL' | 'CLOSE' | 'CANCEL', ask?: string) => {
    if (ask && !window.confirm(ask)) return;
    setSending(true); setResults(null);
    const list = await Promise.all(exec.map(async (a): Promise<SendResult> => {
      try { const r = await post<BridgeResult>(a.api, '/api/bridge/action', { symbol, action }); return { account: a, ok: r.ok, text: r.message }; }
      catch (e) { return { account: a, ok: false, text: e instanceof Error ? e.message : 'Falha.' }; }
    }));
    setResults({ at: 0, list }); setSending(false); onExecuted();
  };

  // Atalhos: Shift+B compra, Shift+S vende (fora de campos de texto); paleta de comandos.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (!e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || (t && (/INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable))) return;
      if (e.code === 'KeyB') { e.preventDefault(); requestRef.current(true); }
      if (e.code === 'KeyS') { e.preventDefault(); requestRef.current(false); }
    };
    const onQuick = (e: Event) => { const d = (e as CustomEvent<{ buy: boolean; symbol: string }>).detail; if (d && d.symbol === symbol) requestRef.current(d.buy); };
    const onAction = (e: Event) => { const d = (e as CustomEvent<{ action: 'BE' | 'PARTIAL' | 'CLOSE' | 'CANCEL'; symbol: string }>).detail; if (d && d.symbol === symbol) void actOn(d.action, `Confirmar ${d.action} em ${symbol}?`); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('apex:quick-trade', onQuick);
    window.addEventListener('apex:boleta-action', onAction);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('apex:quick-trade', onQuick); window.removeEventListener('apex:boleta-action', onAction); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, execKey]);

  // Pílula do gráfico (compra/venda rápida) continua recebendo o preço da boleta.
  useEffect(() => {
    const detail = { symbol, bid: quote?.bid ?? null, ask: quote?.ask ?? null, digits, ready, oneClick };
    window.dispatchEvent(new CustomEvent('apex:boleta-quote', { detail }));
    const ask = () => window.dispatchEvent(new CustomEvent('apex:boleta-quote', { detail }));
    window.addEventListener('apex:boleta-quote-ask', ask);
    return () => window.removeEventListener('apex:boleta-quote-ask', ask);
  }, [symbol, quote, digits, ready, oneClick]);
  useEffect(() => () => { window.dispatchEvent(new CustomEvent('apex:boleta-quote', { detail: null })); }, []);

  const toggleAccount = (id: string) => {
    setConfirm(null);
    if (execIds.includes(id)) { if (execIds.length > 1) onExecIds(execIds.filter((x) => x !== id)); }
    else onExecIds([...execIds, id]);
  };

  // ---------- desenho ----------
  const spread = quote ? Math.round((quote.ask - quote.bid) * 10 ** digits) : null;
  const sumLoss = exec.reduce((s, a) => s + (plans[a.id]?.ok ? plans[a.id].loss ?? 0 : 0), 0);
  const sumGain = exec.reduce((s, a) => s + (plans[a.id]?.ok ? plans[a.id].reward ?? 0 : 0), 0);
  const lots = exec.map((a) => ({ a, p: plans[a.id] }));
  const kindLabel = (buy: boolean) => (kind === 'MARKET' ? (buy ? 'COMPRAR' : 'VENDER') : `${buy ? 'COMPRA' : 'VENDA'} ${kind === 'LIMIT' ? 'LIMITE' : 'STOP'}`);
  const sidePrice = (buy: boolean) => (kind === 'MARKET' ? (quote ? br(buy ? quote.ask : quote.bid, digits) : '—') : entryValue !== null ? br(entryValue, digits) : 'preço?');
  const stopInfo = (() => {
    const d = distFor(buyNow);
    if (stopMode === 'price') return stopWrong ? 'Stop do lado errado para esta direção.' : d ? `Distância ${br(d, digits)} do preço de entrada.` : 'Digite o preço ou arraste a linha STOP no gráfico.';
    return atr === null ? 'Calculando o ATR do gráfico…' : `${String(atrMult).replace('.', ',')} × ATR(14) M15 = ${br(atr * atrMult, digits)} do preço de entrada.`;
  })();
  const accentFor = exec[0]?.color ?? 'var(--b-accent)';

  if (mini) {
    return (
      <section className="boleta-card boleta-mini bx-mini" aria-label="Boleta recolhida" style={{ '--acct': accentFor } as CSSProperties}>
        <button className="b-icon" onClick={onExpand} title="Abrir a boleta" aria-label="Abrir a boleta"><ChevronLeft size={16} /></button>
        <span className={`boleta-mini-dot ${ready ? 'ok' : 'off'}`} title={ready ? 'Pronta para enviar' : blockers[0] ?? planErrors[0] ?? 'Calculando…'} />
        <span className="boleta-mini-sym" title={symbol}>{symbol}</span>
        <button className="boleta-mini-side buy" disabled={sending || !ready} title={`Comprar ${quote ? br(quote.ask, digits) : ''}`} onClick={() => request(true)}>C</button>
        <button className="boleta-mini-side sell" disabled={sending || !ready} title={`Vender ${quote ? br(quote.bid, digits) : ''}`} onClick={() => request(false)}>V</button>
        <i className="boleta-mini-sep" />
        <button className="boleta-mini-btn" disabled={sending} title="Zero a zero" onClick={() => void actOn('BE')}>BE</button>
        <button className="boleta-mini-btn" disabled={sending} title="Parcial 50%" onClick={() => void actOn('PARTIAL')}>50%</button>
        <button className="boleta-mini-btn close" disabled={sending} title={`Fechar ${symbol}`} onClick={() => void actOn('CLOSE', `Fechar as posições de ${symbol}?`)}><X size={14} /></button>
        <span className="boleta-mini-fill" />
        <button className="b-icon" aria-label="Fechar boleta" title="Fechar a boleta" onClick={onClose}><X size={13} /></button>
      </section>
    );
  }

  return (
    <section className="boleta-card bx" aria-label="Boleta" style={{ '--acct': accentFor } as CSSProperties}>
      <header className="bx-head">
        <SymbolIcon symbol={symbol} size={26} />
        <div className="bx-title">
          <strong>{symbol}</strong>
          <span>{chartName ? <>gráfico <b>{chartName}</b> · </> : null}spread <b className="mono">{spread ?? '—'}</b></span>
        </div>
        <button className={`bx-icon ${showPreview ? 'on' : ''}`} aria-pressed={showPreview} onClick={() => setShowPreview((v) => !v)}
          title={showPreview ? 'Prévia no gráfico ligada: entrada, stop e alvo aparecem antes de enviar (dá para arrastar)' : 'Mostrar entrada, stop e alvo no gráfico antes de enviar'}
          aria-label="Prévia no gráfico">{showPreview ? <Eye size={15} /> : <EyeOff size={15} />}</button>
        {onMinimize && <button className="bx-icon" aria-label="Recolher boleta" title="Recolher" onClick={onMinimize}><ChevronRight size={15} /></button>}
        <button className="bx-icon" aria-label="Fechar boleta" title="Fechar a boleta" onClick={onClose}><X size={15} /></button>
      </header>

      <div className="bx-accounts" role="group" aria-label="Contas que recebem a ordem">
        <span className="bx-label">Executar em</span>
        <div className="bx-acct-list">
          {accounts.map((a) => {
            const on = execIds.includes(a.id); const d = planOf(a); const p = plans[a.id];
            return (
              <button key={a.id} className={`bx-acct ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => toggleAccount(a.id)} style={{ '--c': a.color } as CSSProperties}
                title={on ? `${a.name} recebe a ordem (clique para tirar)` : `Mandar a ordem também para ${a.name}`}>
                <i />
                <span className="bx-acct-name">{a.name}</span>
                {a.chartOnly && !on && <span className="bx-acct-room">gráfico</span>}
                {on && p?.ok && p.volume ? <span className="mono bx-acct-lot">{lotText(p.volume)}</span> : null}
                {d?.status === 'active' && d.room !== null ? <span className="bx-acct-room" title="Quanto sobra do risco de hoje">{usd(d.room)}</span> : d?.status === 'locked' ? <span className="bx-acct-room bad">travada</span> : d?.status === 'none' && d.required ? <span className="bx-acct-room warn">sem plano</span> : null}
              </button>
            );
          })}
          {!accounts.length && <span className="bx-muted">Nenhuma conta de operação. Em Configurações › Contas e MT5, adicione o MT5 da sua mesa ou corretora (a OANDA fica como “Só gráfico”).</span>}
        </div>
      </div>

      <div className="bx-sides">
        <button className={`bx-side sell ${!buyNow && (showPreview || hover !== null) ? 'pv' : ''} ${confirm === false ? 'armed' : ''}`} disabled={sending}
          onMouseEnter={() => setHover(false)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(false)} onBlur={() => setHover(null)} onClick={() => request(false)}>
          <span>{kindLabel(false)}</span><b className="mono">{sidePrice(false)}</b>
        </button>
        <div className="bx-lot" title="Lote que sai (por conta)">
          <b className="mono">{primary?.ok && primary.volume ? lotText(primary.volume) : '—'}</b>
          <span>{exec.length > 1 ? `+${exec.length - 1} conta${exec.length > 2 ? 's' : ''}` : 'lote'}</span>
        </div>
        <button className={`bx-side buy ${buyNow && (showPreview || hover !== null) ? 'pv' : ''} ${confirm === true ? 'armed' : ''}`} disabled={sending}
          onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(true)} onBlur={() => setHover(null)} onClick={() => request(true)}>
          <span>{kindLabel(true)}</span><b className="mono">{sidePrice(true)}</b>
        </button>
      </div>

      <div className="bx-seg" role="group" aria-label="Tipo de ordem">
        {(['MARKET', 'LIMIT', 'STOP'] as Kind[]).map((k) => (
          <button key={k} className={kind === k ? 'on' : ''} aria-pressed={kind === k}
            onClick={() => { setKind(k); setConfirm(null); if (k !== 'MARKET' && !entry && quote) setEntry(String(Number(((quote.bid + quote.ask) / 2).toFixed(digits)))); }}>
            {k === 'MARKET' ? 'Mercado' : k === 'LIMIT' ? 'Limite' : 'Stop'}
          </button>
        ))}
      </div>
      {kind !== 'MARKET' && <label className="bx-field">
        <span>Preço da {kind === 'LIMIT' ? 'limite' : 'stop'} <small>ou arraste a linha de entrada</small></span>
        <input className="mono" inputMode="decimal" value={entry} onChange={(e) => { setEntry(e.target.value); setConfirm(null); }} placeholder="preço" />
      </label>}

      <div className="bx-block">
        <div className="bx-row-head">
          <span className="bx-label">{unit === 'LOT' ? 'Lote fixo' : 'Risco'}</span>
          <div className="bx-units" role="group" aria-label="Unidade do risco">
            {(['USD', 'PCT', 'LOT'] as Unit[]).map((u) => <button key={u} className={unit === u ? 'on' : ''} aria-pressed={unit === u} onClick={() => { setUnit(u); setConfirm(null); }}>{u === 'USD' ? 'US$' : u === 'PCT' ? '%' : 'lote'}</button>)}
          </div>
        </div>
        {unit === 'LOT' ? <>
          <input className="bx-big mono" inputMode="decimal" aria-label="Lote fixo" value={lot} onChange={(e) => { setLot(e.target.value); setConfirm(null); }} />
          <p className="bx-note">Lote fixo: o risco depende do stop. Prefira o risco em US$.</p>
        </> : <>
          <div className="bx-big-row">
            <span className="bx-prefix">{unit === 'USD' ? 'US$' : '%'}</span>
            <input className="bx-big mono" inputMode="decimal" aria-label="Risco" value={risk} onChange={(e) => { setRisk(e.target.value); setConfirm(null); }} />
            {unit === 'PCT' && riskMoney !== null && <span className="bx-eq mono">= {usd(riskMoney)}</span>}
          </div>
          <div className="bx-chips">
            {(unit === 'USD' ? RISKS : PCTS).map((v) => {
              const over = unit === 'USD' && exec.some((a) => { const d = planOf(a); return d?.status === 'active' && d.room !== null && v > d.room + 0.5; });
              return <button key={v} className={`${num(risk) === v ? 'on' : ''} ${over ? 'over' : ''}`} aria-pressed={num(risk) === v} title={over ? 'Passa do que sobra do risco de hoje' : undefined}
                onClick={() => { setRisk(String(v)); setConfirm(null); }}>{unit === 'USD' ? v : `${String(v).replace('.', ',')}%`}</button>;
            })}
          </div>
        </>}
      </div>

      <div className="bx-block">
        <div className="bx-row-head">
          <span className="bx-label">Stop</span>
          <div className="bx-units" role="group" aria-label="Como definir o stop">
            <button className={stopMode === 'auto' ? 'on' : ''} aria-pressed={stopMode === 'auto'} onClick={() => { setStopMode('auto'); setConfirm(null); }}>Auto</button>
            <button className={stopMode === 'price' ? 'on' : ''} aria-pressed={stopMode === 'price'} onClick={() => { setStopMode('price'); setConfirm(null); const d = distFor(buyNow); const e = entryFor(buyNow); if (!stopPrice && d && e !== null) setStopPrice(String(Number((buyNow ? e - d : e + d).toFixed(digits)))); }}>Preço</button>
          </div>
        </div>
        {stopMode === 'auto' ? <div className="bx-chips">
          {[1, 1.5, 2, 3].map((m) => <button key={m} className={atrMult === m ? 'on' : ''} aria-pressed={atrMult === m} onClick={() => { setAtrMult(m); setConfirm(null); }}>{String(m).replace('.', ',')}× ATR</button>)}
        </div> : <input className={`bx-input mono ${stopWrong ? 'bad' : ''}`} inputMode="decimal" aria-label="Preço do stop" value={stopPrice} onChange={(e) => { setStopPrice(e.target.value); setConfirm(null); }} placeholder="preço do stop" />}
        <p className={`bx-note ${stopWrong ? 'bad' : ''}`}>{stopInfo}</p>
      </div>

      <div className="bx-block">
        <div className="bx-row-head">
          <span className="bx-label">Alvo</span>
          {rr && rrCustom && !RRS.includes(rr) && <span className="bx-tag">1:{String(rr).replace('.', ',')} pelo gráfico</span>}
        </div>
        <div className="bx-chips">
          <button className={rr === null ? 'on' : ''} aria-pressed={rr === null} onClick={() => { setRr(null); setRrCustom(false); setConfirm(null); }}>sem</button>
          {RRS.map((v) => <button key={v} className={rr === v ? 'on' : ''} aria-pressed={rr === v} onClick={() => { setRr(v); setRrCustom(false); setConfirm(null); }}>1:{String(v).replace('.', ',')}</button>)}
        </div>
      </div>

      <div className="bx-sum" aria-live="polite">
        {rr !== null && <div className="bx-rr" title={`Risco : retorno = 1 : ${String(rr).replace('.', ',')}`} aria-hidden="true"><i className="l" style={{ flex: 1 }} /><i className="g" style={{ flex: rr }} /></div>}
        <div><span>Perde no stop{exec.length > 1 ? ` · ${exec.length} contas` : ''}</span><b className="mono neg">{sumLoss ? `−${usd(sumLoss)}` : riskMoney ? `−${usd(riskMoney)}` : '—'}</b></div>
        <div><span>Ganha no alvo{exec.length > 1 ? ` · ${exec.length} contas` : ''}</span><b className="mono pos">{rr === null ? 'sem alvo' : sumGain ? `+${usd(sumGain)}` : riskMoney ? `+${usd(riskMoney * rr)}` : '—'}</b></div>
        <div className="bx-sum-lots">{lots.map(({ a, p }) => <span key={a.id} style={{ '--c': a.color } as CSSProperties}><i />{a.name} <b className="mono">{p?.ok && p.volume ? lotText(p.volume) : '…'}</b></span>)}</div>
      </div>

      {(blockers.length > 0 || planErrors.length > 0) && <div className="bx-alert" role="status">
        {[...blockers, ...planErrors.filter((t) => !t.includes('Esperando'))].slice(0, 3).map((t) => <span key={t}>{t}</span>)}
        {exec.some((a) => planOf(a)?.status === 'none' && planOf(a)?.required) && <button className="bx-fix" onClick={() => window.dispatchEvent(new CustomEvent('apex:open-dayplan'))}>Definir o risco do dia</button>}
      </div>}
      {planWarns.length > 0 && !blockers.length && <div className="bx-warn" role="status">{planWarns.slice(0, 2).map((t) => <span key={t}>{t}</span>)}</div>}
      {guardVerdict?.ok && !blockers.length && <div className="bx-ok"><Check size={13} />{guardVerdict.info}</div>}

      {confirm !== null && <div className="bx-confirm">
        <strong>{confirm ? 'Comprar' : 'Vender'} {symbol}?</strong>
        {exec.map((a) => { const p = plans[a.id]; return <span key={a.id}>{a.name}: lote <b className="mono">{p?.ok && p.volume ? lotText(p.volume) : '—'}</b> · perde <b className="mono">{p?.ok && p.loss ? usd(p.loss) : '—'}</b>{p?.ok && p.reward ? <> · ganha <b className="mono">{usd(p.reward)}</b></> : null}</span>; })}
        {guard.enabled && guard.checklistOn && guard.checklist.length > 0 && <div className="bx-checklist" role="group" aria-label="Checklist antes da entrada">
          {guard.checklist.map((item, i) => <label key={item}><input type="checkbox" checked={Boolean(checks[i])} onChange={(e) => setChecks((c) => { const n = guard.checklist.map((_, k) => Boolean(c[k])); n[i] = e.target.checked; return n; })} />{item}</label>)}
        </div>}
        <div className="bx-confirm-row">
          <button className="bx-ghost" onClick={() => setConfirm(null)}>Cancelar</button>
          <button className={`bx-go ${confirm ? 'buy' : 'sell'}`} disabled={sending || (guard.enabled && guard.checklistOn && guard.checklist.length > 0 && !guard.checklist.every((_, i) => checks[i]))} onClick={() => void send(confirm)}>{sending ? 'Enviando…' : 'Confirmar'}</button>
        </div>
      </div>}

      {results && <div className="bx-results" role="status">
        {results.list.map((r) => <span key={r.account.id} className={r.ok ? 'ok' : 'err'}>{r.ok ? <Check size={13} /> : <X size={13} />}<span><b>{r.account.name}</b> {r.text}{follow[r.account.id] && <em className="bx-follow">{follow[r.account.id]}</em>}</span></span>)}
        {results.at > 0 && <small>{results.at} ms</small>}
      </div>}

      <div className="bx-foot-row">
        <button className={`bx-toggle ${oneClick ? 'on' : ''}`} aria-pressed={oneClick} onClick={() => { setOneClick((v) => !v); setConfirm(null); }}
          title={oneClick ? '1 clique LIGADO: Comprar/Vender envia na hora' : '1 clique desligado: pede confirmação'}><Zap size={13} />1 clique</button>
        <span className="bx-keys mono" title="Atalhos fora dos campos de texto">Shift+B · Shift+S</span>
      </div>

      <div className="bx-manage" role="group" aria-label={`Gerenciar ${symbol}`}>
        <button disabled={sending} onClick={() => void actOn('BE')} title="Stop na entrada (não piora stop existente)">0 a 0</button>
        <button disabled={sending} onClick={() => void actOn('PARTIAL')} title="Fecha 50% de cada posição">Parcial</button>
        <button disabled={sending} onClick={() => void actOn('CANCEL', `Cancelar as pendentes de ${symbol}?`)} title="Cancela as pendentes deste ativo">Cancelar</button>
        <button disabled={sending} className="danger" onClick={() => void actOn('CLOSE', `Fechar as posições de ${symbol}${exec.length > 1 ? ` em ${exec.length} contas` : ''}?`)} title="Fecha as posições deste ativo">Fechar {symbol}</button>
      </div>
      <footer className="bx-foot">Direto no MT5, sem EA · lote pelo risco · Trava do dia e Guarda-costas valem aqui</footer>
    </section>
  );
}
