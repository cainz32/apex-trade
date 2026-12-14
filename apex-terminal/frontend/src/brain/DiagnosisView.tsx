import { useMemo, useState } from 'react';
import type { HistoryTrade } from '../lib/types';
import { loadGuard, saveGuard, type GuardSettings } from '../lib/guard';
import { diagnose, type Insight } from './insights';

const money = (v: number) => `${v >= 0 ? '+' : '−'}US$ ${Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
const rTxt = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })}R`;

/** Diagnóstico: o que te faz perder e o que funciona, direto do histórico do MT5 (sem precisar revisar). */
export default function DiagnosisView({ trades, offset, onOpenReview }: { trades: HistoryTrade[]; offset: number; onOpenReview: () => void }) {
  const [days, setDays] = useState(30);
  const [guard, setGuardState] = useState<GuardSettings>(loadGuard);
  const [applied, setApplied] = useState<string[]>([]);
  const d = useMemo(() => diagnose(trades, offset, guard, days), [trades, offset, guard, days]);
  const apply = (i: Insight) => {
    if (!i.guard) return;
    const next = { ...guard, ...i.guard.patch };
    saveGuard(next); setGuardState(next); setApplied((a) => [...a, i.id]);
  };
  const t = d.total;
  const exp = t.rN ? t.r / t.rN : null;
  const maxAbs = Math.max(1, ...d.byHour.map((x) => Math.abs(x.a.net)));

  return (
    <div className="dg">
      <div className="dg-head">
        <div>
          <div className="dg-kicker">{d.tomorrow ? 'Diagnóstico automático · o que mais te custa agora' : 'Diagnóstico automático'}</div>
          <h2>{t.n < 5 ? 'Poucas operações para um diagnóstico.' : d.tomorrow ? d.tomorrow.title : 'Nenhum vazamento claro nesse período. Continue assim.'}</h2>
          <p className="tb-mute">Calculado só com o histórico do MT5 (horário de Brasília). Revisar as operações deixa o Coach ainda mais preciso.</p>
        </div>
        <div className="dg-period" role="group" aria-label="Período">
          {[14, 30, 90].map((n) => <button key={n} className={days === n ? 'on' : ''} aria-pressed={days === n} onClick={() => setDays(n)}>{n} dias</button>)}
        </div>
      </div>

      <div className="dg-kpis">
        <div><span>Resultado</span><b className={`num ${t.net >= 0 ? 'pos' : 'neg'}`}>{money(t.net)}</b>{t.rN > 0 && <small className="num">{rTxt(t.r)}</small>}</div>
        <div><span>Operações</span><b className="num">{t.n}</b><small>{Math.round(t.n / Math.max(1, days / 7))} por semana</small></div>
        <div><span>Acerto</span><b className="num">{t.n ? Math.round((t.wins / t.n) * 100) : 0}%</b></div>
        <div><span>Expectativa</span><b className={`num ${exp !== null && exp >= 0 ? 'pos' : 'neg'}`}>{exp !== null ? rTxt(exp) : '—'}</b><small>por operação</small></div>
        {d.ifFollowed !== null && <div className="dg-if"><span>Seguindo as 3 regras abaixo</span><b className={`num ${d.ifFollowed >= 0 ? 'pos' : 'neg'}`}>{money(d.ifFollowed)}</b><small>em vez de {money(t.net)}</small></div>}
      </div>

      {d.byHour.length > 0 && <section className="dg-card dg-hours" aria-label="Resultado por horário">
        <div className="dg-sec"><strong>Resultado por horário</strong><span className="tb-mute">hora da entrada</span></div>
        <div className="dg-bars">
          {d.byHour.map(({ h, a }) => (
            <div key={h} className="dg-bar" title={`${h}h: ${a.n} trades · ${money(a.net)}`}>
              <div className="dg-bar-col"><i className={a.net >= 0 ? 'up' : 'down'} style={{ height: `${Math.max(4, (Math.abs(a.net) / maxAbs) * 100)}%` }} /></div>
              <span>{h}h</span>
            </div>
          ))}
        </div>
      </section>}

      {d.tomorrow && <section className="dg-rule">
        <span className="dg-rule-k">Regra para amanhã</span>
        <b>{d.tomorrow.tip}</b>
        {d.tomorrow.guard && (applied.includes(d.tomorrow.id) ? <span className="tb-ok">Ligado no Guarda-costas.</span>
          : <button className="b1" onClick={() => apply(d.tomorrow!)}>{d.tomorrow.guard.label}</button>)}
      </section>}

      {d.leaks.length > 0 && <>
        <h3 className="dg-h">O que te faz perder</h3>
        <div className="dg-grid">
          {d.leaks.map((i) => <Card key={i.id} i={i} applied={applied.includes(i.id)} onApply={() => apply(i)} />)}
        </div>
      </>}
      {d.edges.length > 0 && <>
        <h3 className="dg-h">O que funciona</h3>
        <div className="dg-grid">
          {d.edges.map((i) => <Card key={i.id} i={i} applied={false} onApply={() => undefined} />)}
        </div>
      </>}
      {t.n >= 5 && <p className="dg-foot tb-mute">Quer o porquê de cada erro? <button className="dg-link" onClick={onOpenReview}>Revise as operações</button> (2 min cada): o Brain cruza setup, checklist e emoção com o resultado.</p>}
    </div>
  );
}

function Card({ i, applied, onApply }: { i: Insight; applied: boolean; onApply: () => void }) {
  return (
    <article className={`dg-card dg-${i.kind}`}>
      <div className="dg-card-top">
        <strong>{i.title}</strong>
        {i.money !== 0 && <b className={`num ${i.money >= 0 ? 'pos' : 'neg'}`}>{money(i.money)}</b>}
      </div>
      <div className="dg-facts">{i.facts.filter((f) => i.money === 0 || f !== money(i.money)).map((f) => <span key={f} className="num">{f}</span>)}</div>
      <p className="dg-tip"><span>{i.kind === 'leak' ? 'Dica' : 'Use isso'}</span>{i.tip}</p>
      {i.guard && (applied ? <span className="tb-ok">Ligado no Guarda-costas.</span> : <button className="b2" onClick={onApply}>{i.guard.label}</button>)}
    </article>
  );
}
