import { useCallback, useEffect, useMemo, useState } from 'react';
import type { HistoryTrade } from '../lib/types';
import { computeProp, loadPropConfig, type AccountStats } from '../lib/propRules';
import {
  loadAccounts, loadDays, loadHistory, loadPlaybook, loadReviews, rrOf, saveDays, savePlaybook, saveReviews, syncJournal,
  type BrainAccount, type DayClose, type Review,
} from './data';
import ReviewView from './ReviewView';
import DiagnosisView from './DiagnosisView';
import EvolutionView, { type Challenge } from './EvolutionView';
import CasesView from './CasesView';
import TrainView from './TrainView';
import PropsView from './PropsView';
import PlaybookDialog from './PlaybookDialog';
import { dayPackage } from './coach';
import { dayOf, fmtMoney } from './stats';
import { loadQuiz, loadTrain, saveQuiz, saveTrain, type QuizAnswer, type TrainTrade } from './train';
import './brain.css';

type Tab = 'diag' | 'review' | 'evo' | 'cases' | 'train' | 'props';
const TABS: [Tab, string][] = [['diag', 'Diagnóstico'], ['review', 'Revisão'], ['evo', 'Evolução'], ['cases', 'Estudo de casos'], ['train', 'Treino'], ['props', 'Contas de mesa']];
const ACC_KEY = 'apex:brain:account';

async function getJson<T>(url: string, ms = 8000): Promise<T | null> {
  try { const r = await fetch(url, { signal: AbortSignal.timeout(ms) }); return r.ok ? await r.json() as T : null; } catch { return null; }
}

