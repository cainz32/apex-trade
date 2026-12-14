import type { Trade } from '../lib/store';
import { fmtMoney, net } from '../lib/stats';

/** Valor curto para caber no quadrado do dia: +1,2k / −643. */
const short = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v) >= 1000 ? `${(Math.abs(v) / 1000).toFixed(1).replace('.', ',')}k` : Math.round(Math.abs(v)).toLocaleString('pt-BR')}`;
import { useData } from '../lib/store';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Mês com o resultado de cada dia (verde/vermelho) e o total de cada semana. */
export default function MonthCalendar({ trades, month, compact = false, onDay, selected }: { trades: Trade[]; month: Date; compact?: boolean; onDay?: (day: string) => void; selected?: string }) {
  const d = useData(); const cur = d.settings.currency;
  const byDay = new Map<string, { net: number; n: number; w: number }>();
  for (const t of trades) { const dt = new Date(t.open); if (isNaN(+dt)) continue; const local = iso(dt); const x = byDay.get(local) ?? { net: 0, n: 0, w: 0 }; x.net += net(t); x.n++; if (net(t) > 0) x.w++; byDay.set(local, x); }
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = new Date(first); start.setDate(1 - first.getDay());
  const weeks: Date[][] = [];
  for (let w = 0; w < 6; w++) { const row: Date[] = []; for (let i = 0; i < 7; i++) { const x = new Date(start); x.setDate(start.getDate() + w * 7 + i); row.push(x); } if (w < 4 || row.some((x) => x.getMonth() === month.getMonth())) weeks.push(row); }
  const mx = Math.max(1, ...[...byDay.values()].map((v) => Math.abs(v.net)));
  return (
    <div className={`cal ${compact ? 'compact' : ''}`}>
      {['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'].map((x) => <div key={x} className="cal-h">{x}</div>)}<div className="cal-h">SEMANA</div>
      {weeks.map((row, wi) => {
        const wk = row.reduce((a, x) => { const v = byDay.get(iso(x)); return x.getMonth() === month.getMonth() && v ? { net: a.net + v.net, n: a.n + v.n } : a; }, { net: 0, n: 0 });
        return [...row.map((x) => {
          const v = byDay.get(iso(x)); const out = x.getMonth() !== month.getMonth();
          const a = v ? Math.min(1, Math.abs(v.net) / mx) : 0;
          return (
            <button key={iso(x)} className={`cal-d ${out ? 'out' : ''} ${v ? (v.net >= 0 ? 'g' : 'r') : ''} ${selected === iso(x) ? 'sel' : ''}`} style={v ? { ['--a' as string]: String(0.1 + a * 0.32) } : undefined} onClick={() => onDay?.(iso(x))} disabled={!onDay}>
              <span>{x.getDate()}</span>
              {v && !out && <><b title={fmtMoney(v.net, cur, true)}>{compact ? short(v.net) : fmtMoney(v.net, cur, true)}</b>{!compact && <small>{v.n} trade{v.n > 1 ? 's' : ''} · {Math.round((v.w / v.n) * 100)}%</small>}{compact && <small>{v.n} trade{v.n > 1 ? 's' : ''}</small>}</>}
            </button>
          );
        }), <div key={`w${wi}`} className={`cal-w ${wk.net > 0 ? 'pos' : wk.net < 0 ? 'neg' : ''}`}><small>Sem. {wi + 1}</small><b>{wk.n ? (compact ? short(wk.net) : fmtMoney(wk.net, cur, true)) : '—'}</b>{wk.n > 0 && <small>{wk.n} trades</small>}</div>];
      })}
    </div>
  );
}
