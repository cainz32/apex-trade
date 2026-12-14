import { useEffect, useRef, useState } from 'react';
import { Brain, BookOpen, Copy, Pencil, Plus, Shield, Trash2 } from 'lucide-react';
import { checkGuard, loadGuard, type GuardSettings } from '../lib/guard';
import type { HistoryTrade } from '../lib/types';
import type { ThemeTemplate } from '../lib/themes';

/** Abas dos layouts no topo (visual Limpo), como as abas de um navegador. */
export function WorkspaceTabs({ list, activeId, onSwitch, onNew }: { list: { id: string; name: string }[]; activeId: string | null; onSwitch: (id: string) => void; onNew: () => void }) {
  return (
    <div className="ws-tabs" role="tablist" aria-label="Layouts">
      {list.slice(0, 9).map((w, i) => (
        <button key={w.id} role="tab" aria-selected={w.id === activeId} className={w.id === activeId ? 'on' : ''} onClick={() => onSwitch(w.id)} title={`${w.name} (Alt+${i + 1})`}>
          {w.name}<kbd>Alt+{i + 1}</kbd>
        </button>
      ))}
      <button className="ws-tab-new" onClick={onNew} title="Salvar a tela atual como layout novo" aria-label="Novo layout"><Plus size={14} /></button>
    </div>
  );
}

/** Selo do guarda-costas no topo: verde com as entradas e losses do dia, vermelho quando bloqueia. Clique abre as regras. */
export function GuardChip({ trades, serverOffset, onOpen }: { trades: HistoryTrade[]; serverOffset: number; onOpen: () => void }) {
  const [g, setG] = useState<GuardSettings>(loadGuard);
  const [, tick] = useState(0);
  useEffect(() => {
    const on = (event: Event) => setG((event as CustomEvent<GuardSettings>).detail);
    window.addEventListener('apex:guard', on);
    const timer = window.setInterval(() => tick((v) => v + 1), 15000); // pausa de loss vai contando
    return () => { window.removeEventListener('apex:guard', on); window.clearInterval(timer); };
  }, []);
  if (!g.enabled) return <button className="guard-chip off" onClick={onOpen} title="Guarda-costas desligado: clique para ligar as regras de disciplina" aria-label="Guarda-costas (desligado)"><Shield size={13} /><span className="gc-text">Guarda-costas</span></button>;
  const v = checkGuard(g, trades, Date.now() / 1000 + serverOffset, { stop: 0, riskMoney: null });
  const day = Math.floor((Date.now() / 1000 + serverOffset) / 86400);
  const opened = trades.filter((t) => Math.floor(t.open_time / 86400) === day).length;
  const losses = trades.filter((t) => t.net < 0 && Math.floor(t.close_time / 86400) === day).length;
  const text = v.ok ? `${opened}${g.maxTrades ? `/${g.maxTrades}` : ''} trades · ${losses} loss${losses === 1 ? '' : 'es'}` : (v.reason ?? '').replace('Guarda-costas: ', '').replace(/\..*$/, '');
  return <button className={`guard-chip ${v.ok ? 'on' : 'stop'}`} onClick={onOpen} title={v.reason ?? `Guarda-costas ligado · ${text} · ${v.info}`} aria-label={`Guarda-costas: ${text}`}><Shield size={13} /><span className="gc-text">{text}</span></button>;
}