/** Trade Brain Apex: a área de estudo das suas operações (janela própria, ao lado do Apex). */
export default function BrainApp() {
  useEffect(() => { document.title = 'Trade Brain Apex'; document.documentElement.classList.add('tb-root'); }, []);
  const [accounts, setAccounts] = useState<BrainAccount[] | null>(null);
  const [accId, setAccId] = useState<string>(() => { try { return localStorage.getItem(ACC_KEY) ?? ''; } catch { return ''; } });
  const account = accounts?.find((a) => a.id === accId) ?? accounts?.find((a) => a.connected) ?? accounts?.[0] ?? null;
  const [tab, setTab] = useState<Tab>(() => (['diag', 'review', 'evo', 'cases', 'train', 'props'].includes(location.hash.split('/')[1] ?? '') ? location.hash.split('/')[1] as Tab : 'diag'));
  useEffect(() => { history.replaceState(null, '', `#brain/${tab}`); }, [tab]);

  const [trades, setTrades] = useState<HistoryTrade[]>([]);
  const [loading, setLoading] = useState(true);
  const [reviews, setReviews] = useState<Record<string, Review>>({});
  const [days, setDays] = useState<Record<string, DayClose>>({});
  const [playbook, setPlaybook] = useState(loadPlaybook);
  const [train, setTrain] = useState<TrainTrade[]>([]);
  const [quiz, setQuiz] = useState<QuizAnswer[]>([]);
  const [balance, setBalance] = useState<number | null>(null);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [focus, setFocus] = useState<{ day: string; position?: number; n: number } | null>(null);
  const [coach, setCoach] = useState(false);
  const [pbOpen, setPbOpen] = useState(false);

  const refreshAccounts = useCallback(() => { void loadAccounts().then(setAccounts); }, []);
  useEffect(refreshAccounts, [refreshAccounts]);

  const login = account?.login ?? '';
  useEffect(() => {
    if (!account) return;
    let on = true;
    setLoading(true);
    setReviews(loadReviews(login)); setDays(loadDays(login)); setTrain(loadTrain(login)); setQuiz(loadQuiz(login));
    void loadHistory(account.api, 120).then((t) => { if (on) { setTrades(t); setLoading(false); } });
    void Promise.all([
      getJson<{ login: number; server: string; company: string; balance: number; equity: number }>(`${account.api}/api/mt5/account`),
      getJson<AccountStats>(`${account.api}/api/mt5/account-stats`, 12000),
    ]).then(([acc, stats]) => {
      if (!on) return;
      setBalance(acc?.balance ?? stats?.balance ?? null);
      if (acc && stats) {
        const cfg = loadPropConfig(`${acc.login}@${acc.server}`, acc.company, acc.server).config;
        const st = computeProp(cfg, stats, acc.equity ?? acc.balance);
        setChallenge(st.target ? { goal: st.target.goal, profit: st.target.profit, floor: st.max.floor, size: st.size, name: cfg.program.name } : { goal: 0, profit: stats.balance - st.size, floor: st.max.floor, size: st.size, name: cfg.program.name });
      } else setChallenge(null);
    });
    return () => { on = false; };
  }, [account?.id, account?.api, login]); // eslint-disable-line react-hooks/exhaustive-deps

  // Outra janela (o Apex) mudou o playbook/diário: recarrega.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (!login || !e.key) return;
      if (e.key.startsWith('apex:brain:reviews')) setReviews(loadReviews(login));
      if (e.key.startsWith('apex:brain:days')) setDays(loadDays(login));
      if (e.key === 'apex:brain:playbook:v1') setPlaybook(loadPlaybook());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [login]);

  const onReview = useCallback((position: number, r: Review) => {
    setReviews((cur) => { const next = { ...cur, [position]: r }; saveReviews(login, next); return next; });
    if (r.reviewedAt) syncJournal(login, position, r);
  }, [login]);
  const onDay = useCallback((key: string, d: DayClose) => { setDays((cur) => { const next = { ...cur, [key]: d }; saveDays(login, next); return next; }); }, [login]);
  const onTrain = (t: TrainTrade) => setTrain((cur) => { const next = [...cur, t]; saveTrain(login, next); return next; });
  const onQuiz = (q: QuizAnswer) => setQuiz((cur) => { const next = [...cur, q]; saveQuiz(login, next); return next; });
  const openTrade = (t: HistoryTrade) => { setFocus({ day: dayOf(t.close_time, account?.offset ?? 0), position: t.position, n: Date.now() }); setTab('review'); };

  const toReview = useMemo(() => trades.filter((t) => !reviews[t.position]?.reviewedAt && t.close_time > Date.now() / 1000 - 14 * 86400).length, [trades, reviews]);

  return (
    <div className="tb-app">
      <header className="tb-top">
        <div className="tb-brand"><span className="ic"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9.5 2a3 3 0 0 0-3 3v.2A3 3 0 0 0 4 8.5a3 3 0 0 0 .5 5.3A3 3 0 0 0 7 18.5a3 3 0 0 0 5 1.5V4.5A2.5 2.5 0 0 0 9.5 2Z" /><path d="M14.5 2a3 3 0 0 1 3 3v.2a3 3 0 0 1 2.5 3.3 3 3 0 0 1-.5 5.3 3 3 0 0 1-2.5 4.7 3 3 0 0 1-5 1.5" /></svg></span><div>Trade Brain<small>APEX</small></div></div>
        <nav className="tb-tabs">{TABS.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}{k === 'review' && toReview > 0 && <em>{toReview}</em>}</button>)}</nav>
        <span className="tb-sp" />
        {accounts && accounts.length > 1 ? (
          <select className="tb-acc" value={account?.id ?? ''} onChange={(e) => { setAccId(e.target.value); try { localStorage.setItem(ACC_KEY, e.target.value); } catch { /* */ } }}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.connected ? '' : ' (desligada)'}</option>)}
          </select>
        ) : account && <span className="tb-tchip"><i style={{ background: account.connected ? 'var(--up)' : 'var(--down)' }} /><b>{account.name}</b></span>}
        {challenge && challenge.goal > 0 && <span className="tb-tchip" title={`${challenge.name}: meta ${fmtMoney(challenge.goal)}`}>Challenge <b className={challenge.profit >= 0 ? 'pos' : 'neg'}>{Math.round((Math.max(0, challenge.profit) / challenge.goal) * 100)}%</b> da meta</span>}
        <button className="tb-tchip btn" onClick={() => setPbOpen(true)} title="Setups e checklist que a revisão usa">Playbook</button>
        <button className="tb-coachbtn" onClick={() => setCoach(true)}>✦ Coach</button>
      </header>
      <main className="tb-main">
        {!accounts || (loading && !trades.length) ? <div className="tb-empty">{!accounts ? 'Procurando suas contas do MT5…' : 'Lendo o histórico do MT5…'}</div>
          : !account ? <div className="tb-empty">Nenhuma conta ligada. Abra o Apex e conecte o MT5.<button className="b1" onClick={refreshAccounts}>Tentar de novo</button></div>
            : tab === 'diag' ? <DiagnosisView trades={trades} offset={account.offset} onOpenReview={() => setTab('review')} />
            : tab === 'review' ? <ReviewView account={account} trades={trades} reviews={reviews} onReview={onReview} days={days} onDay={onDay} playbook={playbook} focus={focus} />
              : tab === 'evo' ? <EvolutionView trades={trades} reviews={reviews} days={days} playbook={playbook} offset={account.offset} balance={balance} challenge={challenge && challenge.goal > 0 ? challenge : null} train={train} onOpenDay={(d) => { setFocus({ day: d, n: Date.now() }); setTab('review'); }} onRR={(rr) => { const p = { ...playbook, rr }; savePlaybook(p); setPlaybook(p); }} />
                : tab === 'props' ? <PropsView accounts={accounts} trades={trades} reviews={reviews} balance={balance} offset={account.offset} rrTarget={rrOf(playbook)} />
                : tab === 'cases' ? <CasesView api={account.api} offset={account.offset} trades={trades} reviews={reviews} quiz={quiz} onQuiz={onQuiz} onOpen={openTrade} />
                  : <TrainView api={account.api} offset={account.offset} trades={trades} reviews={reviews} train={train} onTrain={onTrain} />}
      </main>
      {coach && account && <CoachDialog onClose={() => setCoach(false)} build={(d) => dayPackage(d, account, trades, reviews, days, playbook, challenge && challenge.goal > 0 ? challenge : null)}
        dayKeys={Array.from(new Set(trades.map((t) => dayOf(t.close_time, account.offset)))).sort().reverse()} days={days} onDay={onDay} />}
      {pbOpen && <PlaybookDialog value={playbook} onClose={() => setPbOpen(false)} onSave={(p) => setPlaybook(p)} />}
    </div>
  );
}

