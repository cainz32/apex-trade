import { ChevronsLeft, Plus, Shield } from 'lucide-react';
import { setSettings, useData, todayKey } from '../lib/store';
import type { Filter } from '../lib/filters';
import { isSimAccount } from '../lib/filters';
import { accountState, dayKey, localDay, fmtMoney, fmtPct, groupBy, net } from '../lib/stats';

const PHASE_DOT: Record<string, string> = { Financiada: 'var(--pos)', Real: 'var(--acc)', Reprovada: 'var(--neg)', Demo: 'var(--mu)' };

/** Coluna da esquerda: a mesa (suas contas) e as proteções do dia. */
export default function Desk({ filter, setFilter, onAccounts, onClose }: { filter: Filter; setFilter: (f: Filter) => void; onAccounts: () => void; onClose: () => void }) {
  const d = useData(); const cur = d.settings.currency;
  const accs = d.accounts.filter((a) => a.status !== 'Encerrada' && (filter.mode === 'sim' ? isSimAccount(d, a.id) : !isSimAccount(d, a.id)));
  const t0 = todayKey();
  const today = d.trades.filter((t) => localDay(t.open) === t0 && (filter.mode === 'sim' ? isSimAccount(d, t.accountId) : !isSimAccount(d, t.accountId)));
  const todayNet = today.reduce((s, t) => s + net(t), 0);
  const { maxTradesDay: mt, maxLossDay: ml } = d.settings;
  return (
    <aside className="desk panel">
      <header className="pn-h"><b>MESA</b><button className="icon xs" onClick={onClose} aria-label="Recolher"><ChevronsLeft size={14} /></button></header>
      <div className="pn-sub"><span>CONTAS</span><span>{accs.length} · abertas</span></div>
      {!accs.length && <p className="pn-empty">Nenhuma conta ainda. <button className="link" onClick={onAccounts}>Abra a carteira</button> para adicionar uma.</p>}
      <div className="dk-list">
        {accs.map((a) => {
          const st = accountState(a, d.trades); const on = filter.account === a.id;
          const mine = d.trades.filter((t) => t.accountId === a.id);
          const best = Math.max(0, ...[...groupBy(mine, (t) => dayKey(t.open)).values()].map((l) => l.reduce((s, t) => s + net(t), 0)));
          const cons = st.total > 0 ? best / st.total : 0;
          const pct = st.targetPct !== null ? Math.min(1, st.targetPct) : st.lossUsed !== null ? Math.min(1, st.lossUsed) : 0;
          return (
            <button key={a.id} className={`dk-acc ${on ? 'on' : ''}`} onClick={() => setFilter({ ...filter, account: on ? '' : a.id })} title={on ? 'Mostrar todas as contas' : 'Ver só esta conta'}>
              <div className="dk-row"><i style={{ background: PHASE_DOT[a.phase] ?? 'var(--gold)' }} /><b>{a.name}</b><span className={st.total >= 0 ? 'pos' : 'neg'}>{fmtMoney(st.total, a.currency, true)}</span></div>
              <div className={`dk-bar ${st.targetPct === null && st.lossUsed !== null ? 'bad' : ''}`}><i style={{ width: `${pct * 100}%` }} /></div>
              <div className="dk-sub"><span>{a.phase.toUpperCase()}</span><span>{a.target > 0 ? (st.total >= a.target ? 'meta batida' : `${fmtMoney(a.target - Math.max(0, st.total), a.currency)} faltam`) : fmtMoney(st.balance, a.currency)}</span></div>
              {a.consistency ? <div className="dk-sub"><span>CONSISTÊNCIA</span><span className={cons * 100 > a.consistency ? 'neg' : ''}>{fmtPct(cons)} de {a.consistency}%</span></div> : null}
            </button>
          );
        })}
      </div>
      <button className="dk-add" onClick={onAccounts}><Plus size={13} /> Adicionar conta</button>
      <div className="sp" />
      <div className="guard">
        <div className="pn-sub"><span><Shield size={11} /> PROTEÇÕES</span><span>{[mt && today.length >= mt, ml && todayNet <= -ml].filter(Boolean).length}/{(mt ? 1 : 0) + (ml ? 1 : 0)}</span></div>
        {mt > 0 && <div className="g-row"><span>Trades hoje</span><b className={today.length >= mt ? 'neg' : ''}>{today.length}/{mt}</b></div>}
        {ml > 0 && <div className="g-row"><span>Perda hoje</span><b className={todayNet <= -ml ? 'neg' : ''}>{fmtMoney(Math.min(0, todayNet), cur)} / {fmtMoney(-ml, cur)}</b></div>}
        {!mt && !ml && <p className="pn-empty">Defina limites em Configurações.</p>}
        <label className="g-sw"><span>{d.settings.lockOnLimit ? 'Ligadas: aviso na tela ao bater o limite' : 'Desligadas: perdas nunca travam o app'}</span><button className={`switch sm ${d.settings.lockOnLimit ? 'on' : ''}`} onClick={() => setSettings({ lockOnLimit: !d.settings.lockOnLimit })}><i /></button></label>
      </div>
    </aside>
  );
}
