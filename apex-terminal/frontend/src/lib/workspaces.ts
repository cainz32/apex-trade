/** Layouts salvos (como os "layouts" do TradingView): cada um guarda os gráficos (ativo, período, conta)
 *  e o que fica aberto na tela (boleta, lista de ativos, painel de posições). Trocar de layout guarda o
 *  atual antes, então cada um continua do jeito que você deixou. Alt+1..9 troca. */
import type { Timeframe } from './types';

export interface WsChart { id: string; symbol: string; timeframe: Timeframe; account?: string }
export interface Workspace {
  id: string;
  name: string;
  charts: WsChart[];
  boleta: 'open' | 'min' | 'off';
  watchlist: boolean;
  panel: boolean;
}

const KEY = 'apex:workspaces:v1';
const ACTIVE_KEY = 'apex:workspace-active';
let seq = 0;
export const newId = () => `ws-${Date.now().toString(36)}-${(seq += 1)}`;

const chart = (n: number, symbol: string, timeframe: Timeframe, account?: string): WsChart => ({ id: `chart-${Date.now()}-${n}`, symbol, timeframe, ...(account ? { account } : {}) });

/** Os 4 modelos iniciais, montados a partir do gráfico que está na tela. */
export function defaultWorkspaces(current: WsChart[], accountIds: string[]): Workspace[] {
  const symbol = current[0]?.symbol ?? 'EURUSD';
  const first = current[0] ?? chart(0, symbol, 'M5');
  const [a1, a2] = accountIds;
  return [
    { id: 'ws-foco', name: 'Foco', charts: [{ ...first }], boleta: 'open', watchlist: false, panel: false },
    { id: 'ws-duas', name: 'Duas contas', charts: [chart(1, symbol, 'M5', a1), chart(2, symbol, 'M5', a2 ?? a1)], boleta: 'open', watchlist: false, panel: false },
    { id: 'ws-analise', name: 'Análise', charts: [chart(3, symbol, 'H4'), chart(4, symbol, 'H1'), chart(5, symbol, 'M15'), chart(6, symbol, 'M5')], boleta: 'min', watchlist: true, panel: false },
    { id: 'ws-exec', name: 'Execução', charts: [chart(7, symbol, 'M15'), chart(8, symbol, 'M1')], boleta: 'open', watchlist: false, panel: true },
  ];
}

const valid = (w: Workspace) => w && typeof w.id === 'string' && typeof w.name === 'string' && Array.isArray(w.charts)
  && w.charts.length >= 1 && w.charts.length <= 6 && w.charts.every((c) => c && c.id && c.symbol && c.timeframe);

export function loadWorkspaces(): Workspace[] | null {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Workspace[] | null;
    if (Array.isArray(list) && list.length && list.every(valid)) return list;
  } catch { /* volta aos modelos */ }
  return null;
}
export function saveWorkspaces(list: Workspace[]) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* sem armazenamento */ } }
export function loadActiveWorkspace(): string | null { try { return localStorage.getItem(ACTIVE_KEY); } catch { return null; } }
export function saveActiveWorkspace(id: string | null) { try { if (id) localStorage.setItem(ACTIVE_KEY, id); else localStorage.removeItem(ACTIVE_KEY); } catch { /* sem armazenamento */ } }
