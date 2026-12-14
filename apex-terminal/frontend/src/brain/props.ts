/** Trade Brain — Contas de mesa proprietária: as regras das empresas, o seu investimento e a
 *  chance de passar e de sacar, simulada com o SEU jeito de operar (acerto, R:R, risco, trades por dia). */
import type { HistoryTrade } from '../lib/types';
import type { Review } from './data';
import { rOf } from './stats';

export type DdType = 'static' | 'trailing';
export interface Phase { targetPct: number; minDays: number }

/** Um plano de uma empresa (as regras públicas; confira no site antes de comprar). */
export interface FirmPlan {
  id: string; firm: string; plan: string;
  phases: Phase[];
  dailyPct: number; maxPct: number; ddType: DdType;
  split: number;            // fração do lucro que é sua (0,8 = 80%)
  firstPayoutDays: number;  // dias corridos depois de financiada até o 1º saque
  payoutEveryDays: number;
  refund: boolean;          // devolve a taxa no 1º saque
  payoutMinDays?: number;   // dias operados (ou lucrativos) exigidos para sacar
  payoutCap?: number;       // teto por saque (US$)
  prices: Record<number, number>; // tamanho da conta → preço (US$)
  note?: string;
  site: string;
}

/** Pesquisado em novembro de 2026 (sites das empresas e comparadores). As empresas mudam preço e
 *  regra com frequência: todos os campos ficam editáveis em cada conta. */
