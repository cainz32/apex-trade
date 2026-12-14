import { useEffect, useRef, useState } from 'react';
import SymbolIcon from './SymbolIcon';
import type { DragEvent as ReactDragEvent } from 'react';
import { Plus, Search, X } from 'lucide-react';
import type { CatalogItem } from './SymbolSearch';
import type { WatchQuote } from '../lib/watchlist';

const API = 'http://127.0.0.1:8765';

interface Props {
  connected: boolean;
  catalog: CatalogItem[];
  activeSymbol: string | undefined;
  accountKey: number;
  onPick: (symbol: string) => void;
  onAdd: () => void;
  /** Lista mudou (adição pela busca vem de fora). */
  list: string[];
  onList: (list: string[]) => void;
  /** Nova cara: separa por grupo (Forex, Metais e energia, Índices, Cripto) e mostra o nome do ativo. */
  grouped?: boolean;
}

const GROUPS: [string, string][] = [['forex', 'FOREX'], ['commodities', 'METAIS E ENERGIA'], ['indices', 'ÍNDICES'], ['crypto', 'CRIPTO'], ['stocks', 'AÇÕES'], ['other', 'OUTROS']];

/** Sua lista de ativos: fica salva e vale para qualquer conta (o conector acha o nome do ativo em cada corretora). */
export default function Watchlist({ connected, catalog, activeSymbol, accountKey, onPick, onAdd, list, onList, grouped = false }: Props) {
  const [query, setQuery] = useState('');
  const [quotes, setQuotes] = useState<Record<string, WatchQuote>>({});
  const listRef = useRef(list);
  listRef.current = list;

  useEffect(() => {
    if (!connected || !list.length) { setQuotes({}); return; }
    let cancelled = false; let running = false;
    const load = async () => {
      if (running) return; running = true;
      try {
        const response = await fetch(`${API}/api/mt5/quotes?symbols=${encodeURIComponent(listRef.current.join(','))}`, { signal: AbortSignal.timeout(6000) });
        if (!response.ok || cancelled) return;
        const payload = await response.json() as { quotes: WatchQuote[] };
        const next: Record<string, WatchQuote> = {};
        for (const q of payload.quotes) next[q.symbol] = q;
        setQuotes(next);
      } catch { /* mantém as últimas */ } finally { running = false; }
    };
    void load();
    const timer = window.setInterval(() => void load(), 1500);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [connected, list.join(','), accountKey]);

  const describe = (symbol: string, broker?: string) =>
    catalog.find((c) => c.name === broker)?.description || catalog.find((c) => c.name === symbol)?.description || '';
  const shown = list.filter((s) => `${s} ${describe(s, quotes[s]?.broker_symbol)}`.toLowerCase().includes(query.toLowerCase()));
  const categoryOf = (symbol: string) => {
    const b = quotes[symbol]?.broker_symbol;
    const c = catalog.find((x) => x.name === b)?.category ?? catalog.find((x) => x.name === symbol)?.category ?? (symbol === 'DXY' ? 'indices' : 'other');
    return GROUPS.some(([k]) => k === c) ? c : 'other';
  };
  const sections: { key: string; title: string; items: string[] }[] = grouped
    ? GROUPS.map(([key, title]) => ({ key, title, items: shown.filter((s) => categoryOf(s) === key) })).filter((g) => g.items.length)
    : [{ key: 'all', title: '', items: shown }];

  const remove = (symbol: string) => onList(list.filter((s) => s !== symbol));
  const dragFrom = useRef<string | null>(null);
  const onDrop = (target: string) => (event: ReactDragEvent) => {
    event.preventDefault();
    const from = dragFrom.current; dragFrom.current = null;
    if (!from || from === target) return;
    const next = list.filter((s) => s !== from);
    next.splice(next.indexOf(target), 0, from);
    onList(next);
  };

  return (
    <aside className="b-glass b-watchlist" aria-label="Lista de ativos">
      <div className="b-watch-top">
        <label className="b-search"><Search size={14} /><input placeholder="Filtrar a lista" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <button className="b-icon" title="Adicionar ativo à lista" aria-label="Adicionar ativo" onClick={onAdd}><Plus size={16} /></button>
      </div>
      <div className="b-watch-head"><span>ATIVO</span><span>PREÇO · DIA</span></div>
      <div className="b-watch-items">
        {sections.map((section) => <div key={section.key} className="b-watch-group">
        {section.title && <div className="b-watch-gtitle">{section.title}</div>}
        {section.items.map((symbol) => {
          const q = quotes[symbol];
          const ok = q && q.bid !== undefined;
          const change = ok ? q.change_pct : null;
          const broker = ok && q.broker_symbol && q.broker_symbol !== symbol ? q.broker_symbol : null;
          return (
            <div key={symbol} role="button" tabIndex={0} draggable className={`b-watch-row ${activeSymbol === symbol ? 'selected' : ''}`}
              onClick={() => onPick(symbol)} onKeyDown={(event) => { if (event.key === 'Enter') onPick(symbol); }}
              onDragStart={() => { dragFrom.current = symbol; }} onDragOver={(event) => event.preventDefault()} onDrop={onDrop(symbol)}
              title={broker ? `Nesta conta: ${broker}` : symbol}>
              <SymbolIcon symbol={symbol} size={grouped ? 28 : 20} /><span><strong>{symbol}</strong><small>{grouped ? (describe(symbol, q?.broker_symbol) || broker || ' ') : broker ?? (describe(symbol) || ' ')}</small></span>
              <span className="b-watch-quote">
                <strong>{ok ? q.bid!.toFixed(q.digits ?? 5) : '—'}</strong>
                <small className={change === null || change === undefined ? '' : change >= 0 ? 'pos' : 'neg'}>
                  {!connected ? 'offline' : !q ? '…' : !ok ? 'não existe nesta conta' : change === null || change === undefined ? '' : `${change >= 0 ? '+' : ''}${change.toFixed(2)}%`}
                </small>
              </span>
              <button className="b-watch-del" aria-label={`Tirar ${symbol} da lista`} title="Tirar da lista" onClick={(event) => { event.stopPropagation(); remove(symbol); }}><X size={12} /></button>
            </div>
          );
        })}
        </div>)}
        {!list.length && <p className="b-watch-empty">Lista vazia. Clique em + para adicionar ativos.</p>}
      </div>
      <small className="b-watch-foot">Arraste para reordenar · vale para todas as contas</small>
    </aside>
  );
}

