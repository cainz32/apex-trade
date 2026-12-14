/** Velas de cada operação: buscadas UMA vez (Apex ou internet) e guardadas no PC.
 *  Depois o gráfico abre na hora, sem internet e sem o Apex. */
import type { Trade } from './store';
import { TF_SECONDS, basisAt, binanceBars, binanceSymbol, canYahoo, guessOffset, needsBasis, rememberOffset, yahooBars, yahooSymbol, type Bar } from './candles';

const APEX = 'http://127.0.0.1:8765';
export const TF_LABEL: Record<string, string> = { M1: '1m', M5: '5m', M15: '15m', M30: '30m', H1: '1h', H4: '4h', D1: '1D' };


export interface Loaded { bars: Bar[]; open: number; close: number; source: string; note?: string; shift: number }

/** Apex aberto: velas da própria corretora (preço exato). Relógio da corretora, como no MT5. */
export async function fromApex(trade: Trade, tf: string): Promise<Loaded | null> {
  let offset = 0;
  try {
    const s = await (await fetch(`${APEX}/api/mt5/server-time`, { signal: AbortSignal.timeout(2500) })).json() as { offset_seconds?: number };
    offset = Number(s.offset_seconds) || 0;
    if (offset) rememberOffset(offset);
  } catch { return null; }
  // Operações do Apex e de relatório do MT5 já estão no relógio da corretora; as digitadas à mão, no do PC.
  const add = trade.source === 'manual' ? offset : 0;
  const open = Math.floor(Date.parse(trade.open) / 1000) + add;
  const close = trade.close ? Math.floor(Date.parse(trade.close) / 1000) + add : open;
  const step = TF_SECONDS[tf]; const pad = 60;
  const count = Math.min(5000, Math.max(120, Math.ceil((close - open) / step) + pad * 2));
  const q = new URLSearchParams({ symbol: trade.rawSymbol || trade.symbol, timeframe: tf, count: String(count), before: String(close + pad * step) });
  try {
    const r = await fetch(`${APEX}/api/mt5/rates?${q.toString()}`, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) return null;
    const bars = (((await r.json()) as { rates?: Bar[] }).rates ?? []).filter((b) => [b.open, b.high, b.low, b.close].every(Number.isFinite)).sort((a, b) => a.time - b.time);
    return bars.length ? { bars, open, close, source: 'Apex · preço da corretora', shift: 0 } : null;
  } catch { return null; }
}

/** Sem o Apex: cotações públicas (Yahoo). Mostra no relógio do seu PC. */
export async function fromInternet(trade: Trade, tf: string): Promise<Loaded | string> {
  const y = yahooSymbol(trade.rawSymbol || trade.symbol);
  if (!y) return `Não achei ${trade.symbol} nas cotações da internet. Com o Apex aberto, o gráfico vem da corretora.`;
  const rawOpen = Math.floor(Date.parse(trade.open) / 1000);
  const rawClose = trade.close ? Math.floor(Date.parse(trade.close) / 1000) : rawOpen;
  const step = TF_SECONDS[tf];
  const pad = Math.max(60 * step, 8 * 3600);
  let got: { bars: Bar[]; tf: string } | null = null; let src = y;
  const bin = binanceSymbol(y);
  if (canYahoo()) { try { got = await yahooBars(y, tf, rawOpen - pad, rawClose + pad); } catch { got = null; } }
  // Sem o Yahoo (ou sem velas dele): cripto e ouro pela Binance, que o navegador pode ler direto.
  if ((!got || !got.bars.length) && bin) { try { got = await binanceBars(bin, tf, rawOpen - pad, rawClose + pad); src = bin === 'PAXGUSDT' ? 'Binance PAXG ≈ ouro' : `Binance ${bin}`; } catch { got = null; } }
  if (!got) return canYahoo() || bin ? 'Sem internet para buscar as velas (ou abra o Apex neste PC).' : `As velas de ${trade.symbol} ainda não chegam no site (só cripto e ouro). No app do Windows ou com o Apex aberto, o gráfico aparece.`;
  const { bars } = got; const realStep = TF_SECONDS[got.tf];
  if (!bars.length) return 'Não há velas desse período nas cotações da internet.';
  const basis = needsBasis(y) || bin === 'PAXGUSDT' && src.startsWith('Binance');
  // Horário real (UTC) da operação: as digitadas à mão já estão no relógio do PC.
  const off = trade.source === 'manual' ? 0 : guessOffset(bars, realStep, rawOpen, rawClose, trade.entry, trade.exit, basis);
  const open = rawOpen - off; const close = rawClose - off;
  const delta = basis ? basisAt(bars, open, realStep, trade.entry) : 0;
  const shift = -new Date(open * 1000).getTimezoneOffset() * 60; // mostra no horário do PC
  const shifted = bars.map((b) => ({ time: b.time + shift, open: b.open + delta, high: b.high + delta, low: b.low + delta, close: b.close + delta }));
  const notes = [got.tf !== tf ? `${TF_LABEL[tf]} só existe para operações recentes: mostrando ${TF_LABEL[got.tf]}` : '', basis && delta ? 'velas ajustadas ao seu preço de entrada' : ''].filter(Boolean);
  return { bars: shifted, open: open + shift, close: close + shift, source: `Internet (${src}) · sem o Apex`, note: notes.join(' · ') || undefined, shift };
}


