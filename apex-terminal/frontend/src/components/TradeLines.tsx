import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { IChartApi, ISeriesApi } from 'lightweight-charts';
import { X } from 'lucide-react';
import type { ChartSettings } from '../lib/chartSettings';
import { estimatedSpec, money, type SymbolSpec } from '../lib/drawings';
import type { Mt5Order, Mt5Position } from '../lib/types';
import { watchChartView } from '../lib/chartView';

const API_DEFAULT = 'http://127.0.0.1:8765';

interface Props {
  chart: IChartApi | null;
  series: ISeriesApi<'Candlestick'> | null;
  wrapper: HTMLDivElement | null;
  symbol: string;
  brokerSymbol: string | null;
  positions: Mt5Position[];
  orders: Mt5Order[];
  spec: SymbolSpec | null;
  precision: number;
  trade: ChartSettings['trade'];
  onDone: () => void;
  /** Replay: as ações vão para as operações simuladas, nunca para o MT5. */
  executor?: (body: Record<string, unknown>) => Promise<{ ok: boolean; message: string }>;
  /** Conector da conta deste gráfico (várias contas ao mesmo tempo). */
  apiBase?: string;
  /** Ordens de OUTRA conta (outra corretora) neste gráfico: preço mostrado = preço real + shift. */
  shift?: number;
  /** Etiqueta da conta dona das ordens (quando não é a conta do gráfico). */
  tag?: { name: string; color: string } | null;
}

type LineKind = 'pos' | 'sl' | 'tp' | 'order' | 'osl' | 'otp';
interface Line {
  key: string;
  kind: LineKind;
  ticket: number;
  price: number;
  color: string;
  qty: string;
  qtyBg: string;
  text: string;
  dashed: boolean;
  draggable: boolean;
}

const ORDER_SHORT = ['BUY', 'SELL', 'BUY LIMIT', 'SELL LIMIT', 'BUY STOP', 'SELL STOP', 'BUY STOP LIMIT', 'SELL STOP LIMIT'];

async function send(body: Record<string, unknown>, base = API_DEFAULT): Promise<{ ok: boolean; message: string }> {
  const response = await fetch(`${base}/api/bridge/ticket`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(12000),
  });
  const payload = await response.json() as { ok?: boolean; message?: string; detail?: unknown };
  if (!response.ok) return { ok: false, message: typeof payload.detail === 'string' ? payload.detail : 'Pedido recusado.' };
  return { ok: Boolean(payload.ok), message: payload.message ?? '' };
}

