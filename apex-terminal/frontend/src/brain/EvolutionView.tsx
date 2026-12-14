import { useMemo, useState } from 'react';
import type { HistoryTrade } from '../lib/types';
import { enableGuardRule } from '../lib/guard';
import { fmtRR, rrOf, type DayClose, type Playbook, type Review } from './data';
import {
  PILLAR_LABEL, dayOf, errorCosts, fmtMoney, fmtR, focusOf, heatOf, matrixOf, pillarsOf, rOf, rrStats, scoreOf, setupStats, splitPeriod, streaksOf,
  type Period, type Pillars,
} from './stats';
import type { TrainTrade } from './train';

export interface Challenge { goal: number; floor: number; size: number; profit: number; name: string }

interface Props {
  trades: HistoryTrade[]; reviews: Record<string, Review>; days: Record<string, DayClose>; playbook: Playbook;
  offset: number; balance: number | null; challenge: Challenge | null; train: TrainTrade[];
  onOpenDay: (day: string) => void;
  /** Trocar o R:R alvo (salva no playbook). */
  onRR: (rr: number) => void;
}

const PERIODS: [Period, string][] = [['week', 'Semana'], ['cycle', '14 dias'], ['month', 'Mês'], ['all', 'Tudo']];
const RULE_FOR: Record<string, string> = { 'Vingança (logo após loss)': 'revenge', 'Excesso de trades': 'overtrade', 'Lote acima do plano': 'oversize' };

