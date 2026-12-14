import { useEffect, useMemo, useRef, useState } from 'react';
import { buildProfile, MOODS } from '../lib/traderProfile';
import { enableGuardRule, loadGuard } from '../lib/guard';
import { loadSessions } from './ChartOverlays';
import type { CSSProperties, MouseEvent as ReactMouseEvent, ReactNode, RefObject } from 'react';
import { ChevronLeft, ChevronRight, NotebookPen, RefreshCw, Star, X } from 'lucide-react';
import type { HistoryTrade } from '../lib/types';
import TradeChart from './TradeChart';

const API_DEFAULT = 'http://127.0.0.1:8765';
const PERIODS: [number, string][] = [[7, '7D'], [30, '30D'], [90, '90D'], [180, '6M'], [365, '1A'], [3650, 'Tudo']];
const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

/** Diário de cada operação (fica no computador, por conta). */
interface JournalEntry { note: string; tags: string[]; rating: number; mood?: string; plan?: 'yes' | 'no' }
type Journal = Record<string, JournalEntry>;

interface Props {
  /** Card das regras da mesa (perda diária/máxima, meta, consistência). */
  propSlot?: ReactNode;
  connected: boolean;
  accountId: string;
  serverOffset: number;
  timezone: string;
  onOpenSymbol: (symbol: string) => void;
  /** Várias contas: conector da conta mostrada e botões para trocar. */
  apiBase?: string;
  accounts?: { id: string; name: string; color: string }[];
  accountSel?: string;
  onAccountSel?: (id: string) => void;
}

const fmtMoney = (value: number, signed = true) => `${signed ? (value > 0 ? '+' : value < 0 ? '−' : '') : value < 0 ? '−' : ''}${Math.abs(value).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtShort = (value: number) => {
  const a = Math.abs(value);
  const s = a >= 10000 ? `${(a / 1000).toFixed(1)}k` : a >= 1000 ? `${(a / 1000).toFixed(2)}k` : a.toFixed(a >= 100 ? 0 : 2);
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${s}`;
};
const pct = (value: number) => `${value.toFixed(1).replace('.', ',')}%`;
const tone = (value: number) => (value > 0 ? 'pos' : value < 0 ? 'neg' : '');

