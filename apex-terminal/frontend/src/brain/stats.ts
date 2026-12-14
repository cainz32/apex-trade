/** Trade Brain — contas da Evolução: score de processo, matriz, sequências, erros que custaram e foco. */
import type { HistoryTrade } from '../lib/types';
import { loadGuard } from '../lib/guard';
import { MGMT_ERRORS, plannedRR, processScore, type DayClose, type Playbook, type Review } from './data';

export const dayOf = (serverTime: number, offset: number) => new Date((serverTime - offset) * 1000).toLocaleDateString('sv-SE');
export const rOf = (t: HistoryTrade) => (typeof t.r_multiple === 'number' && Number.isFinite(t.r_multiple) ? t.r_multiple : null);
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export type Period = 'week' | 'cycle' | 'month' | 'all';
export const PERIOD_DAYS: Record<Period, number> = { week: 7, cycle: 14, month: 30, all: 3650 };

/** Trades no período [agora − dias, agora] e no período anterior de mesmo tamanho. */
export function splitPeriod(trades: HistoryTrade[], period: Period, nowSec = Date.now() / 1000, offset = 0) {
  const span = PERIOD_DAYS[period] * 86400;
  const now = nowSec + offset;
  return {
    cur: trades.filter((t) => t.close_time > now - span),
    prev: trades.filter((t) => t.close_time <= now - span && t.close_time > now - 2 * span),
  };
}

/** Entrou até `min` minutos depois de fechar um trade no prejuízo (vingança, medida pelos horários). */
export function revengeSet(trades: HistoryTrade[], min = 15): Set<number> {
  const out = new Set<number>();
  const sorted = [...trades].sort((a, b) => a.open_time - b.open_time);
  for (const t of sorted) {
    const prevLoss = sorted.find((p) => p.position !== t.position && p.net < 0 && p.close_time <= t.open_time && t.open_time - p.close_time <= min * 60);
    if (prevLoss) out.add(t.position);
  }
  return out;
}

export interface Pillars { disciplina: number | null; aderencia: number | null; risco: number | null; edge: number | null; revisao: number | null }
export const PILLAR_LABEL: Record<keyof Pillars, string> = { disciplina: 'Disciplina', aderencia: 'Aderência ao plano', risco: 'Risco', edge: 'Edge (setups)', revisao: 'Revisão' };

export function pillarsOf(trades: HistoryTrade[], reviews: Record<string, Review>, playbook: Playbook): Pillars {
  const used = trades.filter((t) => !reviews[t.position]?.exclude);
  if (!used.length) return { disciplina: null, aderencia: null, risco: null, edge: null, revisao: null };
  const rev = used.map((t) => reviews[t.position]).filter((r): r is Review => Boolean(r?.reviewedAt));
  const revenge = revengeSet(used);
  const guard = loadGuard();
  const disc = used.map((t) => { const r = reviews[t.position]; const bad = revenge.has(t.position) || (r?.reviewedAt && (r.errors.length > 0 || r.plan === 'no')); return bad ? 0 : 1; });
  const adher = rev.map((r) => { const v = playbook.checklist.map((c) => r.checklist[c.id]).filter((x) => x !== undefined); return v.length ? v.filter(Boolean).length / v.length : null; }).filter((x): x is number => x !== null);
  const risk = used.map((t) => { const r = reviews[t.position]; if (!t.sl_initial) return 0; if (guard.maxRisk > 0 && (t.risk_money ?? 0) > guard.maxRisk * 1.05) return 0; if (r?.exec.includes('Lote acima do plano')) return 0; return 1; });
  const edge = rev.map((r) => (r.setup && r.setup !== 'Sem setup' && r.setup !== 'Outro' ? 1 : 0));
  return {
    disciplina: avg(disc),
    aderencia: avg(adher),
    risco: avg(risk),
    edge: avg(edge),
    revisao: used.length ? rev.length / used.length : null,
  };
}
export function scoreOf(p: Pillars): number | null {
  const vals = Object.values(p).filter((v): v is number => v !== null);
  return vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) : null;
}

/** Processo (bom/ruim, pelo veredito ou pelo score do trade) × resultado (ganhou/perdeu). */
export function matrixOf(trades: HistoryTrade[], reviews: Record<string, Review>, playbook: Playbook) {
  const m = { gg: 0, gb: 0, bg: 0, bb: 0 };
  for (const t of trades) {
    const r = reviews[t.position];
    if (!r?.reviewedAt || r.exclude) continue;
    const s = processScore(r, playbook) ?? 50;
    const good = r.process ? r.process === 'bom' : s >= 60;
    const won = t.net > 0;
    m[good ? (won ? 'gg' : 'gb') : (won ? 'bg' : 'bb')] += 1;
  }
  return m;
}