type Pack = Record<string, Loaded>;
const KEEP = 160; // velas guardadas de cada lado da operação, por período
const mem = new Map<string, Pack>();
const LS = (id: string) => `tj:candles:${id}`;

async function readPack(id: string): Promise<Pack> {
  const hit = mem.get(id); if (hit) return hit;
  let pack: Pack = {};
  try { pack = ((window.tj?.candleGet ? await window.tj.candleGet(id) : JSON.parse(localStorage.getItem(LS(id)) ?? 'null')) as Pack | null) ?? {}; } catch { pack = {}; }
  mem.set(id, pack); return pack;
}
async function writePack(id: string, pack: Pack) {
  mem.set(id, pack);
  try { if (window.tj?.candlePut) await window.tj.candlePut(id, pack); else localStorage.setItem(LS(id), JSON.stringify(pack)); } catch { /* sem espaço: fica só nesta sessão */ }
}

/** Guarda só o pedaço em volta da operação (o arquivo fica pequeno). */
function trim(l: Loaded): Loaded {
  const i0 = Math.max(0, l.bars.findIndex((b) => b.time >= l.open)); let i1 = l.bars.findIndex((b) => b.time > l.close); if (i1 < 0) i1 = l.bars.length;
  return { ...l, bars: l.bars.slice(Math.max(0, i0 - KEEP), Math.min(l.bars.length, i1 + KEEP)) };
}

/** Velas do período: do PC se já estiverem guardadas; senão busca (Apex, depois internet) e guarda. */
export async function tradeBars(trade: Trade, tf: string): Promise<Loaded | string> {
  const pack = await readPack(trade.id);
  const key = `${tf}|${trade.open}|${trade.close ?? ''}`;
  const saved = pack[key];
  if (saved?.bars?.length) return { ...saved, source: `guardado no PC (${saved.source.startsWith('Apex') ? 'preço da corretora' : 'cotação da internet'})` };
  const got = (await fromApex(trade, tf)) ?? (await fromInternet(trade, tf));
  if (typeof got === 'string' && got.startsWith('Sem internet')) return window.tj?.web === 'browser' ? 'Sem internet para buscar as velas agora. Tente de novo em instantes.' : 'Este período ainda não está guardado no PC. Abra uma vez com internet (ou com o Apex) e ele fica salvo.';
  if (typeof got !== 'string') await writePack(trade.id, { ...(await readPack(trade.id)), [key]: trim(got) });
  return got;
}

/** Em segundo plano: baixa e guarda as velas das operações que ainda não têm (as mais novas primeiro). */
let running = false;
export async function prefetchCandles(trades: Trade[], onProgress?: (done: number, total: number) => void) {
  if (running) return; running = true;
  try {
    const have = new Set(window.tj?.candleList ? await window.tj.candleList() : Object.keys(localStorage).filter((k) => k.startsWith('tj:candles:')).map((k) => k.slice(11)));
    const todo = trades.filter((t) => !have.has(t.id) && !isNaN(Date.parse(t.open))).sort((a, b) => b.open.localeCompare(a.open)).slice(0, 300);
    let done = 0;
    for (const t of todo) {
      const span = t.close ? Math.max(60, (Date.parse(t.close) - Date.parse(t.open)) / 1000) : 3600;
      const main = span <= 2 * 3600 ? 'M1' : span <= 8 * 3600 ? 'M5' : span <= 2 * 86400 ? 'M15' : 'H1';
      for (const tf of [...new Set([main, 'M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1'])]) {
        const r = await tradeBars(t, tf);
        if (typeof r === 'string') break; // sem Apex e sem internet: tenta na próxima vez
        await new Promise((ok) => setTimeout(ok, 250));
      }
      onProgress?.(++done, todo.length);
    }
  } finally { running = false; }
}
