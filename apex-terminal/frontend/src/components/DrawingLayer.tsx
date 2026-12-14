import { isValidElement, useCallback, useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, MutableRefObject, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import type { IChartApi, ISeriesApi } from 'lightweight-charts';
import { Copy, Lock, Settings2, Trash2, Type, Unlock, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import DrawingSettings from './DrawingSettings';
import type { Candle } from '../lib/types';
import { logicalX, watchChartView } from '../lib/chartView';
import {
  DASH, FIB_ICT_LEVELS, FREEHAND_KINDS, LABEL_KINDS, PALETTE, kindOfTool, defaultStyle, newDrawingLook, optionsFor, estimatedSpec, loadDrawings, makeId, money, positionMath, requiredPoints, saveDrawings,
  type AnchorPoint, type Drawing, type DrawingKind, type DrawingTool, type PositionSettings, type SymbolSpec, loadPositionRisk, savePositionRisk } from '../lib/drawings';

interface Props {
  chart: IChartApi | null;
  series: ISeriesApi<'Candlestick'> | null;
  wrapper: HTMLDivElement | null;
  bars: MutableRefObject<Candle[]>;
  interval: number;
  precision: number;
  storageKey: string;
  tool: DrawingTool;
  onToolDone: () => void;
  magnet: boolean;
  lockAll: boolean;
  hideAll: boolean;
  clearToken: number;
  /** Pedido de fora (menu do botão direito): criar uma linha horizontal no preço. */
  addRequest?: { price: number; time: number; nonce: number } | null;
  /** Enviar a ordem da ferramenta Long/Short (a mercado ou pendente na entrada). */
  onSendPosition?: (order: { buy: boolean; pending: boolean; entry: number; stop: number; target: number; riskMoney: number; lot: number }) => void;
  formatTime: (time: number) => string;
  symbol: string;
  spec: SymbolSpec | null;
  timeframe: string;
}

type Draft = { kind: DrawingKind; points: AnchorPoint[]; placed: number; extra?: Partial<Drawing> };
type Drag = { id: string; mode: 'move' | 'point'; index: number; start: AnchorPoint; startLogical: number; original: AnchorPoint[]; moved: boolean };
type XY = { x: number; y: number };

// Ultimo grafico tocado: so ele responde a Ctrl+Z / Ctrl+Y.
let activeLayer = '';

/** Fundo dos pontos de arraste (como no TV: bolinha vazada azul). */
const CHART_BG = '#131722';

/** Caminho SVG suave passando pelos pontos (curvas quadráticas pelos pontos médios). */
function smoothPath(P: { x: number; y: number }[]): string {
  if (!P.length) return '';
  if (P.length < 3) return `M${P.map((p) => `${p.x},${p.y}`).join(' L')}`;
  let out = `M${P[0].x},${P[0].y}`;
  for (let i = 1; i < P.length - 1; i += 1) {
    const mx = (P[i].x + P[i + 1].x) / 2; const my = (P[i].y + P[i + 1].y) / 2;
    out += ` Q${P[i].x},${P[i].y} ${mx},${my}`;
  }
  const z = P[P.length - 1];
  return `${out} L${z.x},${z.y}`;
}

export default function DrawingLayer({
  chart, series, wrapper, bars, interval, precision, storageKey, tool, onToolDone, magnet, lockAll, hideAll, clearToken, formatTime, symbol, spec, timeframe, addRequest, onSendPosition,
}: Props) {
  const layerId = useRef(makeId()).current;
  const [drawings, setDrawings] = useState<Drawing[]>(() => loadDrawings(storageKey));
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [measure, setMeasure] = useState<{ a: AnchorPoint; b: AnchorPoint; done: boolean } | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [editing, setEditing] = useState<{ id: string; value: string; isNew: boolean } | null>(null);
  const [posPanel, setPosPanel] = useState<string | null>(null);
  const [settingsFor, setSettingsFor] = useState<string | null>(null);
  const [settingsTab, setSettingsTab] = useState<'text' | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [toolbarPop, setToolbarPop] = useState<'color' | 'width' | 'dash' | null>(null);
  const boxes = useRef<Record<string, { minX: number; minY: number; maxX: number; maxY: number }>>({});
  const [, setRevision] = useState(0);
  const past = useRef<Drawing[][]>([]);
  const future = useRef<Drawing[][]>([]);
  const drawingsRef = useRef(drawings);
  drawingsRef.current = drawings;
  const draftRef = useRef<Draft | null>(null);
  draftRef.current = draft;
  const dragRef = useRef<Drag | null>(null);
  const downAt = useRef<XY | null>(null);
  const brushing = useRef(false);
  const keyRef = useRef(storageKey);

  // ---------- coordenadas: tempo <-> indice logico (funciona entre candles, no futuro e em outros periodos) ----------
  const logicalOf = useCallback((time: number): number | null => {
    const list = bars.current;
    const n = list.length;
    if (!n) return null;
    const first = list[0].time;
    const last = list[n - 1].time;
    if (time <= first) return (time - first) / interval;
    if (time >= last) return n - 1 + (time - last) / interval;
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (list[mid].time <= time) lo = mid; else hi = mid;
    }
    const span = list[hi].time - list[lo].time || interval;
    return lo + (time - list[lo].time) / span;
  }, [bars, interval]);

  const timeOf = useCallback((logical: number): number => {
    const list = bars.current;
    const n = list.length;
    if (!n) return 0;
    if (logical <= 0) return list[0].time + logical * interval;
    if (logical >= n - 1) return list[n - 1].time + (logical - (n - 1)) * interval;
    const i = Math.floor(logical);
    return list[i].time + (logical - i) * (list[i + 1].time - list[i].time);
  }, [bars, interval]);

  const offsetX = () => (chart ? chart.priceScale('left').width() : 0);
  const paneW = () => (chart ? chart.timeScale().width() : 0);
  const paneH = () => (chart && wrapper ? wrapper.clientHeight - chart.timeScale().height() : 0);

  const toXY = (p: AnchorPoint): XY | null => {
    if (!chart || !series) return null;
    const logical = logicalOf(p.time);
    if (logical === null) return null;
    const x = logicalX(chart, logical);
    const y = series.priceToCoordinate(p.price);
    if (x === null || y === null) return null;
    return { x: x + offsetX(), y };
  };

  const anchorAt = useCallback((clientX: number, clientY: number, snap = true): AnchorPoint | null => {
    if (!chart || !series || !wrapper || !bars.current.length) return null;
    const rect = wrapper.getBoundingClientRect();
    const x = clientX - rect.left - chart.priceScale('left').width();
    const y = clientY - rect.top;
    const raw = chart.timeScale().coordinateToLogical(x);
    if (raw === null) return null;
    const logical = snap ? Math.round(raw) : raw;
    const rawPrice = series.coordinateToPrice(y);
    if (rawPrice === null || !Number.isFinite(rawPrice)) return null;
    let price: number = rawPrice;
    const bar = bars.current[logical];
    if (magnet && bar && Number.isInteger(logical)) {
      let best: number | null = null;
      for (const value of [bar.open, bar.high, bar.low, bar.close]) {
        const vy = series.priceToCoordinate(value);
        if (vy !== null && Math.abs(vy - y) <= 24 && (best === null || Math.abs(vy - y) < Math.abs((series.priceToCoordinate(best) ?? 0) - y))) best = value;
      }
      if (best !== null) price = best;
    }
    return { time: timeOf(logical), price };
  }, [chart, series, wrapper, bars, magnet, timeOf]);

  // ---------- historico (desfazer / refazer) e gravacao ----------
  const commit = useCallback((next: Drawing[]) => {
    past.current.push(drawingsRef.current);
    if (past.current.length > 100) past.current.shift();
    future.current = [];
    setDrawings(next);
  }, []);
  const undo = useCallback(() => {
    const previous = past.current.pop();
    if (!previous) return;
    future.current.push(drawingsRef.current);
    setDrawings(previous);
    setSelected(null);
  }, []);
  const redo = useCallback(() => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(drawingsRef.current);
    setDrawings(next);
  }, []);

  // Grava e avisa os outros gráficos do mesmo ativo (desenhos sincronizados): eles se atualizam na hora,
  // inclusive enquanto você arrasta. O texto gravado evita o vaivém (um gráfico não regrava o que recebeu).
  const lastJson = useRef<string>('');
  const broadcast = useRef(0);
  useEffect(() => {
    if (keyRef.current !== storageKey) {
      keyRef.current = storageKey;
      past.current = []; future.current = [];
      const loaded = loadDrawings(storageKey);
      lastJson.current = JSON.stringify(loaded);
      setDrawings(loaded);
      setSelected(null); setDraft(null); setMeasure(null);
      return;
    }
    const json = JSON.stringify(drawings);
    if (json === lastJson.current) return;
    lastJson.current = json;
    saveDrawings(storageKey, drawings);
    if (!broadcast.current) broadcast.current = requestAnimationFrame(() => {
      broadcast.current = 0;
      window.dispatchEvent(new CustomEvent('apex:drawings-changed', { detail: { key: keyRef.current, from: layerId } }));
    });
  }, [drawings, storageKey]);
  useEffect(() => {
    const reload = () => {
      const fresh = loadDrawings(keyRef.current);
      const json = JSON.stringify(fresh);
      if (json === lastJson.current) return;
      lastJson.current = json;
      setDrawings(fresh);
    };
    const onLocal = (event: Event) => { const d = (event as CustomEvent<{ key: string; from: string }>).detail; if (d && d.key === keyRef.current && d.from !== layerId) reload(); };
    const onStorage = (event: StorageEvent) => { if (event.key === keyRef.current) reload(); }; // outra janela (Trade Brain)
    window.addEventListener('apex:drawings-changed', onLocal);
    window.addEventListener('storage', onStorage);
    return () => { window.removeEventListener('apex:drawings-changed', onLocal); window.removeEventListener('storage', onStorage); cancelAnimationFrame(broadcast.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const firstClear = useRef(clearToken);
  useEffect(() => {
    if (clearToken === firstClear.current) return;
    firstClear.current = clearToken;
    if (drawingsRef.current.length) commit([]);
    setSelected(null);
  }, [clearToken, commit]);

  useEffect(() => { if (tool === 'cursor') setDraft(null); else { setSelected(null); setMenu(null); } }, [tool]);


  // Redesenha quando o grafico rola, da zoom ou muda a escala de preco.
  useEffect(() => {
    if (!chart || !series) return;
    let last = '';
    return watchChartView(chart, wrapper, () => {
      const range = chart.timeScale().getVisibleLogicalRange();
      const signature = `${range?.from}|${range?.to}|${series.priceToCoordinate(1)}|${series.priceToCoordinate(2)}|${wrapper?.clientWidth}|${wrapper?.clientHeight}|${bars.current.length}`;
      if (signature !== last) { last = signature; setRevision((value) => value + 1); }
    });
  }, [chart, series, wrapper, bars]);

  // ---------- criacao de desenhos ----------
  const finish = useCallback((kind: DrawingKind, points: AnchorPoint[], extra?: Partial<Drawing>) => {
    const drawing: Drawing = { id: makeId(), kind, points, ...newDrawingLook(kind), ...extra };
    commit([...drawingsRef.current, drawing]);
    setSelected(drawing.id);
    setDraft(null);
    onToolDone();
    return drawing;
  }, [commit, onToolDone]);

  const lastAdd = useRef(addRequest?.nonce ?? 0);
  useEffect(() => {
    if (!addRequest || addRequest.nonce === lastAdd.current) return;
    lastAdd.current = addRequest.nonce;
    finish('horizontal', [{ time: addRequest.time, price: addRequest.price }]);
  }, [addRequest, finish]);

  const placePosition = useCallback((kind: 'long' | 'short', a: AnchorPoint) => {
    if (!series || !chart || !wrapper) return;
    const top = series.coordinateToPrice(0);
    const bottom = series.coordinateToPrice(paneH());
    const span = top !== null && bottom !== null ? Math.abs(top - bottom) : Math.abs(a.price) * 0.01;
    const risk = span * 0.07;
    const sign = kind === 'long' ? 1 : -1;
    const startLogical = logicalOf(a.time) ?? 0;
    const end = timeOf(startLogical + 20);
    // Conta = saldo do MT5 (quando conectado); risco inicial de 1% — o lote é calculado sozinho.
    const position: PositionSettings = { account: spec?.balance && spec.balance > 0 ? Math.round(spec.balance * 100) / 100 : 10000, ...loadPositionRisk() };
    finish(kind, [a, { time: end, price: a.price - sign * risk }, { time: end, price: a.price + sign * risk * 2 }], { position });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, chart, wrapper, logicalOf, timeOf, finish]);

  useEffect(() => {
    if (!wrapper) return;
    const isOwnElement = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest('.dl-hit, .dl-handle, .dl-menu, .dl-editor, .dl-toolbar'));
    const block = (event: Event) => {
      if (isOwnElement(event.target)) return;
      if (tool !== 'cursor') { event.stopPropagation(); event.preventDefault(); }
    };
    const onDown = (event: PointerEvent) => {
      activeLayer = layerId;
      // Caminho: o botão direito termina o desenho (como no TradingView).
      if (event.button === 2 && draftRef.current?.kind === 'path') {
        event.stopPropagation(); event.preventDefault();
        const cur = draftRef.current;
        if (cur.placed >= 2) finish('path', cur.points.slice(0, cur.placed)); else setDraft(null);
        return;
      }
      if (event.button !== 0) return;
      if (isOwnElement(event.target)) return;
      setMenu(null);
      if (measure?.done) setMeasure(null);
      if (tool === 'cursor') { setSelected(null); return; }
      event.stopPropagation();
      event.preventDefault();
      const freehand = tool === 'brush' || tool === 'highlighter';
      const a = anchorAt(event.clientX, event.clientY, !freehand);
      if (!a) return;
      downAt.current = { x: event.clientX, y: event.clientY };
      if (tool === 'measure') { setMeasure({ a, b: a, done: false }); return; }
      if (freehand) { brushing.current = true; setDraft({ kind: tool, points: [a], placed: 1 }); return; }
      if (tool === 'path') {
        const cur = draftRef.current;
        if (!cur) { setDraft({ kind: 'path', points: [a, a], placed: 1 }); return; }
        // Duplo clique termina; os dois cliques caem no mesmo lugar, então não duplica o ponto.
        if (event.detail >= 2) { if (cur.placed >= 2) finish('path', cur.points.slice(0, cur.placed)); else setDraft(null); return; }
        setDraft({ ...cur, points: [...cur.points.slice(0, cur.placed), a, a], placed: cur.placed + 1 });
        return;
      }
      const need = requiredPoints(tool);
      // Fibonacci ICT = Fibonacci com os níveis do ICT (OTE e desvios), estendido para a direita.
      const extra: Partial<Drawing> | undefined = tool === 'fibict' ? { options: { fibLevels: FIB_ICT_LEVELS.map((x) => ({ ...x })), fibExtendRight: true, fibShowPrices: true } } : undefined;
      const kind = kindOfTool(tool);
      if (need === 1) {
        if (kind === 'long' || kind === 'short') { placePosition(kind, a); return; }
        const created = finish(kind, [a], extra);
        if (kind === 'text') setEditing({ id: created.id, value: '', isNew: true });
        return;
      }
      const current = draftRef.current;
      if (!current) { setDraft({ kind, points: [a, a], placed: 1, extra }); return; }
      const placed = current.placed + 1;
      const second = event.shiftKey && SHIFT_KINDS.includes(current.kind) && current.placed === 1 ? constrained(current.points[0], event.clientX, event.clientY) ?? a : a;
      const points = [...current.points.slice(0, placed - 1), second];
      if (placed >= need) finish(current.kind, points.slice(0, need), current.extra);
      else setDraft({ ...current, points: [...points, a], placed });
    };
    wrapper.addEventListener('pointerdown', onDown, true);
    wrapper.addEventListener('mousedown', block, true);
    wrapper.addEventListener('touchstart', block, true);
    return () => {
      wrapper.removeEventListener('pointerdown', onDown, true);
      wrapper.removeEventListener('mousedown', block, true);
      wrapper.removeEventListener('touchstart', block, true);
    };
  }, [wrapper, tool, anchorAt, finish, placePosition, measure, layerId]);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (drag) { applyDrag(drag, event); return; }
      if (tool === 'measure' && measure && !measure.done) {
        const b = anchorAt(event.clientX, event.clientY);
        if (b) setMeasure({ ...measure, b });
        return;
      }
      const current = draftRef.current;
      if (!current) return;
      if (FREEHAND_KINDS.includes(current.kind)) {
        if (!brushing.current) return;
        const b = anchorAt(event.clientX, event.clientY, false);
        const lastPoint = current.points[current.points.length - 1];
        const lastXY = lastPoint ? toXY(lastPoint) : null;
        const nextXY = b ? toXY(b) : null;
        if (b && (!lastXY || !nextXY || Math.hypot(lastXY.x - nextXY.x, lastXY.y - nextXY.y) > 3)) setDraft({ ...current, points: [...current.points, b] });
        return;
      }
      const shift = event.shiftKey && SHIFT_KINDS.includes(current.kind) && current.placed === 1;
      const b = shift ? constrained(current.points[0], event.clientX, event.clientY) : anchorAt(event.clientX, event.clientY);
      if (b) setDraft({ ...current, points: [...current.points.slice(0, -1), b] });
    };
    const onUp = (event: PointerEvent) => {
      if (dragRef.current) {
        const drag = dragRef.current;
        dragRef.current = null;
        if (!drag.moved) {
          // clique simples: so seleciona; desfaz a entrada vazia no historico
          past.current.pop();
        }
        return;
      }
      const moved = downAt.current ? Math.hypot(event.clientX - downAt.current.x, event.clientY - downAt.current.y) > 5 : false;
      if (tool === 'measure' && measure && !measure.done) {
        if (moved) { setMeasure({ ...measure, done: true }); onToolDone(); }
        return;
      }
      const current = draftRef.current;
      if (!current) return;
      if (FREEHAND_KINDS.includes(current.kind)) {
        brushing.current = false;
        if (current.points.length > 1) finish(current.kind, current.points); else setDraft(null);
        return;
      }
      if (current.kind === 'path') { downAt.current = null; return; }
      // clique e arraste: soltar o mouse fixa o segundo ponto
      if (moved && current.placed === 1) {
        const need = requiredPoints(current.kind);
        if (need === 2) finish(current.kind, current.points.slice(0, 2));
        else setDraft({ ...current, placed: 2, points: [...current.points, current.points[1]] });
      }
      downAt.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp); };
  });

  // ---------- teclado ----------
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement || document.activeElement instanceof HTMLSelectElement;
      if (typing) return;
      if (event.key === 'Enter' && draftRef.current?.kind === 'path') {
        const cur = draftRef.current;
        if (cur.placed >= 2) finish('path', cur.points.slice(0, cur.placed)); else setDraft(null);
        event.preventDefault();
        return;
      }
      if (event.key === 'Escape') {
        if (draftRef.current || measure) { setDraft(null); setMeasure(null); onToolDone(); }
        if (settingsFor) return;
        setSelected(null); setMenu(null); setPosPanel(null); setToolbarPop(null);
        return;
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && selected) {
        const target = drawingsRef.current.find((item) => item.id === selected);
        if (target && !target.locked && !lockAll) { commit(drawingsRef.current.filter((item) => item.id !== selected)); setSelected(null); }
        event.preventDefault();
        return;
      }
      if (activeLayer !== layerId || !(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) { event.preventDefault(); undo(); }
      if (key === 'y' || (key === 'z' && event.shiftKey)) { event.preventDefault(); redo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, measure, commit, undo, redo, onToolDone, lockAll, layerId, settingsFor, finish]);

  useEffect(() => { setToolbarPop(null); }, [selected]);

  // ---------- edicao (mover / alcas) ----------
  const startDrag = (event: ReactPointerEvent, drawing: Drawing, mode: Drag['mode'], index = 0) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    activeLayer = layerId;
    setSelected(drawing.id);
    setMenu(null);
    if (drawing.locked || lockAll) return;
    const start = anchorAt(event.clientX, event.clientY, false);
    if (!start) return;
    past.current.push(drawingsRef.current);
    future.current = [];
    dragRef.current = { id: drawing.id, mode, index, start, startLogical: logicalOf(start.time) ?? 0, original: drawing.points.map((p) => ({ ...p })), moved: false };
  };

  /** Shift (como no TV): trava a linha em 0°, 45° ou 90° a partir do outro ponto. */
  const SHIFT_KINDS: DrawingKind[] = ['trendline', 'ray', 'extended', 'arrow', 'channel', 'fib', 'rectangle', 'range'];
  const constrained = (from: AnchorPoint, clientX: number, clientY: number): AnchorPoint | null => {
    const origin = toXY(from);
    if (!origin || !wrapper) return anchorAt(clientX, clientY);
    const rect = wrapper.getBoundingClientRect();
    let dx = clientX - rect.left - origin.x;
    let dy = clientY - rect.top - origin.y;
    const tan = Math.tan(Math.PI / 8);
    if (Math.abs(dy) <= Math.abs(dx) * tan) dy = 0;
    else if (Math.abs(dx) <= Math.abs(dy) * tan) dx = 0;
    else dy = Math.sign(dy) * Math.abs(dx);
    // Reta (0°/90°): encaixa no candle e repete exatamente o preço/tempo do ponto de origem.
    const point = anchorAt(rect.left + origin.x + dx, rect.top + origin.y + dy, dx === 0 || dy === 0);
    if (!point) return null;
    if (dy === 0) return { time: point.time, price: from.price };
    if (dx === 0) return { time: from.time, price: point.price };
    return point;
  };

  const applyDrag = (drag: Drag, event: PointerEvent) => {
    const drawing = drawingsRef.current.find((item) => item.id === drag.id);
    if (!drawing) return;
    let points = drag.original;
    if (drag.mode === 'move') {
      const now = anchorAt(event.clientX, event.clientY, false);
      if (!now) return;
      const dL = Math.round((logicalOf(now.time) ?? 0) - drag.startLogical);
      const dP = now.price - drag.start.price;
      points = drag.original.map((p) => ({
        time: drawing.kind === 'horizontal' ? p.time : timeOf((logicalOf(p.time) ?? 0) + dL),
        price: drawing.kind === 'vertical' ? p.price : p.price + dP,
      }));
    } else {
      const a = anchorAt(event.clientX, event.clientY);
      if (!a) return;
      points = drag.original.map((p) => ({ ...p }));
      if (drawing.kind === 'long' || drawing.kind === 'short') {
        if (drag.index === 0) { points[0] = { time: a.time, price: a.price }; }
        else if (drag.index === 1 || drag.index === 2) { points[drag.index] = { ...points[drag.index], price: a.price }; }
        else if (drag.index === 3) { points[1] = { ...points[1], time: a.time }; points[2] = { ...points[2], time: a.time }; }
      } else if (drawing.kind === 'horizontal') {
        points[0] = { ...points[0], price: a.price };
      } else if (drawing.kind === 'vertical') {
        points[0] = { ...points[0], time: a.time };
      } else {
        const other = drag.original[drag.index === 0 ? 1 : 0];
        const shifted = event.shiftKey && SHIFT_KINDS.includes(drawing.kind) && drag.index <= 1 && other ? constrained(other, event.clientX, event.clientY) : null;
        points[drag.index] = shifted ?? a;
      }
    }
    drag.moved = true;
    setDrawings((current) => current.map((item) => (item.id === drag.id ? { ...item, points } : item)));
  };

  const update = (id: string, patch: Partial<Drawing>) => commit(drawingsRef.current.map((item) => (item.id === id ? { ...item, ...patch } : item)));

  // ---------- desenho em SVG ----------
  const left = offsetX();
  const right = left + paneW();
  const bottom = paneH();
  const fmt = (price: number) => price.toFixed(precision);

  const extendTo = (a: XY, b: XY, forward: boolean): XY => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (Math.abs(dx) < 1e-6) return { x: a.x, y: (forward ? dy >= 0 : dy < 0) ? bottom + 50 : -50 };
    const targetX = (forward ? dx > 0 : dx < 0) ? right + 50 : left - 50;
    return { x: targetX, y: a.y + (dy / dx) * (targetX - a.x) };
  };

  const line = (key: string, a: XY, b: XY, d: Drawing, extra?: object) => (
    <line key={key} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={d.style.color} strokeWidth={d.style.width} strokeDasharray={DASH[d.style.dash]} strokeLinecap="round" {...extra} />
  );
  const hitLine = (key: string, a: XY, b: XY, d: Drawing) => (
    <line key={key} className="dl-hit" data-area={0} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={12}
      onPointerEnter={() => setHovered(d.id)} onPointerLeave={() => setHovered((current) => (current === d.id ? null : current))}
      onPointerDown={(event) => startDrag(event, d, 'move')} onContextMenu={(event) => openMenu(event, d)} onDoubleClick={() => onDouble(d)} />
  );
  const hitRect = (key: string, x: number, y: number, w: number, h: number, d: Drawing) => (
    <rect key={key} className="dl-hit" data-area={Math.max(1, w) * Math.max(1, h)} x={x} y={y} width={Math.max(1, w)} height={Math.max(1, h)} fill="transparent"
      onPointerEnter={() => setHovered(d.id)} onPointerLeave={() => setHovered((current) => (current === d.id ? null : current))}
      onPointerDown={(event) => startDrag(event, d, 'move')} onContextMenu={(event) => openMenu(event, d)} onDoubleClick={() => onDouble(d)} />
  );
  const tag = (key: string, x: number, y: number, text: string, color: string, anchor: 'start' | 'end' | 'middle' = 'start', ink = '#0b0d10', size = 11) => {
    const width = text.length * size * 0.6 + 10;
    const wanted = anchor === 'start' ? x : anchor === 'end' ? x - width : x - width / 2;
    // Mantém a etiqueta inteira dentro da área do gráfico.
    const bx = Math.max(left + 2, Math.min(wanted, right - width - 2));
    return <g key={key} className="dl-tag"><rect x={bx} y={y - (size + 7) / 2} width={width} height={size + 7} rx={4} fill={color} /><text x={bx + 5} y={y + size * 0.36} fill={ink} fontSize={size} fontFamily="JetBrains Mono, monospace">{text}</text></g>;
  };

  const onDouble = (d: Drawing) => {
    if (d.kind === 'text') setEditing({ id: d.id, value: d.text ?? '', isNew: false });
    else if (d.kind === 'long' || d.kind === 'short') openPositionPanel(d.id);
    else openSettings(d.id);
  };

  // Janela de configurações: uma entrada no histórico; Cancelar volta ao estado anterior.
  const openSettings = (id: string, tab?: 'text') => {
    past.current.push(drawingsRef.current);
    future.current = [];
    setMenu(null); setToolbarPop(null);
    setSelected(id);
    setSettingsTab(tab ?? null);
    setSettingsFor(id);
  };
  const cancelSettings = () => {
    const previous = past.current.pop();
    if (previous) setDrawings(previous);
    setSettingsFor(null);
  };

  // Painel da posição: uma entrada no histórico por abertura (Ctrl+Z desfaz o ajuste inteiro).
  const openPositionPanel = (id: string) => {
    past.current.push(drawingsRef.current);
    future.current = [];
    setMenu(null);
    setSelected(id);
    setPosPanel(id);
  };
  const patchLive = (id: string, patch: (d: Drawing) => Drawing) => setDrawings((current) => current.map((item) => (item.id === id ? patch(item) : item)));

  const openMenu = (event: ReactMouseEvent, d: Drawing) => {
    event.preventDefault();
    event.stopPropagation();
    if (!wrapper) return;
    const rect = wrapper.getBoundingClientRect();
    setSelected(d.id);
    setMenu({ id: d.id, x: event.clientX - rect.left, y: event.clientY - rect.top });
  };

  /** Texto do desenho, como no TV: acompanha o ângulo da linha ou fica dentro da forma. */
  const gapFor = useRef<Record<string, { x: number; y: number; w: number; h: number; deg: number; cx: number; cy: number }>>({});
  const curId = useRef('');
  const label = (d: Drawing, o: ReturnType<typeof optionsFor>, a: XY, b: XY, mode: 'line' | 'box'): ReactNode => {
    const text = (d.kind === 'text' ? '' : d.text ?? '').trim();
    if (!text) return null;
    const lines = text.split('\n');
    const size = o.fontSize;
    const color = o.textColor || d.style.color;
    const common = { fill: color, fontSize: size, fontFamily: 'Inter, sans-serif', fontWeight: o.bold ? 700 : 400, fontStyle: o.italic ? 'italic' : 'normal', className: 'dl-label' };
    const lh = size * 1.25;
    if (mode === 'box') {
      const x0 = Math.min(a.x, b.x); const x1 = Math.max(a.x, b.x); const y0 = Math.min(a.y, b.y); const y1 = Math.max(a.y, b.y);
      const x = o.textH === 'left' ? x0 + 6 : o.textH === 'right' ? x1 - 6 : (x0 + x1) / 2;
      const block = lh * lines.length;
      const top = o.textV === 'top' ? y0 + 6 : o.textV === 'bottom' ? y1 - 6 - block : (y0 + y1) / 2 - block / 2;
      const anchor = o.textH === 'left' ? 'start' : o.textH === 'right' ? 'end' : 'middle';
      return <text key="label" x={x} y={top + size * 0.95} textAnchor={anchor} {...common}>{lines.map((line, i) => <tspan key={i} x={x} dy={i ? lh : 0}>{line}</tspan>)}</text>;
    }
    // Linha: escolhe o ponto (início/meio/fim), gira junto e mantém o texto de pé.
    let [p0, p1] = [a, b];
    let deg = (Math.atan2(p1.y - p0.y, p1.x - p0.x) * 180) / Math.PI;
    let h = o.textH;
    if (deg > 90 || deg < -90) { [p0, p1] = [p1, p0]; deg += deg > 0 ? -180 : 180; h = h === 'left' ? 'right' : h === 'right' ? 'left' : h; }
    const px = h === 'left' ? p0.x : h === 'right' ? p1.x : (p0.x + p1.x) / 2;
    const py = h === 'left' ? p0.y : h === 'right' ? p1.y : (p0.y + p1.y) / 2;
    const anchor = h === 'left' ? 'start' : h === 'right' ? 'end' : 'middle';
    const pad = h === 'left' ? 6 : h === 'right' ? -6 : 0;
    const block = lh * lines.length;
    const dy0 = o.textV === 'top' ? -6 - block + size * 0.95 : o.textV === 'bottom' ? 6 + size * 0.95 : -block / 2 + size * 0.85;
    if (o.textV === 'middle') {
      // Como no TV: a linha some atrás do texto (abre um espaço), em vez de riscar o nome.
      const w = Math.max(...lines.map((l) => l.length)) * size * (o.bold ? 0.62 : 0.57) + 12;
      const x0 = anchor === 'start' ? px + pad - 4 : anchor === 'end' ? px + pad - w + 4 : px - w / 2;
      gapFor.current[curId.current] = { x: x0, y: py - block / 2 - 3, w, h: block + 6, deg: Number(deg.toFixed(2)), cx: px, cy: py };
    }
    return (
      <text key="label" x={px + pad} y={py + dy0} textAnchor={anchor} transform={`rotate(${deg.toFixed(2)} ${px} ${py})`} {...common}>
        {lines.map((line, i) => <tspan key={i} x={px + pad} dy={i ? lh : 0}>{line}</tspan>)}
      </text>
    );
  };

  /** Como no TV: com o desenho selecionado, os preços dele aparecem na escala e os horários no eixo do tempo. */
  const axisTags = (): ReactNode => {
    const d = selected ? drawings.find((item) => item.id === selected) : null;
    if (!d || hideAll || !series || !wrapper) return null;
    const scaleW = Math.max(0, (wrapper.clientWidth || 0) - right);
    const prices: { price: number; color: string }[] = d.kind === 'long' || d.kind === 'short'
      ? [{ price: d.points[0].price, color: '#5b6b84' }, { price: d.points[1]?.price, color: '#f65d6f' }, { price: d.points[2]?.price, color: '#3fd3a4' }].filter((p) => Number.isFinite(p.price))
      : d.kind === 'vertical' || FREEHAND_KINDS.includes(d.kind) || d.kind === 'path' || d.kind === 'text' ? [] : [...new Set(d.points.slice(0, d.kind === 'channel' ? 2 : 3).map((p) => p.price))].map((price) => ({ price, color: d.style.color }));
    const times = d.kind === 'horizontal' || FREEHAND_KINDS.includes(d.kind) || d.kind === 'path' ? [] : [...new Set(d.points.slice(0, d.kind === 'long' || d.kind === 'short' ? 1 : 2).map((p) => p.time))];
    const out: ReactNode[] = [];
    const ys = prices.map((p) => series.priceToCoordinate(p.price)).filter((y) => y !== null).map(Number);
    if (scaleW > 0 && ys.length >= 2) out.push(<rect key="pb" x={right} y={Math.min(...ys)} width={scaleW} height={Math.max(...ys) - Math.min(...ys)} fill={d.style.color} opacity={0.12} />);
    const xs = times.map((t) => toXY({ time: t, price: d.points[0].price })?.x).filter((x): x is number => x !== undefined && x !== null);
    if (xs.length >= 2) out.push(<rect key="tb" x={Math.min(...xs)} y={bottom} width={Math.max(...xs) - Math.min(...xs)} height={28} fill={d.style.color} opacity={0.12} />);
    if (scaleW > 0) prices.forEach((p, i) => {
      const y = series.priceToCoordinate(p.price);
      if (y === null) return;
      out.push(<g key={`p${i}`}><rect x={right + 1} y={y - 9} width={scaleW - 2} height={18} rx={3} fill={p.color} /><text x={right + 6} y={y + 4} fill="#ffffff" fontSize={11} fontFamily="JetBrains Mono, monospace">{fmt(p.price)}</text></g>);
    });
    times.forEach((t, i) => {
      const x = toXY({ time: t, price: d.points[0].price })?.x;
      if (x === undefined || x === null) return;
      const label = formatTime(t);
      const w = label.length * 6.4 + 12;
      out.push(<g key={`t${i}`}><rect x={x - w / 2} y={bottom + 4} width={w} height={18} rx={3} fill={d.style.color} /><text x={x} y={bottom + 17} fill="#0b0d10" fontSize={11} textAnchor="middle" fontFamily="Inter, sans-serif">{label}</text></g>);
    });
    return <g className="dl-axis-tags" pointerEvents="none">{out}</g>;
  };

  const hitPool: { id: string; node: ReactNode }[] = [];
  const render = (d: Drawing, isDraft = false): ReactNode => {
    const pts = d.points.map(toXY);
    if (pts.some((p) => p === null)) return null;
    const P = pts as XY[];
    const o = optionsFor(d);
    const parts: ReactNode[] = [];
    const hits: ReactNode[] = [];
    curId.current = d.id;
    const handles: number[] = [];
    const c = d.style.color;
    switch (d.kind) {
      case 'trendline': case 'arrow': case 'ray': case 'extended': {
        const [a, b] = [P[0], P[1] ?? P[0]];
        const isArrow = d.kind === 'arrow';
        const start = !isArrow && o.extendLeft ? extendTo(a, b, false) : a;
        const end = !isArrow && o.extendRight ? extendTo(a, b, true) : b;
        parts.push(line('l', start, end, d));
        if (isArrow) {
          const ang = Math.atan2(b.y - a.y, b.x - a.x);
          const s = 9 + d.style.width * 2;
          parts.push(<polygon key="h" fill={c} points={`${b.x},${b.y} ${b.x - s * Math.cos(ang - 0.45)},${b.y - s * Math.sin(ang - 0.45)} ${b.x - s * Math.cos(ang + 0.45)},${b.y - s * Math.sin(ang + 0.45)}`} />);
        }
        if (o.showPrices && d.points[1]) {
          parts.push(tag('p0', a.x, a.y + (a.y < b.y ? -14 : 14), fmt(d.points[0].price), c, 'middle'));
          parts.push(tag('p1', b.x, b.y + (b.y < a.y ? -14 : 14), fmt(d.points[1].price), c, 'middle'));
        }
        if (o.showStats && d.points[1]) {
          const diff = d.points[1].price - d.points[0].price;
          const pct = d.points[0].price ? (diff / d.points[0].price) * 100 : 0;
          const barsCount = Math.round((logicalOf(d.points[1].time) ?? 0) - (logicalOf(d.points[0].time) ?? 0));
          parts.push(tag('st', b.x + 8, b.y, `${diff >= 0 ? '+' : ''}${fmt(diff)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%) · ${barsCount} barras`, '#c3ccda', 'start'));
        }
        parts.push(label(d, o, a, b, 'line'));
        hits.push(hitLine('h', start, end, d)); handles.push(0, 1);
        break;
      }
      case 'horizontal': case 'hray': {
        const a = P[0];
        const from = d.kind === 'horizontal' ? left : a.x;
        parts.push(line('l', { x: from, y: a.y }, { x: right, y: a.y }, d));
        parts.push(tag('t', right - 2, a.y, fmt(d.points[0].price), c, 'end'));
        parts.push(label(d, o, { x: from, y: a.y }, { x: right - 80, y: a.y }, 'line'));
        hits.push(hitLine('h', { x: from, y: a.y }, { x: right, y: a.y }, d)); handles.push(0);
        break;
      }
      case 'vertical': {
        const a = P[0];
        parts.push(line('l', { x: a.x, y: 0 }, { x: a.x, y: bottom }, d));
        parts.push(tag('t', a.x, bottom - 12, formatTime(d.points[0].time), c, 'middle'));
        parts.push(label(d, o, { x: a.x, y: bottom - 30 }, { x: a.x, y: 8 }, 'line'));
        hits.push(hitLine('h', { x: a.x, y: 0 }, { x: a.x, y: bottom }, d)); handles.push(0);
        break;
      }
      case 'channel': {
        const [a, b] = [P[0], P[1] ?? P[0]];
        const third = d.points[2];
        parts.push(line('l1', a, b, d)); hits.push(hitLine('h1', a, b, d)); handles.push(0, 1);
        parts.push(label(d, o, a, b, 'line'));
        if (third && P[2]) {
          const slope = (d.points[1].price - d.points[0].price) / ((logicalOf(d.points[1].time) ?? 0) - (logicalOf(d.points[0].time) ?? 0) || 1);
          const onLine = d.points[0].price + slope * ((logicalOf(third.time) ?? 0) - (logicalOf(d.points[0].time) ?? 0));
          const offset = third.price - onLine;
          const a2 = toXY({ time: d.points[0].time, price: d.points[0].price + offset });
          const b2 = toXY({ time: d.points[1].time, price: d.points[1].price + offset });
          if (a2 && b2) {
            parts.push(<polygon key="f" points={`${a.x},${a.y} ${b.x},${b.y} ${b2.x},${b2.y} ${a2.x},${a2.y}`} fill={o.fill} opacity={o.fillOpacity} />);
            parts.push(line('l2', a2, b2, d));
            const mid1 = { x: (a.x + a2.x) / 2, y: (a.y + a2.y) / 2 };
            const mid2 = { x: (b.x + b2.x) / 2, y: (b.y + b2.y) / 2 };
            if (o.showMiddle) parts.push(line('m', mid1, mid2, d, { strokeDasharray: '4 4', opacity: 0.6 }));
            hits.push(hitLine('h2', a2, b2, d));
          }
          handles.push(2);
        }
        break;
      }
      case 'fib': {
        const [a, b] = [P[0], P[1] ?? P[0]];
        const x0 = Math.min(a.x, b.x);
        const x1 = o.fibExtendRight ? right : Math.max(a.x, b.x, x0 + 40);
        const start = d.points[0].price;
        const end = d.points[1]?.price ?? start;
        const [p0, p1] = o.fibReverse ? [end, start] : [start, end];
        const levels = o.fibLevels.filter((item) => item.show).sort((m, n) => m.level - n.level).map((item) => ({ ...item, price: p1 + (p0 - p1) * item.level }));
        levels.forEach((item, i) => {
          const y = series?.priceToCoordinate(item.price);
          if (y === null || y === undefined) return;
          const next = levels[i + 1];
          const ny = next ? series?.priceToCoordinate(next.price) : null;
          if (o.fibFill && ny !== null && ny !== undefined && next) parts.push(<rect key={`f${i}`} x={x0} y={Math.min(y, ny)} width={x1 - x0} height={Math.abs(ny - y)} fill={item.color} opacity={0.12} />);
          parts.push(<line key={`l${i}`} x1={x0} x2={x1} y1={y} y2={y} stroke={item.color} strokeWidth={1} />);
          parts.push(<text key={`t${i}`} x={x0 - 6} y={y + 4} fill={item.color} fontSize={11} textAnchor="end" fontFamily="JetBrains Mono, monospace">{(() => { const name = o.fibPercent ? `${(item.level * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : `${item.level}`; return o.fibShowPrices ? `${name} (${fmt(item.price)})` : name; })()}</text>);
        });
        parts.push(line('d', a, b, d, { strokeDasharray: '3 4', opacity: 0.6 }));
        hits.push(hitRect('h', x0, Math.min(a.y, b.y), x1 - x0, Math.abs(b.y - a.y), d)); handles.push(0, 1);
        break;
      }
      case 'rectangle': case 'range': {
        const [a, b] = [P[0], P[1] ?? P[0]];
        const x = Math.min(a.x, b.x); const y = Math.min(a.y, b.y);
        const w = Math.abs(b.x - a.x); const h = Math.abs(b.y - a.y);
        parts.push(<rect key="r" x={x} y={y} width={w} height={h} fill={o.fill} fillOpacity={o.fillOpacity} stroke={o.showBorder ? c : 'none'} strokeWidth={d.style.width} strokeDasharray={DASH[d.style.dash]} />);
        parts.push(label(d, o, a, b, 'box'));
        if (d.kind === 'range' && d.points[1]) parts.push(...rangeLabel(d.points[0], d.points[1], a, b, c));
        hits.push(hitRect('h', x, y, w, h, d)); handles.push(0, 1);
        break;
      }
      case 'crossline': {
        const a = P[0];
        parts.push(line('lh', { x: left, y: a.y }, { x: right, y: a.y }, d));
        parts.push(line('lv', { x: a.x, y: 0 }, { x: a.x, y: bottom }, d));
        parts.push(tag('tp', right - 2, a.y, fmt(d.points[0].price), c, 'end'));
        parts.push(tag('tt', a.x, bottom - 12, formatTime(d.points[0].time), c, 'middle'));
        parts.push(label(d, o, { x: left, y: a.y }, { x: right - 80, y: a.y }, 'line'));
        hits.push(hitLine('hh', { x: left, y: a.y }, { x: right, y: a.y }, d)); hits.push(hitLine('hv', { x: a.x, y: 0 }, { x: a.x, y: bottom }, d)); handles.push(0);
        break;
      }
      case 'zone': {
        // Zona (OB/FVG): do primeiro candle até a borda direita do gráfico, com topo, fundo e tamanho.
        const [a, b] = [P[0], P[1] ?? P[0]];
        const x = Math.min(a.x, b.x); const y = Math.min(a.y, b.y);
        const w = Math.max(4, right - x); const h = Math.abs(b.y - a.y);
        parts.push(<rect key="r" x={x} y={y} width={w} height={h} fill={o.fill} fillOpacity={o.fillOpacity} stroke="none" />);
        if (o.showBorder) { parts.push(line('t', { x, y }, { x: right, y }, d, { opacity: 0.9 })); parts.push(line('b', { x, y: y + h }, { x: right, y: y + h }, d, { opacity: 0.9 })); parts.push(line('m', { x, y: y + h / 2 }, { x: right, y: y + h / 2 }, d, { strokeDasharray: '2 4', opacity: 0.5, strokeWidth: 1 })); }
        if (d.points[1]) {
          const hi = Math.max(d.points[0].price, d.points[1].price); const lo = Math.min(d.points[0].price, d.points[1].price);
          const pts = spec?.tickSize ? Math.round((hi - lo) / spec.tickSize) : null;
          parts.push(tag('zt', right - 2, y, fmt(hi), c, 'end'));
          parts.push(tag('zb', right - 2, y + h, fmt(lo), c, 'end'));
          if (h > 16 && !d.text) parts.push(<text key="zl" x={x + 8} y={y + h / 2 + 4} fill={c} fontSize={11} fontWeight={600} fontFamily="Inter, sans-serif" opacity={0.9}>{pts !== null ? `${pts} pts` : fmt(hi - lo)} · meio {fmt((hi + lo) / 2)}</text>);
        }
        parts.push(label(d, o, a, b, 'box'));
        hits.push(hitRect('h', x, y, w, h, d)); handles.push(0, 1);
        break;
      }
      case 'ellipse': {
        const [a, b] = [P[0], P[1] ?? P[0]];
        const cx = (a.x + b.x) / 2; const cy = (a.y + b.y) / 2;
        const rx = Math.abs(b.x - a.x) / 2; const ry = Math.abs(b.y - a.y) / 2;
        parts.push(<ellipse key="e" cx={cx} cy={cy} rx={Math.max(1, rx)} ry={Math.max(1, ry)} fill={o.fill} fillOpacity={o.fillOpacity} stroke={o.showBorder ? c : 'none'} strokeWidth={d.style.width} strokeDasharray={DASH[d.style.dash]} />);
        parts.push(label(d, o, a, b, 'box'));
        hits.push(hitRect('h', cx - rx, cy - ry, rx * 2, ry * 2, d)); handles.push(0, 1);
        break;
      }
      case 'arrowup': case 'arrowdown': {
        const a = P[0];
        const up = d.kind === 'arrowup';
        const s2 = 7 + d.style.width * 3;
        const tip = up ? a.y : a.y; const dir = up ? 1 : -1;
        const path = `M${a.x},${tip} L${a.x - s2},${tip + dir * s2} L${a.x - s2 * 0.42},${tip + dir * s2} L${a.x - s2 * 0.42},${tip + dir * s2 * 2.1} L${a.x + s2 * 0.42},${tip + dir * s2 * 2.1} L${a.x + s2 * 0.42},${tip + dir * s2} L${a.x + s2},${tip + dir * s2} Z`;
        parts.push(<path key="a" d={path} fill={c} stroke="rgba(0,0,0,.35)" strokeWidth={0.8} strokeLinejoin="round" />);
        if (d.text) parts.push(<text key="t" x={a.x} y={tip + dir * (s2 * 2.1 + 14)} fill={c} fontSize={11} fontWeight={600} textAnchor="middle" fontFamily="Inter, sans-serif">{d.text}</text>);
        hits.push(hitRect('h', a.x - s2, up ? tip : tip - s2 * 2.1, s2 * 2, s2 * 2.1, d)); handles.push(0);
        break;
      }
      case 'brush': case 'highlighter': {
        // Traço suavizado (curvas pelos pontos médios), como o pincel do TradingView.
        const hl = d.kind === 'highlighter';
        const w = hl ? d.style.width * 5 : d.style.width;
        const dPath = smoothPath(P);
        parts.push(<path key="b" d={dPath} fill="none" stroke={c} strokeWidth={w} strokeOpacity={hl ? 0.38 : 1} strokeLinecap="round" strokeLinejoin="round" style={hl ? { mixBlendMode: 'screen' } : undefined} />);
        hits.push(<path key="h" className="dl-hit" d={dPath} fill="none" stroke="transparent" strokeWidth={Math.max(12, w + 6)} onPointerDown={(event) => startDrag(event, d, 'move')} onContextMenu={(event) => openMenu(event, d)} />);
        break;
      }
      case 'path': {
        // Caminho: segmentos ligados ponto a ponto, com seta na ponta (projeção de tendência).
        const pts = P.map((p) => `${p.x},${p.y}`).join(' ');
        parts.push(<polyline key="l" points={pts} fill="none" stroke={c} strokeWidth={d.style.width} strokeDasharray={DASH[d.style.dash]} strokeLinecap="round" strokeLinejoin="round" />);
        const s = 8 + d.style.width * 2;
        for (let i = 1; i < P.length; i += 1) {
          const a = P[i - 1]; const b = P[i];
          if (Math.hypot(b.x - a.x, b.y - a.y) < 4) continue;
          const ang = Math.atan2(b.y - a.y, b.x - a.x);
          const last = i === P.length - 1;
          // Ponta cheia no fim; setinhas menores no meio de cada trecho mostram a direção.
          const tip = last ? b : { x: (a.x + b.x) / 2 + (s * 0.35) * Math.cos(ang), y: (a.y + b.y) / 2 + (s * 0.35) * Math.sin(ang) };
          const k = last ? s : s * 0.7;
          parts.push(<polygon key={`a${i}`} fill={c} points={`${tip.x},${tip.y} ${tip.x - k * Math.cos(ang - 0.45)},${tip.y - k * Math.sin(ang - 0.45)} ${tip.x - k * Math.cos(ang + 0.45)},${tip.y - k * Math.sin(ang + 0.45)}`} />);
        }
        hits.push(<polyline key="h" className="dl-hit" points={pts} fill="none" stroke="transparent" strokeWidth={12} onPointerDown={(event) => startDrag(event, d, 'move')} onContextMenu={(event) => openMenu(event, d)} />);
        if (!isDraft) handles.push(...P.map((_, i) => i));
        break;
      }
      case 'text': {
        const a = P[0];
        const text = d.text || (editing?.id === d.id ? '' : 'Texto');
        const size = o.fontSize;
        const width = Math.max(30, text.length * size * 0.56 + 12);
        if (o.textBackground) parts.push(<rect key="bg" x={a.x} y={a.y - size * 0.85} width={width} height={size * 1.6} rx={4} fill="#0f1218" fillOpacity={0.85} stroke={c} strokeOpacity={0.5} />);
        parts.push(<text key="t" x={a.x + 6} y={a.y + size * 0.35} fill={c} fontSize={size} fontFamily="Inter, sans-serif" fontWeight={o.bold ? 700 : 400}>{text}</text>);
        hits.push(hitRect('h', a.x, a.y - size * 0.85, width, size * 1.6, d));
        break;
      }
      case 'long': case 'short': {
        const [e, st, t] = [P[0], P[1], P[2]];
        if (!st || !t) break;
        const x0 = Math.min(e.x, st.x); const x1 = Math.max(e.x, st.x, x0 + 20);
        const entry = d.points[0].price; const stop = d.points[1].price; const target = d.points[2].price;
        const risk = Math.abs(entry - stop); const reward = Math.abs(target - entry);
        const specNow = spec ?? estimatedSpec(symbol, entry);
        const settingsNow = d.position ?? { account: 10000, risk: 1, riskUnit: 'pct' as const };
        const m = positionMath(entry, stop, target, settingsNow, specNow);
        const cur = specNow.currency;
        const approx = specNow.estimated ? '≈' : '';
        const tc = o.posTargetColor; const sc = o.posStopColor;
        parts.push(<rect key="rw" x={x0} y={Math.min(e.y, t.y)} width={x1 - x0} height={Math.abs(t.y - e.y)} fill={tc} fillOpacity={o.posFillOpacity} stroke={o.posBorder ? tc : 'none'} strokeOpacity={0.6} />);
        parts.push(<rect key="rk" x={x0} y={Math.min(e.y, st.y)} width={x1 - x0} height={Math.abs(st.y - e.y)} fill={sc} fillOpacity={o.posFillOpacity} stroke={o.posBorder ? sc : 'none'} strokeOpacity={0.6} />);
        parts.push(<line key="e" x1={x0} x2={x1} y1={e.y} y2={e.y} stroke={o.posEntryColor} strokeWidth={o.posEntryWidth} />);
        const mid = (x0 + x1) / 2;
        // Como no TV: por padrão os números só aparecem ao passar o mouse ou com a posição selecionada.
        const active = isDraft || selected === d.id || hovered === d.id || dragRef.current?.id === d.id;
        const detail = o.posLabels === 'always' || (o.posLabels === 'hover' && active);
        const ink = o.posTextColor; const fs = o.posFontSize; const gap = fs + 1;
        const line = (name: string, price: number, pct: number, cash: string) => [name, o.posShowPrice ? fmt(price) : '', o.posShowPercent ? `(${pct.toFixed(2)}%)` : '', o.posShowMoney ? ` ${cash}` : ''].filter(Boolean).join(' ');
        if (detail) {
        parts.push(tag('tt', mid, t.y + (t.y < e.y ? -gap : gap), line('Alvo', target, (reward / entry) * 100, `+${approx}${money(m.rewardMoney, cur)}`), tc, 'middle', ink, fs));
        parts.push(tag('ts', mid, st.y + (st.y > e.y ? gap : -gap), line('Stop', stop, (risk / entry) * 100, `−${approx}${money(m.lossMoney, cur)}`), sc, 'middle', ink, fs));
        const lotText = m.belowMin ? `Lote ${m.lot} < mín. ${specNow.volumeMin}` : `Lote ${m.lot}`;
        // Texto central fica logo acima da linha de entrada, longe das alças das pontas.
        const centerY = e.y + (t.y < e.y ? gap + 1 : -gap - 1);
        if (o.posShowCenter) parts.push(tag('te', mid, centerY, `${d.kind === 'long' ? 'COMPRA' : 'VENDA'} · ${lotText} · R:R ${risk > 0 ? (reward / risk).toFixed(2) : '—'}`, m.belowMin ? '#ffb07a' : o.posEntryColor, 'middle', ink, fs));
        if (!isDraft && selected === d.id) {
          const riskLabel = settingsNow.riskUnit === 'pct' ? `${settingsNow.risk}% (${money(m.riskMoney, cur)})` : money(m.riskMoney, cur);
          parts.push(tag('ta', mid, e.y + (t.y < e.y ? -gap - 1 : gap + 1), `Risco ${riskLabel}`, '#c3ccda', 'middle', ink, fs));
        }
        }
        hits.push(hitRect('h', x0, Math.min(t.y, st.y), x1 - x0, Math.abs(t.y - st.y), d));
        handles.push(0, 1, 2, 3);
        break;
      }
      default: break;
    }
    if (!isDraft && tool === 'cursor') hitPool.push(...hits.map((h) => ({ id: d.id, node: h })));
    // Texto do desenho fica fora da máscara (a linha abre um espaço para ele, como no TV).
    const labelIndex = parts.findIndex((p) => isValidElement(p) && p.key === 'label');
    const labelNode = labelIndex >= 0 ? parts.splice(labelIndex, 1)[0] : null;
    const gap = gapFor.current[d.id] ?? null;
    delete gapFor.current[d.id];
    const isSelected = !isDraft && selected === d.id;
    if (isSelected) {
      const xs = P.map((p) => p.x); const ys = P.map((p) => p.y);
      boxes.current[d.id] = { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
    }
    const handlePoints = handles.map((index) => {
      if ((d.kind === 'long' || d.kind === 'short') && index === 3) return { index, p: toXY({ time: d.points[1].time, price: d.points[0].price }) };
      if ((d.kind === 'long' || d.kind === 'short') && (index === 1 || index === 2)) {
        const xy = toXY(d.points[index]);
        const start = toXY(d.points[0]);
        return { index, p: xy && start ? { x: start.x, y: xy.y } : null };
      }
      return { index, p: P[index] ?? null };
    });
    return (
      <g key={d.id} className={`dl-item ${isSelected ? 'selected' : ''}`} opacity={isDraft ? 0.85 : 1}>
        {gap ? <g mask={`url(#gap-${layerId}-${d.id})`}>{parts}</g> : parts}
        {gap && <defs><mask id={`gap-${layerId}-${d.id}`} maskUnits="userSpaceOnUse"><rect x={-1e5} y={-1e5} width={2e5} height={2e5} fill="#fff" />
          <rect x={gap.x} y={gap.y} width={gap.w} height={gap.h} fill="#000" transform={`rotate(${gap.deg} ${gap.cx} ${gap.cy})`} /></mask></defs>}
        {labelNode}
        {/* Pontos de arraste como no TV: aparecem ao passar o mouse e ficam com o desenho selecionado. */}
        {(isSelected || isDraft || (hovered === d.id && tool === 'cursor')) && handlePoints.map(({ index, p }) => p && (
          <circle key={`k${index}`} className="dl-handle" cx={p.x} cy={p.y} r={5.5} fill={CHART_BG} stroke={d.locked || lockAll ? '#787B86' : '#2962FF'} strokeWidth={1.5}
            opacity={isSelected || isDraft ? 1 : 0.85}
            onPointerEnter={() => setHovered(d.id)}
            onPointerDown={(event) => !isDraft && startDrag(event, d, 'point', index)} />
        ))}
      </g>
    );
  };

  const rangeLabel = (p0: AnchorPoint, p1: AnchorPoint, a: XY, b: XY, color: string): ReactNode[] => {
    const diff = p1.price - p0.price;
    const pct = p0.price ? (diff / p0.price) * 100 : 0;
    const barsCount = Math.round((logicalOf(p1.time) ?? 0) - (logicalOf(p0.time) ?? 0));
    const seconds = Math.abs(p1.time - p0.time);
    const days = Math.floor(seconds / 86400); const hours = Math.floor((seconds % 86400) / 3600); const minutes = Math.floor((seconds % 3600) / 60);
    const span = `${days ? `${days}d ` : ''}${hours ? `${hours}h ` : ''}${minutes}m`;
    const cx = (a.x + b.x) / 2;
    const y = Math.max(a.y, b.y) + 16;
    return [
      line('ax', { x: cx, y: a.y }, { x: cx, y: b.y }, { style: { color, width: 1, dash: 'solid' } } as Drawing, { opacity: 0.8 }),
      tag('rl', cx, y, `${diff >= 0 ? '+' : ''}${fmt(diff)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%) · ${barsCount} barras · ${span}`, diff >= 0 ? '#8fc4ff' : '#f6a0aa', 'middle'),
    ];
  };

  if (!chart || !series || !wrapper) return null;

  const draftDrawing: Drawing | null = draft ? { id: 'draft', kind: draft.kind, points: draft.points, style: defaultStyle(draft.kind) } : null;
  const measureDrawing: Drawing | null = measure ? { id: 'measure', kind: 'range', points: [measure.a, measure.b], style: { color: '#8fc4ff', width: 1, dash: 'dashed' } } : null;
  const menuDrawing = menu ? drawings.find((item) => item.id === menu.id) : null;
  const editingDrawing = editing ? drawings.find((item) => item.id === editing.id) : null;
  const editorXY = editingDrawing ? toXY(editingDrawing.points[0]) : null;

  const closeEditor = (save: boolean) => {
    if (!editing) return;
    const value = editing.value.trim();
    if (save && value) update(editing.id, { text: value });
    else if (editing.isNew) setDrawings((current) => current.filter((item) => item.id !== editing.id));
    setEditing(null);
  };

  return (
    <>
      <svg className={`dl-svg ${tool !== 'cursor' ? 'drawing' : ''}`} width="100%" height="100%">
        <defs><clipPath id={`clip-${layerId}`}><rect x={left} y={0} width={Math.max(0, right - left)} height={Math.max(0, bottom)} /></clipPath></defs>
        <g clipPath={`url(#clip-${layerId})`}>
          {(() => {
            // Desenha primeiro (enche a lista de cliques); a camada de cliques vai ANTES no SVG para os pontos de arraste ficarem por cima.
            const items = !hideAll ? drawings.filter((d) => { const v = optionsFor(d).visibility; return v.length === 0 || v.includes(timeframe) || d.id === selected; }).map((d) => render(d)) : null;
            const nodes = hitPool.splice(0);
            const area = (n: ReactNode) => (isValidElement(n) ? Number((n.props as { 'data-area'?: number })['data-area'] ?? 0) : 0);
            // Áreas grandes embaixo, menores por cima, linhas no topo: dá para pegar o desenho que está "por baixo" do outro.
            const sorted = nodes.map((h, i) => ({ ...h, i, a: area(h.node) })).sort((x, y) => ((x.a === 0) !== (y.a === 0) ? (x.a === 0 ? 1 : -1) : y.a - x.a || x.i - y.i));
            return <>{<g className="dl-hits">{sorted.map((h) => <g key={`${h.id}-${h.i}`}>{h.node}</g>)}</g>}{items}</>;
          })()}
          {draftDrawing && render(draftDrawing, true)}
          {measureDrawing && render(measureDrawing, true)}
        </g>
        {axisTags()}
      </svg>
      {menu && menuDrawing && (
        <div className="dl-menu" style={{ left: Math.min(menu.x, (wrapper.clientWidth || 0) - 220), top: Math.min(menu.y, (wrapper.clientHeight || 0) - 220) }} onContextMenu={(event) => event.preventDefault()}>
          <div className="dl-swatches">{PALETTE.map((color) => <button key={color} aria-label={`Cor ${color}`} style={{ background: color }} className={menuDrawing.style.color === color ? 'on' : ''} onClick={() => update(menuDrawing.id, { style: { ...menuDrawing.style, color } })} />)}</div>
          <div className="dl-row">{[1, 1.5, 2, 3].map((width) => <button key={width} className={menuDrawing.style.width === width ? 'on' : ''} onClick={() => update(menuDrawing.id, { style: { ...menuDrawing.style, width } })} aria-label={`Espessura ${width}`}><span style={{ height: width, background: 'currentColor', display: 'block', width: 22 }} /></button>)}</div>
          <div className="dl-row">{(['solid', 'dashed', 'dotted'] as const).map((dash) => <button key={dash} className={menuDrawing.style.dash === dash ? 'on' : ''} onClick={() => update(menuDrawing.id, { style: { ...menuDrawing.style, dash } })}>{dash === 'solid' ? '—' : dash === 'dashed' ? '- -' : '···'}</button>)}</div>
          <button className="dl-item-btn" onClick={() => openSettings(menuDrawing.id)}><Settings2 size={14} /> Configurações…</button>
          {(menuDrawing.kind === 'long' || menuDrawing.kind === 'short') && <button className="dl-item-btn" onClick={() => openPositionPanel(menuDrawing.id)}><Settings2 size={14} /> Conta, risco e preços</button>}
          {(menuDrawing.kind === 'long' || menuDrawing.kind === 'short') && onSendPosition && (() => {
            const d = menuDrawing;
            const entry = d.points[0].price; const stop = d.points[1]?.price; const target = d.points[2]?.price;
            if (!Number.isFinite(stop) || !Number.isFinite(target)) return null;
            const specNow = spec ?? estimatedSpec(symbol, entry);
            const m = positionMath(entry, stop, target, d.position ?? { account: 10000, risk: 1, riskUnit: 'pct' }, specNow);
            const buy = d.kind === 'long';
            const send = (pending: boolean) => { setMenu(null); onSendPosition({ buy, pending, entry, stop, target, riskMoney: m.riskMoney, lot: m.lot }); };
            return <>
              <button className={`dl-item-btn ${buy ? 'buy' : 'sell'}`} onClick={() => send(false)}>{buy ? 'Comprar' : 'Vender'} a mercado (stop e alvo da ferramenta)</button>
              <button className={`dl-item-btn ${buy ? 'buy' : 'sell'}`} onClick={() => send(true)}>{buy ? 'Comprar' : 'Vender'} pendente em {fmt(entry)}</button>
            </>;
          })()}
          {menuDrawing.kind === 'text' && <button className="dl-item-btn" onClick={() => { setEditing({ id: menuDrawing.id, value: menuDrawing.text ?? '', isNew: false }); setMenu(null); }}><Type size={14} /> Editar texto</button>}
          <button className="dl-item-btn" onClick={() => { update(menuDrawing.id, { locked: !menuDrawing.locked }); setMenu(null); }}>{menuDrawing.locked ? <Unlock size={14} /> : <Lock size={14} />} {menuDrawing.locked ? 'Destravar' : 'Travar'}</button>
          <button className="dl-item-btn" onClick={() => {
            const copy: Drawing = { ...menuDrawing, id: makeId(), locked: false, points: menuDrawing.points.map((p) => ({ time: timeOf((logicalOf(p.time) ?? 0) + 3), price: p.price })) };
            commit([...drawingsRef.current, copy]); setSelected(copy.id); setMenu(null);
          }}><Copy size={14} /> Duplicar</button>
          <button className="dl-item-btn danger" onClick={() => { commit(drawingsRef.current.filter((item) => item.id !== menuDrawing.id)); setSelected(null); setMenu(null); }}><Trash2 size={14} /> Excluir <kbd>Del</kbd></button>
        </div>
      )}
      {selected && tool === 'cursor' && !settingsFor && !editing && !posPanel && (() => {
        const d = drawings.find((item) => item.id === selected);
        const box = boxes.current[selected];
        if (!d || !box) return null;
        const width = 300;
        const x = Math.max(4, Math.min((box.minX + box.maxX) / 2 - width / 2, (wrapper.clientWidth || 0) - width - 4));
        const above = d.kind === 'long' || d.kind === 'short' ? 72 : 50; // posição: acima da etiqueta do stop/alvo
        const y = box.minY - above > 4 ? box.minY - above : Math.min(box.maxY + 24, (wrapper.clientHeight || 0) - 46);
        const locked = Boolean(d.locked || lockAll);
        return (
          <div className="dl-toolbar" style={{ left: x, top: y }} onPointerDown={(event) => event.stopPropagation()}>
            <button className="dl-tb-color" title="Cor" aria-label="Cor" onClick={() => setToolbarPop(toolbarPop === 'color' ? null : 'color')}><span style={{ background: d.style.color }} /></button>
            <button title="Espessura" aria-label="Espessura" onClick={() => setToolbarPop(toolbarPop === 'width' ? null : 'width')}><span className="dl-tb-width" style={{ height: Math.max(1, d.style.width) }} />{d.style.width}px</button>
            <button title="Estilo da linha" aria-label="Estilo da linha" onClick={() => setToolbarPop(toolbarPop === 'dash' ? null : 'dash')}>{d.style.dash === 'solid' ? '——' : d.style.dash === 'dashed' ? '- - -' : '·····'}</button>
            <span className="dl-tb-sep" />
            {LABEL_KINDS.includes(d.kind) && <button title="Texto" aria-label="Adicionar texto" className={d.text ? 'on' : ''} onClick={() => openSettings(d.id, 'text')}><Type size={15} /></button>}
            <button title="Configurações" aria-label="Configurações do desenho" onClick={() => openSettings(d.id)}><Settings2 size={15} /></button>
            <button title={d.locked ? 'Destravar' : 'Travar'} aria-label={d.locked ? 'Destravar' : 'Travar'} className={d.locked ? 'on' : ''} onClick={() => update(d.id, { locked: !d.locked })}>{d.locked ? <Lock size={15} /> : <Unlock size={15} />}</button>
            <button title="Clonar" aria-label="Clonar" onClick={() => {
              const copy: Drawing = { ...d, id: makeId(), locked: false, points: d.points.map((p) => ({ time: timeOf((logicalOf(p.time) ?? 0) + 3), price: p.price })) };
              commit([...drawingsRef.current, copy]); setSelected(copy.id);
            }}><Copy size={15} /></button>
            <button title="Excluir (Del)" aria-label="Excluir" className="danger" disabled={locked} onClick={() => { commit(drawingsRef.current.filter((item) => item.id !== d.id)); setSelected(null); }}><Trash2 size={15} /></button>
            {toolbarPop === 'color' && <div className="dl-tb-pop">{PALETTE.map((color) => <button key={color} aria-label={`Cor ${color}`} className={`dl-tb-swatch ${d.style.color === color ? 'on' : ''}`} style={{ background: color }} onClick={() => { update(d.id, { style: { ...d.style, color }, options: { ...(d.options ?? {}), fill: color } }); setToolbarPop(null); }} />)}</div>}
            {toolbarPop === 'width' && <div className="dl-tb-pop col">{[1, 1.5, 2, 3, 4].map((w) => <button key={w} className={d.style.width === w ? 'on' : ''} onClick={() => { update(d.id, { style: { ...d.style, width: w } }); setToolbarPop(null); }}><span className="dl-tb-width" style={{ height: w }} />{w}px</button>)}</div>}
            {toolbarPop === 'dash' && <div className="dl-tb-pop col">{(['solid', 'dashed', 'dotted'] as const).map((dash) => <button key={dash} className={d.style.dash === dash ? 'on' : ''} onClick={() => { update(d.id, { style: { ...d.style, dash } }); setToolbarPop(null); }}>{dash === 'solid' ? 'Contínua' : dash === 'dashed' ? 'Tracejada' : 'Pontilhada'}</button>)}</div>}
          </div>
        );
      })()}
      {settingsFor && (() => {
        const d = drawings.find((item) => item.id === settingsFor);
        if (!d) return null;
        return createPortal(<DrawingSettings drawing={d} precision={precision} initialTab={settingsTab ?? undefined} onChange={(patch) => patchLive(d.id, patch)} onCancel={cancelSettings} onOk={() => setSettingsFor(null)} />, document.body);
      })()}
      {posPanel && (() => {
        const d = drawings.find((item) => item.id === posPanel);
        if (!d) return null;
        const pos: PositionSettings = d.position ?? { account: spec?.balance && spec.balance > 0 ? spec.balance : 10000, risk: 1, riskUnit: 'pct' };
        const [entry, stop, target] = [d.points[0].price, d.points[1].price, d.points[2].price];
        const specNow = spec ?? estimatedSpec(symbol, entry);
        const m = positionMath(entry, stop, target, pos, specNow);
        const setPos = (patch: Partial<PositionSettings>) => { savePositionRisk(patch, pos); patchLive(d.id, (item) => ({ ...item, position: { ...pos, ...patch } })); };
        const setPrice = (index: 0 | 1 | 2, value: number) => patchLive(d.id, (item) => ({ ...item, points: item.points.map((p, i) => (i === index ? { ...p, price: value } : p)) }));
        const num = (value: string) => { const n = Number(value.replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : null; };
        const risk = Math.abs(entry - stop);
        return (
          <div className="dl-menu dl-pos" style={{ right: 12, top: 12 }} onPointerDown={(event) => event.stopPropagation()}>
            <div className="dl-pos-head"><strong>{d.kind === 'long' ? 'Posição comprada' : 'Posição vendida'}</strong><button className="b-icon" aria-label="Fechar" onClick={() => setPosPanel(null)}><X size={15} /></button></div>
            <label>Conta ({specNow.currency})
              <span className="dl-pos-row"><input type="number" defaultValue={pos.account} onChange={(event) => { const n = num(event.target.value); if (n) setPos({ account: n }); }} />
                {spec?.balance ? <button onClick={(event) => { setPos({ account: spec.balance ?? pos.account }); ((event.currentTarget.previousSibling as HTMLInputElement).value = String(spec.balance)); }}>Saldo MT5</button> : null}</span>
            </label>
            <label>Risco
              <span className="dl-pos-row"><input type="number" defaultValue={pos.risk} step="0.1" onChange={(event) => { const n = num(event.target.value); if (n) setPos({ risk: n }); }} />
                <button className={pos.riskUnit === 'pct' ? 'on' : ''} onClick={() => setPos({ riskUnit: 'pct' })}>%</button>
                <button className={pos.riskUnit === 'money' ? 'on' : ''} onClick={() => setPos({ riskUnit: 'money' })}>{specNow.currency}</button></span>
            </label>
            <div className="dl-pos-prices">
              <label>Entrada<input key={entry.toFixed(precision)} type="number" step="any" defaultValue={entry.toFixed(precision)} onBlur={(event) => { const n = num(event.target.value); if (n) setPrice(0, n); }} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); event.stopPropagation(); }} /></label>
              <label>Stop<input key={stop.toFixed(precision)} type="number" step="any" defaultValue={stop.toFixed(precision)} onBlur={(event) => { const n = num(event.target.value); if (n) setPrice(1, n); }} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); event.stopPropagation(); }} /></label>
              <label>Alvo<input key={target.toFixed(precision)} type="number" step="any" defaultValue={target.toFixed(precision)} onBlur={(event) => { const n = num(event.target.value); if (n) setPrice(2, n); }} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); event.stopPropagation(); }} /></label>
            </div>
            <div className="dl-pos-sum">
              <span>Lote <b className={m.belowMin ? 'neg' : ''}>{m.lot}</b></span>
              <span>R:R <b>{risk > 0 ? (Math.abs(target - entry) / risk).toFixed(2) : '—'}</b></span>
              <span>Perda no stop <b className="neg">−{money(m.lossMoney, specNow.currency)}</b></span>
              <span>Ganho no alvo <b className="pos">+{money(m.rewardMoney, specNow.currency)}</b></span>
            </div>
            {m.belowMin && <p className="dl-pos-note warn">O lote calculado ficou abaixo do mínimo do ativo ({specNow.volumeMin}). Aumente o risco ou aproxime o stop.</p>}
            <p className="dl-pos-note">{specNow.estimated ? 'MT5 desconectado: valores aproximados por contrato padrão.' : 'Valores pelo valor do tick do ativo na sua corretora (MT5). Lote arredondado para baixo.'} Arraste stop e alvo no gráfico: tudo recalcula sozinho.</p>
          </div>
        );
      })()}
      {editing && editorXY && (
        <input className="dl-editor" autoFocus value={editing.value} placeholder="Digite o texto e Enter"
          style={{ left: editorXY.x, top: editorXY.y - 14 }}
          onChange={(event) => setEditing({ ...editing, value: event.target.value })}
          onKeyDown={(event) => { if (event.key === 'Enter') closeEditor(true); if (event.key === 'Escape') closeEditor(false); event.stopPropagation(); }}
          onBlur={() => closeEditor(true)} />
      )}
    </>
  );
}