export const RESEARCHED = 'nov/2026';
export const FIRM_PLANS: FirmPlan[] = [
  { id: '5ers-hs', firm: 'The5ers', plan: 'High Stakes (2 fases)', phases: [{ targetPct: 10, minDays: 3 }, { targetPct: 5, minDays: 3 }], dailyPct: 5, maxPct: 10, ddType: 'static', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: false,
    prices: { 5000: 39, 10000: 78, 25000: 195, 50000: 309, 100000: 545 }, note: '3 dias lucrativos por fase. A versão antiga tinha alvo de 8% na fase 1. Lucro dividido 80% e sobe até 100% com o escalonamento.', site: 'the5ers.com' },
  { id: 'goat-2', firm: 'Goat Funded Trader', plan: '2 Step GOAT', phases: [{ targetPct: 8, minDays: 0 }, { targetPct: 6, minDays: 0 }], dailyPct: 4, maxPct: 10, ddType: 'static', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: false,
    prices: {}, note: 'Saque a cada 14 dias. Preço muda com promoções: coloque o que você pagou.', site: 'goatfundedtrader.com' },
  { id: 'goat-promo', firm: 'Goat Funded Trader', plan: '2 Step Promo 100K', phases: [{ targetPct: 10, minDays: 0 }, { targetPct: 5, minDays: 0 }], dailyPct: 4, maxPct: 10, ddType: 'static', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: false, payoutMinDays: 4, payoutCap: 2000,
    prices: { 100000: 99 }, note: 'Promoção: US$ 99. Saque máximo de US$ 2.000 por vez e 4 dias lucrativos antes de cada saque. Lucro máximo de US$ 3.000 por dia.', site: 'goatfundedtrader.com' },
  { id: 'goat-1', firm: 'Goat Funded Trader', plan: '1 Step', phases: [{ targetPct: 10, minDays: 0 }], dailyPct: 3, maxPct: 6, ddType: 'static', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: false,
    prices: {}, note: 'Perda diária de 3% nas contas compradas a partir de agosto de 2026 (antes era 4%).', site: 'goatfundedtrader.com' },
  { id: 'alpha-pro10', firm: 'Alpha Capital Group', plan: 'Alpha Pro 10%', phases: [{ targetPct: 10, minDays: 3 }, { targetPct: 5, minDays: 3 }], dailyPct: 5, maxPct: 10, ddType: 'static', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: false, payoutMinDays: 5,
    prices: { 100000: 497 }, note: 'Perda máxima fixa (não acompanha o topo). 5 dias operados antes do 1º saque.', site: 'alphacapitalgroup.uk' },
  { id: 'alpha-pro8', firm: 'Alpha Capital Group', plan: 'Alpha Pro 8%', phases: [{ targetPct: 8, minDays: 3 }, { targetPct: 5, minDays: 3 }], dailyPct: 5, maxPct: 8, ddType: 'static', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: false, payoutMinDays: 5,
    prices: { 100000: 577 }, site: 'alphacapitalgroup.uk' },
  { id: 'alpha-pro6', firm: 'Alpha Capital Group', plan: 'Alpha Pro 6%', phases: [{ targetPct: 6, minDays: 3 }, { targetPct: 6, minDays: 3 }], dailyPct: 4, maxPct: 6, ddType: 'static', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: false, payoutMinDays: 5,
    prices: { 100000: 427 }, site: 'alphacapitalgroup.uk' },
  { id: 'ftmo-2', firm: 'FTMO', plan: 'FTMO Challenge (2 fases)', phases: [{ targetPct: 10, minDays: 4 }, { targetPct: 5, minDays: 4 }], dailyPct: 5, maxPct: 10, ddType: 'static', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: true,
    prices: { 100000: 585 }, note: 'Preço em euro (€540 na conta de 100K, ~US$ 585). A taxa volta no 1º saque. Lucro dividido 80%, até 90%.', site: 'ftmo.com' },
  { id: 'fn-stellar2', firm: 'FundedNext', plan: 'Stellar 2 fases', phases: [{ targetPct: 8, minDays: 5 }, { targetPct: 5, minDays: 5 }], dailyPct: 5, maxPct: 10, ddType: 'static', split: 0.8, firstPayoutDays: 21, payoutEveryDays: 14, refund: false,
    prices: { 6000: 59.99, 200000: 1099.99 }, note: 'Lucro dividido 80% (padrão), 60% com saque a cada 3 dias ou 90% sob demanda. Ganha 15% do lucro das fases depois do 1º escalonamento.', site: 'fundednext.com' },
  { id: 'fpips-2', firm: 'FundingPips', plan: '2 Step', phases: [{ targetPct: 8, minDays: 3 }, { targetPct: 5, minDays: 3 }], dailyPct: 5, maxPct: 10, ddType: 'static', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: false,
    prices: { 100000: 499 }, note: 'Existe a variação Pro (6%/6%, perda diária 3%, máxima 6%) e a Flex. Confira a que você comprou.', site: 'fundingpips.com' },
  { id: 'qt-prime2', firm: 'QT Funded', plan: 'QT Prime 2 fases', phases: [{ targetPct: 8, minDays: 4 }, { targetPct: 5, minDays: 4 }], dailyPct: 4, maxPct: 10, ddType: 'trailing', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: false, payoutMinDays: 2,
    prices: { 100000: 680 }, note: 'Perda máxima acompanha o saldo do fim do dia (para no saldo inicial). Financiada: 2 dias lucrativos de 0,5% antes do saque. Regra de consistência no saque sob demanda.', site: 'qtfunded.quanttekel.com' },
  { id: 'qt-power2', firm: 'QT Funded', plan: 'QT Power 2 fases', phases: [{ targetPct: 6, minDays: 4 }, { targetPct: 6, minDays: 4 }], dailyPct: 4, maxPct: 8, ddType: 'static', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: false,
    prices: {}, site: 'qtfunded.quanttekel.com' },
  { id: 'qt-1', firm: 'QT Funded', plan: 'QT 1 fase', phases: [{ targetPct: 6, minDays: 0 }], dailyPct: 3, maxPct: 6, ddType: 'static', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: false,
    prices: {}, site: 'qtfunded.quanttekel.com' },
  { id: 'fxify-2', firm: 'FXIFY', plan: '2 Phase Standard', phases: [{ targetPct: 10, minDays: 0 }, { targetPct: 5, minDays: 0 }], dailyPct: 4, maxPct: 10, ddType: 'trailing', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: false,
    prices: {}, note: 'Perda diária conta do saldo do fim do dia anterior (17h de NY). A perda máxima acompanha o topo e trava no zero a zero. Existe também a 2 Phase Classic (perda máxima fixa). Lucro dividido 80%, até 90%.', site: 'fxify.com' },
  { id: 'bg-2', firm: 'Blue Guardian', plan: '2 Step Standard', phases: [{ targetPct: 8, minDays: 3 }, { targetPct: 4, minDays: 3 }], dailyPct: 4, maxPct: 8, ddType: 'static', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: false,
    prices: {}, note: '3 dias lucrativos por fase nas contas compradas a partir de 20/08/2026. Há também Pro (perda máxima 10%) e Nano. As fontes divergem se a perda máxima é fixa ou acompanha o topo.', site: 'blueguardian.com' },
  { id: 'maven-2', firm: 'Maven Trading', plan: '2 Step', phases: [{ targetPct: 8, minDays: 3 }, { targetPct: 5, minDays: 3 }], dailyPct: 4, maxPct: 8, ddType: 'static', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: false,
    prices: { 100000: 440 }, note: 'Saque a cada 10 dias úteis. Preço cheio da 100K US$ 440 (sai por ~US$ 220 em promoção).', site: 'maventrading.com' },
  { id: 'fp-2', firm: 'FunderPro', plan: 'Classic (2 fases)', phases: [{ targetPct: 10, minDays: 0 }, { targetPct: 5, minDays: 0 }], dailyPct: 5, maxPct: 10, ddType: 'static', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: false,
    prices: {}, note: 'Lucro dividido 80%, até 90% nos níveis maiores. A versão de 1 fase tem perda diária de 3%.', site: 'funderpro.com' },
  { id: 'hola-2pro', firm: 'Hola Prime', plan: '2 Step Pro', phases: [{ targetPct: 8, minDays: 2 }, { targetPct: 5, minDays: 2 }], dailyPct: 5, maxPct: 10, ddType: 'static', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: false,
    prices: { 100000: 681 }, note: 'Perda diária de 4% na conta de 200K. Preço cheio; costuma ter desconto.', site: 'holaprime.com' },
  { id: 'bright-classic', firm: 'BrightFunded', plan: '2 Step Classic', phases: [{ targetPct: 10, minDays: 5 }, { targetPct: 5, minDays: 5 }], dailyPct: 5, maxPct: 10, ddType: 'static', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: false,
    prices: {}, note: 'Regras do BrightFunded 2.0 (desde 13/04/2026). Lucro dividido 80% e sobe até 100% com o escalonamento.', site: 'brightfunded.com' },
  { id: 'bright-bright', firm: 'BrightFunded', plan: '2 Step Bright', phases: [{ targetPct: 8, minDays: 5 }, { targetPct: 5, minDays: 5 }], dailyPct: 4, maxPct: 8, ddType: 'static', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: false,
    prices: {}, site: 'brightfunded.com' },
  { id: 'e8-classic', firm: 'E8 Markets', plan: 'E8 Classic (2 fases)', phases: [{ targetPct: 8, minDays: 0 }, { targetPct: 4, minDays: 0 }], dailyPct: 4, maxPct: 8, ddType: 'static', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: false,
    prices: { 100000: 588 }, note: 'A E8 Signature é de 1 fase (meta 6%, perda máxima de 3% no fim do dia).', site: 'e8markets.com' },
  { id: 'fintokei-pro', firm: 'Fintokei', plan: 'ProTrader (2 fases)', phases: [{ targetPct: 8, minDays: 0 }, { targetPct: 6, minDays: 0 }], dailyPct: 5, maxPct: 10, ddType: 'static', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: false,
    prices: { 100000: 549 }, note: 'Sem prazo para passar. A perda diária usa o patrimônio do fim do dia (meia-noite UTC).', site: 'fintokei.com' },
  { id: 'ftraders-2', firm: 'FundingTraders', plan: '2 Step', phases: [{ targetPct: 10, minDays: 4 }, { targetPct: 5, minDays: 4 }], dailyPct: 5, maxPct: 10, ddType: 'static', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: false,
    prices: { 100000: 539 }, note: '4 dias operados por fase e 2 na financiada. A versão 2 Step Pro tem regras menores (6% de meta, 3% diária, 6% máxima): confira qual você comprou.', site: 'fundingtraders.com' },
  { id: 'if-2', firm: 'Instant Funding', plan: '2 fases', phases: [{ targetPct: 8, minDays: 0 }, { targetPct: 5, minDays: 0 }], dailyPct: 5, maxPct: 10, ddType: 'static', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: false,
    prices: {}, note: '1º saque 14 dias depois do primeiro trade na financiada.', site: 'instantfunding.com' },
];
export const CUSTOM_PLAN: FirmPlan = { id: 'custom', firm: 'Outra empresa', plan: 'Personalizado', phases: [{ targetPct: 8, minDays: 0 }, { targetPct: 5, minDays: 0 }], dailyPct: 5, maxPct: 10, ddType: 'static', split: 0.8, firstPayoutDays: 14, payoutEveryDays: 14, refund: false, prices: {}, site: '' };
export const SIZES = [5000, 10000, 25000, 50000, 100000, 200000];
export const planById = (id: string) => FIRM_PLANS.find((p) => p.id === id) ?? CUSTOM_PLAN;

