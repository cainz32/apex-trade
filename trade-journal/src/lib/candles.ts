/** Velas para o gráfico da operação SEM o Apex: cotações públicas (Yahoo pelo app ou pela ponte do site; Binance para cripto e ouro). */
export interface Bar { time: number; open: number; high: number; low: number; close: number }

export const TF_SECONDS: Record<string, number> = { M1: 60, M5: 300, M15: 900, M30: 1800, H1: 3600, H4: 14400, D1: 86400 };
const INTERVAL: Record<string, string> = { M1: '1m', M5: '5m', M15: '15m', M30: '30m', H1: '60m', H4: '60m', D1: '1d' };
/** Até quantos dias para trás o Yahoo guarda cada período. */
const MAX_AGE_DAYS: Record<string, number> = { M1: 29, M5: 59, M15: 59, M30: 59, H1: 729, H4: 729, D1: 100000 };

const INDEX: [RegExp, string][] = [
  [/^(GER|DE|DAX)\d*$|^GERMANY/, '^GDAXI'], [/^(NAS|US100|USTEC|NDX|NQ|MNQ)/, 'NQ=F'], [/^(US30|DJ|DOW|WS30|YM|MYM)/, 'YM=F'],
  [/^(US500|SPX|SP500|ES$|MES)/, 'ES=F'], [/^(US2000|RUSSELL|RTY|M2K)/, 'RTY=F'], [/^(UK100|FTSE)/, '^FTSE'], [/^(FRA40|FR40|CAC)/, '^FCHI'],
  [/^(EU50|EUSTX|STOXX)/, '^STOXX50E'], [/^(JP225|JPN225|NIKKEI|NI225)/, '^N225'], [/^(HK50|HSI)/, '^HSI'], [/^(AUS200|AU200|ASX)/, '^AXJO'],
  [/^(ESP35|SPA35|IBEX)/, '^IBEX'], [/^(XAU|GOLD|GC$|MGC)/, 'GC=F'], [/^(XAG|SILVER|SI$|SIL)/, 'SI=F'], [/^(XPT|PL$)/, 'PL=F'], [/^(XPD|PA$)/, 'PA=F'],
  [/^(USOIL|WTI|XTI|CL$|MCL|OIL)/, 'CL=F'], [/^(UKOIL|BRENT|XBR|BZ$)/, 'BZ=F'], [/^(NATGAS|XNG|NG$)/, 'NG=F'], [/^(COPPER|HG$)/, 'HG=F'],
];
const CRYPTO = /^(BTC|ETH|SOL|XRP|LTC|ADA|DOGE|BNB|DOT|AVAX|LINK|BCH|XLM|TRX|MATIC)(USD|USDT)?$/;

/** Nome do ativo no Yahoo. null = não sei qual é. */
export function yahooSymbol(symbol: string): string | null {
  const s = symbol.toUpperCase().replace(/\.[A-Z0-9]+$/, '').replace(/[^A-Z0-9]/g, '');
  const c = s.match(CRYPTO); if (c) return `${c[1]}-USD`;
  for (const [re, y] of INDEX) if (re.test(s)) return y;
  if (/^[A-Z]{6}$/.test(s) && /^(EUR|USD|GBP|JPY|CHF|CAD|AUD|NZD|SEK|NOK|DKK|PLN|HUF|CZK|TRY|ZAR|MXN|SGD|HKD|CNH|BRL)/.test(s)) return `${s}=X`;
  if (/^(6[A-Z]|Z[BNFTCSWM]|HE|LE|KC|SB|CC|CT)$/.test(s)) return `${s}=F`; // outros futuros (6E, ZB…)
  if (/^[A-Z]{1,5}$/.test(s)) return s; // ações (AAPL, TSLA…)
  return null;
}

/** Futuro/índice: o preço difere um pouco do CFD da corretora (o gráfico é ajustado ao seu preço). */
export const needsBasis = (y: string) => y.endsWith('=F') || y.startsWith('^');

/** Ponte de cotações na nuvem do site (o navegador não pode ler o Yahoo direto). */
import { candlesProxy, cloudHeaders } from './cloud';
/** Dá para buscar cotações do Yahoo nesta janela? (app, Apex ou site com a ponte da nuvem) */
export const canYahoo = () => Boolean(window.tj?.candles || candlesProxy);

