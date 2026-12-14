import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

/** Tamanho de cada coluna e linha da grade de gráficos (frações). Guardado por layout e formato da grade. */
export interface GridSizes { cols: number[]; rows: number[] }

const KEY = 'apex:grid-sizes:v1';
const MIN = 0.12; // nenhum gráfico fica menor que 12% da tela

const equal = (n: number) => Array.from({ length: n }, () => 1 / n);
const normalize = (list: unknown, n: number): number[] => {
  if (!Array.isArray(list) || list.length !== n || !list.every((v) => typeof v === 'number' && v > 0)) return equal(n);
  const total = list.reduce((a: number, b: number) => a + b, 0);
  return list.map((v: number) => v / total);
};

export function loadGridSizes(key: string, cols: number, rows: number): GridSizes {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Partial<GridSizes>>;
    const saved = all[key];
    return { cols: normalize(saved?.cols, cols), rows: normalize(saved?.rows, rows) };
  } catch { return { cols: equal(cols), rows: equal(rows) }; }
}
function saveGridSizes(key: string, sizes: GridSizes) {
  try {
    const all = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, GridSizes>;
    all[key] = sizes;
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch { /* sem armazenamento */ }
}

export const gridTemplate = (sizes: number[]) => sizes.map((f) => `minmax(0, ${f.toFixed(4)}fr)`).join(' ');

interface Props {
  grid: HTMLDivElement | null;
  sizes: GridSizes;
  onSizes: (sizes: GridSizes) => void;
  storageKey: string;
}

/** Divisórias arrastáveis entre os gráficos (como no TradingView): arraste para um gráfico ficar maior que o outro.
 *  Duplo clique volta a dividir igual. */
export default function GridSplitters({ grid, sizes, onSizes, storageKey }: Props) {
  const [gap, setGap] = useState(8);
  const [dragging, setDragging] = useState<string | null>(null);
  const latest = useRef(sizes);
  latest.current = sizes;
  useEffect(() => {
    if (!grid) return;
    const read = () => setGap(parseFloat(getComputedStyle(grid).columnGap) || 0);
    read();
    const observer = new ResizeObserver(read);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [grid]);

  const start = (axis: 'cols' | 'rows', index: number) => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!grid || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    setDragging(`${axis}${index}`);
    let frame = 0;
    let pending: GridSizes | null = null;
    const move = (e: PointerEvent) => {
      const rect = grid.getBoundingClientRect();
      const list = latest.current[axis];
      const span = (axis === 'cols' ? rect.width : rect.height) - gap * (list.length - 1);
      if (span <= 0) return;
      const pos = (axis === 'cols' ? e.clientX - rect.left : e.clientY - rect.top) - gap * (index + 0.5);
      const before = list.slice(0, index).reduce((a, b) => a + b, 0);
      const pair = list[index] + list[index + 1];
      const first = Math.min(pair - MIN, Math.max(MIN, pos / span - before));
      const next = list.slice();
      next[index] = first;
      next[index + 1] = pair - first;
      pending = { ...latest.current, [axis]: next };
      // No máximo um redimensionamento por quadro da tela (os gráficos se redesenham junto).
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (pending) onSizes(pending); });
    };
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      cancelAnimationFrame(frame);
      const final = pending ?? latest.current;
      onSizes(final);
      saveGridSizes(storageKey, final);
      setDragging(null);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  };
  const reset = (axis: 'cols' | 'rows') => () => {
    const next = { ...latest.current, [axis]: equal(latest.current[axis].length) };
    onSizes(next);
    saveGridSizes(storageKey, next);
  };

  const handles: JSX.Element[] = [];
  for (const axis of ['cols', 'rows'] as const) {
    const list = sizes[axis];
    let acc = 0;
    for (let i = 0; i < list.length - 1; i += 1) {
      acc += list[i];
      const offset = `calc((100% - ${gap * (list.length - 1)}px) * ${acc.toFixed(4)} + ${gap * i + gap / 2}px)`;
      const id = `${axis}${i}`;
      handles.push(
        <div key={id} role="separator" aria-orientation={axis === 'cols' ? 'vertical' : 'horizontal'}
          className={`grid-split ${axis === 'cols' ? 'v' : 'h'} ${dragging === id ? 'on' : ''}`}
          style={axis === 'cols' ? { left: offset } : { top: offset }}
          title="Arraste para mudar o tamanho dos gráficos (duplo clique: tamanhos iguais)"
          onPointerDown={start(axis, i)} onDoubleClick={reset(axis)} />,
      );
    }
  }
  return <>{handles}</>;
}
