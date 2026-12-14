import { useEffect, useRef, useState } from 'react';
import type { Candle, HistoryTrade } from '../lib/types';
import { loadTradeBars } from './data';

const cache = new Map<string, Promise<Candle[]>>();
/** Velas M5 de um trade (com cache, para as miniaturas dos casos e o quiz). */
export function tradeBars(api: string, t: HistoryTrade, tf = 'M5') {
  const key = `${api}|${t.position}|${tf}`;
  if (!cache.has(key)) cache.set(key, loadTradeBars(api, t.symbol, tf, t.open_time, t.close_time).then((b) => { if (!b.length) cache.delete(key); return b; }));
  return cache.get(key)!;
}

interface Props { api: string; trade: HistoryTrade; cut?: boolean; height?: number }

/** Miniatura do trade (desenhada à mão, leve): velas, entrada, stop, alvo e saída. `cut` para na entrada. */
export default function MiniCandles({ api, trade, cut = false, height = 130 }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [bars, setBars] = useState<Candle[] | null>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = host.current; if (!el) return;
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { setVisible(true); io.disconnect(); } }, { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => { if (!visible) return; let on = true; void tradeBars(api, trade).then((b) => { if (on) setBars(b); }); return () => { on = false; }; }, [visible, api, trade]);

  useEffect(() => {
    const c = canvas.current; const el = host.current;
    if (!c || !el || !bars?.length) return;
    const draw = () => {
      const w = el.clientWidth; const h = el.clientHeight; const dpr = window.devicePixelRatio || 1;
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); c.style.width = `${w}px`; c.style.height = `${h}px`;
      const ctx = c.getContext('2d'); if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
      const entryIdx = Math.max(0, bars.findIndex((b) => b.time > trade.open_time) - 1);
      const exitIdx = Math.max(entryIdx, (bars.findIndex((b) => b.time > trade.close_time) - 1) >= 0 ? bars.findIndex((b) => b.time > trade.close_time) - 1 : bars.length - 1);
      const from = Math.max(0, entryIdx - 45);
      const to = cut ? entryIdx : Math.min(bars.length - 1, exitIdx + 12);
      const view = bars.slice(from, to + 1);
      const slots = cut ? view.length + 18 : view.length;
      const prices = view.flatMap((b) => [b.high, b.low]).concat([trade.open_price], cut ? [] : [trade.close_price], trade.sl_initial ? [trade.sl_initial] : [], trade.tp_initial && !cut ? [trade.tp_initial] : []);
      let hi = Math.max(...prices); let lo = Math.min(...prices); const pad = (hi - lo) * 0.08 || 1; hi += pad; lo -= pad;
      const y = (p: number) => ((hi - p) / (hi - lo)) * h;
      const bw = w / Math.max(10, slots);
      const x = (i: number) => (i - from) * bw + bw / 2;
      if (!cut) { ctx.fillStyle = 'rgba(139,124,246,0.08)'; ctx.fillRect(x(entryIdx) - bw / 2, 0, (exitIdx - entryIdx + 1) * bw, h); }
      view.forEach((b, k) => {
        const i = from + k; const up = b.close >= b.open;
        ctx.strokeStyle = ctx.fillStyle = up ? '#3fd3a4' : '#f0606f';
        ctx.beginPath(); ctx.moveTo(x(i), y(b.high)); ctx.lineTo(x(i), y(b.low)); ctx.lineWidth = 1; ctx.stroke();
        const top = y(Math.max(b.open, b.close)); const bh = Math.max(1, Math.abs(y(b.open) - y(b.close)));
        ctx.fillRect(x(i) - Math.max(1, bw * 0.32), top, Math.max(2, bw * 0.64), bh);
      });
      const line = (p: number | null | undefined, color: string, dash: boolean) => { if (!p) return; ctx.strokeStyle = color; ctx.setLineDash(dash ? [4, 3] : []); ctx.beginPath(); ctx.moveTo(x(entryIdx) - bw / 2, y(p)); ctx.lineTo(w, y(p)); ctx.stroke(); ctx.setLineDash([]); };
      line(trade.open_price, '#6ea8ff', false);
      line(trade.sl_initial, '#f0606f', true);
      if (!cut) { line(trade.tp_initial, '#3fd3a4', true); ctx.fillStyle = '#e8ecf3'; ctx.beginPath(); ctx.arc(x(exitIdx), y(trade.close_price), 3, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#6ea8ff'; ctx.beginPath(); ctx.arc(x(entryIdx), y(trade.open_price), 3.2, 0, Math.PI * 2); ctx.fill();
      if (cut) { ctx.fillStyle = 'rgba(139,124,246,0.10)'; ctx.fillRect(x(entryIdx) + bw / 2, 0, w, h); ctx.fillStyle = '#b3a8ff'; ctx.font = '600 11px Inter, sans-serif'; ctx.fillText('?', x(entryIdx) + bw * 4, h / 2); }
    };
    draw();
    const ro = new ResizeObserver(draw); ro.observe(el);
    return () => ro.disconnect();
  }, [bars, trade, cut]);

  return <div className="tb-mini" ref={host} style={{ height }}>{bars === null ? <span>carregando…</span> : !bars.length ? <span>sem velas</span> : null}<canvas ref={canvas} /></div>;
}
