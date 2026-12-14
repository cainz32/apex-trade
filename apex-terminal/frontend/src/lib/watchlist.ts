/** Watchlist salva: nomes "base" (EURUSD, XAUUSD), sem o sufixo da corretora — cada conta acha o seu (EURUSD.x, EURUSDm…). */
export interface WatchQuote { symbol: string; broker_symbol?: string; digits?: number; bid?: number; ask?: number; change_pct?: number | null; error?: string }

const KEY = 'apex:watchlist:v1';
export const DEFAULT_WATCHLIST = ['EURUSD', 'GBPUSD', 'USDJPY', 'XAUUSD', 'US100', 'US500', 'BTCUSD'];

/** "EURUSD.x" → "EURUSD", "XAUUSDm" → "XAUUSD", "GBPUSD+" → "GBPUSD"; nomes sem sufixo ficam como estão. */
export function baseSymbol(name: string): string {
  const trimmed = name.trim();
  const cut = trimmed.split(/[._+\-#!]/)[0] || trimmed;
  const lower = cut.match(/^([A-Z0-9]{3,})[a-z]{1,4}$/);
  return (lower ? lower[1] : cut).toUpperCase();
}

export function loadWatchlist(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as unknown;
    if (Array.isArray(raw) && raw.every((s) => typeof s === 'string')) return raw as string[];
  } catch { /* sem armazenamento */ }
  return DEFAULT_WATCHLIST;
}

export function saveWatchlist(list: string[]): void {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* sem armazenamento */ }
}
