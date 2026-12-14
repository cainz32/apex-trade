import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Clock, FileText, LineChart, Link2, Plus, Search, Trash2, Video } from 'lucide-react';
import type { NoteLine, StudyNote, Trade } from '../lib/store';
import { getData, remove, todayKey, uid, update, upsert, useData } from '../lib/store';
import { fmtMoney, net } from '../lib/stats';
import VideoPlayer, { fmtTime, type PlayerApi } from '../components/VideoPlayer';
import TradeChart from '../components/TradeChart';

const QUOTES: [string, string][] = [
  ['Recolha-se em si mesmo. A razão que guia você se basta quando age com justiça, e assim encontra a serenidade.', 'MARCO AURÉLIO · MEDITAÇÕES VII.28'],
  ['Você tem poder sobre a sua mente, não sobre os acontecimentos. Perceba isso e encontrará força.', 'MARCO AURÉLIO · MEDITAÇÕES'],
  ['Primeiro diga a si mesmo quem você quer ser; depois faça o que tem de fazer.', 'EPICTETO · DISCURSOS III.23'],
  ['Não é porque as coisas são difíceis que não ousamos; é porque não ousamos que elas são difíceis.', 'SÊNECA · CARTAS 104'],
  ['Sofremos mais na imaginação do que na realidade.', 'SÊNECA · CARTAS 13'],
  ['A melhor vingança é não ser como quem te feriu.', 'MARCO AURÉLIO · MEDITAÇÕES VI.6'],
  ['Nenhum homem é livre se não é senhor de si mesmo.', 'EPICTETO · FRAGMENTOS'],
];
const QWORD = ['Controle.', 'Foco.', 'Disciplina.', 'Coragem.', 'Calma.', 'Paciência.', 'Domínio.'];
const RATES = [0.5, 1, 1.25, 1.5, 1.75, 2];

const weekSeconds = (log: Record<string, number>) => { const m = new Date(); m.setHours(0, 0, 0, 0); m.setDate(m.getDate() - ((m.getDay() + 6) % 7)); return Object.entries(log).filter(([k]) => new Date(`${k}T12:00`) >= m).reduce((s, [, v]) => s + v, 0); };
const words = (n: StudyNote) => n.lines.reduce((s, l) => s + (l.text.trim() ? l.text.trim().split(/\s+/).length : 0), 0);
const newNote = (p: Partial<StudyNote>): StudyNote => { const now = new Date().toISOString(); return { id: uid(), title: '', folder: 'Geral', videos: [], stamps: true, lines: [{ id: uid(), text: '' }], created: now, updated: now, seconds: 0, ...p }; };

