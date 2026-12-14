/** Apex Móvel: fala só com o porteiro do Apex no PC (mesma origem, /m/api), com o token do PIN. */
import type { BoletaState, BridgeResult, Candle, HistoryTrade, Mt5Order, Mt5Position } from '../lib/types';
import type { GuardSettings } from '../lib/guard';

const TOKEN = 'apex-m:token';
export const getToken = () => { try { return localStorage.getItem(TOKEN); } catch { return null; } };
export const setToken = (t: string | null) => { try { if (t) localStorage.setItem(TOKEN, t); else localStorage.removeItem(TOKEN); } catch { /* modo privado */ } };

export class AuthError extends Error {}

async function call<T>(path: string, init?: RequestInit, ms = 12000): Promise<T> {
  const token = getToken();
  const res = await fetch(`/m/api/${path}`, {
    ...init,
    headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    signal: AbortSignal.timeout(ms),
  });
  const data = await res.json().catch(() => ({})) as T & { detail?: unknown };
  if (res.status === 401) throw new AuthError(typeof data.detail === 'string' ? data.detail : 'Digite o PIN.');
  if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : `Erro ${res.status}`);
  return data;
}

export interface Me { allowTrading: boolean; guard: GuardSettings | null; accounts: { id: string; name: string }[]; device: string }
export interface MEvent { id: number; at: number; kind: string; account: string; title: string; body: string; ticket?: number; symbol?: string }
export interface Account { login: number; server: string; company?: string; balance: number; equity: number; profit?: number; currency?: string; margin_free?: number }
export interface BridgeInfo { available: boolean; message?: string; eas: { symbol: string; alive: boolean; accepting: boolean }[]; symbol_state: BoletaState | null; broker_symbol?: string | null; can_execute?: boolean; reason?: string | null; direct_enabled?: boolean; route?: string | null }
export interface OrderPlan { ok: boolean; message: string; broker_symbol?: string; volume?: number; price?: number; sl?: number; tp?: number; loss?: number; reward?: number | null }
export interface Tick { symbol: string; broker_symbol?: string; bid: number; ask: number; digits?: number; time: number }

export interface DayAcc {
  id: string; name: string; status: 'offline' | 'loading' | 'none' | 'active' | 'locked'; day: number | null;
  plan: { loss: number; target: number; lockedAt: number | null; reason: 'loss' | 'target' | null; lockNet: number | null } | null;
  suggestion: { loss: number; target: number } | null; net: number | null; room: number | null; positions: number; orders: number;
}