function duration(seconds: number): string {
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const m = Math.floor(seconds / 60);
  if (m < 60) return `${m}min`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h${String(m % 60).padStart(2, '0')}` : `${Math.floor(h / 24)}d ${h % 24}h`;
}

function loadJournal(key: string): Journal {
  try { const raw = JSON.parse(localStorage.getItem(key) ?? '{}') as Journal; return raw && typeof raw === 'object' ? raw : {}; } catch { return {}; }
}

/** Partes de data/hora no fuso escolhido, a partir do horário do servidor. */
function makeClock(serverOffset: number, timezone: string) {
  let parts: Intl.DateTimeFormat;
  try { parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short' }); } catch { parts = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short' }); }
  const days: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return (serverTime: number) => {
    const map: Record<string, string> = {};
    for (const p of parts.formatToParts(new Date((serverTime - serverOffset) * 1000))) map[p.type] = p.value;
    return { key: `${map.year}-${map.month}-${map.day}`, year: Number(map.year), month: Number(map.month) - 1, day: Number(map.day), hour: Number(map.hour) % 24, weekday: days[map.weekday] ?? 0 };
  };
}

interface Stats {
  net: number; count: number; wins: number; losses: number; winRate: number; profitFactor: number | null;
  avgWin: number; avgLoss: number; payoff: number | null; expectancy: number; best: number; worst: number;
  maxWinStreak: number; maxLossStreak: number; avgHold: number; commission: number;
}

function computeStats(trades: HistoryTrade[]): Stats {
  const wins = trades.filter((t) => t.net > 0);
  const losses = trades.filter((t) => t.net < 0);
  const gross = wins.reduce((s, t) => s + t.net, 0);
  const lossSum = losses.reduce((s, t) => s + t.net, 0);
  const avgWin = wins.length ? gross / wins.length : 0;
  const avgLoss = losses.length ? lossSum / losses.length : 0;
  let streak = 0; let maxWin = 0; let maxLoss = 0;
  for (const t of [...trades].sort((a, b) => a.close_time - b.close_time)) {
    if (t.net > 0) streak = streak > 0 ? streak + 1 : 1; else if (t.net < 0) streak = streak < 0 ? streak - 1 : -1; else streak = 0;
    maxWin = Math.max(maxWin, streak); maxLoss = Math.max(maxLoss, -streak);
  }
  return {
    net: gross + lossSum, count: trades.length, wins: wins.length, losses: losses.length,
    winRate: trades.length ? (wins.length / trades.length) * 100 : 0,
    profitFactor: lossSum < 0 ? gross / -lossSum : null,
    avgWin, avgLoss, payoff: avgLoss < 0 ? avgWin / -avgLoss : null,
    expectancy: trades.length ? (gross + lossSum) / trades.length : 0,
    best: trades.reduce((m, t) => Math.max(m, t.net), 0), worst: trades.reduce((m, t) => Math.min(m, t.net), 0),
    maxWinStreak: maxWin, maxLossStreak: maxLoss,
    avgHold: trades.length ? trades.reduce((s, t) => s + (t.close_time - t.open_time), 0) / trades.length : 0,
    commission: trades.reduce((s, t) => s + t.commission + t.fee, 0),
  };
}

type Tip = { x: number; y: number; content: ReactNode } | null;

/** Largura real do bloco: os gráficos desenham em pixels (texto não estica com a tela). */
function useWidth<T extends HTMLElement>(fallback: number): [RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => { const w = Math.round(entries[0]?.contentRect.width ?? 0); if (w > 40) setWidth(w); });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

function Tile({ label, value, sub, className = '', hero = false }: { label: string; value: ReactNode; sub?: ReactNode; className?: string; hero?: boolean }) {
  return <div className={`db-tile ${hero ? 'hero' : ''}`}><span className="db-tile-label">{label}</span><b className={className}>{value}</b>{sub && <small>{sub}</small>}</div>;
}

/** Curva de capital: linha + área até o zero, cruz e dica ao passar o mouse. */
function EquityCurve({ points, onTip, height = 240, emptyText }: { points: { t: number; v: number; label: string; net: number }[]; onTip: (tip: Tip) => void; height?: number; emptyText?: string }) {
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [box, W] = useWidth<HTMLDivElement>(800);
  const H = height; const P = { l: 56, r: 12, t: 12, b: 24 };
  if (points.length < 2) return <div ref={box} className="db-empty-chart">{emptyText ?? 'Feche pelo menos 2 operações no período para ver a curva.'}</div>;
  const values = points.map((p) => p.v);
  const min = Math.min(0, ...values); const max = Math.max(0, ...values);
  const span = max - min || 1;
  const x = (i: number) => P.l + (i / (points.length - 1)) * (W - P.l - P.r);
  const y = (v: number) => P.t + (1 - (v - min) / span) * (H - P.t - P.b);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const area = `${line}L${x(points.length - 1).toFixed(1)},${y(0).toFixed(1)}L${x(0).toFixed(1)},${y(0).toFixed(1)}Z`;
  const ticks = [min, min + span / 2, max];
  const last = points[points.length - 1].v;
  const color = last >= 0 ? 'var(--db-pos)' : 'var(--db-neg)';
  const move = (event: ReactMouseEvent<SVGSVGElement>) => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    const px = ((event.clientX - rect.left) / rect.width) * W;
    const i = Math.max(0, Math.min(points.length - 1, Math.round(((px - P.l) / (W - P.l - P.r)) * (points.length - 1))));
    setHover(i);
    const p = points[i];
    onTip({ x: event.clientX, y: event.clientY, content: <><b>{p.label}</b><span>Acumulado <b className={tone(p.v)}>{fmtMoney(p.v)}</b></span><span>Operação <b className={tone(p.net)}>{fmtMoney(p.net)}</b></span></> });
  };
  return (
    <div ref={box}><svg ref={ref} className="db-svg" width={W} height={H} viewBox={`0 0 ${W} ${H}`} onMouseMove={move} onMouseLeave={() => { setHover(null); onTip(null); }} role="img" aria-label={`Curva de capital: ${fmtMoney(last)} no período`}>
      {ticks.map((v, i) => <g key={i}><line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} className="db-grid" /><text x={P.l - 8} y={y(v) + 4} className="db-axis" textAnchor="end">{fmtShort(v)}</text></g>)}
      <line x1={P.l} x2={W - P.r} y1={y(0)} y2={y(0)} className="db-zero" />
      <path d={area} fill={color} opacity={0.12} />
      <path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      {hover !== null && <><line x1={x(hover)} x2={x(hover)} y1={P.t} y2={H - P.b} className="db-cross" /><circle cx={x(hover)} cy={y(points[hover].v)} r={4.5} fill={color} stroke="var(--db-surface)" strokeWidth={2} /></>}
      <text x={P.l} y={H - 6} className="db-axis">{points[0].label}</text>
      <text x={W - P.r} y={H - 6} className="db-axis" textAnchor="end">{points[points.length - 1].label}</text>
    </svg></div>
  );
}

/** Barras divergentes (lucro acima / prejuízo abaixo do zero) com dica por barra. */
function PnlBars({ data, onTip }: { data: { label: string; net: number; count: number; winRate: number }[]; onTip: (tip: Tip) => void }) {
  const [box, W] = useWidth<HTMLDivElement>(360);
  const H = 150; const P = { l: 6, r: 6, t: 10, b: 20 };
  const maxAbs = Math.max(1, ...data.map((d) => Math.abs(d.net)));
  const hasNeg = data.some((d) => d.net < 0); const hasPos = data.some((d) => d.net > 0);
  const zeroY = hasNeg && hasPos ? P.t + (H - P.t - P.b) / 2 : hasNeg ? P.t : H - P.b;
  const scale = (hasNeg && hasPos ? (H - P.t - P.b) / 2 : H - P.t - P.b) / maxAbs;
  const slot = (W - P.l - P.r) / data.length; const bw = Math.max(4, Math.min(26, slot - 4));
  return (
    <div ref={box}><svg className="db-svg" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Resultado por período">
      <line x1={P.l} x2={W - P.r} y1={zeroY} y2={zeroY} className="db-zero" />
      {data.map((d, i) => {
        const cx = P.l + slot * i + slot / 2;
        const h = Math.max(d.count ? 2 : 0, Math.abs(d.net) * scale);
        const yTop = d.net >= 0 ? zeroY - h : zeroY;
        const r = Math.min(4, h / 2, bw / 2);
        // Ponta arredondada só no lado de fora; base reta no zero.
        const path = d.net >= 0
          ? `M${cx - bw / 2},${zeroY}V${yTop + r}Q${cx - bw / 2},${yTop} ${cx - bw / 2 + r},${yTop}H${cx + bw / 2 - r}Q${cx + bw / 2},${yTop} ${cx + bw / 2},${yTop + r}V${zeroY}Z`
          : `M${cx - bw / 2},${zeroY}V${zeroY + h - r}Q${cx - bw / 2},${zeroY + h} ${cx - bw / 2 + r},${zeroY + h}H${cx + bw / 2 - r}Q${cx + bw / 2},${zeroY + h} ${cx + bw / 2},${zeroY + h - r}V${zeroY}Z`;
        return (
          <g key={d.label}>
            {d.count > 0 && <path d={path} fill={d.net >= 0 ? 'var(--db-pos)' : 'var(--db-neg)'} />}
            <rect x={P.l + slot * i} y={0} width={slot} height={H} fill="transparent"
              onMouseMove={(event) => onTip({ x: event.clientX, y: event.clientY, content: <><b>{d.label}</b>{d.count ? <><span>Resultado <b className={tone(d.net)}>{fmtMoney(d.net)}</b></span><span>{d.count} operaç{d.count === 1 ? 'ão' : 'ões'} · acerto {pct(d.winRate)}</span></> : <span>Sem operações</span>}</> })}
              onMouseLeave={() => onTip(null)} />
            {(data.length <= 12 || i % Math.ceil(data.length / 12) === 0) && <text x={cx} y={H - 5} className="db-axis" textAnchor="middle">{d.label}</text>}
          </g>
        );
      })}
    </svg></div>
  );
}

export default function Dashboard({ connected, accountId, serverOffset, timezone, onOpenSymbol, propSlot, apiBase = API_DEFAULT, accounts = [], accountSel, onAccountSel }: Props) {
  const API = apiBase;
  const [days, setDays] = useState<number>(() => { try { return Number(localStorage.getItem('apex:dash-days')) || 90; } catch { return 90; } });
  const [trades, setTrades] = useState<HistoryTrade[]>([]);
  const [balance, setBalance] = useState<number | null>(null);
  const [currency, setCurrency] = useState('USD');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [symbolFilter, setSymbolFilter] = useState('all');
  const [sideFilter, setSideFilter] = useState<'all' | 'BUY' | 'SELL'>('all');
  const [tagFilter, setTagFilter] = useState('all');
  const [tip, setTip] = useState<Tip>(null);
  const [month, setMonth] = useState<{ y: number; m: number } | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [openTrade, setOpenTrade] = useState<HistoryTrade | null>(null);
  const [openDay, setOpenDay] = useState<string | null>(null);
  const journalKey = `apex:journal:v1:${accountId}`;
  const [journal, setJournal] = useState<Journal>(() => loadJournal(journalKey));
  useEffect(() => { setJournal(loadJournal(journalKey)); }, [journalKey]);
  const saveJournal = (position: number, patch: Partial<JournalEntry>) => setJournal((current) => {
    const prev = current[position] ?? { note: '', tags: [], rating: 0 };
    const next = { ...current, [position]: { ...prev, ...patch } };
    try { localStorage.setItem(journalKey, JSON.stringify(next)); } catch { /* sem armazenamento */ }
    return next;
  });

  const load = async () => {
    if (!connected) return;
    setLoading(true); setError(null);
    try {
      const [h, a] = await Promise.all([
        fetch(`${API}/api/mt5/history?days=${days}`, { signal: AbortSignal.timeout(15000) }),
        fetch(`${API}/api/mt5/account`, { signal: AbortSignal.timeout(4000) }).catch(() => null),
      ]);
      if (!h.ok) throw new Error('O MT5 não devolveu o histórico.');
      setTrades(((await h.json()) as { trades: HistoryTrade[] }).trades ?? []);
      if (a?.ok) { const acc = await a.json() as { balance?: number; currency?: string; account?: { balance?: number; currency?: string } }; const info = acc.account ?? acc; if (typeof info.balance === 'number') setBalance(info.balance); if (info.currency) setCurrency(info.currency); }
    } catch (e) { setError(e instanceof Error ? e.message : 'Falha ao carregar o histórico.'); } finally { setLoading(false); }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); try { localStorage.setItem('apex:dash-days', String(days)); } catch { /* sem armazenamento */ } }, [connected, days, accountId]);

  const clock = useMemo(() => makeClock(serverOffset, timezone), [serverOffset, timezone]);
  const allTags = useMemo(() => [...new Set(Object.values(journal).flatMap((j) => j.tags))].sort(), [journal]);
  const symbols = useMemo(() => [...new Set(trades.map((t) => t.symbol))].sort(), [trades]);
  const filtered = useMemo(() => trades.filter((t) => (symbolFilter === 'all' || t.symbol === symbolFilter)
    && (sideFilter === 'all' || t.type === sideFilter)
    && (tagFilter === 'all' || (journal[t.position]?.tags ?? []).includes(tagFilter))), [trades, symbolFilter, sideFilter, tagFilter, journal]);
  const stats = useMemo(() => computeStats(filtered), [filtered]);
  const chrono = useMemo(() => [...filtered].sort((a, b) => a.close_time - b.close_time), [filtered]);

  // Curva de capital e drawdown (saldo inicial = saldo atual − resultado do período, quando sem filtro).
  const equity = useMemo(() => {
    let acc = 0; let peak = 0; let maxDd = 0;
    const points = chrono.map((t) => {
      acc += t.net; peak = Math.max(peak, acc); maxDd = Math.max(maxDd, peak - acc);
      const c = clock(t.close_time);
      return { t: t.close_time, v: acc, net: t.net, label: `${String(c.day).padStart(2, '0')}/${String(c.month + 1).padStart(2, '0')}` };
    });
    const unfiltered = symbolFilter === 'all' && sideFilter === 'all' && tagFilter === 'all';
    const start = balance !== null && unfiltered ? balance - acc : null;
    return { points, maxDd, maxDdPct: start && start > 0 ? (maxDd / (start + Math.max(0, peak))) * 100 : null, start };
  }, [chrono, clock, balance, symbolFilter, sideFilter, tagFilter]);

  const byDay = useMemo(() => {
    const map = new Map<string, { net: number; count: number; wins: number; trades: HistoryTrade[] }>();
    for (const t of filtered) {
      const key = clock(t.close_time).key;
      const d = map.get(key) ?? { net: 0, count: 0, wins: 0, trades: [] };
      d.net += t.net; d.count += 1; if (t.net > 0) d.wins += 1; d.trades.push(t);
      map.set(key, d);
    }
    return map;
  }, [filtered, clock]);
  const dayStats = useMemo(() => { const v = [...byDay.values()]; return { green: v.filter((d) => d.net > 0).length, red: v.filter((d) => d.net < 0).length, best: Math.max(0, ...v.map((d) => d.net)), worst: Math.min(0, ...v.map((d) => d.net)) }; }, [byDay]);

  // Mês do calendário: começa no mês da operação mais recente.
  useEffect(() => {
    if (month || !chrono.length) return;
    const c = clock(chrono[chrono.length - 1].close_time);
    setMonth({ y: c.year, m: c.month });
  }, [chrono, clock, month]);
  const cal = useMemo(() => {
    const now = month ?? (() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; })();
    const first = new Date(Date.UTC(now.y, now.m, 1)).getUTCDay();
    const total = new Date(Date.UTC(now.y, now.m + 1, 0)).getUTCDate();
    const cells: ({ day: number; key: string } | null)[] = [...Array(first).fill(null), ...Array.from({ length: total }, (_, i) => ({ day: i + 1, key: `${now.y}-${String(now.m + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}` }))];
    while (cells.length % 7) cells.push(null);
    const weeks: (typeof cells)[] = [];
    for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
    const monthNet = cells.reduce((s, c) => s + (c ? byDay.get(c.key)?.net ?? 0 : 0), 0);
    const maxAbs = Math.max(1, ...cells.map((c) => (c ? Math.abs(byDay.get(c.key)?.net ?? 0) : 0)));
    return { ...now, weeks, monthNet, maxAbs };
  }, [month, byDay]);

  const groupBy = (keyOf: (t: HistoryTrade) => string, order?: string[]) => {
    const map = new Map<string, HistoryTrade[]>();
    for (const t of filtered) { const k = keyOf(t); map.set(k, [...(map.get(k) ?? []), t]); }
    const keys = order ?? [...map.keys()];
    return keys.map((k) => { const s = computeStats(map.get(k) ?? []); return { label: k, net: s.net, count: s.count, winRate: s.winRate, stats: s }; });
  };
  const byWeekday = groupBy((t) => WEEKDAYS[clock(t.open_time).weekday], WEEKDAYS);
  const hoursUsed = [...new Set(filtered.map((t) => clock(t.open_time).hour))].sort((a, b) => a - b);
  const byHour = groupBy((t) => `${clock(t.open_time).hour}h`, (hoursUsed.length ? Array.from({ length: hoursUsed[hoursUsed.length - 1] - hoursUsed[0] + 1 }, (_, i) => hoursUsed[0] + i) : []).map((h) => `${h}h`));
  const bySymbol = groupBy((t) => t.symbol).sort((a, b) => b.net - a.net);
  const bySide = groupBy((t) => (t.type === 'BUY' ? 'Compra' : 'Venda'), ['Compra', 'Venda']);
  const byTag = allTags.map((tag) => { const s = computeStats(filtered.filter((t) => (journal[t.position]?.tags ?? []).includes(tag))); return { label: tag, net: s.net, count: s.count, winRate: s.winRate, stats: s }; }).filter((r) => r.count).sort((a, b) => b.net - a.net);
  const untagged = filtered.filter((t) => !(journal[t.position]?.tags ?? []).length).length;
  // "O trader que você é": pontos fortes, vazamentos (com quanto custaram) e sessões.
  const profile = useMemo(() => buildProfile(filtered, journal, serverOffset, loadSessions(), loadGuard().maxTrades || 3), [filtered, journal, serverOffset]);
  const [ruleMsg, setRuleMsg] = useState<string | null>(null);
  // Resumo de hoje (dia no fuso escolhido): resultado, entradas, acertos e o estado do guarda-costas.
  const today = useMemo(() => {
    const key = clock(Date.now() / 1000 + serverOffset).key;
    const list = trades.filter((t) => clock(t.close_time).key === key);
    const s = computeStats(list);
    const g = loadGuard();
    const losses = list.filter((t) => t.net < 0).length;
    const guardText = !g.enabled ? 'desligado' : g.maxLosses && losses >= g.maxLosses ? 'dia encerrado (limite de losses)' : g.maxTrades && list.length >= g.maxTrades ? 'limite de entradas atingido' : 'liberado';
    return { ...s, guard: g.enabled, guardText, blocked: g.enabled && guardText !== 'liberado' };
  }, [trades, clock, serverOffset]);

  // ---------- Apex Score (0-100): cada nota em 0-100 e a média ----------
  const daysList = [...byDay.values()];
  const greenRate = daysList.length ? (daysList.filter((d) => d.net > 0).length / daysList.length) * 100 : 0;
  const clamp = (v: number) => Math.max(0, Math.min(100, v));
  const scoreParts: { label: string; value: number; hint: string }[] = stats.count < 5 ? [] : [
    { label: 'Acerto', value: clamp((stats.winRate / 65) * 100), hint: `${pct(stats.winRate)} (65%+ = nota máxima)` },
    { label: 'Fator de lucro', value: clamp(stats.profitFactor === null ? (stats.wins ? 100 : 0) : (stats.profitFactor / 2.5) * 100), hint: stats.profitFactor === null ? '—' : `${stats.profitFactor.toFixed(2)} (2,5+ = máxima)` },
    { label: 'Payoff', value: clamp(stats.payoff === null ? (stats.wins ? 100 : 0) : (stats.payoff / 2) * 100), hint: stats.payoff === null ? '—' : `${stats.payoff.toFixed(2)} (2+ = máxima)` },
    { label: 'Drawdown', value: clamp(equity.maxDdPct === null ? (stats.net > 0 ? 100 - Math.min(100, (equity.maxDd / Math.max(1, stats.net)) * 50) : 30) : 100 - equity.maxDdPct * 10), hint: equity.maxDdPct !== null ? `${pct(equity.maxDdPct)} máx. (0% = máxima, 10%+ = zero)` : 'pela curva do período' },
    { label: 'Consistência', value: clamp((greenRate / 70) * 100), hint: `${pct(greenRate)} dos dias no verde (70%+ = máxima)` },
    { label: 'Recuperação', value: clamp(equity.maxDd > 0 ? ((stats.net / equity.maxDd) / 3) * 100 : stats.net > 0 ? 100 : 0), hint: equity.maxDd > 0 ? `lucro ÷ drawdown = ${(stats.net / equity.maxDd).toFixed(2)} (3+ = máxima)` : '—' },
  ];
  const apexScore = scoreParts.length ? Math.round(scoreParts.reduce((sum, part) => sum + part.value, 0) / scoreParts.length) : null;

  // ---------- Risco × retorno em R (1R = perda no stop inicial) ----------
  const rStats = useMemo(() => {
    const withR = filtered.filter((t) => typeof t.r_multiple === 'number') as (HistoryTrade & { r_multiple: number })[];
    const rs = withR.map((t) => t.r_multiple);
    const wins = rs.filter((r) => r > 0); const losses = rs.filter((r) => r < 0);
    const avg = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
    const planned = withR.filter((t) => t.r_multiple > 0 && typeof t.planned_rr === 'number' && (t.planned_rr ?? 0) > 0);
    const BUCKETS: [string, (r: number) => boolean][] = [
      ['< −1R', (r) => r < -1.05], ['−1R', (r) => r >= -1.05 && r <= -0.95], ['−1 a 0', (r) => r > -0.95 && r < 0], ['0 a 1R', (r) => r >= 0 && r < 1],
      ['1–2R', (r) => r >= 1 && r < 2], ['2–3R', (r) => r >= 2 && r < 3], ['3R+', (r) => r >= 3],
    ];
    const buckets = BUCKETS.map(([label, test]) => ({ label, count: rs.filter(test).length, neg: label.startsWith('<') || label.startsWith('−') }));
    return {
      count: withR.length, total: rs.reduce((a, b) => a + b, 0), avg: avg(rs), avgWin: avg(wins), avgLoss: avg(losses),
      beyondStop: losses.filter((r) => r < -1.05).length, losses: losses.length,
      plannedAvg: avg(planned.map((t) => t.planned_rr ?? 0)), realizedAvg: avg(planned.map((t) => t.r_multiple)), plannedCount: planned.length,
      buckets, maxBucket: Math.max(1, ...buckets.map((b) => b.count)),
    };
  }, [filtered]);

  // Resultado por dia (barras) e drawdown abaixo da curva.
  const dailyBars = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-45)
    .map(([key, d]) => ({ label: `${key.slice(8, 10)}/${key.slice(5, 7)}`, net: d.net, count: d.count, winRate: d.count ? (d.wins / d.count) * 100 : 0 }));
  const underwater = (() => { let peak = 0; return equity.points.map((p) => { peak = Math.max(peak, p.v); return { ...p, v: p.v - peak }; }); })();

  // Por tempo de operação.
  const holdBucket = (t: HistoryTrade) => { const m = (t.close_time - t.open_time) / 60; return m < 5 ? 'Até 5 min' : m < 30 ? '5–30 min' : m < 120 ? '30 min–2 h' : m < 1440 ? '2 h–1 dia' : 'Mais de 1 dia'; };
  const byHold = groupBy(holdBucket, ['Até 5 min', '5–30 min', '30 min–2 h', '2 h–1 dia', 'Mais de 1 dia']);

  // Grade mensal (ano × mês).
  const monthly = (() => {
    const map = new Map<string, number>();
    for (const t of filtered) { const c = clock(t.close_time); const key = `${c.year}-${c.month}`; map.set(key, (map.get(key) ?? 0) + t.net); }
    const years = [...new Set([...map.keys()].map((k) => Number(k.split('-')[0])))].sort((a, b) => b - a);
    return years.map((y) => ({ year: y, months: Array.from({ length: 12 }, (_, m) => map.get(`${y}-${m}`) ?? null), total: Array.from({ length: 12 }, (_, m) => map.get(`${y}-${m}`) ?? 0).reduce((a, b) => a + b, 0) }));
  })();
  const monthMax = Math.max(1, ...monthly.flatMap((y) => y.months.map((v) => Math.abs(v ?? 0))));

  const listed = (selectedDay ? byDay.get(selectedDay)?.trades ?? [] : [...filtered]).sort((a, b) => b.close_time - a.close_time);
  const fmtDateTime = (t: number) => { const c = clock(t); const d = new Date((t - serverOffset) * 1000); let hm = ''; try { hm = new Intl.DateTimeFormat('pt-BR', { timeZone: timezone, hour: '2-digit', minute: '2-digit' }).format(d); } catch { hm = ''; } return `${String(c.day).padStart(2, '0')}/${String(c.month + 1).padStart(2, '0')} ${hm}`; };

  const dayTitle = (key: string) => {
    const [y, m, d] = key.split('-').map(Number);
    const weekday = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    return `${weekday}, ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
  };

  if (!connected) return <section className="db"><div className="db-empty">Conecte o MT5 para ver o dashboard: ele é montado com o histórico real da conta.</div></section>;

  const table = (rows: ReturnType<typeof groupBy>, first: string) => (
    <div className="db-table">
      <div className="db-tr head"><span>{first}</span><span>OPER.</span><span>ACERTO</span><span>FATOR</span><span>RESULTADO</span></div>
      {rows.filter((r) => r.count).map((r) => <div key={r.label} className="db-tr"><b>{r.label}</b><span>{r.count}</span><span>{pct(r.winRate)}</span><span>{r.stats.profitFactor === null ? '—' : r.stats.profitFactor.toFixed(2)}</span><b className={tone(r.net)}>{fmtMoney(r.net)}</b></div>)}
    </div>
  );

  return (
    <section className="db" aria-label="Dashboard de desempenho">
      <header className="db-head">
        <div><h2>Dashboard</h2><span className="db-sub">Histórico real do MT5 · horários em {timezone.split('/').pop()?.replace('_', ' ')} · valores em {currency}</span></div>
        <div className="db-filters">
          {accounts.length > 1 && <div className="db-seg db-accounts" role="radiogroup" aria-label="Conta">{accounts.map((a) => (
            <button key={a.id} role="radio" aria-checked={a.id === accountSel} className={a.id === accountSel ? 'active' : ''} style={{ '--acct': a.color } as CSSProperties} onClick={() => onAccountSel?.(a.id)}><i />{a.name}</button>
          ))}</div>}
          <div className="db-seg" role="group" aria-label="Período">{PERIODS.map(([v, l]) => <button key={v} className={days === v ? 'active' : ''} onClick={() => { setDays(v); setMonth(null); setSelectedDay(null); }}>{l}</button>)}</div>
          <select aria-label="Ativo" value={symbolFilter} onChange={(e) => setSymbolFilter(e.target.value)}><option value="all">Todos os ativos</option>{symbols.map((s) => <option key={s}>{s}</option>)}</select>
          <select aria-label="Lado" value={sideFilter} onChange={(e) => setSideFilter(e.target.value as typeof sideFilter)}><option value="all">Compra e venda</option><option value="BUY">Só compras</option><option value="SELL">Só vendas</option></select>
          <select aria-label="Setup" value={tagFilter} onChange={(e) => setTagFilter(e.target.value)}><option value="all">Todos os setups</option>{allTags.map((t) => <option key={t}>{t}</option>)}</select>
          <button className="db-icon" onClick={() => void load()} title="Atualizar" aria-label="Atualizar"><RefreshCw size={14} className={loading ? 'spin' : ''} /></button>
        </div>
      </header>
      {error && <div className="db-error">{error}</div>}
      {propSlot}

      <div className="db-today" aria-label="Hoje">
        <span className="db-today-title">Hoje</span>
        <span>Resultado <b className={tone(today.net)}>{fmtMoney(today.net)}</b></span>
        <span>Operações <b>{today.count}</b></span>
        <span>Acertos <b className="pos">{today.wins}</b> · Erros <b className="neg">{today.losses}</b></span>
        {today.count > 0 && <span>Melhor <b className="pos">{fmtMoney(today.best)}</b> · Pior <b className="neg">{fmtMoney(today.worst)}</b></span>}
        <span className={`db-today-guard ${today.blocked ? 'stop' : today.guard ? 'ok' : ''}`}>Guarda-costas: <b>{today.guardText}</b></span>
      </div>

      {profile.total.count >= 5 && <div className="db-card db-profile">
        <div className="db-card-head"><h3>O trader que você é</h3><small>{profile.total.count} operações no período · lido do seu histórico real e do diário</small></div>
        <div className="db-profile-grid">
          <div>
            <h4 className="pos">Onde você ganha</h4>
            {profile.strengths.length ? <ul>{profile.strengths.map((t) => <li key={t}>{t}</li>)}</ul> : <p className="db-sub">Marque setup, humor e plano no diário dos trades para o Apex achar os seus pontos fortes.</p>}
            <h4>Por sessão (horário de NY, suas killzones)</h4>
            <div className="db-table">
              <div className="db-tr head"><span>SESSÃO</span><span>OPER.</span><span>ACERTO</span><span>R MÉDIO</span><span>RESULTADO</span></div>
              {profile.sessions.map((g) => <div key={g.label} className="db-tr"><b>{g.label}</b><span>{g.count}</span><span>{pct(g.winRate)}</span><span>{g.avgR === null ? '—' : `${g.avgR >= 0 ? '+' : ''}${g.avgR.toFixed(2)}R`}</span><b className={tone(g.net)}>{fmtMoney(g.net)}</b></div>)}
            </div>
            {profile.moods.length > 0 && <>
              <h4>Pelo seu estado</h4>
              <div className="db-table">
                <div className="db-tr head"><span>COMO ESTAVA</span><span>OPER.</span><span>ACERTO</span><span>R MÉDIO</span><span>RESULTADO</span></div>
                {profile.moods.map((g) => <div key={g.label} className="db-tr"><b>{g.label}</b><span>{g.count}</span><span>{pct(g.winRate)}</span><span>{g.avgR === null ? '—' : `${g.avgR >= 0 ? '+' : ''}${g.avgR.toFixed(2)}R`}</span><b className={tone(g.net)}>{fmtMoney(g.net)}</b></div>)}
              </div>
            </>}
          </div>
          <div>
            <h4 className="neg">Onde o dinheiro vaza</h4>
            {profile.leaks.length ? profile.leaks.map((l) => (
              <div key={l.id} className="db-leak">
                <div><b>{l.title}</b><span className="neg">{fmtMoney(l.net)}</span></div>
                <small>{l.count} trades: {l.why}. Acerto {pct(l.winRate)} (no resto: {pct(l.restWinRate)}). Sem eles o período fecharia em <b className={tone(l.netWithout)}>{fmtMoney(l.netWithout)}</b>.</small>
                {l.rule && <button onClick={() => setRuleMsg(enableGuardRule(l.id))}>Ligar regra: {l.rule}</button>}
              </div>
            )) : <p className="db-sub">Nenhum padrão de erro custando dinheiro no período. Continue assim.</p>}
            {ruleMsg && <p className="db-rule-ok">{ruleMsg} Ajuste em Configurações › Guarda-costas.</p>}
          </div>
        </div>
      </div>}

      <div className="db-tiles">
        <Tile hero label="Resultado líquido" value={fmtMoney(stats.net)} className={tone(stats.net)} sub={`${stats.count} operações · comissões ${fmtMoney(stats.commission)}`} />
        <Tile label="Taxa de acerto" value={stats.count ? pct(stats.winRate) : '—'} sub={`${stats.wins} ganhos · ${stats.losses} perdas`} />
        <Tile label="Fator de lucro" value={stats.profitFactor === null ? (stats.wins ? '∞' : '—') : stats.profitFactor.toFixed(2)} sub="lucro bruto ÷ prejuízo bruto" />
        <Tile label="Payoff" value={stats.payoff === null ? '—' : stats.payoff.toFixed(2)} sub={<>ganho médio <span className="pos">{fmtMoney(stats.avgWin)}</span> · perda <span className="neg">{fmtMoney(stats.avgLoss)}</span></>} />
        <Tile label="Expectativa por operação" value={stats.count ? fmtMoney(stats.expectancy) : '—'} className={tone(stats.expectancy)} sub={`tempo médio ${duration(stats.avgHold)}`} />
        <Tile label="Drawdown máximo" value={equity.maxDd ? `−${fmtMoney(equity.maxDd, false)}` : '—'} className={equity.maxDd ? 'neg' : ''} sub={equity.maxDdPct !== null ? `${pct(equity.maxDdPct)} do saldo no pico` : 'pela curva do período'} />
        <Tile label="Dias" value={<><span className="pos">{dayStats.green}</span> / <span className="neg">{dayStats.red}</span></>} sub={`melhor ${fmtMoney(dayStats.best)} · pior ${fmtMoney(dayStats.worst)}`} />
        <Tile label="Sequências" value={<><span className="pos">{stats.maxWinStreak}</span> / <span className="neg">{stats.maxLossStreak}</span></>} sub="mais ganhos / perdas seguidos" />
      </div>

      <div className="db-row two">
        <div className="db-card">
          <div className="db-card-head"><h3>Curva de capital</h3><span className={tone(stats.net)}>{fmtMoney(stats.net)}</span></div>
          <EquityCurve points={equity.points} onTip={setTip} />
          {underwater.some((p) => p.v < 0) && <>
            <div className="db-card-head db-sub-head"><h3>Drawdown</h3><small>quanto a conta estava abaixo do último topo</small></div>
            <EquityCurve points={underwater} onTip={setTip} height={110} />
          </>}
        </div>
        <div className="db-card db-score">
          <div className="db-card-head"><h3>Apex Score</h3><small>nota geral do período</small></div>
          {apexScore === null ? <div className="db-empty-chart">Feche pelo menos 5 operações para calcular.</div> : <>
            <div className="db-score-big"><b className={apexScore >= 70 ? 'pos' : apexScore < 40 ? 'neg' : ''}>{apexScore}</b><span>/100</span>
              <small>{apexScore >= 80 ? 'Excelente' : apexScore >= 65 ? 'Bom' : apexScore >= 45 ? 'Regular' : 'Precisa de atenção'}</small></div>
            <div className="db-score-parts">
              {scoreParts.map((part) => (
                <div key={part.label} className="db-score-row" title={part.hint}>
                  <span>{part.label}</span>
                  <span className="db-score-bar"><i style={{ width: `${part.value}%`, background: part.value >= 70 ? 'var(--db-pos)' : part.value < 40 ? 'var(--db-neg)' : '#e8b65d' }} /></span>
                  <b>{Math.round(part.value)}</b>
                </div>
              ))}
            </div>
            <p className="db-score-tip">{(() => { const worst = [...scoreParts].sort((a, b) => a.value - b.value)[0]; return `Ponto a melhorar: ${worst.label.toLowerCase()} (${worst.hint}).`; })()}</p>
          </>}
        </div>
      </div>

      <div className="db-card db-rr">
        <div className="db-card-head"><h3>Risco × retorno</h3><small>{rStats.count ? `em R (1R = perda no stop inicial) · ${rStats.count} de ${stats.count} operações com stop` : 'precisa de operações com stop'}</small></div>
        {rStats.count === 0 ? <div className="db-empty-chart">As operações deste período não têm stop inicial registrado no MT5 — sem stop não dá para medir em R.</div> : <div className="db-rr-body">
          <div className="db-rr-kpis">
            <div><span>Resultado</span><b className={tone(rStats.total)}>{rStats.total >= 0 ? '+' : ''}{rStats.total.toFixed(1)}R</b></div>
            <div><span>Expectativa</span><b className={tone(rStats.avg)}>{rStats.avg >= 0 ? '+' : ''}{rStats.avg.toFixed(2)}R</b><small>por operação</small></div>
            <div><span>Ganho médio</span><b className="pos">+{rStats.avgWin.toFixed(2)}R</b></div>
            <div><span>Perda média</span><b className="neg">{rStats.avgLoss.toFixed(2)}R</b></div>
            {rStats.plannedCount > 0 && <div><span>Alvo planejado × realizado</span><b>{rStats.plannedAvg.toFixed(2)}R → <span className={rStats.realizedAvg < rStats.plannedAvg * 0.8 ? 'neg' : 'pos'}>{rStats.realizedAvg.toFixed(2)}R</span></b><small>nos ganhos com alvo</small></div>}
            <div><span>Perdas além de 1R</span><b className={rStats.beyondStop ? 'neg' : 'pos'}>{rStats.beyondStop} de {rStats.losses}</b><small>stop afastado ou slippage</small></div>
          </div>
          <div className="db-rr-hist" role="img" aria-label="Distribuição dos resultados em R">
            {rStats.buckets.map((b) => (
              <div key={b.label} className="db-rr-col" title={`${b.label}: ${b.count} operações`}>
                <small>{b.count || ''}</small>
                <i className={b.neg ? 'neg' : 'pos'} style={{ height: `${(b.count / rStats.maxBucket) * 100}%` }} />
                <span>{b.label}</span>
              </div>
            ))}
          </div>
          <p className="db-rr-tip">{(() => {
            if (rStats.avg <= 0 && rStats.avgWin > 0) return `Para empatar com ganho médio de ${rStats.avgWin.toFixed(2)}R e perda de ${Math.abs(rStats.avgLoss).toFixed(2)}R, o acerto precisa passar de ${pct((Math.abs(rStats.avgLoss) / (rStats.avgWin + Math.abs(rStats.avgLoss))) * 100)}.`;
            if (rStats.plannedCount >= 3 && rStats.realizedAvg < rStats.plannedAvg * 0.8) return `Você planeja ${rStats.plannedAvg.toFixed(1)}R mas realiza ${rStats.realizedAvg.toFixed(1)}R nos ganhos: está saindo antes do alvo.`;
            if (rStats.beyondStop > 0) return `${rStats.beyondStop} perda(s) passaram de 1R: stop afastado depois da entrada ou slippage em notícia.`;
            return `Cada operação rende em média ${rStats.avg.toFixed(2)}R: com 1% de risco, ${(rStats.avg).toFixed(2)}% da conta por operação.`;
          })()}</p>
        </div>}
      </div>

      <div className="db-card">
        <div className="db-card-head"><h3>Resultado por dia</h3><small>últimos {dailyBars.length} dias com operações</small></div>
        {dailyBars.length ? <PnlBars data={dailyBars} onTip={setTip} /> : <div className="db-empty-chart">Sem operações.</div>}
      </div>

      <div className="db-row two">
        <div className="db-card">
          <div className="db-card-head">
            <h3>Calendário</h3>
            <div className="db-month">
              <button className="db-icon" aria-label="Mês anterior" onClick={() => setMonth({ y: cal.m ? cal.y : cal.y - 1, m: cal.m ? cal.m - 1 : 11 })}><ChevronLeft size={15} /></button>
              <b>{MONTHS[cal.m]} {cal.y}</b>
              <button className="db-icon" aria-label="Próximo mês" onClick={() => setMonth({ y: cal.m === 11 ? cal.y + 1 : cal.y, m: cal.m === 11 ? 0 : cal.m + 1 })}><ChevronRight size={15} /></button>
              <span className={tone(cal.monthNet)}>{fmtMoney(cal.monthNet)}</span>
            </div>
          </div>
          <div className="db-cal">
            {[...WEEKDAYS, 'Semana'].map((d) => <span key={d} className="db-cal-h">{d}</span>)}
            {cal.weeks.map((week, wi) => {
              const weekNet = week.reduce((s, c) => s + (c ? byDay.get(c.key)?.net ?? 0 : 0), 0);
              const weekCount = week.reduce((s, c) => s + (c ? byDay.get(c.key)?.count ?? 0 : 0), 0);
              return [
                ...week.map((c, di) => {
                  if (!c) return <span key={`${wi}-${di}`} className="db-cal-cell blank" />;
                  const d = byDay.get(c.key);
                  const alpha = d ? 0.12 + 0.38 * Math.min(1, Math.abs(d.net) / cal.maxAbs) : 0;
                  return (
                    <button key={c.key} className={`db-cal-cell ${d ? (d.net >= 0 ? 'win' : 'loss') : ''} ${selectedDay === c.key ? 'sel' : ''}`}
                      style={d ? { background: `color-mix(in srgb, ${d.net >= 0 ? 'var(--db-pos)' : 'var(--db-neg)'} ${Math.round(alpha * 100)}%, transparent)` } : undefined}
                      onClick={() => { setSelectedDay(c.key); setOpenDay(d ? c.key : null); setOpenTrade(null); }}
                      onMouseMove={(e) => d && setTip({ x: e.clientX, y: e.clientY, content: <><b>{String(c.day).padStart(2, '0')}/{String(cal.m + 1).padStart(2, '0')}</b><span>Resultado <b className={tone(d.net)}>{fmtMoney(d.net)}</b></span><span>{d.count} operaç{d.count === 1 ? 'ão' : 'ões'} · acerto {pct((d.wins / d.count) * 100)}</span><span className="db-tip-hint">Clique para ver as operações</span></> })}
                      onMouseLeave={() => setTip(null)}>
                      <span className="db-cal-day">{c.day}</span>
                      {d && <><b>{fmtShort(d.net)}</b><small>{d.count} op.</small></>}
                    </button>
                  );
                }),
                <span key={`w${wi}`} className="db-cal-week"><b className={tone(weekNet)}>{weekCount ? fmtShort(weekNet) : '—'}</b><small>{weekCount ? `${weekCount} op.` : ''}</small></span>,
              ];
            })}
          </div>
        </div>
        <div className="db-card">
          <div className="db-card-head"><h3>Por dia da semana</h3><small>pela entrada</small></div>
          <PnlBars data={byWeekday} onTip={setTip} />
          <div className="db-card-head" style={{ marginTop: 12 }}><h3>Por hora de entrada</h3></div>
          {byHour.length ? <PnlBars data={byHour} onTip={setTip} /> : <div className="db-empty-chart">Sem operações.</div>}
        </div>
      </div>

      <div className="db-row two">
        <div className="db-card">
          <div className="db-card-head"><h3>Por setup</h3><small>{untagged ? `${untagged} sem setup: marque no diário` : 'todas marcadas'}</small></div>
          {byTag.length ? table(byTag, 'SETUP') : <div className="db-empty-chart">Abra uma operação abaixo e marque o setup (ex.: rompimento, pullback) para comparar.</div>}
        </div>
        <div className="db-card">
          <div className="db-card-head"><h3>Destaques</h3></div>
          <ul className="db-insights">
            {(() => {
              const items: ReactNode[] = [];
              const wd = byWeekday.filter((r) => r.count).sort((a, b) => b.net - a.net);
              if (wd.length > 1) items.push(<li key="wd">Melhor dia: <b>{wd[0].label}</b> (<span className={tone(wd[0].net)}>{fmtMoney(wd[0].net)}</span>) · pior: <b>{wd[wd.length - 1].label}</b> (<span className={tone(wd[wd.length - 1].net)}>{fmtMoney(wd[wd.length - 1].net)}</span>)</li>);
              const hr = byHour.filter((r) => r.count).sort((a, b) => b.net - a.net);
              if (hr.length > 1) items.push(<li key="hr">Melhor horário: <b>{hr[0].label}</b> · pior: <b>{hr[hr.length - 1].label}</b> (<span className={tone(hr[hr.length - 1].net)}>{fmtMoney(hr[hr.length - 1].net)}</span>)</li>);
              if (bySymbol.length > 1) items.push(<li key="sy">Ativo que mais rendeu: <b>{bySymbol[0].label}</b> · que mais tirou: <b>{bySymbol[bySymbol.length - 1].label}</b></li>);
              const sides = bySide.filter((r) => r.count);
              if (sides.length === 2) items.push(<li key="sd">Compras {pct(sides[0].winRate)} de acerto, vendas {pct(sides[1].winRate)}</li>);
              if (stats.payoff !== null && stats.count) { const needed = 100 / (1 + stats.payoff); items.push(<li key="be">Com payoff {stats.payoff.toFixed(2)}, o acerto mínimo para empatar é <b>{pct(needed)}</b> (você tem {pct(stats.winRate)})</li>); }
              if (!items.length) items.push(<li key="none">Opere mais alguns dias para aparecerem padrões.</li>);
              return items;
            })()}
          </ul>
        </div>
      </div>

      <div className="db-row two">
        <div className="db-card">
          <div className="db-card-head"><h3>Por tempo de operação</h3><small>scalp × day trade × swing</small></div>
          {table(byHold, 'DURAÇÃO')}
          <div className="db-card-head" style={{ marginTop: 14 }}><h3>Compra × Venda</h3></div>
          {table(bySide, 'LADO')}
        </div>
        <div className="db-card">
          <div className="db-card-head"><h3>Por ativo</h3></div>
          {table(bySymbol, 'ATIVO')}
        </div>
      </div>

      {monthly.length > 0 && <div className="db-card">
        <div className="db-card-head"><h3>Resultado por mês</h3><small>use o período "1A" ou "Tudo" para ver mais meses</small></div>
        <div className="db-months">
          <span /> {MONTHS.map((m) => <span key={m} className="db-months-h">{m.slice(0, 3)}</span>)}<span className="db-months-h">Ano</span>
          {monthly.map((y) => [
            <b key={`y${y.year}`} className="db-months-y">{y.year}</b>,
            ...y.months.map((v, m) => <span key={`${y.year}-${m}`} className={`db-months-c ${v === null ? 'empty' : ''}`}
              style={v === null ? undefined : { background: `color-mix(in srgb, ${v >= 0 ? 'var(--db-pos)' : 'var(--db-neg)'} ${Math.round(12 + 38 * Math.min(1, Math.abs(v) / monthMax))}%, transparent)` }}>{v === null ? '' : fmtShort(v)}</span>),
            <b key={`t${y.year}`} className={`db-months-t ${tone(y.total)}`}>{fmtShort(y.total)}</b>,
          ])}
        </div>
      </div>}

      <div className="db-card">
        <div className="db-card-head"><h3>{selectedDay ? `Operações de ${selectedDay.split('-').reverse().join('/')}` : 'Operações'}</h3>
          {selectedDay && <button className="db-link" onClick={() => setSelectedDay(null)}>ver todas</button>}<small>clique numa operação para abrir o diário</small></div>
        <div className="db-table trades">
          <div className="db-tr head"><span>FECHAMENTO</span><span>ATIVO</span><span>LADO</span><span>LOTE</span><span>ENTRADA → SAÍDA</span><span>DURAÇÃO</span><span>SETUP</span><span>NOTA</span><span>RESULTADO</span></div>
          {listed.slice(0, 300).map((t) => {
            const j = journal[t.position];
            return (
              <button key={t.position} className={`db-tr ${openTrade?.position === t.position ? 'sel' : ''}`} onClick={() => setOpenTrade(t)}>
                <span>{fmtDateTime(t.close_time)}</span><b>{t.symbol}</b>
                <span className={t.type === 'BUY' ? 'pos' : 'neg'}>{t.type === 'BUY' ? 'Compra' : 'Venda'}</span>
                <span>{t.volume}</span><span>{t.open_price} → {Number(t.close_price.toFixed(6))}</span><span>{duration(t.close_time - t.open_time)}</span>
                <span className="db-tags">{(j?.tags ?? []).map((tag) => <i key={tag}>{tag}</i>)}</span>
                <span>{j?.rating ? '★'.repeat(j.rating) : j?.note ? <NotebookPen size={13} /> : ''}</span>
                <b className={tone(t.net)}>{fmtMoney(t.net)}</b>
              </button>
            );
          })}
          {!listed.length && <div className="db-empty-chart">{loading ? 'Carregando…' : 'Nenhuma operação fechada neste período.'}</div>}
        </div>
      </div>

      {openDay && !openTrade && (() => {
        const day = byDay.get(openDay);
        if (!day) return null;
        const list = [...day.trades].sort((a, b) => a.close_time - b.close_time);
        const s = computeStats(list);
        let acc = 0;
        const points = list.map((t) => { acc += t.net; return { t: t.close_time, v: acc, net: t.net, label: fmtDateTime(t.close_time).split(' ')[1] ?? '' }; });
        return (
          <aside className="db-drawer" aria-label={`Operações de ${dayTitle(openDay)}`}>
            <header><h3>{dayTitle(openDay)}</h3><button className="db-icon" aria-label="Fechar dia" onClick={() => setOpenDay(null)}><X size={16} /></button></header>
            <div className="db-day-kpis">
              <div><span>Resultado</span><b className={tone(s.net)}>{fmtMoney(s.net)}</b></div>
              <div><span>Operações</span><b>{s.count}</b></div>
              <div><span>Acerto</span><b>{pct(s.winRate)}</b></div>
              <div><span>Fator de lucro</span><b>{s.profitFactor === null ? (s.wins ? '∞' : '—') : s.profitFactor.toFixed(2)}</b></div>
              <div><span>Maior ganho</span><b className="pos">{s.best > 0 ? fmtMoney(s.best) : '—'}</b></div>
              <div><span>Maior perda</span><b className="neg">{s.worst < 0 ? fmtMoney(s.worst) : '—'}</b></div>
            </div>
            <div className="db-card-head"><h3>Resultado ao longo do dia</h3></div>
            <EquityCurve points={points} onTip={setTip} height={150} emptyText="Uma operação só neste dia." />
            <div className="db-card-head"><h3>Operações</h3><small>clique para ver o gráfico e o diário</small></div>
            <div className="db-day-list">
              {list.map((t) => {
                const j = journal[t.position];
                return (
                  <button key={t.position} className="db-day-trade" onClick={() => setOpenTrade(t)}>
                    <span className="db-day-time">{fmtDateTime(t.open_time).split(' ')[1]} → {fmtDateTime(t.close_time).split(' ')[1]}</span>
                    <b>{t.symbol}</b>
                    <span className={t.type === 'BUY' ? 'pos' : 'neg'}>{t.type === 'BUY' ? 'Compra' : 'Venda'} {t.volume}</span>
                    <span className="db-day-dur">{duration(t.close_time - t.open_time)}</span>
                    <span className="db-tags">{(j?.tags ?? []).map((tag) => <i key={tag}>{tag}</i>)}{j?.rating ? <i className="stars">{'★'.repeat(j.rating)}</i> : null}</span>
                    <b className={tone(t.net)}>{fmtMoney(t.net)}</b>
                    <ChevronRight size={14} />
                  </button>
                );
              })}
            </div>
          </aside>
        );
      })()}

      {openTrade && (() => {
        const j = journal[openTrade.position] ?? { note: '', tags: [], rating: 0 };
        return (
          <aside className="db-drawer" aria-label="Diário da operação">
            <header>
              {openDay && <button className="db-back" onClick={() => setOpenTrade(null)}><ChevronLeft size={15} /> {dayTitle(openDay)}</button>}
              <h3>{openTrade.symbol} · {openTrade.type === 'BUY' ? 'Compra' : 'Venda'}</h3>
              <button className="db-icon" aria-label="Fechar diário" onClick={() => { setOpenTrade(null); setOpenDay(null); }}><X size={16} /></button>
            </header>
            <div className="db-drawer-kpis">
              <span>Resultado <b className={tone(openTrade.net)}>{fmtMoney(openTrade.net)}</b></span>
              <span>Lote <b>{openTrade.volume}</b></span>
              <span>Entrada <b>{fmtDateTime(openTrade.open_time)}</b> a <b>{openTrade.open_price}</b></span>
              <span>Saída <b>{fmtDateTime(openTrade.close_time)}</b> a <b>{Number(openTrade.close_price.toFixed(6))}</b></span>
              <span>Duração <b>{duration(openTrade.close_time - openTrade.open_time)}</b> · bruto {fmtMoney(openTrade.profit)} · comissão {fmtMoney(openTrade.commission)} · swap {fmtMoney(openTrade.swap)}</span>
            </div>
            <TradeChart trade={openTrade} serverOffset={serverOffset} timezone={timezone} apiBase={apiBase} />
            <label className="db-field">Nota da execução
              <div className="db-stars">{[1, 2, 3, 4, 5].map((n) => <button key={n} className={n <= j.rating ? 'on' : ''} aria-label={`${n} estrela${n > 1 ? 's' : ''}`} onClick={() => saveJournal(openTrade.position, { rating: j.rating === n ? 0 : n })}><Star size={18} /></button>)}</div>
            </label>
            <div className="db-field">Como você estava
              <div className="db-chips">{MOODS.map((m) => <button key={m} className={j.mood === m ? 'on' : ''} onClick={() => saveJournal(openTrade.position, { mood: j.mood === m ? undefined : m })}>{m}</button>)}</div>
            </div>
            <div className="db-field">Seguiu o plano?
              <div className="db-chips"><button className={j.plan === 'yes' ? 'on yes' : ''} onClick={() => saveJournal(openTrade.position, { plan: j.plan === 'yes' ? undefined : 'yes' })}>Sim</button><button className={j.plan === 'no' ? 'on no' : ''} onClick={() => saveJournal(openTrade.position, { plan: j.plan === 'no' ? undefined : 'no' })}>Não</button></div>
            </div>
            <label className="db-field">Setup / etiquetas
              <div className="db-tag-edit">
                {j.tags.map((tag) => <i key={tag}>{tag}<button aria-label={`Remover ${tag}`} onClick={() => saveJournal(openTrade.position, { tags: j.tags.filter((x) => x !== tag) })}><X size={11} /></button></i>)}
                <input list="db-tag-list" placeholder="Digite e Enter (ex.: pullback)" onKeyDown={(e) => {
                  const value = e.currentTarget.value.trim();
                  if (e.key === 'Enter' && value) { if (!j.tags.includes(value)) saveJournal(openTrade.position, { tags: [...j.tags, value] }); e.currentTarget.value = ''; }
                }} />
                <datalist id="db-tag-list">{allTags.map((t) => <option key={t} value={t} />)}</datalist>
              </div>
            </label>
            <label className="db-field">Anotações
              <textarea rows={8} placeholder="Por que entrou? Seguiu o plano? O que faria diferente?" value={j.note} onChange={(e) => saveJournal(openTrade.position, { note: e.target.value })} />
            </label>
            <button className="db-open-chart" onClick={() => onOpenSymbol(openTrade.symbol)}>Abrir {openTrade.symbol} no gráfico</button>
            <small className="db-sub">O diário fica salvo neste computador, separado por conta.</small>
          </aside>
        );
      })()}

      {tip && <div className="db-tip" style={{ left: Math.min(tip.x + 14, window.innerWidth - 230), top: tip.y + 14 }}>{tip.content}</div>}
    </section>
  );
}
