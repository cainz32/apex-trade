import HexInput from './HexInput';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowLeftRight, CandlestickChart, Info, LayoutPanelTop, Paintbrush, Wallet, X } from 'lucide-react';
import { DEFAULT_CHART_SETTINGS, TIMEZONES, type ChartSettings } from '../lib/chartSettings';

type Section = 'symbol' | 'status' | 'scales' | 'canvas' | 'trade' | 'about';

interface Props {
  value: ChartSettings;
  onPreview: (settings: ChartSettings) => void;
  onApply: (settings: ChartSettings) => void;
  onCancel: () => void;
}

const SECTIONS: [Section, string, ReactNode][] = [
  ['symbol', 'Símbolo', <CandlestickChart size={16} />],
  ['status', 'Linha de status', <LayoutPanelTop size={16} />],
  ['scales', 'Escalas e linhas', <ArrowLeftRight size={16} />],
  ['canvas', 'Canvas', <Paintbrush size={16} />],
  ['trade', 'Trade', <Wallet size={16} />],
  ['about', 'Sobre', <Info size={16} />],
];

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <label className="cs-check"><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /><span>{label}</span></label>;
}

function Color({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <span className="cs-color">
      <label className="cs-swatch" title={label}><input type="color" aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} /><span style={{ background: value }} /></label>
      <HexInput label={label} value={value} onChange={onChange} />
    </span>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="cs-row"><span className="cs-label">{label}</span><div className="cs-control">{children}</div></div>;
}

function Num({ value, min, max, suffix, onChange }: { value: number; min: number; max: number; suffix?: string; onChange: (value: number) => void }) {
  return <span className="cs-num"><input type="number" value={value} min={min} max={max} onChange={(event) => {
    const next = Number(event.target.value);
    if (Number.isFinite(next)) onChange(Math.min(max, Math.max(min, next)));
  }} />{suffix && <small>{suffix}</small>}</span>;
}

