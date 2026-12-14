/** Trade Brain Apex — dados: contas, histórico do MT5, velas de cada operação, métricas e revisões.
 *  Tudo lido do conector local do Apex (o mesmo dos gráficos) e guardado neste computador. */
import type { Candle, HistoryTrade, Mt5Status } from '../lib/types';
import { MAIN_API, apiFor, type TerminalInfo } from '../lib/accounts';
import { loadSessions } from '../components/ChartOverlays';

export interface BrainAccount { id: string; name: string; color: string; api: string; login: string; connected: boolean; offset: number; company?: string | null }

const COLORS = ['#3fd3a4', '#6eaaff', '#e8b65d', '#b48cff', '#ff8f6b', '#5fd0e6'];

async function getJson<T>(url: string, ms = 6000): Promise<T | null> {
  try { const r = await fetch(url, { signal: AbortSignal.timeout(ms) }); return r.ok ? await r.json() as T : null; } catch { return null; }
}

/** Contas ligadas no Apex (um conector por MT5). */
export async function loadAccounts(): Promise<BrainAccount[]> {
  const terms = (await getJson<{ terminals?: TerminalInfo[] }>(`${MAIN_API}/api/terminals`))?.terminals ?? [];
  const list = terms.flatMap((t, i) => {
    const main = Boolean(t.active);
    const port = main ? 8765 : t.port;
    if (!port || (!main && !t.connector)) return [];
    return [{ id: t.id, name: t.name, color: COLORS[i % COLORS.length], api: main ? MAIN_API : apiFor(port), main }];
  });
  if (!list.length) list.push({ id: 'main', name: 'MT5', color: COLORS[0], api: MAIN_API, main: true });
  return Promise.all(list.map(async (a) => {
    const [st, off] = await Promise.all([
      getJson<Mt5Status & { company?: string | null }>(`${a.api}/api/mt5/status`, 4000),
      getJson<{ offset_seconds: number }>(`${a.api}/api/mt5/server-time`, 4000),
    ]);
    return { id: a.id, name: a.name, color: a.color, api: a.api, login: st?.masked_login ?? a.id, connected: Boolean(st?.connected), offset: off?.offset_seconds ?? 0, company: st?.company ?? null };
  }));
}

export async function loadHistory(api: string, days: number): Promise<HistoryTrade[]> {
  const data = await getJson<{ trades?: HistoryTrade[] }>(`${api}/api/mt5/history?days=${days}`, 15000);
  return (data?.trades ?? []).filter((t) => t.closed !== false).sort((a, b) => a.open_time - b.open_time);
}

export async function loadBalance(api: string): Promise<{ balance: number; currency: string } | null> {
  const a = await getJson<{ balance?: number; currency?: string; account?: { balance?: number; currency?: string } }>(`${api}/api/mt5/account`, 4000);
  const info = a?.account ?? a;
  return info && typeof info.balance === 'number' ? { balance: info.balance, currency: info.currency ?? 'USD' } : null;
}

export const TF_SECONDS: Record<string, number> = { M1: 60, M5: 300, M15: 900, H1: 3600, H4: 14400, D1: 86400 };

/** Velas em volta da operação: ~120 antes da entrada e ~50 depois da saída. */
export async function loadTradeBars(api: string, symbol: string, tf: string, open: number, close: number): Promise<Candle[]> {
  const sec = TF_SECONDS[tf] ?? 300;
  const after = 50; const before = 120;
  const span = Math.ceil((close - open) / sec);
  const count = Math.min(1500, Math.max(60, span + before + after));
  const end = close + after * sec;
  const q = new URLSearchParams({ symbol, timeframe: tf, count: String(count), before: String(end) });
  let data = await getJson<{ rates?: Candle[] }>(`${api}/api/mt5/rates?${q.toString()}`, 15000);
  if (!data?.rates?.length) data = await getJson<{ rates?: Candle[] }>(`${api}/api/mt5/rates?${new URLSearchParams({ symbol, timeframe: tf, count: String(count) }).toString()}`, 15000);
  return (data?.rates ?? []).map((b) => ({ time: Number(b.time), open: b.open, high: b.high, low: b.low, close: b.close })).sort((a, b) => a.time - b.time);
}

// ---------- métricas da operação ----------
export interface TradeMetrics {
  riskPts: number | null;
  r: number | null;
  mfe: number; mae: number;          // em preço, a favor / contra
  mfeR: number | null; maeR: number | null;
  efficiency: number | null;         // R realizado ÷ MFE em R
  bestPrice: number;                 // melhor preço durante a operação (saída ideal)
  minutesAfterNy: number;            // minutos depois da abertura de NY (9:30)
  session: string;
  durationMin: number;
}

const nyParts = (utcSec: number) => {
  const p: Record<string, string> = {};
  for (const x of new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(utcSec * 1000))) p[x.type] = x.value;
  return (Number(p.hour) % 24) * 60 + Number(p.minute);
};
const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return ((h || 0) % 24) * 60 + (m || 0); };

