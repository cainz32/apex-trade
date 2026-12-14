/** Replay de mercado: operações simuladas resolvidas vela a vela (nunca vão para o MT5). */
import type { Candle, Mt5Order, Mt5Position } from './types';
import type { SymbolSpec } from './drawings';

export type SimStatus = 'pending' | 'open' | 'closed';
export interface SimTrade {
  id: number;
  buy: boolean;
  /** Preço da ordem (pendente) ou da entrada (aberta). */
  entry: number;
  stop: number;
  target: number;
  lot: number;
  /** Risco em dinheiro na abertura (para o resultado em R). */
  riskMoney: number;
  status: SimStatus;
  placedTime: number;
  openTime?: number;
  closeTime?: number;
  exit?: number;
  reason?: 'stop' | 'target' | 'manual';
  /** Pendente: limite (preço melhor que o atual) ou stop. */
  kind: 'market' | 'limit' | 'stop';
}

/** Valor de 1 unidade de preço × 1 lote (pelo tick do ativo). */
export function moneyPerPoint(spec: SymbolSpec): number {
  return spec.tickSize > 0 ? spec.tickValue / spec.tickSize : 0;
}

export function tradeMoney(t: SimTrade, spec: SymbolSpec, price?: number): number {
  const ref = t.status === 'closed' ? (t.exit ?? t.entry) : (price ?? t.entry);
  if (t.status === 'pending') return 0;
  return (ref - t.entry) * (t.buy ? 1 : -1) * moneyPerPoint(spec) * t.lot;
}

/** Resultado em R (o stop inicial vale 1R). */
export function tradeR(t: SimTrade, price?: number): number {
  const risk = Math.abs(t.entry - t.stop);
  if (risk <= 0 || t.status === 'pending') return 0;
  const ref = t.status === 'closed' ? (t.exit ?? t.entry) : (price ?? t.entry);
  return ((ref - t.entry) * (t.buy ? 1 : -1)) / risk;
}

/** Lote pelo risco em dinheiro e distância do stop (arredondado para baixo no passo do ativo). */
export function lotFor(riskMoney: number, entry: number, stop: number, spec: SymbolSpec): number {
  const perLot = Math.abs(entry - stop) * moneyPerPoint(spec);
  if (perLot <= 0) return spec.volumeMin;
  const step = spec.volumeStep > 0 ? spec.volumeStep : 0.01;
  const raw = Math.floor(riskMoney / perLot / step + 1e-9) * step;
  return Number(Math.max(spec.volumeMin, Math.min(spec.volumeMax || raw, raw)).toFixed(4));
}

/**
 * Avança uma vela: pendentes entram quando o preço toca; abertas saem no stop ou no alvo.
 * Abertura com gap além do stop/alvo sai no preço de abertura (como no mercado real).
 * Stop e alvo na mesma vela: conta o stop (conservador — sem saber a ordem dentro da vela).
 */
export function advanceTrades(trades: SimTrade[], bar: Candle): SimTrade[] {
  return trades.map((input) => {
    let t = input;
    if (t.status === 'pending') {
      const touched = bar.low <= t.entry && bar.high >= t.entry;
      const gapped = t.kind === 'limit' ? (t.buy ? bar.open < t.entry : bar.open > t.entry) : (t.buy ? bar.open > t.entry : bar.open < t.entry);
      if (!touched && !gapped) return t;
      t = { ...t, status: 'open', openTime: bar.time, entry: gapped ? bar.open : t.entry };
      // Entrou nesta vela: não dá para saber se o alvo veio depois; só o stop conta (conservador).
      const stopNow = t.stop > 0 && (t.buy ? bar.low <= t.stop : bar.high >= t.stop);
      return stopNow ? close(t, t.stop, bar.time, 'stop') : t;
    }
    if (t.status !== 'open') return t;
    const sign = t.buy ? 1 : -1;
    // Gap na abertura da vela.
    if (t.stop > 0 && (bar.open - t.stop) * sign <= 0) return close(t, bar.open, bar.time, 'stop');
    if (t.target > 0 && (bar.open - t.target) * sign >= 0) return close(t, bar.open, bar.time, 'target');
    const hitStop = t.stop > 0 && (t.buy ? bar.low <= t.stop : bar.high >= t.stop);
    const hitTarget = t.target > 0 && (t.buy ? bar.high >= t.target : bar.low <= t.target);
    if (hitStop) return close(t, t.stop, bar.time, 'stop');
    if (hitTarget) return close(t, t.target, bar.time, 'target');
    return t;
  });
}

