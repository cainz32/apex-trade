/** Regras da mesa proprietária: detectadas pela corretora/servidor do MT5, com o tamanho da conta
 *  vindo do primeiro depósito. O MT5 não informa as regras — os programas abaixo são os valores
 *  publicados pelas mesas (confira no painel da sua mesa; tudo é editável). */

export type MaxLossType = 'static' | 'trailing';
export interface PropProgram {
  id: string;
  name: string;
  /** Perda diária (% do tamanho da conta), 0 = não tem. */
  dailyLossPct: number;
  /** Perda máxima (% do tamanho da conta). */
  maxLossPct: number;
  maxLossType: MaxLossType;
  /** Meta de lucro da fase (%), 0 = conta financiada (sem meta). */
  profitTargetPct: number;
  minDays: number;
  /** Nenhum dia pode passar de X% do lucro total; 0 = sem regra. */
  consistencyPct: number;
  note?: string;
}
export interface PropFirm { id: string; name: string; match: RegExp; programs: PropProgram[] }

export const FIRMS: PropFirm[] = [
  {
    id: 'goat', name: 'Goat Funded Trader', match: /goat/i, programs: [
      { id: 'goat-instant', name: 'Instant GOAT (financiada)', dailyLossPct: 3, maxLossPct: 6, maxLossType: 'trailing', profitTargetPct: 0, minDays: 5, consistencyPct: 15, note: 'Consistência só atrasa o saque.' },
      { id: 'goat-2step-1', name: '2 fases — fase 1', dailyLossPct: 5, maxLossPct: 10, maxLossType: 'static', profitTargetPct: 8, minDays: 0, consistencyPct: 0 },
      { id: 'goat-2step-2', name: '2 fases — fase 2', dailyLossPct: 5, maxLossPct: 10, maxLossType: 'static', profitTargetPct: 5, minDays: 0, consistencyPct: 0 },
      { id: 'goat-2step-f', name: '2 fases — financiada', dailyLossPct: 5, maxLossPct: 10, maxLossType: 'static', profitTargetPct: 0, minDays: 0, consistencyPct: 0 },
    ],
  },
  {
    id: 'the5ers', name: 'The5%ers', match: /5\s*%?\s*ers|the5ers|five\s*percent/i, programs: [
      { id: '5ers-hyper', name: 'Hyper Growth', dailyLossPct: 3, maxLossPct: 6, maxLossType: 'static', profitTargetPct: 10, minDays: 0, consistencyPct: 0, note: 'Perda diária pausa até o próximo dia (não encerra).' },
      { id: '5ers-hs-1', name: 'High Stakes — fase 1', dailyLossPct: 5, maxLossPct: 10, maxLossType: 'static', profitTargetPct: 8, minDays: 3, consistencyPct: 0 },
      { id: '5ers-hs-2', name: 'High Stakes — fase 2', dailyLossPct: 5, maxLossPct: 10, maxLossType: 'static', profitTargetPct: 5, minDays: 3, consistencyPct: 0 },
      { id: '5ers-hs-f', name: 'High Stakes — financiada', dailyLossPct: 5, maxLossPct: 10, maxLossType: 'static', profitTargetPct: 0, minDays: 0, consistencyPct: 0 },
      { id: '5ers-boot', name: 'Bootcamp (avaliação)', dailyLossPct: 0, maxLossPct: 5, maxLossType: 'static', profitTargetPct: 6, minDays: 0, consistencyPct: 0 },
    ],
  },
  {
    id: 'ftmo', name: 'FTMO', match: /ftmo/i, programs: [
      { id: 'ftmo-1', name: 'Challenge', dailyLossPct: 5, maxLossPct: 10, maxLossType: 'static', profitTargetPct: 10, minDays: 4, consistencyPct: 0 },
      { id: 'ftmo-2', name: 'Verification', dailyLossPct: 5, maxLossPct: 10, maxLossType: 'static', profitTargetPct: 5, minDays: 4, consistencyPct: 0 },
      { id: 'ftmo-f', name: 'FTMO Account', dailyLossPct: 5, maxLossPct: 10, maxLossType: 'static', profitTargetPct: 0, minDays: 0, consistencyPct: 0 },
    ],
  },
  {
    id: 'fundednext', name: 'FundedNext', match: /fundednext|funded\s*next/i, programs: [
      { id: 'fn-stellar-2', name: 'Stellar 2 fases', dailyLossPct: 5, maxLossPct: 10, maxLossType: 'static', profitTargetPct: 8, minDays: 0, consistencyPct: 0 },
      { id: 'fn-stellar-1', name: 'Stellar 1 fase', dailyLossPct: 3, maxLossPct: 6, maxLossType: 'static', profitTargetPct: 10, minDays: 0, consistencyPct: 0 },
    ],
  },
];
export const CUSTOM: PropProgram = { id: 'custom', name: 'Personalizado', dailyLossPct: 5, maxLossPct: 10, maxLossType: 'static', profitTargetPct: 0, minDays: 0, consistencyPct: 0 };

