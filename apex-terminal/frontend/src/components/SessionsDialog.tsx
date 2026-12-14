import { useState } from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import HexInput from './HexInput';
import { DEFAULT_SESSIONS, type SessionsSettings, type WmPosition, type WmSize } from './ChartOverlays';

const POSITIONS: [WmPosition, string][] = [
  ['top_left', 'Topo esquerda'], ['top_center', 'Topo centro'], ['top_right', 'Topo direita'],
  ['middle_left', 'Meio esquerda'], ['middle_center', 'Meio centro'], ['middle_right', 'Meio direita'],
  ['bottom_left', 'Base esquerda'], ['bottom_center', 'Base centro'], ['bottom_right', 'Base direita'],
];
const SIZES: [WmSize, string][] = [['tiny', 'Mínimo'], ['small', 'Pequeno'], ['normal', 'Normal'], ['large', 'Grande'], ['huge', 'Enorme']];

function Group({ title, children }: { title: string; children: ReactNode }) {
  return <div className="kz-block"><div className="kz-title">{title}</div>{children}</div>;
}
function ColorRow({ label, value, onChange, trans, onTrans }: { label: string; value: string; onChange: (v: string) => void; trans?: number; onTrans?: (v: number) => void }) {
  return (
    <div className="kz-row">
      <span>{label}</span>
      <label className="cs-swatch"><input type="color" value={value} onChange={(e) => onChange(e.target.value)} /><span style={{ background: value }} /></label>
      <HexInput label={label} value={value} onChange={onChange} />
      {trans !== undefined && onTrans && <><input type="range" min={0} max={100} value={trans} onChange={(e) => onTrans(Number(e.target.value))} /><small>{trans}% transp.</small></>}
    </div>
  );
}

