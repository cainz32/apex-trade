/** Números do diário e as análises automáticas (o "agente" que roda sozinho, sem internet). */
import type { Account, Data, Trade } from './store';
import { marketOf } from './catalog';

export const net = (t: Trade) => t.pnl - (t.fees || 0);
/** Faixa de empate (break-even): resultado dentro de ±BE não conta como ganho nem perda. */
let BE = 0;
export const setBeBand = (v: number) => { BE = Math.max(0, v || 0); };
export const isWin = (t: Trade) => net(t) > BE;
export const isLoss = (t: Trade) => net(t) < -BE;
export const rOf = (t: Trade) => (t.risk && t.risk > 0 ? net(t) / t.risk : null);
/** Dia de trading: segue o pregão dos futuros (vira às 18h de Nova York). Uma operação às 18h ou depois conta no dia seguinte. */
const NY = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
const dayCache = new Map<string, string>();
export const ROLL_HOUR = 18;
export function tradingDay(iso: string): string {
  const hit = dayCache.get(iso); if (hit) return hit;
  const ms = Date.parse(iso); if (!Number.isFinite(ms)) return iso.slice(0, 10);
  const p = Object.fromEntries(NY.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  let k = `${p.year}-${p.month}-${p.day}`;
  if (Number(p.hour) >= ROLL_HOUR) { const n = new Date(Date.UTC(+p.year, +p.month - 1, +p.day + 1)); k = n.toISOString().slice(0, 10); }
  if (dayCache.size > 20000) dayCache.clear(); dayCache.set(iso, k); return k;
}
export const dayKey = (iso: string) => tradingDay(iso);
export const monthKey = (iso: string) => iso.slice(0, 7);
export const hourOf = (iso: string) => new Date(iso).getHours();
export const weekdayOf = (iso: string) => new Date(iso).getDay();
export const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

/** Sessão escolhida no trade; se não escolheu, pelo horário. */
export const sessionFor = (t: Trade): 'Ásia' | 'Londres' | 'Nova York' => t.session || sessionOf(t.open);
/** Sessão pelo horário UTC da entrada. */
export function sessionOf(iso: string): 'Ásia' | 'Londres' | 'Nova York' {
  const h = new Date(iso).getUTCHours();
  if (h >= 12 && h < 21) return 'Nova York';
  if (h >= 7 && h < 12) return 'Londres';
  return 'Ásia';
}

export interface Summary {
  count: number; wins: number; losses: number; net: number; gross: number; winRate: number; avgWin: number; avgLoss: number;
  profitFactor: number; expectancy: number; avgR: number | null; best: number; worst: number; maxDD: number;
  maxWinStreak: number; maxLossStreak: number; days: number; greenDays: number; avgPerDay: number; fees: number;
}

export function summarize(trades: Trade[]): Summary {
  const list = [...trades].sort((a, b) => a.open.localeCompare(b.open));
  const nets = list.map(net);
  const wins = nets.filter((x) => x > BE); const losses = nets.filter((x) => x < -BE);
  const sumW = wins.reduce((s, x) => s + x, 0); const sumL = -losses.reduce((s, x) => s + x, 0);
  let peak = 0, eq = 0, maxDD = 0, ws = 0, ls = 0, mws = 0, mls = 0;
  for (const x of nets) { eq += x; peak = Math.max(peak, eq); maxDD = Math.max(maxDD, peak - eq); if (x > BE) { ws++; ls = 0; } else if (x < -BE) { ls++; ws = 0; } mws = Math.max(mws, ws); mls = Math.max(mls, ls); }
  const rs = list.map(rOf).filter((r): r is number => r !== null);
  const byDay = new Map<string, number>(); for (const t of list) byDay.set(dayKey(t.open), (byDay.get(dayKey(t.open)) ?? 0) + net(t));
  const total = nets.reduce((s, x) => s + x, 0);
  return {
    count: list.length, wins: wins.length, losses: losses.length, net: total, gross: list.reduce((s, t) => s + t.pnl, 0),
    winRate: list.length ? wins.length / list.length : 0, avgWin: wins.length ? sumW / wins.length : 0, avgLoss: losses.length ? sumL / losses.length : 0,
    profitFactor: sumL > 0 ? sumW / sumL : sumW > 0 ? Infinity : 0, expectancy: list.length ? total / list.length : 0,
    avgR: rs.length ? rs.reduce((s, r) => s + r, 0) / rs.length : null, best: nets.length ? Math.max(...nets) : 0, worst: nets.length ? Math.min(...nets) : 0,
    maxDD, maxWinStreak: mws, maxLossStreak: mls, days: byDay.size, greenDays: [...byDay.values()].filter((v) => v > 0).length,
    avgPerDay: byDay.size ? total / byDay.size : 0, fees: list.reduce((s, t) => s + (t.fees || 0), 0),
  };
}

/** Nota de 0 a 100 (como o "Zella score", mas explicada): 6 pilares de 0 a 100. */
export function score(trades: Trade[]) {
  const s = summarize(trades);
  const clamp = (v: number) => Math.max(0, Math.min(100, v));
  const pf = s.profitFactor === Infinity ? 3 : s.profitFactor;
  const days = groupBy(trades, (t) => dayKey(t.open));
  const dayNets = [...days.values()].map((l) => l.reduce((a, t) => a + net(t), 0));
  const bestDay = dayNets.length ? Math.max(...dayNets) : 0;
  const consistency = s.net > 0 && bestDay > 0 ? clamp(100 - (bestDay / s.net) * 100 + 30) : s.net > 0 ? 50 : 10;
  const plan = trades.filter((t) => t.planFollowed !== undefined);
  const discipline = plan.length ? (plan.filter((t) => t.planFollowed).length / plan.length) * 100 : trades.length ? 100 - (trades.filter((t) => t.mistakes.length).length / trades.length) * 100 : 0;
  const parts = [
    { name: 'Acerto', value: clamp(s.winRate * 100 * 1.25) },
    { name: 'Fator de lucro', value: clamp((pf / 2.5) * 100) },
    { name: 'Ganho x perda', value: clamp(s.avgLoss > 0 ? (s.avgWin / s.avgLoss / 2.5) * 100 : s.avgWin > 0 ? 100 : 0) },
    { name: 'Controle de queda', value: clamp(s.net > 0 ? 100 - (s.maxDD / Math.max(s.net, 1)) * 60 : 20) },
    { name: 'Consistência', value: consistency },
    { name: 'Disciplina', value: clamp(discipline) },
  ];
  return { total: trades.length ? Math.round(parts.reduce((a, p) => a + p.value, 0) / parts.length) : 0, parts };
}

export function groupBy<T>(list: T[], key: (t: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of list) { const k = key(x); const a = m.get(k); if (a) a.push(x); else m.set(k, [x]); }
  return m;
}

export interface Row { key: string; count: number; net: number; winRate: number; avgR: number | null; }
export function breakdown(trades: Trade[], key: (t: Trade) => string | string[]): Row[] {
  const m = new Map<string, Trade[]>();
  for (const t of trades) for (const k of ([] as string[]).concat(key(t))) { if (!k) continue; const a = m.get(k); if (a) a.push(t); else m.set(k, [t]); }
  return [...m.entries()].map(([k, l]) => { const s = summarize(l); return { key: k, count: s.count, net: s.net, winRate: s.winRate, avgR: s.avgR }; }).sort((a, b) => b.net - a.net);
}

const SYM: Record<string, string> = { USD: '$', BRL: 'R$', EUR: '€', GBP: '£', CHF: 'CHF', AUD: 'A$', CAD: 'C$', JPY: '¥' };
export const fmtMoney = (v: number, cur = 'USD', signed = false) => {
  const sym = SYM[cur] ?? cur;
  const txt = `${sym}${/^[A-Z]+$/.test(sym) ? ' ' : ''}${Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: Math.abs(v) >= 1000 ? 0 : 2, maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : 2 })}`;
  return v < 0 ? `−${txt}` : signed && v > 0 ? `+${txt}` : txt;
};
export const fmtPct = (v: number) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}%`;
export const fmtR = (v: number | null) => (v === null ? '—' : `${v >= 0 ? '+' : '−'}${Math.abs(v).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })}R`);

export interface Insight { tone: 'good' | 'bad' | 'tip'; title: string; text: string; impact: number }

/** Análises automáticas: onde você ganha, onde perde e uma regra concreta para cada vazamento. */
export function insights(trades: Trade[], d: Data): Insight[] {
  const out: Insight[] = [];
  if (trades.length < 5) return [{ tone: 'tip', title: 'Registre mais operações', text: 'Com pelo menos 10 trades as análises começam a mostrar padrões confiáveis.', impact: 0 }];
  const s = summarize(trades);
  const cur = d.settings.currency;
  const add = (tone: Insight['tone'], title: string, text: string, impact: number) => out.push({ tone, title, text, impact: Math.abs(impact) });
  // erros
  const withErr = trades.filter((t) => t.mistakes.length);
  if (withErr.length) {
    const cost = withErr.reduce((a, t) => a + net(t), 0);
    const worst = breakdown(withErr, (t) => t.mistakes).sort((a, b) => a.net - b.net)[0];
    if (cost < 0) add('bad', 'Seus erros estão custando caro', `${withErr.length} trades com erro somaram ${fmtMoney(cost, cur)}. O pior é "${worst.key}" (${fmtMoney(worst.net, cur)} em ${worst.count}). Sem eles, seu resultado seria ${fmtMoney(s.net - cost, cur)}.`, cost);
  }
  // sessão / hora / dia / ativo / setup
  const dims: [string, (t: Trade) => string][] = [
    ['sessão', (t) => sessionFor(t)], ['dia da semana', (t) => WEEKDAYS[weekdayOf(t.open)]],
    ['horário', (t) => `${String(hourOf(t.open)).padStart(2, '0')}h`], ['ativo', (t) => t.symbol], ['setup', (t) => t.setup ?? ''],
    ['mercado', (t) => marketOf(t.symbol, d.customAssets)],
  ];
  for (const [label, fn] of dims) {
    const rows = breakdown(trades, fn).filter((r) => r.count >= 3);
    if (rows.length < 2) continue;
    const worst = rows[rows.length - 1]; const best = rows[0];
    if (worst.net < 0) add('bad', `Pior ${label}: ${worst.key}`, `${worst.count} trades, ${fmtPct(worst.winRate)} de acerto e ${fmtMoney(worst.net, cur)}. Regra sugerida: evite ${worst.key} ou reduza o risco pela metade até melhorar.`, worst.net);
    if (best.net > 0 && best.count >= 3) add('good', `Melhor ${label}: ${best.key}`, `${best.count} trades, ${fmtPct(best.winRate)} de acerto e ${fmtMoney(best.net, cur, true)}. Concentre-se aqui.`, best.net * 0.6);
  }
  // depois de um loss
  const sorted = [...trades].sort((a, b) => a.open.localeCompare(b.open));
  const afterLoss: Trade[] = [];
  for (let i = 1; i < sorted.length; i++) if (dayKey(sorted[i].open) === dayKey(sorted[i - 1].open) && net(sorted[i - 1]) < 0) afterLoss.push(sorted[i]);
  if (afterLoss.length >= 3) {
    const a = summarize(afterLoss);
    if (a.net < 0) add('bad', 'Trade depois de loss', `Depois de uma perda no mesmo dia, você acerta ${fmtPct(a.winRate)} e soma ${fmtMoney(a.net, cur)}. Regra: depois de 1 loss, pare por hoje (ou 1 hora de pausa).`, a.net);
  }
  // excesso de trades no dia
  const byDay = groupBy(sorted, (t) => dayKey(t.open));
  const extra: Trade[] = []; for (const l of byDay.values()) extra.push(...l.slice(d.settings.maxTradesDay || 3));
  if (extra.length >= 3) { const e = summarize(extra); if (e.net < 0) add('bad', 'Operar demais no dia', `Os trades depois do ${d.settings.maxTradesDay || 3}º do dia somam ${fmtMoney(e.net, cur)}. Limite: ${d.settings.maxTradesDay || 3} por dia.`, e.net); }
  // plano
  const yes = trades.filter((t) => t.planFollowed === true); const no = trades.filter((t) => t.planFollowed === false);
  if (yes.length >= 3 && no.length >= 3) { const a = summarize(yes), b = summarize(no); add(b.net < a.net ? 'tip' : 'good', 'Seguir o plano vale a pena', `Seguindo o plano: ${fmtMoney(a.expectancy, cur, true)} por trade. Fora do plano: ${fmtMoney(b.expectancy, cur, true)} por trade.`, a.net - b.net); }
  // ganho x perda
  if (s.avgLoss > 0 && s.avgWin / s.avgLoss < 1 && s.winRate < 0.6) add('bad', 'Você perde mais do que ganha por trade', `Ganho médio ${fmtMoney(s.avgWin, cur)} contra perda média ${fmtMoney(s.avgLoss, cur)}. Deixe o lucro correr até pelo menos 1,5R ou corte a perda no stop original.`, s.avgLoss * s.losses * 0.3);
  // emoção
  const emo = breakdown(trades.filter((t) => t.emotion), (t) => t.emotion ?? '').filter((r) => r.count >= 3);
  if (emo.length >= 2 && emo[emo.length - 1].net < 0) add('tip', `Emoção que mais custa: ${emo[emo.length - 1].key}`, `Quando está "${emo[emo.length - 1].key}", você soma ${fmtMoney(emo[emo.length - 1].net, cur)}. Se perceber isso, feche a plataforma.`, emo[emo.length - 1].net);
  // risco irregular
  const risks = trades.map((t) => t.risk ?? 0).filter((r) => r > 0);
  if (risks.length >= 5) { const avg = risks.reduce((a, b) => a + b, 0) / risks.length; const big = trades.filter((t) => (t.risk ?? 0) > avg * 1.6); const b = summarize(big); if (big.length >= 2 && b.net < 0) add('bad', 'Risco maior que o normal', `${big.length} trades com risco bem acima da sua média somaram ${fmtMoney(b.net, cur)}. Use sempre o mesmo risco.`, b.net); }
  return out.sort((a, b) => b.impact - a.impact).slice(0, 8);
}

/** Saldo de cada conta e situação contra as regras da mesa. */
export function accountState(a: Account, trades: Trade[]) {
  const mine = trades.filter((t) => t.accountId === a.id);
  const total = mine.reduce((s, t) => s + net(t), 0);
  const today = new Date().toISOString().slice(0, 10);
  const todayNet = mine.filter((t) => dayKey(t.open) === today).reduce((s, t) => s + net(t), 0);
  return { trades: mine.length, total, balance: a.startBalance + total, todayNet, targetPct: a.target > 0 ? Math.max(0, total) / a.target : null, lossUsed: a.maxLoss > 0 ? Math.max(0, -total) / a.maxLoss : null, dayUsed: a.dailyLoss > 0 ? Math.max(0, -todayNet) / a.dailyLoss : null };
}

/** Valor curto: +1,2k / −643 */
export const shortMoney = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v) >= 1000 ? `${(Math.abs(v) / 1000).toFixed(1).replace('.', ',')}k` : Math.round(Math.abs(v)).toLocaleString('pt-BR')}`;
export const fmtNum = (v: number, dec = 2) => (v === Infinity ? '∞' : v.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec }));
/** Duração da operação em minutos (ou null). */
export const holdMin = (t: Trade) => (t.close ? Math.max(0, (Date.parse(t.close) - Date.parse(t.open)) / 60000) : null);
export const fmtDur = (m: number) => (m < 1 ? `${Math.round(m * 60)}s` : m < 60 ? `${Math.round(m)}min` : m < 1440 ? `${Math.floor(m / 60)}h${String(Math.round(m % 60)).padStart(2, '0')}` : `${(m / 1440).toFixed(1).replace('.', ',')}d`);
/** Dia local (AAAA-MM-DD) da entrada. */
export const localDay = (iso: string) => tradingDay(iso);
