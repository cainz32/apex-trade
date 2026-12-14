import { useEffect, useMemo, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type {
  AutoscaleInfo, IChartApiBase, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesApi, ISeriesPrimitive, Logical,
  SeriesAttachedParameter, SeriesType, Time,
} from 'lightweight-charts';
import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { Candle, Timeframe } from '../lib/types';
import { timeframeSeconds } from '../lib/demoData';
import { htfFor, loadHtf, type HtfSettings } from '../lib/htf';

const LABEL: Partial<Record<Timeframe, string>> = { MN1: 'M', W1: 'W', D1: 'D' };
const tfLabel = (tf: Timeframe) => LABEL[tf] ?? (tf.startsWith('M') ? `${tf.slice(1)}m` : `${tf.slice(1)}H`);

/** Começo e fim da vela do período (horário do servidor, como o MT5: semana começa no domingo). */
function bucketStart(t: number, tf: Timeframe): number {
  if (tf === 'MN1') { const d = new Date(t * 1000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000; }
  if (tf === 'W1') { const day = Math.floor(t / 86400); return (day - ((day + 4) % 7)) * 86400; }
  const sec = timeframeSeconds[tf];
  return Math.floor(t / sec) * sec;
}
function bucketEnd(start: number, tf: Timeframe): number {
  if (tf === 'MN1') { const d = new Date(start * 1000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000; }
  return start + timeframeSeconds[tf];
}
function aggregate(bars: Candle[], tf: Timeframe, count: number): Candle[] {
  const out: Candle[] = [];
  for (let i = bars.length - 1; i >= 0 && out.length <= count; i -= 1) {
    const b = bars[i];
    const start = bucketStart(b.time, tf);
    const cur = out[0];
    if (cur && cur.time === start) { cur.open = b.open; cur.high = Math.max(cur.high, b.high); cur.low = Math.min(cur.low, b.low); }
    else out.unshift({ time: start, open: b.open, high: b.high, low: b.low, close: b.close });
  }
  return out.slice(-count);
}
const countdown = (sec: number) => {
  if (sec <= 0) return '0:00';
  const d = Math.floor(sec / 86400); const h = Math.floor((sec % 86400) / 3600); const m = Math.floor((sec % 3600) / 60); const s = Math.floor(sec % 60);
  if (d > 0) return `${d}d ${h}h`;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};

interface Group { tf: Timeframe; candles: Candle[] }

/** Primitivo nativo do gráfico: desenha no mesmo quadro das velas (acompanha rolagem e zoom sem atraso). */
class HtfPrimitive implements ISeriesPrimitive<Time> {
  groups: Group[] = [];
  settings: HtfSettings = loadHtf();
  lastIndex = 0;
  serverNow = () => Date.now() / 1000;
  private chart: IChartApiBase<Time> | null = null;
  private series: ISeriesApi<SeriesType, Time> | null = null;
  private request: (() => void) | null = null;
  private readonly rendererObj: IPrimitivePaneRenderer = { draw: (target: CanvasRenderingTarget2D) => this.draw(target) };
  private readonly views: readonly IPrimitivePaneView[] = [{ zOrder: () => 'top', renderer: () => this.rendererObj }];

  attached(param: SeriesAttachedParameter<Time>) { this.chart = param.chart; this.series = param.series; this.request = param.requestUpdate; }
  detached() { this.chart = null; this.series = null; this.request = null; }
  paneViews() { return this.views; }
  update() { this.request?.(); }

  /** Preço novo: atualiza a vela atual de cada período (e abre a próxima quando o período vira). */
  tick(price: number, time: number) {
    for (const g of this.groups) {
      const last = g.candles[g.candles.length - 1];
      if (!last) continue;
      const start = bucketStart(time, g.tf);
      if (start > last.time) { g.candles.push({ time: start, open: price, high: price, low: price, close: price }); if (g.candles.length > this.settings.count) g.candles.shift(); }
      else { last.close = price; last.high = Math.max(last.high, price); last.low = Math.min(last.low, price); }
    }
    this.update();
  }

  autoscaleInfo(): AutoscaleInfo | null {
    if (!this.settings.fitScale || !this.groups.length) return null;
    let lo = Infinity; let hi = -Infinity;
    for (const g of this.groups) for (const c of g.candles) { lo = Math.min(lo, c.low); hi = Math.max(hi, c.high); }
    return Number.isFinite(lo) ? { priceRange: { minValue: lo, maxValue: hi } } : null;
  }

  private draw(target: CanvasRenderingTarget2D) {
    const chart = this.chart; const series = this.series; const s = this.settings;
    if (!chart || !series || !this.groups.length) return;
    const scale = chart.timeScale();
    const lx = scale.logicalToCoordinate(this.lastIndex as Logical);
    if (lx === null) return;
    const ink = (chart.options().layout?.textColor as string | undefined) ?? '#94a0b4';
    target.useMediaCoordinateSpace(({ context: ctx }) => {
      let x = Math.round(lx + s.offset);
      ctx.save();
      ctx.font = '600 10px Inter, Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      for (const g of this.groups) {
        const list = g.candles.slice(-s.count);
        if (!list.length) continue;
        const groupW = list.length * s.width + (list.length - 1) * s.gap;
        let top = Infinity; let bottom = -Infinity;
        list.forEach((c, i) => {
          const yh = series.priceToCoordinate(c.high); const yl = series.priceToCoordinate(c.low);
          const yo = series.priceToCoordinate(c.open); const yc = series.priceToCoordinate(c.close);
          if (yh === null || yl === null || yo === null || yc === null) return;
          top = Math.min(top, yh); bottom = Math.max(bottom, yl);
          const up = c.close >= c.open; const color = up ? s.up : s.down;
          const cx = x + i * (s.width + s.gap);
          const mid = Math.round(cx + s.width / 2) + 0.5;
          ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(mid, Math.round(yh)); ctx.lineTo(mid, Math.round(yl)); ctx.stroke();
          const bodyTop = Math.round(Math.min(yo, yc)); const bodyH = Math.max(1, Math.round(Math.abs(yo - yc)));
          if (up && s.hollowUp) {
            ctx.fillStyle = (chart.options().layout?.background as { color?: string } | undefined)?.color ?? '#0f1218';
            ctx.fillRect(cx, bodyTop, s.width, bodyH);
            ctx.strokeRect(cx + 0.5, bodyTop + 0.5, s.width - 1, Math.max(0, bodyH - 1));
          } else ctx.fillRect(cx, bodyTop, s.width, bodyH);
        });
        if (Number.isFinite(top)) {
          const cxg = x + groupW / 2;
          if (s.label) { ctx.fillStyle = ink; ctx.globalAlpha = 0.85; ctx.fillText(tfLabel(g.tf), cxg, top - 8); ctx.globalAlpha = 1; }
          const cur = list[list.length - 1];
          if (s.timer) { ctx.fillStyle = ink; ctx.globalAlpha = 0.6; ctx.font = '10px Inter, Segoe UI, sans-serif'; ctx.fillText(countdown(bucketEnd(cur.time, g.tf) - this.serverNow()), cxg, bottom + 14); ctx.globalAlpha = 1; ctx.font = '600 10px Inter, Segoe UI, sans-serif'; }
          if (s.levels) {
            const from = scale.timeToCoordinate(cur.time as Time) ?? x - 120;
            ctx.save(); ctx.setLineDash([2, 3]); ctx.lineWidth = 1;
            for (const [price, color] of [[cur.open, ink], [cur.high, s.up], [cur.low, s.down]] as [number, string][]) {
              const y = series.priceToCoordinate(price); if (y === null) continue;
              ctx.strokeStyle = color; ctx.globalAlpha = 0.45;
              ctx.beginPath(); ctx.moveTo(Math.round(from), Math.round(y) + 0.5); ctx.lineTo(x + groupW, Math.round(y) + 0.5); ctx.stroke();
            }
            ctx.restore();
          }
        }
        x += groupW + s.groupGap;
      }
      ctx.restore();
    });
  }
}

export function htfWidth(s: HtfSettings, groups: number) {
  const one = s.count * s.width + (s.count - 1) * s.gap;
  return s.offset + groups * one + Math.max(0, groups - 1) * s.groupGap + 40;
}

interface Props {
  series: ISeriesApi<'Candlestick'> | null;
  chart: IChartApiBase<Time> | null;
  enabled: boolean;
  symbol: string;
  timeframe: Timeframe;
  apiBase: string;
  /** Busca as velas no MT5 (senão monta a partir das velas do gráfico — demo e replay, sem olhar o futuro). */
  live: boolean;
  bars: MutableRefObject<Candle[]>;
  revision: number;
  lastPrice: number | null;
  serverOffset: number;
}

/** Velas de tempo maior ao lado do preço (estudo "Velas HTF"). */
export default function HtfCandles({ series, chart, enabled, symbol, timeframe, apiBase, live, bars, revision, lastPrice, serverOffset }: Props) {
  const prim = useMemo(() => new HtfPrimitive(), []);
  const [settings, setSettings] = useState<HtfSettings>(loadHtf);
  const [fetchToken, setFetchToken] = useState(0);
  const leaving = useRef(false);
  useEffect(() => { leaving.current = false; return () => { leaving.current = true; }; }, []);
  useEffect(() => {
    const on = (event: Event) => setSettings((event as CustomEvent<HtfSettings>).detail);
    window.addEventListener('apex:htf', on);
    return () => window.removeEventListener('apex:htf', on);
  }, []);
  const tfs = useMemo(() => htfFor(timeframe, settings), [timeframe, settings]);
  prim.settings = settings;
  prim.serverNow = () => Date.now() / 1000 + serverOffset;

  // Liga/desliga no gráfico. Ao sair com o gráfico sendo fechado, não toca nele (evita redesenho de gráfico destruído).
  useEffect(() => {
    if (!series || !enabled || !tfs.length) return;
    try { series.attachPrimitive(prim); } catch { return; }
    return () => { if (!leaving.current) { try { series.detachPrimitive(prim); } catch { /* gráfico fechado */ } } };
  }, [series, enabled, prim, tfs.length]);

  // Abre espaço à direita do preço para as velas (só se você estiver vendo o fim do gráfico).
  useEffect(() => {
    if (!chart || !enabled || !tfs.length) return;
    const timer = window.setTimeout(() => {
      try {
        const scale = chart.timeScale();
        const spacing = scale.options().barSpacing || 9;
        const need = htfWidth(settings, tfs.length) / spacing;
        if (scale.scrollPosition() > -2 && scale.scrollPosition() < need) scale.scrollToPosition(need, true);
      } catch { /* gráfico fechado */ }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [chart, enabled, tfs.length, settings]);

  // Dados: do MT5 (cada período) ou montados das velas do gráfico.
  useEffect(() => {
    if (!enabled || !tfs.length) { prim.groups = []; return; }
    if (!live) {
      prim.groups = tfs.map((tf) => ({ tf, candles: aggregate(bars.current, tf, settings.count) }));
      prim.lastIndex = Math.max(0, bars.current.length - 1);
      prim.update();
      return;
    }
    let cancelled = false;
    void Promise.all(tfs.map(async (tf) => {
      try {
        const query = new URLSearchParams({ symbol, timeframe: tf, count: String(Math.max(20, settings.count + 1)) });
        const response = await fetch(`${apiBase}/api/mt5/rates?${query.toString()}`, { signal: AbortSignal.timeout(8000) });
        if (!response.ok) throw new Error('rates');
        const payload = await response.json() as { rates?: Candle[] };
        if (!payload.rates?.length) throw new Error('vazio');
        const rates = (payload.rates ?? []).filter((b) => [b.open, b.high, b.low, b.close].every(Number.isFinite)).sort((a, b) => a.time - b.time);
        return { tf, candles: rates.slice(-settings.count).map((b) => ({ time: Number(b.time), open: b.open, high: b.high, low: b.low, close: b.close })) };
      } catch { return { tf, candles: aggregate(bars.current, tf, settings.count) }; }
    })).then((groups) => {
      if (cancelled) return;
      prim.groups = groups;
      prim.lastIndex = Math.max(0, bars.current.length - 1);
      prim.update();
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, live, symbol, apiBase, tfs.join(','), settings.count, fetchToken, live ? 0 : revision]);

  // Recarrega do MT5 a cada minuto (corrige qualquer diferença) e redesenha o relógio a cada segundo.
  useEffect(() => {
    if (!enabled || !tfs.length) return;
    const refetch = live ? window.setInterval(() => setFetchToken((v) => v + 1), 60000) : 0;
    const clock = settings.timer ? window.setInterval(() => prim.update(), 1000) : 0;
    return () => { window.clearInterval(refetch); window.clearInterval(clock); };
  }, [enabled, live, tfs.length, settings.timer, prim]);

  // Cada tick: a vela atual de cada período acompanha o preço.
  useEffect(() => {
    if (!enabled || lastPrice === null) return;
    const list = bars.current;
    prim.lastIndex = Math.max(0, list.length - 1);
    const last = list[list.length - 1];
    if (last && live) prim.tick(lastPrice, last.time);
    else prim.update();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastPrice, revision, enabled]);

  return null;
}
