import { useEffect, useMemo, useState } from 'react';
import { Lock, OctagonX, ShieldCheck, X } from 'lucide-react';
import type { DayPlanAccount } from '../desktop';

const fmt = (v: number) => Math.round(v).toLocaleString('pt-BR');
const money = (v: number) => `${v >= 0 ? '+' : '−'}US$ ${Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const LOSS_CHIPS = [100, 150, 200, 300];

/** Estado da Trava do dia (vem do Apex do PC, que vigia todas as contas). */
export function useDayPlan() {
  const api = window.apexDesktop?.dayplan;
  const [list, setList] = useState<DayPlanAccount[] | null>(null);
  useEffect(() => {
    if (!api) return;
    void api.get().then((r) => { if (r.ok) setList(r.data); });
    const off = api.onState((l) => setList(l));
    return off;
  }, [api]);
  return { available: Boolean(api), list };
}

/** Selo no topo: quanto do risco do dia já foi usado (ou "Defina o risco do dia"). */
export function DayPlanChip({ list, onOpen }: { list: DayPlanAccount[]; onOpen: () => void }) {
  const live = list.filter((a) => a.status !== 'offline');
  if (!live.length) return null;
  const none = live.filter((a) => a.status === 'none');
  const locked = live.filter((a) => a.status === 'locked');
  const active = live.filter((a) => a.status === 'active' && a.plan);
  if (none.some((a) => a.required)) return <button className="dp-chip need" onClick={onOpen} title="Antes de operar, defina a perda máxima e a meta de hoje"><ShieldCheck size={14} />Defina o risco do dia</button>;
  if (none.length && !live.some((a) => a.status === 'active' || a.status === 'locked')) return <button className="dp-chip opt" onClick={onOpen} title="Opcional: defina a perda máxima e a meta de hoje; ao bater, a conta trava até amanhã" aria-label="Plano do dia (opcional)"><ShieldCheck size={14} /><span className="dp-lbl">Plano do dia</span></button>;
  // a conta mais apertada (maior % do risco usado)
  const worst = active.map((a) => ({ a, used: Math.max(0, -(a.net ?? 0)) / (a.plan?.loss || 1) })).sort((x, y) => y.used - x.used)[0];
  if (!worst && locked.length) return <button className="dp-chip locked" onClick={onOpen}><Lock size={13} />{locked.length > 1 ? `${locked.length} contas travadas` : `${locked[0].name}: travada`}</button>;
  if (!worst) return null;
  const { a, used } = worst;
  return (
    <button className={`dp-chip ${used >= 0.7 ? 'hot' : ''} ${locked.length ? 'has-lock' : ''}`} onClick={onOpen} title={`${a.name}: perda máxima US$ ${fmt(a.plan!.loss)}${a.plan!.target ? ` · meta US$ ${fmt(a.plan!.target)}` : ''}`}>
      <ShieldCheck size={14} />
      <span className="dp-net">{money(a.net ?? 0)}</span>
      <span className="dp-of">de −{fmt(a.plan!.loss)}{a.plan!.target ? ` · meta +${fmt(a.plan!.target)}` : ''}</span>
      <i className="dp-bar"><b style={{ width: `${Math.min(100, used * 100)}%` }} /></i>
      {locked.length > 0 && <em><Lock size={11} />{locked.length}</em>}
    </button>
  );
}

/** Plano do dia: a primeira coisa do dia. Perda máxima (e meta) por conta; depois só dá para apertar. */
export function DayPlanDialog({ list, onClose, firstOfDay }: { list: DayPlanAccount[]; onClose: () => void; firstOfDay: boolean }) {
  const api = window.apexDesktop?.dayplan;
  const shown = list.filter((a) => a.status !== 'offline');
  const pending = shown.filter((a) => a.status === 'none');
  const [same, setSame] = useState(true);
  const init = (a: DayPlanAccount) => ({ loss: String(a.plan?.loss ?? a.suggestion?.loss ?? 200), target: String(a.plan?.target ?? a.suggestion?.target ?? 0) });
  const [form, setForm] = useState<Record<string, { loss: string; target: string }>>(() => Object.fromEntries(shown.map((a) => [a.id, init(a)])));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const first = pending[0]?.id ?? shown[0]?.id;
  const val = (id: string) => form[id] ?? { loss: '200', target: '0' };
  const set = (id: string, patch: Partial<{ loss: string; target: string }>) => setForm((f) => {
    const next = { ...f, [id]: { ...val(id), ...patch } };
    if (same && pending.some((p) => p.id === id)) for (const p of pending) next[p.id] = { ...next[id] };
    return next;
  });
  const num = (s: string) => { const v = Number(String(s).replace(',', '.')); return Number.isFinite(v) ? v : 0; };

  const start = async () => {
    if (!api) return;
    setBusy(true); setMsg(null);
    const errors: string[] = [];
    for (const a of pending) {
      const v = val(a.id);
      const r = await api.set({ account: a.id, loss: num(v.loss), target: num(v.target) });
      if (!r.ok) errors.push(`${a.name}: ${r.message}`);
    }
    setBusy(false);
    if (errors.length) setMsg({ ok: false, text: errors.join(' · ') }); else onClose();
  };
  const tighten = async (a: DayPlanAccount) => {
    if (!api) return;
    const v = val(a.id);
    const r = await api.set({ account: a.id, loss: num(v.loss), target: num(v.target) });
    setMsg(r.ok ? { ok: true, text: `${a.name}: limites apertados.` } : { ok: false, text: r.message });
  };
  const editor = (a: DayPlanAccount, tightenOnly: boolean) => {
    const v = val(a.id); const loss = num(v.loss); const target = num(v.target);
    return (
      <div className="dp-edit">
        <label>Perda máxima do dia
          <div className="dp-chips">{LOSS_CHIPS.filter((c) => !tightenOnly || c <= (a.plan?.loss ?? Infinity)).map((c) => <button key={c} className={loss === c ? 'on' : ''} onClick={() => set(a.id, { loss: String(c) })}>US$ {c}</button>)}
            <span className="dp-in">US$<input inputMode="decimal" value={v.loss} onChange={(e) => set(a.id, { loss: e.target.value.replace(/[^\d.,]/g, '') })} aria-label={`Perda máxima de ${a.name}`} /></span></div>
        </label>
        <label>Meta de lucro do dia (trava ao bater)
          <div className="dp-chips">
            {!tightenOnly && <button className={target === 0 ? 'on' : ''} onClick={() => set(a.id, { target: '0' })}>Sem meta</button>}
            {[1, 1.5, 2].map((m) => loss > 0 && (!tightenOnly || !a.plan?.target || loss * m <= a.plan.target) ? <button key={m} className={target === loss * m ? 'on' : ''} onClick={() => set(a.id, { target: String(loss * m) })}>{String(m).replace('.', ',')}× = US$ {fmt(loss * m)}</button> : null)}
            <span className="dp-in">US$<input inputMode="decimal" value={v.target === '0' ? '' : v.target} placeholder="0" onChange={(e) => set(a.id, { target: e.target.value.replace(/[^\d.,]/g, '') || '0' })} aria-label={`Meta de ${a.name}`} /></span>
          </div>
        </label>
      </div>
    );
  };

  return (
    <div className="modal-backdrop dp-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !firstOfDay) onClose(); }}>
      <section className="dp" role="dialog" aria-label="Plano do dia">
        <header>
          <div><span className="eyebrow">TRAVA DO DIA</span><h3>{pending.length ? 'Antes de operar: qual o seu risco hoje?' : 'Plano do dia'}</h3></div>
          <button className="icon-button" onClick={onClose} aria-label="Fechar"><X size={16} /></button>
        </header>
        {pending.length > 0 && <p className="dp-lead">Defina quanto você aceita perder hoje. Ao bater a perda ou a meta, o Apex <b>fecha tudo da conta e trava até amanhã</b>. Durante o dia dá para apertar, nunca afrouxar. Sem plano, a boleta não envia entradas.</p>}
        {pending.length > 1 && <label className="dp-same"><input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)} />Mesmo risco e meta para todas as contas</label>}
        <div className="dp-list">
          {shown.map((a) => (
            <div key={a.id} className={`dp-acc ${a.status}`}>
              <div className="dp-acc-h">
                <b>{a.name}</b>
                {a.status === 'none' && <span className="dp-tag need">sem plano</span>}
                {a.status === 'loading' && <span className="dp-tag">lendo o MT5…</span>}
                {a.status === 'active' && <span className="dp-tag ok">operando</span>}
                {a.status === 'locked' && <span className="dp-tag lock"><Lock size={11} />travada até amanhã</span>}
                <span className="dp-sp" />
                {a.net !== null && <span className={`dp-num ${a.net >= 0 ? 'pos' : 'neg'}`}>{money(a.net)} hoje</span>}
              </div>
              {a.status === 'none' && (!same || a.id === first) && editor(a, false)}
              {a.status === 'none' && same && a.id !== first && <p className="dp-mute">Mesmo plano da primeira conta.</p>}
              {a.status === 'active' && a.plan && <>
                <div className="dp-prog"><span>Perda máxima US$ {fmt(a.plan.loss)}{a.plan.target ? ` · meta US$ ${fmt(a.plan.target)}` : ' · sem meta'}</span><span>{a.room !== null ? `sobram US$ ${fmt(a.room)} contando os stops abertos` : ''}</span></div>
                <i className="dp-bar big"><b style={{ width: `${Math.min(100, (Math.max(0, -(a.net ?? 0)) / a.plan.loss) * 100)}%` }} /></i>
                <details><summary>Apertar os limites de hoje</summary>{editor(a, true)}<button className="secondary-button" onClick={() => void tighten(a)}>Apertar</button></details>
              </>}
              {a.status === 'locked' && a.plan && <p className="dp-lockmsg">{a.plan.reason === 'target' ? `Meta batida (${money(a.plan.lockNet ?? 0)}). Lucro protegido: a conta volta amanhã.` : `Perda do dia atingida (${money(a.plan.lockNet ?? 0)}). Pare por hoje: a conta volta amanhã.`}{(a.positions || a.orders) ? ' Fechando o que ainda está aberto…' : ''}</p>}
            </div>))}
        </div>
        {msg && <p className={`dp-msg ${msg.ok ? 'ok' : 'bad'}`}>{msg.text}</p>}
        <footer>
          {pending.length > 0 ? <>
            <button className="secondary-button" onClick={onClose}>Só olhar o mercado</button>
            <button className="dp-go" disabled={busy || pending.some((a) => num(val(same ? first : a.id).loss) < 1)} onClick={() => void start()}>{busy ? 'Salvando…' : 'Começar o dia'}</button>
          </> : <button className="secondary-button" onClick={onClose}>Fechar</button>}
        </footer>
      </section>
    </div>
  );
}

/** Zerar tudo: fecha as posições e cancela as pendentes de TODAS as contas. */
export function FlattenAllDialog({ list, onClose, onDone }: { list: DayPlanAccount[]; onClose: () => void; onDone: (text: string, ok: boolean) => void }) {
  const api = window.apexDesktop?.dayplan;
  const open = useMemo(() => list.filter((a) => a.positions || a.orders), [list]);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!api) return;
    setBusy(true);
    const r = await api.flattenAll();
    setBusy(false);
    if (!r.ok) { onDone(r.message, false); return; }
    const bad = r.data.filter((x) => !x.ok);
    onDone(bad.length ? `Zerar tudo: ${r.data.length - bad.length} ok, ${bad.length} falharam (${bad.map((x) => `${x.account} ${x.symbol}: ${x.message}`).join(' · ')})` : r.data.length ? `Zerar tudo: ${r.data.length} pedido(s) executado(s) em ${new Set(r.data.map((x) => x.account)).size} conta(s).` : 'Nada aberto nas contas.', !bad.length);
    onClose();
  };
  return (
    <div className="modal-backdrop dp-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <section className="dp dp-zero" role="dialog" aria-label="Zerar tudo">
        <header><div><span className="eyebrow">TODAS AS CONTAS</span><h3>Zerar tudo?</h3></div><button className="icon-button" onClick={onClose} aria-label="Fechar"><X size={16} /></button></header>
        <p className="dp-lead">Fecha todas as posições a mercado e cancela todas as ordens pendentes, em todas as contas, direto pelo Apex.</p>
        <div className="dp-list">{open.length ? open.map((a) => (
          <div key={a.id} className="dp-zrow"><b>{a.name}</b><span>{a.positions} posição(ões) · {a.orders} pendente(s)</span>{a.net !== null && <span className={`dp-num ${a.net >= 0 ? 'pos' : 'neg'}`}>{money(a.net)} hoje</span>}</div>))
          : <p className="dp-mute">Nenhuma posição ou pendente aberta agora.</p>}</div>
        <footer><button className="secondary-button" onClick={onClose} disabled={busy}>Cancelar</button><button className="dp-go danger" disabled={busy} onClick={() => void go()}><OctagonX size={15} />{busy ? 'Fechando…' : 'Zerar tudo agora'}</button></footer>
      </section>
    </div>
  );
}
