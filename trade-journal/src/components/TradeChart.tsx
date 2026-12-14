import { useEffect, useRef, useState } from 'react';
import {
  CandlestickSeries, ColorType, CrosshairMode, LineStyle, createChart, createSeriesMarkers,
  type SeriesMarker, type Time, type UTCTimestamp,
} from 'lightweight-charts';
import type { Trade } from '../lib/store';
import { TF_SECONDS } from '../lib/candles';
import { tradeBars } from '../lib/tradeCandles';

const TF_LABEL: Record<string, string> = { M1: '1m', M5: '5m', M15: '15m', M30: '30m', H1: '1h', H4: '4h', D1: '1D' };

/** Período automático: a operação inteira cabe na tela com folga dos dois lados. */
const autoTf = (s: number) => (s <= 2 * 3600 ? 'M1' : s <= 8 * 3600 ? 'M5' : s <= 2 * 86400 ? 'M15' : s <= 10 * 86400 ? 'H1' : s <= 40 * 86400 ? 'H4' : 'D1');

/** Gráfico da operação, igual ao painel do Apex: entrada, saída, stop, alvo, área da operação e MFE/MAE.
 *  Funciona com o Apex fechado (velas da internet) e troca de período de 1 minuto a 1 dia. */
export default function TradeChart({ trade }: { trade: Trade }) {
  const host = useRef<HTMLDivElement>(null);
  const net = trade.pnl - trade.fees;
  const buy = trade.side === 'Compra';
  const span = trade.close ? Math.max(60, (Date.parse(trade.close) - Date.parse(trade.open)) / 1000) : 3600;
  const [tf, setTf] = useState(() => autoTf(span));
  const [state, setState] = useState<'loading' | 'ok' | 'msg'>('loading');
  const [msg, setMsg] = useState('');
  const [info, setInfo] = useState<{ source: string; note?: string } | null>(null);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [ex, setEx] = useState<{ mfe: number; mae: number; mfeMoney: number | null; maeMoney: number | null; eff: number | null } | null>(null);
  const prices = [trade.entry, trade.exit, trade.sl, trade.tp].filter((v): v is number => typeof v === 'number');
  const digits = Math.min(8, Math.max(2, ...prices.map((p) => String(p).split('.')[1]?.length ?? 0)));

  useEffect(() => {
    const el = host.current; if (!el) return;
    const css = getComputedStyle(document.documentElement);
    const v = (k: string, f: string) => css.getPropertyValue(k).trim() || f;
    const fmt = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const hm = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit' });
    const dm = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: '2-digit', month: '2-digit' });
    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: v('--s', '#121722') }, textColor: v('--mu', '#8a94a7'), fontSize: 10, attributionLogo: false },
      grid: { vertLines: { color: v('--s2', '#182030') }, horzLines: { color: v('--s2', '#182030') } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, timeVisible: tf !== 'D1', tickMarkFormatter: (t: Time) => (tf === 'D1' || tf === 'H4' ? dm : hm).format(new Date(Number(t) * 1000)) },
      localization: { locale: 'pt-BR', timeFormatter: (t: Time) => fmt.format(new Date(Number(t) * 1000)) },
    });
    const series = chart.addSeries(CandlestickSeries, {
      priceFormat: { type: 'price', precision: digits, minMove: 10 ** -digits },
      upColor: '#22c193', downColor: '#f0545a', borderUpColor: '#22c193', borderDownColor: '#f0545a', wickUpColor: '#22c193', wickDownColor: '#f0545a',
    });
    const markers = createSeriesMarkers(series, []);
    let cancelled = false;
    setState('loading'); setBox(null); setEx(null); setInfo(null);

    (async () => {
      const got = await tradeBars(trade, tf);
      if (cancelled) return;
      if (typeof got === 'string') { setMsg(got); setState('msg'); return; }
      const { bars, open, close } = got;
      setInfo({ source: got.source, note: got.note });
      series.setData(bars.map((b) => ({ ...b, time: b.time as UTCTimestamp })));
      const barAt = (t: number) => { let f = bars[0].time; for (const b of bars) { if (b.time <= t) f = b.time; else break; } return f as UTCTimestamp; };
      const list: SeriesMarker<Time>[] = [{ time: barAt(open), position: buy ? 'belowBar' : 'aboveBar', shape: buy ? 'arrowUp' : 'arrowDown', color: buy ? '#4d8dff' : '#ff7a59', text: `${trade.side} ${trade.qty}` }];
      if (trade.close) list.push({ time: barAt(close), position: buy ? 'aboveBar' : 'belowBar', shape: 'circle', color: net >= 0 ? '#22c193' : '#f0545a', text: `Saída ${net >= 0 ? '+' : '−'}${Math.abs(net).toFixed(2)}` });
      markers.setMarkers(list.sort((a, b) => Number(a.time) - Number(b.time)));
      const line = (price: number | undefined, color: string, title: string, style = LineStyle.Dashed) => { if (typeof price === 'number') series.createPriceLine({ price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: true, title }); };
      line(trade.entry, '#4d8dff', 'Entrada');
      line(trade.exit, net >= 0 ? '#22c193' : '#f0545a', 'Saída');
      line(trade.sl, '#f0545a', 'Stop', LineStyle.Dotted);
      line(trade.tp, '#22c193', 'Alvo', LineStyle.Dotted);
      // MFE/MAE: o melhor e o pior preço com a posição aberta.
      const during = bars.filter((b) => b.time >= barAt(open) && b.time <= barAt(close));
      if (during.length && typeof trade.entry === 'number') {
        const hi = Math.max(...during.map((b) => b.high)); const lo = Math.min(...during.map((b) => b.low));
        const mfe = Math.max(0, buy ? hi - trade.entry : trade.entry - lo); const mae = Math.max(0, buy ? trade.entry - lo : hi - trade.entry);
        const moved = typeof trade.exit === 'number' ? (trade.exit - trade.entry) * (buy ? 1 : -1) : null;
        const per = moved !== null && Math.abs(moved) > 1e-12 ? trade.pnl / moved : null;
        setEx({ mfe, mae, mfeMoney: per !== null ? mfe * per : null, maeMoney: per !== null ? -mae * per : null, eff: moved !== null && mfe > 0 ? Math.min(100, Math.max(-999, (moved / mfe) * 100)) : null });
      }
      const place = () => {
        if (typeof trade.entry !== 'number' || typeof trade.exit !== 'number') return;
        const x0 = chart.timeScale().timeToCoordinate(barAt(open)); const x1 = chart.timeScale().timeToCoordinate(barAt(close));
        const y0 = series.priceToCoordinate(trade.entry); const y1 = series.priceToCoordinate(trade.exit);
        if (x0 === null || x1 === null || y0 === null || y1 === null) { setBox(null); return; }
        setBox({ x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.max(2, Math.abs(x1 - x0)), h: Math.max(2, Math.abs(y1 - y0)) });
      };
      chart.timeScale().subscribeVisibleLogicalRangeChange(place);
      const iOpen = Math.max(0, bars.findIndex((b) => b.time >= barAt(open))); const iCloseRaw = bars.findIndex((b) => b.time >= barAt(close));
      const iClose = iCloseRaw < 0 ? bars.length - 1 : iCloseRaw;
      const margin = Math.max(15, Math.round((iClose - iOpen) * 0.4));
      chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, iOpen - margin), to: Math.min(bars.length + 2, iClose + margin) });
      window.setTimeout(place, 0);
      setState('ok');
    })();
    return () => { cancelled = true; chart.remove(); };
  }, [trade, tf, digits, buy, net]);

  const money = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return (
    <div className="tc">
      <div className="tc-head"><span>Gráfico da operação {info && <small className="tc-src">· {info.source}</small>}</span>
        <div className="tc-tfs" role="group" aria-label="Período do gráfico">{Object.keys(TF_SECONDS).map((k) => <button key={k} type="button" className={tf === k ? 'active' : ''} onClick={() => setTf(k)}>{TF_LABEL[k]}</button>)}</div>
      </div>
      <div className="tc-chart" ref={host}>
        {box && state === 'ok' && <div className={`tc-zone ${net >= 0 ? 'win' : 'loss'}`} style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />}
        {state !== 'ok' && <div className="tc-state">{state === 'loading' ? 'Carregando velas…' : msg}</div>}
      </div>
      {state === 'ok' && (ex || info?.note) && (
        <div className="tc-stats">
          {ex && <>
            <span title="Máximo que o preço andou a seu favor com a posição aberta">A favor (MFE) <b className="pos">{ex.mfe.toFixed(digits)}{ex.mfeMoney !== null ? ` · ${money(ex.mfeMoney)}` : ''}</b></span>
            <span title="Máximo que o preço andou contra você com a posição aberta">Contra (MAE) <b className="neg">{ex.mae.toFixed(digits)}{ex.maeMoney !== null ? ` · ${money(ex.maeMoney)}` : ''}</b></span>
            <span title="Quanto do movimento a favor você levou na saída">Eficiência da saída <b>{ex.eff === null ? '—' : `${Math.round(ex.eff)}%`}</b></span>
          </>}
          {info?.note && <span className="tc-src">{info.note}</span>}
        </div>
      )}
    </div>
  );
}
