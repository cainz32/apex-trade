import { useState } from 'react';
import { ChevronLeft, ChevronRight, SlidersHorizontal } from 'lucide-react';
import type { Trade } from '../lib/store';
import { useData } from '../lib/store';
import { activeCount, type Filter } from '../lib/filters';
import { breakdown, dayKey, fmtDur, fmtMoney, fmtNum, fmtPct, fmtR, holdMin, hourOf, insights, isLoss, isWin, net, rOf, sessionOf, shortMoney, summarize, weekdayOf } from '../lib/stats';
import { Bars, Columns, Equity } from '../components/charts';
import MonthCalendar from '../components/MonthCalendar';
import Reports from './Reports';

const TABS = ['Visão geral', 'Desempenho', 'Tempo', 'Psicologia', 'Insights', 'Risco'] as const;
type Tab = (typeof TABS)[number];
const WD = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export default function Analytics({ trades, filter, onFilters }: { trades: Trade[]; filter: Filter; onFilters: () => void }) {
  const [tab, setTab] = useState<Tab>('Visão geral');
  const n = activeCount(filter);
  return (
    <div className="page">
      <div className="pg-head"><div><h1>Análises</h1><small>{trades.length} trades analisados</small></div></div>
      <div className="an-bar">
        <button className={`ghost sm ${n ? 'on' : ''}`} onClick={onFilters}><SlidersHorizontal size={13} /> Filtros{n ? ` · ${n}` : ''}</button>
        <div className="pillbar">{TABS.map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</div>
        <span className="sp" />
      </div>
      {tab === 'Visão geral' && <Overview trades={trades} />}
      {tab === 'Desempenho' && <Reports trades={trades} />}
      {tab === 'Tempo' && <Time trades={trades} />}
      {tab === 'Psicologia' && <Psych trades={trades} />}
      {tab === 'Insights' && <Ins trades={trades} />}
      {tab === 'Risco' && <Risk trades={trades} />}
    </div>
  );
}

function Tile({ label, children, sub, className = '' }: { label: string; children: React.ReactNode; sub?: React.ReactNode; className?: string }) {
  return <div className={`tile stat ${className}`}><small>{label}</small><b>{children}</b>{sub && <em>{sub}</em>}</div>;
}

function Overview({ trades }: { trades: Trade[] }) {
  const d = useData(); const cur = d.settings.currency; const s = summarize(trades);
  const [month, setMonth] = useState(() => { const last = [...trades].sort((a, b) => b.open.localeCompare(a.open))[0]; return last ? new Date(last.open) : new Date(); });
  return <>
    <div className="stat-grid">
      <Tile label="P&L total" className="wide" sub={<span className="wl-bar thin"><i className="w" style={{ flex: s.wins || 0.001 }} /><i className="l" style={{ flex: s.losses || 0.001 }} /></span>}><span className={s.net >= 0 ? 'pos' : 'neg'}>{fmtMoney(s.net, cur, true)}</span></Tile>
      <Tile label="Acerto"><span className="donut sm" style={{ ['--p' as string]: String(s.winRate * 100) }} />{fmtPct(s.winRate)}</Tile>
      <Tile label="R médio">{fmtR(s.avgR)}</Tile>
      <Tile label="Fator de lucro">{s.profitFactor === Infinity ? '∞' : fmtNum(s.profitFactor)}</Tile>
      <Tile label="Melhor trade"><span className="pos">{fmtMoney(s.best, cur, true)}</span></Tile>
      <Tile label="Pior trade"><span className="neg">{fmtMoney(s.worst, cur)}</span></Tile>
      <Tile label="Sequência de ganhos">{s.maxWinStreak}</Tile>
      <Tile label="Sequência de perdas">{s.maxLossStreak}</Tile>
      <Tile label="Expectativa" sub="por trade"><span className={s.expectancy >= 0 ? 'pos' : 'neg'}>{fmtMoney(s.expectancy, cur, true)}</span></Tile>
    </div>
    <div className="grid g-2">
      <div className="tile"><div className="tl-h"><small>P&L ACUMULADO</small></div><Equity trades={trades} cur={cur} height={260} /></div>
      <div className="tile"><div className="tl-h"><small>CALENDÁRIO DE P&L</small><span className="cal-nav"><button className="icon xs" onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))} aria-label="Mês anterior"><ChevronLeft size={14} /></button><b>{month.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</b><button className="icon xs" onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))} aria-label="Próximo mês"><ChevronRight size={14} /></button></span></div><MonthCalendar trades={trades} month={month} compact /></div>
    </div>
  </>;
}

