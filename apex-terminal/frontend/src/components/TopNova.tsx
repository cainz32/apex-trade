/** Topo da nova cara (Apex 2.1): o ativo do gráfico com preço e variação do dia, os tempos gráficos e o cartão
 *  "Executando em" (a conta que recebe as ordens, com patrimônio e resultado do dia). */
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { ChevronDown } from 'lucide-react';
import SymbolIcon from './SymbolIcon';
import type { LiveAccount } from './AccountBar';
import type { Timeframe } from '../lib/types';
import { DEFAULT_TF_FAVORITES, timeframeLabel, timeframeSeconds } from '../lib/demoData';
import { tfShort } from '../lib/uiNova';

const br = (v: number, d = 2) => v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const money = (v: number, cur = 'USD') => `${cur === 'USD' ? 'US$' : cur} ${br(v)}`;
const signed = (v: number, cur = 'USD') => `${v > 0 ? '+' : v < 0 ? '−' : ''}${money(Math.abs(v), cur)}`;

/** Ativo do gráfico ativo: ícone, nome, preço e variação do dia. Clique troca o ativo. */
export function TopSymbol({ api, symbol, connected, onSearch }: { api: string; symbol: string; connected: boolean; onSearch: () => void }) {
  const [q, setQ] = useState<{ bid?: number; digits?: number; change_pct?: number | null } | null>(null);
  useEffect(() => {
    setQ(null);
    if (!connected) return;
    let cancelled = false;
    const tick = () => fetch(`${api}/api/mt5/tick?symbol=${encodeURIComponent(symbol)}`, { signal: AbortSignal.timeout(3000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((t: { bid?: number } | null) => { if (!cancelled && t && Number(t.bid) > 0) setQ((c) => ({ ...(c ?? {}), bid: Number(t.bid) })); })
      .catch(() => undefined);
    const load = () => void fetch(`${api}/api/mt5/quotes?symbols=${encodeURIComponent(symbol)}`, { signal: AbortSignal.timeout(4000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { quotes?: { bid?: number; digits?: number; change_pct?: number | null }[] } | null) => {
        const first = d?.quotes?.[0];
        if (cancelled) return;
        if (first && first.bid !== undefined) setQ(first); else void tick();
      })
      .catch(() => void tick());
    load();
    const t = window.setInterval(load, 1500);
    return () => { cancelled = true; window.clearInterval(t); };
  }, [api, symbol, connected]);
  const ch = q?.change_pct;
  return (
    <button className="nv-sym" onClick={onSearch} title="Trocar o ativo (Ctrl+K)" aria-label={`Ativo ${symbol}: trocar`}>
      <SymbolIcon symbol={symbol} size={24} />
      <b className="nv-sym-name">{symbol}</b>
      <span className="nv-sym-px">{q?.bid !== undefined ? br(q.bid, q.digits ?? (q.bid >= 100 ? 2 : 5)) : '—'}</span>
      {ch !== undefined && ch !== null && <span className={`nv-chg ${ch >= 0 ? 'up' : 'dn'}`}>{ch >= 0 ? '+' : ''}{br(ch)}%</span>}
      <ChevronDown size={14} className="nv-dim" />
    </button>
  );
}

const readFavorites = (): Timeframe[] => {
  try {
    const raw = JSON.parse(localStorage.getItem('apex:tf-favorites') ?? 'null') as Timeframe[] | null;
    return Array.isArray(raw) && raw.length ? raw.filter((tf) => tf in timeframeSeconds) : DEFAULT_TF_FAVORITES;
  } catch { return DEFAULT_TF_FAVORITES; }
};

/** Tempos gráficos favoritos (os mesmos da estrela no gráfico) em botões; o atual fica marcado. */
export function TopTimeframes({ value, onChange, chartId }: { value: Timeframe; onChange: (tf: Timeframe) => void; chartId?: string }) {
  const list = [...new Set([...readFavorites(), value])].sort((a, b) => timeframeSeconds[a] - timeframeSeconds[b]);
  return (
    <div className="nv-seg" role="group" aria-label="Tempo gráfico">
      {list.map((tf) => <button key={tf} className={tf === value ? 'on' : ''} aria-pressed={tf === value} title={timeframeLabel(tf)} onClick={() => onChange(tf)}>{tfShort(tf)}</button>)}
      {/* Todos os períodos (e as estrelas dos favoritos): abre o menu do gráfico ativo, aqui embaixo. */}
      <button className="nv-tf-more" aria-label="Todos os períodos" title="Todos os períodos do MT5 (estrela = mostrar aqui)"
        onClick={(event) => { const r = event.currentTarget.getBoundingClientRect(); window.dispatchEvent(new CustomEvent('apex:tf-menu', { detail: { x: r.left, y: r.bottom + 6, id: chartId } })); }}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="M6 9l6 6 6-6" /></svg>
      </button>
    </div>
  );
}

export interface ExecItem { id: string; name: string; color: string; live: LiveAccount | null; day: number | null }

/** Conta(s) que recebem as ordens, com patrimônio e resultado de hoje. Clique mostra os números de cada uma. */
export function ExecCard({ items, onManage }: { items: ExecItem[]; onManage: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);
  if (!items.length) return null;
  const first = items[0];
  const cur = first.live?.currency ?? 'USD';
  const withLive = items.filter((a) => a.live);
  const equity = withLive.length ? withLive.reduce((s, a) => s + (a.live?.equity ?? 0), 0) : null;
  const days = items.filter((a) => a.day !== null);
  const day = days.length ? days.reduce((s, a) => s + (a.day ?? 0), 0) : null;
  const level = (l: LiveAccount) => (l.margin > 0 ? `${br(l.margin_level, 0)}%` : '—');
  return (
    <div className="nv-exec-wrap" ref={ref}>
      <button className="nv-exec" onClick={() => setOpen((v) => !v)} aria-expanded={open} title="Conta que recebe as ordens: clique para ver os números">
        <span className="nv-exec-who"><small>Executando em</small><b><i style={{ background: first.color }} />{first.name}{items.length > 1 && <em>+{items.length - 1}</em>}</b></span>
        <span className="nv-exec-sep" />
        <span className="nv-exec-v nv-exec-eq"><small>Patrimônio{items.length > 1 ? ` · ${items.length} contas` : ''}</small><b>{equity !== null ? money(equity, cur) : '—'}</b></span>
        <span className="nv-exec-v nv-exec-day"><small>Hoje</small><b className={day === null ? '' : day >= 0 ? 'pos' : 'neg'}>{day !== null ? signed(day, cur) : '—'}</b></span>
      </button>
      {open && <div className="b-glass b-menu right nv-exec-menu">
        <div className="b-menu-title">CONTAS QUE RECEBEM AS ORDENS</div>
        {items.map((a) => {
          const l = a.live; const c = l?.currency ?? 'USD';
          return (
            <div key={a.id} className="nv-exec-acc" style={{ '--c': a.color } as CSSProperties}>
              <b><i />{a.name}</b>
              {l ? <dl>
                <dt>Saldo</dt><dd>{money(l.balance, c)}</dd>
                <dt>Patrimônio</dt><dd>{money(l.equity, c)}</dd>
                <dt>Aberto</dt><dd className={l.profit >= 0 ? 'pos' : 'neg'}>{signed(l.profit, c)}</dd>
                <dt>Hoje</dt><dd className={(a.day ?? 0) >= 0 ? 'pos' : 'neg'}>{a.day !== null ? signed(a.day, c) : '—'}</dd>
                <dt>Margem livre</dt><dd>{money(l.margin_free, c)}</dd>
                <dt>Nível</dt><dd>{level(l)}</dd>
              </dl> : <small className="nv-dim">Sem números desta conta agora.</small>}
            </div>
          );
        })}
        <button className="nv-exec-manage" onClick={() => { setOpen(false); onManage(); }}>Escolher as contas na boleta</button>
      </div>}
    </div>
  );
}
