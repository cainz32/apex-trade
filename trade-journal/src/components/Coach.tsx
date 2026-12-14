import { useEffect, useRef, useState } from 'react';
import { ArrowUp, BookmarkPlus, RotateCcw, X } from 'lucide-react';
import { ask, QUESTIONS, type Answer } from '../lib/coach';
import { getData, uid, upsert, type Trade } from '../lib/store';
import { fmtMoney } from '../lib/stats';

type Msg = { q: string; a: Answer };

/** Anel do Coach no canto: pergunte sobre seus trades e ele responde com os seus próprios números. */
export default function Coach({ trades }: { trades: Trade[] }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'coach' | 'prop'>('coach');
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [q, setQ] = useState('');
  const [saved, setSaved] = useState<number | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs]);
  useEffect(() => { const fn = (e: Event) => { setOpen(true); const text = (e as CustomEvent<string>).detail; if (text) go(text); }; window.addEventListener('tj:coach', fn); return () => window.removeEventListener('tj:coach', fn); });
  const go = (text: string) => { if (!text.trim()) return; setMsgs((m) => [...m, { q: text, a: ask(text, trades, getData()) }]); setQ(''); };
  const save = (m: Msg, i: number) => {
    const now = new Date().toISOString();
    upsert('notes', { id: uid(), title: m.q, folder: 'Coach', videos: [], stamps: false, created: now, updated: now, seconds: 0,
      lines: [m.a.title, ...m.a.lines, ...(m.a.bars ?? []).map((b) => `• ${b.key}: ${fmtMoney(b.value, getData().settings.currency, true)}`)].map((text) => ({ id: uid(), text })) });
    setSaved(i); window.setTimeout(() => setSaved(null), 2000);
  };
  const cur = getData().settings.currency;
  return (
    <>
      <button className={`coach-ring ${open ? 'on' : ''}`} onClick={() => setOpen(!open)} aria-label="Coach" title="Coach: pergunte sobre seus trades"><i /></button>
      {open && (
        <div className="coach">
          <header><b>{tab === 'coach' ? 'Coach' : 'Guia das mesas'}</b><span className="sp" /><button className="icon xs" onClick={() => setMsgs([])} aria-label="Limpar"><RotateCcw size={13} /></button><button className="icon xs" onClick={() => setOpen(false)} aria-label="Fechar"><X size={14} /></button></header>
          <div className="seg xs full">{(['coach', 'prop'] as const).map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t === 'coach' ? 'Coach' : 'Prop firm'}</button>)}</div>
          <div className="coach-body">
            {!msgs.length && <div className="coach-hi"><i className="coach-logo" /><b>O que você quer saber?</b><small>Seu coach leu todos os trades que você registrou. Nada sai do seu PC.</small>
              {QUESTIONS[tab].map((x) => <button key={x} onClick={() => go(x)}>{x}</button>)}</div>}
            {msgs.map((m, i) => (
              <div key={i} className="coach-msg">
                <div className="q">{m.q}</div>
                <div className={`a t-${m.a.tone ?? 'tip'}`}>
                  <b>{m.a.title}</b>
                  {m.a.bars && m.a.bars.length > 0 && (() => { const mx = Math.max(...m.a.bars.map((b) => Math.abs(b.value))) || 1; return <div className="c-bars">{m.a.bars.map((b) => <div key={b.key}><span>{b.key}</span><i><em className={b.value >= 0 ? 'p' : 'n'} style={{ width: `${(Math.abs(b.value) / mx) * 100}%` }} /></i><b className={b.value >= 0 ? 'pos' : 'neg'}>{m.a.pct ? `${Math.round(b.value * 100)}% da meta` : fmtMoney(b.value, cur, true)}</b></div>)}</div>; })()}
                  {m.a.lines.map((l, k) => <p key={k}>{l}</p>)}
                  <button className="ghost xs" onClick={() => save(m, i)}><BookmarkPlus size={12} /> {saved === i ? 'Salvo em Estudos' : 'Salvar como nota'}</button>
                </div>
              </div>))}
            {msgs.length > 0 && <div className="coach-more">{QUESTIONS[tab].filter((x) => !msgs.some((m) => m.q === x)).slice(0, 3).map((x) => <button key={x} onClick={() => go(x)}>{x}</button>)}</div>}
            <div ref={end} />
          </div>
          <form className="coach-in" onSubmit={(e) => { e.preventDefault(); go(q); }}>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tab === 'coach' ? 'Pergunte ao coach…' : 'Pergunte sobre as mesas…'} />
            <button className="send" disabled={!q.trim()} aria-label="Enviar"><ArrowUp size={14} /></button>
          </form>
        </div>
      )}
    </>
  );
}
