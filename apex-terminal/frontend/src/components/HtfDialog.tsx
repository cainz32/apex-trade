import { useState } from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import HexInput from './HexInput';
import { DEFAULT_HTF, HTF_CHOICES, saveHtf, type HtfSettings } from '../lib/htf';
import type { Timeframe } from '../lib/types';

function Group({ title, children }: { title: string; children: ReactNode }) {
  return <div className="kz-block"><div className="kz-title">{title}</div>{children}</div>;
}
function Num({ label, value, min, max, onChange, unit }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; unit?: string }) {
  return (
    <div className="kz-row"><span>{label}</span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <small>{value}{unit ?? ''}</small>
    </div>
  );
}
function Color({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="kz-row"><span>{label}</span>
      <label className="cs-swatch"><input type="color" value={value} onChange={(e) => onChange(e.target.value)} /><span style={{ background: value }} /></label>
      <HexInput label={label} value={value} onChange={onChange} />
    </div>
  );
}
const Check = ({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) => (
  <label className="cs-check"><input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} /><span>{label}</span></label>
);

/** Configuração das velas de tempo maior (como o indicador HTF Candles do TradingView). Muda o gráfico na hora. */
export default function HtfDialog({ onClose }: { onClose: () => void }) {
  const [d, setD] = useState<HtfSettings>(() => { try { return { ...DEFAULT_HTF, ...JSON.parse(localStorage.getItem('apex:htf:v1') ?? '{}') }; } catch { return DEFAULT_HTF; } });
  const update = (patch: Partial<HtfSettings>) => { const next = { ...d, ...patch }; setD(next); saveHtf(next); };
  const setSlot = (i: number, patch: Partial<HtfSettings['slots'][number]>) => update({ slots: d.slots.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  return (
    <div className="modal-backdrop cs-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="cs-dialog kz-dialog" role="dialog" aria-label="Velas de tempo maior">
        <header className="cs-head"><h3>Velas de tempo maior (HTF)</h3><button className="b-icon" aria-label="Fechar" onClick={onClose}><X size={18} /></button></header>
        <div className="cs-panel kz-panel">
          <Group title="01. Períodos">
            <div className="kz-row"><span>Escolha</span>
              <select value={d.mode} onChange={(e) => update({ mode: e.target.value as HtfSettings['mode'] })}>
                <option value="auto">Automático (os 3 acima do gráfico: M5 → M15, H1, H4)</option>
                <option value="manual">Manual (escolher abaixo)</option>
              </select>
            </div>
            {d.mode === 'manual' && d.slots.map((s, i) => (
              <div key={i} className="kz-row">
                <Check label={`Período ${i + 1}`} value={s.show} onChange={(show) => setSlot(i, { show })} />
                <select value={s.tf} onChange={(e) => setSlot(i, { tf: e.target.value as Timeframe })}>{HTF_CHOICES.map((tf) => <option key={tf} value={tf}>{tf}</option>)}</select>
              </div>
            ))}
            <small className="kz-note">Só aparecem períodos maiores que o do gráfico.</small>
          </Group>
          <Group title="02. Velas">
            <Num label="Quantidade de velas" value={d.count} min={1} max={12} onChange={(count) => update({ count })} />
            <Num label="Largura da vela" value={d.width} min={3} max={24} unit=" px" onChange={(width) => update({ width })} />
            <Num label="Espaço entre velas" value={d.gap} min={1} max={12} unit=" px" onChange={(gap) => update({ gap })} />
            <Num label="Espaço entre períodos" value={d.groupGap} min={8} max={80} unit=" px" onChange={(groupGap) => update({ groupGap })} />
            <Num label="Distância do preço" value={d.offset} min={10} max={200} unit=" px" onChange={(offset) => update({ offset })} />
          </Group>
          <Group title="03. Cores">
            <Color label="Alta" value={d.up} onChange={(up) => update({ up })} />
            <Color label="Baixa" value={d.down} onChange={(down) => update({ down })} />
            <Check label="Vela de alta vazada" value={d.hollowUp} onChange={(hollowUp) => update({ hollowUp })} />
          </Group>
          <Group title="04. Informações">
            <Check label="Nome do período em cima (H1, H4, D…)" value={d.label} onChange={(label) => update({ label })} />
            <Check label="Tempo para fechar a vela, embaixo" value={d.timer} onChange={(timer) => update({ timer })} />
            <Check label="Linhas de abertura, máxima e mínima da vela atual" value={d.levels} onChange={(levels) => update({ levels })} />
            <Check label="Ajustar a escala para caber as velas" value={d.fitScale} onChange={(fitScale) => update({ fitScale })} />
          </Group>
          <button className="secondary-button" onClick={() => { setD(DEFAULT_HTF); saveHtf(DEFAULT_HTF); }}>Restaurar padrão</button>
        </div>
      </section>
    </div>
  );
}
