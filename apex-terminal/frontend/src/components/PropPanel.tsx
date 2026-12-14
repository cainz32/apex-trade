import { useState } from 'react';
import { Settings2, ShieldCheck, ShieldAlert } from 'lucide-react';
import { CUSTOM, FIRMS, type PropConfig, type PropProgram, type PropStatus } from '../lib/propRules';

interface Props {
  variant: 'full' | 'mini';
  config: PropConfig;
  status: PropStatus | null;
  currency: string;
  company?: string | null;
  confirmed: boolean;
  onConfig: (config: PropConfig) => void;
}

const money = (v: number, cur: string) => `${v < 0 ? '−' : ''}${cur === 'USD' ? 'US$ ' : `${cur} `}${Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function Meter({ label, ratio, left, right, tone }: { label: string; ratio: number; left: string; right: string; tone: 'risk' | 'goal' }) {
  const pct = Math.max(0, Math.min(1, ratio)) * 100;
  const level = tone === 'goal' ? 'goal' : ratio >= 0.9 ? 'danger' : ratio >= 0.6 ? 'warn' : 'ok';
  return (
    <div className="pp-meter">
      <div className="pp-meter-top"><span>{label}</span><b>{left}</b></div>
      <span className={`pp-bar ${level}`}><i style={{ width: `${pct}%` }} /></span>
      <small>{right}</small>
    </div>
  );
}

/** Regras da mesa: perda diária, perda máxima, meta, consistência e dias — com a situação da conta agora. */
export default function PropPanel({ variant, config, status, currency, company, confirmed, onConfig }: Props) {
  const [editing, setEditing] = useState(false);
  const firm = FIRMS.find((f) => f.id === config.firmId);
  const programs: PropProgram[] = firm ? [...firm.programs, CUSTOM] : [CUSTOM];
  const set = (patch: Partial<PropConfig>) => onConfig({ ...config, ...patch });
  const setProgram = (patch: Partial<PropProgram>) => onConfig({ ...config, program: { ...config.program, ...patch, id: config.program.id === 'custom' ? 'custom' : `${config.program.id}*` } });
  const s = status;

  if (variant === 'mini') {
    if (!config.enabled || !s) return null;
    return (
      <div className={`pp-mini ${s.breach ? 'breach' : ''}`} title={`${firm?.name ?? 'Mesa'} · ${config.program.name}`}>
        <div className="pp-mini-head">{s.breach ? <ShieldAlert size={13} /> : <ShieldCheck size={13} />}<span>{firm?.name ?? 'Regras da mesa'}</span><small>{config.program.name}</small></div>
        {s.daily && <Meter label="Perda diária" ratio={s.daily.ratio} left={`resta ${money(s.daily.remaining, currency)}`} right={`limite ${money(s.daily.limit, currency)}`} tone="risk" />}
        <Meter label="Perda máxima" ratio={s.max.ratio} left={`resta ${money(s.max.remaining, currency)}`} right={`piso ${money(s.max.floor, currency)}${config.program.maxLossType === 'trailing' ? ' (móvel)' : ''}`} tone="risk" />
      </div>
    );
  }

  return (
    <div className="db-card pp-card">
      <div className="db-card-head">
        <h3>{s?.breach ? <ShieldAlert size={15} /> : <ShieldCheck size={15} />} Regras da mesa</h3>
        <small>{config.enabled ? `${firm?.name ?? 'Personalizado'} · ${config.program.name} · conta de ${s ? money(s.size, currency) : '—'}` : 'desligado'}</small>
        <button className="db-icon" aria-label="Configurar regras da mesa" title="Configurar" onClick={() => setEditing((v) => !v)}><Settings2 size={14} /></button>
      </div>
      {!confirmed && config.enabled && <p className="pp-note warn">Detectei <b>{firm?.name ?? company}</b> pela corretora do MT5. Confira o programa e os valores em ⚙ (o MT5 não envia as regras; elas mudam por programa e fase).</p>}
      {!config.enabled && !editing && <p className="pp-note">Ligue em ⚙ para acompanhar perda diária, perda máxima, meta e consistência da sua mesa — com aviso ou zeragem automática antes de violar.</p>}
      {config.enabled && s && <div className="pp-grid">
        {s.daily ? <Meter label="Perda diária" ratio={s.daily.ratio} left={`resta ${money(s.daily.remaining, currency)}`} right={`usado ${money(s.daily.used, currency)} de ${money(s.daily.limit, currency)} (${config.program.dailyLossPct}%) · conta desde o saldo do início do dia (servidor)`} tone="risk" />
          : <div className="pp-meter"><div className="pp-meter-top"><span>Perda diária</span><b>sem regra</b></div></div>}
        <Meter label="Perda máxima" ratio={s.max.ratio} left={`resta ${money(s.max.remaining, currency)}`} right={`piso ${money(s.max.floor, currency)} · ${config.program.maxLossPct}% ${config.program.maxLossType === 'trailing' ? 'móvel (acompanha o maior saldo até o inicial)' : 'fixo'}`} tone="risk" />
        {s.target ? <Meter label="Meta de lucro" ratio={s.target.ratio} left={`${money(s.target.profit, currency)} de ${money(s.target.goal, currency)}`} right={`${Math.round(s.target.ratio * 100)}% da meta de ${config.program.profitTargetPct}%`} tone="goal" />
          : <div className="pp-meter"><div className="pp-meter-top"><span>Meta de lucro</span><b>conta financiada</b></div><small>lucro atual {money(s.size ? (s.max.remaining + s.max.floor) - s.size : 0, currency)}</small></div>}
        {s.consistency ? <div className="pp-meter">
          <div className="pp-meter-top"><span>Consistência ({config.program.consistencyPct}%)</span><b className={s.consistency.ok ? 'pos' : 'neg'}>{s.consistency.total > 0 ? `${(s.consistency.ratio * 100).toFixed(1)}%` : '—'}</b></div>
          <span className={`pp-bar ${s.consistency.ok ? 'ok' : 'danger'}`}><i style={{ width: `${Math.min(100, (s.consistency.ratio * 100 / config.program.consistencyPct) * 100)}%` }} /></span>
          <small>{s.consistency.total > 0 ? `melhor dia ${money(s.consistency.best, currency)} de ${money(s.consistency.total, currency)} de lucro total${s.consistency.ok ? '' : ` — passe de ${money(s.consistency.best / (config.program.consistencyPct / 100), currency)} de lucro total para liberar`}` : 'sem lucro ainda'}</small>
        </div> : <div className="pp-meter"><div className="pp-meter-top"><span>Consistência</span><b>sem regra</b></div></div>}
        {s.days && <div className="pp-meter"><div className="pp-meter-top"><span>Dias operados</span><b className={s.days.done >= s.days.min ? 'pos' : ''}>{s.days.done} / {s.days.min}</b></div></div>}
      </div>}
      {config.program.note && config.enabled && <p className="pp-note">{config.program.note}</p>}
      {editing && <div className="pp-form">
        <label className="pp-check"><input type="checkbox" checked={config.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> Acompanhar as regras da mesa nesta conta</label>
        <label>Mesa<select value={config.firmId} onChange={(e) => { const f = FIRMS.find((x) => x.id === e.target.value); set({ firmId: e.target.value, program: f?.programs[0] ?? CUSTOM }); }}>
          {FIRMS.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}<option value="custom">Outra / personalizado</option>
        </select></label>
        <label>Programa<select value={programs.some((p) => p.id === config.program.id) ? config.program.id : ''} onChange={(e) => { const p = programs.find((x) => x.id === e.target.value); if (p) set({ program: p }); }}>
          {!programs.some((p) => p.id === config.program.id) && <option value="">{config.program.name} (editado)</option>}
          {programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select></label>
        <label>Tamanho da conta<input inputMode="decimal" value={config.size || ''} placeholder="automático (1º depósito)" onChange={(e) => set({ size: Math.max(0, Number(e.target.value.replace(',', '.')) || 0) })} /></label>
        <label>Perda diária (%)<input inputMode="decimal" value={config.program.dailyLossPct} onChange={(e) => setProgram({ dailyLossPct: Math.max(0, Number(e.target.value.replace(',', '.')) || 0) })} /></label>
        <label>Perda máxima (%)<input inputMode="decimal" value={config.program.maxLossPct} onChange={(e) => setProgram({ maxLossPct: Math.max(0, Number(e.target.value.replace(',', '.')) || 0) })} /></label>
        <label>Tipo<select value={config.program.maxLossType} onChange={(e) => setProgram({ maxLossType: e.target.value as PropProgram['maxLossType'] })}><option value="static">Fixa (do saldo inicial)</option><option value="trailing">Móvel (acompanha o maior saldo)</option></select></label>
        <label>Meta (%)<input inputMode="decimal" value={config.program.profitTargetPct} onChange={(e) => setProgram({ profitTargetPct: Math.max(0, Number(e.target.value.replace(',', '.')) || 0) })} /></label>
        <label>Consistência (%)<input inputMode="decimal" value={config.program.consistencyPct} placeholder="0 = sem" onChange={(e) => setProgram({ consistencyPct: Math.max(0, Number(e.target.value.replace(',', '.')) || 0) })} /></label>
        <label>Dias mínimos<input inputMode="numeric" value={config.program.minDays} onChange={(e) => setProgram({ minDays: Math.max(0, Math.round(Number(e.target.value) || 0)) })} /></label>
        <label>Ao chegar perto<select value={config.action} onChange={(e) => set({ action: e.target.value as PropConfig['action'] })}><option value="warn">Só avisar</option><option value="flatten">Zerar tudo</option><option value="flatten_block">Zerar e bloquear até amanhã</option></select></label>
        <label>Agir ao usar<select value={config.bufferPct} onChange={(e) => set({ bufferPct: Number(e.target.value) })}>{[70, 80, 85, 90, 95].map((v) => <option key={v} value={v}>{v}% do limite</option>)}</select></label>
        <small className="pp-form-note">A perda diária conta desde o saldo no início do dia do servidor (fechadas + abertas). A folga existe porque spread e slippage podem passar do limite antes da zeragem.</small>
      </div>}
    </div>
  );
}