export interface PropConfig {
  enabled: boolean;
  firmId: string;
  program: PropProgram;
  /** Tamanho da conta; 0 = automático (primeiro depósito no MT5). */
  size: number;
  /** Ação ao chegar perto do limite. */
  action: 'warn' | 'flatten' | 'flatten_block';
  /** Agir ao usar X% do limite (folga para o spread/slippage). */
  bufferPct: number;
}

export function detectFirm(company?: string | null, server?: string | null): PropFirm | null {
  const text = `${company ?? ''} ${server ?? ''}`;
  return FIRMS.find((f) => f.match.test(text)) ?? null;
}

const key = (account: string) => `apex:prop:v1:${account}`;
export function loadPropConfig(account: string, company?: string | null, server?: string | null): { config: PropConfig; saved: boolean } {
  try {
    const raw = JSON.parse(localStorage.getItem(key(account)) ?? 'null') as PropConfig | null;
    if (raw && raw.program) return { config: { ...defaults(company, server), ...raw }, saved: true };
  } catch { /* sem armazenamento */ }
  return { config: defaults(company, server), saved: false };
}
export function savePropConfig(account: string, config: PropConfig): void {
  try { localStorage.setItem(key(account), JSON.stringify(config)); } catch { /* sem armazenamento */ }
}
function defaults(company?: string | null, server?: string | null): PropConfig {
  const firm = detectFirm(company, server);
  return { enabled: Boolean(firm), firmId: firm?.id ?? 'custom', program: firm?.programs[0] ?? CUSTOM, size: 0, action: 'warn', bufferPct: 90 };
}

export interface AccountStats {
  initial_balance: number; deposits: number; withdrawals: number; balance: number; equity: number;
  peak_balance: number; start_of_day_balance: number; today_server_day: number;
  days: { day: number; net: number }[]; trading_days: number;
}

export interface PropStatus {
  size: number;
  daily: { limit: number; used: number; remaining: number; ratio: number } | null;
  max: { floor: number; remaining: number; ratio: number; limit: number };
  target: { goal: number; profit: number; ratio: number } | null;
  consistency: { best: number; total: number; ratio: number; ok: boolean } | null;
  days: { done: number; min: number } | null;
  /** Primeira regra que passou da folga (para avisar/zerar). */
  breach: string | null;
}

/** Situação da conta pelas regras. `equity` = saldo + flutuante agora. */
export function computeProp(cfg: PropConfig, stats: AccountStats, equity: number): PropStatus {
  const p = cfg.program;
  const size = cfg.size > 0 ? cfg.size : stats.initial_balance || stats.balance;
  const buffer = Math.min(100, Math.max(50, cfg.bufferPct)) / 100;
  let breach: string | null = null;

  let daily: PropStatus['daily'] = null;
  if (p.dailyLossPct > 0) {
    const limit = size * p.dailyLossPct / 100;
    const used = Math.max(0, stats.start_of_day_balance - equity);
    daily = { limit, used, remaining: limit - used, ratio: limit > 0 ? used / limit : 0 };
    if (daily.ratio >= buffer) breach = `Perda diária da mesa: ${Math.round(daily.ratio * 100)}% do limite usado`;
  }
  const limit = size * p.maxLossPct / 100;
  // Trailing: acompanha o maior saldo e para de subir no saldo inicial (padrão das mesas).
  const floor = p.maxLossType === 'trailing' ? Math.max(size - limit, Math.min(stats.peak_balance - limit, size)) : size - limit;
  const maxUsed = Math.max(0, (floor + limit) - equity);
  const max = { floor, remaining: equity - floor, ratio: limit > 0 ? maxUsed / limit : 0, limit };
  if (!breach && max.ratio >= buffer) breach = `Perda máxima da mesa: ${Math.round(max.ratio * 100)}% do limite usado`;

  const profit = stats.balance - size;
  const target = p.profitTargetPct > 0 ? { goal: size * p.profitTargetPct / 100, profit, ratio: Math.max(0, profit) / (size * p.profitTargetPct / 100) } : null;

  let consistency: PropStatus['consistency'] = null;
  if (p.consistencyPct > 0) {
    const total = stats.days.reduce((a, d) => a + d.net, 0);
    const best = stats.days.reduce((a, d) => Math.max(a, d.net), 0);
    const ratio = total > 0 ? best / total : 0;
    consistency = { best, total, ratio, ok: total <= 0 || ratio * 100 < p.consistencyPct };
  }
  return { size, daily, max, target, consistency, days: p.minDays > 0 ? { done: stats.trading_days, min: p.minDays } : null, breach };
}
