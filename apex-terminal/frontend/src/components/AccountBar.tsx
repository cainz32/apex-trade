import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';

/** Números da conta agora (como a aba Negociação do MT5). Chegam pelo canal ao vivo a cada ~0,4 s. */
export interface LiveAccount {
  currency: string; balance: number; equity: number; profit: number;
  margin: number; margin_free: number; margin_level: number; leverage: number;
}

type Field = 'balance' | 'equity' | 'profit' | 'margin' | 'margin_free' | 'margin_level';
const FIELDS: [Field, string, string][] = [
  ['balance', 'Saldo', 'Saldo: só muda quando uma operação fecha'],
  ['equity', 'Patrimônio', 'Patrimônio (equity): saldo + resultado das posições abertas'],
  ['profit', 'Flutuante', 'Resultado das posições abertas agora'],
  ['margin', 'Margem', 'Margem usada pelas posições abertas'],
  ['margin_free', 'Livre', 'Margem livre: quanto ainda dá para usar'],
  ['margin_level', 'Nível', 'Nível de margem = patrimônio ÷ margem usada. Abaixo de ~100% a corretora pode fechar posições (stop out).'],
];
const KEY = 'apex:account-bar:v1';
const DEFAULT: Field[] = ['balance', 'equity', 'profit', 'margin', 'margin_free', 'margin_level'];
const load = (): Field[] => {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Field[] | null; return Array.isArray(v) ? v.filter((f) => FIELDS.some(([k]) => k === f)) : DEFAULT; } catch { return DEFAULT; }
};

const fmt = (v: number) => v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export interface AccountLive { id: string; name: string; color: string; live: LiveAccount | null; /** Conta só de gráfico (ex.: OANDA): sem números. */ chartOnly?: boolean }

