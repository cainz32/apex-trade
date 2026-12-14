import { useEffect, useMemo, useRef, useState } from 'react';
import type { Candle, HistoryTrade } from '../lib/types';
import { loadGuard } from '../lib/guard';
import SymbolIcon from '../components/SymbolIcon';
import BrainChart, { type Phase } from './BrainChart';
import {
  EXEC_ERRORS, MGMT_ERRORS, MGMT_GOOD, MOODS, STATE_ERRORS, autoChecks, checkLabel, emptyReview, fmtRR, plannedRR, rrOf, loadTradeBars, metricsFor, processScore,
  type BrainAccount, type DayClose, type Grade, type Playbook, type Review, type TradeMetrics,
} from './data';

const STEPS = ['Contexto', 'Setup', 'Execução', 'Gestão', 'Estado', 'Erros', 'Veredito', 'Lição'] as const;
const money = (v: number) => `${v >= 0 ? '+' : '−'}US$ ${Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const rFmt = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2).replace('.', ',')}R`);
const tone = (v: number | null | undefined) => (v === null || v === undefined ? '' : v > 0 ? 'pos' : v < 0 ? 'neg' : '');
export const dayKeyOf = (serverTime: number, offset: number) => new Date((serverTime - offset) * 1000).toLocaleDateString('sv-SE');
const hm = (serverTime: number, offset: number) => new Date((serverTime - offset) * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const dayLabel = (key: string) => { const [y, m, d] = key.split('-').map(Number); const w = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][new Date(y, m - 1, d).getDay()]; return `${w}, ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`; };
const digitsOf = (p: number) => { const s = String(p); const i = s.indexOf('.'); return i < 0 ? 2 : Math.min(5, Math.max(2, s.length - i - 1)); };

interface Props {
  account: BrainAccount;
  trades: HistoryTrade[];
  reviews: Record<string, Review>;
  onReview: (position: number, r: Review) => void;
  days: Record<string, DayClose>;
  onDay: (key: string, d: DayClose) => void;
  playbook: Playbook;
  /** Abrir um dia (e um trade) vindo da Evolução ou dos Casos. */
  focus?: { day: string; position?: number; n: number } | null;
}