async function getJson(url: string): Promise<unknown> {
  if (window.tj?.candles) return window.tj.candles(url);
  if (!candlesProxy) throw new Error('sem-ponte');
  const r = await fetch(`${candlesProxy}?url=${encodeURIComponent(url)}`, { headers: cloudHeaders(), signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

/** Cripto e ouro (PAXG) direto da Binance: funciona em qualquer navegador, sem servidor. */
const BINANCE_TF: Record<string, string> = { M1: '1m', M5: '5m', M15: '15m', M30: '30m', H1: '1h', H4: '4h', D1: '1d' };
export function binanceSymbol(y: string): string | null {
  if (y === 'GC=F') return 'PAXGUSDT';
  const c = y.match(/^([A-Z]+)-USD$/); return c ? `${c[1]}USDT` : null;
}
export async function binanceBars(sym: string, tf: string, from: number, to: number): Promise<{ bars: Bar[]; tf: string }> {
  const step = TF_SECONDS[tf]; const end = Math.min(to, Math.floor(Date.now() / 1000));
  let use = tf; // muitas velas? sobe o período para caber em poucos pedidos
  const order = Object.keys(TF_SECONDS);
  while ((end - from) / TF_SECONDS[use] > 4000 && order.indexOf(use) < order.length - 1) use = order[order.indexOf(use) + 1];
  void step;
  const bars: Bar[] = []; let start = from * 1000;
  for (let i = 0; i < 5 && start < end * 1000; i += 1) {
    const url = `https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=${BINANCE_TF[use]}&startTime=${start}&endTime=${end * 1000}&limit=1000`;
    const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(String(r.status));
    const rows = (await r.json()) as [number, string, string, string, string][];
    if (!rows.length) break;
    for (const k of rows) bars.push({ time: Math.floor(k[0] / 1000), open: +k[1], high: +k[2], low: +k[3], close: +k[4] });
    start = rows[rows.length - 1][0] + 1;
    if (rows.length < 1000) break;
  }
  return { bars, tf: use };
}

/** Velas em horário UTC real. O período pode subir sozinho (M1 só existe para os últimos 30 dias, por exemplo). */
export async function yahooBars(y: string, tf: string, from: number, to: number): Promise<{ bars: Bar[]; tf: string }> {
  const ageDays = (Date.now() / 1000 - from) / 86400;
  const order = Object.keys(TF_SECONDS);
  let use = tf;
  while (MAX_AGE_DAYS[use] < ageDays && order.indexOf(use) < order.length - 1) use = order[order.indexOf(use) + 1];
  let start = from; const end = Math.min(to, Math.floor(Date.now() / 1000));
  if (use === 'M1') start = Math.max(start, end - 7 * 86400); // o Yahoo só dá 1m em pedaços de até 8 dias
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(y)}?interval=${INTERVAL[use]}&period1=${Math.floor(start)}&period2=${Math.ceil(end)}&includePrePost=true`;
  const j = (await getJson(url)) as { chart?: { result?: { timestamp?: number[]; indicators?: { quote?: { open: (number | null)[]; high: (number | null)[]; low: (number | null)[]; close: (number | null)[] }[] } }[] } };
  const r = j.chart?.result?.[0]; const q = r?.indicators?.quote?.[0];
  let bars: Bar[] = [];
  (r?.timestamp ?? []).forEach((t, i) => {
    const o = q?.open[i], h = q?.high[i], l = q?.low[i], c = q?.close[i];
    if ([o, h, l, c].every((v) => typeof v === 'number' && isFinite(v))) bars.push({ time: t, open: o!, high: h!, low: l!, close: c! });
  });
  bars.sort((a, b) => a.time - b.time);
  if (use === 'H4') { // junta as velas de 1 hora em blocos de 4 horas
    const out: Bar[] = [];
    for (const b of bars) {
      const k = Math.floor(b.time / 14400) * 14400; const last = out[out.length - 1];
      if (last && last.time === k) { last.high = Math.max(last.high, b.high); last.low = Math.min(last.low, b.low); last.close = b.close; }
      else out.push({ ...b, time: k });
    }
    bars = out;
  }
  return { bars, tf: use };
}

const priceAt = (bars: Bar[], t: number, step: number) => {
  let found: Bar | null = null;
  for (const b of bars) { if (b.time <= t) found = b; else break; }
  return found && t - found.time < step * 2 ? (found.open + found.close) / 2 : null;
};

/** Horário de verão dos EUA (as corretoras MT5 mudam de UTC+2 para UTC+3 junto com Nova York). */
const usDst = (t: number) => {
  const d = new Date(t * 1000); const y = d.getUTCFullYear();
  const nth = (m: number, n: number) => { const f = new Date(Date.UTC(y, m, 1)); return Date.UTC(y, m, 1 + ((7 - f.getUTCDay()) % 7) + (n - 1) * 7, 7) / 1000; };
  return t >= nth(2, 2) && t < nth(10, 1);
};
const OFFSET_KEY = 'tj:server-offset';
/** Guarda o fuso da corretora quando o Apex está aberto (vale para as próximas vezes, mesmo sem ele). */
export const rememberOffset = (seconds: number) => { try { localStorage.setItem(OFFSET_KEY, String(seconds)); } catch { /* sem armazenamento */ } };
const remembered = (): number | null => { try { const v = localStorage.getItem(OFFSET_KEY); return v === null ? null : Number(v); } catch { return null; } };

/** Operações do Apex e de relatório do MT5 estão no relógio da corretora: diferença para o UTC.
 *  Padrão das corretoras: +2h (inverno) / +3h (verão dos EUA). Só troca se o movimento das velas mostrar outra coisa com clareza. */
export function guessOffset(bars: Bar[], step: number, open: number, close: number, entry?: number, exit?: number, basis = true): number {
  const saved = remembered();
  const expected = saved !== null && isFinite(saved)
    ? saved + (usDst(open) === usDst(Date.now() / 1000) ? 0 : usDst(open) ? 3600 : -3600)
    : (usDst(open) ? 3 : 2) * 3600;
  if (entry === undefined || exit === undefined || close - open < step * 3) return expected;
  const score = (o: number) => {
    const a = priceAt(bars, open - o, step); const b = priceAt(bars, close - o, step);
    return a === null || b === null ? Infinity : basis ? Math.abs((b - a) - (exit - entry)) : Math.abs(a - entry) + Math.abs(b - exit);
  };
  const mine = score(expected);
  let best = expected; let low = mine;
  for (const h of [2, 3, 0, 1, -3, -4, -5, -2, -1, 4, 5]) { const s = score(h * 3600); if (s < low) { low = s; best = h * 3600; } }
  // Só sai do padrão se o padrão não bate de jeito nenhum e outro bate muito melhor.
  const scale = Math.abs(exit - entry) + Math.abs(entry) * 0.0005;
  return mine <= scale * 0.6 || mine <= low * 3 ? expected : best;
}

export const basisAt = (bars: Bar[], t: number, step: number, entry?: number) => {
  if (entry === undefined) return 0;
  const p = priceAt(bars, t, step);
  return p === null || Math.abs(entry - p) / entry > 0.05 ? 0 : entry - p;
};
