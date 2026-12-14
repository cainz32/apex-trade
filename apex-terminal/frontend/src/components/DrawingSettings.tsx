import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronDown, X } from 'lucide-react';
import HexInput from './HexInput';
import {
  deleteTemplate, hasDefaultTemplate, LABEL_KINDS, LINE_KINDS, newDrawingLook, optionsFor, PALETTE, saveDefaultTemplate, saveTemplate, templatesFor, toolInfo,
  type Drawing, type DrawingOptions, savePositionRisk } from '../lib/drawings';
import { ALL_TIMEFRAMES } from '../lib/demoData';

const TIMEFRAMES: string[] = ALL_TIMEFRAMES;
type Tab = 'style' | 'text' | 'coords' | 'visibility';

interface Props {
  drawing: Drawing;
  precision: number;
  onChange: (patch: (d: Drawing) => Drawing) => void;
  onCancel: () => void;
  onOk: () => void;
  initialTab?: 'text';
}

// Horário dos pontos = horário do servidor (como no MT5), mostrado como data/hora local "sem fuso".
const toInput = (time: number) => new Date(time * 1000).toISOString().slice(0, 16);
const fromInput = (value: string) => Math.floor(Date.parse(`${value}:00Z`) / 1000);

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="cs-row"><span className="cs-label">{label}</span><div className="cs-control">{children}</div></div>;
}
function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <label className="cs-check"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /><span>{label}</span></label>;
}
function Color({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return (
    <span className="ds-colors">
      {PALETTE.map((color) => <button key={color} aria-label={`${label} ${color}`} className={value === color ? 'on' : ''} style={{ background: color }} onClick={() => onChange(color)} />)}
      <label className="cs-swatch" title="Outra cor"><input type="color" aria-label={`${label}: outra cor`} value={value} onChange={(event) => onChange(event.target.value)} /><span style={{ background: value }} /></label>
      <HexInput label={label} value={value} onChange={onChange} />
    </span>
  );
}

export default function DrawingSettings({ drawing, precision, onChange, onCancel, onOk, initialTab }: Props) {
  const [tab, setTab] = useState<Tab>(initialTab ?? 'style');
  const [tplOpen, setTplOpen] = useState(false);
  const [tplName, setTplName] = useState<string | null>(null);
  const [tplVersion, setTplVersion] = useState(0);
  const [tplNote, setTplNote] = useState<string | null>(null);
  const templates = templatesFor(drawing.kind);
  void tplVersion;
  const applyLook = (look: { style: Drawing['style']; options?: Partial<DrawingOptions> }) => onChange((d) => ({ ...d, style: { ...look.style }, options: { ...(look.options ?? {}), visibility: d.options?.visibility ?? [] } }));
  const flash = (text: string) => { setTplNote(text); window.setTimeout(() => setTplNote(null), 2500); };
  const o = optionsFor(drawing);
  const setOpt = (patch: Partial<DrawingOptions>) => onChange((d) => ({ ...d, options: { ...(d.options ?? {}), ...patch } }));
  const setStyle = (patch: Partial<Drawing['style']>) => onChange((d) => ({ ...d, style: { ...d.style, ...patch } }));
  const isLine = LINE_KINDS.includes(drawing.kind);
  const hasFill = drawing.kind === 'rectangle' || drawing.kind === 'range' || drawing.kind === 'channel' || drawing.kind === 'zone' || drawing.kind === 'ellipse';
  const isPosition = drawing.kind === 'long' || drawing.kind === 'short';
  const pos = drawing.position ?? { account: 10000, risk: 1, riskUnit: 'pct' as const };
  const setPos = (patch: Partial<NonNullable<Drawing['position']>>) => { savePositionRisk(patch, pos); onChange((d) => ({ ...d, position: { ...(d.position ?? pos), ...patch } })); };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const hasText = drawing.kind === 'text' || LABEL_KINDS.includes(drawing.kind);
  const tabs: [Tab, string][] = [['style', 'Estilo'], ...(hasText ? [['text', 'Texto'] as [Tab, string]] : []), ['coords', 'Coordenadas'], ['visibility', 'Visibilidade']];
  const pointNames = isPosition ? ['Entrada', 'Stop', 'Alvo'] : drawing.kind === 'channel' ? ['Ponto 1', 'Ponto 2', 'Largura'] : drawing.kind === 'path' ? drawing.points.map((_, i) => `Ponto ${i + 1}`) : drawing.points.length === 1 ? ['Ponto'] : ['Início', 'Fim'];

  return (
    <div className="modal-backdrop cs-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onOk(); }}>
      <section className="cs-dialog ds-dialog" role="dialog" aria-label={`Configurações: ${toolInfo(drawing.kind).label}`}>
        <header className="cs-head"><h3>{toolInfo(drawing.kind).label}</h3><button className="b-icon" aria-label="Fechar" onClick={onOk}><X size={18} /></button></header>
        <nav className="ds-tabs">{tabs.map(([key, label]) => <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{label}</button>)}</nav>
        <div className="cs-panel ds-panel">
          {tab === 'style' && <>
            {drawing.kind !== 'fib' && !isPosition && <>
              <Row label="Cor"><Color label="Cor da linha" value={drawing.style.color} onChange={(color) => setStyle({ color })} /></Row>
              <Row label="Linha">
                <select value={drawing.style.width} onChange={(event) => setStyle({ width: Number(event.target.value) })}>{[1, 1.5, 2, 3, 4].map((w) => <option key={w} value={w}>{w}px</option>)}</select>
                <select value={drawing.style.dash} onChange={(event) => setStyle({ dash: event.target.value as Drawing['style']['dash'] })}><option value="solid">Contínua</option><option value="dashed">Tracejada</option><option value="dotted">Pontilhada</option></select>
              </Row>
            </>}
            {isLine && drawing.kind !== 'arrow' && <Row label="Estender"><Check label="Para a esquerda" checked={o.extendLeft} onChange={(v) => setOpt({ extendLeft: v })} /><Check label="Para a direita" checked={o.extendRight} onChange={(v) => setOpt({ extendRight: v })} /></Row>}
            {isLine && <Row label="Rótulos"><Check label="Mostrar preços nas pontas" checked={o.showPrices} onChange={(v) => setOpt({ showPrices: v })} /><Check label="Estatísticas (variação, %, barras)" checked={o.showStats} onChange={(v) => setOpt({ showStats: v })} /></Row>}
            {(drawing.kind === 'rectangle' || drawing.kind === 'range' || drawing.kind === 'zone' || drawing.kind === 'ellipse') && <Row label="Borda"><Check label="Mostrar a borda" checked={o.showBorder} onChange={(v) => setOpt({ showBorder: v })} /></Row>}
            {hasFill && <Row label="Preenchimento"><Color label="Cor do fundo" value={o.fill} onChange={(fill) => setOpt({ fill })} />
              <span className="cs-num"><input type="range" min={0} max={60} value={Math.round(o.fillOpacity * 100)} onChange={(event) => setOpt({ fillOpacity: Number(event.target.value) / 100 })} /><small>{Math.round(o.fillOpacity * 100)}%</small></span></Row>}
            {drawing.kind === 'channel' && <Row label="Meio"><Check label="Mostrar linha do meio" checked={o.showMiddle} onChange={(v) => setOpt({ showMiddle: v })} /></Row>}
            {drawing.kind === 'fib' && <>
              <Row label="Opções"><Check label="Estender níveis para a direita" checked={o.fibExtendRight} onChange={(v) => setOpt({ fibExtendRight: v })} /><Check label="Mostrar preços" checked={o.fibShowPrices} onChange={(v) => setOpt({ fibShowPrices: v })} /><Check label="Inverter" checked={o.fibReverse} onChange={(v) => setOpt({ fibReverse: v })} /></Row>
              <Row label="Visual"><Check label="Fundo entre os níveis" checked={o.fibFill} onChange={(v) => setOpt({ fibFill: v })} /><Check label="Níveis em porcentagem (61,8%)" checked={o.fibPercent} onChange={(v) => setOpt({ fibPercent: v })} /></Row>
              <div className="cs-title">NÍVEIS</div>
              <div className="ds-fib">
                {o.fibLevels.map((level, index) => (
                  <div key={index} className="ds-fib-row">
                    <input type="checkbox" aria-label="Mostrar nível" checked={level.show} onChange={(event) => setOpt({ fibLevels: o.fibLevels.map((item, i) => (i === index ? { ...item, show: event.target.checked } : item)) })} />
                    <input type="number" step="0.001" aria-label="Valor do nível" value={level.level} onChange={(event) => { const v = Number(event.target.value); if (Number.isFinite(v)) setOpt({ fibLevels: o.fibLevels.map((item, i) => (i === index ? { ...item, level: v } : item)) }); }} />
                    <label className="cs-swatch" title="Cor"><input type="color" aria-label="Cor do nível" value={level.color} onChange={(event) => setOpt({ fibLevels: o.fibLevels.map((item, i) => (i === index ? { ...item, color: event.target.value } : item)) })} /><span style={{ background: level.color }} /></label>
                    <HexInput label="Cor do nível" value={level.color} onChange={(color) => setOpt({ fibLevels: o.fibLevels.map((item, i) => (i === index ? { ...item, color } : item)) })} />
                    <button className="b-icon" aria-label="Remover nível" onClick={() => setOpt({ fibLevels: o.fibLevels.filter((_, i) => i !== index) })}><X size={13} /></button>
                  </div>
                ))}
                <button className="secondary-button ds-add" onClick={() => setOpt({ fibLevels: [...o.fibLevels, { level: 2.618, color: '#b49bff', show: true }] })}>+ Adicionar nível</button>
              </div>
            </>}
            {isPosition && <>
              <div className="cs-title">CONTA E RISCO</div>
              <Row label="Conta"><span className="cs-num"><input type="number" min={1} aria-label="Tamanho da conta" style={{ width: 120 }} defaultValue={pos.account} onChange={(event) => { const v = Number(event.target.value); if (v > 0) setPos({ account: v }); }} /></span></Row>
              <Row label="Risco"><span className="cs-num"><input type="number" min={0.01} step={0.1} aria-label="Risco" defaultValue={pos.risk} onChange={(event) => { const v = Number(event.target.value); if (v > 0) setPos({ risk: v }); }} /></span>
                <select aria-label="Unidade do risco" value={pos.riskUnit} onChange={(event) => setPos({ riskUnit: event.target.value as 'pct' | 'money' })}><option value="pct">% da conta</option><option value="money">valor fixo</option></select></Row>
              <div className="cs-title">CORES</div>
              <Row label="Alvo (lucro)"><Color label="Cor do alvo" value={o.posTargetColor} onChange={(posTargetColor) => setOpt({ posTargetColor })} /></Row>
              <Row label="Stop (perda)"><Color label="Cor do stop" value={o.posStopColor} onChange={(posStopColor) => setOpt({ posStopColor })} /></Row>
              <Row label="Preenchimento"><span className="cs-num"><input type="range" min={0} max={60} value={Math.round(o.posFillOpacity * 100)} onChange={(event) => setOpt({ posFillOpacity: Number(event.target.value) / 100 })} /><small>{Math.round(o.posFillOpacity * 100)}%</small></span>
                <Check label="Borda" checked={o.posBorder} onChange={(v) => setOpt({ posBorder: v })} /></Row>
              <Row label="Linha de entrada"><Color label="Cor da entrada" value={o.posEntryColor} onChange={(posEntryColor) => setOpt({ posEntryColor })} />
                <select aria-label="Espessura da entrada" value={o.posEntryWidth} onChange={(event) => setOpt({ posEntryWidth: Number(event.target.value) })}>{[1, 1.5, 2, 3].map((w) => <option key={w} value={w}>{w}px</option>)}</select></Row>
              <div className="cs-title">ETIQUETAS</div>
              <Row label="Mostrar">
                <select aria-label="Quando mostrar as etiquetas" value={o.posLabels} onChange={(event) => setOpt({ posLabels: event.target.value as DrawingOptions['posLabels'] })}>
                  <option value="hover">Ao passar o mouse / selecionar</option><option value="always">Sempre</option><option value="never">Nunca</option>
                </select></Row>
              <Row label="Valores"><Check label="Preço" checked={o.posShowPrice} onChange={(v) => setOpt({ posShowPrice: v })} /><Check label="%" checked={o.posShowPercent} onChange={(v) => setOpt({ posShowPercent: v })} />
                <Check label="Dinheiro" checked={o.posShowMoney} onChange={(v) => setOpt({ posShowMoney: v })} /><Check label="Lote e R:R no meio" checked={o.posShowCenter} onChange={(v) => setOpt({ posShowCenter: v })} /></Row>
              <Row label="Texto"><Color label="Cor do texto das etiquetas" value={o.posTextColor} onChange={(posTextColor) => setOpt({ posTextColor })} />
                <select aria-label="Tamanho do texto" value={o.posFontSize} onChange={(event) => setOpt({ posFontSize: Number(event.target.value) })}>{[9, 10, 11, 12, 13, 14, 16].map((size) => <option key={size} value={size}>{size}</option>)}</select></Row>
              <p className="cs-note">Preços de entrada, stop e alvo: aba Coordenadas (ou arraste no gráfico). "Modelo › Salvar como padrão" faz as próximas posições já virem assim.</p>
            </>}
          </>}

          {tab === 'text' && drawing.kind !== 'text' && <>
            <label className="ds-text">Texto<textarea rows={3} autoFocus placeholder="Escreva aqui (Enter quebra a linha)" value={drawing.text ?? ''} onChange={(event) => onChange((d) => ({ ...d, text: event.target.value }))} /></label>
            <Row label="Cor"><Color label="Cor do texto" value={o.textColor || drawing.style.color} onChange={(textColor) => setOpt({ textColor })} /></Row>
            <Row label="Fonte"><select value={o.fontSize} onChange={(event) => setOpt({ fontSize: Number(event.target.value) })}>{[10, 11, 12, 14, 16, 20, 24, 28].map((size) => <option key={size} value={size}>{size}</option>)}</select>
              <Check label="Negrito" checked={o.bold} onChange={(v) => setOpt({ bold: v })} /><Check label="Itálico" checked={o.italic} onChange={(v) => setOpt({ italic: v })} /></Row>
            <Row label="Posição">
              <select aria-label="Posição vertical" value={o.textV} onChange={(event) => setOpt({ textV: event.target.value as DrawingOptions['textV'] })}>
                <option value="top">{drawing.kind === 'rectangle' || drawing.kind === 'range' ? 'Em cima' : 'Acima da linha'}</option><option value="middle">No meio</option><option value="bottom">{drawing.kind === 'rectangle' || drawing.kind === 'range' ? 'Embaixo' : 'Abaixo da linha'}</option>
              </select>
              <select aria-label="Posição horizontal" value={o.textH} onChange={(event) => setOpt({ textH: event.target.value as DrawingOptions['textH'] })}>
                <option value="left">Esquerda</option><option value="center">Centro</option><option value="right">Direita</option>
              </select>
            </Row>
          </>}
          {tab === 'text' && drawing.kind === 'text' && <>
            <label className="ds-text">Texto<textarea rows={3} value={drawing.text ?? ''} onChange={(event) => onChange((d) => ({ ...d, text: event.target.value }))} /></label>
            <Row label="Cor"><Color label="Cor do texto" value={drawing.style.color} onChange={(color) => setStyle({ color })} /></Row>
            <Row label="Tamanho"><select value={o.fontSize} onChange={(event) => setOpt({ fontSize: Number(event.target.value) })}>{[10, 12, 14, 16, 20, 24, 28, 36].map((size) => <option key={size} value={size}>{size}</option>)}</select>
              <Check label="Negrito" checked={o.bold} onChange={(v) => setOpt({ bold: v })} /><Check label="Fundo" checked={o.textBackground} onChange={(v) => setOpt({ textBackground: v })} /></Row>
          </>}

          {tab === 'coords' && <>
            <p className="cs-note">Datas no horário do servidor da corretora (o mesmo dos candles do MT5).</p>
            {drawing.kind !== 'brush' && drawing.kind !== 'highlighter' ? drawing.points.slice(0, pointNames.length).map((point, index) => (
              <Row key={index} label={pointNames[index] ?? `Ponto ${index + 1}`}>
                <span className="cs-num"><input type="number" step="any" className="ds-price" aria-label="Preço" defaultValue={point.price.toFixed(precision)} key={point.price.toFixed(precision)}
                  onBlur={(event) => { const v = Number(event.target.value); if (Number.isFinite(v) && v > 0) onChange((d) => ({ ...d, points: d.points.map((p, i) => (i === index ? { ...p, price: v } : p)) })); }} /><small>preço</small></span>
                {drawing.kind !== 'horizontal' && <input type="datetime-local" className="ds-date" aria-label="Data e hora" value={toInput(point.time)}
                  onChange={(event) => { const t = fromInput(event.target.value); if (Number.isFinite(t)) onChange((d) => ({ ...d, points: d.points.map((p, i) => (i === index ? { ...p, time: t } : p)) })); }} />}
              </Row>
            )) : <p className="cs-note">O desenho à mão livre não tem coordenadas editáveis.</p>}
          </>}

          {tab === 'visibility' && <>
            <p className="cs-note">Escolha em quais períodos o desenho aparece. Nenhum marcado = todos.</p>
            <div className="ds-tfs">
              {TIMEFRAMES.map((tf) => (
                <Check key={tf} label={tf} checked={o.visibility.length === 0 || o.visibility.includes(tf)} onChange={(checked) => {
                  const current = o.visibility.length === 0 ? [...TIMEFRAMES] : o.visibility;
                  const next = checked ? [...current, tf] : current.filter((item) => item !== tf);
                  setOpt({ visibility: next.length === TIMEFRAMES.length ? [] : next });
                }} />
              ))}
            </div>
          </>}
        </div>
        <footer className="cs-foot">
          <div className="ds-tpl">
            <button className="secondary-button" onClick={() => { setTplOpen(!tplOpen); setTplName(null); }} aria-expanded={tplOpen}>Modelo <ChevronDown size={13} /></button>
            {tplNote && <span className="ds-tpl-note">{tplNote}</span>}
            {tplOpen && <div className="ds-tpl-menu" role="menu">
              {tplName === null
                ? <button role="menuitem" onClick={() => setTplName('')}>Salvar como…</button>
                : <form className="ds-tpl-save" onSubmit={(event) => { event.preventDefault(); const name = tplName.trim(); if (!name) return; saveTemplate(drawing.kind, name, drawing); setTplName(null); setTplVersion((v) => v + 1); flash(`Modelo "${name}" salvo`); }}>
                    <input autoFocus placeholder="Nome do modelo" value={tplName} onChange={(event) => setTplName(event.target.value)} /><button type="submit">Salvar</button>
                  </form>}
              <button role="menuitem" onClick={() => { saveDefaultTemplate(drawing.kind, drawing); setTplOpen(false); flash('Novos desenhos já vêm assim'); }}>Salvar como padrão</button>
              {hasDefaultTemplate(drawing.kind) && <button role="menuitem" onClick={() => { saveDefaultTemplate(drawing.kind, null); applyLook(newDrawingLook(drawing.kind)); setTplOpen(false); flash('Padrão de fábrica restaurado'); }}>Restaurar padrão de fábrica</button>}
              {templates.length > 0 && <div className="b-menu-title">MEUS MODELOS</div>}
              {templates.map((t) => (
                <div key={t.name} className="ds-tpl-row">
                  <button role="menuitem" onClick={() => { applyLook(t); setTplOpen(false); }}><span className="ds-tpl-swatch" style={{ background: t.style.color }} />{t.name}</button>
                  <button aria-label={`Apagar modelo ${t.name}`} onClick={() => { deleteTemplate(drawing.kind, t.name); setTplVersion((v) => v + 1); }}><X size={12} /></button>
                </div>
              ))}
            </div>}
          </div>
          <span className="b-spacer" />
          <button className="secondary-button" onClick={onCancel}>Cancelar</button>
          <button className="cs-ok" onClick={onOk}>Ok</button>
        </footer>
      </section>
    </div>
  );
}