export type AccountsView = 'pills' | 'strip' | 'summary';
export const ACCOUNTS_VIEW_KEY = 'apex:accounts-view';
export const loadAccountsView = (): AccountsView => {
  try { const v = localStorage.getItem(ACCOUNTS_VIEW_KEY); return v === 'strip' || v === 'summary' ? v : 'pills'; } catch { return 'pills'; }
};
const signedFmt = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.abs(v))}`;
const tone = (v: number) => (v > 0 ? 'pos' : v < 0 ? 'neg' : undefined);
const levelOf = (l: LiveAccount | null) => (l && l.margin > 0 ? l.margin_level : null);
const levelTone = (lvl: number | null) => (lvl === null ? undefined : lvl < 150 ? 'neg' : lvl < 300 ? 'warn' : undefined);
const levelText = (lvl: number | null) => (lvl === null ? '—' : `${lvl.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}%`);

/** Tabela com todas as contas (aparece ao clicar nas opções compactas). */
function AccountsTable({ items }: { items: AccountLive[] }) {
  return (
    <table className="acc-table">
      <thead><tr><th>Conta</th><th>Saldo</th><th>Patrimônio</th><th>Flutuante</th><th>Margem</th><th>Livre</th><th>Nível</th></tr></thead>
      <tbody>{items.map((a) => { const l = a.chartOnly ? null : a.live; const lvl = levelOf(l); if (a.chartOnly) return (
        <tr key={a.id} style={{ '--acct': a.color } as CSSProperties}><td><i className="acc-dot" />{a.name}</td><td colSpan={6} className="acc-chart-only">só gráfico</td></tr>); return (
        <tr key={a.id} style={{ '--acct': a.color } as CSSProperties}>
          <td><i className="acc-dot" />{a.name}</td>
          <td>{l ? fmt(l.balance) : '…'}</td><td>{l ? fmt(l.equity) : '…'}</td>
          <td className={l ? tone(l.profit) : undefined}>{l ? signedFmt(l.profit) : '…'}</td>
          <td>{l ? fmt(l.margin) : '…'}</td><td>{l ? fmt(l.margin_free) : '…'}</td>
          <td className={levelTone(lvl)}>{levelText(lvl)}</td>
        </tr>); })}</tbody>
    </table>
  );
}

function ViewPicker({ view, onView }: { view: AccountsView; onView: (v: AccountsView) => void }) {
  return (
    <div className="acc-view-pick" role="radiogroup" aria-label="Como mostrar as contas">
      {([['pills', 'Compacto'], ['strip', 'Faixa embaixo'], ['summary', 'Resumo']] as [AccountsView, string][]).map(([v, label]) => (
        <button key={v} role="radio" aria-checked={view === v} className={view === v ? 'on' : ''} onClick={() => onView(v)}>{label}</button>
      ))}
    </div>
  );
}

/** Várias contas no topo. Três jeitos: compacto (pílulas), faixa embaixo (como a aba Negociação do MT5) ou resumo. */
function MultiBar({ items: all, view, onView }: { items: AccountLive[]; view: AccountsView; onView: (v: AccountsView) => void }) {
  const [open, setOpen] = useState(false);
  // Só as contas de operação aparecem; as "só gráfico" ficam só na tabela (clique), marcadas.
  const items = all.filter((a) => !a.chartOnly);
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => { if (!(event.target instanceof Element && event.target.closest('.acc-multi'))) setOpen(false); };
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  }, [open]);
  const panel = open && <div className="b-glass b-menu right acc-multi-panel"><div className="b-menu-title">CONTAS AGORA</div><AccountsTable items={all} /><ViewPicker view={view} onView={(v) => { onView(v); setOpen(false); }} /></div>;
  if (view === 'summary') {
    const live = items.filter((a) => !a.chartOnly).map((a) => a.live).filter(Boolean) as LiveAccount[];
    const equity = live.reduce((s, l) => s + l.equity, 0); const profit = live.reduce((s, l) => s + l.profit, 0);
    const worst = items.map((a) => levelOf(a.live)).filter((v): v is number => v !== null).sort((x, y) => x - y)[0] ?? null;
    return (
      <div className="acc-bar acc-multi acc-summary">
        <button className="acc-bar-items" onClick={() => setOpen((v) => !v)} title="Clique para ver cada conta">
          <span className="acc-dots">{items.map((a) => <i key={a.id} style={{ background: a.color }} />)}</span>
          <span className="acc-item"><small>{items.length} contas · patrim.</small><b>{fmt(equity)}</b></span>
          <span className="acc-item"><small>Flutuante</small><b className={tone(profit)}>{signedFmt(profit)}</b></span>
          <span className="acc-item"><small>Pior nível</small><b className={levelTone(worst)}>{levelText(worst)}</b></span>
        </button>
        {panel}
      </div>
    );
  }
  if (view === 'strip') {
    return (
      <div className="acc-bar acc-multi">
        <button className="acc-bar-items acc-strip-toggle" onClick={() => setOpen((v) => !v)} title="Contas na faixa embaixo · clique para ver todos os números">
          <span className="acc-dots">{items.map((a) => <i key={a.id} style={{ background: a.color }} />)}</span><small>{items.length} contas</small>
        </button>
        {panel}
      </div>
    );
  }
  return (
    <div className="acc-bar acc-multi acc-pills">
      <button className="acc-bar-items" onClick={() => setOpen((v) => !v)} title="Clique para ver todos os números de cada conta">
        {items.map((a) => { const l = a.live; const lvl = levelOf(l); if (a.chartOnly) return (
          <span key={a.id} className="acc-pill acc-pill-chart" style={{ '--acct': a.color } as CSSProperties} title={`${a.name}: só gráfico (sem saldo)`}><i className="acc-pill-name">{a.name}</i><small>gráfico</small></span>); return (
          <span key={a.id} className="acc-pill" style={{ '--acct': a.color } as CSSProperties}>
            <i className="acc-pill-name">{a.name}</i>
            <b>{l ? fmt(l.equity) : '…'}</b>
            <small className={l ? tone(l.profit) : undefined}>{l ? signedFmt(l.profit) : ''}</small>
            {lvl !== null && lvl < 300 && <small className={levelTone(lvl)}>{levelText(lvl)}</small>}
          </span>); })}
      </button>
      {panel}
    </div>
  );
}

/** Faixa de contas embaixo do topo (opção "Faixa embaixo"): todos os números, como a aba Negociação do MT5. */
export function AccountsStrip({ items: all }: { items: AccountLive[] }) {
  const items = all.filter((a) => !a.chartOnly);
  return (
    <div className="b-glass acc-strip" role="group" aria-label="Contas agora">
      {items.map((a) => { const l = a.live; const lvl = levelOf(l); if (a.chartOnly) return (
        <div key={a.id} className="acc-strip-item" style={{ '--acct': a.color } as CSSProperties}><i className="acc-strip-name">{a.name}</i><span><small>só gráfico</small></span></div>); return (
        <div key={a.id} className="acc-strip-item" style={{ '--acct': a.color } as CSSProperties}>
          <i className="acc-strip-name">{a.name}</i>
          <span className="acc-strip-bal"><small>Saldo</small><b>{l ? fmt(l.balance) : '…'}</b></span>
          <span><small>Patrimônio</small><b>{l ? fmt(l.equity) : '…'}</b></span>
          <span><small>Flutuante</small><b className={l ? tone(l.profit) : undefined}>{l ? signedFmt(l.profit) : '…'}</b></span>
          <span className="acc-strip-opt"><small>Margem</small><b>{l ? fmt(l.margin) : '…'}</b></span>
          <span className="acc-strip-opt"><small>Livre</small><b>{l ? fmt(l.margin_free) : '…'}</b></span>
          <span><small>Nível</small><b className={levelTone(lvl)}>{levelText(lvl)}</b></span>
        </div>); })}
    </div>
  );
}

export default function AccountBar({ live, multi, view = 'pills', onView, chartOnly = false, onChartOnly }: { live: LiveAccount | null; multi?: AccountLive[]; view?: AccountsView; onView?: (v: AccountsView) => void; chartOnly?: boolean; onChartOnly?: (on: boolean) => void }) {
  if (multi && multi.length > 1) {
    const trading = multi.filter((a) => !a.chartOnly);
    if (trading.length === 1) { const only = trading[0]; return <SingleBar live={only.live} chartOnly={false} />; }
    if (!trading.length) return <SingleBar live={live} chartOnly onChartOnly={onChartOnly} />;
    return <MultiBar items={multi} view={view} onView={onView ?? (() => undefined)} />;
  }
  return <SingleBar live={live} chartOnly={chartOnly} onChartOnly={onChartOnly} />;
}

function SingleBar({ live, chartOnly, onChartOnly }: { live: LiveAccount | null; chartOnly: boolean; onChartOnly?: (on: boolean) => void }) {
  const [fields, setFields] = useState<Field[]>(load);
  const [menu, setMenu] = useState(false);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(fields)); } catch { /* sem armazenamento */ } }, [fields]);
  useEffect(() => {
    if (!menu) return;
    const close = (event: Event) => { if (!(event.target instanceof Element && event.target.closest('.acc-bar'))) setMenu(false); };
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  }, [menu]);
  if (!live) return null;

  const cur = live.currency === 'USD' ? 'US$' : live.currency;
  const value = (f: Field): { text: string; tone?: string } => {
    if (f === 'margin_level') {
      if (live.margin <= 0) return { text: '—' };
      const lvl = live.margin_level;
      return { text: `${lvl.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}%`, tone: lvl < 150 ? 'neg' : lvl < 400 ? 'warn' : undefined };
    }
    if (f === 'profit') return { text: `${live.profit > 0 ? '+' : live.profit < 0 ? '−' : ''}${fmt(Math.abs(live.profit))}`, tone: live.profit > 0 ? 'pos' : live.profit < 0 ? 'neg' : undefined };
    if (f === 'equity') return { text: fmt(live.equity), tone: live.equity > live.balance + 0.005 ? 'pos' : live.equity < live.balance - 0.005 ? 'neg' : undefined };
    return { text: fmt(live[f]) };
  };
  const shown = FIELDS.filter(([k]) => fields.includes(k));

  const chartOnlyRow = onChartOnly && <button className={`sync-row ${chartOnly ? 'selected' : ''}`} onClick={() => onChartOnly(!chartOnly)}>
    Só gráfico (esconder os números desta conta)<span className={`sync-switch ${chartOnly ? 'on' : ''}`} aria-hidden="true" /></button>;
  if (chartOnly) return (
    <div className="acc-bar acc-bar-hidden" role="group" aria-label="Conta só de gráfico">
      <button className="b-icon acc-chart-only-btn" onClick={() => setMenu((v) => !v)} title="Conta só de gráfico: os números dela não aparecem. Clique para mostrar de novo." aria-label="Conta só de gráfico (números escondidos)">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8M9.9 5.1A10 10 0 0112 5c6 0 9.5 7 9.5 7a17 17 0 01-3.2 4M6.1 6.1A17 17 0 002.5 12S6 19 12 19a9.8 9.8 0 004.4-1" /></svg>
      </button>
      {menu && <div className="b-glass b-menu right acc-menu"><div className="b-menu-title">ESTA CONTA</div>{chartOnlyRow}</div>}
    </div>
  );
  return (
    <div className="acc-bar" role="group" aria-label="Conta agora">
      <button className="acc-bar-items" onClick={() => setMenu((v) => !v)} title={`Valores em ${cur} · alavancagem 1:${live.leverage} · clique para escolher o que mostrar`}>
        {shown.map(([k, label, tip]) => {
          const v = value(k);
          return <span key={k} className={`acc-item acc-${k}`} title={tip}><small>{label}</small><b className={v.tone}>{v.text}</b></span>;
        })}
        {!shown.length && <span className="acc-item"><small>Conta</small><b>{cur}</b></span>}
      </button>
      {menu && <div className="b-glass b-menu right acc-menu">
        {chartOnlyRow}
        <div className="b-menu-title">MOSTRAR NO TOPO ({cur})</div>
        {FIELDS.map(([k, label]) => (
          <button key={k} className={`sync-row ${fields.includes(k) ? 'selected' : ''}`} onClick={() => setFields((list) => (list.includes(k) ? list.filter((x) => x !== k) : DEFAULT.filter((x) => x === k || list.includes(x))))}>
            {label}<span className={`sync-switch ${fields.includes(k) ? 'on' : ''}`} aria-hidden="true" />
          </button>
        ))}
      </div>}
    </div>
  );
}
