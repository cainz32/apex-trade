import { useState } from 'react';
import { Crown, Plus, Search, Star } from 'lucide-react';
import type { Trade } from '../lib/store';
import { toggleStar, useData } from '../lib/store';
import { fmtMoney, fmtR, net, rOf, sessionOf } from '../lib/stats';
import { Modal } from '../components/ui';
import TradeForm from '../components/TradeForm';
import TradeView from '../components/TradeView';

/** Vitrine: seus melhores trades, guardados para voltar e estudar. */
export default function Showcase({ all }: { all: Trade[] }) {
  const d = useData(); const cur = d.settings.currency;
  const [q, setQ] = useState(''); const [setup, setSetup] = useState('');
  const [edit, setEdit] = useState<Trade | null>(null);
  const [view, setView] = useState<number | null>(null);
  const [pick, setPick] = useState(false);
  const starred = all.filter((t) => t.starred);
  const list = starred.filter((t) => (!q || `${t.symbol} ${t.setup ?? ''} ${t.tags.join(' ')} ${t.notes ?? ''}`.toLowerCase().includes(q.toLowerCase())) && (!setup || t.setup === setup)).sort((a, b) => b.open.localeCompare(a.open));
  const acc = (id: string) => d.accounts.find((a) => a.id === id)?.name ?? '';
  return (
    <div className="page">
      <div className="pg-head"><div><h1>Vitrine</h1><small>Seus melhores setups, guardados aqui para voltar.</small></div><span className="sp" /><span className="chip">{starred.length} fixados</span><button className="primary" onClick={() => setPick(true)}><Plus size={15} /> Adicionar trade</button></div>
      <div className="filters">
        <select value={setup} onChange={(e) => setSetup(e.target.value)}><option value="">Todas as estratégias</option>{d.setups.map((s) => <option key={s.id}>{s.name}</option>)}</select>
        <span className="sp" />
        <label className="search"><Search size={15} /><input placeholder="Buscar ativo, setup…" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <span className="muted">{list.length} de {starred.length}</span>
      </div>
      {!starred.length ? (
        <div className="empty-hero"><Crown size={26} /><b>Ainda não há trades na sua Vitrine</b><small>Fixe seus melhores trades com a estrela (no Diário ou aqui) para montar sua galeria.</small><button className="ghost" onClick={() => setPick(true)}><Plus size={14} /> Adicionar um trade</button></div>
      ) : (
        <div className="show-grid">{list.map((t) => (
          <article key={t.id} className="show-card" onClick={() => setView(list.indexOf(t))}>
            <div className="sc-img">{t.images[0] ? <img src={t.images[0]} alt={`${t.symbol} print`} /> : <div className="sc-ph"><b>{t.symbol}</b><span>{fmtR(rOf(t))}</span></div>}
              <button className="star on" onClick={(e) => { e.stopPropagation(); toggleStar(t.id); }} title="Tirar da Vitrine" aria-label="Tirar da Vitrine"><Star size={14} /></button></div>
            <div className="sc-body">
              <div className="sc-top"><b>{t.symbol}</b><span className={`side ${t.side === 'Compra' ? 'b' : 's'}`}>{t.side === 'Compra' ? 'COMPRA' : 'VENDA'}</span><span className="muted">{acc(t.accountId)}</span><span className="sp" /><b className={net(t) >= 0 ? 'pos' : 'neg'}>{fmtMoney(net(t), cur, true)}</b></div>
              <div className="sc-meta"><span>{new Date(t.open).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: '2-digit' })}</span><span>{sessionOf(t.open)}</span>{rOf(t) !== null && <span>{fmtR(rOf(t))}</span>}</div>
              <div className="sc-tags">{t.setup && <span className="tag blue">{t.setup}</span>}{t.tags.map((x) => <span key={x} className="tag">{x}</span>)}</div>
              {t.notes && <p>{t.notes}</p>}
            </div>
          </article>))}</div>
      )}
      {pick && <Modal title="Fixar na Vitrine" onClose={() => setPick(false)} wide>
        <p className="muted">Toque na estrela dos trades que merecem ficar na galeria.</p>
        <table className="tbl"><thead><tr><th /><th>Data</th><th>Ativo</th><th>Lado</th><th>Setup</th><th>R</th><th>Resultado</th></tr></thead>
          <tbody>{[...all].sort((a, b) => net(b) - net(a)).slice(0, 60).map((t) => <tr key={t.id} onClick={() => toggleStar(t.id)}><td className="star-td"><span className={`star ${t.starred ? 'on' : ''}`}><Star size={13} /></span></td><td>{new Date(t.open).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td><td><b>{t.symbol}</b></td><td><span className={`side ${t.side === 'Compra' ? 'b' : 's'}`}>{t.side}</span></td><td>{t.setup ?? '—'}</td><td>{fmtR(rOf(t))}</td><td className={net(t) >= 0 ? 'pos' : 'neg'}><b>{fmtMoney(net(t), cur, true)}</b></td></tr>)}</tbody></table>
        {!all.length && <div className="empty">Nenhum trade registrado ainda.</div>}
      </Modal>}
      {view !== null && <TradeView list={list} start={view} onClose={() => setView(null)} onEdit={(t) => { setView(null); setEdit(t); }} />}
      {edit && <TradeForm trade={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}
