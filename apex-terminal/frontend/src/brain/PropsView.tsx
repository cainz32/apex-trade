import { useEffect, useMemo, useState } from 'react';
import type { HistoryTrade } from '../lib/types';
import { fmtRR, loadBalance, type BrainAccount, type Review } from './data';
import { fmtR } from './stats';
import {
  CUSTOM_PLAN, FIRM_PLANS, RESEARCHED, SIZES, acctFromPlan, addDays, kSize, loadProps, planById, realPerf, saveProps, simPerf, simulate, stageLabel, tradingToCalendar, usd,
  type Perf, type PropAcct, type PropsStore, type SimPerf, type SimResult,
} from './props';

interface Props {
  accounts: BrainAccount[]; trades: HistoryTrade[]; reviews: Record<string, Review>;
  balance: number | null; offset: number; rrTarget: number;
}

const pct = (v: number) => (v >= 0.995 ? '99%+' : v > 0 && v < 0.005 ? '<1%' : `${Math.round(v * 100)}%`);
const tone = (v: number, good = 0.6, mid = 0.35) => (v >= good ? 'pos' : v >= mid ? 'warn' : 'neg');
const dateBR = (d: Date) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
const firms = Array.from(new Set(FIRM_PLANS.map((p) => p.firm)));

/** Contas de mesa: o seu investimento, as regras e a chance de passar e sacar com o seu jeito de operar. */
export default function PropsView({ accounts, trades, reviews, balance, offset, rrTarget }: Props) {
  const [store, setStore] = useState<PropsStore>(loadProps);
  const update = (s: PropsStore) => { setStore(s); saveProps(s); };
  const setPerf = (p: Partial<Perf>) => update({ ...store, perf: { ...store.perf, ...p } });
  const setAcct = (a: PropAcct) => update({ ...store, accounts: store.accounts.map((x) => (x.id === a.id ? a : x)) });
  const [editing, setEditing] = useState<PropAcct | null>(null);

  // na primeira vez, o R:R manual começa no seu alvo do playbook
  useEffect(() => { if (!localStorage.getItem('apex:brain:props:v1')) setPerf({ rr: rrTarget }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const real = useMemo(() => realPerf(trades, reviews, balance, offset), [trades, reviews, balance, offset]);
  const sp = useMemo(() => simPerf(store.perf, real), [store.perf, real]);
  const usingReal = store.perf.source === 'real' && real.n >= 10;

  // saldo das contas ligadas ao MT5 (o progresso da fase vem sozinho)
  const [live, setLive] = useState<Record<string, number>>({});
  useEffect(() => {
    let on = true;
    const links = Array.from(new Set(store.accounts.map((a) => a.link).filter((x): x is string => Boolean(x))));
    void Promise.all(links.map(async (id) => { const acc = accounts.find((b) => b.id === id); const b = acc ? await loadBalance(acc.api) : null; return [id, b?.balance] as const; }))
      .then((rows) => { if (on) setLive(Object.fromEntries(rows.filter((r): r is readonly [string, number] => typeof r[1] === 'number'))); });
    return () => { on = false; };
  }, [store.accounts, accounts]);
  const withLive = (a: PropAcct): PropAcct => (a.link && live[a.link] !== undefined && a.stage !== 'failed' ? { ...a, progressPct: ((live[a.link] - a.size) / a.size) * 100 } : a);

  const sims = useMemo(() => Object.fromEntries(store.accounts.map((a) => [a.id, simulate(withLive(a), sp)])), [store.accounts, sp, live]); // eslint-disable-line react-hooks/exhaustive-deps

  const invested = store.accounts.reduce((s, a) => s + a.price, 0);
  const received = store.accounts.reduce((s, a) => s + a.payouts.reduce((x, p) => x + p.amount, 0), 0);
  const active = store.accounts.filter((a) => a.stage !== 'failed');
  const expected = active.reduce((s, a) => s + (sims[a.id]?.ev ?? 0), 0);

  return (
    <div className="tb-evo tb-props">
      <div className="tb-evhead">
        <div><h2>Contas de mesa</h2><p>Seu investimento nas mesas proprietárias, as regras de cada uma e a chance de passar e sacar com o seu jeito de operar.</p></div>
      </div>

      <div className="tb-grid g4">
        <div className="tb-card kpi"><h4>Investido</h4><b className="num">{usd(invested)}</b><small>{store.accounts.length} conta{store.accounts.length === 1 ? '' : 's'} comprada{store.accounts.length === 1 ? '' : 's'}</small></div>
        <div className="tb-card kpi"><h4>Recebido em saques</h4><b className="num pos">{usd(received)}</b><small>{store.accounts.reduce((s, a) => s + a.payouts.length, 0)} saque(s)</small></div>
        <div className="tb-card kpi"><h4>Resultado</h4><b className={`num ${received - invested >= 0 ? 'pos' : 'neg'}`}>{received - invested >= 0 ? '+' : '−'}{usd(Math.abs(received - invested))}</b><small>{invested ? `retorno de ${Math.round(((received - invested) / invested) * 100)}% sobre o investido` : 'adicione suas contas abaixo'}</small></div>
        <div className="tb-card kpi"><h4>A receber (3 meses)</h4><b className="num">{usd(expected)}</b><small>saques esperados das {active.length} conta(s) ativa(s), na média</small></div>
      </div>

      <PerfCard perf={store.perf} setPerf={setPerf} real={real} sp={sp} usingReal={usingReal} />

      <div className="tb-grid g2">
        <Simulator sp={sp} onAdd={(a) => update({ ...store, accounts: [...store.accounts, a] })} />
        <GoalCard perf={store.perf} setPerf={setPerf} sp={sp} accounts={store.accounts} sims={sims} />
      </div>

      <div className="tb-sechead"><h3>Minhas contas</h3><span className="tb-sp" /><button className="tb-ghost" onClick={() => setEditing(acctFromPlan(CUSTOM_PLAN, 100000))}>+ Adicionar conta</button></div>
      {store.accounts.length ? (
        <div className="tb-pgrid">{store.accounts.map((a) => (
          <AcctCard key={a.id} a={withLive(a)} raw={a} sim={sims[a.id]} sp={sp} live={a.link ? live[a.link] : undefined} linkName={accounts.find((b) => b.id === a.link)?.name}
            onEdit={() => setEditing(a)} onStage={(stage) => setAcct({ ...a, stage, progressPct: 0 })} />))}
        </div>
      ) : <div className="tb-card"><p className="tb-mute">Nenhuma conta ainda. Use o simulador acima e clique em “Adicionar às minhas contas”, ou em “+ Adicionar conta”.</p></div>}

      {editing && <EditDialog value={editing} accounts={accounts} isNew={!store.accounts.some((x) => x.id === editing.id)} onClose={() => setEditing(null)}
        onSave={(a) => { update({ ...store, accounts: store.accounts.some((x) => x.id === a.id) ? store.accounts.map((x) => (x.id === a.id ? a : x)) : [...store.accounts, a] }); setEditing(null); }}
        onDelete={() => { update({ ...store, accounts: store.accounts.filter((x) => x.id !== editing.id) }); setEditing(null); }} />}
      <p className="tb-mute tb-src">Regras e preços pesquisados em {RESEARCHED} nos sites das empresas e em comparadores. As empresas mudam isso com frequência: confira no site antes de comprar. Tudo é editável em cada conta. As chances são uma simulação (2.000 rodadas) com os seus números, não uma promessa.</p>
    </div>
  );
}

function PerfCard({ perf, setPerf, real, sp, usingReal }: { perf: Perf; setPerf: (p: Partial<Perf>) => void; real: ReturnType<typeof realPerf>; sp: SimPerf; usingReal: boolean }) {
  const edge = sp.rs.length ? sp.rs.reduce((s, r) => s + r, 0) / sp.rs.length : (sp.winRate / 100) * sp.rr - (1 - sp.winRate / 100);
  return (
    <div className="tb-card"><h4>Como você opera <span>a base de todas as contas abaixo</span></h4>
      <div className="tb-perf">
        <div className="tb-seg"><button className={perf.source === 'real' ? 'on' : ''} onClick={() => setPerf({ source: 'real' })}>Meus trades reais</button><button className={perf.source === 'manual' ? 'on' : ''} onClick={() => setPerf({ source: 'manual' })}>Digitar números</button></div>
        {perf.source === 'real' && !usingReal && <span className="tb-warnchip">Só {real.n} trades com stop no histórico: usando os números digitados.</span>}
        <label>Acerto{usingReal ? <b className="num">{Math.round(sp.winRate)}%</b> : <span><input type="number" min={1} max={99} value={perf.winRate} onChange={(e) => setPerf({ winRate: Math.max(1, Math.min(99, Number(e.target.value) || 0)) })} />%</span>}</label>
        <label>R:R{usingReal ? <b className="num">{fmtRR(sp.rr)}</b> : <span>1:<input type="number" min={0.2} step={0.1} value={perf.rr} onChange={(e) => setPerf({ rr: Math.max(0.1, Number(e.target.value) || 0) })} /></span>}</label>
        <label>Trades por dia{usingReal ? <b className="num">{sp.tradesPerDay.toFixed(1).replace('.', ',')}</b> : <span><input type="number" min={0.3} step={0.5} value={perf.tradesPerDay} onChange={(e) => setPerf({ tradesPerDay: Math.max(0.3, Number(e.target.value) || 0) })} /></span>}</label>
        <label>Risco por trade<span><input type="number" min={0.05} max={10} step={0.05} value={perf.riskPct} onChange={(e) => setPerf({ riskPct: Math.max(0.05, Number(e.target.value) || 0) })} />% da conta</span>
          {real.riskPct !== null && Math.abs(real.riskPct - perf.riskPct) > 0.02 && <button className="tb-link" onClick={() => setPerf({ riskPct: Math.round(real.riskPct! * 100) / 100 })}>nos seus trades: {real.riskPct.toFixed(2).replace('.', ',')}%</button>}</label>
        <div className="tb-edge"><small>Expectativa</small><b className={`num ${edge >= 0 ? 'pos' : 'neg'}`}>{fmtR(edge)}</b><small>por trade{usingReal ? ` · ${real.n} trades reais` : ''}</small></div>
      </div>
      {edge <= 0 && <p className="tb-alert">Com estes números a expectativa é negativa: nenhuma mesa paga no longo prazo. Melhore o acerto ou o R:R (veja Risco-retorno na Evolução) antes de comprar mais contas.</p>}
    </div>
  );
}

function RulesLine({ a }: { a: PropAcct }) {
  return (
    <div className="tb-rules">
      {a.phases.map((p, i) => <span key={i}>{a.phases.length > 1 ? `Fase ${i + 1}` : 'Meta'} <b>{p.targetPct}%</b> <em>{usd((p.targetPct / 100) * a.size)}</em>{p.minDays ? <em> · {p.minDays} dias mín.</em> : null}</span>)}
      <span>Perda diária <b>{a.dailyPct}%</b> <em>{usd((a.dailyPct / 100) * a.size)}</em></span>
      <span>Perda máx. <b>{a.maxPct}%</b> <em>{a.ddType === 'trailing' ? 'acompanha o topo' : 'fixa'}</em></span>
      <span>Sua parte <b>{Math.round(a.split * 100)}%</b></span>
      <span>1º saque <b>{a.firstPayoutDays} dias</b>{a.refund ? <em> · devolve a taxa</em> : null}</span>
    </div>
  );
}

function Results({ a, s, sp, bought }: { a: PropAcct; s: SimResult; sp: SimPerf; bought: boolean }) {
  const risk = (sp.riskPct / 100) * a.size;
  const funded = a.stage === 'funded';
  const ret = s.ev - (bought ? 0 : a.price);
  const phaseLeft = a.stage === 'funded' || a.stage === 'failed' ? [] : a.phases.slice(a.stage);
  const tgt = phaseLeft[0] ? (phaseLeft[0].targetPct / 100) * a.size - (a.progressPct / 100) * a.size : 0;
  return (
    <div className="tb-res">
      <div className="tb-resgrid">
        {!funded && <div><small>Chance de passar</small><b className={`num ${tone(s.pass)}`}>{pct(s.pass)}</b><small>{s.phase.length > 1 ? s.phase.map((v, i) => `F${(a.stage as number) + i + 1} ${pct(v)}`).join(' · ') : `em até ${tradingToCalendar(60)} dias`}</small></div>}
        {!funded && <div><small>Tempo para passar</small><b className="num">{s.daysToFund === null ? '—' : `${s.daysToFund} dias`}</b><small>{s.daysToFund === null ? 'quase ninguém passa assim' : `operados · ~${dateBR(addDays(tradingToCalendar(s.daysToFund)))}`}</small></div>}
        <div><small>Chance de sacar</small><b className={`num ${tone(s.payout, 0.45, 0.25)}`}>{pct(s.payout)}</b><small>{funded ? `em ${a.firstPayoutDays} dias` : `${pct(s.payoutGivenFunded)} depois de financiada`}</small></div>
        <div><small>1º saque (média)</small><b className="num pos">{usd(s.firstPayout)}</b><small>{s.daysToPayout === null ? '—' : `~${dateBR(addDays(tradingToCalendar(s.daysToPayout)))} · ${Math.round(a.split * 100)}% do lucro${a.refund ? ' + taxa' : ''}`}</small></div>
        <div><small>Retorno esperado (3 meses)</small><b className={`num ${ret >= 0 ? 'pos' : 'neg'}`}>{ret >= 0 ? '+' : '−'}{usd(Math.abs(ret))}</b><small>{bought ? 'em saques, daqui pra frente' : a.price ? `${ret >= 0 ? '+' : ''}${Math.round((ret / a.price) * 100)}% sobre ${usd(a.price)}` : 'coloque o preço'}</small></div>
      </div>
      <div className="tb-pertrade">
        Risco de <b>{usd(risk)}</b> por trade ({sp.riskPct.toLocaleString('pt-BR')}%):
        {tgt > 0 && <> falta <b>{usd(tgt)}</b> = <b>{Math.max(1, Math.ceil(tgt / (risk * Math.max(0.1, sp.rr))))}</b> ganhos de {fmtRR(sp.rr)};</>}
        {' '}a perda diária são <b>{Math.max(1, Math.floor(((a.dailyPct / 100) * a.size) / risk))}</b> stops seguidos e a máxima, <b>{Math.max(1, Math.floor(((a.maxPct / 100) * a.size) / risk))}</b>.
        {risk * 2 >= (a.dailyPct / 100) * a.size && <span className="neg"> Risco alto para esta conta: 2 stops batem a perda diária.</span>}
      </div>
    </div>
  );
}

function Simulator({ sp, onAdd }: { sp: SimPerf; onAdd: (a: PropAcct) => void }) {
  const [planId, setPlanId] = useState(FIRM_PLANS[0].id);
  const plan = planById(planId);
  const [size, setSize] = useState(100000);
  const [price, setPrice] = useState<number>(plan.prices[100000] ?? 0);
  useEffect(() => { setPrice(plan.prices[size] ?? 0); }, [planId, size]); // eslint-disable-line react-hooks/exhaustive-deps
  const a = useMemo(() => acctFromPlan(plan, size, price), [plan, size, price]);
  const s = useMemo(() => simulate(a, sp), [a, sp]);
  const [added, setAdded] = useState(false);
  return (
    <div className="tb-card"><h4>Simular antes de comprar <span>{plan.site}</span></h4>
      <div className="tb-simrow">
        <select value={planId} onChange={(e) => { setPlanId(e.target.value); setAdded(false); }}>
          {firms.map((f) => <optgroup key={f} label={f}>{FIRM_PLANS.filter((p) => p.firm === f).map((p) => <option key={p.id} value={p.id}>{p.firm} · {p.plan}</option>)}</optgroup>)}
        </select>
        <select value={size} onChange={(e) => setSize(Number(e.target.value))}>{SIZES.concat(Object.keys(plan.prices).map(Number)).filter((v, i, xs) => xs.indexOf(v) === i).sort((x, y) => x - y).map((v) => <option key={v} value={v}>{kSize(v)}</option>)}</select>
        <label>Preço US$ <input type="number" min={0} value={price || ''} placeholder="quanto custa" onChange={(e) => setPrice(Number(e.target.value) || 0)} /></label>
      </div>
      <RulesLine a={a} />
      {plan.note && <p className="tb-mute tb-note">{plan.note}</p>}
      <Results a={a} s={s} sp={sp} bought={false} />
      <div className="tb-foot"><button className="b1" onClick={() => { onAdd(acctFromPlan(plan, size, price)); setAdded(true); }}>{added ? '✓ Adicionada — adicionar outra' : 'Adicionar às minhas contas'}</button></div>
    </div>
  );
}

function GoalCard({ perf, setPerf, sp, accounts, sims }: { perf: Perf; setPerf: (p: Partial<Perf>) => void; sp: SimPerf; accounts: PropAcct[]; sims: Record<string, SimResult> }) {
  // referência: as contas que você já tem (ou o simulador padrão)
  const ref = accounts.find((a) => a.stage === 'funded') ?? accounts.find((a) => a.stage !== 'failed') ?? acctFromPlan(FIRM_PLANS[0], 100000);
  const refSim = useMemo(() => sims[ref.id] ?? simulate(ref, sp), [ref, sims, sp]);
  const fundedNow = accounts.filter((a) => a.stage === 'funded');
  const monthNow = fundedNow.reduce((s, a) => s + (sims[a.id]?.monthly ?? 0), 0);
  const per = refSim.monthly;
  const missing = Math.max(0, perf.monthlyGoal - monthNow);
  const need = per > 1 ? Math.ceil(missing / per) : null;
  const buy = need !== null && refSim.pass > 0.01 ? Math.ceil(need / refSim.pass) : null;
  return (
    <div className="tb-card"><h4>Sua meta de lucro <span>por mês</span></h4>
      <label className="tb-goal">Quero ganhar <span>US$ <input type="number" min={0} step={500} value={perf.monthlyGoal} onChange={(e) => setPerf({ monthlyGoal: Math.max(0, Number(e.target.value) || 0) })} /></span> por mês</label>
      <div className="tb-resgrid two">
        <div><small>Hoje (contas financiadas)</small><b className="num">{usd(monthNow)}</b><small>{fundedNow.length} financiada(s) · média por mês</small></div>
        <div><small>Uma {kSize(ref.size)} {ref.firm}</small><b className="num">{usd(per)}</b><small>saque médio por mês depois de financiada</small></div>
      </div>
      {perf.monthlyGoal > 0 && (missing <= 0 ? <p className="tb-ok">Suas contas financiadas já cobrem a meta, na média.</p>
        : need === null ? <p className="tb-alert">Com os números de hoje uma conta financiada não rende na média: nenhuma quantidade de contas chega na meta. Melhore a expectativa primeiro.</p>
          : <div className="tb-goalsay">
            <p>Faltam <b>{usd(missing)}</b> por mês: são <b>{need}</b> conta(s) financiada(s) de {kSize(ref.size)} como a {ref.firm} {ref.plan}.</p>
            {buy !== null && <p>Com {pct(refSim.pass)} de chance de passar, compre cerca de <b>{buy}</b> avaliação(ões){ref.price ? <> = <b>{usd(buy * ref.price)}</b> de investimento</> : null}{refSim.daysToFund ? <>, e elas financiam em ~{tradingToCalendar(refSim.daysToFund)} dias</> : null}.</p>}
          </div>)}
    </div>
  );
}

function AcctCard({ a, raw, sim, sp, live, linkName, onEdit, onStage }: { a: PropAcct; raw: PropAcct; sim?: SimResult; sp: SimPerf; live?: number; linkName?: string; onEdit: () => void; onStage: (s: PropAcct['stage']) => void }) {
  const got = raw.payouts.reduce((s, p) => s + p.amount, 0);
  const roi = raw.price ? ((got - raw.price) / raw.price) * 100 : null;
  const phase = typeof a.stage === 'number' ? a.phases[a.stage] : null;
  const prog = phase ? Math.max(0, Math.min(1, a.progressPct / phase.targetPct)) : null;
  const goalMonths = raw.goal > 0 && sim && sim.monthly > 1 ? Math.max(0, raw.goal - got) / sim.monthly : null;
  return (
    <div className={`tb-card tb-acct ${a.stage === 'failed' ? 'dead' : ''}`}>
      <div className="tb-acchead">
        <div><b>{a.firm}</b><small>{a.plan} · {kSize(a.size)}{linkName ? ` · ligada a ${linkName}` : ''}</small></div>
        <span className={`tb-stage ${a.stage === 'funded' ? 'f' : a.stage === 'failed' ? 'x' : ''}`}>{stageLabel(a)}</span>
        <button className="tb-ghost" onClick={onEdit}>Editar</button>
      </div>
      <div className="tb-money">
        <span>Investido <b className="num">{usd(raw.price)}</b></span>
        <span>Recebido <b className="num pos">{usd(got)}</b></span>
        <span>Resultado <b className={`num ${got - raw.price >= 0 ? 'pos' : 'neg'}`}>{got - raw.price >= 0 ? '+' : '−'}{usd(Math.abs(got - raw.price))}</b>{roi !== null && <em>{roi >= 0 ? '+' : ''}{Math.round(roi)}%</em>}</span>
      </div>
      {phase && prog !== null && <div className="tb-prog"><div className="tb-bar"><i style={{ width: `${prog * 100}%`, background: a.progressPct < 0 ? 'var(--down)' : undefined }} /></div><small>{a.progressPct >= 0 ? '+' : ''}{a.progressPct.toFixed(2).replace('.', ',')}% de {phase.targetPct}%{live !== undefined ? ' · lido do MT5' : ''}</small></div>}
      <RulesLine a={a} />
      {a.stage !== 'failed' && sim && <Results a={a} s={sim} sp={sp} bought />}
      {raw.goal > 0 && <p className="tb-goalline">Meta desta conta: <b>{usd(raw.goal)}</b> · {got >= raw.goal ? <span className="pos">batida ✓</span> : goalMonths !== null ? <>faltam {usd(raw.goal - got)}, ~{goalMonths < 1 ? 'menos de 1 mês' : `${Math.ceil(goalMonths)} mês(es)`} {a.stage === 'funded' ? '' : 'depois de financiada'}</> : 'com os números de hoje não chega'}</p>}
      <div className="tb-stagebtns">
        {typeof a.stage === 'number' && a.stage < a.phases.length - 1 && <button onClick={() => onStage((a.stage as number) + 1)}>Passei a fase {a.stage + 1} ✓</button>}
        {typeof a.stage === 'number' && a.stage === a.phases.length - 1 && <button onClick={() => onStage('funded')}>Fui aprovado ✓</button>}
        {a.stage !== 'failed' && <button className="bad" onClick={() => onStage('failed')}>Reprovei</button>}
        {a.stage === 'failed' && <button onClick={() => onStage(0)}>Comprei de novo (recomeçar)</button>}
      </div>
    </div>
  );
}

function EditDialog({ value, accounts, isNew, onClose, onSave, onDelete }: { value: PropAcct; accounts: BrainAccount[]; isNew: boolean; onClose: () => void; onSave: (a: PropAcct) => void; onDelete: () => void }) {
  const [a, setA] = useState<PropAcct>(value);
  const set = (p: Partial<PropAcct>) => setA({ ...a, ...p });
  const num = (v: string) => Number(v.replace(',', '.')) || 0;
  const [pay, setPay] = useState('');
  const applyPlan = (id: string) => { const p = planById(id); const base = acctFromPlan(p, a.size, p.prices[a.size] ?? a.price); setA({ ...base, id: a.id, stage: a.stage, progressPct: a.progressPct, boughtAt: a.boughtAt, goal: a.goal, payouts: a.payouts, link: a.link, note: a.note }); };
  return (
    <div className="tb-modal" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="tb-dialog wide">
        <header><h3>{isNew ? 'Adicionar conta' : 'Editar conta'}</h3><span className="tb-sp" /><button className="x" onClick={onClose} aria-label="Fechar">✕</button></header>
        <div className="tb-form">
          <label className="w2">Empresa e plano (preenche as regras)<select value={a.planId} onChange={(e) => applyPlan(e.target.value)}>
            {firms.map((f) => <optgroup key={f} label={f}>{FIRM_PLANS.filter((p) => p.firm === f).map((p) => <option key={p.id} value={p.id}>{p.firm} · {p.plan}</option>)}</optgroup>)}
            <option value="custom">Outra empresa (personalizado)</option></select></label>
          <label>Empresa<input value={a.firm} onChange={(e) => set({ firm: e.target.value })} /></label>
          <label>Plano<input value={a.plan} onChange={(e) => set({ plan: e.target.value })} /></label>
          <label>Tamanho (US$)<input type="number" value={a.size} onChange={(e) => set({ size: num(e.target.value) })} /></label>
          <label>Quanto paguei (US$)<input type="number" value={a.price} onChange={(e) => set({ price: num(e.target.value) })} /></label>
          <label>Comprei em<input type="date" value={a.boughtAt} onChange={(e) => set({ boughtAt: e.target.value })} /></label>
          <label>Situação<select value={String(a.stage)} onChange={(e) => set({ stage: e.target.value === 'funded' || e.target.value === 'failed' ? e.target.value : Number(e.target.value) })}>
            {a.phases.map((_, i) => <option key={i} value={i}>{a.phases.length > 1 ? `Fase ${i + 1}` : 'Avaliação'}</option>)}<option value="funded">Financiada</option><option value="failed">Reprovada</option></select></label>
          <label>Lucro atual na fase (%)<input type="number" step={0.1} value={a.progressPct} onChange={(e) => set({ progressPct: num(e.target.value) })} /></label>
          <label>Conta do MT5 (lê o saldo sozinha)<select value={a.link ?? ''} onChange={(e) => set({ link: e.target.value || undefined })}><option value="">Não ligar</option>{accounts.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        </div>
        <div className="tb-q">Fases</div>
        <div className="tb-phases">{a.phases.map((p, i) => (
          <div key={i}><span>{a.phases.length > 1 ? `Fase ${i + 1}` : 'Meta'}</span>
            <label>meta <input type="number" step={0.5} value={p.targetPct} onChange={(e) => set({ phases: a.phases.map((x, j) => (j === i ? { ...x, targetPct: num(e.target.value) } : x)) })} />%</label>
            <label>dias mín. <input type="number" min={0} value={p.minDays} onChange={(e) => set({ phases: a.phases.map((x, j) => (j === i ? { ...x, minDays: num(e.target.value) } : x)) })} /></label>
            {a.phases.length > 1 && <button className="x" onClick={() => set({ phases: a.phases.filter((_, j) => j !== i), stage: typeof a.stage === 'number' ? Math.min(a.stage, a.phases.length - 2) : a.stage })} aria-label="Remover fase">✕</button>}
          </div>))}
          {a.phases.length < 3 && <button className="tb-ghost" onClick={() => set({ phases: [...a.phases, { targetPct: 5, minDays: 0 }] })}>+ fase</button>}
        </div>
        <div className="tb-form">
          <label>Perda diária (%)<input type="number" step={0.5} value={a.dailyPct} onChange={(e) => set({ dailyPct: num(e.target.value) })} /></label>
          <label>Perda máxima (%)<input type="number" step={0.5} value={a.maxPct} onChange={(e) => set({ maxPct: num(e.target.value) })} /></label>
          <label>Tipo da perda máxima<select value={a.ddType} onChange={(e) => set({ ddType: e.target.value as PropAcct['ddType'] })}><option value="static">Fixa (do saldo inicial)</option><option value="trailing">Acompanha o topo</option></select></label>
          <label>Sua parte do lucro (%)<input type="number" value={Math.round(a.split * 100)} onChange={(e) => set({ split: Math.max(0, Math.min(100, num(e.target.value))) / 100 })} /></label>
          <label>Dias até o 1º saque<input type="number" value={a.firstPayoutDays} onChange={(e) => set({ firstPayoutDays: num(e.target.value) })} /></label>
          <label>Teto por saque (US$, opcional)<input type="number" value={a.payoutCap ?? ''} onChange={(e) => set({ payoutCap: num(e.target.value) || undefined })} /></label>
          <label className="chk"><input type="checkbox" checked={a.refund} onChange={(e) => set({ refund: e.target.checked })} />Devolve a taxa no 1º saque</label>
          <label>Quero tirar desta conta (US$)<input type="number" step={500} value={a.goal || ''} placeholder="sua meta" onChange={(e) => set({ goal: num(e.target.value) })} /></label>
        </div>
        <div className="tb-q">Saques recebidos</div>
        <div className="tb-pays">
          {a.payouts.map((p, i) => <span key={i}>{p.at.split('-').reverse().join('/')} · <b>{usd(p.amount, 2)}</b><button className="x" onClick={() => set({ payouts: a.payouts.filter((_, j) => j !== i) })} aria-label="Remover saque">✕</button></span>)}
          <form className="tb-add" onSubmit={(e) => { e.preventDefault(); const v = num(pay); if (v > 0) set({ payouts: [...a.payouts, { at: new Date().toLocaleDateString('sv-SE'), amount: v }], stage: 'funded' }); setPay(''); }}>
            <input value={pay} onChange={(e) => setPay(e.target.value)} placeholder="Valor do saque (US$)" inputMode="decimal" /><button className="b2">Registrar saque</button>
          </form>
        </div>
        <div className="tb-foot">{!isNew && <button className="b2 danger" onClick={() => { if (window.confirm('Remover esta conta do Trade Brain?')) onDelete(); }}>Remover conta</button>}<button className="b1" onClick={() => onSave(a)}>Salvar</button></div>
      </div>
    </div>
  );
}
