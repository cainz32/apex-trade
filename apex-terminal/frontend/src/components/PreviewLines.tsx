import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import type { AutoscaleInfo, IChartApi, ISeriesApi } from 'lightweight-charts';
import { watchChartView } from '../lib/chartView';

/** O que a boleta manda para o gráfico: onde ficariam entrada, stop e alvo se a ordem fosse enviada agora. */
export interface BoletaPreview {
  symbol: string;
  buy: boolean;
  entry: number;
  stop: number;
  tp: number | null;
  /** US$ em risco e de alvo (null quando não dá para calcular). */
  risk: number | null;
  target: number | null;
  auto: boolean;
  /** US$ por 1,00 de preço com o lote planejado (para atualizar o valor enquanto arrasta). */
  perPrice?: number | null;
  kind?: 'MARKET' | 'LIMIT' | 'STOP';
  /** Lote planejado (texto pronto, ex.: "0,30" ou "0,30 + 0,15"). */
  lot?: string;
  digits?: number;
}

export type PreviewDragKind = 'entry' | 'stop' | 'tp';

// Faixa de preço da prévia por série: a escala automática inclui stop e alvo (a linha nunca fica fora da tela).
const RANGES = new WeakMap<object, { lo: number; hi: number }>();
const PROVIDERS = new WeakMap<object, (base: () => AutoscaleInfo | null) => AutoscaleInfo | null>();
/** Instala (ou reaplica) o ajuste da escala: reaplicar faz o gráfico recalcular a escala NA HORA
 *  (stop arrastado para longe aparece sem esperar o próximo preço). */
function applyProvider(series: ISeriesApi<'Candlestick'>): boolean {
  let fn = PROVIDERS.get(series);
  if (!fn) {
    fn = (base: () => AutoscaleInfo | null) => {
      const info = base(); const range = RANGES.get(series);
      if (!info?.priceRange || !range) return info;
      return { ...info, priceRange: { minValue: Math.min(info.priceRange.minValue, range.lo), maxValue: Math.max(info.priceRange.maxValue, range.hi) } };
    };
    PROVIDERS.set(series, fn);
  }
  try { series.applyOptions({ autoscaleInfoProvider: fn }); return true; } catch { return false; }
}

const usd = (v: number) => `US$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: v >= 1000 ? 0 : 2, maximumFractionDigits: v >= 1000 ? 0 : 2 })}`;
const rText = (v: number) => `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}R`;

/** Prévia da boleta no gráfico, ANTES de enviar: entrada, stop e alvo com valor em US$ e R.
 *  As três linhas se arrastam: o stop e o alvo voltam para a boleta; arrastar a entrada vira ordem limite/stop.
 *  Só aparece no gráfico do mesmo ativo da boleta. Nada é enviado daqui. */
