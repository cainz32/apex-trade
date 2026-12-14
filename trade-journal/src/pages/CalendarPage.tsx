import { useState } from 'react';
import type { Trade } from '../lib/store';
import { update, useData } from '../lib/store';
import { fmtMoney, fmtR, net, rOf, summarize, fmtPct } from '../lib/stats';
import { Card } from '../components/ui';
import MonthCalendar from '../components/MonthCalendar';
import TradeForm from '../components/TradeForm';

/** Calendário do mês + o dia escolhido: trades do dia e o diário (humor, plano, revisão, lição). */
export default function CalendarPage({ all, month }: { all: Trade[]; month: Date }) {
  const d = useData(); const cur = d.settings.currency;
  const today = new Date(); const iso = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  const [day, setDay] = useState(iso(today));
  const [edit, setEdit] = useState<Trade | null>(null);
  const dayTrades = all.filter((t) => iso(new Date(t.open)) === day).sort((a, b) => a.open.localeCompare(b.open));
  const s = summarize(dayTrades);
  const diary = d.diary[day] ?? { date: day };
  const setDiary = (patch: Partial<typeof diary>) => update((x) => ({ ...x, diary: { ...x.diary, [day]: { ...diary, ...patch } } }));
  const monthTrades = all.filter((t) => { const x = new Date(t.open); return x.getMonth() === month.getMonth() && x.getFullYear() === month.getFullYear(); });
  const ms = summarize(monthTrades);
  return (
    <>
      <div className="grid g-3-1">
        <Card title={month.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })} extra={<span className="muted">{fmtMoney(ms.net, cur, true)} · {ms.greenDays}/{ms.days} dias verdes · {fmtPct(ms.winRate)}</span>}>
          <MonthCalendar trades={all} month={month} onDay={setDay} selected={day} />
        </Card>
        <Card title={new Date(`${day}T12:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })} className="day-card">
          <div className="day-sum"><b className={s.net >= 0 ? 'pos' : 'neg'}>{dayTrades.length ? fmtMoney(s.net, cur, true) : 'Sem trades'}</b>{dayTrades.length > 0 && <span>{s.count} trades · {fmtPct(s.winRate)} acerto</span>}</div>
          {dayTrades.map((t) => <button key={t.id} className="day-trade" onClick={() => setEdit(t)}><span><b>{t.symbol}</b> {t.side} · {new Date(t.open).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span><span>{fmtR(rOf(t))}</span><b className={net(t) >= 0 ? 'pos' : 'neg'}>{fmtMoney(net(t), cur, true)}</b></button>)}
          <div className="diary">
            <label>Como você estava? <span className="moods">{['😫', '😕', '😐', '🙂', '😄'].map((m, i) => <button key={m} className={diary.mood === i + 1 ? 'on' : ''} onClick={() => setDiary({ mood: i + 1 })}>{m}</button>)}</span></label>
            <label>Plano do dia<textarea rows={2} value={diary.plan ?? ''} onChange={(e) => setDiary({ plan: e.target.value })} placeholder="Ativos, zonas, notícias, risco máximo…" /></label>
            <label>Revisão<textarea rows={3} value={diary.review ?? ''} onChange={(e) => setDiary({ review: e.target.value })} placeholder="O que deu certo e o que deu errado" /></label>
            <label>Lição para amanhã<input value={diary.lesson ?? ''} onChange={(e) => setDiary({ lesson: e.target.value })} placeholder="Uma frase" /></label>
            <label>Nota do dia (disciplina) <span className="stars">{[1, 2, 3, 4, 5].map((n) => <button key={n} className={(diary.grade ?? 0) >= n ? 'on' : ''} onClick={() => setDiary({ grade: n })}>★</button>)}</span></label>
          </div>
        </Card>
      </div>
      {edit && <TradeForm trade={edit} onClose={() => setEdit(null)} />}
    </>
  );
}
