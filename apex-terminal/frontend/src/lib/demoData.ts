import type { Candle, Timeframe } from './types';

export const timeframeSeconds: Record<Timeframe, number> = {
  M1: 60, M2: 120, M3: 180, M4: 240, M5: 300, M6: 360, M10: 600, M12: 720, M15: 900, M20: 1200, M30: 1800,
  H1: 3600, H2: 7200, H3: 10800, H4: 14400, H6: 21600, H8: 28800, H12: 43200, D1: 86400, W1: 604800, MN1: 2592000,
};

/** Todos os períodos do MT5, em grupos (seletor de tempo gráfico). */
export const TIMEFRAME_GROUPS: { label: string; items: Timeframe[] }[] = [
  { label: 'MINUTOS', items: ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M10', 'M12', 'M15', 'M20', 'M30'] },
  { label: 'HORAS', items: ['H1', 'H2', 'H3', 'H4', 'H6', 'H8', 'H12'] },
  { label: 'DIAS', items: ['D1', 'W1', 'MN1'] },
];
export const ALL_TIMEFRAMES: Timeframe[] = TIMEFRAME_GROUPS.flatMap((group) => group.items);
export const DEFAULT_TF_FAVORITES: Timeframe[] = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1'];

export function timeframeLabel(tf: Timeframe): string {
  const n = Number(tf.replace(/\D/g, ''));
  if (tf.startsWith('MN')) return '1 mês';
  if (tf.startsWith('M')) return `${n} minuto${n > 1 ? 's' : ''}`;
  if (tf.startsWith('H')) return `${n} hora${n > 1 ? 's' : ''}`;
  if (tf.startsWith('W')) return '1 semana';
  return '1 dia';
}

const basePrices: Record<string, number> = {
  EURUSD: 1.085,
  GBPUSD: 1.271,
  USDJPY: 151.2,
  XAUUSD: 2350,
  US100: 18200,
  US500: 5250,
  BTCUSD: 67500,
  ETHUSD: 3500,
};

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seededRandom(seed: number): () => number {
  let state = seed || 1;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates deterministic OHLC demo candles. These are visual test data only,
 * not market quotes and never suitable for trading decisions.
 */
export function makeDemoCandles(symbol: string, timeframe: Timeframe, count = 120): Candle[] {
  const interval = timeframeSeconds[timeframe];
  const now = Math.floor(Date.now() / 1000 / interval) * interval;
  const base = basePrices[symbol] ?? 100;
  const volatility = base < 10 ? base * 0.00042 : base < 1000 ? base * 0.00048 : base * 0.00034;
  const random = seededRandom(hashString(`${symbol}:${timeframe}`));
  const result: Candle[] = [];
  let previous = base;
  let trend = 0;

  for (let index = count - 1; index >= 0; index -= 1) {
    // Change the short-term directional bias periodically to avoid a smooth sine-wave appearance.
    if (index % 17 === 0) trend = (random() - 0.5) * volatility * 0.42;

    const open = previous;
    const shock = (random() - 0.49) * volatility * 2.2;
    const body = trend + shock;
    const close = Math.max(base * 0.1, open + body);
    const upperWick = volatility * (0.12 + random() * 0.72);
    const lowerWick = volatility * (0.12 + random() * 0.72);
    const high = Math.max(open, close) + upperWick;
    const low = Math.max(base * 0.05, Math.min(open, close) - lowerWick);

    result.push({
      time: now - index * interval,
      open,
      high,
      low,
      close,
    });
    previous = close;
  }

  return result;
}
