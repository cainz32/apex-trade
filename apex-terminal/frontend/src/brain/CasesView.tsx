import { useMemo, useState } from 'react';
import type { HistoryTrade } from '../lib/types';
import SymbolIcon from '../components/SymbolIcon';
import { MGMT_ERRORS, sessionOf, type Review } from './data';
import MiniCandles from './MiniCandles';
import { fmtR, rOf } from './stats';
import type { QuizAnswer } from './train';

interface Props {
  api: string; offset: number; trades: HistoryTrade[]; reviews: Record<string, Review>;
  quiz: QuizAnswer[]; onQuiz: (a: QuizAnswer) => void; onOpen: (t: HistoryTrade) => void;
}
type Kind = 'all' | 'a' | 'err';
const errorsOf = (r: Review) => [...r.exec, ...r.mgmt.filter((x) => MGMT_ERRORS.includes(x)), ...r.errors];
const when = (t: HistoryTrade, off: number) => new Date((t.open_time - off) * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const OPTIONS = ['Compro agora', 'Vendo agora', 'Espero o fechamento do candle', 'Não opero: sem setup'];

/** Estudo de casos: a sua biblioteca (A+ e erros) e o quiz de leitura com os seus próprios trades. */
export default function CasesView({ api, offset, trades, reviews, quiz, onQuiz, onOpen }: Props) {
  const [kind, setKind] = useState<Kind>('all');
  const [setup, setSetup] = useState<string | null>(null);
  const [session, setSession] = useState<string | null>(null);
  const [symbol, setSymbol] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const cases = useMemo(() => trades.filter((t) => { const r = reviews[t.position]; return r?.reviewedAt && !r.exclude && (r.grade === 'A' || r.grade === 'B' || errorsOf(r).length > 0 || r.lesson); })
    .map((t) => ({ t, r: reviews[t.position], s: sessionOf(t.open_time, offset) })).reverse(), [trades, reviews, offset]);
  const uniq = (xs: (string | undefined)[]) => Array.from(new Set(xs.filter((x): x is string => Boolean(x))));
  const setups = uniq(cases.map((c) => c.r.setup));
  const sessions = uniq(cases.map((c) => c.s));
  const symbols = uniq(cases.map((c) => c.t.symbol));
  const errs = uniq(cases.flatMap((c) => errorsOf(c.r)));
  const shown = cases.filter((c) => (kind === 'all' || (kind === 'a' ? c.r.grade === 'A' || c.r.grade === 'B' : errorsOf(c.r).length > 0))
    && (!setup || c.r.setup === setup) && (!session || c.s === session) && (!symbol || c.t.symbol === symbol) && (!err || errorsOf(c.r).includes(err)));

  // Quiz do dia: um trade revisado que você ainda não respondeu (muda a cada dia / resposta)
  const answered = new Set(quiz.map((q) => q.position));
  const pool = cases.filter((c) => !answered.has(c.t.position));
  const seed = Math.floor(Date.now() / 86400000) + quiz.length;
  const q = pool.length ? pool[seed % pool.length] : null;
  const [answer, setAnswer] = useState<string | null>(null);
  const [qPos, setQPos] = useState<number | null>(null);
  const current = qPos !== null ? cases.find((c) => c.t.position === qPos) ?? q : q;
  const good = (c: { t: HistoryTrade; r: Review }) => (c.r.process ? c.r.process === 'bom' : c.r.grade === 'A' || c.r.grade === 'B');
  const rightAnswer = (c: { t: HistoryTrade; r: Review }) => (good(c) ? (c.t.type === 'BUY' ? 'Compro agora' : 'Vendo agora')
    : c.r.exec.includes('Entrou antes da confirmação') ? 'Espero o fechamento do candle' : 'Não opero: sem setup');
  const hits = quiz.filter((x) => x.right).length;

  const Chips = ({ list, value, onPick }: { list: string[]; value: string | null; onPick: (v: string | null) => void }) => (
    <div className="tb-chips good">{list.map((x) => <button key={x} className={value === x ? 'on' : ''} onClick={() => onPick(value === x ? null : x)}>{x}</button>)}</div>);

  return (
    <div className="tb-cases">
      <aside className="tb-cfilters">
        <h5>BIBLIOTECA</h5>
        <div className="tb-seg3">{([['a', 'A+'], ['err', 'Erros'], ['all', 'Todos']] as [Kind, string][]).map(([k, l]) => <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{l}</button>)}</div>
        {setups.length > 0 && <><h5>SETUP</h5><Chips list={setups} value={setup} onPick={setSetup} /></>}
        {sessions.length > 0 && <><h5>SESSÃO</h5><Chips list={sessions} value={session} onPick={setSession} /></>}
        {symbols.length > 1 && <><h5>ATIVO</h5><Chips list={symbols} value={symbol} onPick={setSymbol} /></>}
        {errs.length > 0 && <><h5>ERRO</h5><Chips list={errs} value={err} onPick={setErr} /></>}
        <p className="tb-mute">Cada trade revisado com nota A/B, com erro marcado ou com lição vira um caso. Compare os iguais, veja o padrão, treine o olho.</p>
      </aside>
      <section className="tb-cgrid">
        {current ? (
          <div className="tb-quiz">
            <MiniCandles api={api} trade={current.t} cut={!answer} height={220} />
            <div>
              <small className="tb-kicker">Quiz do dia · treino de leitura · {hits}/{quiz.length} acertos</small>
              <h3>Você entraria aqui?</h3>
              <p className="tb-mute">{current.t.symbol} · M5 · {when(current.t, offset)} · {current.s}. O gráfico para no momento da decisão. Responda e veja o que aconteceu, e o que você fez na época.</p>
              <div className="tb-opts">{OPTIONS.map((o) => { const right = answer && o === rightAnswer(current); const mine = answer === o; return (
                <button key={o} disabled={Boolean(answer)} className={right ? 'right' : mine ? 'wrong' : ''} onClick={() => { setAnswer(o); setQPos(current.t.position); onQuiz({ position: current.t.position, answer: o, right: o === rightAnswer(current), at: Date.now() }); }}>{o}</button>); })}</div>
              {answer && <div className="tb-reveal">
                <p>Na época: <b>{current.t.type === 'BUY' ? 'comprou' : 'vendeu'}</b>, saiu com <b className={(rOf(current.t) ?? current.t.net) >= 0 ? 'pos' : 'neg'}>{rOf(current.t) !== null ? fmtR(rOf(current.t)) : `US$ ${current.t.net.toFixed(2)}`}</b>{current.r.grade ? <> · nota <b>{current.r.grade}</b></> : null}{current.r.process ? <> · processo <b>{current.r.process === 'bom' ? 'bom' : current.r.process === 'medio' ? 'médio' : 'ruim'}</b></> : null}.</p>
                {current.r.lesson && <p className="tb-lesson">“{current.r.lesson}”</p>}
                <div className="tb-foot"><button className="b2" onClick={() => onOpen(current.t)}>Abrir na revisão</button><button className="b1" onClick={() => { setAnswer(null); setQPos(null); }}>Próximo</button></div>
              </div>}
            </div>
          </div>
        ) : cases.length > 0 ? <div className="tb-quiz done"><b>Quiz em dia</b><p className="tb-mute">Você já respondeu todos os seus casos. Novos casos entram quando você revisar mais operações.</p></div> : null}
        {shown.map(({ t, r, s }) => (
          <button key={t.position} className="tb-case" onClick={() => onOpen(t)}>
            <MiniCandles api={api} trade={t} />
            <div className="cb">
              <span className="r1"><b><SymbolIcon symbol={t.symbol} size={15} />{t.symbol} · {t.type === 'BUY' ? 'compra' : 'venda'}</b><b className={`num ${t.net >= 0 ? 'pos' : 'neg'}`}>{rOf(t) !== null ? fmtR(rOf(t)) : `US$ ${t.net.toFixed(2)}`}</b></span>
              <small>{when(t, offset)} · {s}{r.setup ? ` · ${r.setup}` : ''}</small>
              <span className="tags">{r.grade && <i className={r.grade <= 'B' ? 'ok' : 'v'}>nota {r.grade}</i>}{errorsOf(r).slice(0, 2).map((e) => <i key={e} className="bad">{e}</i>)}</span>
              {r.lesson && <p>“{r.lesson}”</p>}
            </div>
          </button>
        ))}
        {!cases.length && <div className="tb-empty">Ainda não há casos. Revise operações na aba Revisão: as com nota A/B, com erro ou com lição aparecem aqui.</div>}
      </section>
    </div>
  );
}
