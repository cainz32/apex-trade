import { useState } from 'react';
import type { Trade } from '../lib/store';
import { dayKey, fmtMoney, net } from '../lib/stats';

/** Curva do saldo acumulado (com área verde/vermelha). */
export function Equity({ trades, height = 220, cur = 'USD' }: { trades: Trade[]; height?: number; cur?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const list = [...trades].sort((a, b) => a.open.localeCompare(b.open));
  if (list.length < 2) return <div className="empty">A curva aparece com 2 ou mais operações.</div>;
  let eq = 0; const pts = [0, ...list.map((t) => (eq += net(t)))];
  const W = 1000, H = height, mn = Math.min(0, ...pts), mx = Math.max(0, ...pts), span = mx - mn || 1;
  const x = (i: number) => (i / (pts.length - 1)) * W; const y = (v: number) => H - 8 - ((v - mn) / span) * (H - 16);
  const line = pts.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const up = pts[pts.length - 1] >= 0;
  return (
    <div className="chart-wrap" onMouseLeave={() => setHover(null)} onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.round(((e.clientX - r.left) / r.width) * (pts.length - 1))); }}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height }}>
        <defs><linearGradient id="eqg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={up ? '#22c193' : '#f0545a'} stopOpacity=".32" /><stop offset="1" stopColor={up ? '#22c193' : '#f0545a'} stopOpacity="0" /></linearGradient></defs>
        <line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="var(--l)" strokeDasharray="4 4" />
        <polygon points={`0,${y(0)} ${line} ${W},${y(0)}`} fill="url(#eqg)" />
        <polyline points={line} fill="none" stroke={up ? '#22c193' : '#f0545a'} strokeWidth="2.4" vectorEffect="non-scaling-stroke" />
        {hover !== null && hover >= 0 && hover < pts.length && <line x1={x(hover)} x2={x(hover)} y1="0" y2={H} stroke="var(--mu)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />}
      </svg>
      {hover !== null && hover > 0 && hover < pts.length && <div className="tip" style={{ left: `${(hover / (pts.length - 1)) * 100}%` }}><b className={pts[hover] >= 0 ? 'pos' : 'neg'}>{fmtMoney(pts[hover], cur, true)}</b><small>{list[hover - 1].symbol} · {dayKey(list[hover - 1].open).split('-').reverse().join('/')}</small></div>}
    </div>
  );
}

/** Barras horizontais (positivo verde, negativo vermelho). */
export function Bars({ rows, cur = 'USD', onPick }: { rows: { key: string; net: number; count?: number; sub?: string }[]; cur?: string; onPick?: (k: string) => void }) {
  if (!rows.length) return <div className="empty">Sem dados no período.</div>;
  const mx = Math.max(...rows.map((r) => Math.abs(r.net))) || 1;
  return (
    <div className="bars">
      {rows.map((r) => (
        <button key={r.key} className="bar-row" onClick={() => onPick?.(r.key)} disabled={!onPick}>
          <span className="bar-k">{r.key}{r.sub && <small>{r.sub}</small>}</span>
          <span className="bar-track"><i className={r.net >= 0 ? 'p' : 'n'} style={{ width: `${(Math.abs(r.net) / mx) * 100}%` }} /></span>
          <b className={r.net >= 0 ? 'pos' : 'neg'}>{fmtMoney(r.net, cur, true)}</b>
        </button>
      ))}
    </div>
  );
}

/** Colunas por período (mês, semana). */
export function Columns({ rows, cur = 'USD', height = 180 }: { rows: { key: string; net: number }[]; cur?: string; height?: number }) {
  if (!rows.length) return <div className="empty">Sem dados no período.</div>;
  const mx = Math.max(...rows.map((r) => Math.abs(r.net))) || 1; const hasNeg = rows.some((r) => r.net < 0);
  return (
    <div className="cols" style={{ height }}>
      {rows.map((r) => (
        <div key={r.key} className="col" title={`${r.key}: ${fmtMoney(r.net, cur, true)}`}>
          <div className="col-area" style={{ justifyContent: hasNeg ? 'center' : 'flex-end' }}>
            <div className="col-half up">{r.net > 0 && <i className="p" style={{ height: `${(r.net / mx) * 100}%` }} />}</div>
            {hasNeg && <div className="col-half down">{r.net < 0 && <i className="n" style={{ height: `${(-r.net / mx) * 100}%` }} />}</div>}
          </div>
          <small>{r.key}</small><b className={r.net >= 0 ? 'pos' : 'neg'}>{Math.abs(r.net) >= 1000 ? `${(r.net / 1000).toFixed(1).replace('.', ',')}k` : Math.round(r.net)}</b>
        </div>
      ))}
    </div>
  );
}

/** Radar da nota (6 pilares). */
export function Radar({ parts, size = 270 }: { parts: { name: string; value: number }[]; size?: number }) {
  const c = size / 2, R = size / 2 - 52, n = parts.length;
  const pt = (i: number, v: number) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; return [c + Math.cos(a) * R * (v / 100), c + Math.sin(a) * R * (v / 100)]; };
  return (
    <svg width={size} height={size} className="radar">
      {[25, 50, 75, 100].map((v) => <polygon key={v} points={parts.map((_, i) => pt(i, v).join(',')).join(' ')} fill="none" stroke="var(--l)" />)}
      <polygon points={parts.map((p, i) => pt(i, Math.max(4, p.value)).join(',')).join(' ')} fill="rgba(110,139,255,.25)" stroke="#6e8bff" strokeWidth="2" />
      {parts.map((p, i) => { const [x, y] = pt(i, 122); return <text key={p.name} x={x} y={y} textAnchor="middle" dominantBaseline="middle" fontSize="10.5" fill="var(--mu)">{p.name}</text>; })}
    </svg>
  );
}

/** Rosca simples (ex.: ganhos x perdas). */
export function Ring({ value, label, color = '#22c193' }: { value: number; label: string; color?: string }) {
  const r = 34, c = 2 * Math.PI * r;
  return (
    <div className="ring"><svg width="86" height="86"><circle cx="43" cy="43" r={r} stroke="var(--s2)" strokeWidth="9" fill="none" /><circle cx="43" cy="43" r={r} stroke={color} strokeWidth="9" fill="none" strokeDasharray={`${c * Math.min(1, value)} ${c}`} strokeLinecap="round" transform="rotate(-90 43 43)" /></svg><b>{label}</b></div>
  );
}
