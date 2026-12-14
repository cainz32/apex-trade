import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Trade } from '../lib/store';
import { useData } from '../lib/store';
import { fmtMoney, fmtPct, summarize } from '../lib/stats';
import Trades from './Trades';
import CalendarPage from './CalendarPage';

/** Diário: lista de trades e o calendário com o diário de cada dia. */
export default function Journal({ trades, scoped, onNew }: { trades: Trade[]; scoped: Trade[]; onNew: () => void }) {
  const d = useData(); const cur = d.settings.currency;
  const [tab, setTab] = useState<'trades' | 'dia'>('trades');
  const [month, setMonth] = useState(() => new Date());
  const s = summarize(trades);
  return (
    <div className="page">
      <div className="pg-head">
        <div><h1>Diário</h1><small>{s.count} trades · {fmtPct(s.winRate)} · <b className={s.net >= 0 ? 'pos' : 'neg'}>{fmtMoney(s.net, cur, true)}</b></small></div>
        <div className="pillbar">{([['trades', 'Trades'], ['dia', 'Dia a dia']] as const).map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
        <span className="sp" />
        {tab === 'dia' && <span className="cal-nav"><button className="icon xs" onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))} aria-label="Mês anterior"><ChevronLeft size={15} /></button><b>{month.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</b><button className="icon xs" onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))} aria-label="Próximo mês"><ChevronRight size={15} /></button></span>}
        <button className="primary" onClick={onNew}>+ Registrar trade</button>
      </div>
      {tab === 'trades' ? <Trades trades={trades} /> : <CalendarPage all={scoped} month={month} />}
    </div>
  );
}
