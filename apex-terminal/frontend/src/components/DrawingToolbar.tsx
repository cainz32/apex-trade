import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  AlignJustify, Link2, Link2Off, ArrowBigDown, ArrowBigUp, ArrowDownFromLine, Circle, Crosshair, Dot, Plus, RectangleHorizontal, Target, ArrowRightToLine, ArrowUpFromLine, ArrowUpRight, Brush, Highlighter, Spline, ChevronLeft, ChevronRight, Eye, EyeOff,
  GripVertical, Lock, Magnet, Minus, MousePointer2, MoveDiagonal, MoveUpRight, Rows2, Ruler, Scan, SeparatorVertical, Square, Star, Trash2,
  TrendingUp, Type, Unlock,
} from 'lucide-react';
import { TOOL_GROUPS, toolInfo, type DrawingTool } from '../lib/drawings';
import { POINTERS, savePointer, usePointerStyle, type PointerStyle } from '../lib/pointer';
import { loadDrawSync, saveDrawSync } from '../lib/drawings';

const LASER_ICON = <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 18c3-1 4-6 7-6s3 4 6 3 2-6 3-8" fill="none" stroke="#f23645" strokeWidth="2.4" strokeLinecap="round" /><circle cx="20" cy="7" r="2.4" fill="#f23645" /></svg>;
const POINTER_ICONS: Record<PointerStyle, ReactNode> = { cross: <Crosshair size={17} />, dot: <Dot size={22} />, arrow: <MousePointer2 size={17} />, laser: LASER_ICON };

export const ICONS: Record<DrawingTool, ReactNode> = {
  cursor: <MousePointer2 size={17} />,
  trendline: <TrendingUp size={17} />,
  ray: <MoveUpRight size={17} />,
  extended: <MoveDiagonal size={17} />,
  horizontal: <Minus size={18} />,
  hray: <ArrowRightToLine size={17} />,
  vertical: <SeparatorVertical size={17} />,
  channel: <Rows2 size={17} />,
  fib: <AlignJustify size={17} />,
  rectangle: <Square size={16} />,
  brush: <Brush size={17} />,
  highlighter: <Highlighter size={17} />,
  path: <Spline size={17} />,
  text: <Type size={17} />,
  arrow: <ArrowUpRight size={17} />,
  long: <ArrowUpFromLine size={17} />,
  short: <ArrowDownFromLine size={17} />,
  range: <Scan size={17} />,
  measure: <Ruler size={17} />,
  crossline: <Plus size={18} />,
  zone: <RectangleHorizontal size={17} />,
  ellipse: <Circle size={16} />,
  arrowup: <ArrowBigUp size={17} />,
  arrowdown: <ArrowBigDown size={17} />,
  fibict: <Target size={17} />,
};

/** Atalhos de desenho (como no TradingView). */
const HOTKEYS: Record<string, DrawingTool> = { KeyT: 'trendline', KeyH: 'horizontal', KeyJ: 'hray', KeyV: 'vertical', KeyF: 'fib', KeyC: 'crossline', KeyZ: 'zone' };

interface Props {
  tool: DrawingTool;
  onTool: (tool: DrawingTool) => void;
  magnet: boolean;
  lockAll: boolean;
  hideAll: boolean;
  onToggle: (key: 'magnet' | 'lockAll' | 'hideAll') => void;
  onClearAll: () => void;
  favorites: DrawingTool[];
  onFavorite: (tool: DrawingTool) => void;
  collapsed: boolean;
  onCollapse: (collapsed: boolean) => void;
}

