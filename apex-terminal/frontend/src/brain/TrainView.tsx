import { useEffect, useMemo, useRef, useState } from 'react';
import { CandlestickSeries, ColorType, CrosshairMode, LineStyle, createChart, type IChartApi, type IPriceLine, type ISeriesApi, type UTCTimestamp } from 'lightweight-charts';
import type { Candle, HistoryTrade } from '../lib/types';
import type { Review } from './data';
import { fmtR, rOf } from './stats';
import { weekStart, weeklyExercise, type TrainTrade } from './train';

interface Props { api: string; offset: number; trades: HistoryTrade[]; reviews: Record<string, Review>; train: TrainTrade[]; onTrain: (t: TrainTrade) => void }
interface Open { side: 'BUY' | 'SELL'; entry: number; stop: number; target: number; idx: number; reason: string }

const nyMin = (utc: number) => { const p: Record<string, string> = {}; for (const x of new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(utc * 1000))) p[x.type] = x.value; return (Number(p.hour) % 24) * 60 + Number(p.minute); };
const digits = (p: number) => { const s = String(p); const i = s.indexOf('.'); return i < 0 ? 2 : Math.min(5, Math.max(2, s.length - i - 1)); };

/** Treino: replay vela a vela de um dia real, com entradas medidas em R, mais o exercício da semana. */
export default function TrainView({ api, offset, trades, reviews, train, onTrain }: Props) {
  const symbols = useMemo(() => { const c = new Map<string, number>(); trades.forEach((t) => c.set(t.symbol, (c.get(t.symbol) ?? 0) + 1)); const l = [...c].sort((a, b) => b[1] - a[1]).map((x) => x[0]); return l.length ? l : ['US500']; }, [trades]);
  const [symbol, setSymbol] = useState<string>(symbols[0]);
  useEffect(() => { if (!symbols.includes(symbol)) setSymbol(symbols[0]); }, [symbols, symbol]);
  const weekdays = useMemo(() => { const out: string[] = []; const d = new Date(); for (let i = 1; out.length < 40 && i < 90; i += 1) { const x = new Date(d); x.setDate(d.getDate() - i); if (x.getDay() % 6) out.push(x.toLocaleDateString('sv-SE')); } return out; }, []);
  const [day, setDay] = useState(weekdays[Math.floor(Math.random() * Math.min(15, weekdays.length))]);
  const [bars, setBars] = useState<Candle[]>([]);
  const [cursor, setCursor] = useState(0);
  const [loading, setLoading] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [rr, setRr] = useState(2);
  const [reason, setReason] = useState('');
  const [open, setOpen] = useState<Open | null>(null);
  const [last, setLast] = useState<{ r: number; pending: TrainTrade } | null>(null);

  const ex = useMemo(() => weeklyExercise(trades.filter((t) => t.close_time > Date.now() / 1000 - 21 * 86400), reviews), [trades, reviews]);
  const week = train.filter((t) => t.at >= weekStart());
  const exDone = week.filter((t) => t.exercise === ex.id && t.rule);
  const realR = trades.filter((t) => t.close_time > Date.now() / 1000 - 30 * 86400).map(rOf).filter((v): v is number => v !== null);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

  // carrega o dia (M5, do servidor da corretora)
  useEffect(() => {
    let on = true;
    setLoading(true); setPlaying(false); setOpen(null); setLast(null);
    const [y, m, d] = day.split('-').map(Number);
    const endServer = Date.UTC(y, m - 1, d + 1) / 1000 + offset;
    const q = new URLSearchParams({ symbol, timeframe: 'M5', count: '400', before: String(endServer) });
    fetch(`${api}/api/mt5/rates?${q.toString()}`, { signal: AbortSignal.timeout(15000) }).then((r) => r.json()).then((data: { rates?: Candle[] }) => {
      if (!on) return;
      const list = (data.rates ?? []).map((b) => ({ time: Number(b.time), open: b.open, high: b.high, low: b.low, close: b.close })).sort((a, b) => a.time - b.time);
      setBars(list);
      const start = list.findIndex((b) => { const mm = nyMin(b.time - offset); return mm >= 510 && mm < 600 && new Date((b.time - offset) * 1000).toLocaleDateString('sv-SE') === day; });
      setCursor(start > 20 ? start : Math.min(list.length - 1, 80));
      setLoading(false);
    }).catch(() => { if (on) { setBars([]); setLoading(false); } });
    return () => { on = false; };
  }, [api, symbol, day, offset]);

  // gráfico
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<{ c: IChartApi; s: ISeriesApi<'Candlestick'>; lines: IPriceLine[] } | null>(null);
  useEffect(() => {
    if (!host.current) return;
    const c = createChart(host.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: '#0c0d10' }, textColor: '#8d939c', fontFamily: 'Inter, sans-serif', fontSize: 11, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: 'rgba(255,255,255,0.03)' } },
      rightPriceScale: { borderVisible: false }, timeScale: { borderVisible: false, timeVisible: true, rightOffset: 12, barSpacing: 8 },
      crosshair: { mode: CrosshairMode.Normal }, kineticScroll: { mouse: true, touch: true },
    });
    c.applyOptions({ localization: { locale: 'pt-BR', timeFormatter: (t: unknown) => new Date(((t as number) - offset) * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) }, timeScale: { tickMarkFormatter: (t: unknown) => new Date(((t as number) - offset) * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) } });
    const s = c.addSeries(CandlestickSeries, { upColor: '#3fd3a4', downColor: '#f0606f', borderVisible: false, wickUpColor: '#3fd3a4', wickDownColor: '#f0606f', priceLineVisible: false });
    chart.current = { c, s, lines: [] };
    return () => { chart.current = null; c.remove(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const shownKey = useRef('');
  useEffect(() => {
    const a = chart.current; if (!a || !bars.length) return;
    const p = digits(bars[0].close);
    a.s.applyOptions({ priceFormat: { type: 'price', precision: p, minMove: 1 / 10 ** p } });
    a.s.setData(bars.slice(0, cursor + 1).map((b) => ({ time: b.time as UTCTimestamp, open: b.open, high: b.high, low: b.low, close: b.close })));
    const k = `${symbol}|${day}|${bars.length}`;
    if (shownKey.current !== k) { shownKey.current = k; a.c.timeScale().setVisibleLogicalRange({ from: cursor - 90, to: cursor + 20 }); }
    else { const r = a.c.timeScale().getVisibleLogicalRange(); if (r && cursor > r.to - 6) a.c.timeScale().scrollToPosition(12, false); }
  }, [bars, cursor, symbol, day]);
  useEffect(() => {
    const a = chart.current; if (!a) return;
    a.lines.forEach((l) => a.s.removePriceLine(l)); a.lines = [];
    if (open) {
      a.lines.push(a.s.createPriceLine({ price: open.entry, color: '#6ea8ff', lineWidth: 1, lineStyle: LineStyle.Solid, title: open.side === 'BUY' ? 'Compra' : 'Venda' }));
      a.lines.push(a.s.createPriceLine({ price: open.stop, color: '#f0606f', lineWidth: 1, lineStyle: LineStyle.Dashed, title: 'Stop' }));
      a.lines.push(a.s.createPriceLine({ price: open.target, color: '#3fd3a4', lineWidth: 1, lineStyle: LineStyle.Dashed, title: `Alvo ${rr}R` }));
    }
  }, [open, rr]);

  const atr = useMemo(() => { const w = bars.slice(Math.max(1, cursor - 14), cursor + 1); if (!w.length) return 0; return w.reduce((s, b, i) => s + Math.max(b.high - b.low, Math.abs(b.high - (bars[cursor - w.length + i]?.close ?? b.close)), Math.abs(b.low - (bars[cursor - w.length + i]?.close ?? b.close))), 0) / w.length; }, [bars, cursor]);
  const close = (r: number) => {
    if (!open) return;
    const t: TrainTrade = { at: Date.now(), symbol, day, side: open.side, r: Math.round(r * 100) / 100, reason: open.reason, rule: false, exercise: ex.id };
    setOpen(null); setPlaying(false); setLast({ r: t.r, pending: t });
  };
  // avança uma vela e resolve stop/alvo
  const step = () => setCursor((c) => {
    const n = Math.min(bars.length - 1, c + 1);
    if (open && n > open.idx) {
      const b = bars[n]; const buy = open.side === 'BUY';
      if (buy ? b.low <= open.stop : b.high >= open.stop) { window.setTimeout(() => close(-1)); }
      else if (buy ? b.high >= open.target : b.low <= open.target) { window.setTimeout(() => close(rr)); }
    }
    if (n >= bars.length - 1) setPlaying(false);
    return n;
  });
  const stepRef = useRef(step); stepRef.current = step;
  useEffect(() => { if (!playing) return; const id = window.setInterval(() => stepRef.current(), 1000 / speed); return () => window.clearInterval(id); }, [playing, speed]);
  const enter = (side: 'BUY' | 'SELL') => {
    if (open || !bars[cursor]) return;
    const entry = bars[cursor].close; const risk = Math.max(atr * 1.5, entry * 0.0003);
    setOpen({ side, entry, idx: cursor, reason: reason.trim(), stop: side === 'BUY' ? entry - risk : entry + risk, target: side === 'BUY' ? entry + risk * rr : entry - risk * rr });
    setReason(''); setLast(null);
  };
  const liveR = open && bars[cursor] ? ((open.side === 'BUY' ? bars[cursor].close - open.entry : open.entry - bars[cursor].close) / Math.abs(open.entry - open.stop)) : null;
  const trainAvg = avg(train.map((t) => t.r));
  const clock = bars[cursor] ? new Date((bars[cursor].time - offset) * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '--:--';

  return (
    <div className="tb-train">
      <section className="tb-tmain">
        <div className="tb-ctool">
          <b>Treino no replay</b>
          <select value={symbol} onChange={(e) => setSymbol(e.target.value)}>{symbols.map((s) => <option key={s}>{s}</option>)}</select>
          <select value={day} onChange={(e) => setDay(e.target.value)}>{weekdays.map((d) => <option key={d} value={d}>{d.split('-').reverse().join('/')}</option>)}</select>
          <button className="tb-ghost" onClick={() => setDay(weekdays[Math.floor(Math.random() * weekdays.length)])}>Dia surpresa</button>
          <span className="tb-sp" />
          <span className="tb-mute num">{clock} · NY {bars[cursor] ? `${Math.floor(nyMin(bars[cursor].time - offset) / 60)}:${String(nyMin(bars[cursor].time - offset) % 60).padStart(2, '0')}` : ''}</span>
          <div className="tb-seg">{[1, 5, 20].map((s) => <button key={s} className={speed === s ? 'on' : ''} onClick={() => setSpeed(s)}>{s}×</button>)}</div>
        </div>
        <div className="tb-chartwrap"><div className="tb-chart" ref={host} />{loading && <div className="tb-loading">Carregando o dia do MT5…</div>}{!loading && !bars.length && <div className="tb-loading">Sem velas para esse dia (fim de semana ou feriado). Tente outro.</div>}</div>
        <div className="tb-tbar">
          <button onClick={() => { setPlaying(false); setCursor((c) => Math.max(20, c - 12)); }} disabled={Boolean(open)}>⏮</button>
          <button className="play" onClick={() => setPlaying((p) => !p)}>{playing ? '⏸ Pausar' : '▶ Play'}</button>
          <button onClick={step}>Vela ⏭</button>
          <span className="tb-sp" />
          {open ? <>
            <span className={`num ${(liveR ?? 0) >= 0 ? 'pos' : 'neg'}`}>{fmtR(liveR)}</span>
            <button onClick={() => close(liveR ?? 0)}>Fechar agora</button>
          </> : <>
            <input className="tb-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motivo da entrada (antes de clicar)" />
            <label className="tb-mute">Alvo <select value={rr} onChange={(e) => setRr(Number(e.target.value))}>{[1, 1.5, 2, 3, 4].map((v) => <option key={v} value={v}>{String(v).replace('.', ',')}R</option>)}</select></label>
            <button className="sell" disabled={!reason.trim() || !bars.length} title={reason.trim() ? '' : 'Escreva o motivo primeiro'} onClick={() => enter('SELL')}>Vender</button>
            <button className="buy" disabled={!reason.trim() || !bars.length} title={reason.trim() ? '' : 'Escreva o motivo primeiro'} onClick={() => enter('BUY')}>Comprar</button>
          </>}
        </div>
        {last && <div className="tb-result">
          <span>Resultado: <b className={`num ${last.r >= 0 ? 'pos' : 'neg'}`}>{fmtR(last.r)}</b>. Você seguiu a regra do exercício{ex.from ? ` (“${ex.steps[0]}”)` : ''}?</span>
          <button className="b1" onClick={() => { onTrain({ ...last.pending, rule: true }); setLast(null); }}>Segui</button>
          <button className="b2" onClick={() => { onTrain({ ...last.pending, rule: false }); setLast(null); }}>Não segui</button>
        </div>}
      </section>
      <aside className="tb-tright">
        <div className="tb-card"><h4>Treino × real</h4><p className="tb-mute">A mesma conta, os mesmos ativos: quanto o treino chega perto do real.</p>
          <div className="tb-gap"><div><small>Treino</small><b className={`num ${(trainAvg ?? 0) >= 0 ? 'pos' : 'neg'}`}>{fmtR(trainAvg)}</b><small>por trade · {train.length} trades</small></div><div><small>Real (30 dias)</small><b className={`num ${(avg(realR) ?? 0) >= 0 ? 'pos' : 'neg'}`}>{fmtR(avg(realR))}</b><small>por trade · {realR.length} trades</small></div></div>
          {trainAvg !== null && avg(realR) !== null && trainAvg - avg(realR)! > 0.3 && <p className="tb-ok">No treino você rende mais: o que falta é executar igual no real.</p>}
        </div>
        <div className="tb-card"><h4>Exercício da semana</h4>
          <p className="tb-mute">{ex.from ? <>Gerado pelos seus erros: “{ex.from}”.</> : 'Base: revise trades para o Brain montar um exercício seu.'}</p>
          <ol className="tb-ex">{ex.steps.map((s) => <li key={s}>{s}</li>)}</ol>
          <div className="tb-q">Progresso<small>{exDone.length} de {ex.goal} feitos{exDone.length ? ` · acerto ${Math.round((exDone.filter((t) => t.r > 0).length / exDone.length) * 100)}% · ${fmtR(avg(exDone.map((t) => t.r)))} média` : ''}</small></div>
          <div className="tb-bar"><i style={{ width: `${Math.min(100, (exDone.length / ex.goal) * 100)}%`, background: 'var(--brain)' }} /></div>
        </div>
        <div className="tb-card"><h4>Últimos treinos</h4>
          {train.length ? <div className="tb-tlist">{[...train].reverse().slice(0, 8).map((t) => <div key={t.at}><span>{t.symbol} · {t.day.split('-').reverse().slice(0, 2).join('/')} · {t.side === 'BUY' ? 'compra' : 'venda'}</span><b className={`num ${t.r >= 0 ? 'pos' : 'neg'}`}>{fmtR(t.r)}</b>{t.reason && <small>{t.reason}</small>}</div>)}</div> : <p className="tb-mute">Escreva o motivo, aperte Play e entre quando o seu setup aparecer.</p>}
        </div>
      </aside>
    </div>
  );
}