function Time({ trades }: { trades: Trade[] }) {
  const d = useData(); const cur = d.settings.currency;
  const cells = new Map<string, { n: number; net: number }>();
  for (const t of trades) { const k = `${weekdayOf(t.open)}-${hourOf(t.open)}`; const c = cells.get(k) ?? { n: 0, net: 0 }; c.n++; c.net += net(t); cells.set(k, c); }
  const days = [1, 2, 3, 4, 5, ...(trades.some((t) => [0, 6].includes(weekdayOf(t.open))) ? [6, 0] : [])];
  const hours = trades.length ? (() => { const hs = trades.map((t) => hourOf(t.open)); return Array.from({ length: Math.max(...hs) - Math.min(...hs) + 1 }, (_, i) => Math.min(...hs) + i); })() : [];
  const mx = Math.max(1, ...[...cells.values()].map((c) => Math.abs(c.net)));
  const sessions = (['Ásia', 'Londres', 'Nova York'] as const).map((k) => { const l = trades.filter((t) => sessionOf(t.open) === k); const s = summarize(l); const hw = l.filter(isWin).map(holdMin).filter((x): x is number => x !== null); const hl = l.filter(isLoss).map(holdMin).filter((x): x is number => x !== null); const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null); return { k, s, hw: avg(hw), hl: avg(hl) }; });
  const buckets: [string, (m: number) => boolean][] = [['< 1min', (m) => m < 1], ['1–5min', (m) => m < 5], ['5–15min', (m) => m < 15], ['15–60min', (m) => m < 60], ['1–4h', (m) => m < 240], ['> 4h', () => true]];
  const byHold = buckets.map(([k]) => ({ key: k, net: 0 }));
  for (const t of trades) { const m = holdMin(t); if (m === null) continue; const i = buckets.findIndex(([, f]) => f(m)); byHold[i].net += net(t); }
  return <>
    <div className="tile"><div className="tl-h"><small>HORA × DIA DA SEMANA</small><span className="mini">horário do seu PC · verde ganha, vermelho perde</span></div>
      {!trades.length ? <div className="empty">Sem trades com esses filtros.</div> : <div className="heat" style={{ gridTemplateColumns: `44px repeat(${hours.length}, 1fr) 70px` }}>
        <span />{hours.map((h) => <small key={h}>{String(h).padStart(2, '0')}</small>)}<span />
        {days.map((wd) => { const row = trades.filter((t) => weekdayOf(t.open) === wd).reduce((s, t) => s + net(t), 0); return [<small key={`l${wd}`}>{WD[wd]}</small>, ...hours.map((h) => { const c = cells.get(`${wd}-${h}`); const a = c ? 0.15 + 0.85 * Math.min(1, Math.abs(c.net) / mx) : 0; return <i key={`${wd}-${h}`} title={c ? `${WD[wd]} ${h}h · ${c.n} trades · ${fmtMoney(c.net, cur, true)}` : ''} style={c ? { background: `rgba(var(${c.net >= 0 ? '--pos-rgb' : '--neg-rgb'}), ${a})` } : undefined} />; }), <b key={`r${wd}`} className={row >= 0 ? 'pos' : 'neg'}>{shortMoney(row)}</b>]; })}
      </div>}
    </div>
    <div className="grid g-2">
      <div className="tile"><div className="tl-h"><small>SESSÕES</small><span className="mini">tempo segurando: ganhos × perdas</span></div>
        <div className="tbl-x"><table className="tbl"><thead><tr><th>Sessão</th><th>Trades</th><th>Acerto</th><th>Resultado</th><th>Ganho dura</th><th>Perda dura</th></tr></thead>
          <tbody>{sessions.map(({ k, s, hw, hl }) => <tr key={k}><td><b>{k}</b></td><td>{s.count}</td><td>{fmtPct(s.winRate)}</td><td className={s.net >= 0 ? 'pos' : 'neg'}><b>{fmtMoney(s.net, cur, true)}</b></td><td>{hw !== null ? fmtDur(hw) : '—'}</td><td className={hw !== null && hl !== null && hl > hw ? 'neg' : ''}>{hl !== null ? fmtDur(hl) : '—'}</td></tr>)}</tbody></table></div>
        <p className="muted small">Se as perdas ficam abertas mais tempo que os ganhos, você está segurando loss e cortando lucro.</p></div>
      <div className="tile"><div className="tl-h"><small>P&L POR TEMPO SEGURANDO</small></div><Columns rows={byHold} cur={cur} height={190} /></div>
    </div>
  </>;
}