// ---------- suas contas ----------
export type Stage = number | 'funded' | 'failed';
export interface Payout { at: string; amount: number }
export interface PropAcct {
  id: string; planId: string;
  firm: string; plan: string; size: number; price: number;
  phases: Phase[]; dailyPct: number; maxPct: number; ddType: DdType;
  split: number; firstPayoutDays: number; payoutEveryDays: number; refund: boolean; payoutCap?: number;
  stage: Stage;             // índice da fase (0 = fase 1), 'funded' ou 'failed'
  progressPct: number;      // lucro atual da fase em % do tamanho (você atualiza ou vem do MT5)
  boughtAt: string;         // AAAA-MM-DD
  goal: number;             // quanto você quer tirar desta conta (US$)
  payouts: Payout[];
  link?: string;            // conta do MT5 no Apex (lê o saldo sozinho)
  note?: string;
}
export function acctFromPlan(p: FirmPlan, size: number, price?: number): PropAcct {
  return {
    id: `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, planId: p.id,
    firm: p.firm, plan: p.plan, size, price: price ?? p.prices[size] ?? 0,
    phases: p.phases.map((x) => ({ ...x })), dailyPct: p.dailyPct, maxPct: p.maxPct, ddType: p.ddType,
    split: p.split, firstPayoutDays: p.firstPayoutDays, payoutEveryDays: p.payoutEveryDays, refund: p.refund, payoutCap: p.payoutCap,
    stage: 0, progressPct: 0, boughtAt: new Date().toLocaleDateString('sv-SE'), goal: 0, payouts: [],
  };
}

/** Como você opera: de onde vêm os números da simulação. */
export interface Perf { source: 'real' | 'manual'; winRate: number; rr: number; riskPct: number; tradesPerDay: number; monthlyGoal: number }
export interface PropsStore { accounts: PropAcct[]; perf: Perf }
const KEY = 'apex:brain:props:v1';
export const DEFAULT_PERF: Perf = { source: 'real', winRate: 45, rr: 2, riskPct: 0.5, tradesPerDay: 2, monthlyGoal: 5000 };
export function loadProps(): PropsStore {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as PropsStore | null; if (v && Array.isArray(v.accounts)) return { accounts: v.accounts, perf: { ...DEFAULT_PERF, ...(v.perf ?? {}) } }; } catch { /* */ }
  return { accounts: [], perf: DEFAULT_PERF };
}
export const saveProps = (s: PropsStore) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* sem armazenamento */ } };

// ---------- o seu jeito de operar, medido nos trades ----------
export interface RealPerf { n: number; winRate: number | null; payoff: number | null; tradesPerDay: number | null; riskPct: number | null; rs: number[] }
export function realPerf(trades: HistoryTrade[], reviews: Record<string, Review>, balance: number | null, offset: number): RealPerf {
  const used = trades.filter((t) => !reviews[t.position]?.exclude);
  const rs = used.map(rOf).filter((v): v is number => v !== null && Number.isFinite(v)).map((r) => Math.max(-2, Math.min(10, r)));
  const wins = rs.filter((r) => r > 0.1); const losses = rs.filter((r) => r < -0.1);
  const decided = wins.length + losses.length;
  const days = new Set(used.map((t) => new Date((t.close_time - offset) * 1000).toLocaleDateString('sv-SE'))).size;
  // risco em US$ de cada trade = resultado ÷ R; em % do saldo atual
  const risks = used.flatMap((t) => { const r = rOf(t); return r && Math.abs(r) > 0.2 ? [Math.abs(t.net / r)] : []; }).sort((a, b) => a - b);
  const medRisk = risks.length ? risks[Math.floor(risks.length / 2)] : null;
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return {
    n: rs.length,
    winRate: decided ? wins.length / decided : null,
    payoff: wins.length && losses.length ? avg(wins) / -avg(losses) : null,
    tradesPerDay: days ? used.length / days : null,
    riskPct: medRisk && balance ? (medRisk / balance) * 100 : null,
    rs,
  };
}

// ---------- simulação ----------
export interface SimResult {
  pass: number;            // chance de passar todas as fases que faltam (0–1)
  phase: number[];         // chance de passar cada fase que falta, dado que chegou nela
  daysToFund: number | null; // dias operados até financiar (mediana, só de quem passou)
  payout: number;          // chance de receber o 1º saque, desde agora (0–1)
  payoutGivenFunded: number;
  daysToPayout: number | null; // dias operados desde agora até o 1º saque (mediana)
  firstPayout: number;     // valor médio do 1º saque (já com a sua parte)
  monthly: number;         // saque médio por mês de uma conta já financiada, nos 3 primeiros meses (conta perdida = 0)
  ev: number;              // quanto esta conta deve render em saques, em média, nos 3 primeiros meses financiada
  edge: number;            // expectativa por trade em R
  runs: number;
}

/** Gerador aleatório com semente (o resultado não muda a cada tela). */
function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

export interface SimPerf { rs: number[]; winRate: number; rr: number; riskPct: number; tradesPerDay: number }
/** O que entra na simulação: seus trades reais (sorteados) ou acerto + R:R. */
export function simPerf(perf: Perf, real: RealPerf): SimPerf {
  const useReal = perf.source === 'real' && real.n >= 10;
  return {
    rs: useReal ? real.rs : [],
    winRate: (useReal && real.winRate !== null ? real.winRate * 100 : perf.winRate),
    rr: useReal && real.payoff !== null ? real.payoff : perf.rr,
    riskPct: perf.riskPct,
    tradesPerDay: Math.max(0.3, useReal && real.tradesPerDay ? real.tradesPerDay : perf.tradesPerDay),
  };
}

const MAX_DAYS = 60; // por fase: ~3 meses de dias operados

export function simulate(a: PropAcct, p: SimPerf, runs = 2000): SimResult {
  const size = a.size; const risk = (p.riskPct / 100) * size;
  const rand = rng(hash(JSON.stringify([a.size, a.phases, a.dailyPct, a.maxPct, a.ddType, a.stage, a.progressPct, a.split, a.firstPayoutDays, a.payoutCap, p.riskPct, p.tradesPerDay, p.winRate, p.rr, p.rs.length, p.rs.slice(0, 50)])));
  const draw = p.rs.length ? () => p.rs[Math.floor(rand() * p.rs.length)] : () => (rand() * 100 < p.winRate ? p.rr : -1);
  const edge = p.rs.length ? p.rs.reduce((s, r) => s + r, 0) / p.rs.length : (p.winRate / 100) * p.rr - (1 - p.winRate / 100);
  const tradesToday = () => { const base = Math.floor(p.tradesPerDay); return Math.max(1, base + (rand() < p.tradesPerDay - base ? 1 : 0)); };
  const daily = (a.dailyPct / 100) * size; const maxLoss = (a.maxPct / 100) * size;
  const startStage = a.stage === 'failed' ? -1 : a.stage === 'funded' ? a.phases.length : a.stage;
  const payoutDays = Math.max(1, Math.round((a.firstPayoutDays * 5) / 7));

  /** Uma fase (ou o período até o saque). Devolve se sobreviveu, dias e lucro no fim. */
  const runPhase = (startPnl: number, target: number | null, minDays: number, untilDay: number | null): { ok: boolean; days: number; pnl: number } => {
    let eq = size + startPnl; let peak = Math.max(size, eq);
    for (let d = 1; d <= MAX_DAYS; d++) {
      const dayStart = eq;
      const floor = a.ddType === 'trailing' ? Math.min(size, peak) - maxLoss : size - maxLoss;
      const n = tradesToday();
      for (let i = 0; i < n; i++) {
        eq += draw() * risk;
        if (dayStart - eq >= daily || eq <= floor) return { ok: false, days: d, pnl: eq - size };
        if (target !== null && eq - size >= target) break; // bateu a meta: para o dia
      }
      peak = Math.max(peak, eq);
      if (target !== null && eq - size >= target) {
        // quem bate a meta antes dos dias mínimos só cumpre os dias com risco mínimo
        return { ok: true, days: Math.max(d, minDays), pnl: eq - size };
      }
      if (untilDay !== null && d >= untilDay && eq - size > 0) return { ok: true, days: d, pnl: eq - size };
    }
    return { ok: false, days: MAX_DAYS, pnl: eq - size };
  };

  if (startStage < 0) return { pass: 0, phase: [], daysToFund: null, payout: 0, payoutGivenFunded: 0, daysToPayout: null, firstPayout: 0, monthly: 0, ev: 0, edge, runs };
  const phasesLeft = a.phases.slice(startStage);
  const passed = phasesLeft.map(() => 0); const reached = phasesLeft.map(() => 0);
  let funded = 0; let paid = 0; let payoutSum = 0;
  const fundDays: number[] = []; const payDays: number[] = [];
  for (let k = 0; k < runs; k++) {
    let days = 0; let ok = true;
    for (let i = 0; i < phasesLeft.length; i++) {
      reached[i]++;
      const ph = phasesLeft[i];
      const r = runPhase(i === 0 ? (a.progressPct / 100) * size : 0, (ph.targetPct / 100) * size, ph.minDays, null);
      days += r.days;
      if (!r.ok) { ok = false; break; }
      passed[i]++;
    }
    if (!ok) continue;
    funded++; fundDays.push(days);
    const r = runPhase(startStage >= a.phases.length ? (a.progressPct / 100) * size : 0, null, 0, payoutDays);
    if (r.ok) {
      paid++; payDays.push(days + r.days);
      const gross = r.pnl * a.split;
      payoutSum += Math.min(a.payoutCap ?? Infinity, gross) + (a.refund ? a.price : 0);
    }
  }
  // 3 meses (63 dias operados) de conta financiada: saca a sua parte a cada ciclo e a conta volta ao tamanho inicial
  let sum3 = 0; const mRuns = 800; const every = Math.max(1, Math.round((a.payoutEveryDays * 5) / 7));
  const fundedStart = startStage >= a.phases.length ? (a.progressPct / 100) * size : 0;
  for (let k = 0; k < mRuns; k++) {
    let eq = size + fundedStart; let peak = Math.max(size, eq); let next = payoutDays;
    for (let d = 1; d <= 63; d++) {
      const dayStart = eq; const floor = a.ddType === 'trailing' ? Math.min(size, peak) - maxLoss : size - maxLoss;
      const n = tradesToday(); let dead = false;
      for (let i = 0; i < n; i++) { eq += draw() * risk; if (dayStart - eq >= daily || eq <= floor) { dead = true; break; } }
      if (dead) break;
      peak = Math.max(peak, eq);
      if (d >= next && eq > size) { sum3 += Math.min(a.payoutCap ?? Infinity, (eq - size) * a.split); eq = size; peak = size; next = d + every; }
    }
  }
  const med = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const payout = paid / runs;
  const firstPayout = paid ? payoutSum / paid : 0;
  return {
    pass: funded / runs,
    phase: passed.map((n, i) => (reached[i] ? n / reached[i] : 0)),
    daysToFund: med(fundDays),
    payout,
    payoutGivenFunded: funded ? paid / funded : 0,
    daysToPayout: med(payDays),
    firstPayout,
    monthly: sum3 / mRuns / 3,
    // daqui para frente (o que já foi pago é custo afundado): 3 meses de saques depois de financiada + a taxa devolvida
    ev: (funded / runs) * (sum3 / mRuns) + (a.refund ? payout * a.price : 0),
    edge,
    runs,
  };
}

/** Dias operados → dias corridos (5 de 7) → data. */
export const tradingToCalendar = (d: number) => Math.round((d * 7) / 5);
export const addDays = (days: number) => { const x = new Date(); x.setDate(x.getDate() + days); return x; };
export const usd = (v: number, dec = 0) => `US$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
export const kSize = (v: number) => (v >= 1000 ? `${(v / 1000).toLocaleString('pt-BR')}K` : String(v));
export const stageLabel = (a: PropAcct) => (a.stage === 'funded' ? 'Financiada' : a.stage === 'failed' ? 'Reprovada' : a.phases.length === 1 ? 'Avaliação' : `Fase ${a.stage + 1} de ${a.phases.length}`);