function close(t: SimTrade, exit: number, time: number, reason: SimTrade['reason']): SimTrade {
  return { ...t, status: 'closed', exit, closeTime: time, reason };
}

export interface ReplaySummary { trades: number; wins: number; losses: number; winRate: number; totalR: number; money: number; avgR: number }
export function summarize(trades: SimTrade[], spec: SymbolSpec): ReplaySummary {
  const closed = trades.filter((t) => t.status === 'closed');
  const rs = closed.map((t) => tradeR(t));
  const wins = rs.filter((r) => r > 0.0001).length;
  const losses = rs.filter((r) => r < -0.0001).length;
  const totalR = rs.reduce((a, b) => a + b, 0);
  return {
    trades: closed.length, wins, losses, winRate: closed.length ? wins / closed.length : 0,
    totalR, avgR: closed.length ? totalR / closed.length : 0,
    money: closed.reduce((a, t) => a + tradeMoney(t, spec), 0),
  };
}

/** Converte as simuladas para o formato do MT5: as mesmas linhas arrastáveis do gráfico real. */
export function asMt5(trades: SimTrade[], symbol: string, price: number, spec: SymbolSpec): { positions: Mt5Position[]; orders: Mt5Order[] } {
  const positions: Mt5Position[] = [];
  const orders: Mt5Order[] = [];
  for (const t of trades) {
    if (t.status === 'open') positions.push({ ticket: t.id, symbol, type: t.buy ? 'BUY' : 'SELL', volume: t.lot, price_open: t.entry, price_current: price, profit: tradeMoney(t, spec, price), sl: t.stop, tp: t.target });
    if (t.status === 'pending') {
      // Tipos do MT5: 2 compra limite, 3 venda limite, 4 compra stop, 5 venda stop.
      const type = t.kind === 'limit' ? (t.buy ? 2 : 3) : (t.buy ? 4 : 5);
      orders.push({ ticket: t.id, symbol, type, volume_current: t.lot, price_open: t.entry, sl: t.stop, tp: t.target, comment: 'replay' });
    }
  }
  return { positions, orders };
}

/** Ações das linhas do gráfico (arrastar stop/alvo, fechar, cancelar) aplicadas às simuladas. */
export function applyAction(trades: SimTrade[], body: Record<string, unknown>, price: number, time: number): { trades: SimTrade[]; message: string } {
  const ticket = Number(body.ticket);
  const action = String(body.action);
  let message = 'Feito (replay).';
  const next = trades.map((t) => {
    if (t.id !== ticket) return t;
    if (action === 'CLOSE_POSITION' && t.status === 'open') { message = 'Posição fechada (replay).'; return close(t, price, time, 'manual'); }
    if (action === 'CANCEL_ORDER' && t.status === 'pending') { message = 'Ordem cancelada (replay).'; return { ...t, status: 'closed' as const, reason: 'manual' as const, exit: undefined, closeTime: time }; }
    if (action === 'MODIFY_POSITION' || action === 'MODIFY_ORDER') {
      const patch: Partial<SimTrade> = {};
      if (typeof body.sl === 'number') patch.stop = body.sl;
      if (typeof body.tp === 'number') patch.target = body.tp;
      if (typeof body.price === 'number' && t.status === 'pending') patch.entry = body.price;
      return { ...t, ...patch };
    }
    return t;
  });
  // Ordem cancelada não entra no resultado.
  return { trades: next.filter((t) => !(t.status === 'closed' && t.exit === undefined)), message };
}
