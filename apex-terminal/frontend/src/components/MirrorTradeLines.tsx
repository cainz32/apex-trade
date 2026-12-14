import { useEffect, useRef, useState } from 'react';
import type { IChartApi, ISeriesApi } from 'lightweight-charts';
import TradeLines from './TradeLines';
import { useMirrorAccounts, type MirrorAccount } from '../lib/mirrorStore';
import type { ChartSettings } from '../lib/chartSettings';
import type { SymbolSpec } from '../lib/drawings';

interface Props {
  chart: IChartApi | null;
  series: ISeriesApi<'Candlestick'> | null;
  wrapper: HTMLDivElement | null;
  /** Ativo do gráfico (nome do Apex, ex.: XAUUSD) e a conta dona do gráfico (as dela já aparecem). */
  symbol: string;
  chartAccountId: string | null;
  /** Preço atual (bid) do gráfico: a diferença para o preço de cada conta ajusta as linhas. */
  chartBid: number | null;
  precision: number;
  trade: ChartSettings['trade'];
  onDone: () => void;
}

/** Ordens das OUTRAS contas no mesmo ativo, desenhadas neste gráfico (ajustadas pela diferença de preço).
 *  Arrastar e fechar funcionam: o pedido vai para a conta dona da ordem, com o preço dela. */
export default function MirrorTradeLines(props: Props) {
  const all = useMirrorAccounts();
  const others = all.filter((a) => a.id !== props.chartAccountId);
  return <>{others.map((a) => <OneAccount key={a.id} account={a} {...props} />)}</>;
}

function OneAccount({ account, chart, series, wrapper, symbol, chartBid, precision, trade, onDone }: Props & { account: MirrorAccount }) {
  const [broker, setBroker] = useState<{ name: string; spec: SymbolSpec } | null>(null);
  const [bid, setBid] = useState<number | null>(null);
  // Nome do ativo nesta conta (XAUUSD → XAUUSD.x) e valores do contrato.
  useEffect(() => {
    let cancelled = false;
    setBroker(null);
    void fetch(`${account.api}/api/mt5/symbol-spec?symbol=${encodeURIComponent(symbol)}`, { signal: AbortSignal.timeout(5000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { broker_symbol?: string; tick_size?: number; tick_value?: number; volume_min?: number; volume_max?: number; volume_step?: number; currency?: string; balance?: number | null; digits?: number } | null) => {
        if (cancelled || !d?.broker_symbol) return;
        setBroker({ name: d.broker_symbol, spec: { tickSize: d.tick_size ?? 0, tickValue: d.tick_value ?? 0, volumeMin: d.volume_min ?? 0.01, volumeMax: d.volume_max ?? 100, volumeStep: d.volume_step ?? 0.01, currency: d.currency ?? 'USD', balance: d.balance ?? null, digits: d.digits, estimated: false } });
      }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [account.api, symbol]);
  // Nome do ativo nesta conta: o que a corretora informou; se ainda não chegou, o da própria posição
  // (EURUSD, EURUSD.x, EURUSDm…): a linha aparece mesmo assim, nunca some.
  const norm = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const base = norm(symbol);
  const guess = [...account.positions.map((p) => p.symbol), ...account.orders.map((o) => o.symbol)]
    .find((n) => { const x = norm(n); return (x.startsWith(base) || base.startsWith(x)) && Math.abs(x.length - base.length) <= 6; }) ?? null;
  const brokerName = broker?.name ?? guess;
  const mine = brokerName ? account.positions.some((p) => p.symbol === brokerName) || account.orders.some((o) => o.symbol === brokerName) : false;
  // Preço desta conta (só enquanto há ordem dela neste ativo).
  useEffect(() => {
    if (!brokerName || !mine) { setBid(null); return; }
    let cancelled = false;
    const load = () => void fetch(`${account.api}/api/mt5/tick?symbol=${encodeURIComponent(brokerName)}`, { signal: AbortSignal.timeout(2500) })
      .then((r) => (r.ok ? r.json() : null)).then((t: { bid?: number } | null) => { if (!cancelled && t && Number(t.bid) > 0) setBid(Number(t.bid)); }).catch(() => undefined);
    load();
    const timer = window.setInterval(load, 1500);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [account.api, brokerName, mine]);
  // Diferença de preço suavizada (mediana das últimas leituras): as linhas não tremem a cada tick.
  const diffs = useRef<number[]>([]);
  const lastBid = useRef<number | null>(null);
  if (bid !== null && chartBid !== null && bid !== lastBid.current) {
    lastBid.current = bid;
    diffs.current = [...diffs.current.slice(-6), chartBid - bid];
  }
  if (!brokerName || !mine) return null;
  // Sem o preço da outra conta ainda: desenha sem ajuste (a diferença entre corretoras é pequena) e ajusta quando chegar.
  const sorted = [...diffs.current].sort((a, b) => a - b);
  const shift = sorted.length ? Number(sorted[Math.floor(sorted.length / 2)].toFixed(precision)) : 0;
  return <TradeLines apiBase={account.api} chart={chart} series={series} wrapper={wrapper} symbol={symbol} brokerSymbol={brokerName}
    positions={account.positions} orders={account.orders} spec={broker?.spec ?? null} precision={precision} trade={trade} onDone={onDone}
    shift={shift} tag={{ name: account.name, color: account.color }} />;
}
