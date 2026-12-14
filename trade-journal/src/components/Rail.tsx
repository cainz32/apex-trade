import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronsRight, Pencil, TrendingDown, TrendingUp } from 'lucide-react';
import { setDiary, setSettings, todayKey, useData, type DiaryDay, type Trade } from '../lib/store';
import { fmtMoney, fmtR, isLoss, isWin, localDay, net, rOf, sessionOf } from '../lib/stats';

function Sec({ title, extra, children, open: o = true }: { title: string; extra?: React.ReactNode; children: React.ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(o);
  return (
    <section className="rl-sec">
      <header><button className="rl-t" onClick={() => setOpen(!open)}><ChevronDown size={12} className={open ? '' : 'rot'} />{title}</button>{extra}</header>
      {open && children}
    </section>
  );
}

/** Coluna da direita: plano pré-mercado, checklist, sessão de hoje e últimos trades. */
export default function Rail({ trades, onTrade, onClose }: { trades: Trade[]; onTrade: (t: Trade) => void; onClose: () => void }) {
  const d = useData(); const cur = d.settings.currency; const day = todayKey();
  const dd: DiaryDay = d.diary[day] ?? { date: day };
  const [editPlan, setEditPlan] = useState(false);
  const [editList, setEditList] = useState(false);
  const planRef = useRef<HTMLDivElement>(null);
  useEffect(() => { const fn = () => { setEditPlan(true); planRef.current?.scrollIntoView({ behavior: 'smooth' }); }; window.addEventListener('tj:plan', fn); return () => window.removeEventListener('tj:plan', fn); }, []);
  const hasPlan = Boolean(dd.bias || dd.levels || dd.reminder || dd.avoid || dd.plan);
  const checks = dd.checks ?? []; const list = d.settings.checklist;
  const todays = trades.filter((t) => localDay(t.open) === day);
  const tNet = todays.reduce((s, t) => s + net(t), 0); const w = todays.filter(isWin).length; const l = todays.filter(isLoss).length;
  const ruleOk = todays.every((t) => t.planFollowed !== false && !t.mistakes.length);
  const recent = [...trades].sort((a, b) => b.open.localeCompare(a.open)).slice(0, 12);
  const now = new Date(); const ses = sessionOf(now.toISOString());
  return (
    <aside className="rail panel">
      <header className="pn-h"><button className="icon xs" onClick={onClose} aria-label="Recolher"><ChevronsRight size={14} /></button><span className="muted">{now.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</span></header>
      <div ref={planRef}>
        <Sec title={`O PLANO · ${ses.toUpperCase()}`} extra={<button className="link sm" onClick={() => setEditPlan(!editPlan)}>{editPlan ? 'Pronto' : 'Escrever'}</button>}>
          {editPlan ? (
            <div className="rl-form">
              <div className="seg xs">{(['Alta', 'Neutro', 'Baixa'] as const).map((b) => <button key={b} className={dd.bias === b ? `on ${b === 'Alta' ? 'buy' : b === 'Baixa' ? 'sell' : ''}` : ''} onClick={() => setDiary(day, { bias: dd.bias === b ? undefined : b })}>{b}</button>)}</div>
              <label>Níveis-chave<textarea rows={2} value={dd.levels ?? ''} onChange={(e) => setDiary(day, { levels: e.target.value })} placeholder="FVG 4h 25.912–25.940 · Máx. de ontem" /></label>
              <label>Lembrete da regra<textarea rows={2} value={dd.reminder ?? ''} onChange={(e) => setDiary(day, { reminder: e.target.value })} placeholder="Parcial no 1R, segunda entrada não." /></label>
              <label>Evitar<textarea rows={2} value={dd.avoid ?? ''} onChange={(e) => setDiary(day, { avoid: e.target.value })} placeholder="Segurar o runner depois que o motivo mudou." /></label>
            </div>
          ) : hasPlan ? (
            <div className="rl-plan">
              {dd.bias && <div className="rl-kv"><span>Viés</span><span className={`pill ${dd.bias === 'Alta' ? 'up' : dd.bias === 'Baixa' ? 'down' : ''}`}>{dd.bias === 'Alta' ? <TrendingUp size={11} /> : dd.bias === 'Baixa' ? <TrendingDown size={11} /> : null}{dd.bias}</span></div>}
              {dd.levels && <><small>NÍVEIS-CHAVE</small><p>{dd.levels}</p></>}
              {dd.reminder && <><small>LEMBRETE DA REGRA</small><p>{dd.reminder}</p></>}
              {dd.avoid && <><small>EVITAR</small><p>{dd.avoid}</p></>}
              {!dd.levels && !dd.reminder && !dd.avoid && dd.plan && <p>{dd.plan}</p>}
            </div>
          ) : <p className="pn-empty">Nenhum plano pré-mercado ainda.</p>}
        </Sec>
      </div>
      <Sec title="CHECKLIST" extra={<span className="rl-x"><span className="muted">{checks.filter((i) => i < list.length).length}/{list.length}</span><button className="icon xs" onClick={() => setEditList(!editList)} aria-label="Editar checklist">{editList ? <Check size={12} /> : <Pencil size={12} />}</button></span>}>
        {editList ? <textarea className="rl-edit" rows={6} defaultValue={list.join('\n')} onBlur={(e) => { setSettings({ checklist: e.target.value.split('\n').map((x) => x.trim()).filter(Boolean) }); setDiary(day, { checks: [] }); }} placeholder="Uma pergunta por linha" />
          : <div className="rl-checks">{list.map((q, i) => { const on = checks.includes(i); return <button key={i} className={on ? 'on' : ''} onClick={() => setDiary(day, { checks: on ? checks.filter((x) => x !== i) : [...checks, i] })}><i>{on && <Check size={10} />}</i><span>{q}</span></button>; })}</div>}
      </Sec>
      <Sec title="SESSÃO" extra={<span className="muted">{w}W / {l}L</span>}>
        <div className="rl-ses"><b className={tNet > 0 ? 'pos' : tNet < 0 ? 'neg' : ''}>{todays.length ? fmtMoney(tNet, cur, true) : '—'}</b><div><span>Regras seguidas</span><span className={todays.length ? (ruleOk ? 'ok' : 'neg') : 'muted'}>{todays.length ? (ruleOk ? '✓ Sim' : '✕ Não') : '—'}</span></div></div>
      </Sec>
      <Sec title="TRADES RECENTES">
        {!recent.length && <p className="pn-empty">Nada registrado ainda.</p>}
        <div className="rl-trades">{recent.map((t) => (
          <button key={t.id} onClick={() => onTrade(t)}>
            <span className={`arr ${t.side === 'Compra' ? 'up' : 'down'}`}>{t.side === 'Compra' ? '↗' : '↘'}</span>
            <span className="rt-m"><b>{t.symbol}</b><small>{t.setup ?? (d.accounts.find((a) => a.id === t.accountId)?.name ?? '')}{rOf(t) !== null && <> · {fmtR(rOf(t))}</>}</small></span>
            <span className="rt-v"><b className={net(t) >= 0 ? 'pos' : 'neg'}>{fmtMoney(net(t), cur, true)}</b><small>{new Date(t.open).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</small></span>
          </button>))}</div>
      </Sec>
    </aside>
  );
}
