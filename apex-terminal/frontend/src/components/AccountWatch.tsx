import { useEffect, useRef, useState } from 'react';
import { computeProp, loadPropConfig, type AccountStats, type PropConfig, type PropStatus } from '../lib/propRules';
import { serverDay } from '../lib/dailyRisk';
import type { HistoryTrade, Mt5Order, Mt5Position } from '../lib/types';

export interface AccountWatchState {
  history: HistoryTrade[];
  prop: { id: string; company: string; server: string; currency: string; config: PropConfig; saved: boolean; status: PropStatus | null } | null;
  /** Dia (servidor) em que a boleta desta conta ficou bloqueada pelas regras da mesa. */
  blockedDay: number | null;
}

interface Props {
  accountId: string;
  api: string;
  connected: boolean;
  positions: Mt5Position[];
  orders: Mt5Order[];
  serverOffset: number;
  /** Muda quando a configuração das regras desta conta é salva (relê do armazenamento). */
  configVersion: number;
  /** Muda quando você desbloqueia a boleta desta conta. */
  unblockVersion: number;
  onState: (accountId: string, state: AccountWatchState) => void;
  onAlert: (title: string, text: string) => void;
}

const blockKey = (id: string) => `apex:blocked:${id}`;
const readBlock = (id: string): number | null => { try { const v = Number(localStorage.getItem(blockKey(id))); return v > 0 ? v : null; } catch { return null; } };

/** Vigia de uma conta extra (várias contas ao mesmo tempo): histórico, regras da mesa e a proteção
 *  automática (avisar / zerar / zerar e bloquear) — igual à conta principal, mas pela porta desta conta. */
export default function AccountWatch({ accountId, api, connected, positions, orders, serverOffset, configVersion, unblockVersion, onState, onAlert }: Props) {
  const [history, setHistory] = useState<HistoryTrade[]>([]);
  const [info, setInfo] = useState<{ id: string; company: string; server: string; currency: string } | null>(null);
  const [stats, setStats] = useState<AccountStats | null>(null);
  const [prop, setProp] = useState<{ config: PropConfig; saved: boolean } | null>(null);
  const [blocked, setBlocked] = useState<number | null>(() => readBlock(accountId));
  useEffect(() => { if (unblockVersion > 0) setBlocked(readBlock(accountId)); }, [unblockVersion, accountId]);

  // Histórico (marcações no gráfico) a cada 30 s e quando uma posição fecha.
  useEffect(() => {
    if (!connected) { setHistory([]); return; }
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch(`${api}/api/mt5/history?days=30`, { signal: AbortSignal.timeout(8000) });
        if (response.ok && !cancelled) setHistory(((await response.json()) as { trades: HistoryTrade[] }).trades ?? []);
      } catch { /* mantém o último */ }
    };
    void load();
    const timer = window.setInterval(() => void load(), 30000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [api, connected, positions.length]);

  // Regras da mesa desta conta (detectadas pela corretora; configuração salva por login@servidor).
  useEffect(() => {
    if (!connected) { setStats(null); return; }
    let cancelled = false;
    const load = async () => {
      try {
        const [accRes, statsRes] = await Promise.all([
          fetch(`${api}/api/mt5/account`, { signal: AbortSignal.timeout(6000) }),
          fetch(`${api}/api/mt5/account-stats`, { signal: AbortSignal.timeout(10000) }),
        ]);
        if (cancelled) return;
        if (accRes.ok) {
          const acc = await accRes.json() as { login: number; company: string; server: string; currency: string };
          const id = `${acc.login}@${acc.server}`;
          setInfo((cur) => (cur?.id === id ? cur : { id, company: acc.company, server: acc.server, currency: acc.currency }));
          setProp(loadPropConfig(id, acc.company, acc.server));
        }
        if (statsRes.ok) setStats(await statsRes.json() as AccountStats);
      } catch { /* mantém o último */ }
    };
    void load();
    const timer = window.setInterval(() => void load(), 20000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [api, connected, positions.length, history.length, configVersion]);

  const equity = stats ? stats.balance + positions.reduce((sum, p) => sum + p.profit, 0) : 0;
  const status = prop && stats && prop.config.enabled ? computeProp(prop.config, stats, equity) : null;
  const today = serverDay(Date.now() / 1000 + serverOffset);

  // Proteção automática desta conta.
  const acted = useRef('');
  const latest = useRef({ positions, orders });
  latest.current = { positions, orders };
  useEffect(() => {
    if (!connected || !status?.breach || !prop) return;
    const key = `${today}-${status.breach}`;
    if (acted.current === key) return;
    acted.current = key;
    const action = prop.config.action;
    const name = info?.company || 'Conta';
    if (action === 'warn') { onAlert(`Regras da mesa · ${name}`, `${status.breach}.`); return; }
    const { positions: ps, orders: os } = latest.current;
    const symbols = [...new Set([...ps.map((p) => p.symbol), ...os.map((o) => o.symbol)])];
    void (async () => {
      for (const symbol of symbols) for (const what of ['CLOSE', 'CANCEL']) {
        await fetch(`${api}/api/bridge/action`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ symbol, action: what }), signal: AbortSignal.timeout(12000) }).catch(() => null);
      }
    })();
    if (action === 'flatten_block') { setBlocked(today); try { localStorage.setItem(blockKey(accountId), String(today)); } catch { /* sem armazenamento */ } }
    onAlert(`Regras da mesa · ${name}`, `${status.breach}: posições zeradas${action === 'flatten_block' ? ' e boleta desta conta bloqueada até amanhã' : ''}.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status?.breach, connected, today]);

  const blockedToday = blocked !== null && blocked === today ? blocked : null;
  const signature = JSON.stringify([history.length, history[0]?.close_time, info, prop, status, blockedToday]);
  useEffect(() => {
    onState(accountId, { history, prop: info && prop ? { ...info, ...prop, status } : null, blockedDay: blockedToday });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);
  return null;
}

export function unblockAccount(accountId: string): void {
  try { localStorage.removeItem(blockKey(accountId)); } catch { /* sem armazenamento */ }
}
