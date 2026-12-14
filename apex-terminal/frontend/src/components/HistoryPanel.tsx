import { useMemo, useState } from 'react';
import { History } from 'lucide-react';
import type { HistoryTrade } from '../lib/types';

export const HISTORY_PERIODS: [number, string][] = [[1, 'Hoje'], [7, '7 dias'], [30, '30 dias'], [90, '90 dias'], [365, '1 ano']];

interface Props {
  trades: HistoryTrade[];
  loading: boolean;
  connected: boolean;
  days: number;
  onDays: (days: number) => void;
  /** Horário do servidor − UTC, em segundos: converte para o fuso escolhido. */
  serverOffset: number;
  timezone: string;
  onOpenSymbol: (symbol: string) => void;
}

const money = (value: number) => `${value >= 0 ? '+' : '−'}${Math.abs(value).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function duration(seconds: number): string {
  if (seconds < 60) return `${Math.max(0, Math.round(seconds))}s`;
  const m = Math.floor(seconds / 60);
  if (m < 60) return `${m}min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${String(m % 60).padStart(2, '0')}`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

export default function HistoryPanel({ trades, loading, connected, days, onDays, serverOffset, timezone, onOpenSymbol }: Props) {
  const [symbolFilter, setSymbolFilter] = useState('all');
  const fmt = useMemo(() => {
    try { return new Intl.DateTimeFormat('pt-BR', { timeZone: timezone, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch { return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); }
  }, [timezone]);
  const symbols = useMemo(() => [...new Set(trades.map((t) => t.symbol))].sort(), [trades]);
  const shown = symbolFilter === 'all' ? trades : trades.filter((t) => t.symbol === symbolFilter);

  const stats = useMemo(() => {
    const wins = shown.filter((t) => t.net > 0);
    const losses = shown.filter((t) => t.net < 0);
    const gross = wins.reduce((s, t) => s + t.net, 0);
    const lossSum = losses.reduce((s, t) => s + t.net, 0);
    return {
      net: gross + lossSum,
      count: shown.length,
      winRate: shown.length ? (wins.length / shown.length) * 100 : 0,
      profitFactor: lossSum < 0 ? gross / -lossSum : null,
      avgWin: wins.length ? gross / wins.length : 0,
      avgLoss: losses.length ? lossSum / losses.length : 0,
      best: shown.reduce((m, t) => Math.max(m, t.net), 0),
      worst: shown.reduce((m, t) => Math.min(m, t.net), 0),
    };
  }, [shown]);

  if (!connected) return <div className="b-empty"><History size={16} />MT5 offline: histórico indisponível.</div>;

  return (
    <div className="hist">
      <div className="hist-bar">
        <div className="hist-periods" role="group" aria-label="Período do histórico">
          {HISTORY_PERIODS.map(([value, label]) => <button key={value} className={days === value ? 'active' : ''} onClick={() => onDays(value)}>{label}</button>)}
        </div>
        <select aria-label="Filtrar ativo" value={symbolFilter} onChange={(event) => setSymbolFilter(event.target.value)}>
          <option value="all">Todos os ativos</option>
          {symbols.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <div className="hist-stats">
          <span>Resultado <b className={stats.net >= 0 ? 'pos' : 'neg'}>{money(stats.net)}</b></span>
          <span>Operações <b>{stats.count}</b></span>
          <span>Acerto <b>{stats.count ? `${stats.winRate.toFixed(0)}%` : '—'}</b></span>
          <span>Fator de lucro <b>{stats.profitFactor === null ? '—' : stats.profitFactor.toFixed(2)}</b></span>
          <span>Média ganho <b className="pos">{stats.avgWin ? money(stats.avgWin) : '—'}</b></span>
          <span>Média perda <b className="neg">{stats.avgLoss ? money(stats.avgLoss) : '—'}</b></span>
          <span>Maior ganho <b className="pos">{stats.best > 0 ? money(stats.best) : '—'}</b></span>
          <span>Maior perda <b className="neg">{stats.worst < 0 ? money(stats.worst) : '—'}</b></span>
        </div>
      </div>
      {shown.length === 0 ? (
        <div className="b-empty"><History size={16} />{loading ? 'Carregando histórico…' : 'Nenhuma operação fechada neste período.'}</div>
      ) : (
        <div className="b-table hist-table">
          <div className="b-row head"><span>FECHAMENTO</span><span>ATIVO</span><span>LADO</span><span>LOTE</span><span>ENTRADA</span><span>SAÍDA</span><span>DURAÇÃO</span><span>RESULTADO</span></div>
          {shown.map((t) => (
            <button key={t.position} className="b-row" onClick={() => onOpenSymbol(t.symbol)}
              title={`Posição ${t.position} · bruto ${t.profit.toFixed(2)} · comissão ${t.commission.toFixed(2)} · swap ${t.swap.toFixed(2)}${t.comment ? ` · ${t.comment}` : ''}\nClique para abrir ${t.symbol} no gráfico`}>
              <span>{fmt.format(new Date((t.close_time - serverOffset) * 1000))}</span>
              <strong>{t.symbol}</strong>
              <span className={t.type === 'BUY' ? 'pos' : 'neg'}>{t.type === 'BUY' ? 'COMPRA' : 'VENDA'}</span>
              <span>{t.volume}{!t.closed ? ` (${t.closed_volume})` : ''}</span>
              <span>{t.open_price}</span>
              <span>{Number(t.close_price.toFixed(6))}</span>
              <span>{duration(t.close_time - t.open_time)}</span>
              <strong className={t.net >= 0 ? 'pos' : 'neg'}>{money(t.net)}</strong>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