/** Revisão: operação por operação, com o gráfico em 3 fases e um roteiro curto. */
export default function ReviewView({ account, trades, reviews, onReview, days, onDay, playbook, focus }: Props) {
  const off = account.offset;
  const dayKeys = useMemo(() => Array.from(new Set(trades.map((t) => dayKeyOf(t.close_time, off)))).sort(), [trades, off]);
  const [day, setDay] = useState<string | null>(null);
  useEffect(() => { if (!day || !dayKeys.includes(day)) setDay(dayKeys[dayKeys.length - 1] ?? null); }, [dayKeys, day]);
  const dayTrades = useMemo(() => trades.filter((t) => dayKeyOf(t.close_time, off) === day), [trades, day, off]);
  const [sel, setSel] = useState<number | null>(null);
  const [closing, setClosing] = useState(false);
  useEffect(() => { if (!dayTrades.some((t) => t.position === sel)) setSel(dayTrades.find((t) => !reviews[t.position]?.reviewedAt)?.position ?? dayTrades[0]?.position ?? null); }, [dayTrades]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (focus) { setDay(focus.day); if (focus.position !== undefined) setSel(focus.position); setClosing(false); } }, [focus]);
  const trade = dayTrades.find((t) => t.position === sel) ?? null;

  // velas do trade (cache por trade+período) e H4 para a checagem automática do viés
  const [tf, setTf] = useState('M5');
  const cache = useRef(new Map<string, Candle[]>());
  const [bars, setBars] = useState<Candle[]>([]);
  const [h4, setH4] = useState<Candle[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!trade) { setBars([]); return; }
    let cancelled = false;
    const get = async (frame: string) => {
      const key = `${account.api}|${trade.position}|${frame}`;
      if (cache.current.has(key)) return cache.current.get(key)!;
      const data = await loadTradeBars(account.api, trade.symbol, frame, trade.open_time, trade.close_time);
      if (data.length) cache.current.set(key, data);
      return data;
    };
    setLoading(true);
    void Promise.all([get(tf), get('H4')]).then(([b, h]) => { if (!cancelled) { setBars(b); setH4(h); setLoading(false); } });
    return () => { cancelled = true; };
  }, [trade, tf, account.api]);
  const metrics: TradeMetrics | null = useMemo(() => (trade && bars.length ? metricsFor(trade, bars, off) : null), [trade, bars, off]);

  const [phase, setPhase] = useState<Phase>('result');
  const [scrub, setScrub] = useState(1);
  const [ideal, setIdeal] = useState(true);
  const [zones, setZones] = useState(true);
  useEffect(() => { setPhase(reviews[trade?.position ?? -1]?.reviewedAt ? 'result' : 'decision'); setScrub(1); }, [trade?.position]); // eslint-disable-line react-hooks/exhaustive-deps

  const rv: Review = (trade && reviews[trade.position]) || emptyReview();
  const auto = useMemo(() => (trade && metrics ? autoChecks(trade, metrics, h4, rrOf(playbook)) : {}), [trade, metrics, h4, playbook]);
  const set = (patch: Partial<Review>) => { if (trade) onReview(trade.position, { ...rv, ...patch }); };
  const step = rv.step ?? 0;
  // A fase do gráfico acompanha o roteiro: antes da entrada → depois → resultado.
  const PHASE_OF: Phase[] = ['decision', 'decision', 'decision', 'management', 'management', 'result', 'result', 'result'];
  const goStep = (i: number) => { set({ step: i }); if (!rv.reviewedAt) { setPhase(PHASE_OF[i]); setScrub(1); } };
  const toggleIn = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const checked = (id: string) => (rv.checklist[id] !== undefined ? rv.checklist[id] : auto[id]);
  const mergedChecks = (): Record<string, boolean> => { const out: Record<string, boolean> = {}; for (const c of playbook.checklist) { const v = checked(c.id); if (v !== undefined) out[c.id] = v; } return out; };
  const cycleCheck = (id: string) => { const v = checked(id); const next = { ...rv.checklist }; if (v === true) next[id] = false; else if (v === false) delete next[id]; else next[id] = true; set({ checklist: next }); };

  // resumo do dia
  const net = dayTrades.reduce((s, t) => s + t.net, 0);
  const rSum = dayTrades.reduce((s, t) => s + (t.r_multiple ?? 0), 0);
  const reviewed = dayTrades.filter((t) => reviews[t.position]?.reviewedAt).length;
  const scores = dayTrades.map((t) => processScore(reviews[t.position] ?? emptyReview(), playbook)).filter((v): v is number => v !== null);
  const dayScore = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
  const guard = loadGuard();
  const overTrades = guard.maxTrades > 0 && dayTrades.length > guard.maxTrades;
  const di = day ? dayKeys.indexOf(day) : -1;

  const resultKind = (t: HistoryTrade) => (Math.abs(t.r_multiple ?? (t.net / Math.max(1, Math.abs(t.net)))) < 0.1 ? 'BE' : t.net > 0 ? 'ganho' : 'stop');
  const preview = trade ? processScore({ ...rv, checklist: mergedChecks(), reviewedAt: rv.reviewedAt ?? 1 }, playbook) : null;
  const procQ = rv.process ?? (preview === null ? undefined : preview >= 70 ? 'bom' : preview >= 45 ? 'medio' : 'ruim');
  const prr = trade ? plannedRR(trade) : null;
  const won = trade ? trade.net > 0.0001 : false;
  const lost = trade ? trade.net < -0.0001 : false;
  const quadrant = procQ === 'bom' ? (won ? 'gg' : lost ? 'gb' : 'gm') : procQ === 'ruim' ? (won ? 'bg' : 'bb') : procQ === 'medio' ? 'mm' : null;

  if (!dayKeys.length) return <div className="tb-empty">Nenhuma operação fechada no período. Opere pelo Apex e volte aqui para revisar.</div>;

  const body = (() => {
    if (!trade) return null;
    switch (STEPS[step]) {
      case 'Contexto': return <>
        <div className="tb-q">Viés do tempo maior (H4/D1)<small>Como estava o mercado antes de você entrar?</small></div>
        <div className="tb-seg3">{(['alta', 'baixa', 'lateral'] as const).map((b) => <button key={b} className={rv.bias === b ? 'on' : ''} onClick={() => set({ bias: b })}>{b === 'alta' ? 'Alta' : b === 'baixa' ? 'Baixa' : 'Lateral'}</button>)}</div>
        <div className="tb-facts"><span>Sessão <b>{metrics?.session ?? '—'}</b></span><span>Após a abertura de NY <b>{metrics ? `${metrics.minutesAfterNy} min` : '—'}</b></span>{auto.h4 !== undefined && <span>H4 x MM20 <b className={auto.h4 ? 'pos' : 'neg'}>{auto.h4 ? 'a favor' : 'contra'}</b></span>}</div>
        <div className="tb-q">O que você viu no gráfico<small>Liquidez, estrutura, zonas (OB/FVG), notícia…</small></div>
        <textarea value={rv.context ?? ''} onChange={(e) => set({ context: e.target.value })} placeholder="Ex.: varreu a mínima da Ásia, BOS no M5, FVG em 7.150" />
      </>;
      case 'Setup': return <>
        <div className="tb-q">Qual setup do seu playbook?</div>
        <div className="tb-chips good">{playbook.setups.map((s) => <button key={s} className={rv.setup === s ? 'on' : ''} onClick={() => set({ setup: rv.setup === s ? undefined : s })}>{s}</button>)}
          <button className={rv.setup === 'Sem setup' ? 'on bad' : ''} onClick={() => set({ setup: rv.setup === 'Sem setup' ? undefined : 'Sem setup' })}>Sem setup (impulso)</button></div>
        <div className="tb-q">Checklist do playbook<small>O Apex marca o que dá para medir (●); clique para corrigir.</small></div>
        <div className="tb-checks">{playbook.checklist.map((c) => { const v = checked(c.id); return (
          <button key={c.id} className={`tb-check ${v === true ? 'y' : v === false ? 'n' : ''}`} onClick={() => cycleCheck(c.id)}>
            <i>{v === true ? '✓' : v === false ? '✕' : ''}</i><span>{checkLabel(c, playbook)}</span>{c.auto && rv.checklist[c.id] === undefined && auto[c.id] !== undefined && <em title="Marcado pelo Apex">●</em>}
          </button>); })}</div>
      </>;
      case 'Execução': return <>
        <div className="tb-q">O que pesou na entrada?<small>Marque só o que aconteceu.</small></div>
        <div className="tb-chips">{EXEC_ERRORS.map((e) => <button key={e} className={rv.exec.includes(e) ? 'on' : ''} onClick={() => set({ exec: toggleIn(rv.exec, e) })}>{e}</button>)}</div>
        {rv.exec.length === 0 && <p className="tb-ok">Sem erro de entrada marcado.</p>}
      </>;
      case 'Gestão': return <>
        <div className="tb-q">Quanto do movimento você aproveitou<small>{metrics?.mfeR ? `Chegou a ${rFmt(metrics.mfeR)} a favor e ${rFmt(-(metrics.maeR ?? 0))} contra; saiu com ${rFmt(metrics.r)}.` : 'Precisa de stop na entrada para medir em R.'}</small></div>
        {metrics?.efficiency !== null && metrics?.efficiency !== undefined && <div className="tb-bar"><i style={{ width: `${Math.max(2, metrics.efficiency * 100)}%`, background: metrics.efficiency > 0.6 ? 'var(--up)' : metrics.efficiency > 0.25 ? 'var(--warn)' : 'var(--down)' }} /></div>}
        <div className="tb-q">Como você gerenciou?</div>
        <div className="tb-chips good">{MGMT_GOOD.map((e) => <button key={e} className={rv.mgmt.includes(e) ? 'on' : ''} onClick={() => set({ mgmt: toggleIn(rv.mgmt, e) })}>{e}</button>)}</div>
        <div className="tb-chips">{MGMT_ERRORS.map((e) => <button key={e} className={rv.mgmt.includes(e) ? 'on' : ''} onClick={() => set({ mgmt: toggleIn(rv.mgmt, e) })}>{e}</button>)}</div>
      </>;
      case 'Estado': return <>
        <div className="tb-q">Como você estava?</div>
        <div className="tb-chips good">{MOODS.map((m) => <button key={m} className={rv.mood === m ? 'on' : ''} onClick={() => set({ mood: rv.mood === m ? undefined : m })}>{m}</button>)}</div>
        <div className="tb-q">Seguiu o plano?</div>
        <div className="tb-seg3"><button className={rv.plan === 'yes' ? 'on' : ''} onClick={() => set({ plan: 'yes' })}>Sim</button><button className={rv.plan === 'no' ? 'on bad' : ''} onClick={() => set({ plan: 'no' })}>Não</button></div>
      </>;
      case 'Erros': return <>
        <div className="tb-q">Erros de comportamento<small>Os que se repetem viram foco na Evolução.</small></div>
        <div className="tb-chips">{STATE_ERRORS.map((e) => <button key={e} className={rv.errors.includes(e) ? 'on' : ''} onClick={() => set({ errors: toggleIn(rv.errors, e) })}>{e}</button>)}</div>
        <label className="tb-excl"><input type="checkbox" checked={Boolean(rv.exclude)} onChange={(e) => set({ exclude: e.target.checked })} />Erro operacional (clique errado, conexão): tirar das estatísticas</label>
      </>;
      case 'Veredito': return <>
        <div className="tb-q">Processo × resultado<small>Sugerido pelo seu checklist e erros; ajuste se quiser. O que importa é o processo.</small></div>
        <div className="tb-seg3">{(['bom', 'medio', 'ruim'] as const).map((p) => <button key={p} className={procQ === p ? (p === 'ruim' ? 'on bad' : 'on') : ''} onClick={() => set({ process: p })}>{p === 'bom' ? 'Bom processo' : p === 'medio' ? 'Médio' : 'Mau processo'}</button>)}</div>
        <div className="tb-verdict">
          <div className={quadrant === 'gg' ? 'on' : ''}><b>Bom processo · ganhou</b>repita exatamente</div>
          <div className={quadrant === 'gb' || quadrant === 'gm' ? 'on' : ''}><b>Bom processo · perdeu/empatou</b>faz parte, siga</div>
          <div className={quadrant === 'bg' || quadrant === 'mm' ? 'on warn' : ''}><b>{quadrant === 'mm' ? 'Processo médio' : 'Mau processo · ganhou'}</b>{quadrant === 'mm' ? 'corrija o detalhe' : 'sorte: o mais perigoso'}</div>
          <div className={quadrant === 'bb' ? 'on bad' : ''}><b>Mau processo · perdeu</b>corte este hábito</div>
        </div>
        <div className="tb-q">Nota da execução</div>
        <div className="tb-grade">{(['A', 'B', 'C', 'D', 'F'] as Grade[]).map((g) => <button key={g} className={rv.grade === g ? 'on' : ''} onClick={() => set({ grade: g })}>{g}</button>)}</div>
      </>;
      case 'Lição': return <>
        <div className="tb-q">Lição em uma frase<small>O que você faz diferente na próxima. Vira caso de estudo.</small></div>
        <textarea value={rv.lesson ?? ''} onChange={(e) => set({ lesson: e.target.value })} placeholder="Ex.: BE só depois de +1R; deixar o trade respirar." />
        {rv.reviewedAt && <p className="tb-ok">Revisado em {new Date(rv.reviewedAt).toLocaleString('pt-BR')}</p>}
      </>;
      default: return null;
    }
  })();

  const finish = () => { if (trade) onReview(trade.position, { ...rv, checklist: mergedChecks(), step: STEPS.length - 1, reviewedAt: Date.now(), process: procQ }); const next = dayTrades.find((t) => t.position !== trade?.position && !reviews[t.position]?.reviewedAt); if (next) setSel(next.position); else setClosing(true); };
  const dc = day ? days[day] ?? {} : {};

  return (
    <div className="tb-review">
      <aside className="tb-left">
        <div className="tb-day"><button disabled={di <= 0} onClick={() => setDay(dayKeys[di - 1])}>‹</button><span>{day ? dayLabel(day) : '—'}</span><button disabled={di >= dayKeys.length - 1} onClick={() => setDay(dayKeys[di + 1])}>›</button></div>
        <div className="tb-daysum">
          <div><small>Resultado</small><b className={`num ${tone(net)}`}>{money(net)}</b></div>
          <div><small>Em R</small><b className={`num ${tone(rSum)}`}>{rFmt(rSum)}</b></div>
          <div><small>Revisados</small><b className="num">{reviewed} / {dayTrades.length}</b></div>
          <div><small>Processo</small><b className={`num ${dayScore === null ? '' : dayScore >= 70 ? 'pos' : dayScore >= 45 ? 'warn' : 'neg'}`}>{dayScore ?? '—'}</b></div>
        </div>
        {overTrades && <div className="tb-rule">⚠ {dayTrades.length} trades (seu máximo é {guard.maxTrades})</div>}
        <div className="tb-trades">
          {dayTrades.map((t) => { const r = reviews[t.position]; return (
            <button key={t.position} className={`tb-tc ${t.position === sel ? 'on' : ''}`} onClick={() => { setSel(t.position); setClosing(false); }}>
              <span className="r1"><span><SymbolIcon symbol={t.symbol} size={16} />{hm(t.open_time, off)} · {t.symbol}</span><span className={`num ${tone(t.net)}`}>{money(t.net)}</span></span>
              <span className="r2"><span>{t.type === 'BUY' ? 'Compra' : 'Venda'} · {t.volume} lote</span><span>{rFmt(t.r_multiple)} · {resultKind(t)}</span></span>
              <span className="tags">{(() => { const v = plannedRR(t); return v === null ? null : <i className={v >= rrOf(playbook) * 0.97 ? 'ok' : 'bad'} title={`R:R planejado (seu alvo ${fmtRR(rrOf(playbook))})`}>{fmtRR(v)}</i>; })()}{r?.reviewedAt ? <><i className="ok">revisado</i>{r.grade && <i className="v">nota {r.grade}</i>}{(r.exec.length + r.errors.length) > 0 && <i className="bad">{r.exec[0] ?? r.errors[0]}</i>}</> : <i className="v">a revisar</i>}</span>
            </button>); })}
        </div>
        <button className={`tb-closing ${dc.closedAt ? 'done' : ''} ${closing ? 'on' : ''}`} onClick={() => setClosing(true)}><b>Fechamento do dia {dc.closedAt ? '✓' : ''}</b>{dc.closedAt ? `disciplina ${dc.discipline ?? '—'}/5` : '3 perguntas de 1 minuto'}</button>
      </aside>

      {closing && day ? (
        <section className="tb-closeform">
          <h2>Fechamento de {dayLabel(day)}</h2>
          <p>Um minuto para fechar o dia. Isso aparece no Apex amanhã, antes de você operar.</p>
          <label>O que eu fiz bem hoje<textarea value={dc.good ?? ''} onChange={(e) => onDay(day, { ...dc, good: e.target.value })} /></label>
          <label>O que eu repito amanhã<textarea value={dc.repeat ?? ''} onChange={(e) => onDay(day, { ...dc, repeat: e.target.value })} /></label>
          <label>O que eu corto<textarea value={dc.cut ?? ''} onChange={(e) => onDay(day, { ...dc, cut: e.target.value })} /></label>
          <div className="tb-q">Disciplina do dia (1 a 5)</div>
          <div className="tb-grade">{[1, 2, 3, 4, 5].map((n) => <button key={n} className={dc.discipline === n ? 'on' : ''} onClick={() => onDay(day, { ...dc, discipline: n })}>{n}</button>)}</div>
          <div className="tb-foot"><button className="b2" onClick={() => setClosing(false)}>Voltar às operações</button><button className="b1" onClick={() => { onDay(day, { ...dc, closedAt: Date.now() }); setClosing(false); }}>Fechar o dia</button></div>
          {dc.coach && <div className="tb-coachnote"><b>Observações do Claude</b><p>{dc.coach}</p></div>}
        </section>
      ) : trade ? <>
        <section className="tb-center">
          <div className="tb-ctool">
            <div className="tb-seg phase">{([['decision', '1 · Decisão'], ['management', '2 · Gestão'], ['result', '3 · Resultado']] as [Phase, string][]).map(([p, l]) => <button key={p} className={phase === p ? 'on' : ''} onClick={() => { setPhase(p); setScrub(1); }}>{l}</button>)}</div>
            <div className="tb-seg">{['M1', 'M5', 'M15', 'H1'].map((f) => <button key={f} className={tf === f ? 'on' : ''} onClick={() => setTf(f)}>{f}</button>)}</div>
            <span className="tb-sp" />
            <div className="tb-seg"><button className={zones ? 'on' : ''} onClick={() => setZones((v) => !v)}>MFE/MAE</button><button className={ideal ? 'on' : ''} onClick={() => setIdeal((v) => !v)}>Saída ideal</button></div>
          </div>
          <div className="tb-chartwrap">
            {bars.length ? <BrainChart bars={bars} trade={trade} metrics={metrics} phase={phase} scrub={scrub} showIdeal={ideal} showZones={zones} precision={digitsOf(trade.open_price)} offset={off} /> : <div className="tb-loading">{loading ? 'Carregando as velas do MT5…' : 'Sem velas para este período.'}</div>}
            {phase === 'decision' && <div className="tb-hide">Modo decisão: o que veio depois está escondido. O que você faria aqui?</div>}
          </div>
          <div className="tb-scrub"><span>{phase === 'result' ? '▶' : '⏸'}</span><input type="range" min={0} max={1000} value={Math.round(scrub * 1000)} disabled={phase !== 'result'} onChange={(e) => setScrub(Number(e.target.value) / 1000)} /><small>{phase === 'result' ? 'Arraste para passar o trade vela a vela' : 'Passe para Resultado para ver o depois'}</small></div>
          <div className={`tb-stats ${phase === 'decision' ? 'hidden-after' : ''}`}>
            <div><small>ENTRADA</small><b className="num">{trade.open_price}</b></div>
            <div><small>STOP</small><b className="num neg">{trade.sl_initial ?? '—'}</b></div>
            <div><small>ALVO</small><b className="num pos">{trade.tp_initial ?? '—'}</b></div>
            <div title={`Seu R:R escolhido: ${fmtRR(rrOf(playbook))}`}><small>R:R PLANO</small><b className={`num ${prr === null ? '' : prr >= rrOf(playbook) * 0.97 ? 'pos' : 'warn'}`}>{fmtRR(prr)}{prr !== null && (prr >= rrOf(playbook) * 0.97 ? ' ✓' : ' ✕')}</b></div>
            <div className="after"><small>SAÍDA</small><b className="num">{Number(trade.close_price.toFixed(6))}</b></div>
            <div className="after"><small>R</small><b className={`num ${tone(metrics?.r)}`}>{rFmt(metrics?.r)}</b></div>
            <div className="after"><small>MFE</small><b className="num pos">{metrics?.mfeR !== null && metrics ? rFmt(metrics.mfeR) : '—'}</b></div>
            <div className="after"><small>MAE</small><b className="num neg">{metrics?.maeR !== null && metrics ? rFmt(-(metrics.maeR ?? 0)) : '—'}</b></div>
            <div className="after"><small>EFICIÊNCIA</small><b className={`num ${metrics?.efficiency === null || !metrics ? '' : metrics.efficiency > 0.6 ? 'pos' : metrics.efficiency > 0.25 ? 'warn' : 'neg'}`}>{metrics?.efficiency !== null && metrics ? `${Math.round(metrics.efficiency! * 100)}%` : '—'}</b></div>
            <div><small>APÓS NY</small><b className="num">{metrics ? `${metrics.minutesAfterNy} min` : '—'}</b></div>
            <div className="after"><small>DURAÇÃO</small><b className="num">{metrics ? `${metrics.durationMin} min` : '—'}</b></div>
            <div><small>SESSÃO</small><b>{metrics?.session ?? '—'}</b></div>
          </div>
        </section>
        <aside className="tb-right">
          <div className="tb-rh"><h3><SymbolIcon symbol={trade.symbol} size={18} />{trade.symbol} · {trade.type === 'BUY' ? 'compra' : 'venda'} · {hm(trade.open_time, off)}</h3><p>Responda em ordem (~2 min). Tudo alimenta a Evolução.</p></div>
          <div className="tb-steps">{STEPS.map((s, i) => <button key={s} className={i === step ? 'on' : i < step || rv.reviewedAt ? 'done' : ''} onClick={() => goStep(i)}>{s}</button>)}</div>
          <div className="tb-rbody">{body}</div>
          <div className="tb-foot">
            <button className="b2" disabled={step === 0} onClick={() => goStep(Math.max(0, step - 1))}>← Voltar</button>
            {step < STEPS.length - 1 ? <button className="b1" onClick={() => goStep(step + 1)}>Próximo →</button> : <button className="b1" onClick={finish}>{rv.reviewedAt ? '✓ Salvar de novo' : '✓ Concluir revisão'}</button>}
          </div>
        </aside>
      </> : <div className="tb-empty">Escolha uma operação.</div>}
    </div>
  );
}
