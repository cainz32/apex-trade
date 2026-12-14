import { useEffect, useRef } from 'react';
import {
  CandlestickSeries, ColorType, CrosshairMode, LineStyle, createChart, createSeriesMarkers,
  type IChartApi, type IPrimitivePaneRenderer, type IPrimitivePaneView, type ISeriesApi, type ISeriesPrimitive,
  type SeriesAttachedParameter, type Time, type UTCTimestamp,
} from 'lightweight-charts';
import type { CanvasRenderingTarget2D } from 'fancy-canvas';
import type { Candle, HistoryTrade } from '../lib/types';
import type { TradeMetrics } from './data';

export type Phase = 'decision' | 'management' | 'result';

/** Faixas de MFE (a favor, verde) e MAE (contra, vermelho) entre a entrada e a saída. */
class ExcursionZones implements ISeriesPrimitive<Time> {
  zone: { t0: number; t1: number; entry: number; fav: number; adv: number } | null = null;
  private p: SeriesAttachedParameter<Time> | null = null;
  private readonly r: IPrimitivePaneRenderer = { draw: (t: CanvasRenderingTarget2D) => this.draw(t) };
  private readonly views: readonly IPrimitivePaneView[] = [{ zOrder: () => 'bottom', renderer: () => this.r }];
  attached(p: SeriesAttachedParameter<Time>) { this.p = p; }
  detached() { this.p = null; }
  paneViews() { return this.views; }
  update() { this.p?.requestUpdate(); }
  private draw(target: CanvasRenderingTarget2D) {
    const z = this.zone; const p = this.p;
    if (!z || !p) return;
    const ts = p.chart.timeScale();
    const x0 = ts.timeToCoordinate(z.t0 as Time); const x1 = ts.timeToCoordinate(z.t1 as Time);
    const ye = p.series.priceToCoordinate(z.entry); const yf = p.series.priceToCoordinate(z.fav); const ya = p.series.priceToCoordinate(z.adv);
    if (x0 === null || x1 === null || ye === null || yf === null || ya === null) return;
    target.useMediaCoordinateSpace(({ context: ctx }) => {
      const w = Math.max(2, x1 - x0);
      ctx.fillStyle = 'rgba(63, 211, 164, 0.12)'; ctx.fillRect(x0, Math.min(ye, yf), w, Math.abs(yf - ye));
      ctx.fillStyle = 'rgba(240, 96, 111, 0.12)'; ctx.fillRect(x0, Math.min(ye, ya), w, Math.abs(ya - ye));
    });
  }
}

interface Props {
  bars: Candle[];
  trade: HistoryTrade;
  metrics: TradeMetrics | null;
  phase: Phase;
  /** 0–1: onde a barra do tempo está (entre a entrada e o fim das velas) na fase Resultado. */
  scrub: number;
  showIdeal: boolean;
  showZones: boolean;
  precision: number;
  /** Fuso do servidor (s): o eixo mostra a hora local, igual à lista de operações. */
  offset: number;
}