export function sessionOf(openServer: number, offset: number): string {
  const m = nyParts(openServer - offset);
  const kz = loadSessions().sessions.filter((s) => s.show);
  for (const s of kz) { const a = toMin(s.start); const b = toMin(s.end); if (a <= b ? m >= a && m < b : m >= a || m < b) return s.name; }
  return 'Fora das killzones';
}

export function metricsFor(t: HistoryTrade, bars: Candle[], offset: number): TradeMetrics {
  const buy = t.type === 'BUY';
  const inside = bars.filter((b) => b.time + 1 >= Math.floor(t.open_time / 60) * 60 - 1 && b.time <= t.close_time);
  let hi = Math.max(t.open_price, t.close_price); let lo = Math.min(t.open_price, t.close_price);
  for (const b of inside) { hi = Math.max(hi, b.high); lo = Math.min(lo, b.low); }
  const mfe = buy ? hi - t.open_price : t.open_price - lo;
  const mae = buy ? t.open_price - lo : hi - t.open_price;
  const riskPts = t.sl_initial ? Math.abs(t.open_price - t.sl_initial) : null;
  const r = typeof t.r_multiple === 'number' ? t.r_multiple : riskPts ? ((buy ? t.close_price - t.open_price : t.open_price - t.close_price) / riskPts) : null;
  const mfeR = riskPts ? mfe / riskPts : null;
  const maeR = riskPts ? mae / riskPts : null;
  const ny = nyParts(t.open_time - offset);
  return {
    riskPts, r, mfe, mae, mfeR, maeR,
    efficiency: r !== null && mfeR && mfeR > 0.05 ? Math.max(-1, Math.min(1, r / mfeR)) : null,
    bestPrice: buy ? hi : lo,
    minutesAfterNy: ((ny - 570) + 1440) % 1440,
    session: sessionOf(t.open_time, offset),
    durationMin: Math.max(0, Math.round((t.close_time - t.open_time) / 60)),
  };
}

// ---------- revisões ----------
export type Grade = 'A' | 'B' | 'C' | 'D' | 'F';
export interface Review {
  bias?: 'alta' | 'baixa' | 'lateral';
  context?: string;
  setup?: string;
  checklist: Record<string, boolean>;
  exec: string[];
  mgmt: string[];
  mood?: string;
  plan?: 'yes' | 'no';
  errors: string[];
  exclude?: boolean;
  process?: 'bom' | 'medio' | 'ruim';
  grade?: Grade;
  lesson?: string;
  step?: number;
  reviewedAt?: number;
}
export const emptyReview = (): Review => ({ checklist: {}, exec: [], mgmt: [], errors: [] });

export interface DayClose { good?: string; repeat?: string; cut?: string; discipline?: number; coach?: string; closedAt?: number }

const store = <T>(key: string, fallback: T): T => { try { const v = JSON.parse(localStorage.getItem(key) ?? 'null'); return v ?? fallback; } catch { return fallback; } };
const put = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* sem armazenamento */ } };

export const reviewsKey = (login: string) => `apex:brain:reviews:v1:${login}`;
export const daysKey = (login: string) => `apex:brain:days:v1:${login}`;
export const loadReviews = (login: string) => store<Record<string, Review>>(reviewsKey(login), {});
export const saveReviews = (login: string, r: Record<string, Review>) => put(reviewsKey(login), r);
export const loadDays = (login: string) => store<Record<string, DayClose>>(daysKey(login), {});
export const saveDays = (login: string, d: Record<string, DayClose>) => put(daysKey(login), d);

/** Humor, plano e setup também vão para o diário do Painel do Apex (o mesmo "o trader que você é"). */
export function syncJournal(login: string, position: number, r: Review) {
  const key = `apex:journal:v1:${login}`;
  const j = store<Record<string, { note: string; tags: string[]; rating: number; mood?: string; plan?: 'yes' | 'no' }>>(key, {});
  const prev = j[position] ?? { note: '', tags: [], rating: 0 };
  const tags = Array.from(new Set([...(prev.tags ?? []).filter((t) => !t.startsWith('setup:')), ...(r.setup ? [r.setup] : [])]));
  const rating = r.grade ? ({ A: 5, B: 4, C: 3, D: 2, F: 1 } as const)[r.grade] : prev.rating;
  j[position] = { ...prev, tags, mood: r.mood ?? prev.mood, plan: r.plan ?? prev.plan, rating, note: prev.note || (r.lesson ?? '') };
  put(key, j);
}