/** Menu de temas salvos: prontos + os seus; salvar o visual atual com um nome. */
export function ThemeMenu({ themes, activeId, onApply, onSave, onRename, onDuplicate, onDelete }: {
  themes: ThemeTemplate[]; activeId: string | null;
  onApply: (t: ThemeTemplate) => void; onSave: (name: string) => void; onRename: (id: string, name: string) => void; onDuplicate: (t: ThemeTemplate) => void; onDelete: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('Meu tema');
  const [edit, setEdit] = useState<{ id: string; name: string } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);
  const active = themes.find((t) => t.id === activeId);
  const Swatch = ({ t }: { t: ThemeTemplate }) => <span className="tm-swatch"><b style={{ background: t.swatch[0] }} /><b style={{ background: t.swatch[1] }} /></span>;
  return (
    <div className="b-menu-wrap tm" ref={ref}>
      <button className={`tm-btn ${open ? 'active' : ''}`} onClick={() => setOpen((v) => !v)} aria-expanded={open} title="Temas salvos">
        {active ? <Swatch t={active} /> : <span className="tm-swatch"><b /><b /></span>}<span className="tm-name">{active?.name ?? 'Tema'}</span><span aria-hidden="true">▾</span>
      </button>
      {open && <div className="b-glass b-menu right tm-menu">
        <div className="b-menu-title">TEMAS SALVOS</div>
        {themes.map((t) => (
          <div key={t.id} className={`tm-row ${t.id === activeId ? 'on' : ''}`}>
            {edit?.id === t.id ? <input className="tm-edit" autoFocus value={edit.name} maxLength={30} aria-label="Nome do tema"
              onChange={(e) => setEdit({ id: t.id, name: e.target.value })} onBlur={() => { onRename(t.id, edit.name); setEdit(null); }}
              onKeyDown={(e) => { if (e.key === 'Enter') { onRename(t.id, edit.name); setEdit(null); } if (e.key === 'Escape') { e.stopPropagation(); setEdit(null); } }} />
              : <button className="tm-apply" onClick={() => { onApply(t); setOpen(false); }}><Swatch t={t} /><span><b>{t.name}</b><small>{t.hint ?? (t.theme === 'light' ? 'claro' : 'escuro') + (t.look === 'limpo' ? ' · Limpo' : '')}</small></span></button>}
            <span className="tm-acts">
              {!t.builtIn && <button title="Renomear" aria-label={`Renomear ${t.name}`} onClick={() => setEdit({ id: t.id, name: t.name })}><Pencil size={12} /></button>}
              <button title="Duplicar" aria-label={`Duplicar ${t.name}`} onClick={() => onDuplicate(t)}><Copy size={12} /></button>
              {!t.builtIn && <button title="Apagar" aria-label={`Apagar ${t.name}`} onClick={() => onDelete(t.id)}><Trash2 size={12} /></button>}
            </span>
          </div>
        ))}
        <div className="tm-save">
          <input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} aria-label="Nome do novo tema" onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) onSave(name); }} />
          <button disabled={!name.trim()} onClick={() => onSave(name)}>Salvar atual</button>
        </div>
        <small className="tm-note">Salva claro/escuro, o visual (Atual ou Limpo) e as cores do gráfico e das velas.</small>
      </div>}
    </div>
  );
}

/** Abre o Trade Brain Apex (janela própria). Mostra quantos trades dos últimos 14 dias faltam revisar. */
export function BrainButton({ trades, login }: { trades: HistoryTrade[]; login: string | null | undefined }) {
  const [pending, setPending] = useState(0);
  useEffect(() => {
    const count = () => {
      let reviewed: Record<string, { reviewedAt?: number }> = {};
      try { reviewed = JSON.parse(localStorage.getItem(`apex:brain:reviews:v1:${login ?? ''}`) ?? '{}') ?? {}; } catch { /* */ }
      const since = Date.now() / 1000 - 14 * 86400;
      setPending(trades.filter((t) => t.close_time > since && !reviewed[t.position]?.reviewedAt).length);
    };
    count();
    window.addEventListener('storage', count);
    return () => window.removeEventListener('storage', count);
  }, [trades, login]);
  const open = () => {
    if (window.apexDesktop?.openBrain) void window.apexDesktop.openBrain();
    else window.open(`${location.origin}${location.pathname}#brain`, 'apex-brain');
  };
  // Fechamento do último dia (feito no Brain): aparece uma vez por dia, antes de operar.
  const today = new Date().toLocaleDateString('sv-SE');
  const [note, setNote] = useState<{ day: string; repeat?: string; cut?: string; coach?: string } | null>(null);
  useEffect(() => {
    try {
      if (localStorage.getItem('apex:brain:note-seen') === today) return;
      const days = JSON.parse(localStorage.getItem(`apex:brain:days:v1:${login ?? ''}`) ?? '{}') as Record<string, { repeat?: string; cut?: string; coach?: string; closedAt?: number }>;
      const last = Object.keys(days).filter((k) => k < today && days[k]?.closedAt && (days[k].repeat || days[k].cut)).sort().pop();
      if (last) setNote({ day: last, ...days[last] });
    } catch { /* sem armazenamento */ }
  }, [login, today]);
  const dismiss = () => { setNote(null); try { localStorage.setItem('apex:brain:note-seen', today); } catch { /* */ } };
  return <>
    <button className="brain-chip" onClick={open} title={`Trade Brain Apex: revisar, evoluir e treinar${pending > 0 ? ` · ${pending} trades para revisar` : ''}`} aria-label="Trade Brain"><Brain size={14} /><span className="brain-lbl">Trade Brain</span>{pending > 0 && <em>{pending}</em>}</button>
    <button className="brain-chip" onClick={() => window.open('http://127.0.0.1:8765/journal/', 'trade-journal')} title="Trade Journal no navegador (os dados ficam no seu PC)" aria-label="Trade Journal"><BookOpen size={14} /><span className="brain-lbl">Journal</span></button>
    {note && <div className="brain-note" role="status">
      <b><Brain size={13} />Seu fechamento de {note.day.split('-').reverse().slice(0, 2).join('/')}</b>
      {note.repeat && <p><span>Repita</span>{note.repeat}</p>}
      {note.cut && <p><span className="cut">Corte</span>{note.cut}</p>}
      <div><button onClick={() => { dismiss(); open(); }}>Abrir o Brain</button><button onClick={dismiss}>Entendi</button></div>
    </div>}
  </>;
}
