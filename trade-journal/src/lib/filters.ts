/** Filtros do diário inteiro (período, conta, lado, setups, ativos, dinheiro real ou simulado). */
import type { Data, Trade } from './store';

export type Preset = 'hoje' | 'semana' | 'mes' | '30d' | '90d' | 'ano' | 'tudo' | 'custom';
export interface Filter { preset: Preset; from?: string; to?: string; account: string; side: '' | 'Compra' | 'Venda'; setups: string[]; symbols: string[]; mode: 'real' | 'sim' }
export const PRESETS: [Preset, string][] = [['hoje', 'Hoje'], ['semana', 'Esta semana'], ['mes', 'Este mês'], ['30d', 'Últimos 30d'], ['90d', 'Últimos 90d'], ['ano', 'Este ano'], ['tudo', 'Tudo'], ['custom', 'Personalizado']];
export const defaultFilter = (): Filter => ({ preset: 'tudo', account: '', side: '', setups: [], symbols: [], mode: 'real' });

export function range(f: Filter): [Date, Date] {
  const now = new Date(); const d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()); const end = new Date(8.64e15);
  switch (f.preset) {
    case 'hoje': return [d0, end];
    case 'semana': return [new Date(+d0 - ((d0.getDay() + 6) % 7) * 86400000), end];
    case 'mes': return [new Date(now.getFullYear(), now.getMonth(), 1), end];
    case '30d': return [new Date(+d0 - 29 * 86400000), end];
    case '90d': return [new Date(+d0 - 89 * 86400000), end];
    case 'ano': return [new Date(now.getFullYear(), 0, 1), end];
    case 'custom': return [f.from ? new Date(`${f.from}T00:00`) : new Date(0), f.to ? new Date(+new Date(`${f.to}T00:00`) + 86400000) : end];
    default: return [new Date(0), end];
  }
}
export const presetLabel = (f: Filter) => PRESETS.find(([k]) => k === f.preset)?.[1] ?? 'Tudo';

/** Contas de dinheiro simulado = fase Demo. */
export const isSimAccount = (d: Data, id: string) => d.accounts.find((a) => a.id === id)?.phase === 'Demo';

/** Só modo + conta (sem período): para curvas e calendários. */
export function scope(trades: Trade[], f: Filter, d: Data) {
  return trades.filter((t) => (f.mode === 'sim' ? isSimAccount(d, t.accountId) : !isSimAccount(d, t.accountId)) && (!f.account || t.accountId === f.account));
}
export function applyFilter(trades: Trade[], f: Filter, d: Data) {
  const [a, b] = range(f);
  return scope(trades, f, d).filter((t) => { const x = new Date(t.open); return x >= a && x < b && (!f.side || t.side === f.side) && (!f.setups.length || f.setups.includes(t.setup ?? '')) && (!f.symbols.length || f.symbols.includes(t.symbol)); });
}
export const activeCount = (f: Filter) => (f.preset !== 'tudo' ? 1 : 0) + (f.account ? 1 : 0) + (f.side ? 1 : 0) + (f.setups.length ? 1 : 0) + (f.symbols.length ? 1 : 0);
