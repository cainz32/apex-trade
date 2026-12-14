import { useState } from 'react';
import { EyeOff, Pencil, Plus } from 'lucide-react';
import { PLATFORMS, type FirmType } from '../lib/catalog';
import { remove, removeAccount, unhideApex, uid, upsert, useData, type Account, type Firm, type Phase } from '../lib/store';
import { accountState, fmtMoney, fmtPct } from '../lib/stats';
import { Card, Chips, Field, Modal } from '../components/ui';
import { syncApex } from '../lib/importers';

const PHASES: Phase[] = ['Avaliação F1', 'Avaliação F2', 'Avaliação F3', 'Financiada', 'Real', 'Demo', 'Reprovada'];
const FIRM_TYPES: FirmType[] = ['Mesa Forex', 'Mesa Futuros', 'Corretora', 'Cripto', 'Banco/Investimentos'];
const phaseColor = (p: Phase) => (p === 'Financiada' ? 'green' : p === 'Real' ? 'blue' : p === 'Reprovada' ? 'red' : p === 'Demo' ? 'gray' : 'gold');

export default function Accounts() {
  const d = useData(); const cur = d.settings.currency;
  const [acc, setAcc] = useState<Account | null>(null);
  const [firm, setFirm] = useState<Firm | null>(null);
  const [typeFilter, setTypeFilter] = useState<string[]>([]);
  const newAcc = (): Account => ({ id: uid(), name: '', firmId: '', platform: 'MT5', phase: 'Avaliação F1', status: 'Ativa', size: 0, startBalance: 0, currency: 'USD', cost: 0, dailyLoss: 0, maxLoss: 0, target: 0, profitSplit: 80, startDate: new Date().toISOString().slice(0, 10) });
  const money = d.money;
  const firmStats = (f: Firm) => {
    const accs = d.accounts.filter((a) => a.firmId === f.id);
    const paid = money.filter((m) => (m.firmId === f.id || accs.some((a) => a.id === m.accountId)) && m.kind !== 'Saque recebido' && m.kind !== 'Depósito' && m.kind !== 'Retirada').reduce((s, m) => s + m.amount, 0) + accs.reduce((s, a) => s + (money.some((m) => m.accountId === a.id && m.kind === 'Custo de avaliação') ? 0 : a.cost), 0);
    const got = money.filter((m) => (m.firmId === f.id || accs.some((a) => a.id === m.accountId)) && m.kind === 'Saque recebido').reduce((s, m) => s + m.amount, 0);
    return { accs, paid, got };
  };
  const firms = d.firms.filter((f) => !typeFilter.length || typeFilter.includes(f.type));
  const used = firms.filter((f) => d.accounts.some((a) => a.firmId === f.id));
  return (
    <div className="page">
      <div className="filters"><Chips multi options={FIRM_TYPES} value={typeFilter} onChange={setTypeFilter} /><span className="sp" />
        <button className="ghost" onClick={() => setFirm({ id: uid(), name: '', type: 'Mesa Forex', platforms: ['MT5'] })}><Plus size={15} /> Empresa</button>
        <button className="primary" onClick={() => setAcc(newAcc())}><Plus size={15} /> Nova conta</button></div>
      <div className="acc-grid">
        {d.accounts.filter((a) => !typeFilter.length || typeFilter.includes(d.firms.find((f) => f.id === a.firmId)?.type ?? '')).map((a) => {
          const st = accountState(a, d.trades); const f = d.firms.find((x) => x.id === a.firmId);
          return (
            <div key={a.id} className="acc-card" onClick={() => setAcc(a)}>
              <div className="acc-head"><div className="logo">{(f?.name ?? a.name).split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()}</div><div><b>{a.name}</b><small>{f?.name ?? 'Sem empresa'} · {a.platform}</small></div><span className={`tag ${phaseColor(a.phase)}`}>{a.phase}</span></div>
              <div className="acc-nums"><div><small>Saldo</small><b>{fmtMoney(st.balance, a.currency)}</b></div><div><small>Resultado</small><b className={st.total >= 0 ? 'pos' : 'neg'}>{fmtMoney(st.total, a.currency, true)}</b></div><div><small>Hoje</small><b className={st.todayNet >= 0 ? 'pos' : 'neg'}>{fmtMoney(st.todayNet, a.currency, true)}</b></div><div><small>Trades</small><b>{st.trades}</b></div></div>
              {st.targetPct !== null && <div className="prog"><span>Meta {fmtMoney(a.target, a.currency)}</span><i><b style={{ width: `${Math.min(100, st.targetPct * 100)}%` }} /></i><em>{fmtPct(st.targetPct)}</em></div>}
              {st.lossUsed !== null && <div className="prog bad"><span>Perda máxima {fmtMoney(a.maxLoss, a.currency)}</span><i><b style={{ width: `${Math.min(100, st.lossUsed * 100)}%` }} /></i><em>{fmtPct(st.lossUsed)}</em></div>}
              {st.dayUsed !== null && <div className="prog bad"><span>Perda do dia {fmtMoney(a.dailyLoss, a.currency)}</span><i><b style={{ width: `${Math.min(100, st.dayUsed * 100)}%` }} /></i><em>{fmtPct(st.dayUsed)}</em></div>}
            </div>
          );
        })}
        {!d.accounts.length && <div className="empty big">Cadastre sua primeira conta: escolha a empresa (a lista já vem pronta), a fase e as regras. Ou importe do Apex, que cria as contas sozinho.</div>}
      </div>
      {d.hiddenApex.length > 0 && <Card title="Contas do Apex escondidas" extra={<span className="muted"><EyeOff size={13} /> não entram no diário</span>}>
        <p className="muted">Contas que o Apex usa só para o gráfico (Alpha/ACG, OANDA) ou que você apagou. Elas não voltam sozinhas. Se essa conta passar a ser de operação (por exemplo, uma avaliação), traga de volta.</p>
        <table className="tbl"><tbody>{d.hiddenApex.map((x) => <tr key={x}><td><b>{x}</b></td><td style={{ textAlign: 'right' }}><button className="ghost" onClick={() => { unhideApex(x); void syncApex(365); }}>Trazer de volta</button></td></tr>)}</tbody></table>
      </Card>}
      <Card title="Empresas" extra={<span className="muted">{used.length} com contas · {d.firms.length} na lista</span>}>
        <table className="tbl"><thead><tr><th>Empresa</th><th>Tipo</th><th>Plataformas</th><th>Contas</th><th>Pago</th><th>Recebido</th><th>Saldo com a empresa</th><th /></tr></thead>
          <tbody>{[...used, ...firms.filter((f) => !used.includes(f))].map((f) => { const s = firmStats(f); return (
            <tr key={f.id} className={s.accs.length ? '' : 'dim'}><td><b>{f.name}</b></td><td>{f.type}</td><td className="muted">{f.platforms.join(', ')}</td><td>{s.accs.length}</td><td>{s.paid ? fmtMoney(s.paid, cur) : '—'}</td><td>{s.got ? fmtMoney(s.got, cur) : '—'}</td>
              <td className={s.got - s.paid >= 0 ? 'pos' : 'neg'}>{s.paid || s.got ? <b>{fmtMoney(s.got - s.paid, cur, true)}</b> : '—'}</td><td><button className="icon" onClick={(e) => { e.stopPropagation(); setFirm(f); }} aria-label="Editar"><Pencil size={14} /></button></td></tr>); })}</tbody></table>
      </Card>
      {acc && <AccountForm value={acc} onClose={() => setAcc(null)} />}
      {firm && <FirmForm value={firm} onClose={() => setFirm(null)} />}
    </div>
  );
}

