import { useState } from 'react';
import { Plus } from 'lucide-react';
import { remove, uid, upsert, useData, type Investment, type MoneyMove } from '../lib/store';
import { fmtMoney, fmtPct, groupBy } from '../lib/stats';
import { Columns } from '../components/charts';
import { Card, Field, Kpi, Modal } from '../components/ui';

const KINDS: MoneyMove['kind'][] = ['Saque recebido', 'Custo de avaliação', 'Reset', 'Taxa/assinatura', 'Depósito', 'Retirada'];
const signOf = (m: MoneyMove) => (m.kind === 'Saque recebido' ? 1 : m.kind === 'Depósito' || m.kind === 'Retirada' ? 0 : -1);

export default function Money() {
  const d = useData(); const cur = d.settings.currency;
  const [mv, setMv] = useState<MoneyMove | null>(null);
  const [inv, setInv] = useState<Investment | null>(null);
  const got = d.money.filter((m) => m.kind === 'Saque recebido').reduce((s, m) => s + m.amount, 0);
  const paid = d.money.filter((m) => signOf(m) < 0).reduce((s, m) => s + m.amount, 0);
  const months = [...groupBy(d.money.filter((m) => signOf(m) !== 0), (m) => m.date.slice(0, 7)).entries()].sort().slice(-12).map(([k, l]) => ({ key: `${k.slice(5)}/${k.slice(2, 4)}`, net: l.reduce((s, m) => s + signOf(m) * m.amount, 0) }));
  const invTot = d.investments.reduce((s, i) => s + i.current, 0); const invIn = d.investments.reduce((s, i) => s + i.invested, 0);
  const name = (m: MoneyMove) => d.accounts.find((a) => a.id === m.accountId)?.name ?? d.firms.find((f) => f.id === m.firmId)?.name ?? '—';
  return (
    <div className="page">
      <div className="kpis">
        <Kpi label="Saques recebidos" value={fmtMoney(got, cur)} tone="pos" />
        <Kpi label="Gasto com mesas" value={fmtMoney(paid, cur)} tone="neg" sub="avaliações, resets e taxas" />
        <Kpi label="Saldo com as mesas" value={fmtMoney(got - paid, cur, true)} tone={got - paid >= 0 ? 'pos' : 'neg'} sub={paid ? `retorno de ${fmtPct((got - paid) / paid)} sobre o gasto` : ''} />
        <Kpi label="Investimentos" value={fmtMoney(invTot, 'BRL')} sub={`aportado ${fmtMoney(invIn, 'BRL')}`} />
        <Kpi label="Rendimento" value={fmtMoney(invTot - invIn, 'BRL', true)} tone={invTot - invIn >= 0 ? 'pos' : 'neg'} sub={invIn ? fmtPct((invTot - invIn) / invIn) : ''} />
      </div>
      <div className="grid g-2">
        <Card title="Saques e custos" extra={<button className="primary sm" onClick={() => setMv({ id: uid(), date: new Date().toISOString().slice(0, 10), kind: 'Saque recebido', amount: 0 })}><Plus size={14} /> Lançar</button>}>
          <table className="tbl"><thead><tr><th>Data</th><th>Tipo</th><th>Conta/empresa</th><th>Valor</th></tr></thead>
            <tbody>{[...d.money].sort((a, b) => b.date.localeCompare(a.date)).map((m) => <tr key={m.id} onClick={() => setMv(m)}><td>{m.date.split('-').reverse().join('/')}</td><td><span className={`tag ${signOf(m) > 0 ? 'green' : signOf(m) < 0 ? 'red' : 'gray'}`}>{m.kind}</span></td><td>{name(m)}</td><td className={signOf(m) > 0 ? 'pos' : signOf(m) < 0 ? 'neg' : ''}><b>{fmtMoney(signOf(m) * m.amount || m.amount, cur, signOf(m) > 0)}</b></td></tr>)}</tbody></table>
          {!d.money.length && <div className="empty">Lance aqui cada saque e cada avaliação comprada para ver se as mesas estão te dando lucro.</div>}
        </Card>
        <Card title="Saldo com as mesas por mês"><Columns rows={months} cur={cur} height={220} /></Card>
      </div>
      <Card title="Investimentos" extra={<button className="primary sm" onClick={() => setInv({ id: uid(), name: '', kind: 'Renda fixa', invested: 0, current: 0, currency: 'BRL', updated: new Date().toISOString().slice(0, 10) })}><Plus size={14} /> Investimento</button>}>
        <table className="tbl"><thead><tr><th>Nome</th><th>Tipo</th><th>Aportado</th><th>Valor atual</th><th>Rendimento</th><th>%</th><th>Atualizado</th></tr></thead>
          <tbody>{d.investments.map((i) => <tr key={i.id} onClick={() => setInv(i)}><td><b>{i.name}</b></td><td>{i.kind}</td><td>{fmtMoney(i.invested, i.currency)}</td><td>{fmtMoney(i.current, i.currency)}</td><td className={i.current - i.invested >= 0 ? 'pos' : 'neg'}><b>{fmtMoney(i.current - i.invested, i.currency, true)}</b></td><td>{i.invested ? fmtPct((i.current - i.invested) / i.invested) : '—'}</td><td className="muted">{i.updated.split('-').reverse().join('/')}</td></tr>)}</tbody></table>
        {!d.investments.length && <div className="empty">Cadastre seus investimentos (renda fixa, ações, cripto, reserva) e atualize o valor quando quiser.</div>}
      </Card>
      {mv && <Modal title="Saque ou custo" onClose={() => setMv(null)} footer={<>{d.money.some((x) => x.id === mv.id) && <button className="ghost danger" onClick={() => { remove('money', mv.id); setMv(null); }}>Apagar</button>}<span className="sp" /><button className="primary" onClick={() => { upsert('money', mv); setMv(null); }}>Salvar</button></>}>
        <div className="form-grid">
          <Field label="Tipo" span={3}><select value={mv.kind} onChange={(e) => setMv({ ...mv, kind: e.target.value as MoneyMove['kind'] })}>{KINDS.map((k) => <option key={k}>{k}</option>)}</select></Field>
          <Field label="Data" span={3}><input type="date" value={mv.date} onChange={(e) => setMv({ ...mv, date: e.target.value })} /></Field>
          <Field label="Valor" span={2}><input value={mv.amount || ''} onChange={(e) => setMv({ ...mv, amount: Number(e.target.value.replace(',', '.')) || 0 })} autoFocus /></Field>
          <Field label="Conta" span={2}><select value={mv.accountId ?? ''} onChange={(e) => { const a = d.accounts.find((x) => x.id === e.target.value); setMv({ ...mv, accountId: e.target.value || undefined, firmId: a?.firmId ?? mv.firmId }); }}><option value="">—</option>{d.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
          <Field label="Empresa" span={2}><select value={mv.firmId ?? ''} onChange={(e) => setMv({ ...mv, firmId: e.target.value || undefined })}><option value="">—</option>{d.firms.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></Field>
          <Field label="Observação" span={6}><input value={mv.note ?? ''} onChange={(e) => setMv({ ...mv, note: e.target.value })} /></Field>
        </div>
      </Modal>}
      {inv && <Modal title="Investimento" onClose={() => setInv(null)} footer={<>{d.investments.some((x) => x.id === inv.id) && <button className="ghost danger" onClick={() => { remove('investments', inv.id); setInv(null); }}>Apagar</button>}<span className="sp" /><button className="primary" disabled={!inv.name} onClick={() => { upsert('investments', inv); setInv(null); }}>Salvar</button></>}>
        <div className="form-grid">
          <Field label="Nome" span={4}><input value={inv.name} onChange={(e) => setInv({ ...inv, name: e.target.value })} autoFocus /></Field>
          <Field label="Tipo" span={2}><select value={inv.kind} onChange={(e) => setInv({ ...inv, kind: e.target.value as Investment['kind'] })}>{['Renda fixa', 'Ações', 'FIIs', 'Cripto', 'Fundos', 'Reserva', 'Outro'].map((k) => <option key={k}>{k}</option>)}</select></Field>
          <Field label="Aportado" span={2}><input value={inv.invested || ''} onChange={(e) => setInv({ ...inv, invested: Number(e.target.value.replace(',', '.')) || 0 })} /></Field>
          <Field label="Valor atual" span={2}><input value={inv.current || ''} onChange={(e) => setInv({ ...inv, current: Number(e.target.value.replace(',', '.')) || 0, updated: new Date().toISOString().slice(0, 10) })} /></Field>
          <Field label="Moeda" span={2}><select value={inv.currency} onChange={(e) => setInv({ ...inv, currency: e.target.value as 'BRL' | 'USD' })}><option>BRL</option><option>USD</option></select></Field>
        </div>
      </Modal>}
    </div>
  );
}
