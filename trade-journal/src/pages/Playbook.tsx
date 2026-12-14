import { useState } from 'react';
import { ChevronRight, Plus, Sparkles } from 'lucide-react';
import type { Trade } from '../lib/store';
import { remove, uid, upsert, useData, type Setup } from '../lib/store';
import { fmtMoney, fmtPct, fmtR, summarize } from '../lib/stats';
import { Field, Modal } from '../components/ui';

/** Estratégia: cada setup com as regras e o resultado real. O coach usa isso para comparar seus trades. */
export default function Playbook({ trades }: { trades: Trade[] }) {
  const d = useData(); const cur = d.settings.currency;
  const [edit, setEdit] = useState<Setup | null>(null);
  return (
    <div className="page">
      <div className="pg-head"><div><h1>Estratégia</h1><small>{d.setups.length} estratégias definidas</small></div><span className="sp" /><button className="primary" onClick={() => setEdit({ id: uid(), name: '', color: '#3b6cff', rules: [], minRR: 2 })}><Plus size={15} /> Nova estratégia</button></div>
      <div className="banner soft"><span className="bn-ic"><Sparkles size={15} /></span><div><b>Seu coach lê estas regras</b><small>Marque a estratégia em cada trade. O coach compara cada operação com as regras dela (condições de entrada, invalidação, RR mínimo), e não com uma ideia genérica de trade bom.</small></div></div>
      <div className="strat-grid">
        {d.setups.map((s) => { const st = summarize(trades.filter((t) => t.setup === s.name)); return (
          <article key={s.id} className="strat" onClick={() => setEdit(s)}>
            <header><i style={{ background: s.color }} /><div><b>{s.name}</b><small>{(s.short || s.name.slice(0, 4)).toUpperCase()} · RR mín.: {s.minRR ?? '—'}R</small></div><ChevronRight size={15} className="muted" /></header>
            <div className="strat-nums">
              <div><b>{st.count}</b><small>Trades</small></div><div><b>{fmtPct(st.winRate)}</b><small>Acerto</small></div>
              <div><b className={st.net >= 0 ? 'pos' : 'neg'}>{fmtMoney(st.net, cur, true)}</b><small>P&L</small></div><div><b>{fmtR(st.avgR)}</b><small>R médio</small></div>
            </div>
            <div className="sc-tags">{s.rules.filter(Boolean).slice(0, 5).map((r) => <span key={r} className="tag">{r}</span>)}</div>
            {s.notes && <p className="muted">{s.notes}</p>}
          </article>); })}
      </div>
      {edit && <Modal title="Estratégia" onClose={() => setEdit(null)} footer={<>{d.setups.some((x) => x.id === edit.id) && <button className="ghost danger" onClick={() => { remove('setups', edit.id); setEdit(null); }}>Apagar</button>}<span className="sp" /><button className="primary" disabled={!edit.name} onClick={() => { upsert('setups', { ...edit, rules: edit.rules.map((r) => r.trim()).filter(Boolean) }); setEdit(null); }}>Salvar</button></>}>
        <div className="form-grid">
          <Field label="Nome" span={3}><input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus /></Field>
          <Field label="Sigla"><input value={edit.short ?? ''} maxLength={5} onChange={(e) => setEdit({ ...edit, short: e.target.value })} placeholder="FVG" /></Field>
          <Field label="RR mínimo"><input value={edit.minRR ?? ''} onChange={(e) => setEdit({ ...edit, minRR: Number(e.target.value.replace(',', '.')) || undefined })} /></Field>
          <Field label="Cor"><input type="color" value={edit.color} onChange={(e) => setEdit({ ...edit, color: e.target.value })} /></Field>
          <Field label="Regras de entrada (uma por linha)" span={6}><textarea rows={6} value={edit.rules.join('\n')} onChange={(e) => setEdit({ ...edit, rules: e.target.value.split('\n') })} /></Field>
          <Field label="Quando NÃO entrar / invalidação" span={6}><textarea rows={3} value={edit.notes ?? ''} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></Field>
        </div>
      </Modal>}
    </div>
  );
}