export default function BrainChart({ bars, trade, metrics, phase, scrub, showIdeal, showZones, precision, offset }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const framed = useRef('');
  const api = useRef<{ chart: IChartApi; candles: ISeriesApi<'Candlestick'>; zones: ExcursionZones; markers: ReturnType<typeof createSeriesMarkers<Time>> } | null>(null);

  useEffect(() => {
    if (!host.current) return;
    const chart = createChart(host.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: '#0c0d10' }, textColor: '#8d939c', fontFamily: 'Inter, sans-serif', fontSize: 11, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: 'rgba(255,255,255,0.03)' } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.1, bottom: 0.1 } },
      timeScale: { borderVisible: false, timeVisible: true, rightOffset: 8, barSpacing: 7 },
      crosshair: { mode: CrosshairMode.Normal },
      kineticScroll: { mouse: true, touch: true },
    });
    const candles = chart.addSeries(CandlestickSeries, { upColor: '#3fd3a4', downColor: '#f0606f', borderVisible: false, wickUpColor: '#3fd3a4', wickDownColor: '#f0606f', priceLineVisible: false });
    const zones = new ExcursionZones();
    candles.attachPrimitive(zones);
    const markers = createSeriesMarkers<Time>(candles, []);
    api.current = { chart, candles, zones, markers };
    return () => { api.current = null; chart.remove(); };
  }, []);

  useEffect(() => {
    const a = api.current; if (!a) return;
    const local = (t: Time) => new Date(((t as number) - offset) * 1000);
    a.chart.applyOptions({
      localization: { locale: 'pt-BR', timeFormatter: (t: Time) => local(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) },
      timeScale: { tickMarkFormatter: (t: Time, type: number) => (type <= 2 ? local(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : local(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })) },
    });
  }, [offset]);

  useEffect(() => {
    const a = api.current;
    if (!a || !bars.length) return;
    a.candles.applyOptions({ priceFormat: { type: 'price', precision, minMove: 1 / 10 ** precision } });
    const entryIdx = Math.max(0, bars.findIndex((b) => b.time > trade.open_time) - 1);
    const exitIdx = Math.max(entryIdx, bars.findIndex((b) => b.time > trade.close_time) - 1 >= 0 ? bars.findIndex((b) => b.time > trade.close_time) - 1 : bars.length - 1);
    const last = phase === 'decision' ? entryIdx
      : phase === 'management' ? exitIdx
        : Math.round(entryIdx + (bars.length - 1 - entryIdx) * Math.max(0, Math.min(1, scrub)));
    const shown = bars.slice(0, last + 1);
    a.candles.setData(shown.map((b) => ({ time: b.time as UTCTimestamp, open: b.open, high: b.high, low: b.low, close: b.close })));
    // Linhas de preço: entrada sempre; stop/alvo do plano; saída e saída ideal só depois.
    for (const line of (a.candles as unknown as { __lines?: ReturnType<typeof a.candles.createPriceLine>[] }).__lines ?? []) a.candles.removePriceLine(line);
    const lines: ReturnType<typeof a.candles.createPriceLine>[] = [];
    const add = (price: number | null | undefined, color: string, title: string, dashed = true) => { if (price && Number.isFinite(price)) lines.push(a.candles.createPriceLine({ price, color, lineWidth: 1, lineStyle: dashed ? LineStyle.Dashed : LineStyle.Solid, axisLabelVisible: true, title })); };
    add(trade.open_price, '#6ea8ff', 'Entrada', false);
    add(trade.sl_initial ?? null, '#f0606f', 'Stop');
    add(trade.tp_initial ?? null, '#3fd3a4', 'Alvo');
    if (phase !== 'decision' && last >= exitIdx) add(trade.close_price, '#e8ecf3', 'Saída', false);
    if (phase === 'result' && showIdeal && metrics && last >= exitIdx) add(metrics.bestPrice, '#b3a8ff', 'Ideal');
    (a.candles as unknown as { __lines?: typeof lines }).__lines = lines;
    const buy = trade.type === 'BUY';
    const mk: Parameters<typeof a.markers.setMarkers>[0] = [{ time: bars[entryIdx].time as UTCTimestamp, position: buy ? 'belowBar' : 'aboveBar', color: '#6ea8ff', shape: buy ? 'arrowUp' : 'arrowDown', text: buy ? 'Compra' : 'Venda' }];
    if (phase !== 'decision' && last >= exitIdx) mk.push({ time: bars[exitIdx].time as UTCTimestamp, position: buy ? 'aboveBar' : 'belowBar', color: '#e8ecf3', shape: 'circle', text: 'Saída' });
    a.markers.setMarkers(mk);
    a.zones.zone = showZones && metrics && phase !== 'decision' && last >= exitIdx
      ? { t0: bars[entryIdx].time, t1: bars[exitIdx].time, entry: trade.open_price, fav: buy ? trade.open_price + metrics.mfe : trade.open_price - metrics.mfe, adv: buy ? trade.open_price - metrics.mae : trade.open_price + metrics.mae }
      : null;
    a.zones.update();
    // Enquadra a operação só quando troca de trade (a barra do tempo não mexe no zoom que você escolheu).
    const frameKey = `${trade.position}:${bars.length}:${bars[0].time}`;
    if (framed.current !== frameKey) {
      framed.current = frameKey;
      const span = Math.max(60, exitIdx - entryIdx + 90);
      a.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, entryIdx - span * 0.55), to: Math.min(bars.length + 6, entryIdx + span * 0.6) });
    }
  }, [bars, trade, metrics, phase, scrub, showIdeal, showZones, precision]);

  return <div className="tb-chart" ref={host} />;
}