function CoachDialog({ onClose, build, dayKeys, days, onDay }: { onClose: () => void; build: (day: string) => string; dayKeys: string[]; days: Record<string, DayClose>; onDay: (k: string, d: DayClose) => void }) {
  const [day, setDay] = useState(dayKeys[0] ?? new Date().toLocaleDateString('sv-SE'));
  const text = useMemo(() => build(day), [build, day]);
  const [copied, setCopied] = useState(false);
  const [note, setNote] = useState(days[day]?.coach ?? '');
  useEffect(() => { setNote(days[day]?.coach ?? ''); setCopied(false); }, [day]); // eslint-disable-line react-hooks/exhaustive-deps
  const copy = async () => { try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setCopied(false); } };
  const save = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown' })); a.download = `TradeBrain_${day}.md`; a.click(); window.setTimeout(() => URL.revokeObjectURL(a.href), 3000); };
  return (
    <div className="tb-modal" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="tb-dialog wide">
        <header><h3>✦ Coach Claude</h3><select value={day} onChange={(e) => setDay(e.target.value)}>{(dayKeys.length ? dayKeys : [day]).map((d) => <option key={d} value={d}>{d.split('-').reverse().join('/')}</option>)}</select><span className="tb-sp" /><button className="x" onClick={onClose} aria-label="Fechar">✕</button></header>
        <ol className="tb-steps3"><li><b>Copie o pacote do dia</b> (operações, revisões, regras e seus padrões de 2 semanas).</li><li><b>Cole no Claude</b> (claude.ai ou o app). Ele já vem com o pedido de análise.</li><li><b>Cole a resposta aqui</b>: fica guardada no dia e aparece no fechamento.</li></ol>
        <pre className="tb-pack">{text}</pre>
        <div className="tb-foot"><button className="b2" onClick={save}>Baixar .md</button><button className="b1" onClick={() => void copy()}>{copied ? '✓ Copiado' : 'Copiar pacote'}</button></div>
        <div className="tb-q">Observações do Claude para {day.split('-').reverse().join('/')}</div>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Cole aqui a análise do Claude" style={{ minHeight: 110 }} />
        <div className="tb-foot"><button className="b1" onClick={() => { onDay(day, { ...(days[day] ?? {}), coach: note.trim() }); onClose(); }}>Salvar observações</button></div>
      </div>
    </div>
  );
}