export default function TradeLines({ chart, series, wrapper, symbol, brokerSymbol, positions, orders, spec, precision, trade, onDone, executor, apiBase, shift = 0, tag = null }: Props) {
  const [, setRevision] = useState(0);
  const [drag, setDrag] = useState<{ key: string; price: number; startY: number; moved: boolean } | null>(null);
  const [pending, setPending] = useState<Record<string, number>>({});
  const [armed, setArmed] = useState<string | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;

  // Acompanha zoom/rolagem/escala de preço.
  useEffect(() => {
    if (!chart || !series) return;
    let last = '';
    return watchChartView(chart, wrapper, () => {
      const signature = `${series.priceToCoordinate(1)}|${series.priceToCoordinate(2)}|${wrapper?.clientWidth}|${wrapper?.clientHeight}`;
      if (signature !== last) { last = signature; setRevision((value) => value + 1); }
    });
  }, [chart, series, wrapper]);

  // Valores otimistas somem quando a conta é atualizada.
  useEffect(() => { setPending({}); }, [positions, orders]);
  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(null), 4500); return () => window.clearTimeout(timer); }, [toast]);
  useEffect(() => { if (!armed) return; const timer = window.setTimeout(() => setArmed(null), 3000); return () => window.clearTimeout(timer); }, [armed]);

  if (!chart || !series || !wrapper) return null;
  const mine = (name: string) => name === symbol || (brokerSymbol !== null && name === brokerSymbol);
  const myPositions = positions.filter((item) => mine(item.symbol));
  const myOrders = orders.filter((item) => mine(item.symbol));
  const specNow = spec ?? estimatedSpec(symbol, myPositions[0]?.price_open ?? myOrders[0]?.price_open ?? 1);
  const cur = specNow.currency;
  const fmt = (price: number) => price.toFixed(precision);
  const projected = (open: number, price: number, volume: number, buy: boolean) =>
    (specNow.tickSize > 0 ? ((price - open) * (buy ? 1 : -1)) / specNow.tickSize * specNow.tickValue * volume : 0);
  const signed = (value: number) => `${value >= 0 ? '+' : '−'}${money(Math.abs(value), cur)}`;

  const lines: Line[] = [];
  const S = shift;
  const at = (key: string, real: number) => (pending[key] ?? real) + S;
  if (trade.showPositions) {
    for (const p of myPositions) {
      const buy = p.type === 'BUY';
      lines.push({ key: `p${p.ticket}`, kind: 'pos', ticket: p.ticket, price: p.price_open + S, color: buy ? '#8fc4ff' : '#ffb07a', qty: `${buy ? '+' : '−'}${p.volume}`, qtyBg: buy ? '#2f6fd6' : '#d6453f', text: trade.showProfit ? signed(p.profit) : (buy ? 'COMPRA' : 'VENDA'), dashed: false, draggable: true });
      if (trade.showStops && p.sl > 0) lines.push({ key: `s${p.ticket}`, kind: 'sl', ticket: p.ticket, price: at(`s${p.ticket}`, p.sl), color: '#f65d6f', qty: `${p.volume}`, qtyBg: '#f65d6f', text: signed(projected(p.price_open, pending[`s${p.ticket}`] ?? p.sl, p.volume, buy)), dashed: true, draggable: true });
      if (trade.showStops && p.tp > 0) lines.push({ key: `t${p.ticket}`, kind: 'tp', ticket: p.ticket, price: at(`t${p.ticket}`, p.tp), color: '#3fd3a4', qty: `${p.volume}`, qtyBg: '#1f9e76', text: signed(projected(p.price_open, pending[`t${p.ticket}`] ?? p.tp, p.volume, buy)), dashed: true, draggable: true });
    }
  }
  if (trade.showOrders) {
    for (const o of myOrders) {
      const buy = o.type % 2 === 0;
      lines.push({ key: `o${o.ticket}`, kind: 'order', ticket: o.ticket, price: at(`o${o.ticket}`, o.price_open), color: '#c3ccda', qty: `${o.volume_current}`, qtyBg: buy ? '#2f6fd6' : '#d6453f', text: `${ORDER_SHORT[o.type] ?? 'ORDEM'} ${fmt(pending[`o${o.ticket}`] ?? o.price_open)}`, dashed: true, draggable: true });
      if (trade.showStops && o.sl > 0) lines.push({ key: `os${o.ticket}`, kind: 'osl', ticket: o.ticket, price: at(`os${o.ticket}`, o.sl), color: '#f65d6f', qty: `${o.volume_current}`, qtyBg: '#f65d6f', text: signed(projected(o.price_open, pending[`os${o.ticket}`] ?? o.sl, o.volume_current, buy)), dashed: true, draggable: true });
      if (trade.showStops && o.tp > 0) lines.push({ key: `ot${o.ticket}`, kind: 'otp', ticket: o.ticket, price: at(`ot${o.ticket}`, o.tp), color: '#3fd3a4', qty: `${o.volume_current}`, qtyBg: '#1f9e76', text: signed(projected(o.price_open, pending[`ot${o.ticket}`] ?? o.tp, o.volume_current, buy)), dashed: true, draggable: true });
    }
  }

  const run = async (body: Record<string, unknown>, optimistic?: [string, number]) => {
    if (optimistic) setPending((current) => ({ ...current, [optimistic[0]]: optimistic[1] }));
    try {
      const result = executor ? await executor(body) : await send({ symbol, ...body }, apiBase);
      setToast({ ok: result.ok, text: result.message || (result.ok ? 'Feito.' : 'Recusado.') });
      if (!result.ok && optimistic) setPending((current) => { const next = { ...current }; delete next[optimistic[0]]; return next; });
      onDone();
    } catch {
      setToast({ ok: false, text: 'Não foi possível falar com o conector.' });
    }
  };

  const priceAt = (clientY: number) => {
    const rect = wrapper.getBoundingClientRect();
    const value = series.coordinateToPrice(clientY - rect.top);
    return value === null ? null : Number(value);
  };

  const startDrag = (event: ReactPointerEvent, line: Line) => {
    if (event.button !== 0 || !line.draggable) return;
    event.stopPropagation();
    event.preventDefault();
    const onMove = (move: PointerEvent) => {
      const price = priceAt(move.clientY);
      if (price !== null) setDrag({ key: line.key, price, startY: event.clientY, moved: Math.abs(move.clientY - event.clientY) > 3 });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const final = dragRef.current;
      setDrag(null);
      if (!final || !final.moved) return;
      const price = Number((final.price - S).toFixed(precision));
      if (line.kind === 'pos') {
        // Arrastar a posição cria stop ou alvo (lado do lucro = alvo).
        const p = myPositions.find((item) => item.ticket === line.ticket);
        if (!p) return;
        const profitSide = p.type === 'BUY' ? price > p.price_open : price < p.price_open;
        void run({ action: 'MODIFY_POSITION', ticket: line.ticket, ...(profitSide ? { tp: price } : { sl: price }) }, [`${profitSide ? 't' : 's'}${line.ticket}`, price]);
      } else if (line.kind === 'sl' || line.kind === 'tp') {
        void run({ action: 'MODIFY_POSITION', ticket: line.ticket, [line.kind]: price }, [line.key, price]);
      } else if (line.kind === 'order') {
        void run({ action: 'MODIFY_ORDER', ticket: line.ticket, price }, [line.key, price]);
      } else {
        void run({ action: 'MODIFY_ORDER', ticket: line.ticket, [line.kind === 'osl' ? 'sl' : 'tp']: price }, [line.key, price]);
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const remove = (line: Line) => {
    if (armed !== line.key) { setArmed(line.key); return; }
    setArmed(null);
    if (line.kind === 'pos') void run({ action: 'CLOSE_POSITION', ticket: line.ticket });
    else if (line.kind === 'sl' || line.kind === 'tp') void run({ action: 'MODIFY_POSITION', ticket: line.ticket, [line.kind]: 0 });
    else if (line.kind === 'order') void run({ action: 'CANCEL_ORDER', ticket: line.ticket });
    else void run({ action: 'MODIFY_ORDER', ticket: line.ticket, [line.kind === 'osl' ? 'sl' : 'tp']: 0 });
  };

  const paneRight = chart.priceScale('left').width() + chart.timeScale().width();
  const removeLabel = (kind: LineKind) => (kind === 'pos' ? 'Fechar posição' : kind === 'order' ? 'Cancelar ordem' : 'Remover');

  // Linha "fantasma" ao arrastar a posição para criar stop/alvo.
  const ghost = drag && drag.moved && drag.key.startsWith('p') ? (() => {
    const p = myPositions.find((item) => `p${item.ticket}` === drag.key);
    if (!p) return null;
    const buy = p.type === 'BUY';
    const real = drag.price - S;
    const profitSide = buy ? real > p.price_open : real < p.price_open;
    return { y: series.priceToCoordinate(drag.price), color: profitSide ? '#3fd3a4' : '#f65d6f', text: `${profitSide ? 'TP' : 'SL'} ${fmt(real)}  ${signed(projected(p.price_open, real, p.volume, buy))}` };
  })() : null;

  return (
    <div className="tl-layer">
      {lines.map((line) => {
        const shown = drag && drag.moved && drag.key === line.key ? drag.price : line.price;
        const y = series.priceToCoordinate(shown);
        if (y === null) return null;
        return (
          <div key={line.key} className="tl-line" style={{ top: y, width: paneRight, borderTopColor: line.color, borderTopStyle: line.dashed ? 'dashed' : 'solid' }}>
            <div className={`tl-label ${line.draggable ? 'drag' : ''}`} style={{ borderColor: line.color }}
              onPointerDown={(event) => startDrag(event, line)}
              title={line.kind === 'pos' ? 'Arraste para criar stop ou alvo. × fecha a posição.' : 'Arraste para mover. × remove.'}>
              {tag && <span className="tl-acct" style={{ background: tag.color }} title={`Ordem na conta ${tag.name}${S ? ` · preço ajustado em ${S > 0 ? '+' : ''}${S.toFixed(precision)} para este gráfico` : ''}`}>{tag.name}</span>}
              <span className="tl-qty" style={{ background: line.qtyBg }}>{line.qty}</span>
              <span className="tl-text" style={{ color: line.color }}>{drag && drag.moved && drag.key === line.key && line.kind !== 'pos' ? `${fmt(shown - S)}` : line.text}</span>
              {line.kind === 'pos' && (() => { const p = myPositions.find((item) => item.ticket === line.ticket); return p && p.profit > 0 && p.sl !== p.price_open
                ? <button className="tl-be" title="0 a 0: stop no preço de entrada" onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => void run({ action: 'MODIFY_POSITION', ticket: p.ticket, sl: p.price_open }, [`s${p.ticket}`, p.price_open])}>0 a 0</button> : null; })()}
              <button className={`tl-x ${armed === line.key ? 'armed' : ''}`} aria-label={removeLabel(line.kind)} title={armed === line.key ? 'Clique de novo para confirmar' : removeLabel(line.kind)}
                onPointerDown={(event) => event.stopPropagation()} onClick={() => remove(line)}>
                {armed === line.key ? (line.kind === 'pos' ? 'Fechar?' : 'Remover?') : <X size={12} />}
              </button>
            </div>
          </div>
        );
      })}
      {ghost && ghost.y !== null && (
        <div className="tl-line ghost" style={{ top: ghost.y, width: paneRight, borderTopColor: ghost.color }}>
          <div className="tl-label" style={{ borderColor: ghost.color }}><span className="tl-text" style={{ color: ghost.color }}>{ghost.text}</span></div>
        </div>
      )}
      {toast && <div className={`tl-toast ${toast.ok ? 'ok' : 'err'}`}>{toast.text}</div>}
    </div>
  );
}