export default function DrawingToolbar({ tool, onTool, magnet, lockAll, hideAll, onToggle, onClearAll, favorites, onFavorite, collapsed, onCollapse }: Props) {
  const [lastInGroup, setLastInGroup] = useState<Record<string, DrawingTool>>(() => Object.fromEntries(TOOL_GROUPS.map((g) => [g.id, g.tools[0].tool])));
  const [open, setOpen] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const pointer = usePointerStyle();
  const onToolRef = useRef(onTool); onToolRef.current = onTool;
  const [sync, setSync] = useState(loadDrawSync);
  useEffect(() => {
    const on = (event: Event) => setSync((event as CustomEvent<boolean>).detail);
    window.addEventListener('apex:draw-sync', on);
    return () => window.removeEventListener('apex:draw-sync', on);
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const tool = HOTKEYS[event.code];
      if (tool) { event.preventDefault(); onToolRef.current(tool); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const group = TOOL_GROUPS.find((g) => g.tools.some((t) => t.tool === tool));
    if (group) setLastInGroup((current) => (current[group.id] === tool ? current : { ...current, [group.id]: tool }));
  }, [tool]);

  useEffect(() => {
    const close = (event: PointerEvent) => { if (ref.current && !ref.current.contains(event.target as Node)) setOpen(null); };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, []);

  useEffect(() => {
    if (!confirmClear) return;
    const timer = window.setTimeout(() => setConfirmClear(false), 3000);
    return () => window.clearTimeout(timer);
  }, [confirmClear]);

  if (collapsed) {
    return <button className="b-glass dt-expand" onClick={() => onCollapse(false)} title="Mostrar ferramentas de desenho" aria-label="Mostrar ferramentas de desenho"><ChevronRight size={16} /></button>;
  }

  return (
    <nav ref={ref} className="b-glass b-tools dt" aria-label="Ferramentas de desenho">
      {TOOL_GROUPS.map((group) => {
        const current = lastInGroup[group.id] ?? group.tools[0].tool;
        const active = group.tools.some((t) => t.tool === tool);
        const info = toolInfo(current);
        return (
          <div key={group.id} className="dt-group">
            <button className={`dt-main ${active ? 'active' : ''}`} onClick={() => { onTool(current); setOpen(null); }}
              onContextMenu={(event) => { event.preventDefault(); if (current !== 'cursor') onFavorite(current); }}
              title={`${info.label} — ${info.hint}${current !== 'cursor' ? ' (botão direito: favoritar)' : ''}`} aria-label={info.label}>
              {current === 'cursor' ? POINTER_ICONS[pointer] : ICONS[current]}
            </button>
            {(group.tools.length > 1 || group.id === 'cursor') && (
              <button className={`dt-more ${open === group.id ? 'open' : ''}`} onClick={() => setOpen(open === group.id ? null : group.id)} aria-label={`Mais: ${group.label}`}>
                <ChevronRight size={10} />
              </button>
            )}
            {open === group.id && (
              <div className="b-glass dt-flyout" role="menu">
                <div className="b-menu-title">{group.label.toUpperCase()}</div>
                {group.id === 'cursor' && POINTERS.map((item) => (
                  <div key={item.id} className="dt-item">
                    <button role="menuitem" className={tool === 'cursor' && pointer === item.id ? 'selected' : ''} onClick={() => { savePointer(item.id); onTool('cursor'); setOpen(null); }}>
                      {POINTER_ICONS[item.id]}<span><b>{item.label}</b><small>{item.hint}</small></span>
                    </button>
                  </div>
                ))}
                {group.id !== 'cursor' && group.tools.map((item) => (
                  <div key={item.tool} className="dt-item">
                    <button role="menuitem" className={tool === item.tool ? 'selected' : ''} onClick={() => { onTool(item.tool); setOpen(null); }}>
                      {ICONS[item.tool]}<span><b>{item.label}</b><small>{item.hint}</small></span>
                    </button>
                    {item.tool !== 'cursor' && <button className={`dt-star ${favorites.includes(item.tool) ? 'on' : ''}`} onClick={() => onFavorite(item.tool)}
                      title={favorites.includes(item.tool) ? 'Tirar dos favoritos' : 'Adicionar aos favoritos (barra sobre o gráfico)'} aria-label="Favorito"><Star size={14} /></button>}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
      <span className="dt-sep" />
      <button className={`dt-main ${magnet ? 'active' : ''}`} onClick={() => onToggle('magnet')} title="Ímã: prende os pontos na abertura, máxima, mínima ou fechamento do candle" aria-label="Ímã" aria-pressed={magnet}><Magnet size={17} /></button>
      <button className={`dt-main ${sync ? 'active' : ''}`} onClick={() => saveDrawSync(!sync)}
        title={sync ? 'Sincronizar desenhos: LIGADO — o mesmo ativo mostra os desenhos em todos os gráficos e layouts' : 'Sincronizar desenhos: desligado — cada gráfico tem os próprios desenhos'}
        aria-label="Sincronizar desenhos" aria-pressed={sync}>{sync ? <Link2 size={17} /> : <Link2Off size={17} />}</button>
      <button className={`dt-main ${lockAll ? 'active' : ''}`} onClick={() => onToggle('lockAll')} title={lockAll ? 'Destravar todos os desenhos' : 'Travar todos os desenhos'} aria-label="Travar desenhos" aria-pressed={lockAll}>{lockAll ? <Lock size={17} /> : <Unlock size={17} />}</button>
      <button className={`dt-main ${hideAll ? 'active' : ''}`} onClick={() => onToggle('hideAll')} title={hideAll ? 'Mostrar desenhos' : 'Ocultar todos os desenhos'} aria-label="Ocultar desenhos" aria-pressed={hideAll}>{hideAll ? <EyeOff size={17} /> : <Eye size={17} />}</button>
      <button className={`dt-main danger ${confirmClear ? 'armed' : ''}`} onClick={() => { if (confirmClear) { onClearAll(); setConfirmClear(false); } else setConfirmClear(true); }}
        title={confirmClear ? 'Clique de novo para apagar todos os desenhos (Ctrl+Z desfaz)' : 'Apagar todos os desenhos'} aria-label="Apagar todos os desenhos"><Trash2 size={17} /></button>
      {confirmClear && <span className="dt-confirm">Clique de novo para apagar todos</span>}
      <span className="dt-sep" />
      <button className="dt-main" onClick={() => onCollapse(true)} title="Recolher a barra de ferramentas" aria-label="Recolher a barra de ferramentas"><ChevronLeft size={17} /></button>
    </nav>
  );
}

/** Barra flutuante com as ferramentas favoritas (arrastável pela alça). */
export function FavoritesBar({ favorites, tool, onTool }: { favorites: DrawingTool[]; tool: DrawingTool; onTool: (tool: DrawingTool) => void }) {
  // Posição guardada em fração da janela (0–1) e sempre presa dentro dela: ao trocar de monitor ou
  // redimensionar o Apex a barra não some mais para fora da tela.
  type Frac = { fx: number; fy: number };
  const read = (): Frac => {
    try {
      const raw = JSON.parse(localStorage.getItem('apex:fav-bar-pos') ?? 'null') as Partial<Frac & { x: number; y: number }> | null;
      if (raw && typeof raw.fx === 'number' && typeof raw.fy === 'number') return { fx: raw.fx, fy: raw.fy };
      if (raw && typeof raw.x === 'number' && typeof raw.y === 'number') return { fx: raw.x / Math.max(1, window.innerWidth), fy: raw.y / Math.max(1, window.innerHeight) };
    } catch { /* sem armazenamento */ }
    return { fx: 0.32, fy: 0.16 };
  };
  const [frac, setFrac] = useState<Frac>(read);
  const [, setViewport] = useState(0);
  const barRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  useEffect(() => {
    const onResize = () => setViewport((v) => v + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const clampPx = (fx: number, fy: number) => {
    const w = barRef.current?.offsetWidth ?? 120; const h = barRef.current?.offsetHeight ?? 40;
    const maxX = Math.max(0, window.innerWidth - w - 4); const maxY = Math.max(0, window.innerHeight - h - 4);
    return { x: Math.min(maxX, Math.max(4, fx * window.innerWidth)), y: Math.min(maxY, Math.max(4, fy * window.innerHeight)) };
  };
  const pos = clampPx(frac.fx, frac.fy);
  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (!drag.current) return;
      setFrac({ fx: (event.clientX - drag.current.dx) / Math.max(1, window.innerWidth), fy: (event.clientY - drag.current.dy) / Math.max(1, window.innerHeight) });
    };
    const up = () => {
      if (!drag.current) return;
      drag.current = null;
      const p = clampPx(frac.fx, frac.fy);
      const saved = { fx: p.x / Math.max(1, window.innerWidth), fy: p.y / Math.max(1, window.innerHeight) };
      setFrac(saved);
      try { localStorage.setItem('apex:fav-bar-pos', JSON.stringify(saved)); } catch { /* sem armazenamento */ }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frac]);
  if (!favorites.length) return null;
  return (
    <div ref={barRef} className="b-glass dt-favs" style={{ left: pos.x, top: pos.y }} role="toolbar" aria-label="Ferramentas favoritas">
      <span className="dt-grip" onPointerDown={(event) => { drag.current = { dx: event.clientX - pos.x, dy: event.clientY - pos.y }; }}
        onDoubleClick={() => { const d = { fx: 0.32, fy: 0.16 }; setFrac(d); try { localStorage.setItem('apex:fav-bar-pos', JSON.stringify(d)); } catch { /* sem armazenamento */ } }}
        title="Arrastar (duplo clique: volta ao lugar padrão)"><GripVertical size={14} /></span>
      {favorites.map((item) => (
        <button key={item} className={`dt-main ${tool === item ? 'active' : ''}`} onClick={() => onTool(item)} title={toolInfo(item).label} aria-label={toolInfo(item).label}>{ICONS[item]}</button>
      ))}
    </div>
  );
}