/** Configuração do indicador "Killzones em Degraus | WYLLAN FX" (as mesmas seções do script do TV). */
export default function SessionsDialog({ value, onChange, onClose }: { value: SessionsSettings; onChange: (value: SessionsSettings) => void; onClose: () => void }) {
  const [d, setD] = useState<SessionsSettings>(value);
  const update = (next: SessionsSettings) => { setD(next); onChange(next); };
  const setSession = (index: number, patch: Partial<SessionsSettings['sessions'][number]>) => update({ ...d, sessions: d.sessions.map((s, i) => (i === index ? { ...s, ...patch } : s)) });
  const wm = (patch: Partial<SessionsSettings['watermark']>) => update({ ...d, watermark: { ...d.watermark, ...patch } });
  const info = (patch: Partial<SessionsSettings['info']>) => update({ ...d, info: { ...d.info, ...patch } });
  const select = <T extends string>(value: T, options: [T, string][], set: (v: T) => void) => <select value={value} onChange={(e) => set(e.target.value as T)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;
  return (
    <div className="modal-backdrop cs-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="cs-dialog kz-dialog" role="dialog" aria-label="KZ WYLLAN FX">
        <header className="cs-head"><h3>Killzones em Degraus · WYLLAN FX</h3><button className="b-icon" aria-label="Fechar" onClick={onClose}><X size={18} /></button></header>
        <div className="cs-panel kz-panel">
          <Group title="01. Configurações gerais">
            <div className="kz-row"><span>Espessura dos contornos</span>{select(String(d.lineWidth) as '1', [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']] as ['1', string][], (v) => update({ ...d, lineWidth: Number(v) }))}</div>
          </Group>
          {d.sessions.map((s, i) => (
            <Group key={i} title={`0${i + 2}. Killzone ${i === 0 ? 'da Ásia' : i === 1 ? 'de Londres' : 'de Nova York'}`}>
              <label className="cs-check"><input type="checkbox" checked={s.show} onChange={(e) => setSession(i, { show: e.target.checked })} /><span>Mostrar {s.name}</span></label>
              <div className="kz-row"><span>Horário (NY)</span>
                <input type="time" value={s.start} onChange={(e) => setSession(i, { start: e.target.value })} /> – <input type="time" value={s.end} onChange={(e) => setSession(i, { end: e.target.value })} />
              </div>
              <ColorRow label="Cor" value={s.color} onChange={(color) => setSession(i, { color })} trans={s.transparency} onTrans={(transparency) => setSession(i, { transparency })} />
              <label className="cs-check"><input type="checkbox" checked={s.fill} onChange={(e) => setSession(i, { fill: e.target.checked })} /><span>Preencher área</span></label>
            </Group>
          ))}
          <Group title="05. Abertura da meia-noite NY">
            <label className="cs-check"><input type="checkbox" checked={d.midnightLine} onChange={(e) => update({ ...d, midnightLine: e.target.checked })} /><span>Mostrar linha de 00:00 NY</span></label>
            <ColorRow label="Cor da linha" value={d.midnightColor} onChange={(midnightColor) => update({ ...d, midnightColor })} />
            <div className="kz-row"><span>Espessura</span>{select(String(d.midnightWidth) as '1', [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']] as ['1', string][], (v) => update({ ...d, midnightWidth: Number(v) }))}</div>
          </Group>
          <Group title="06. Marca-d'água – título e frase">
            <label className="cs-check"><input type="checkbox" checked={d.watermark.show} onChange={(e) => wm({ show: e.target.checked })} /><span>Mostrar marca-d'água</span></label>
            <div className="kz-row"><span>Nome exibido</span><input className="kz-text" value={d.watermark.title} onChange={(e) => wm({ title: e.target.value })} /></div>
            <div className="kz-row"><span>Frase exibida</span><input className="kz-text" value={d.watermark.subtitle} onChange={(e) => wm({ subtitle: e.target.value })} /></div>
            <div className="kz-row"><span>Posição</span>{select(d.watermark.position, POSITIONS, (position) => wm({ position }))}</div>
            <ColorRow label="Cor do nome" value={d.watermark.titleColor} onChange={(titleColor) => wm({ titleColor })} trans={d.watermark.titleTrans} onTrans={(titleTrans) => wm({ titleTrans })} />
            <ColorRow label="Cor da frase" value={d.watermark.subtitleColor} onChange={(subtitleColor) => wm({ subtitleColor })} trans={d.watermark.subtitleTrans} onTrans={(subtitleTrans) => wm({ subtitleTrans })} />
            <div className="kz-row"><span>Tamanho do nome</span>{select(d.watermark.titleSize, SIZES, (titleSize) => wm({ titleSize }))}<span className="kz-gap">Tamanho da frase</span>{select(d.watermark.subtitleSize, SIZES, (subtitleSize) => wm({ subtitleSize }))}</div>
          </Group>
          <Group title="07. Marca-d'água – ativo e data">
            <label className="cs-check"><input type="checkbox" checked={d.info.showSymbol} onChange={(e) => info({ showSymbol: e.target.checked })} /><span>Mostrar ativo e timeframe</span></label>
            <label className="cs-check"><input type="checkbox" checked={d.info.showDate} onChange={(e) => info({ showDate: e.target.checked })} /><span>Mostrar data</span></label>
            <div className="kz-row"><span>Posição</span>{select(d.info.position, POSITIONS, (position) => info({ position }))}</div>
            <ColorRow label="Cor dos dados" value={d.info.color} onChange={(color) => info({ color })} trans={d.info.trans} onTrans={(trans) => info({ trans })} />
            <div className="kz-row"><span>Tamanho</span>{select(d.info.size, SIZES, (size) => info({ size }))}</div>
          </Group>
        </div>
        <footer className="cs-foot">
          <button className="secondary-button" onClick={() => update(DEFAULT_SESSIONS)}>Padrões do script</button>
          <span className="b-spacer" />
          <button className="cs-ok" onClick={onClose}>Ok</button>
        </footer>
      </section>
    </div>
  );
}
