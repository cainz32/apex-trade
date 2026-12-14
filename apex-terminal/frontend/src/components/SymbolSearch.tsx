import { useEffect, useMemo, useRef, useState } from 'react';
import SymbolIcon from './SymbolIcon';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Search, X } from 'lucide-react';

export interface CatalogItem { name: string; description: string; category: string; path: string }

export const CATEGORIES: [string, string][] = [
  ['all', 'Todos'], ['forex', 'Forex'], ['indices', 'Índices'], ['stocks', 'Ações'], ['crypto', 'Cripto'],
  ['commodities', 'Commodities'], ['futures', 'Futuros'], ['funds', 'Fundos'], ['bonds', 'Títulos'], ['options', 'Opções'], ['other', 'Outros'],
];
const LABEL: Record<string, string> = Object.fromEntries(CATEGORIES);

/** Catálogo de demonstração quando o MT5 não está conectado. */
export const DEMO_CATALOG: CatalogItem[] = [
  { name: 'EURUSD', description: 'Euro vs Dólar americano', category: 'forex', path: 'Forex\\Majors' },
  { name: 'GBPUSD', description: 'Libra vs Dólar americano', category: 'forex', path: 'Forex\\Majors' },
  { name: 'USDJPY', description: 'Dólar americano vs Iene', category: 'forex', path: 'Forex\\Majors' },
  { name: 'XAUUSD', description: 'Ouro vs Dólar americano', category: 'commodities', path: 'Metals' },
  { name: 'DXY', description: 'Índice do Dólar (calculado com os pares da corretora)', category: 'indices', path: 'Apex\\Índices' },
  { name: 'US100', description: 'Nasdaq 100', category: 'indices', path: 'Indices' },
  { name: 'US500', description: 'S&P 500', category: 'indices', path: 'Indices' },
  { name: 'BTCUSD', description: 'Bitcoin vs Dólar americano', category: 'crypto', path: 'Crypto' },
  { name: 'ETHUSD', description: 'Ethereum vs Dólar americano', category: 'crypto', path: 'Crypto' },
];

interface Props {
  catalog: CatalogItem[];
  current: string;
  onSelect: (symbol: string) => void;
  onClose: () => void;
  /** Texto já digitado (busca aberta ao digitar com o gráfico na tela, como no TradingView). */
  initialQuery?: string;
}

export default function SymbolSearch({ catalog, current, onSelect, onClose, initialQuery = '' }: Props) {
  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState('all');
  const [cursor, setCursor] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const counts = useMemo(() => {
    const result: Record<string, number> = { all: catalog.length };
    for (const item of catalog) result[item.category] = (result[item.category] ?? 0) + 1;
    return result;
  }, [catalog]);

  const results = useMemo(() => {
    const q = query.trim().toUpperCase();
    const filtered = catalog.filter((item) => (category === 'all' || item.category === category)
      && (!q || item.name.toUpperCase().includes(q) || item.description.toUpperCase().includes(q)));
    // Começa com o texto digitado primeiro, depois o resto.
    if (q) filtered.sort((a, b) => Number(!a.name.toUpperCase().startsWith(q)) - Number(!b.name.toUpperCase().startsWith(q)) || a.name.localeCompare(b.name));
    return filtered.slice(0, 300);
  }, [catalog, query, category]);

  useEffect(() => { setCursor(0); }, [query, category]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${cursor}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  const onKey = (event: ReactKeyboardEvent) => {
    if (event.key === 'Escape') onClose();
    if (event.key === 'ArrowDown') { event.preventDefault(); setCursor((value) => Math.min(results.length - 1, value + 1)); }
    if (event.key === 'ArrowUp') { event.preventDefault(); setCursor((value) => Math.max(0, value - 1)); }
    if (event.key === 'Enter' && results[cursor]) onSelect(results[cursor].name);
  };

  return (
    <div className="modal-backdrop ss-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="ss-dialog" role="dialog" aria-label="Pesquisa de símbolo" onKeyDown={onKey}>
        <header className="ss-head"><h3>Pesquisa de símbolo</h3><button className="b-icon" aria-label="Fechar" onClick={onClose}><X size={18} /></button></header>
        <label className="ss-search"><Search size={16} /><input autoFocus placeholder="Símbolo ou descrição (ex.: EURUSD, ouro, nasdaq)" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <div className="ss-tabs" role="tablist">
          {CATEGORIES.filter(([key]) => key === 'all' || counts[key]).map(([key, label]) => (
            <button key={key} role="tab" aria-selected={category === key} className={category === key ? 'active' : ''} onClick={() => setCategory(key)}>{label}<small>{counts[key] ?? 0}</small></button>
          ))}
        </div>
        <div className="ss-list" ref={listRef}>
          {results.length === 0 && <p className="ss-empty">Nenhum ativo encontrado.</p>}
          {results.map((item, index) => (
            <button key={item.name} data-index={index} className={`ss-row ${index === cursor ? 'cursor' : ''} ${item.name === current ? 'current' : ''}`}
              onMouseEnter={() => setCursor(index)} onClick={() => onSelect(item.name)}>
              <b><SymbolIcon symbol={item.name} size={18} />{item.name}</b>
              <span className="ss-desc">{item.description}</span>
              <span className="ss-cat">{LABEL[item.category] ?? 'Outros'}</span>
              <span className="ss-path">{item.path.split(/[\\/]/).filter(Boolean).slice(-2).join(' › ')}</span>
            </button>
          ))}
        </div>
        <footer className="ss-foot">Categorias montadas pelas pastas do MT5 da sua corretora · ↑ ↓ para navegar, Enter para escolher</footer>
      </section>
    </div>
  );
}