function AccountForm({ value, onClose }: { value: Account; onClose: () => void }) {
  const d = useData(); const [a, setA] = useState(value);
  const set = (p: Partial<Account>) => setA((c) => ({ ...c, ...p }));
  const num = (k: keyof Account) => <input value={String(a[k] ?? '')} onChange={(e) => set({ [k]: Number(e.target.value.replace(',', '.')) || 0 } as Partial<Account>)} />;
  const exists = d.accounts.some((x) => x.id === a.id);
  return (
    <Modal title={exists ? 'Editar conta' : 'Nova conta'} onClose={onClose} wide footer={<>{exists && <button className="ghost danger" onClick={() => { if (confirm(a.externalId ? 'Apagar a conta? Ela vem do Apex: some do diário de vez (com as operações puxadas dela) e não volta sozinha. Dá para trazer de volta em Contas › Contas do Apex escondidas.' : 'Apagar a conta? As operações dela ficam sem conta.')) { removeAccount(a.id); onClose(); } }}>Apagar</button>}<span className="sp" /><button className="ghost" onClick={onClose}>Cancelar</button><button className="primary" disabled={!a.name} onClick={() => { upsert('accounts', a); onClose(); }}>Salvar</button></>}>
      <div className="form-grid">
        <Field label="Nome da conta" span={3}><input value={a.name} onChange={(e) => set({ name: e.target.value })} placeholder="Ex.: Funded Hive 50K" autoFocus /></Field>
        <Field label="Empresa" span={3}><select value={a.firmId} onChange={(e) => { const f = d.firms.find((x) => x.id === e.target.value); set({ firmId: e.target.value, platform: f?.platforms[0] ?? a.platform }); }}><option value="">—</option>{['Mesa Forex', 'Mesa Futuros', 'Corretora', 'Cripto', 'Banco/Investimentos'].map((t) => <optgroup key={t} label={t}>{d.firms.filter((f) => f.type === t).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</optgroup>)}</select></Field>
        <Field label="Plataforma" span={2}><select value={a.platform} onChange={(e) => set({ platform: e.target.value })}>{PLATFORMS.map((p) => <option key={p}>{p}</option>)}</select></Field>
        <Field label="Fase" span={2}><select value={a.phase} onChange={(e) => set({ phase: e.target.value as Phase })}>{PHASES.map((p) => <option key={p}>{p}</option>)}</select></Field>
        <Field label="Situação" span={2}><select value={a.status} onChange={(e) => set({ status: e.target.value as Account['status'] })}>{['Ativa', 'Pausada', 'Encerrada'].map((p) => <option key={p}>{p}</option>)}</select></Field>
        <Field label="Tamanho da conta">{num('size')}</Field>
        <Field label="Saldo inicial">{num('startBalance')}</Field>
        <Field label="Moeda"><select value={a.currency} onChange={(e) => set({ currency: e.target.value })}>{['USD', 'EUR', 'GBP', 'BRL'].map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Custo da avaliação">{num('cost')}</Field>
        <Field label="Divisão de lucro (%)">{num('profitSplit')}</Field>
        <Field label="Início"><input type="date" value={a.startDate} onChange={(e) => set({ startDate: e.target.value })} /></Field>
        <Field label="Meta de lucro" span={2}>{num('target')}</Field>
        <Field label="Perda máxima do dia" span={2}>{num('dailyLoss')}</Field>
        <Field label="Perda máxima total" span={2}>{num('maxLoss')}</Field>
        <Field label="Regra de consistência (%)" span={2} hint="Máx. do lucro num dia só (ex.: 40). Vazio = sem regra."><input value={a.consistency ?? ''} onChange={(e) => set({ consistency: Number(e.target.value) || undefined })} /></Field>
        <Field label="Ligação com o Apex" span={6} hint="Preenchido sozinho quando a conta vem do Apex (empresa e final do número da conta)."><input value={a.externalId ?? ''} onChange={(e) => set({ externalId: e.target.value || undefined })} /></Field>
        <Field label="Notas" span={6}><textarea rows={2} value={a.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function FirmForm({ value, onClose }: { value: Firm; onClose: () => void }) {
  const d = useData(); const [f, setF] = useState(value); const exists = d.firms.some((x) => x.id === f.id);
  return (
    <Modal title={exists ? 'Editar empresa' : 'Nova empresa'} onClose={onClose} footer={<>{exists && <button className="ghost danger" onClick={() => { remove('firms', f.id); onClose(); }}>Apagar</button>}<span className="sp" /><button className="ghost" onClick={onClose}>Cancelar</button><button className="primary" disabled={!f.name} onClick={() => { upsert('firms', f); onClose(); }}>Salvar</button></>}>
      <div className="form-grid">
        <Field label="Nome" span={4}><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus /></Field>
        <Field label="Tipo" span={2}><select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as FirmType })}>{FIRM_TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
        <Field label="Plataformas" span={6}><Chips multi options={PLATFORMS} value={f.platforms} onChange={(v) => setF({ ...f, platforms: v })} /></Field>
        <Field label="Site" span={6}><input value={f.site ?? ''} onChange={(e) => setF({ ...f, site: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}
