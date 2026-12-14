import { useState } from 'react';
import { DEFAULT_PLAYBOOK, checkLabel, fmtRR, rrOf, savePlaybook, type Playbook } from './data';

const RR_PRESETS = [1, 1.5, 2, 2.5, 3, 4, 5];

/** Seu playbook: os setups e o checklist que a revisão usa (os itens com ● o Apex mede sozinho). */
export default function PlaybookDialog({ value, onClose, onSave }: { value: Playbook; onClose: () => void; onSave: (p: Playbook) => void }) {
  const [pb, setPb] = useState<Playbook>(value);
  const [setup, setSetup] = useState('');
  const [item, setItem] = useState('');
  const save = () => { savePlaybook(pb); onSave(pb); onClose(); };
  return (
    <div className="tb-modal" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="tb-dialog">
        <header><h3>Playbook</h3><span className="tb-sp" /><button className="x" onClick={onClose} aria-label="Fechar">✕</button></header>
        <div className="tb-q">Risco-retorno que você quer<small>O mínimo de alvo para cada 1 de stop. A revisão e a Evolução conferem suas entradas contra isso.</small></div>
        <div className="tb-rrpick">
          {RR_PRESETS.map((v) => <button key={v} className={rrOf(pb) === v ? 'on' : ''} onClick={() => setPb({ ...pb, rr: v })}>{fmtRR(v)}</button>)}
          <label>1:<input type="number" min={0.2} max={20} step={0.1} value={rrOf(pb)} onChange={(e) => { const v = Number(e.target.value); if (v > 0) setPb({ ...pb, rr: v }); }} /></label>
          <small>Para empatar com {fmtRR(rrOf(pb))} você precisa acertar {Math.ceil(100 / (1 + rrOf(pb)))}% das entradas.</small>
        </div>
        <div className="tb-q">Setups<small>Os modelos que você opera. Na revisão você marca qual foi.</small></div>
        <div className="tb-chips good">{pb.setups.map((s) => <button key={s} className="on" title="Remover" onClick={() => setPb({ ...pb, setups: pb.setups.filter((x) => x !== s) })}>{s} ✕</button>)}</div>
        <form className="tb-add" onSubmit={(e) => { e.preventDefault(); const v = setup.trim(); if (v && !pb.setups.includes(v)) setPb({ ...pb, setups: [...pb.setups, v] }); setSetup(''); }}><input value={setup} onChange={(e) => setSetup(e.target.value)} placeholder="Novo setup (ex.: Turtle Soup)" /><button className="b2">Adicionar</button></form>
        <div className="tb-q">Checklist<small>● = o Apex confere sozinho pelos dados do MT5.</small></div>
        <div className="tb-checks">{pb.checklist.map((c) => <div key={c.id} className="tb-check"><span>{checkLabel(c, pb)}</span>{c.auto && <em>●</em>}<button className="x" onClick={() => setPb({ ...pb, checklist: pb.checklist.filter((x) => x.id !== c.id) })} aria-label="Remover">✕</button></div>)}</div>
        <form className="tb-add" onSubmit={(e) => { e.preventDefault(); const v = item.trim(); if (v) setPb({ ...pb, checklist: [...pb.checklist, { id: `c${Date.now().toString(36)}`, label: v }] }); setItem(''); }}><input value={item} onChange={(e) => setItem(e.target.value)} placeholder="Novo item (ex.: Esperei o displacement)" /><button className="b2">Adicionar</button></form>
        <div className="tb-foot"><button className="b2" onClick={() => setPb(DEFAULT_PLAYBOOK)}>Restaurar padrão</button><button className="b1" onClick={save}>Salvar</button></div>
      </div>
    </div>
  );
}