export const api = {
  dayplan: () => call<{ accounts: DayAcc[] }>('dayplan', undefined, 20000),
  setDayplan: (account: string, loss: number, target: number) => call<{ account: DayAcc }>('dayplan', { method: 'POST', body: JSON.stringify({ account, loss, target }) }),
  flattenAll: () => call<{ results: { account: string; symbol: string; action: string; ok: boolean; message: string }[] }>('flatten-all', { method: 'POST', body: '{}' }, 90000),
  ping: () => call<{ ok: boolean; pinSet: boolean }>('ping'),
  login: (pin: string, device: string) => call<{ token: string }>('login', { method: 'POST', body: JSON.stringify({ pin, device }) }),
  logout: () => call<{ ok: boolean }>('logout', { method: 'POST', body: '{}' }),
  me: () => call<Me>('me'),
  events: (after: number) => call<{ events: MEvent[]; last: number }>(`events?after=${after}`),
  pushKey: () => call<{ key: string }>('push/key'),
  pushSubscribe: (subscription: PushSubscriptionJSON) => call<{ ok: boolean }>('push/subscribe', { method: 'POST', body: JSON.stringify({ subscription }) }),
  pushUnsubscribe: () => call<{ ok: boolean }>('push/unsubscribe', { method: 'POST', body: '{}' }),
  pushTest: () => call<{ ok: boolean }>('push/test', { method: 'POST', body: '{}' }),

  positions: (a: string) => call<{ positions: Mt5Position[] }>(`a/${encodeURIComponent(a)}/positions`, undefined, 6000),
  orders: (a: string) => call<{ orders: Mt5Order[] }>(`a/${encodeURIComponent(a)}/orders`, undefined, 6000),
  account: (a: string) => call<Account>(`a/${encodeURIComponent(a)}/account`, undefined, 6000),
  history: (a: string, days = 3) => call<{ trades: HistoryTrade[] }>(`a/${encodeURIComponent(a)}/history?days=${days}`, undefined, 20000),
  serverTime: (a: string) => call<{ offset_seconds: number }>(`a/${encodeURIComponent(a)}/server-time`),
  tick: (a: string, symbol: string) => call<Tick>(`a/${encodeURIComponent(a)}/tick?symbol=${encodeURIComponent(symbol)}`, undefined, 5000),
  rates: (a: string, symbol: string, timeframe: string, count = 160) => call<{ rates: Candle[] }>(`a/${encodeURIComponent(a)}/rates?symbol=${encodeURIComponent(symbol)}&timeframe=${timeframe}&count=${count}`, undefined, 20000),
  bridge: (a: string, symbol = '') => call<BridgeInfo>(`a/${encodeURIComponent(a)}/bridge-status${symbol ? `?symbol=${encodeURIComponent(symbol)}` : ''}`, undefined, 6000),

  entry: (a: string, body: Record<string, unknown>) => call<BridgeResult>(`a/${encodeURIComponent(a)}/bridge/entry`, { method: 'POST', body: JSON.stringify(body) }, 20000),
  plan: (a: string, body: Record<string, unknown>) => call<OrderPlan>(`a/${encodeURIComponent(a)}/order/plan`, { method: 'POST', body: JSON.stringify(body) }, 8000),
  preview: (a: string, body: Record<string, unknown>) => call<BridgeResult>(`a/${encodeURIComponent(a)}/bridge/preview`, { method: 'POST', body: JSON.stringify(body) }, 8000),
  ticket: (a: string, body: { symbol: string; action: 'MODIFY_POSITION' | 'CLOSE_POSITION' | 'MODIFY_ORDER' | 'CANCEL_ORDER'; ticket: number; sl?: number | null; tp?: number | null; price?: number | null }) =>
    call<BridgeResult>(`a/${encodeURIComponent(a)}/bridge/ticket`, { method: 'POST', body: JSON.stringify(body) }, 20000),
  action: (a: string, symbol: string, action: 'CLOSE' | 'CANCEL' | 'BE' | 'PARTIAL') =>
    call<BridgeResult>(`a/${encodeURIComponent(a)}/bridge/action`, { method: 'POST', body: JSON.stringify({ symbol, action }) }, 20000),
};

export const fmt = (v: number, d = 2) => v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
export const money = (v: number) => `${v >= 0 ? '+' : '−'}US$ ${fmt(Math.abs(v))}`;
export const usd = (v: number) => `US$ ${fmt(v)}`;
export const digitsOf = (p: number) => { const s = String(p); const i = s.indexOf('.'); return i < 0 ? 2 : Math.min(5, Math.max(2, s.length - i - 1)); };
export const isBuyType = (t: string | number) => (typeof t === 'number' ? t % 2 === 0 : /BUY/i.test(t));
/** R da posição: distância percorrida ÷ distância do stop (precisa de stop). */
export const rOfPosition = (p: Mt5Position) => (p.sl ? (isBuyType(p.type) ? p.price_current - p.price_open : p.price_open - p.price_current) / Math.abs(p.price_open - p.sl) : null);
export const deviceName = () => {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Celular';
  const br = /CriOS|Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : /Firefox/.test(ua) ? 'Firefox' : '';
  return `${os}${br ? ` · ${br}` : ''}`;
};
export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