// ---------- playbook ----------
export interface CheckItem { id: string; label: string; auto?: 'killzone' | 'stop' | 'rr2' | 'risk' | 'h4bias' }
export interface Playbook { setups: string[]; checklist: CheckItem[]; /** R:R que você quer em cada entrada (1:rr). */ rr?: number }
export const rrOf = (p: Playbook) => (p.rr && p.rr > 0 ? p.rr : 2);
export const fmtRR = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : `1:${(Math.round(v * 10) / 10).toLocaleString('pt-BR')}`);
/** R:R planejado da entrada: distância até o alvo ÷ distância até o stop (do MT5 ou da boleta). */
export function plannedRR(t: HistoryTrade): number | null {
  if (typeof t.planned_rr === 'number' && t.planned_rr > 0) return t.planned_rr;
  if (!t.sl_initial || !t.tp_initial) return null;
  const risk = Math.abs(t.open_price - t.sl_initial);
  return risk > 0 ? Math.abs(t.tp_initial - t.open_price) / risk : null;
}
/** Nome do item de R:R do checklist acompanha o R:R que você escolheu. */
export const checkLabel = (c: CheckItem, p: Playbook) => (c.auto === 'rr2' ? `R:R planejado de pelo menos ${fmtRR(rrOf(p))}` : c.label);
export const DEFAULT_PLAYBOOK: Playbook = {
  setups: ['OB + FVG', 'Varredura de liquidez', 'BOS + reteste', 'Fibo OTE', 'Breaker', 'Outro'],
  checklist: [
    { id: 'h4', label: 'Viés do H4 a favor (preço do lado certo da MM20)', auto: 'h4bias' },
    { id: 'kz', label: 'Dentro de uma killzone', auto: 'killzone' },
    { id: 'stop', label: 'Entrou com stop definido', auto: 'stop' },
    { id: 'rr', label: 'R:R planejado de pelo menos 1:2', auto: 'rr2' },
    { id: 'conf', label: 'Esperou o fechamento do candle de confirmação' },
    { id: 'liq', label: 'Alvo na liquidez óbvia (topo/fundo anterior)' },
    { id: 'struct', label: 'Stop atrás da estrutura' },
  ],
  rr: 2,
};
export const loadPlaybook = () => { const p = store<Playbook | null>('apex:brain:playbook:v1', null); return p && Array.isArray(p.setups) && Array.isArray(p.checklist) ? p : DEFAULT_PLAYBOOK; };
export const savePlaybook = (p: Playbook) => put('apex:brain:playbook:v1', p);

export const EXEC_ERRORS = ['Entrou antes da confirmação', 'Entrou atrasado (correu atrás)', 'Stop curto demais', 'Stop longe demais', 'Lote acima do plano', 'Sem setup (impulso)', 'Contra o H4', 'Em cima de notícia'];
export const MGMT_ERRORS = ['Moveu para BE cedo', 'Saiu antes do alvo', 'Afastou o stop', 'Não respeitou o stop', 'Parcial cedo demais', 'Segurou demais (devolveu)'];
export const MGMT_GOOD = ['Respeitou o plano', 'Parcial no lugar certo', 'Deixou correr', 'Saiu no stop sem mexer'];
export const MOODS = ['Calmo', 'Confiante', 'Ansioso', 'Com raiva', 'FOMO', 'Cansado'];
export const STATE_ERRORS = ['Vingança (logo após loss)', 'Excesso de trades', 'Operou cansado', 'Fora do horário', 'Quebrou regra da mesa'];

/** O Apex marca sozinho o que dá para medir. */
export function autoChecks(t: HistoryTrade, m: TradeMetrics, h4: Candle[], rr = 2): Record<string, boolean | undefined> {
  const out: Record<string, boolean | undefined> = {};
  out.kz = m.session !== 'Fora das killzones';
  out.stop = Boolean(t.sl_initial);
  const prr = plannedRR(t);
  out.rr = prr === null ? undefined : prr >= rr * 0.97;
  if (h4.length >= 20) {
    const before = h4.filter((b) => b.time <= t.open_time).slice(-20);
    if (before.length >= 20) {
      const ma = before.reduce((s, b) => s + b.close, 0) / before.length;
      out.h4 = t.type === 'BUY' ? t.open_price >= ma : t.open_price <= ma;
    }
  }
  return out;
}

/** Qualidade do processo de 0 a 100 (para o veredito e o score), sem olhar o resultado. */
export function processScore(rv: Review, playbook: Playbook): number | null {
  if (!rv.reviewedAt) return null;
  const items = playbook.checklist.map((c) => rv.checklist[c.id]).filter((v) => v !== undefined) as boolean[];
  const adherence = items.length ? items.filter(Boolean).length / items.length : 0.5;
  const errs = rv.exec.length + rv.mgmt.filter((x) => MGMT_ERRORS.includes(x)).length + rv.errors.length;
  const discipline = Math.max(0, 1 - errs * 0.25);
  const setup = rv.setup && rv.setup !== 'Outro' ? 1 : 0.3;
  return Math.round((adherence * 0.45 + discipline * 0.4 + setup * 0.15) * 100);
}
