import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';

export interface Command { id: string; label: string; group: string; hint?: string; keywords?: string; run: () => void }

interface Props {
  commands: Command[];
  /** Ativos do MT5: digitar o nome abre no gráfico ativo. */
  symbols: string[];
  onSymbol: (symbol: string) => void;
  onClose: () => void;
}

const norm = (text: string) => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Ctrl+K: tudo do Apex num lugar só — layouts, boleta, períodos, telas, ativos. Setas + Enter. */
export default function CommandPalette({ commands, symbols, onSymbol, onClose }: Props) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const items = useMemo(() => {
    const q = norm(query.trim());
    const words = q.split(/\s+/).filter(Boolean);
    const match = (c: Command) => { const text = norm(`${c.group} ${c.label} ${c.keywords ?? ''}`); return words.every((w) => text.includes(w)); };
    const found = (q ? commands.filter(match) : commands).slice(0, 60);
    if (q) {
      const up = query.trim().toUpperCase();
      const syms = symbols.filter((s) => s.toUpperCase().includes(up)).sort((a, b) => Number(!a.toUpperCase().startsWith(up)) - Number(!b.toUpperCase().startsWith(up)) || a.length - b.length).slice(0, 8);
      const symCmds: Command[] = syms.map((s) => ({ id: `sym-${s}`, label: s, group: 'Ativo', hint: 'abrir no gráfico', run: () => onSymbol(s) }));
      return [...symCmds, ...found];
    }
    return found;
  }, [query, commands, symbols, onSymbol]);

  useEffect(() => { setIndex(0); }, [query]);
  useEffect(() => { listRef.current?.querySelector('.cp-item.on')?.scrollIntoView({ block: 'nearest' }); }, [index]);

  const run = (c: Command | undefined) => { if (!c) return; onClose(); c.run(); };
  const onKey = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); setIndex((i) => Math.min(items.length - 1, i + 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setIndex((i) => Math.max(0, i - 1)); }
    else if (event.key === 'Enter') { event.preventDefault(); run(items[index]); }
    else if (event.key === 'Escape') { event.preventDefault(); onClose(); }
  };

  let lastGroup = '';
  return (
    <div className="cp-backdrop" onPointerDown={onClose}>
      <div className="cp" role="dialog" aria-label="Comandos" onPointerDown={(event) => event.stopPropagation()}>
        <label className="cp-input"><Search size={16} />
          <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={onKey}
            placeholder="Comando ou ativo… (ex.: foco, boleta, M15, nasdaq)" aria-label="Buscar comando" />
          <kbd>Esc</kbd>
        </label>
        <div className="cp-list" ref={listRef} role="listbox">
          {items.length === 0 && <p className="cp-empty">Nada encontrado.</p>}
          {items.map((c, i) => {
            const head = c.group !== lastGroup ? c.group : null; lastGroup = c.group;
            return (
              <div key={c.id}>
                {head && <div className="cp-group">{head}</div>}
                <button className={`cp-item ${i === index ? 'on' : ''}`} role="option" aria-selected={i === index}
                  onPointerMove={() => setIndex(i)} onClick={() => run(c)}>
                  <span>{c.label}</span>{c.hint && <small>{c.hint}</small>}
                </button>
              </div>
            );
          })}
        </div>
        <footer className="cp-foot"><span>↑↓ escolher</span><span>Enter executar</span><span>Alt+1…9 layouts</span></footer>
      </div>
    </div>
  );
}