/** Custo de cada erro marcado: soma em R, quantos trades e taxa de acerto. */
export function errorCosts(trades: HistoryTrade[], reviews: Record<string, Review>) {
  const map = new Map<string, { r: number; n: number; wins: number; money: number }>();
  for (const t of trades) {
    const rv = reviews[t.position];
    if (!rv?.reviewedAt || rv.exclude) continue;
    const errs = [...rv.exec, ...rv.mgmt.filter((x) => MGMT_ERRORS.includes(x)), ...rv.errors];
    for (const e of new Set(errs)) {
      const cur = map.get(e) ?? { r: 0, n: 0, wins: 0, money: 0 };
      cur.r += rOf(t) ?? 0; cur.n += 1; cur.wins += t.net > 0 ? 1 : 0; cur.money += t.net;
      map.set(e, cur);
    }
  }
  return Array.from(map, ([error, v]) => ({ error, ...v })).sort((a, b) => a.r - b.r || a.money - b.money);
}

export function setupStats(trades: HistoryTrade[], reviews: Record<string, Review>) {
  const map = new Map<string, { r: number[]; wins: number }>();
  for (const t of trades) {
    const rv = reviews[t.position];
    if (!rv?.reviewedAt || rv.exclude || !rv.setup) continue;
    const cur = map.get(rv.setup) ?? { r: [], wins: 0 };
    cur.r.push(rOf(t) ?? 0); cur.wins += t.net > 0 ? 1 : 0;
    map.set(rv.setup, cur);
  }
  return Array.from(map, ([setup, v]) => ({ setup, n: v.r.length, avgR: avg(v.r) ?? 0, win: v.wins / v.r.length })).sort((a, b) => b.avgR - a.avgR);
}

/** Ordem do trade no dia (1º, 2º, 3º…) e o resultado médio de cada posição. */
export function nthTradeStats(trades: HistoryTrade[], offset: number) {
  const byDay = new Map<string, HistoryTrade[]>();
  for (const t of trades) { const k = dayOf(t.open_time, offset); byDay.set(k, [...(byDay.get(k) ?? []), t]); }
  const rows: { n: number; count: number; wins: number; r: number }[] = [];
  for (const list of byDay.values()) list.sort((a, b) => a.open_time - b.open_time).forEach((t, i) => {
    const row = rows[i] ?? (rows[i] = { n: i + 1, count: 0, wins: 0, r: 0 });
    row.count += 1; row.wins += t.net > 0 ? 1 : 0; row.r += rOf(t) ?? 0;
  });
  return rows;
}

export function streaksOf(trades: HistoryTrade[], reviews: Record<string, Review>, offset: number) {
  const guard = loadGuard();
  const days = Array.from(new Set(trades.map((t) => dayOf(t.close_time, offset)))).sort().reverse();
  const revenge = revengeSet(trades, guard.cooldownMin || 15);
  let noRevenge = 0;
  for (const d of days) { const list = trades.filter((t) => dayOf(t.close_time, offset) === d); if (list.some((t) => revenge.has(t.position) || reviews[t.position]?.errors.includes('Vingança (logo após loss)'))) break; noRevenge += 1; }
  let inLimit = 0;
  const max = guard.maxTrades || 3;
  for (const d of days) { if (trades.filter((t) => dayOf(t.open_time, offset) === d).length > max) break; inLimit += 1; }
  let reviewedRun = 0;
  for (const t of [...trades].sort((a, b) => b.close_time - a.close_time)) { if (!reviews[t.position]?.reviewedAt) break; reviewedRun += 1; }
  return { noRevenge, inLimit, max, reviewedRun };
}

