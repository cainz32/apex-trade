import { useEffect, useRef, useState } from 'react';
import {
  CandlestickSeries, ColorType, CrosshairMode, LineStyle, createChart, createSeriesMarkers,
  type IChartApi, type SeriesMarker, type Time, type UTCTimestamp,
} from 'lightweight-charts';
import type { HistoryTrade } from '../lib/types';

const API_DEFAULT = 'http://127.0.0.1:8765';
const TF_SECONDS: Record<string, number> = { M1: 60, M5: 300, M15: 900, H1: 3600, H4: 14400, D1: 86400 };

/** Período automático: a operação inteira cabe na tela com folga dos dois lados. */
function autoTimeframe(seconds: number): string {
  if (seconds <= 2 * 3600) return 'M1';
  if (seconds <= 8 * 3600) return 'M5';
  if (seconds <= 2 * 86400) return 'M15';
  if (seconds <= 10 * 86400) return 'H1';
  if (seconds <= 40 * 86400) return 'H4';
  return 'D1';
}

interface Props { trade: HistoryTrade; serverOffset: number; timezone: string; apiBase?: string }

/** Gráfico da operação (como no Tradezella): velas do período com entrada e saída marcadas. */
export default function TradeChart({ trade, serverOffset, timezone , apiBase = API_DEFAULT }: Props) {
  const API = apiBase;
  const hostRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const [tf, setTf] = useState(() => autoTimeframe(trade.close_time - trade.open_time));
  const [state, setState] = useState<'loading' | 'ok' | 'empty' | 'error'>('loading');
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [excursion, setExcursion] = useState<{ mfe: number; mae: number; mfeMoney: number | null; maeMoney: number | null; efficiency: number | null; fromTicks: boolean } | null>(null);
  const digits = Math.min(8, Math.max(String(trade.open_price).split('.')[1]?.length ?? 0, String(trade.close_price).split('.')[1]?.length ?? 0, 2));

  useEffect(() => { setTf(autoTimeframe(trade.close_time - trade.open_time)); }, [trade.position, trade.close_time, trade.open_time]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const light = document.documentElement.dataset.theme === 'light';
    const fmt = (() => {
      try { return new Intl.DateTimeFormat('pt-BR', { timeZone: timezone, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch { return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); }
    })();
    const hm = (() => { try { return new Intl.DateTimeFormat('pt-BR', { timeZone: timezone, hour: '2-digit', minute: '2-digit' }); } catch { return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }); } })();
    const toDate = (time: Time) => new Date((Number(time) - serverOffset) * 1000);
    const chart = createChart(host, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: light ? '#ffffff' : '#11151d' }, textColor: light ? '#5b6577' : '#94a0b4', fontSize: 10, attributionLogo: false },
      grid: { vertLines: { color: light ? '#f0f2f6' : '#191e29' }, horzLines: { color: light ? '#f0f2f6' : '#191e29' } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, timeVisible: true, tickMarkFormatter: (time: Time) => hm.format(toDate(time)) },
      localization: { locale: 'pt-BR', timeFormatter: (time: Time) => fmt.format(toDate(time)) },
      handleScale: true, handleScroll: true,
    });
    chartRef.current = chart;
    const series = chart.addSeries(CandlestickSeries, {
      priceFormat: { type: 'price', precision: digits, minMove: 10 ** -digits },
      upColor: '#3fd3a4', downColor: '#f65d6f', borderUpColor: '#3fd3a4', borderDownColor: '#f65d6f', wickUpColor: '#3fd3a4', wickDownColor: '#f65d6f',
    });
    const markers = createSeriesMarkers(series, []);
    let cancelled = false;
    const interval = TF_SECONDS[tf];
    const pad = 40;
    const span = Math.ceil((trade.close_time - trade.open_time) / interval);
    const count = Math.min(5000, Math.max(80, span + pad * 2));
    const before = trade.close_time + pad * interval;
    setState('loading');
    const query = new URLSearchParams({ symbol: trade.symbol, timeframe: tf, count: String(count), before: String(before) });
    // Trades curtos: MFE/MAE pelos ticks reais (a vela de 1 min inteira exageraria).
    let precise: { high: number; low: number } | null = null;
    const exQuery = new URLSearchParams({ symbol: trade.symbol, start: String(trade.open_time), end: String(trade.close_time), side: trade.type });
    fetch(`${API}/api/mt5/excursion?${exQuery.toString()}`, { signal: AbortSignal.timeout(8000) })
      .then((response) => (response.ok ? response.json() : { excursion: null }))
      .catch(() => ({ excursion: null }))
      .then((ex: { excursion: { high: number; low: number } | null }) => { precise = ex.excursion; })
      .then(() => fetch(`${API}/api/mt5/rates?${query.toString()}`, { signal: AbortSignal.timeout(12000) }))
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('rates'))))
      .then((payload: { rates?: { time: number; open: number; high: number; low: number; close: number }[] }) => {
        if (cancelled) return;
        const bars = (payload.rates ?? []).filter((bar) => [bar.open, bar.high, bar.low, bar.close].every(Number.isFinite)).sort((a, b) => a.time - b.time);
        if (!bars.length) { setState('empty'); return; }
        series.setData(bars.map((bar) => ({ ...bar, time: bar.time as UTCTimestamp })));
        // Candle que contém cada horário (entrada/saída).
        const barAt = (time: number) => { let found = bars[0].time; for (const bar of bars) { if (bar.time <= time) found = bar.time; else break; } return found as UTCTimestamp; };
        const buy = trade.type === 'BUY';
        const list: SeriesMarker<Time>[] = [
          { time: barAt(trade.open_time), position: buy ? 'belowBar' : 'aboveBar', shape: buy ? 'arrowUp' : 'arrowDown', color: buy ? '#4d8dff' : '#ff7a59', text: `${buy ? 'Compra' : 'Venda'} ${trade.volume}` },
          { time: barAt(trade.close_time), position: buy ? 'aboveBar' : 'belowBar', shape: 'circle', color: trade.net >= 0 ? '#3fd3a4' : '#f65d6f', text: `Saída ${trade.net >= 0 ? '+' : '−'}${Math.abs(trade.net).toFixed(2)}` },
        ];
        markers.setMarkers(list.sort((a, b) => Number(a.time) - Number(b.time)));
        series.createPriceLine({ price: trade.open_price, color: '#4d8dff', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: 'Entrada' });
        series.createPriceLine({ price: trade.close_price, color: trade.net >= 0 ? '#3fd3a4' : '#f65d6f', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: 'Saída' });
        // MFE/MAE: o melhor e o pior preço enquanto a posição esteve aberta (pelas velas).
        const during = bars.filter((bar) => bar.time >= barAt(trade.open_time) && bar.time <= barAt(trade.close_time));
        if (during.length) {
          let hi = Math.max(...during.map((bar) => bar.high)); let lo = Math.min(...during.map((bar) => bar.low));
          if (precise) { hi = precise.high; lo = precise.low; }
          const mfe = buy ? hi - trade.open_price : trade.open_price - lo;
          const mae = buy ? trade.open_price - lo : hi - trade.open_price;
          const moved = (trade.close_price - trade.open_price) * (buy ? 1 : -1);
          const perPrice = Math.abs(moved) > 1e-12 ? trade.profit / moved : null; // dinheiro por unidade de preço desta operação
          setExcursion({ mfe: Math.max(0, mfe), mae: Math.max(0, mae), mfeMoney: perPrice !== null ? Math.max(0, mfe) * perPrice : null, maeMoney: perPrice !== null ? -Math.max(0, mae) * perPrice : null, efficiency: mfe > 0 ? Math.min(100, Math.max(-999, (moved / mfe) * 100)) : null, fromTicks: precise !== null });
          series.createPriceLine({ price: buy ? hi : lo, color: '#3fd3a4', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false, title: 'MFE' });
          series.createPriceLine({ price: buy ? lo : hi, color: '#f65d6f', lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false, title: 'MAE' });
        } else setExcursion(null);
        // Área da operação (entrada → saída), redesenhada a cada zoom/rolagem.
        const place = () => {
          const x0 = chart.timeScale().timeToCoordinate(barAt(trade.open_time));
          const x1 = chart.timeScale().timeToCoordinate(barAt(trade.close_time));
          const y0 = series.priceToCoordinate(trade.open_price); const y1 = series.priceToCoordinate(trade.close_price);
          if (x0 === null || x1 === null || y0 === null || y1 === null) { setBox(null); return; }
          setBox({ x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.max(2, Math.abs(x1 - x0)), h: Math.max(2, Math.abs(y1 - y0)) });
        };
        chart.timeScale().subscribeVisibleLogicalRangeChange(place);
        window.setTimeout(place, 0);
        // Enquadra da entrada à saída com folga.
        const iOpen = bars.findIndex((bar) => bar.time >= barAt(trade.open_time));
        const iClose = bars.findIndex((bar) => bar.time >= barAt(trade.close_time));
        const margin = Math.max(12, Math.round((iClose - iOpen) * 0.35));
        chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, iOpen - margin), to: Math.min(bars.length + 2, iClose + margin) });
        setState('ok');
      })
      .catch(() => { if (!cancelled) setState('error'); });
    return () => { cancelled = true; chart.remove(); chartRef.current = null; };
  }, [trade, tf, serverOffset, timezone, digits]);
  const money = (value: number) => `${value >= 0 ? '+' : '−'}${Math.abs(value).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <div className="tc">
      <div className="tc-head">
        <span>Gráfico da operação</span>
        <div className="tc-tfs" role="group" aria-label="Período do gráfico da operação">
          {Object.keys(TF_SECONDS).map((key) => <button key={key} className={tf === key ? 'active' : ''} onClick={() => setTf(key)}>{key}</button>)}
        </div>
      </div>
      <div className="tc-chart" ref={hostRef}>
        {box && state === 'ok' && <div className={`tc-zone ${trade.net >= 0 ? 'win' : 'loss'}`} style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />}
        {state !== 'ok' && <div className="tc-state">{state === 'loading' ? 'Carregando velas…' : state === 'empty' ? 'A corretora não tem velas desse período.' : 'Não foi possível carregar as velas (MT5 conectado?).'}</div>}
      </div>
      {excursion && state === 'ok' && (
        <div className="tc-stats">
          <span title="Máximo que o preço andou a seu favor com a posição aberta">A favor (MFE) <b className="pos">{excursion.mfe.toFixed(digits)}{excursion.mfeMoney !== null ? ` · ${money(excursion.mfeMoney)}` : ''}</b></span>
          <span title="Máximo que o preço andou contra você com a posição aberta">Contra (MAE) <b className="neg">{excursion.mae.toFixed(digits)}{excursion.maeMoney !== null ? ` · ${money(excursion.maeMoney)}` : ''}</b></span>
          <span className="tc-src">{excursion.fromTicks ? 'pelos ticks' : 'pelas velas'}</span>
          <span title="Quanto do movimento a favor você levou na saída">Eficiência da saída <b>{excursion.efficiency === null ? '—' : `${Math.round(excursion.efficiency)}%`}</b></span>
        </div>
      )}
    </div>
  );
}