/** Evolução: o processo medido (não o lucro), com o que fazer na próxima semana. */
export default function EvolutionView({ trades, reviews, days, playbook, offset, balance, challenge, train, onOpenDay, onRR }: Props) {
  const [period, setPeriod] = useState<Period>('cycle');
  const [toast, setToast] = useState('');
  const { cur, prev } = useMemo(() => splitPeriod(trades, period, Date.now() / 1000, offset), [trades, period, offset]);
  const used = cur.filter((t) => !reviews[t.position]?.exclude);
  const net = used.reduce((s, t) => s + t.net, 0);
  const rs = used.map(rOf).filter((v): v is number => v !== null);
  const expectancy = rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null;
  const reviewed = used.filter((t) => reviews[t.position]?.reviewedAt).length;
  const pillars = useMemo(() => pillarsOf(cur, reviews, playbook), [cur, reviews, playbook]);
  const score = scoreOf(pillars);
  const prevScore = scoreOf(pillarsOf(prev, reviews, playbook));
  const matrix = matrixOf(cur, reviews, playbook);
  const streaks = streaksOf(trades, reviews, offset);
  const costs = errorCosts(cur, reviews).filter((c) => c.r < 0 || c.money < 0).slice(0, 5);
  const setups = setupStats(cur, reviews);
  const focus = focusOf(cur, reviews, offset);
  const heat = heatOf(trades, reviews, days, offset, 60);
  const dayCount = new Set(used.map((t) => dayOf(t.close_time, offset))).size;
  const target = rrOf(playbook);
  const rr = useMemo(() => rrStats(cur, reviews, target), [cur, reviews, target]);
  const trainR = train.length ? train.reduce((s, t) => s + t.r, 0) / train.length : null;

  // curva do saldo no período (do saldo de hoje para trás)
  const curve = useMemo(() => {
    const sorted = [...used].sort((a, b) => a.close_time - b.close_time);
    const end = balance ?? 0;
    const start = end - sorted.reduce((s, t) => s + t.net, 0);
    let acc = start;
    return [{ t: sorted[0]?.open_time ?? 0, v: start }, ...sorted.map((t) => { acc += t.net; return { t: t.close_time, v: acc }; })];
  }, [used, balance]);

  const fromLbl = cur.length ? new Date((Math.min(...cur.map((t) => t.open_time)) - offset) * 1000).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '—';
  const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`);

  return (
    <div className="tb-evo">
      <div className="tb-evhead">
        <div><h2>Evolução</h2><p>{PERIODS.find((p) => p[0] === period)![1]} · desde {fromLbl} · {used.length} operações · {dayCount} dias</p></div>
        <span className="tb-sp" />
        <div className="tb-seg">{PERIODS.map(([p, l]) => <button key={p} className={period === p ? 'on' : ''} onClick={() => setPeriod(p)}>{l}</button>)}</div>
      </div>

      <div className="tb-grid g4">
        <div className="tb-card kpi"><h4>Resultado</h4><b className={`num ${net >= 0 ? 'pos' : 'neg'}`}>{fmtMoney(net)}</b><small>{balance ? `${net >= 0 ? '+' : '−'}${Math.abs((net / Math.max(1, balance - net)) * 100).toFixed(1).replace('.', ',')}% da conta · ` : ''}{used.length} trades</small></div>
        <div className="tb-card kpi"><h4>Expectativa</h4><b className={`num ${(expectancy ?? 0) >= 0 ? 'pos' : 'neg'}`}>{fmtR(expectancy)}</b><small>por trade{rs.length < used.length ? ` · ${used.length - rs.length} sem stop (sem R)` : ''}</small></div>
        <div className="tb-card kpi"><h4>Revisões em dia</h4><b className="num">{reviewed} / {used.length}</b><small>{used.length - reviewed ? `${used.length - reviewed} trade${used.length - reviewed > 1 ? 's' : ''} esperando você` : 'tudo revisado'}</small></div>
        <div className="tb-card kpi"><h4>Treino × real</h4><b className={`num ${(trainR ?? 0) >= 0 ? 'pos' : 'neg'}`}>{trainR === null ? '—' : fmtR(trainR)}</b><small>{trainR === null ? 'faça entradas no Treino' : `no replay · real ${fmtR(expectancy)}`}</small></div>
      </div>

      <div className="tb-grid g3">
        <div className="tb-card"><h4>Score de processo <span>mede o processo, não o lucro</span></h4>
          <div className="tb-score">
            <div className="tb-ring" style={{ background: `conic-gradient(var(--brain) 0 ${score ?? 0}%, var(--soft2) 0)` }}><div><b className="num">{score ?? '—'}</b><small>de 100</small>{score !== null && prevScore !== null && <small className={score >= prevScore ? 'pos' : 'neg'}>{score >= prevScore ? '↑' : '↓'} {Math.abs(score - prevScore)} vs antes</small>}</div></div>
            <div className="tb-pillars">{(Object.keys(PILLAR_LABEL) as (keyof Pillars)[]).map((k) => (
              <div key={k} className="tb-pillar"><span>{PILLAR_LABEL[k]}</span><div className="tb-bar"><i style={{ width: `${Math.round((pillars[k] ?? 0) * 100)}%` }} /></div><b className="num">{pct(pillars[k])}</b></div>))}
            </div>
          </div>
        </div>
        <div className="tb-card"><h4>Processo × resultado</h4>
          <div className="tb-matrix">
            <span /><span className="h">Ganhou</span><span className="h">Perdeu</span>
            <span className="side">Bom</span><div className="c gg"><b>{matrix.gg}</b>repita</div><div className="c gb"><b>{matrix.gb}</b>normal, siga</div>
            <span className="side">Ruim</span><div className="c bg"><b>{matrix.bg}</b>sorte: perigo</div><div className="c bb"><b>{matrix.bb}</b>corte o hábito</div>
          </div>
        </div>
        <div className="tb-card"><h4>Sequências</h4>
          <div className="tb-streaks">
            <div><b className="num">{streaks.noRevenge}</b><small>dias sem vingança</small></div>
            <div><b className="num">{streaks.inLimit}</b><small>dias no máx. de {streaks.max} trades</small></div>
            <div><b className="num">{streaks.reviewedRun}</b><small>revisões seguidas</small></div>
          </div>
          <h4 style={{ marginTop: 14 }}>Revisões (60 dias)</h4>
          <div className="tb-heat">{heat.map((d) => <i key={d.key} title={`${d.key.split('-').reverse().join('/')}: ${d.trades ? `${d.reviewed}/${d.trades} revisados` : 'sem trades'}${d.closed ? ' · dia fechado' : ''}`} onClick={() => d.trades && onOpenDay(d.key)} className={`${d.trades ? (d.reviewed === d.trades ? 'full' : d.reviewed ? 'part' : 'none') : ''} ${d.closed ? 'closed' : ''}`} />)}</div>
        </div>
      </div>

      <div className="tb-grid g2">
        <div className="tb-card"><h4>Curva {challenge ? <span>meta {fmtMoney(challenge.goal)} · piso {challenge.floor.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}</span> : null}</h4><Curve points={curve} challenge={challenge} /></div>
        <div className="tb-card"><h4>Onde focar na próxima semana</h4>
          <div className="tb-focus">{focus.map((f, i) => <div key={i}><em>{i + 1}</em><span><b>{f.title}</b> {f.rule}</span></div>)}</div>
        </div>
      </div>


      <div className="tb-card tb-rrcard"><h4>Risco-retorno <span className="tb-rrsel">seu alvo <select value={target} onChange={(e) => onRR(Number(e.target.value))}>{Array.from(new Set([1, 1.5, 2, 2.5, 3, 4, 5, target])).sort((a, b) => a - b).map((v) => <option key={v} value={v}>{fmtRR(v)}</option>)}</select></span></h4>
        <div className="tb-rrgrid">
          <div><small>R:R planejado (média)</small><b className={`num ${rr.plannedAvg === null ? '' : rr.plannedAvg >= target * 0.97 ? 'pos' : 'warn'}`}>{fmtRR(rr.plannedAvg)}</b><small>{rr.plannedN ? `${rr.plannedN} entradas com stop e alvo` : 'entre com stop e alvo para medir'}</small></div>
          <div><small>Entradas no seu alvo</small><b className={`num ${rr.onTarget === null ? '' : rr.onTarget >= 0.8 ? 'pos' : rr.onTarget >= 0.5 ? 'warn' : 'neg'}`}>{pct(rr.onTarget)}</b><small>com R:R de {fmtRR(target)} ou mais</small></div>
          <div><small>R:R realizado</small><b className={`num ${rr.payoff === null ? '' : rr.payoff >= target * 0.9 ? 'pos' : 'warn'}`}>{fmtRR(rr.payoff)}</b><small>ganho médio {rr.avgWin === null ? '—' : fmtR(rr.avgWin)} ÷ perda média {rr.avgLoss === null ? '—' : fmtR(-rr.avgLoss)}</small></div>
          <div><small>Acerto</small><b className={`num ${rr.winRate === null ? '' : rr.winRate >= rr.breakEvenWin ? 'pos' : 'neg'}`}>{pct(rr.winRate)}</b><small>com {fmtRR(target)} você precisa de {Math.ceil(rr.breakEvenWin * 100)}%</small></div>
        </div>
        <div className="tb-rrbars">{rr.buckets.map((b) => { const max = Math.max(1, ...rr.buckets.map((x) => x.n)); const lbl = b.b === Infinity ? `${fmtRR(b.a)}+` : `${fmtRR(b.a)}–${(Math.round(b.b * 10) / 10).toLocaleString('pt-BR')}`; return (
          <div key={b.a}><span>{lbl}</span><div className="tb-bar"><i style={{ width: `${(b.n / max) * 100}%`, background: b.b <= target + 1e-9 ? 'var(--warn)' : 'var(--up)' }} /></div><b className="num">{b.n}</b></div>); })}</div>
        <p className="tb-rrsay">{rrVerdict(rr, target)}</p>
      </div>
      <div className="tb-grid g2">
        <div className="tb-card"><h4>Erros que mais custaram</h4>
          {costs.length ? <div className="tb-leaks">{costs.map((c) => (
            <div key={c.error} className="tb-leak"><b>{c.error}</b><b className="num neg">{fmtR(c.r)}</b><small>{c.n} trade{c.n > 1 ? 's' : ''} · acerto {Math.round((c.wins / c.n) * 100)}% · {fmtMoney(c.money)}{RULE_FOR[c.error] && <button onClick={() => setToast(enableGuardRule(RULE_FOR[c.error]))}>ligar regra no guarda-costas</button>}</small></div>))}</div>
            : <p className="tb-mute">Nenhum erro marcado no período. Revise as operações para aparecerem aqui.</p>}
          {toast && <p className="tb-ok">{toast}</p>}
        </div>
        <div className="tb-card"><h4>Seus setups</h4>
          {setups.length ? <table className="tb-table"><thead><tr><th>Setup</th><th>Trades</th><th>Acerto</th><th>Média</th></tr></thead><tbody>{setups.map((s) => <tr key={s.setup}><td>{s.setup}</td><td className="num">{s.n}</td><td className="num">{Math.round(s.win * 100)}%</td><td className={`num ${s.avgR >= 0 ? 'pos' : 'neg'}`}>{fmtR(s.avgR)}</td></tr>)}</tbody></table>
            : <p className="tb-mute">Marque o setup na revisão para comparar.</p>}
        </div>
      </div>
    </div>
  );
}

function rrVerdict(rr: ReturnType<typeof rrStats>, target: number): string {
  if (rr.decided < 5) return 'Ainda poucas operações no período para julgar o seu risco-retorno.';
  const out: string[] = [];
  if (rr.minRR !== null) out.push(`Com o seu acerto de ${Math.round((rr.winRate ?? 0) * 100)}%, qualquer R:R acima de ${fmtRR(rr.minRR)} dá lucro.`);
  if (rr.plannedAvg !== null && rr.plannedAvg < target * 0.97) out.push(`Você planeja em média ${fmtRR(rr.plannedAvg)}, abaixo do seu alvo de ${fmtRR(target)}: afaste o alvo ou aperte o stop.`);
  if (rr.payoff !== null && rr.plannedAvg !== null && rr.payoff < rr.plannedAvg * 0.75) out.push(`Planeja ${fmtRR(rr.plannedAvg)}, mas realiza ${fmtRR(rr.payoff)}: está saindo antes do alvo ou indo para o BE cedo.`);
  if (rr.expectancy !== null) out.push(rr.expectancy >= 0 ? `Expectativa ${fmtR(rr.expectancy)} por trade: o conjunto acerto × R:R está pagando.` : `Expectativa ${fmtR(rr.expectancy)} por trade: com esse acerto, o R:R realizado não paga as perdas.`);
  return out.join(' ');
}

function Curve({ points, challenge }: { points: { t: number; v: number }[]; challenge: Challenge | null }) {
  if (points.length < 2) return <p className="tb-mute">Sem operações no período.</p>;
  const W = 600; const H = 180;
  const vals = points.map((p) => p.v).concat(challenge ? [challenge.size + challenge.goal, challenge.floor] : []);
  let hi = Math.max(...vals); let lo = Math.min(...vals); const pad = (hi - lo) * 0.08 || 1; hi += pad; lo -= pad;
  const x = (i: number) => (i / (points.length - 1)) * W;
  const y = (v: number) => ((hi - v) / (hi - lo)) * H;
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const up = points[points.length - 1].v >= points[0].v;
  return (
    <svg className="tb-curve" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
      {challenge && <><line x1="0" x2={W} y1={y(challenge.size + challenge.goal)} y2={y(challenge.size + challenge.goal)} className="goal" /><line x1="0" x2={W} y1={y(challenge.floor)} y2={y(challenge.floor)} className="floor" /></>}
      <path d={`${d} L${W},${H} L0,${H} Z`} className={up ? 'fillup' : 'filldn'} />
      <path d={d} className={up ? 'up' : 'dn'} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
