import { useEffect, useRef } from 'react';
import { CandlestickSeries, ColorType, LineStyle, createChart, type IChartApi, type IPriceLine, type ISeriesApi, type UTCTimestamp } from 'lightweight-charts';
import type { Candle } from '../lib/types';

interface Props {
  bars: Candle[];
  last: number | null;
  entry?: number | null; stop?: number | null; target?: number | null;
  digits: number;
  offset: number;
}

/** Gráfico do celular: velas com entrada, stop e alvo; o último preço anda com as posições. */
export default function MChart({ bars, last, entry, stop, target, digits, offset }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const ref = useRef<{ chart: IChartApi; s: ISeriesApi<'Candlestick'>; lines: IPriceLine[] } | null>(null);
  const shown = useRef<Candle[]>([]);
  const levels = useRef<number[]>([]);
  levels.current = [entry, stop, target].filter((v): v is number => typeof v === 'number' && v > 0);

  useEffect(() => {
    if (!host.current) return;
    const local = (t: number) => new Date((t - offset) * 1000);
    const chart = createChart(host.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: '#0f141e' }, textColor: '#8f99ab', fontSize: 10, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: 'rgba(255,255,255,0.04)' } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.08 } },
      timeScale: { borderVisible: false, timeVisible: true, rightOffset: 4, barSpacing: 6, tickMarkFormatter: (t: number) => local(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) },
      localization: { locale: 'pt-BR', timeFormatter: (t: number) => local(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) },
      handleScroll: { horzTouchDrag: true, vertTouchDrag: false }, handleScale: { pinch: true, axisPressedMouseMove: false },
    });
    const s = chart.addSeries(CandlestickSeries, {
      upColor: '#3fd3a4', downColor: '#f65d6f', borderVisible: false, wickUpColor: '#3fd3a4', wickDownColor: '#f65d6f',
      // Entrada, stop e alvo sempre à vista (a escala inclui as linhas, não só as velas).
      autoscaleInfoProvider: (base: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => {
        const r = base(); const lv = levels.current;
        if (!r?.priceRange || !lv.length) return r;
        return { ...r, priceRange: { minValue: Math.min(r.priceRange.minValue, ...lv), maxValue: Math.max(r.priceRange.maxValue, ...lv) } };
      },
    });
    ref.current = { chart, s, lines: [] };
    return () => { ref.current = null; chart.remove(); };
  }, [offset]);

  useEffect(() => {
    const r = ref.current; if (!r || !bars.length) return;
    r.s.applyOptions({ priceFormat: { type: 'price', precision: digits, minMove: 1 / 10 ** digits } });
    shown.current = bars.map((b) => ({ ...b }));
    r.s.setData(shown.current.map((b) => ({ time: b.time as UTCTimestamp, open: b.open, high: b.high, low: b.low, close: b.close })));
    r.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, bars.length - 70), to: bars.length + 4 });
  }, [bars, digits]);

  useEffect(() => {
    const r = ref.current; const b = shown.current[shown.current.length - 1];
    if (!r || !b || !last) return;
    b.close = last; b.high = Math.max(b.high, last); b.low = Math.min(b.low, last);
    r.s.update({ time: b.time as UTCTimestamp, open: b.open, high: b.high, low: b.low, close: b.close });
  }, [last]);

  useEffect(() => {
    const r = ref.current; if (!r) return;
    for (const l of r.lines) r.s.removePriceLine(l);
    r.lines = [];
    const add = (price: number | null | undefined, color: string, title: string, style: LineStyle) => { if (price && price > 0) r.lines.push(r.s.createPriceLine({ price, color, lineWidth: 2, lineStyle: style, axisLabelVisible: true, title })); };
    add(target, '#3fd3a4', 'Alvo', LineStyle.Dashed);
    add(entry, '#8fc4ff', 'Entrada', LineStyle.Solid);
    add(stop, entry && stop && Math.abs(stop - entry) < entry * 2e-5 ? '#e8b65d' : '#f65d6f', 'Stop', LineStyle.Dashed);
  }, [entry, stop, target, bars]);

  return <div className="m-chart" ref={host} />;
}