export default function ChartSettingsDialog({ value, onPreview, onApply, onCancel }: Props) {
  const [draft, setDraft] = useState<ChartSettings>(value);
  const [section, setSection] = useState<Section>('symbol');
  const [modelOpen, setModelOpen] = useState(false);

  useEffect(() => { onPreview(draft); }, [draft, onPreview]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const set = <K extends keyof ChartSettings>(group: K, patch: Partial<ChartSettings[K]>) =>
    setDraft((current) => ({ ...current, [group]: { ...current[group], ...patch } }));
  const { symbol: sy, status: st, scales: sc, canvas: cv, trade: tr } = draft;

  return (
    <div className="modal-backdrop cs-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
      <section className="cs-dialog" role="dialog" aria-label="Configurações do gráfico">
        <header className="cs-head"><h3>Configurações</h3><button className="b-icon" aria-label="Fechar" onClick={onCancel}><X size={18} /></button></header>
        <div className="cs-body">
          <nav className="cs-nav">
            {SECTIONS.map(([key, label, icon]) => <button key={key} className={section === key ? 'active' : ''} onClick={() => setSection(key)}>{icon}{label}</button>)}
          </nav>
          <div className="cs-panel">
            {section === 'symbol' && <>
              <div className="cs-title">VELAS</div>
              <Check label="Colorir barra de acordo com o fechamento anterior" checked={sy.colorByPreviousClose} onChange={(v) => set('symbol', { colorByPreviousClose: v })} />
              <Row label="Corpo"><Check label="" checked={sy.showBody} onChange={(v) => set('symbol', { showBody: v })} /><Color label="Corpo de alta" value={sy.upBody} onChange={(v) => set('symbol', { upBody: v })} /><Color label="Corpo de baixa" value={sy.downBody} onChange={(v) => set('symbol', { downBody: v })} /></Row>
              <Row label="Contorno"><Check label="" checked={sy.showBorder} onChange={(v) => set('symbol', { showBorder: v })} /><Color label="Contorno de alta" value={sy.upBorder} onChange={(v) => set('symbol', { upBorder: v })} /><Color label="Contorno de baixa" value={sy.downBorder} onChange={(v) => set('symbol', { downBorder: v })} /></Row>
              <Row label="Pavio"><Check label="" checked={sy.showWick} onChange={(v) => set('symbol', { showWick: v })} /><Color label="Pavio de alta" value={sy.upWick} onChange={(v) => set('symbol', { upWick: v })} /><Color label="Pavio de baixa" value={sy.downWick} onChange={(v) => set('symbol', { downWick: v })} /></Row>
              <div className="cs-title">DADOS</div>
              <Row label="Precisão">
                <select value={String(sy.precision)} onChange={(event) => set('symbol', { precision: event.target.value === 'auto' ? 'auto' : Number(event.target.value) as 0 })}>
                  <option value="auto">Padrão do ativo</option>
                  {[0, 1, 2, 3, 4, 5, 6].map((digits) => <option key={digits} value={digits}>{digits === 0 ? '1' : `0.${'0'.repeat(digits - 1)}1`}</option>)}
                </select>
              </Row>
              <Row label="Fuso horário">
                <select value={sy.timezone} onChange={(event) => set('symbol', { timezone: event.target.value })}>
                  {TIMEZONES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </Row>
              <p className="cs-note">Muda só os horários mostrados no gráfico. Os candles e os dados do MT5 continuam iguais; o Apex descobre o fuso do servidor da mesa sozinho.</p>
            </>}

            {section === 'status' && <>
              <div className="cs-title">LINHA DE STATUS (CANTO SUPERIOR DO GRÁFICO)</div>
              <Check label="Mostrar linha de status" checked={st.show} onChange={(v) => set('status', { show: v })} />
              <Check label="Ativo e período" checked={st.showSymbol} onChange={(v) => set('status', { showSymbol: v })} />
              <Check label="Valores OHLC (abertura, máxima, mínima, fechamento)" checked={st.showOhlc} onChange={(v) => set('status', { showOhlc: v })} />
              <Check label="Variação do candle (valor e %)" checked={st.showChange} onChange={(v) => set('status', { showChange: v })} />
              <Check label="Valores dos indicadores" checked={st.showIndicators} onChange={(v) => set('status', { showIndicators: v })} />
              <p className="cs-note">Passe o mouse sobre um candle para ver os valores dele.</p>
            </>}

            {section === 'scales' && <>
              <div className="cs-title">ESCALA DE PREÇO</div>
              <Row label="Posição"><select value={sc.position} onChange={(event) => set('scales', { position: event.target.value as 'right' })}><option value="right">Direita</option><option value="left">Esquerda</option></select></Row>
              <Row label="Modo"><select value={sc.mode} onChange={(event) => set('scales', { mode: event.target.value as 'normal' })}><option value="normal">Normal</option><option value="log">Logarítmica</option><option value="percent">Porcentagem</option></select></Row>
              <Check label="Inverter escala (Alt+I)" checked={sc.invert} onChange={(v) => set('scales', { invert: v })} />
              <Check label="Apenas escala de preço (médias não esticam o ajuste automático)" checked={sc.priceOnly} onChange={(v) => set('scales', { priceOnly: v })} />
              <div className="cs-title">LINHAS</div>
              <Check label="Linha do último preço" checked={sc.lastPriceLine} onChange={(v) => set('scales', { lastPriceLine: v })} />
              <Check label="Etiqueta do último preço na escala" checked={sc.lastPriceLabel} onChange={(v) => set('scales', { lastPriceLabel: v })} />
              <div className="cs-title">SPREAD (BID / ASK)</div>
              <Check label="Linha do Ask (como no MT5: o candle é o Bid, a distância até o Ask é o spread)" checked={sc.askLine} onChange={(v) => set('scales', { askLine: v })} />
              {sc.askLine && <Row label="Cor do Ask"><Color label="Cor da linha do Ask" value={sc.askColor} onChange={(v) => set('scales', { askColor: v })} /></Row>}
              <Check label="Mostrar o spread (pontos) na linha de status" checked={sc.showSpread} onChange={(v) => set('scales', { showSpread: v })} />
            </>}

            {section === 'canvas' && <>
              <div className="cs-title">ESTILO DO GRÁFICO</div>
              <Row label="Fundo">
                <select value={cv.background} onChange={(event) => set('canvas', { background: event.target.value as 'solid' })}><option value="solid">Sólido</option><option value="gradient">Gradiente</option></select>
                <Color label="Cor do fundo" value={cv.backgroundColor} onChange={(v) => set('canvas', { backgroundColor: v })} />
                {cv.background === 'gradient' && <Color label="Cor de baixo" value={cv.backgroundColor2} onChange={(v) => set('canvas', { backgroundColor2: v })} />}
              </Row>
              <Row label="Grade"><Check label="Verticais" checked={cv.vertGrid} onChange={(v) => set('canvas', { vertGrid: v })} /><Check label="Horizontais" checked={cv.horzGrid} onChange={(v) => set('canvas', { horzGrid: v })} /><Color label="Cor da grade" value={cv.gridColor} onChange={(v) => set('canvas', { gridColor: v })} /></Row>
              <Row label="Mira">
                <Color label="Cor da mira" value={cv.crosshairColor} onChange={(v) => set('canvas', { crosshairColor: v })} />
                <select value={cv.crosshairStyle} onChange={(event) => set('canvas', { crosshairStyle: event.target.value as 'dashed' })}><option value="dashed">Tracejada</option><option value="dotted">Pontilhada</option><option value="solid">Contínua</option></select>
                <Check label="Ímã nos candles" checked={cv.crosshairMagnet} onChange={(v) => set('canvas', { crosshairMagnet: v })} />
              </Row>
              <Row label="Marca d'água"><Check label="Ativo e período no fundo" checked={cv.watermark} onChange={(v) => set('canvas', { watermark: v })} /></Row>
              <div className="cs-title">ESCALAS</div>
              <Row label="Texto"><Color label="Cor do texto" value={cv.textColor} onChange={(v) => set('canvas', { textColor: v })} /><select value={cv.fontSize} onChange={(event) => set('canvas', { fontSize: Number(event.target.value) })}>{[10, 11, 12, 13, 14, 16].map((size) => <option key={size} value={size}>{size}</option>)}</select></Row>
              <div className="cs-title">MARGENS</div>
              <Row label="Em cima"><Num value={cv.marginTop} min={0} max={40} suffix="%" onChange={(v) => set('canvas', { marginTop: v })} /></Row>
              <Row label="Em baixo"><Num value={cv.marginBottom} min={0} max={40} suffix="%" onChange={(v) => set('canvas', { marginBottom: v })} /></Row>
              <Row label="Direita"><Num value={cv.rightOffset} min={0} max={100} suffix="barras" onChange={(v) => set('canvas', { rightOffset: v })} /></Row>
            </>}

            {section === 'trade' && <>
              <div className="cs-title">CONTA MT5 NO GRÁFICO</div>
              <Check label="Posições abertas (preço de entrada e lote)" checked={tr.showPositions} onChange={(v) => set('trade', { showPositions: v })} />
              <Check label="Resultado da posição na linha" checked={tr.showProfit} onChange={(v) => set('trade', { showProfit: v })} />
              <Check label="Execuções do histórico (entradas e saídas)" checked={tr.showExecutions} onChange={(v) => set('trade', { showExecutions: v })} />
              <Check label="Stop Loss e Take Profit" checked={tr.showStops} onChange={(v) => set('trade', { showStops: v })} />
              <Check label="Ordens pendentes" checked={tr.showOrders} onChange={(v) => set('trade', { showOrders: v })} />
              <p className="cs-note">Mostra as operações da conta aberta no MT5 (inclusive as feitas pela BoletaRisco ou por outras EAs) no gráfico do mesmo ativo.</p>
            </>}

            {section === 'about' && <>
              <div className="cs-title">APEX TERMINAL</div>
              <p className="cs-note">Gráficos feitos com <a href="https://www.tradingview.com/lightweight-charts/" target="_blank" rel="noreferrer">TradingView Lightweight Charts™</a>, Copyright © TradingView, Inc. (<a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">tradingview.com</a>), licença Apache 2.0.</p>
              <p className="cs-note">O Apex é um terminal independente ligado ao MetaTrader 5; não é afiliado à TradingView nem à MetaQuotes.</p>
            </>}
          </div>
        </div>
        <footer className="cs-foot">
          <div className="b-menu-wrap">
            <button className="b-btn" onClick={() => setModelOpen((open) => !open)}>Modelo ▾</button>
            {modelOpen && <div className="b-glass b-menu up">
              <button onClick={() => { setDraft(DEFAULT_CHART_SETTINGS); setModelOpen(false); }}>Restaurar padrão do Apex</button>
            </div>}
          </div>
          <span className="b-spacer" />
          <button className="secondary-button" onClick={onCancel}>Cancelar</button>
          <button className="cs-ok" onClick={() => onApply(draft)}>Ok</button>
        </footer>
      </section>
    </div>
  );
}
