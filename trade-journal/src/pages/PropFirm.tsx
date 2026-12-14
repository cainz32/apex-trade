import { useState } from 'react';
import { useData, type MoneyMove } from '../lib/store';
import { fmtMoney, fmtPct } from '../lib/stats';
import Accounts from './Accounts';
import Money from './Money';

const SPEND: MoneyMove['kind'][] = ['Custo de avaliação', 'Reset', 'Taxa/assinatura'];

/** Prop firm: contas, quanto as mesas já pagaram contra quanto você gastou, e os lançamentos. */
export default function PropFirm({ initial = 'contas' }: { initial?: 'contas' | 'pago' | 'dinheiro' }) {
  const [tab, setTab] = useState(initial);
  return (
    <div className="page">
      <div className="pg-head"><div><h1>Prop firm</h1><small>Contas, regras das mesas e quanto elas já te pagaram</small></div>
        <div className="pillbar">{([['contas', 'Contas'], ['pago', 'Pago × gasto'], ['dinheiro', 'Saques e custos']] as const).map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div></div>
      {tab === 'contas' && <Accounts />}
      {tab === 'pago' && <Paid onGo={() => setTab('dinheiro')} />}
      {tab === 'dinheiro' && <Money />}
    </div>
  );
}

function Paid({ onGo }: { onGo: () => void }) {
  const d = useData(); const cur = d.settings.currency;
  const firmOf = (m: MoneyMove) => m.firmId ?? d.accounts.find((a) => a.id === m.accountId)?.firmId ?? '';
  // custo das contas sem lançamento de avaliação entra como gasto (na data de início)
  const implicit: MoneyMove[] = d.accounts.filter((a) => a.cost > 0 && !d.money.some((m) => m.accountId === a.id && m.kind === 'Custo de avaliação')).map((a) => ({ id: a.id, date: a.startDate, kind: 'Custo de avaliação', amount: a.cost, accountId: a.id, firmId: a.firmId }));
  const moves = [...d.money, ...implicit].filter((m) => m.kind === 'Saque recebido' || SPEND.includes(m.kind)).sort((a, b) => a.date.localeCompare(b.date));
  const got = moves.filter((m) => m.kind === 'Saque recebido').reduce((s, m) => s + m.amount, 0);
  const spent = moves.filter((m) => SPEND.includes(m.kind)).reduce((s, m) => s + m.amount, 0);
  const netV = got - spent;
  let g = 0, sp = 0; const pts = moves.map((m) => { if (m.kind === 'Saque recebido') g += m.amount; else sp += m.amount; return { date: m.date, g, sp }; });
  const W = 1000, H = 200, mx = Math.max(1, g, sp);
  const line = (k: 'g' | 'sp') => pts.map((p, i) => `${((i + 1) / pts.length) * W},${H - 6 - (p[k] / mx) * (H - 12)}`).join(' ');
  const firms = d.firms.map((f) => { const l = moves.filter((m) => firmOf(m) === f.id); return { f, accs: d.accounts.filter((a) => a.firmId === f.id).length, got: l.filter((m) => m.kind === 'Saque recebido').reduce((s, m) => s + m.amount, 0), spent: l.filter((m) => SPEND.includes(m.kind)).reduce((s, m) => s + m.amount, 0), pays: l.filter((m) => m.kind === 'Saque recebido').length }; }).filter((x) => x.got || x.spent).sort((a, b) => (b.got - b.spent) - (a.got - a.spent));
  if (!moves.length) return <div className="empty-hero"><b>Nada lançado ainda</b><small>Cadastre o custo das contas (Contas) e cada saque recebido (Saques e custos) para ver se as mesas estão te pagando.</small><button className="ghost" onClick={onGo}>Lançar saque ou custo</button></div>;
  return <>
    <div className="tile paid">
      <div className="tl-h"><small>PAGO × GASTO</small><span className="mini">inclui o custo das avaliações</span></div>
      <b className={`tl-big ${netV >= 0 ? 'pos' : 'neg'}`}>{fmtMoney(netV, cur, true)}</b>
      <div className="paid-bar"><i style={{ width: `${(got / Math.max(1, got + spent)) * 100}%` }} /></div>
      <div className="paid-l"><span>Recebido {fmtMoney(got, cur)}</span><span>Gasto {fmtMoney(spent, cur)}</span></div>
      {spent > 0 && <small className="muted">Retorno sobre o gasto: {fmtPct(netV / spent)}</small>}
    </div>
    <div className="tile"><div className="tl-h"><small>DINHEIRO AO LONGO DO TEMPO</small><span className="legend"><i className="lg-p" /> Recebido <i className="lg-s" /> Gasto</span></div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ width: '100%', height: H }}><polyline points={`0,${H - 6} ${line('sp')}`} fill="none" stroke="var(--mu)" strokeWidth="2" strokeDasharray="6 5" vectorEffect="non-scaling-stroke" /><polyline points={`0,${H - 6} ${line('g')}`} fill="none" stroke="var(--pos)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" /></svg>
      <div className="paid-l"><span>{new Date(`${moves[0].date}T12:00`).toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' })}</span><span>{new Date(`${moves[moves.length - 1].date}T12:00`).toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' })}</span></div></div>
    <small className="sec-h">POR EMPRESA</small>
    <div className="firm-grid">{firms.map(({ f, accs, got: fg, spent: fs, pays }) => { const m = Math.max(1, fg, fs); return (
      <div key={f.id} className="tile firm">
        <div className="tl-h"><span className="firm-n"><i className="logo sm">{f.name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()}</i><span><b>{f.name}</b><small>{accs} conta{accs === 1 ? '' : 's'}</small></span></span><b className={fg - fs >= 0 ? 'pos' : 'neg'}>{fmtMoney(fg - fs, cur, true)}</b></div>
        <div className="avg-bars"><div><span>Recebido</span><i><em className="p" style={{ width: `${(fg / m) * 100}%` }} /></i><b>{fmtMoney(fg, cur)}</b></div><div><span>Gasto</span><i><em className="g" style={{ width: `${(fs / m) * 100}%` }} /></i><b>{fmtMoney(fs, cur)}</b></div></div>
        <small className="muted">{pays ? `${pays} saque${pays === 1 ? '' : 's'} · ${fmtMoney(fs / pays, cur)} gasto por saque` : 'Nenhum saque ainda'}</small>
      </div>); })}</div>
  </>;
}