function Psych({ trades }: { trades: Trade[] }) {
  const d = useData(); const cur = d.settings.currency;
  const yes = summarize(trades.filter((t) => t.planFollowed === true)); const no = summarize(trades.filter((t) => t.planFollowed === false));
  const sorted = [...trades].sort((a, b) => a.open.localeCompare(b.open));
  const after = sorted.filter((t, i) => i > 0 && dayKey(sorted[i - 1].open) === dayKey(t.open) && isLoss(sorted[i - 1])); const af = summarize(after);
  const mood = [1, 2, 3, 4, 5].map((m) => ({ key: ['😫', '😕', '😐', '🙂', '😄'][m - 1], net: trades.filter((t) => d.diary[dayKey(t.open)]?.mood === m).reduce((s, t) => s + net(t), 0) }));
  const stars = [1, 2, 3, 4, 5].map((r) => ({ key: '★'.repeat(r), net: trades.filter((t) => t.rating === r).reduce((s, t) => s + net(t), 0) }));
  return <>
    <p className="an-lead">Como a sua cabeça aparece nos números.</p>
    <div className="stat-grid">
      <Tile label="Seguindo o plano" sub={`${yes.count} trades · ${fmtPct(yes.winRate)}`}><span className={yes.expectancy >= 0 ? 'pos' : 'neg'}>{fmtMoney(yes.expectancy, cur, true)}</span><small> /trade</small></Tile>
      <Tile label="Fora do plano" sub={`${no.count} trades · ${fmtPct(no.winRate)}`}><span className={no.expectancy >= 0 ? 'pos' : 'neg'}>{fmtMoney(no.expectancy, cur, true)}</span><small> /trade</small></Tile>
      <Tile label="Logo depois de um loss" sub={`${af.count} trades · ${fmtPct(af.winRate)}`}><span className={af.net >= 0 ? 'pos' : 'neg'}>{fmtMoney(af.net, cur, true)}</span></Tile>
      <Tile label="Trades com erro" sub={fmtMoney(trades.filter((t) => t.mistakes.length).reduce((s, t) => s + net(t), 0), cur, true)}>{trades.filter((t) => t.mistakes.length).length}</Tile>
    </div>
    <div className="grid g-2">
      <div className="tile"><div className="tl-h"><small>EMOÇÕES NEGATIVAS E POSITIVAS</small></div><Bars rows={breakdown(trades.filter((t) => t.emotion), (t) => t.emotion ?? '').map((r) => ({ ...r, sub: `${r.count} trades · ${fmtPct(r.winRate)}` }))} cur={cur} /></div>
      <div className="tile"><div className="tl-h"><small>ERROS QUE CUSTAM</small></div><Bars rows={breakdown(trades.filter((t) => t.mistakes.length), (t) => t.mistakes).sort((a, b) => a.net - b.net).map((r) => ({ ...r, sub: `${r.count} trades` }))} cur={cur} /></div>
    </div>
    <div className="grid g-2">
      <div className="tile"><div className="tl-h"><small>A VIDA E O SEU TRADING</small><span className="mini">humor marcado no diário do dia</span></div><Columns rows={mood} cur={cur} height={170} /></div>
      <div className="tile"><div className="tl-h"><small>NOTA QUE VOCÊ DEU × RESULTADO</small></div><Columns rows={stars} cur={cur} height={170} /></div>
    </div>
  </>;
}

function Ins({ trades }: { trades: Trade[] }) {
  const d = useData(); const list = insights(trades, d);
  return <div className="ins-grid">{list.map((i) => <div key={i.title} className={`tile ins-card t-${i.tone}`}><small>{i.tone === 'bad' ? 'VAZAMENTO' : i.tone === 'good' ? 'PONTO FORTE' : 'DICA'}</small><b>{i.title}</b><p>{i.text}</p><button className="link" onClick={() => window.dispatchEvent(new CustomEvent('tj:coach', { detail: i.tone === 'good' ? 'Qual é o meu melhor cenário?' : 'Onde estou perdendo mais dinheiro?' }))}>Perguntar ao coach →</button></div>)}</div>;
}