export interface FocusItem { title: string; rule: string }
/** Até 3 focos para a próxima semana, tirados dos seus próprios números. */
export function focusOf(trades: HistoryTrade[], reviews: Record<string, Review>, offset: number): FocusItem[] {
  const out: FocusItem[] = [];
  const costs = errorCosts(trades, reviews).filter((c) => c.r < 0);
  const RULE: Record<string, string> = {
    'Moveu para BE cedo': 'BE só depois de +1R.',
    'Saiu antes do alvo': 'Deixe o alvo trabalhar; só saia antes num sinal do seu plano.',
    'Afastou o stop': 'Stop nunca se afasta. Se mudou de ideia, saia.',
    'Não respeitou o stop': 'O stop é a ordem no MT5, não na cabeça.',
    'Parcial cedo demais': 'Parcial só no 1R ou na primeira liquidez.',
    'Segurou demais (devolveu)': 'Proteja depois de +1,5R (stop no 0,5R).',
    'Entrou antes da confirmação': 'Entre só depois do fechamento do candle de confirmação.',
    'Entrou atrasado (correu atrás)': 'Perdeu a entrada? Espere o reteste ou deixe passar.',
    'Stop curto demais': 'Stop atrás da estrutura, não pelo valor em dinheiro.',
    'Stop longe demais': 'Se o stop certo fica longe, reduza o lote.',
    'Lote acima do plano': 'Lote pela boleta (risco fixo), sempre.',
    'Sem setup (impulso)': 'Sem setup do playbook, sem trade.',
    'Contra o H4': 'Só a favor do H4 nesta fase.',
    'Em cima de notícia': 'Nada 15 min antes e depois de notícia forte.',
    'Vingança (logo após loss)': `Pausa de ${loadGuard().cooldownMin || 15} min depois de um loss (guarda-costas).`,
    'Excesso de trades': `Máximo de ${loadGuard().maxTrades || 3} trades por dia (guarda-costas).`,
    'Operou cansado': 'Cansado não opera: feche a plataforma.',
    'Fora do horário': 'Opere só dentro da sua killzone.',
    'Quebrou regra da mesa': 'Releia as regras da mesa antes de abrir o Apex.',
  };
  for (const c of costs.slice(0, 2)) out.push({ title: `${c.error} custou ${fmtR(c.r)} em ${c.n} trade${c.n > 1 ? 's' : ''}.`, rule: RULE[c.error] ?? 'Transforme isso numa regra do guarda-costas.' });
  const nth = nthTradeStats(trades, offset);
  if (nth[1] && nth[1].count >= 3 && nth[1].wins / nth[1].count < 0.4) out.push({ title: `Segundo trade do dia perde ${Math.round((1 - nth[1].wins / nth[1].count) * 100)}% das vezes.`, rule: 'Regra: 1 trade por dia (guarda-costas).' });
  const setups = setupStats(trades, reviews).filter((s) => s.n >= 2 && s.setup !== 'Sem setup');
  if (setups[0] && setups[0].avgR > 0) out.push({ title: `Seu melhor setup (${setups[0].setup}) tem ${fmtR(setups[0].avgR)} de média em ${setups[0].n} trades.`, rule: 'Opere só ele nesta fase.' });
  if (!out.length) out.push({ title: 'Revise suas operações para o Brain achar seus padrões.', rule: 'Cada revisão leva 2 minutos.' });
  return out.slice(0, 3);
}

export const fmtR = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2).replace('.', ',')}R`);
export const fmtMoney = (v: number, cur = 'US$') => `${v >= 0 ? '+' : '−'}${cur} ${Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Dias revisados nos últimos N dias (mapa de calor). */
export function heatOf(trades: HistoryTrade[], reviews: Record<string, Review>, days: Record<string, DayClose>, offset: number, n = 60) {
  const out: { key: string; trades: number; reviewed: number; closed: boolean }[] = [];
  const today = new Date();
  for (let i = n - 1; i >= 0; i -= 1) {
    const d = new Date(today); d.setDate(today.getDate() - i);
    const key = d.toLocaleDateString('sv-SE');
    const list = trades.filter((t) => dayOf(t.close_time, offset) === key);
    out.push({ key, trades: list.length, reviewed: list.filter((t) => reviews[t.position]?.reviewedAt).length, closed: Boolean(days[key]?.closedAt) });
  }
  return out;
}

/** Risco-retorno: o que você planeja (alvo ÷ stop) × o que você realiza (ganho médio ÷ perda média). */
export function rrStats(trades: HistoryTrade[], reviews: Record<string, Review>, target: number) {
  const used = trades.filter((t) => !reviews[t.position]?.exclude);
  const planned = used.map(plannedRR).filter((v): v is number => v !== null && Number.isFinite(v));
  const rs = used.map(rOf).filter((v): v is number => v !== null);
  const wins = rs.filter((r) => r > 0.1); const losses = rs.filter((r) => r < -0.1);
  const decided = wins.length + losses.length;
  const winRate = decided ? wins.length / decided : null;
  const avgWin = avg(wins); const avgLoss = avg(losses.map((r) => -r));
  const payoff = avgWin !== null && avgLoss ? avgWin / avgLoss : null;
  const buckets = [[0, 1], [1, 1.5], [1.5, 2], [2, 3], [3, Infinity]].map(([a, b]) => ({ a, b, n: planned.filter((v) => v >= a && v < b).length }));
  return {
    plannedAvg: avg(planned), plannedN: planned.length,
    onTarget: planned.length ? planned.filter((v) => v >= target * 0.97).length / planned.length : null,
    winRate, avgWin, avgLoss, payoff, decided,
    /** acerto mínimo para empatar com o seu alvo */
    breakEvenWin: 1 / (1 + target),
    /** com o seu acerto atual, o R:R mínimo que dá lucro */
    minRR: winRate && winRate > 0 ? (1 - winRate) / winRate : null,
    expectancy: winRate !== null && avgWin !== null && avgLoss !== null ? winRate * avgWin - (1 - winRate) * avgLoss : null,
    buckets,
  };
}