export default function PreviewLines({ chart, series, wrapper, symbol, enabled }: {
  chart: IChartApi | null; series: ISeriesApi<'Candlestick'> | null; wrapper: HTMLDivElement | null; symbol: string; enabled: boolean;
}) {
  const [p, setP] = useState<BoletaPreview | null>(null);
  const [drag, setDrag] = useState<{ kind: PreviewDragKind; price: number } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const [, setRev] = useState(0);

  useEffect(() => {
    if (!enabled) { setP(null); return; }
    const on = (event: Event) => {
      const d = (event as CustomEvent<BoletaPreview | null>).detail;
      setP(d && d.symbol === symbol ? d : null);
    };
    window.addEventListener('apex:boleta-preview', on);
    window.dispatchEvent(new CustomEvent('apex:boleta-preview-ask'));
    return () => window.removeEventListener('apex:boleta-preview', on);
  }, [symbol, enabled]);

  // A escala do gráfico inclui stop e alvo da prévia.
  const rangeKey = p ? `${Math.min(p.entry, p.stop, p.tp ?? p.entry)}|${Math.max(p.entry, p.stop, p.tp ?? p.entry)}` : '';
  useEffect(() => {
    if (!series) return;
    if (p) {
      const prices = [p.entry, p.stop, ...(p.tp !== null ? [p.tp] : [])];
      RANGES.set(series, { lo: Math.min(...prices), hi: Math.max(...prices) });
    } else RANGES.delete(series);
    applyProvider(series);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, rangeKey]);
  useEffect(() => () => { if (series) RANGES.delete(series); }, [series]);

  // Acompanha zoom, rolagem e escala de preço.
  useEffect(() => {
    if (!chart || !series || !p) return;
    let last = '';
    return watchChartView(chart, wrapper, () => {
      const sig = `${series.priceToCoordinate(1)}|${series.priceToCoordinate(2)}|${wrapper?.clientWidth}|${wrapper?.clientHeight}`;
      if (sig !== last) { last = sig; setRev((v) => v + 1); }
    });
  }, [chart, series, wrapper, p]);

  if (!chart || !series || !wrapper || !p) return null;

  const live = (kind: PreviewDragKind, price: number) => (drag && drag.kind === kind ? drag.price : price);
  const entry = live('entry', p.entry);
  // Arrastando a entrada, stop e alvo andam junto (a distância fica a mesma).
  const shift = entry - p.entry;
  const stop = live('stop', p.stop + shift);
  const tp = p.tp !== null ? live('tp', p.tp + shift) : null;
  const dist = Math.abs(entry - stop);
  const per = p.perPrice && p.perPrice > 0 ? p.perPrice : null;
  const lossMoney = per ? dist * per : p.risk;
  const gainMoney = tp !== null ? (per ? Math.abs(tp - entry) * per : p.target) : null;
  const rr = tp !== null && dist > 0 ? Math.abs(tp - entry) / dist : null;
  const digits = p.digits ?? 2;
  const fmt = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const wrongStop = p.buy ? stop >= entry : stop <= entry;
  const wrongTp = tp !== null && (p.buy ? tp <= entry : tp >= entry);

  const yE = series.priceToCoordinate(entry);
  const yS = series.priceToCoordinate(stop);
  const yT = tp !== null ? series.priceToCoordinate(tp) : null;
  if (yE === null || yS === null) return null;
  const paneW = chart.priceScale('left').width() + chart.timeScale().width();
  const zoneLeft = Math.round(paneW * 0.58);

  const priceAt = (clientY: number) => {
    const rect = wrapper.getBoundingClientRect();
    const v = series.coordinateToPrice(clientY - rect.top);
    return v === null ? null : Number(v);
  };
  const start = (event: ReactPointerEvent, kind: PreviewDragKind) => {
    if (event.button !== 0) return;
    event.preventDefault(); event.stopPropagation();
    const startY = event.clientY;
    const move = (m: PointerEvent) => { if (Math.abs(m.clientY - startY) < 3 && !dragRef.current) return; const v = priceAt(m.clientY); if (v !== null) setDrag({ kind, price: v }); };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      const d = dragRef.current; setDrag(null);
      if (d) window.dispatchEvent(new CustomEvent('apex:boleta-preview-drag', { detail: { symbol, kind: d.kind, price: d.price } }));
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  const sideText = p.buy ? 'COMPRA' : 'VENDA';
  const kindText = p.kind === 'LIMIT' ? ' LIMITE' : p.kind === 'STOP' ? ' STOP' : '';
  const label = (kind: PreviewDragKind, y: number, cls: string, body: ReactNode, title: string) => (
    <div className={`pv-line ${cls}`} style={{ top: y, width: paneW }}>
      <div className="pv-label" onPointerDown={(e) => start(e, kind)} title={title}>{body}</div>
    </div>
  );
  return (
    <div className="tl-layer pv-layer" aria-hidden="false">
      {yT !== null && <div className="pv-zone gain" style={{ left: zoneLeft, width: paneW - zoneLeft, top: Math.min(yE, yT), height: Math.abs(yE - yT) }} />}
      <div className="pv-zone loss" style={{ left: zoneLeft, width: paneW - zoneLeft, top: Math.min(yE, yS), height: Math.abs(yE - yS) }} />
      {yT !== null && tp !== null && label('tp', yT, `tp ${wrongTp ? 'bad' : ''}`, <>
        <span className="pv-tag">ALVO</span>
        <span className="pv-px">{fmt(tp)}</span>
        <span className="pv-money">{gainMoney !== null ? `+${usd(gainMoney)}` : ''}{rr !== null ? ` · ${rText(rr)}` : ''}</span>
      </>, 'Arraste para mudar o alvo (vira o R:R da boleta)')}
      {label('entry', yE, `entry ${p.buy ? 'buy' : 'sell'}`, <>
        <span className="pv-tag">{sideText}{kindText}{p.lot ? ` ${p.lot}` : ''}</span>
        <span className="pv-px">{fmt(entry)}</span>
        <span className="pv-hint">{p.kind === 'MARKET' || !p.kind ? 'prévia · arraste para pendente' : 'prévia · arraste a entrada'}</span>
      </>, 'Arraste a entrada para virar ordem limite ou stop (stop e alvo andam junto)')}
      {label('stop', yS, `stop ${wrongStop ? 'bad' : ''}`, <>
        <span className="pv-tag">STOP{p.auto && !drag ? ' auto' : ''}</span>
        <span className="pv-px">{fmt(stop)}</span>
        <span className="pv-money">{wrongStop ? 'lado errado' : `${lossMoney !== null ? `−${usd(lossMoney)}` : ''} · −1R`}</span>
      </>, 'Arraste para mudar o stop (o lote é recalculado pelo risco)')}
    </div>
  );
}