/** Sala de estudos: notas presas ao tempo do vídeo ou ao seu próprio trade. */
export default function Study({ trades }: { trades: Trade[] }) {
  const d = useData();
  const [open, setOpen] = useState<string | null>(null);
  const [mode, setMode] = useState<'video' | 'trade'>('video');
  const [link, setLink] = useState(''); const [q, setQ] = useState('');
  const qi = Math.floor(Date.now() / 86400000) % QUOTES.length;
  const note = d.notes.find((n) => n.id === open);
  if (note) return <NoteView key={note.id} note={note} trades={trades} onClose={() => setOpen(null)} onNew={() => { const n = newNote({}); upsert('notes', n); setOpen(n.id); }} />;
  const start = (p: Partial<StudyNote>) => { const n = newNote(p); upsert('notes', n); setOpen(n.id); setLink(''); };
  const list = [...d.notes].filter((n) => !q || `${n.title} ${n.folder} ${n.lines.map((l) => l.text).join(' ')}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.updated.localeCompare(a.updated));
  const wk = weekSeconds(d.studyLog); const today = d.studyLog[todayKey()] ?? 0;
  return (
    <div className="page study">
      <div className="pg-head"><div><h1>Sala de estudos</h1><small>{d.notes.length} nota{d.notes.length === 1 ? '' : 's'}</small></div><span className="sp" /><label className="search sm"><Search size={14} /><input placeholder="Buscar nas notas" value={q} onChange={(e) => setQ(e.target.value)} /></label><button className="ghost" onClick={() => start({})}><Plus size={14} /> Nova nota</button></div>
      <div className="st-home">
        <div className="st-quote"><small>{QWORD[qi]}</small><blockquote>{QUOTES[qi][0]}</blockquote><cite>{QUOTES[qi][1]}</cite></div>
        <div className="st-start">
          <div className="pillbar sm"><button className={mode === 'video' ? 'on' : ''} onClick={() => setMode('video')}><Video size={13} /> Vídeo</button><button className={mode === 'trade' ? 'on' : ''} onClick={() => setMode('trade')}><LineChart size={13} /> Meu trade</button><span className="muted">Estude a partir de um vídeo, do seu próprio trade, ou dos dois.</span></div>
          {mode === 'video'
            ? <form className="st-link" onSubmit={(e) => { e.preventDefault(); if (link.trim()) start({ videos: [link.trim()], title: '' }); }}><Link2 size={15} /><input value={link} onChange={(e) => setLink(e.target.value)} placeholder="De qual vídeo são estas notas? Cole um link do YouTube ou de um .mp4" /><button className="primary sm" disabled={!link.trim()}>Abrir</button></form>
            : <select className="st-link" value="" onChange={(e) => { const t = trades.find((x) => x.id === e.target.value); if (t) start({ tradeId: t.id, title: `${t.symbol} ${t.side.toLowerCase()} · ${new Date(t.open).toLocaleDateString('pt-BR')}`, folder: 'Meus trades', stamps: false }); }}>
                <option value="">Escolha um trade seu para estudar…</option>{[...trades].sort((a, b) => b.open.localeCompare(a.open)).slice(0, 80).map((t) => <option key={t.id} value={t.id}>{new Date(t.open).toLocaleDateString('pt-BR')} · {t.symbol} {t.side} · {fmtMoney(net(t), d.settings.currency, true)}</option>)}</select>}
          <div className="st-week"><i style={{ ['--p' as string]: String(Math.min(100, (wk / 3600) * 100)) }} /><div><small>ESTA SEMANA</small><b>{Math.round(wk / 60)} min</b><small>Hoje {Math.round(today / 60)} min</small></div><span className="sp" /><span className="muted">meta: 60 min</span></div>
          <div className="st-recent"><header><small>RECENTES</small><span className="muted">{list.length} nota{list.length === 1 ? '' : 's'}</span></header>
            {!list.length && <p className="pn-empty">Nenhuma nota ainda. Cole um link de vídeo acima ou escolha um trade.</p>}
            {list.map((n) => <button key={n.id} onClick={() => setOpen(n.id)}><span className="st-ic">{n.videos.length ? <Video size={14} /> : n.tradeId ? <LineChart size={14} /> : <FileText size={14} />}</span><span className="st-t"><b>{n.title || 'Sem título'}</b><small>{n.lines.map((l) => l.text).filter(Boolean).join(' · ').slice(0, 90) || 'Vazia'}</small></span><span className="muted">{n.folder}</span><span className="muted">{new Date(n.updated).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })}</span><span className="muted">{words(n)} palavras</span></button>)}
          </div>
        </div>
      </div>
    </div>
  );
}

function NoteView({ note, trades, onClose, onNew }: { note: StudyNote; trades: Trade[]; onClose: () => void; onNew: () => void }) {
  const d = useData();
  const player = useRef<PlayerApi>(null);
  const [vi, setVi] = useState(0);
  const [side, setSide] = useState(false);
  const [rate, setRate] = useState(1);
  const [now, setNow] = useState(0);
  const [addVid, setAddVid] = useState('');
  const refs = useRef<Record<string, HTMLTextAreaElement | null>>({});
  const focusId = useRef<string | null>(null);
  const save = (p: Partial<StudyNote>) => upsert('notes', { ...getData().notes.find((n) => n.id === note.id)!, ...p, updated: new Date().toISOString() });
  const trade = useMemo(() => d.trades.find((t) => t.id === note.tradeId), [d.trades, note.tradeId]);
  const url = note.videos[vi];
  // relógio do vídeo e tempo de estudo (conta só com a janela em foco)
  useEffect(() => { const t = window.setInterval(() => setNow(player.current?.time() ?? 0), 500); return () => window.clearInterval(t); }, []);
  useEffect(() => {
    const t = window.setInterval(() => { if (!document.hasFocus()) return; const k = todayKey(); update((x) => ({ ...x, studyLog: { ...x.studyLog, [k]: (x.studyLog[k] ?? 0) + 15 }, notes: x.notes.map((n) => (n.id === note.id ? { ...n, seconds: n.seconds + 15 } : n)) })); }, 15000);
    return () => window.clearInterval(t);
  }, [note.id]);
  useEffect(() => { if (focusId.current) { refs.current[focusId.current]?.focus(); focusId.current = null; } });
  useEffect(() => { for (const el of Object.values(refs.current)) if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; } });
  const setLine = (id: string, p: Partial<NoteLine>) => save({ lines: note.lines.map((l) => (l.id === id ? { ...l, ...p } : l)) });
  const stampNow = () => (url && note.stamps && player.current ? Math.floor(player.current.time()) : undefined);
  const insertAfter = (i: number, line: NoteLine) => { const lines = [...note.lines]; lines.splice(i + 1, 0, line); focusId.current = line.id; save({ lines }); };
  const mark = () => { const t = Math.floor(player.current?.time() ?? 0); const last = note.lines[note.lines.length - 1]; if (last && !last.text.trim()) { setLine(last.id, { t }); focusId.current = last.id; } else insertAfter(note.lines.length - 1, { id: uid(), text: '', t }); };
  const seek = (t?: number) => { if (t !== undefined) player.current?.seek(t); };
  const media = (
    <div className="nv-media">
      {url ? <VideoPlayer ref={player} url={url} /> : trade ? <TradeChart trade={trade} /> : null}
      {url && <div className="nv-ctl">
        <span className="mono">{fmtTime(now)}</span>
        <button onClick={() => player.current?.seek(now - 5)}>−5s</button><button onClick={() => player.current?.seek(now + 5)}>+5s</button>
        <button className="on" onClick={() => { const r = RATES[(RATES.indexOf(rate) + 1) % RATES.length]; setRate(r); player.current?.rate(r); }}>{rate}x</button>
        <button onClick={mark}>Marcar {fmtTime(now)}</button>
        <span className="sp" />
        {note.videos.length > 1 && note.videos.map((_, i) => <button key={i} className={vi === i ? 'on' : ''} onClick={() => setVi(i)}>Vídeo {i + 1}</button>)}
        <div className="pillbar xs"><button className={!side ? 'on' : ''} onClick={() => setSide(false)}>Topo</button><button className={side ? 'on' : ''} onClick={() => setSide(true)}>Lado</button></div>
      </div>}
      <form className="nv-add" onSubmit={(e) => { e.preventDefault(); if (addVid.trim()) { save({ videos: [...note.videos, addVid.trim()] }); setVi(note.videos.length); setAddVid(''); } }}>
        <Plus size={13} /><input value={addVid} onChange={(e) => setAddVid(e.target.value)} placeholder={note.videos.length ? 'Adicionar outro vídeo (link)' : 'Adicionar um vídeo (link do YouTube ou .mp4)'} />
      </form>
    </div>
  );
  return (
    <div className="page study note-v">
      <div className="nv-top">
        <button className="icon" onClick={onClose} aria-label="Voltar"><ArrowLeft size={16} /></button>
        <span className="crumb">Estudos / <input className="folder" size={Math.max(4, note.folder.length)} value={note.folder} onChange={(e) => save({ folder: e.target.value })} /> / <b>{note.title || 'Sem título'}</b></span>
        <span className="sp" />
        <span className="chip"><Clock size={12} /> {Math.round(note.seconds / 60)} min</span>
        <button className="ghost sm" onClick={onNew}><Plus size={13} /> Nova nota</button>
        <button className="ghost sm danger" onClick={() => { if (confirm('Apagar esta nota?')) { remove('notes', note.id); onClose(); } }}><Trash2 size={13} /></button>
        <button className="primary sm dark" onClick={onClose}>Fechar a porta</button>
      </div>
      <div className={`nv-wrap ${side && url ? 'side' : ''}`}>
        {(url || trade || true) && media}
        <div className="nv-doc">
          <input className="nv-title" value={note.title} onChange={(e) => save({ title: e.target.value })} placeholder="Título da nota" />
          <div className="nv-meta"><span>{note.folder}</span><span>{words(note)} palavras</span>
            <select value={note.tradeId ?? ''} onChange={(e) => save({ tradeId: e.target.value || undefined })}><option value="">+ Adicionar seu trade a esta nota</option>{[...trades].sort((a, b) => b.open.localeCompare(a.open)).slice(0, 80).map((t) => <option key={t.id} value={t.id}>{new Date(t.open).toLocaleDateString('pt-BR')} · {t.symbol} {t.side} · {fmtMoney(net(t), d.settings.currency, true)}</option>)}</select></div>
          {trade && url && <div className="nv-trade"><TradeChart trade={trade} /></div>}
          {url && <div className="nv-stamps"><span>Tempo do vídeo</span><div className="pillbar xs"><button className={note.stamps ? 'on' : ''} onClick={() => save({ stamps: true })}>Ligado</button><button className={!note.stamps ? 'on' : ''} onClick={() => save({ stamps: false })}>Desligado</button></div><small>Linhas que você começa enquanto o vídeo toca ganham o tempo dele. Clique no tempo para voltar ao momento.</small></div>}
          <div className="nv-lines">
            {note.lines.map((l, i) => (
              <div key={l.id} className={`nv-line ${l.text.startsWith('# ') ? 'h' : ''}`}>
                <button className="nv-t" onClick={() => seek(l.t)} disabled={l.t === undefined} title={l.t !== undefined ? 'Ir para este momento' : undefined}>{l.t !== undefined ? fmtTime(l.t) : '•'}</button>
                <textarea ref={(el) => { refs.current[l.id] = el; }} rows={1} value={l.text} placeholder={i === 0 ? 'Escreva… (Enter = nova linha, "# " = título)' : ''}
                  onChange={(e) => setLine(l.id, { text: e.target.value, t: l.t ?? (l.text === '' && e.target.value ? stampNow() : undefined) })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); insertAfter(i, { id: uid(), text: '' }); }
                    else if (e.key === 'Backspace' && !l.text && note.lines.length > 1) { e.preventDefault(); focusId.current = note.lines[Math.max(0, i - 1)].id; save({ lines: note.lines.filter((x) => x.id !== l.id) }); }
                    else if (e.key === 'ArrowUp' && i > 0 && (e.currentTarget.selectionStart ?? 0) === 0) refs.current[note.lines[i - 1].id]?.focus();
                    else if (e.key === 'ArrowDown' && i < note.lines.length - 1 && (e.currentTarget.selectionStart ?? 0) === l.text.length) refs.current[note.lines[i + 1].id]?.focus();
                  }} />
              </div>))}
          </div>
        </div>
      </div>
    </div>
  );
}
