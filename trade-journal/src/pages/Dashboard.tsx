import { useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Eye, EyeOff, TrendingDown, TrendingUp, Zap } from 'lucide-react';
import type { Trade } from '../lib/store';
import { setSettings, useData } from '../lib/store';
import { syncApex } from '../lib/importers';
import { PRESETS, type Filter, type Preset } from '../lib/filters';
import { fmtMoney, fmtNum, fmtPct, insights, isWin, localDay, net, rOf, score, summarize } from '../lib/stats';
import { Columns, Equity, Radar } from '../components/charts';
import MonthCalendar from '../components/MonthCalendar';

const HIDE = 'tj:hide-pnl';

export default function Dashboard({ trades, scoped, filter, setFilter, go }: { trades: Trade[]; scoped: Trade[]; filter: Filter; setFilter: (f: Filter) => void; go: (p: string) => void }) {
  const d = useData(); const cur = d.settings.currency;
  const [hide, setHide] = useState(() => { try { return localStorage.getItem(HIDE) === '1'; } catch { return false; } });
  const [month, setMonth] = useState(() => new Date());
  const [busy, setBusy] = useState('');
  const toggleHide = () => { const v = !hide; setHide(v); try { localStorage.setItem(HIDE, v ? '1' : '0'); } catch { /* ok */ } };
  const s = summarize(trades); const sc = score(trades);
  const wk = new Date(); wk.setHours(0, 0, 0, 0); const last7 = scoped.filter((t) => +new Date(t.open) >= +wk - 6 * 86400000).reduce((a, t) => a + net(t), 0);
  const winRs = trades.filter(isWin).map(rOf).filter((r): r is number => r !== null);
  const avgWinR = winRs.length ? winRs.reduce((a, b) => a + b, 0) / winRs.length : 0;
  const pf = s.profitFactor;
  // esta semana (segunda a sexta)
  const mon = new Date(wk); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7));
  const wTrades = scoped.filter((t) => new Date(t.open) >= mon); const ws = summarize(wTrades);
  const days = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex'].map((k, i) => { const day = new Date(+mon + i * 86400000); const key = localDay(day.toISOString()); return { key: k, net: wTrades.filter((t) => localDay(t.open) === key).reduce((a, t) => a + net(t), 0) }; });
  const weak = [...sc.parts].sort((a, b) => a.value - b.value)[0];
  const ins = insights(trades, d).slice(0, 4);
  const hasApex = d.trades.some((t) => t.source === 'apex');
  const money = (v: number, signed = true) => <span className="pnl">{fmtMoney(v, cur, signed)}</span>;
  const connect = async () => { setSettings({ apexSync: true, apexWeb: true }); setBusy('Buscando no Apex…'); const r = await syncApex(60); setBusy(r.added ? `${r.added} operações trazidas do Apex` : 'Apex ligado. Abra o Apex no PC e as operações entram sozinhas.'); };
  return (
    <div className={`page dash ${hide ? 'hide-pnl' : ''}`}>
      <div className="pg-head"><div><h1>Dashboard</h1><small>{new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })}</small></div></div>
      {!hasApex && !d.settings.hideApexBanner && !window.matchMedia('(pointer: coarse)').matches && (
        <div className="banner"><span className="bn-ic"><Zap size={16} /></span><div><b>Seus trades se registram sozinhos</b><small>{busy || 'Ligue o Apex uma vez: cada operação fechada entra aqui no diário. Grátis, sem internet.'}</small></div><span className="sp" />
          <button className="ghost sm" onClick={() => setSettings({ hideApexBanner: true })}>Agora não</button><button className="primary sm" onClick={() => void connect()}>Conectar Apex</button></div>)}
      <section className="hero">
        <label className="hero-l"><select value={filter.preset} onChange={(e) => setFilter({ ...filter, preset: e.target.value as Preset })}>{PRESETS.filter(([k]) => k !== 'custom').map(([k, l]) => <option key={k} value={k}>P&L {k === 'tudo' ? 'TOTAL' : l.toUpperCase()}</option>)}{filter.preset === 'custom' && <option value="custom">P&L PERSONALIZADO</option>}</select></label>
        <b className={`hero-v ${s.net > 0 ? 'pos' : s.net < 0 ? 'neg' : 'be'}`}>{money(s.net)}</b>
        <div className="hero-chips">
          <span className={`chip ${last7 >= 0 ? 'up' : 'down'}`}>{last7 >= 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}<span className="pnl">{fmtMoney(last7, cur, true)}</span> em 7 dias</span>
          <span className="chip">{s.wins}W / {s.losses}L</span>
          <button className="chip dark" onClick={() => window.dispatchEvent(new Event('tj:plan'))}>Plano pré-mercado <ArrowRight size={12} /></button>
        </div>
      </section>
      <div className="sec-h"><small>DESEMPENHO</small><span className="sp" /><button className="link" onClick={() => go('analises')}>Análises completas →</button><button className="chip" onClick={toggleHide}>{hide ? <Eye size={12} /> : <EyeOff size={12} />} {hide ? 'Mostrar P&L' : 'Ocultar P&L'}</button></div>
      <div className="tiles">
        <div className="tile">
          <div className="tl-h"><small>R médio dos ganhos</small><span className="mini">Fator de lucro <b>{pf === Infinity ? '∞' : fmtNum(pf)}</b></span></div>
          <b className="tl-big">{fmtNum(avgWinR)}R</b>
          <div className="rr-track"><i style={{ left: `${Math.min(100, (avgWinR / 3) * 100)}%` }} /><span>0</span><span>1R</span><span>2R</span><span>3R</span></div>
        </div>
        <div className="tile wl">
          <div className="donut" style={{ ['--p' as string]: String(s.winRate * 100) }}><b>{fmtPct(s.winRate)}</b><small>acerto</small></div>
          <div className="wl-r">
            <div className="tl-h"><small>Ganhos / perdas</small><span className="mini">{s.count} trades</span></div>
            <div className="wl-bar">{s.count > 0 ? <><i className="w" style={{ flex: s.wins || 0.0001 }}>{s.wins}W</i><i className="l" style={{ flex: s.losses || 0.0001 }}>{s.losses}L</i>{s.count - s.wins - s.losses > 0 && <i className="b" style={{ flex: s.count - s.wins - s.losses }}>{s.count - s.wins - s.losses}</i>}</> : <i className="e">0L</i>}</div>
          </div>
        </div>
        <div className="tile">
          <div className="tl-h"><small>Ganho / perda média</small><span className="mini">{s.avgLoss > 0 ? `${fmtNum(s.avgWin / s.avgLoss, 1)} : 1` : '—'}</span></div>
          {(() => { const mx = Math.max(s.avgWin, s.avgLoss) || 1; return <div className="avg-bars"><div><span>Ganho</span><i><em className="p" style={{ width: `${(s.avgWin / mx) * 100}%` }} /></i><b className="pos">{money(s.avgWin, false)}</b></div><div><span>Perda</span><i><em className="n" style={{ width: `${(s.avgLoss / mx) * 100}%` }} /></i><b className="neg">{money(-s.avgLoss, false)}</b></div></div>; })()}
        </div>
      </div>
      <div className="tiles tall">
        <div className="tile"><div className="tl-h"><small>P&L ACUMULADO</small><b className={s.net >= 0 ? 'pos' : 'neg'}>{money(s.net)}</b></div><Equity trades={trades} cur={cur} height={170} /></div>
        <div className="tile"><div className="tl-h"><small>Esta semana</small><span className="mini">{mon.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })} até hoje</span></div>
          <b className={`tl-big ${ws.net > 0 ? 'pos' : ws.net < 0 ? 'neg' : ''}`}>{wTrades.length ? money(ws.net) : '—'}</b>
          <div className="hero-chips l"><span className="chip">Trades {ws.count}</span><span className="chip">Acerto {ws.count ? fmtPct(ws.winRate) : '—'}</span></div>
          <Columns rows={days} cur={cur} height={110} /></div>
        <div className="tile score"><div className="tl-h"><small>NOTA DO TRADER</small><b className="sc-n">{sc.total}</b></div>
          <Radar parts={sc.parts} size={250} />
          {trades.length > 0 && <small className="weak">Ponto fraco: <b>{weak.name} {Math.round(weak.value)}</b></small>}</div>
      </div>
      <div className="grid g-2">
        <div className="tile"><div className="tl-h"><small>CALENDÁRIO</small><span className="cal-nav"><button className="icon xs" onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))} aria-label="Mês anterior"><ChevronLeft size={14} /></button><b>{month.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</b><button className="icon xs" onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))} aria-label="Próximo mês"><ChevronRight size={14} /></button></span></div>
          <MonthCalendar trades={scoped} month={month} compact /></div>
        <div className="tile"><div className="tl-h"><small>ANÁLISE AUTOMÁTICA</small><button className="link" onClick={() => window.dispatchEvent(new CustomEvent('tj:coach', { detail: 'Onde estou perdendo mais dinheiro?' }))}>Perguntar ao coach →</button></div>
          <div className="insights">{ins.map((i) => <div key={i.title} className={`ins t-${i.tone}`}><b>{i.title}</b><p>{i.text}</p></div>)}</div></div>
      </div>
    </div>
  );
}
