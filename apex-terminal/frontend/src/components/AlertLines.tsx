import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { IChartApi, ISeriesApi } from 'lightweight-charts';
import { Bell, X } from 'lucide-react';
import type { PriceAlert } from '../lib/alerts';
import { watchChartView } from '../lib/chartView';

interface Props {
  chart: IChartApi | null;
  series: ISeriesApi<'Candlestick'> | null;
  wrapper: HTMLDivElement | null;
  alerts: PriceAlert[];
  precision: number;
  onMove: (id: string, price: number) => void;
  onRemove: (id: string) => void;
}

/** Linhas de alerta no gráfico: arraste para mover, × para apagar. */
export default function AlertLines({ chart, series, wrapper, alerts, precision, onMove, onRemove }: Props) {
  const [, setFrame] = useState(0);
  const [drag, setDrag] = useState<{ id: string; price: number } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  useEffect(() => {
    if (!chart || !series) return;
    let last = '';
    return watchChartView(chart, wrapper, () => {
      const signature = `${series.priceToCoordinate(1)}|${series.priceToCoordinate(2)}|${wrapper?.clientWidth}|${wrapper?.clientHeight}`;
      if (signature !== last) { last = signature; setFrame((v) => v + 1); }
    });
  }, [chart, series, wrapper]);
  if (!chart || !series || !wrapper) return null;
  const active = alerts.filter((a) => !a.triggered);
  if (!active.length) return null;
  const paneRight = chart.priceScale('left').width() + chart.timeScale().width();
  const start = (event: ReactPointerEvent, alert: PriceAlert) => {
    if (event.button !== 0) return;
    event.stopPropagation(); event.preventDefault();
    const rect = wrapper.getBoundingClientRect();
    const move = (e: PointerEvent) => { const p = series.coordinateToPrice(e.clientY - rect.top); if (p !== null) setDrag({ id: alert.id, price: Number(p) }); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); const d = dragRef.current; setDrag(null); if (d) onMove(d.id, Number(d.price.toFixed(precision))); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  return (
    <div className="al-layer">
      {active.map((alert) => {
        const price = drag?.id === alert.id ? drag.price : alert.price;
        const y = series.priceToCoordinate(price);
        if (y === null) return null;
        return (
          <div key={alert.id} className="al-line" style={{ top: y, width: paneRight }}>
            <div className="al-label" onPointerDown={(e) => start(e, alert)} title="Alerta: arraste para mover">
              <Bell size={11} /><span>{price.toFixed(precision)}</span>
              <button aria-label="Apagar alerta" onPointerDown={(e) => e.stopPropagation()} onClick={() => onRemove(alert.id)}><X size={11} /></button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
