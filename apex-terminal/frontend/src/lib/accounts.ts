/** Várias contas ao mesmo tempo: um MT5 por conta, cada um com o seu conector (porta própria).
 *  O principal (8765) é o "em uso"; os outros são ajudantes (8766+). Aqui ficam as contas ligadas
 *  e, para cada conta extra, o canal ao vivo (posições, ordens, saldo e margem). */
import { useEffect, useMemo, useState } from 'react';
import type { LiveAccount } from '../components/AccountBar';
import type { Mt5Order, Mt5Position, Mt5Status } from './types';

export const MAIN_API = 'http://127.0.0.1:8765';
export const apiFor = (port: number) => `http://127.0.0.1:${port}`;
const COLORS = ['#3fd3a4', '#6eaaff', '#e8b65d', '#b48cff', '#ff8f6b', '#5fd0e6'];

export interface TerminalInfo { id: string; name: string; port?: number | null; connector?: boolean; active?: boolean; running?: boolean }
export interface Account { id: string; name: string; color: string; port: number; api: string; main: boolean }
export interface AccountData { status: Mt5Status | null; positions: Mt5Position[]; orders: Mt5Order[]; live: LiveAccount | null; serverOffset: number; /** ms da última resposta do conector desta conta */ latency?: number }

/** Lista de MT5 do conector principal (a cada 5 s) → contas com conector de pé. */
export function useAccounts(enabled: boolean, mainTerminalId: string | null | undefined, refreshKey: number): Account[] {
  const [terms, setTerms] = useState<TerminalInfo[]>([]);
  useEffect(() => {
    // Conector principal reconectando: mantém a última lista (as outras contas seguem operando).
    if (!enabled) return;
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch(`${MAIN_API}/api/terminals`, { signal: AbortSignal.timeout(5000) });
        if (!response.ok) return;
        const data = await response.json() as { terminals?: TerminalInfo[] };
        if (!cancelled) setTerms((current) => (JSON.stringify(current) === JSON.stringify(data.terminals ?? []) ? current : data.terminals ?? []));
      } catch { /* mantém a última lista */ }
    };
    void load();
    const timer = window.setInterval(() => void load(), 5000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [enabled, refreshKey]);
  return useMemo(() => terms.flatMap((t, index) => {
    const main = mainTerminalId ? t.id === mainTerminalId : Boolean(t.active);
    const port = main ? 8765 : t.port;
    if (!port || (!main && !t.connector)) return [];
    return [{ id: t.id, name: t.name, color: COLORS[index % COLORS.length], port, api: main ? MAIN_API : apiFor(port), main }];
  }), [terms, mainTerminalId]);
}

/** Canal ao vivo de cada conta extra (a principal continua com o canal de sempre no App). */
export function useExtraAccountData(extras: Account[]): Record<string, AccountData> {
  const [data, setData] = useState<Record<string, AccountData>>({});
  const signature = extras.map((a) => `${a.id}:${a.port}`).join(',');
  useEffect(() => {
    const cleanups: (() => void)[] = [];
    const update = (id: string, patch: Partial<AccountData>) => setData((current) => ({
      ...current,
      [id]: { ...(current[id] ?? { status: null, positions: [], orders: [], live: null, serverOffset: 0 }), ...patch },
    }));
    for (const account of extras) {
      let closed = false; let socket: WebSocket | null = null; let retry = 0; let flushTimer = 0;
      const open = () => {
        socket = new WebSocket(`${account.api.replace(/^http/, 'ws')}/ws/account`);
        // Tempo real: mensagens que chegam juntas viram um desenho só (no próximo quadro).
        let latest: Partial<AccountData> = {}; let lastKey = '';
        const apply = () => { flushTimer = 0; const patch = latest; latest = {}; if (Object.keys(patch).length) update(account.id, patch); };
        socket.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data) as { positions?: Mt5Position[]; orders?: Mt5Order[]; account?: LiveAccount | null };
            if (Array.isArray(msg.positions)) latest.positions = msg.positions;
            if (Array.isArray(msg.orders)) latest.orders = msg.orders;
            if (msg.account !== undefined) latest.live = msg.account;
            const key = `${(msg.positions ?? []).map((p) => p.ticket).join(',')}|${(msg.orders ?? []).map((o) => `${o.ticket}:${o.price_open}`).join(',')}`;
            if (key !== lastKey) { lastKey = key; window.clearTimeout(flushTimer); apply(); return; }
            if (!flushTimer) flushTimer = document.hidden ? window.setTimeout(apply, 2000) : window.setTimeout(apply, 16);
          } catch { /* mensagem inválida */ }
        };
        socket.onclose = () => { if (!closed) retry = window.setTimeout(open, 2000); };
      };
      open();
      // Igual à conta principal: um "desconectado" isolado (MT5 ocupado) não derruba a conta para demonstração.
      let wasConnected = false; let streak = 0;
      const status = async () => {
        try {
          const t0 = performance.now();
          const response = await fetch(`${account.api}/api/mt5/status`, { signal: AbortSignal.timeout(3000) });
          if (!response.ok) return;
          const next = await response.json() as Mt5Status;
          const latency = Math.round(performance.now() - t0);
          if (!next.connected && wasConnected && ++streak < 4) return;
          streak = 0; wasConnected = Boolean(next.connected);
          update(account.id, { status: next, latency });
        } catch { /* ajudante subindo ou ocupado: mantém o último estado */ }
      };
      const offset = async () => {
        try {
          const response = await fetch(`${account.api}/api/mt5/server-time`, { signal: AbortSignal.timeout(4000) });
          if (response.ok) update(account.id, { serverOffset: (await response.json() as { offset_seconds: number }).offset_seconds });
        } catch { /* tenta de novo */ }
      };
      void status(); void offset();
      const t1 = window.setInterval(() => void status(), 4000);
      const t2 = window.setInterval(() => void offset(), 5 * 60 * 1000);
      cleanups.push(() => { closed = true; window.clearTimeout(retry); window.clearTimeout(flushTimer); socket?.close(); window.clearInterval(t1); window.clearInterval(t2); });
    }
    setData((current) => Object.fromEntries(Object.entries(current).filter(([id]) => extras.some((a) => a.id === id))));
    return () => cleanups.forEach((fn) => fn());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);
  return data;
}

/** Nome curto da conta para etiquetas: tira "MT5", "MetaTrader 5", "Terminal", "Ltd"... e, se não sobrar
 *  nada (MT5 genérico), usa a corretora da conta. Ex.: "GoatFunded MT5 Terminal" → "GoatFunded",
 *  "MetaTrader 5" (Pepperstone) → "Pepperstone", "Five Percent Online MT5" → "Five Percent". */
export function shortAccountName(name: string, company?: string | null): string {
  const clean = (text: string) => text
    .replace(/\b(meta\s*trader\s*5?|mt\s*5|terminal|online|platform|plataforma|ltd\.?|limited|llc|inc\.?|group|pty)\b/gi, ' ')
    .replace(/[·_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return clean(name) || (company ? clean(company) : '') || name;
}
