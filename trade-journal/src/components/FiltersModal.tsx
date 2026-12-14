import { X } from 'lucide-react';
import { useData } from '../lib/store';
import { applyFilter, defaultFilter, PRESETS, type Filter } from '../lib/filters';

/** Filtros: datas, conta, direção, setup e ativos. Valem para todas as telas. */
export default function FiltersModal({ filter, setFilter, onClose }: { filter: Filter; setFilter: (f: Filter) => void; onClose: () => void }) {
  const d = useData();
  const symbols = [...new Set(d.trades.map((t) => t.symbol))].sort();
  const n = applyFilter(d.trades, filter, d).length;
  const tog = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  return (
    <div className="modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet" role="dialog" aria-label="Filtros">
        <i className="grab" />
        <header><div><small>FILTROS</small><h2>Filtre seus números</h2></div><button className="icon" onClick={onClose} aria-label="Fechar"><X size={16} /></button></header>
        <small className="f-l">DATAS</small>
        <div className="pillbar">{PRESETS.map(([k, label]) => <button key={k} className={filter.preset === k ? 'on' : ''} onClick={() => setFilter({ ...filter, preset: k })}>{label}</button>)}</div>
        {filter.preset === 'custom' && <div className="f-dates"><input type="date" value={filter.from ?? ''} onChange={(e) => setFilter({ ...filter, from: e.target.value })} /><span>até</span><input type="date" value={filter.to ?? ''} onChange={(e) => setFilter({ ...filter, to: e.target.value })} /></div>}
        <small className="f-l">CONTA</small>
        <select value={filter.account} onChange={(e) => setFilter({ ...filter, account: e.target.value })}><option value="">Todas as contas</option>{d.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        <small className="f-l">DIREÇÃO</small>
        <div className="pillbar">{([['', 'Compra e venda'], ['Compra', 'Compra'], ['Venda', 'Venda']] as const).map(([k, label]) => <button key={k} className={filter.side === k ? 'on' : ''} onClick={() => setFilter({ ...filter, side: k })}>{label}</button>)}</div>
        <small className="f-l">ESTRATÉGIA</small>
        <div className="pillbar wrap"><button className={!filter.setups.length ? 'on' : ''} onClick={() => setFilter({ ...filter, setups: [] })}>Todas</button>{d.setups.map((s) => <button key={s.id} className={filter.setups.includes(s.name) ? 'on' : ''} onClick={() => setFilter({ ...filter, setups: tog(filter.setups, s.name) })}>{s.name}</button>)}<button className={filter.setups.includes('') ? 'on' : ''} onClick={() => setFilter({ ...filter, setups: tog(filter.setups, '') })}>Sem estratégia</button></div>
        <small className="f-l">ATIVOS <em>toque para filtrar</em></small>
        <div className="pillbar wrap">{symbols.map((s) => <button key={s} className={filter.symbols.includes(s) ? 'on' : ''} onClick={() => setFilter({ ...filter, symbols: tog(filter.symbols, s) })}>{s}</button>)}{!symbols.length && <span className="muted">Nenhum trade ainda.</span>}</div>
        <footer><button className="ghost" onClick={() => setFilter({ ...defaultFilter(), mode: filter.mode })}>Limpar</button><button className="primary grow" onClick={onClose}>Mostrar {n} trade{n === 1 ? '' : 's'}</button></footer>
      </div>
    </div>
  );
}
