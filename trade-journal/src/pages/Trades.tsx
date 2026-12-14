import { useMemo, useState } from 'react';
import { Search, Star } from 'lucide-react';
import type { Trade } from '../lib/store';
import { toggleStar, useData } from '../lib/store';
import { fmtMoney, fmtR, net, rOf, sessionOf, summarize, fmtPct } from '../lib/stats';
import { marketOf } from '../lib/catalog';
import { Card } from '../components/ui';
import TradeForm from '../components/TradeForm';
import TradeView from '../components/TradeView';

export default function Trades({ trades }: { trades: Trade[] }) {
  const d = useData(); const cur = d.settings.currency;
  const [q, setQ] = useState(''); const [res, setRes] = useState<'todos' | 'ganhos' | 'perdas'>('todos'); const [setup, setSetup] = useState(''); const [market, setMarket] = useState('');
  const [sort, setSort] = useState<{ k: string; dir: 1 | -1 }>({ k: 'open', dir: -1 });
  const [edit, setEdit] = useState<Trade | null>(null);
  const [view, setView] = useState<number | null>(null);
  const acc = (id: string) => d.accounts.find((a) => a.id === id)?.name ?? '—';
  const list = useMemo(() => trades.filter((t) => (!q || `${t.symbol} ${t.notes ?? ''} ${t.tags.join(' ')} ${acc(t.accountId)}`.toLowerCase().includes(q.toLowerCase()))
    && (res === 'todos' || (res === 'ganhos' ? net(t) > 0 : net(t) < 0)) && (!setup || t.setup === setup) && (!market || marketOf(t.symbol, d.customAssets) === market))
    .sort((a, b) => { const val = (t: Trade) => (sort.k === 'net' ? net(t) : sort.k === 'r' ? rOf(t) ?? -999 : sort.k === 'symbol' ? t.symbol : t.open); const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * sort.dir; }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [trades, q, res, setup, market, sort, d.accounts]);
  const s = summarize(list);
  const th = (k: string, label: string) => <th className="sortable" onClick={() => setSort((c) => ({ k, dir: c.k === k ? (c.dir === 1 ? -1 : 1) : -1 }))}>{label}{sort.k === k ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}</th>;
  return (
    <>
      <div className="filters">
        <label className="search"><Search size={15} /><input placeholder="Buscar ativo, conta, nota, tag…" value={q} onChange={(e) => setQ(e.target.value)} /></label>
        <div className="seg">{(['todos', 'ganhos', 'perdas'] as const).map((r) => <button key={r} className={res === r ? 'on' : ''} onClick={() => setRes(r)}>{r[0].toUpperCase() + r.slice(1)}</button>)}</div>
        <select value={market} onChange={(e) => setMarket(e.target.value)}><option value="">Todos os mercados</option>{['Forex', 'Metais', 'Energia', 'Índices', 'Futuros', 'Agrícolas', 'Cripto', 'Ações', 'Outros'].map((m) => <option key={m}>{m}</option>)}</select>
        <select value={setup} onChange={(e) => setSetup(e.target.value)}><option value="">Todos os setups</option>{d.setups.map((x) => <option key={x.id}>{x.name}</option>)}</select>
        <span className="sp" /><span className="muted">{s.count} trades · {fmtPct(s.winRate)} · <b className={s.net >= 0 ? 'pos' : 'neg'}>{fmtMoney(s.net, cur, true)}</b></span>
      </div>
      <Card>
        <table className="tbl">
          <thead><tr><th />{th('open', 'Data')}<th>Conta</th>{th('symbol', 'Ativo')}<th>Mercado</th><th>Lado</th><th>Lote</th><th>Entrada</th><th>Saída</th><th>Sessão</th><th>Setup</th><th>Erros</th>{th('r', 'R')}{th('net', 'Resultado')}</tr></thead>
          <tbody>{list.map((t) => (
            <tr key={t.id} onClick={() => setView(list.indexOf(t))}>
              <td className="star-td"><button className={`star ${t.starred ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); toggleStar(t.id); }} title={t.starred ? 'Tirar da Vitrine' : 'Fixar na Vitrine'} aria-label="Vitrine"><Star size={13} /></button></td>
              <td>{new Date(t.open).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td><td>{acc(t.accountId)}</td><td><b>{t.symbol}</b>{t.images.length > 0 && <span className="clip" title="Tem print">📷</span>}</td>
              <td className="muted">{marketOf(t.symbol, d.customAssets)}</td><td><span className={`side ${t.side === 'Compra' ? 'b' : 's'}`}>{t.side}</span></td><td>{t.qty}</td><td>{t.entry ?? '—'}</td><td>{t.exit ?? '—'}</td>
              <td className="muted">{sessionOf(t.open)}</td><td>{t.setup ?? '—'}</td><td>{t.mistakes.map((m) => <span key={m} className="tag bad">{m}</span>)}</td>
              <td>{fmtR(rOf(t))}</td><td className={net(t) >= 0 ? 'pos' : 'neg'}><b>{fmtMoney(net(t), cur, true)}</b></td>
            </tr>))}</tbody>
        </table>
        {!list.length && <div className="empty">Nenhuma operação com esses filtros.</div>}
      </Card>
      {view !== null && <TradeView list={list} start={view} onClose={() => setView(null)} onEdit={(t) => { setView(null); setEdit(t); }} />}
      {edit && <TradeForm trade={edit} onClose={() => setEdit(null)} />}
    </>
  );
}