function Risk({ trades }: { trades: Trade[] }) {
  const d = useData(); const cur = d.settings.currency; const s = summarize(trades);
  const list = [...trades].sort((a, b) => a.open.localeCompare(b.open));
  let eq = 0, peak = 0; const dd = list.map((t) => { eq += net(t); peak = Math.max(peak, eq); return eq - peak; });
  const W = 1000, H = 160, mn = Math.min(-1, ...dd);
  const pts = dd.map((v, i) => `${((i + 1) / Math.max(1, dd.length)) * W},${(v / mn) * (H - 8)}`).join(' ');
  const rs = trades.map(rOf).filter((r): r is number => r !== null);
  const rb: [string, (r: number) => boolean][] = [['< −2R', (r) => r < -2], ['−2 a −1', (r) => r < -1], ['−1 a 0', (r) => r < 0], ['0 a 1', (r) => r < 1], ['1 a 2', (r) => r < 2], ['2 a 3', (r) => r < 3], ['> 3R', () => true]];
  const hist = rb.map(([k]) => ({ key: k, net: 0 })); for (const r of rs) { const i = rb.findIndex(([, f]) => f(r)); hist[i].net += 1; }
  const risks = trades.map((t) => t.risk ?? 0).filter((x) => x > 0); const avgRisk = risks.length ? risks.reduce((a, b) => a + b, 0) / risks.length : 0;
  const sd = risks.length ? Math.sqrt(risks.reduce((a, b) => a + (b - avgRisk) ** 2, 0) / risks.length) : 0;
  const worst = [...trades].sort((a, b) => net(a) - net(b)).slice(0, 5);
  return <>
    <div className="stat-grid">
      <Tile label="Maior queda"><span className="neg">{fmtMoney(-s.maxDD, cur)}</span></Tile>
      <Tile label="Sequência de perdas">{s.maxLossStreak}</Tile>
      <Tile label="Risco médio por trade" sub={risks.length ? `variação ±${fmtMoney(sd, cur)}` : 'preencha o risco nos trades'}>{risks.length ? fmtMoney(avgRisk, cur) : '—'}</Tile>
      <Tile label="Risco constante?" sub="quanto menor a variação, melhor">{risks.length ? (sd / (avgRisk || 1) < 0.25 ? 'Sim' : sd / (avgRisk || 1) < 0.6 ? 'Mais ou menos' : 'Não') : '—'}</Tile>
    </div>
    <div className="tile"><div className="tl-h"><small>QUEDA A PARTIR DO TOPO</small><span className="mini">quanto abaixo do seu melhor saldo você estava em cada trade</span></div>
      {dd.length > 1 ? <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ width: '100%', height: H }}><polygon points={`0,0 ${pts} ${W},0`} fill="rgba(var(--neg-rgb), .22)" /><polyline points={`0,0 ${pts}`} fill="none" stroke="var(--neg)" strokeWidth="2" vectorEffect="non-scaling-stroke" /></svg> : <div className="empty">Precisa de 2 ou mais trades.</div>}</div>
    <div className="grid g-2">
      <div className="tile"><div className="tl-h"><small>DISTRIBUIÇÃO DE R</small><span className="mini">nº de trades em cada faixa</span></div>{rs.length ? <div className="hist">{hist.map((h, i) => <div key={h.key}><i className={i < 3 ? 'n' : 'p'} style={{ height: `${(h.net / Math.max(1, ...hist.map((x) => x.net))) * 100}%` }} /><b>{h.net}</b><small>{h.key}</small></div>)}</div> : <div className="empty">Preencha o risco (US$) dos trades para ver o R.</div>}</div>
      <div className="tile"><div className="tl-h"><small>MAIORES PERDAS</small></div>
        <table className="tbl"><tbody>{worst.map((t) => <tr key={t.id}><td>{new Date(t.open).toLocaleDateString('pt-BR')}</td><td><b>{t.symbol}</b></td><td>{t.setup ?? '—'}</td><td>{t.mistakes.join(', ') || '—'}</td><td className="neg"><b>{fmtMoney(net(t), cur)}</b></td></tr>)}</tbody></table></div>
    </div>
  </>;
}
