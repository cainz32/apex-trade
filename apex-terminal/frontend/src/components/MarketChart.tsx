import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import SymbolIcon from './SymbolIcon';
import { createPortal } from 'react-dom';
import type { CSSProperties, MouseEvent as ReactMouseEvent } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  TickMarkType,
  createChart,
  createTextWatermark,
  type AutoscaleInfo,
  type CandlestickData,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ITextWatermarkPluginApi,
  type MouseEventParams,
  type Time,
  type UTCTimestamp,
  createSeriesMarkers,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
} from 'lightweight-charts';
import { Bell, Rewind, ChevronDown, ChevronLeft, ChevronRight, GripVertical, Star, Maximize2, Minimize2, Minus, MoreHorizontal, Plus, RotateCcw, Settings2, X } from 'lucide-react';
import DrawingLayer from './DrawingLayer';
import TradeLines from './TradeLines';
import ReplayBar from './ReplayBar';
import { advanceTrades, applyAction, asMt5, lotFor, type SimTrade } from '../lib/replay';
import { estimatedSpec, type DrawingTool, type SymbolSpec } from '../lib/drawings';
import { TIMEZONES, type ChartSettings } from '../lib/chartSettings';
import AlertLines from './AlertLines';
import type { PriceAlert } from '../lib/alerts';
import { chartBus } from '../lib/chartSync';
import QuickTradePill from './QuickTradePill';
import PreviewLines from './PreviewLines';
import MirrorTradeLines from './MirrorTradeLines';
import HtfCandles from './HtfCandles';
import { usePointerStyle } from '../lib/pointer';
import LaserPointer from './LaserPointer';
import { shootChart } from '../lib/capture';
import { loadDrawSync, migrateSharedDrawings, sharedDrawingsKey } from '../lib/drawings';
import ChartOverlays, { DEFAULT_STUDIES, type NewsEvent, type SessionsSettings, type Studies } from './ChartOverlays';
import { DEFAULT_TF_FAVORITES, makeDemoCandles, TIMEFRAME_GROUPS, timeframeLabel, timeframeSeconds } from '../lib/demoData';
import type { HistoryTrade, Candle, Mt5Order, Mt5Position, Timeframe } from '../lib/types';

interface Props {
  id: string;
  symbol: string;
  timeframe: Timeframe;
  tool: DrawingTool;
  connected: boolean;
  indicators: { sma20: boolean; sma50: boolean };
  onSymbolChange: (symbol: string) => void;
  onTimeframeChange: (timeframe: Timeframe) => void;
  onRemove: (id: string) => void;
  availableSymbols: string[];
  maximized: boolean;
  onMaximize: (id: string) => void;
  settings: ChartSettings;
  positions: Mt5Position[];
  orders: Mt5Order[];
  onOpenSettings: () => void;
  /** Menu do botão direito: abrir a boleta com uma ordem pendente nesse preço. */
  onTradeAt?: (symbol: string, kind: 'LIMIT' | 'STOP', side: 'BUY' | 'SELL', price: number) => void;
  onToolDone: () => void;
  drawingOptions: { magnet: boolean; lockAll: boolean; hideAll: boolean; clearToken: number };
  serverOffset: number;
  /** Operações fechadas: marcações de entrada/saída no gráfico (como no TV). */
  history?: HistoryTrade[];
  studies?: Studies;
  sessionsCfg?: SessionsSettings;
  syncCrosshair?: boolean;
  tradingBlocked?: boolean;
  syncTime?: boolean;
  news?: NewsEvent[];
  alerts?: PriceAlert[];
  onAlertCreate?: (symbol: string, price: number, current: number | null) => void;
  onAlertMove?: (id: string, price: number, current: number | null) => void;
  onAlertRemove?: (id: string) => void;
  active: boolean;
  canClose: boolean;
  onActivate: (id: string) => void;
  onTradeDone: () => void;
  onTimezoneChange: (timezone: string) => void;
  /** Conector da conta deste gráfico (várias contas ao mesmo tempo). */
  apiBase?: string;
  /** Conta do gráfico: etiqueta colorida no cabeçalho e menu para trocar. */
  account?: { id: string; name: string; color: string } | null;
  accounts?: { id: string; name: string; color: string }[];
  onAccountChange?: (id: string) => void;
  /** Opções da escala de preço (menu do botão direito na escala, Alt+I). */
  onScalesChange?: (patch: Partial<ChartSettings['scales']>) => void;
  /** Gráfico que recebe os atalhos de teclado (Alt+R, Alt+I): o último clicado. */
  focused?: boolean;
  /** Boleta aberta: pílula de compra/venda no gráfico ativo. */
  quickTrade?: boolean;
  onOpenSymbolSearch: (id: string) => void;
}

const LINE_STYLE: Record<ChartSettings['canvas']['crosshairStyle'], LineStyle> = {
  dashed: LineStyle.Dashed, dotted: LineStyle.Dotted, solid: LineStyle.Solid,
};

/** Candle com cores próprias quando "colorir pelo fechamento anterior" está ligado. */
function styledBar(bar: Candle, previousClose: number | null, s: ChartSettings['symbol']): CandlestickData<UTCTimestamp> {
  const base = { time: bar.time as UTCTimestamp, open: bar.open, high: bar.high, low: bar.low, close: bar.close };
  if (!s.colorByPreviousClose || previousClose === null) return base;
  const up = bar.close >= previousClose;
  return { ...base, color: up ? s.upBody : s.downBody, borderColor: up ? s.upBorder : s.downBorder, wickColor: up ? s.upWick : s.downWick };
}


const API_DEFAULT = 'http://127.0.0.1:8765';
const INITIAL_BARS = 2000;
const OLDER_BARS = 2000;
type IndicatorSeries = { sma20: ISeriesApi<'Line'> | null; sma50: ISeriesApi<'Line'> | null };



function movingAverage(candles: Candle[], period: number) {
  if (candles.length < period) return [];
  const result: { time: UTCTimestamp; value: number }[] = [];
  let sum = 0;
  for (let index = 0; index < candles.length; index += 1) {
    sum += candles[index].close;
    if (index >= period) sum -= candles[index - period].close;
    if (index >= period - 1) result.push({ time: candles[index].time as UTCTimestamp, value: sum / period });
  }
  return result;
}



export default function MarketChart({
  id, symbol, timeframe, tool, connected, indicators, onTimeframeChange,
  onRemove, maximized, onMaximize, settings, positions, orders, onOpenSettings,
  onToolDone, drawingOptions, serverOffset, active, canClose, onActivate, onTradeDone, onTimezoneChange, apiBase = API_DEFAULT, account = null, accounts = [], onAccountChange, onScalesChange, focused = true, quickTrade = false, onOpenSymbolSearch, history = [], onTradeAt, studies = DEFAULT_STUDIES, sessionsCfg, syncCrosshair = false, syncTime = false, tradingBlocked = false, news = [], alerts = [], onAlertCreate, onAlertMove, onAlertRemove,
}: Props) {
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const indicatorSeriesRef = useRef<IndicatorSeries>({ sma20: null, sma50: null });
  const barsRef = useRef<Candle[]>([]);
  const indicatorsRef = useRef(indicators);
  const [lastPrice, setLastPrice] = useState<number | null>(null);
  // Bid/Ask do último tick: linha do Ask e spread em pontos (como no MT5).
  const [quote, setQuote] = useState<{ bid: number; ask: number } | null>(null);
  const askLineRef = useRef<{ series: unknown; line: IPriceLine } | null>(null);
  const [replayPhase, setReplayPhase] = useState<'off' | 'pick' | 'on'>('off');
  // Ponteiro: Cruz (mira), Ponto (ponto + linhas) ou Seta (sem mira).
  const pointer = usePointerStyle();
  // Desenhos sincronizados por ativo (como no TradingView): os gráficos do mesmo ativo dividem os desenhos.
  const [drawSync, setDrawSync] = useState(loadDrawSync);
  useEffect(() => {
    const on = (event: Event) => setDrawSync((event as CustomEvent<boolean>).detail);
    window.addEventListener('apex:draw-sync', on);
    return () => window.removeEventListener('apex:draw-sync', on);
  }, []);
  const drawingsKey = useMemo(() => {
    if (!drawSync) return `apex:drawings:v2:${id}:${symbol}`;
    migrateSharedDrawings(symbol);
    return sharedDrawingsKey(symbol);
  }, [drawSync, id, symbol]);
  const [chartApi, setChartApi] = useState<{ chart: IChartApi; series: ISeriesApi<'Candlestick'> } | null>(null);
  useEffect(() => { setQuote(null); }, [symbol]);
  useEffect(() => {
    const series = seriesRef.current;
    const current = askLineRef.current;
    const remove = () => { if (current) { try { (current.series as ISeriesApi<'Candlestick'>).removePriceLine(current.line); } catch { /* série já removida */ } askLineRef.current = null; } };
    if (!settings.scales.askLine || !quote || !series || replayPhase === 'on') { remove(); return; }
    const options = { price: quote.ask, color: settings.scales.askColor, lineWidth: 1 as const, lineStyle: LineStyle.Solid, axisLabelVisible: true, title: 'Ask' };
    if (current && current.series === series) { current.line.applyOptions(options); return; }
    remove();
    askLineRef.current = { series, line: series.createPriceLine(options) };
  }, [quote, settings.scales.askLine, settings.scales.askColor, replayPhase]);
  const [isDemo, setIsDemo] = useState(!connected);
  const [dataError, setDataError] = useState<string | null>(null);
  const [brokerSymbol, setBrokerSymbol] = useState<string | null>(null);
  const demoHistoryRef = useRef(true);
  // Histórico antigo carregado ao rolar para a esquerda (como no TV).
  const olderRef = useRef({ loading: false, done: false });
  const [loadingOlder, setLoadingOlder] = useState(false);
  // Períodos favoritos (botões no cabeçalho) e menu com todos os períodos do MT5.
  const [tfFavorites, setTfFavorites] = useState<Timeframe[]>(() => {
    try { const raw = JSON.parse(localStorage.getItem('apex:tf-favorites') ?? 'null') as Timeframe[] | null; return Array.isArray(raw) && raw.length ? raw.filter((tf) => tf in timeframeSeconds) : DEFAULT_TF_FAVORITES; } catch { return DEFAULT_TF_FAVORITES; }
  });
  const [tfMenu, setTfMenu] = useState<{ x: number; y: number } | null>(null);
  const toggleTfFavorite = (tf: Timeframe) => setTfFavorites((current) => {
    const next = current.includes(tf) ? current.filter((item) => item !== tf) : [...current, tf];
    try { localStorage.setItem('apex:tf-favorites', JSON.stringify(next)); } catch { /* sem armazenamento */ }
    return next;
  });
  // Último tick do MT5: horário do servidor + quando chegou. A contagem da vela usa isso (não depende do fuso estimado).
  const lastTickRef = useRef<{ server: number; at: number } | null>(null);
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);

  // Menu "..." em posição fixa (não é cortado pelo cartão do gráfico) e fecha ao clicar fora.
  useEffect(() => {
    if (!menuPos) return;
    const close = (event: PointerEvent) => { if (!(event.target instanceof Element && event.target.closest('.chart-menu-fixed'))) setMenuPos(null); };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menuPos]);

  // Navegação estilo TV: zoom, rolar, voltar ao padrão.
  const zoom = (factor: number) => {
    const chart = chartRef.current;
    if (!chart) return;
    const current = chart.timeScale().options().barSpacing;
    chart.timeScale().applyOptions({ barSpacing: Math.max(1, Math.min(60, current * factor)) });
  };
  const scroll = (bars: number) => {
    const scale = chartRef.current?.timeScale();
    if (scale) scale.scrollToPosition(scale.scrollPosition() + bars, true);
  };
  // Menu da conta do gráfico (várias contas ao mesmo tempo).
  const [acctMenu, setAcctMenu] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!acctMenu) return;
    const close = (event: Event) => { if (!(event.target instanceof Element && (event.target.closest('.acct-menu') || event.target.closest('.acct-chip')))) setAcctMenu(null); };
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  }, [acctMenu]);
  // Menu do botão direito (como no TV).
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; price: number; time: number } | null>(null);
  const [addLine, setAddLine] = useState<{ price: number; time: number; nonce: number } | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!ctxMenu) return;
    const close = (event: Event) => { if (!(event.target instanceof Element && event.target.closest('.chart-ctx'))) setCtxMenu(null); };
    const esc = (event: KeyboardEvent) => { if (event.key === 'Escape') setCtxMenu(null); };
    window.addEventListener('pointerdown', close, true); window.addEventListener('keydown', esc); window.addEventListener('wheel', close, true);
    return () => { window.removeEventListener('pointerdown', close, true); window.removeEventListener('keydown', esc); window.removeEventListener('wheel', close, true); };
  }, [ctxMenu]);
  // Menu da escala de preço (botão direito sobre a escala, como no TV).
  const [scaleMenu, setScaleMenu] = useState<{ x: number; y: number; auto: boolean } | null>(null);
  useEffect(() => {
    if (!scaleMenu) return;
    const close = (event: Event) => { if (!(event.target instanceof Element && event.target.closest('.scale-ctx'))) setScaleMenu(null); };
    const esc = (event: KeyboardEvent) => { if (event.key === 'Escape') setScaleMenu(null); };
    window.addEventListener('pointerdown', close, true); window.addEventListener('keydown', esc); window.addEventListener('wheel', close, true);
    return () => { window.removeEventListener('pointerdown', close, true); window.removeEventListener('keydown', esc); window.removeEventListener('wheel', close, true); };
  }, [scaleMenu]);
  const toggleAutoScale = () => {
    const scale = seriesRef.current?.priceScale();
    if (!scale) return;
    const next = !scale.options().autoScale;
    if (next) setRatioLock(false); // Auto e razão fixa não andam juntos (como no TV)
    scale.applyOptions({ autoScale: next });
  };
  // "Fixar razão preço por barra" (TV): ao dar zoom no tempo, a escala de preço acompanha na mesma
  // proporção — o desenho das velas não achata nem estica. Guardado por gráfico.
  const ratioKey = `apex:ratio-lock:${id}`;
  const [ratioLock, setRatioLock] = useState<boolean>(() => { try { return localStorage.getItem(ratioKey) === '1'; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem(ratioKey, ratioLock ? '1' : '0'); } catch { /* sem armazenamento */ } }, [ratioKey, ratioLock]);
  useEffect(() => {
    const chart = chartApi?.chart; const series = chartApi?.series;
    if (!chart || !series || !ratioLock) return;
    const scale = series.priceScale();
    const height = () => chart.panes()[0]?.getHeight() ?? 0;
    // Pixels por unidade de preço ÷ espaçamento das barras: o que fica constante.
    const measure = () => {
      const range = scale.getVisibleRange(); const h = height(); const spacing = chart.timeScale().options().barSpacing;
      if (!range || h <= 0 || range.to <= range.from || spacing <= 0) return null;
      return (h / (range.to - range.from)) / spacing;
    };
    let ratio = measure();
    let lastSpacing = chart.timeScale().options().barSpacing;
    scale.applyOptions({ autoScale: false });
    const onRange = () => {
      const spacing = chart.timeScale().options().barSpacing;
      if (ratio === null) { ratio = measure(); lastSpacing = spacing; return; }
      if (spacing === lastSpacing) { const now = measure(); if (now !== null) ratio = now; return; } // você mexeu na escala de preço
      lastSpacing = spacing;
      const range = scale.getVisibleRange(); const h = height();
      if (!range || h <= 0) return;
      const center = (range.from + range.to) / 2;
      const half = (h / (ratio * spacing)) / 2;
      scale.setVisibleRange({ from: center - half, to: center + half });
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRange);
    return () => chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRange);
  }, [chartApi, ratioLock]);
  const openCtxMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    const chart = chartRef.current; const series = seriesRef.current;
    if (!chart || !series || !wrapper) return;
    const rect = wrapper.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const onScale = settings.scales.position === 'right'
      ? x >= rect.width - chart.priceScale('right').width()
      : x <= chart.priceScale('left').width();
    if (onScale) { setCtxMenu(null); setScaleMenu({ x: event.clientX, y: event.clientY, auto: series.priceScale().options().autoScale !== false }); return; }
    const price = series.coordinateToPrice(event.clientY - rect.top);
    const logical = chart.timeScale().coordinateToLogical(event.clientX - rect.left - chart.priceScale('left').width());
    const bars = barsRef.current;
    const index = logical === null ? bars.length - 1 : Math.max(0, Math.min(bars.length - 1, Math.round(logical)));
    if (price === null || !bars.length) return;
    setCopied(false);
    setCtxMenu({ x: event.clientX, y: event.clientY, price: Number(price), time: bars[index].time });
  };
  // Ordem a partir da ferramenta Long/Short (como "Criar ordem" no TV): risco e stop da ferramenta pela EA,
  // depois o alvo exato no preço do alvo.
  const [toolToast, setToolToast] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { if (!toolToast) return; const t = window.setTimeout(() => setToolToast(null), 6000); return () => window.clearTimeout(t); }, [toolToast]);
  // ── Replay de mercado (como o do TV): velas do passado uma a uma + operações simuladas. ──
  // `end` = fim (fechamento) da última vela mostrada; ao trocar de período nada do "futuro" vaza.
  const replayRef = useRef<{ all: Candle[]; cursor: number; end: number; atPresent: boolean; extending: boolean } | null>(null);
  const replayOnRef = useRef(false);
  replayOnRef.current = replayPhase === 'on';
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState(2);
  const [replayLoading, setReplayLoading] = useState(false);
  const [replayEnd, setReplayEnd] = useState<number | null>(null);
  const [replayNote, setReplayNote] = useState<string | null>(null);
  const [simTrades, setSimTrades] = useState<SimTrade[]>([]);
  const simRef = useRef<SimTrade[]>([]);
  simRef.current = simTrades;
  const simIdRef = useRef(1);
  const [liveEpoch, setLiveEpoch] = useState(0);
  const [pickX, setPickX] = useState<number | null>(null);

  const showReplayBars = (all: Candle[], cursor: number) => {
    const series = seriesRef.current; const chart = chartRef.current;
    if (!series || !chart) return;
    const shown = all.slice(0, cursor + 1);
    barsRef.current = shown;
    const sym = settingsRef.current.symbol;
    series.setData(shown.map((bar, i) => styledBar(bar, i > 0 ? shown[i - 1].close : null, sym)));
    const visible = Math.min(90, shown.length);
    chart.timeScale().setVisibleLogicalRange({ from: shown.length - visible, to: shown.length + 12 });
    refreshIndicatorData();
    setLastPrice(shown[shown.length - 1].close);
    setChartRevision((value) => value + 1);
  };

  /** Carrega o período atual em volta de `end` (2000 velas antes + até 1500 depois). */
  const loadReplay = async (end: number) => {
    const tf = timeframeSeconds[timeframe];
    setReplayLoading(true); setReplayNote(null);
    try {
      let all: Candle[];
      if (connected && !demoHistoryRef.current) {
        const nowServer = Math.floor(Date.now() / 1000) + offset + tf;
        const before = Math.min(nowServer, end + 1500 * tf);
        const query = new URLSearchParams({ symbol, timeframe, count: '4000', before: String(before) });
        const response = await fetch(`${apiBase}/api/mt5/rates?${query.toString()}`, { signal: AbortSignal.timeout(20000) });
        const payload = await response.json() as { rates?: Candle[]; detail?: string };
        if (!response.ok || !payload.rates?.length) throw new Error(typeof payload.detail === 'string' ? payload.detail : 'A corretora não tem velas nesse período.');
        all = payload.rates.filter((bar) => [bar.open, bar.high, bar.low, bar.close].every(Number.isFinite)).map((bar) => ({ time: bar.time, open: bar.open, high: bar.high, low: bar.low, close: bar.close })).sort((a, b) => a.time - b.time);
        replayRef.current = { all, cursor: 0, end, atPresent: before >= nowServer - tf, extending: false };
      } else {
        all = [...(replayRef.current?.all.length ? replayRef.current.all : barsRef.current)];
        replayRef.current = { all, cursor: 0, end, atPresent: true, extending: false };
      }
      // Última vela já FECHADA até `end`.
      let cursor = -1;
      for (let i = 0; i < all.length; i += 1) { if (all[i].time + tf <= end + 1) cursor = i; else break; }
      if (cursor < 20) throw new Error('Pouco histórico antes desse ponto: escolha um ponto mais recente.');
      replayRef.current.cursor = cursor;
      // O relógio do replay é o pedido (não a vela): trocar M5 → M15 → M5 não perde tempo.
      replayRef.current.end = Math.max(end, all[cursor].time + tf);
      setReplayEnd(replayRef.current.end);
      // Liga já (antes do próximo render): um tick ao vivo entre o setData e o render empurraria
      // uma vela de agora para o fim, e todo passo seguinte do replay seria "mais velho" que ela.
      replayOnRef.current = true;
      showReplayBars(all, cursor);
      setReplayPhase('on');
    } catch (error) {
      setReplayNote(error instanceof Error ? error.message : 'Não foi possível carregar o replay.');
      if (!replayOnRef.current) setReplayPhase('pick');
    } finally { setReplayLoading(false); }
  };

  /** Mais velas do "futuro" quando o replay chega perto do fim do que foi carregado. */
  const extendReplay = async () => {
    const r = replayRef.current;
    if (!r || r.atPresent || r.extending || !connected) return;
    r.extending = true;
    const tf = timeframeSeconds[timeframe];
    try {
      const last = r.all[r.all.length - 1].time;
      const nowServer = Math.floor(Date.now() / 1000) + offset + tf;
      const before = Math.min(nowServer, last + 2000 * tf);
      const query = new URLSearchParams({ symbol, timeframe, count: '2000', before: String(before) });
      const response = await fetch(`${apiBase}/api/mt5/rates?${query.toString()}`, { signal: AbortSignal.timeout(20000) });
      const payload = await response.json() as { rates?: Candle[] };
      const more = (payload.rates ?? []).filter((bar) => bar.time > last).sort((a, b) => a.time - b.time);
      if (replayRef.current === r) { r.all.push(...more); if (before >= nowServer - tf || !more.length) r.atPresent = true; }
    } catch { /* tenta de novo no próximo passo */ } finally { r.extending = false; }
  };

  const stepReplay = () => {
    const r = replayRef.current; const series = seriesRef.current;
    if (!r || !series || replayPhase !== 'on') return;
    if (r.cursor >= r.all.length - 1) {
      setReplayPlaying(false);
      setReplayNote(r.atPresent ? 'Chegou ao tempo real: fim do replay.' : 'Carregando mais velas…');
      void extendReplay();
      return;
    }
    if (r.all.length - r.cursor < 50) void extendReplay();
    r.cursor += 1;
    const bar = r.all[r.cursor];
    const prev = r.all[r.cursor - 1];
    barsRef.current.push(bar);
    try {
      series.update(styledBar(bar, prev ? prev.close : null, settingsRef.current.symbol));
    } catch {
      // Proteção: se algo pôs uma vela fora de ordem no gráfico, redesenha o que o replay mostra.
      showReplayBars(r.all, r.cursor);
    }
    r.end = bar.time + timeframeSeconds[timeframe];
    setReplayEnd(r.end);
    setSimTrades((current) => advanceTrades(current, bar));
    refreshIndicatorData();
    setLastPrice(bar.close);
    setChartRevision((value) => value + 1);
  };
  const stepRef = useRef(stepReplay);
  stepRef.current = stepReplay;
  useEffect(() => {
    if (!replayPlaying || replayPhase !== 'on') return;
    const timer = window.setInterval(() => stepRef.current(), 1000 / replaySpeed);
    return () => window.clearInterval(timer);
  }, [replayPlaying, replaySpeed, replayPhase]);

  const exitReplay = () => {
    const closed = simRef.current.filter((t) => t.status === 'closed');
    if (closed.length) {
      try {
        const key = 'apex:replay:history:v1';
        const saved = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown[];
        saved.push({ symbol, timeframe, at: Date.now(), trades: closed });
        localStorage.setItem(key, JSON.stringify(saved.slice(-200)));
      } catch { /* sem armazenamento */ }
    }
    setReplayPlaying(false); setReplayPhase('off'); setSimTrades([]); setReplayNote(null); setReplayEnd(null); setPickX(null);
    replayRef.current = null;
    setLiveEpoch((value) => value + 1);
  };
  // Trocar de ativo encerra o replay; trocar de período recarrega no mesmo ponto do tempo.
  const replayKeyRef = useRef({ symbol, timeframe });
  useEffect(() => {
    const before = replayKeyRef.current;
    replayKeyRef.current = { symbol, timeframe };
    if (replayPhase !== 'on' || !replayRef.current) { if (replayPhase === 'pick' && before.symbol !== symbol) setReplayPhase('off'); return; }
    if (before.symbol !== symbol) { exitReplay(); return; }
    if (before.timeframe !== timeframe) { setReplayPlaying(false); void loadReplay(replayRef.current.end); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, timeframe]);

  // Escolher o ponto de início: clique na vela (como a tesoura do TV).
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || replayPhase !== 'pick') { setPickX(null); return; }
    const onMove = (param: MouseEventParams<Time>) => setPickX(param.point ? param.point.x : null);
    const onClick = (param: MouseEventParams<Time>) => {
      if (param.time === undefined) return;
      void loadReplay(Number(param.time) + timeframeSeconds[timeframe]);
    };
    chart.subscribeCrosshairMove(onMove); chart.subscribeClick(onClick);
    return () => { chart.unsubscribeCrosshairMove(onMove); chart.unsubscribeClick(onClick); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replayPhase, chartApi, timeframe, symbol, connected]);

  // Alt+R restaura o gráfico (zoom, rolagem e escala automática) e Alt+I inverte a escala, como no TV.
  const resetRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    if (!focused) return;
    const onKey = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || (event.target instanceof HTMLElement && /INPUT|TEXTAREA|SELECT/.test(event.target.tagName))) return;
      const key = event.code === 'KeyR' ? 'r' : event.code === 'KeyI' ? 'i' : event.key.toLowerCase();
      if (key === 'r') { event.preventDefault(); resetRef.current(); }
      if (key === 'i' && onScalesChange) { event.preventDefault(); onScalesChange({ invert: !settingsRef.current.scales.invert }); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focused, onScalesChange]);

  // Atalhos: Shift+→ avança uma vela, Shift+↓ play/pausa (como no TV).
  useEffect(() => {
    if (replayPhase !== 'on' || (!active && canClose)) return; // um gráfico só: sempre dele
    const onKey = (event: KeyboardEvent) => {
      if (!event.shiftKey || (event.target instanceof HTMLElement && /INPUT|TEXTAREA|SELECT/.test(event.target.tagName))) return;
      if (event.key === 'ArrowRight') { event.preventDefault(); setReplayPlaying(false); stepRef.current(); }
      if (event.key === 'ArrowDown') { event.preventDefault(); setReplayPlaying((value) => !value); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [replayPhase, active, canClose]);

  const replayPrice = () => barsRef.current[barsRef.current.length - 1]?.close ?? 0;
  const replayTime = () => barsRef.current[barsRef.current.length - 1]?.time ?? 0;
  const replaySpec = () => spec ?? estimatedSpec(symbol, replayPrice() || 1);
  /** Abre uma operação simulada (a mercado ou pendente). */
  const openSim = (o: { buy: boolean; entry: number | null; stop: number; target: number; riskMoney: number; lot?: number }) => {
    const price = replayPrice();
    const entry = o.entry ?? price;
    const kind: SimTrade['kind'] = o.entry === null ? 'market' : (o.buy ? (entry < price ? 'limit' : 'stop') : (entry > price ? 'limit' : 'stop'));
    const lot = o.lot && o.lot > 0 ? o.lot : lotFor(o.riskMoney, entry, o.stop, replaySpec());
    const trade: SimTrade = { id: simIdRef.current++, buy: o.buy, entry, stop: o.stop, target: o.target, lot, riskMoney: o.riskMoney, status: kind === 'market' ? 'open' : 'pending', placedTime: replayTime(), openTime: kind === 'market' ? replayTime() : undefined, kind };
    setSimTrades((current) => [...current, trade]);
    setToolToast({ ok: true, text: `Replay: ${o.buy ? 'compra' : 'venda'} ${kind === 'market' ? 'a mercado' : kind === 'limit' ? 'limite' : 'stop'} simulada · lote ${lot}` });
  };
  /** Comprar/vender pela barra do replay: stop em 1,5×ATR(14) e alvo em 2R (arraste as linhas para ajustar). */
  const quickSim = (buy: boolean, riskMoney: number) => {
    const bars = barsRef.current;
    const n = Math.min(14, bars.length - 1);
    let atr = 0;
    for (let i = bars.length - n; i < bars.length; i += 1) atr += Math.max(bars[i].high - bars[i].low, Math.abs(bars[i].high - bars[i - 1].close), Math.abs(bars[i].low - bars[i - 1].close));
    atr = n > 0 ? atr / n : replayPrice() * 0.002;
    const price = replayPrice(); const dist = atr * 1.5; const sign = buy ? 1 : -1;
    const round = (v: number) => Number(v.toFixed(precision));
    openSim({ buy, entry: null, stop: round(price - sign * dist), target: round(price + sign * dist * 2), riskMoney });
  };
  const simExecutor = async (body: Record<string, unknown>) => {
    const result = applyAction(simRef.current, body, replayPrice(), replayTime());
    setSimTrades(result.trades);
    return { ok: true, message: result.message };
  };

  const sendFromTool = async (order: { buy: boolean; pending: boolean; entry: number; stop: number; target: number; riskMoney: number; lot: number }) => {
    const round = (v: number) => Number(v.toFixed(precision));
    order = { ...order, entry: round(order.entry), stop: round(order.stop), target: round(order.target) };
    const price = lastPrice ?? order.entry;
    const type = !order.pending ? (order.buy ? 'BUY' : 'SELL')
      : order.buy ? (order.entry < price ? 'BUY_LIMIT' : 'BUY_STOP') : (order.entry > price ? 'SELL_LIMIT' : 'SELL_STOP');
    if (replayOnRef.current) {
      openSim({ buy: order.buy, entry: order.pending ? order.entry : null, stop: order.stop, target: order.target, riskMoney: order.riskMoney, lot: order.lot });
      return;
    }
    const label = { BUY: 'Comprar a mercado', SELL: 'Vender a mercado', BUY_LIMIT: 'Compra limite', BUY_STOP: 'Compra stop', SELL_LIMIT: 'Venda limite', SELL_STOP: 'Venda stop' }[type];
    const text = `${label} ${symbol}${order.pending ? ` em ${order.entry.toFixed(precision)}` : ''}\nRisco US$ ${order.riskMoney.toFixed(2)} (lote ≈ ${order.lot})\nStop ${order.stop.toFixed(precision)} · Alvo ${order.target.toFixed(precision)}\n\nEnviar ao MT5?`;
    // "1 clique" ligado na boleta = envia direto (como no TV); desligado = pede confirmação.
    let oneClick = true;
    try { oneClick = localStorage.getItem('apex:boleta-1click') !== 'false'; } catch { /* sem armazenamento */ }
    if (!oneClick && !window.confirm(text)) return;
    const post = async (path: string, body: unknown) => {
      const response = await fetch(`${apiBase}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(12000) });
      const payload = await response.json() as { ok?: boolean; message?: string; ticket?: number; detail?: unknown };
      if (!response.ok) throw new Error(typeof payload.detail === 'string' ? payload.detail : 'Pedido recusado.');
      return payload;
    };
    try {
      const started = performance.now();
      const result = await post('/api/bridge/entry', { symbol, order_type: type, risk_unit: 'USD', risk: Number(order.riskMoney.toFixed(2)), stop: order.stop, target: null, entry: order.pending ? order.entry : null });
      if (!result.ok || !result.ticket) { setToolToast({ ok: false, text: result.message || 'A EA recusou a ordem.' }); return; }
      const tp = await post('/api/bridge/ticket', { symbol, action: order.pending ? 'MODIFY_ORDER' : 'MODIFY_POSITION', ticket: result.ticket, tp: order.target }).catch((e: Error) => ({ ok: false, message: e.message }));
      setToolToast({ ok: Boolean(tp.ok), text: `${label}: ticket ${result.ticket} · ${Math.round(performance.now() - started)} ms${tp.ok ? ' · alvo colocado' : ` · alvo NÃO colocado (${tp.message ?? 'erro'}): arraste a linha`}` });
      onTradeDone();
    } catch (error) {
      setToolToast({ ok: false, text: error instanceof Error ? error.message : 'Falha ao falar com o MT5.' });
    }
  };

  const resetView = () => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.timeScale().applyOptions({ barSpacing: 9 });
    chart.timeScale().scrollToRealTime();
    setRatioLock(false);
    seriesRef.current?.priceScale().applyOptions({ autoScale: true });
  };
  resetRef.current = resetView;
  const saveImage = () => {
    const canvas = chartRef.current?.takeScreenshot();
    if (!canvas) return;
    const link = document.createElement('a');
    link.href = canvas.toDataURL('image/png');
    link.download = `Apex_${brokerSymbol ?? symbol}_${timeframe}.png`;
    link.click();
  };
  // Print no navegador (sem o app instalado): a imagem do gráfico ativo.
  const saveImageRef = useRef(saveImage); saveImageRef.current = saveImage;
  const activeRef = useRef(active); activeRef.current = active;
  useEffect(() => {
    const on = () => { if (activeRef.current || document.querySelectorAll('.chart-card').length === 1) saveImageRef.current(); };
    const clear = () => { try { chartRef.current?.clearCrosshairPosition(); } catch { /* gráfico fechando */ } };
    window.addEventListener('apex:chart-png', on);
    window.addEventListener('apex:clear-crosshair', clear);
    return () => { window.removeEventListener('apex:chart-png', on); window.removeEventListener('apex:clear-crosshair', clear); };
  }, []);
  const [wrapper, setWrapper] = useState<HTMLDivElement | null>(null);
  const [spec, setSpec] = useState<SymbolSpec | null>(null);

  // Especificação do ativo na corretora: a ferramenta Long/Short converte preço em lote e dinheiro com ela.
  useEffect(() => {
    if (!connected) { setSpec(null); setBrokerDigits(null); return; }
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch(`${apiBase}/api/mt5/symbol-spec?symbol=${encodeURIComponent(symbol)}`, { signal: AbortSignal.timeout(4000) });
        if (!response.ok) { if (!cancelled) setSpec(null); return; }
        const data = await response.json() as { tick_size: number; tick_value: number; volume_min: number; volume_max: number; volume_step: number; currency: string; balance: number | null; digits?: number };
        if (!cancelled && data.tick_size > 0 && data.tick_value > 0) {
          setSpec({ tickSize: data.tick_size, tickValue: data.tick_value, volumeMin: data.volume_min, volumeMax: data.volume_max, volumeStep: data.volume_step, currency: data.currency, balance: data.balance, digits: data.digits, estimated: false });
          if (typeof data.digits === 'number' && data.digits >= 0 && data.digits <= 8) setBrokerDigits(data.digits);
        }
      } catch { if (!cancelled) setSpec(null); }
    };
    void load();
    const timer = window.setInterval(() => void load(), 60000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [connected, symbol]);
  const [, setChartRevision] = useState(0);
  const [hoverBar, setHoverBar] = useState<Candle | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const watermarkRef = useRef<ITextWatermarkPluginApi<Time> | null>(null);

  indicatorsRef.current = indicators;

  const autoPrecision = useMemo(() => (
    symbol.includes('JPY') ? 3
      : symbol.includes('XAU') || symbol.includes('ETH') ? 2
        : symbol.includes('BTC') || ['US100', 'US500'].includes(symbol) ? 1
          : 5
  ), [symbol]);
  const [brokerDigits, setBrokerDigits] = useState<number | null>(null);
  const precision = settings.symbol.precision === 'auto' ? (brokerDigits ?? autoPrecision) : settings.symbol.precision;

  // Fuso dos rótulos: o horário dos candles é o do servidor (como no MT5); só a exibição é convertida.
  const timezone = settings.symbol.timezone;
  const offset = isDemo ? 0 : serverOffset;
  const formatters = useMemo(() => {
    const zone = timezone === 'server' ? 'UTC' : timezone === 'local' ? undefined : timezone;
    const shift = timezone === 'server' ? 0 : offset;
    const make = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('pt-BR', { ...options, timeZone: zone });
    const full = make({ weekday: 'short', day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' });
    const hm = make({ hour: '2-digit', minute: '2-digit' });
    const day = make({ day: '2-digit', month: 'short' });
    const month = make({ month: 'short' });
    const year = make({ year: 'numeric' });
    const date = (time: number) => new Date((time - shift) * 1000);
    return {
      full: (time: number) => full.format(date(time)).replace(/\./g, ''),
      tick: (time: number, type: TickMarkType) => {
        const value = date(time);
        if (type === TickMarkType.Year) return year.format(value);
        if (type === TickMarkType.Month) return month.format(value).replace('.', '');
        if (type === TickMarkType.DayOfMonth) return day.format(value).replace('.', '');
        return hm.format(value);
      },
    };
  }, [timezone, offset]);
  const formatTime = formatters.full;

  // Relógio e contagem regressiva da vela (como no TV), no fuso escolhido.
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [clockMenu, setClockMenu] = useState(false);
  useEffect(() => { const timer = window.setInterval(() => setNowMs(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  const clockText = useMemo(() => {
    const zone = timezone === 'server' || timezone === 'local' ? undefined : timezone;
    const shift = timezone === 'server' ? offset : 0;
    const date = new Date(nowMs + shift * 1000);
    const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: timezone === 'server' ? 'UTC' : zone }).format(date);
    let label = 'local';
    if (timezone === 'server') label = 'servidor';
    else if (zone) {
      const part = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'shortOffset' }).formatToParts(date).find((item) => item.type === 'timeZoneName');
      label = part?.value.replace('GMT', 'UTC') ?? zone;
      if (label === 'UTC') label = 'UTC';
    }
    return `${time} (${label})`;
  }, [nowMs, timezone, offset]);
  const lastBar = barsRef.current[barsRef.current.length - 1];
  const countdown = (() => {
    if (!lastBar) return null;
    const tickInfo = lastTickRef.current;
    // Sem tick há mais de 2 min: mercado parado, sem contagem (como no TV).
    if (tickInfo && nowMs - tickInfo.at > 120000) return null;
    const serverNow = tickInfo ? tickInfo.server + (nowMs - tickInfo.at) / 1000 : nowMs / 1000 + offset;
    let left = Math.floor(lastBar.time + timeframeSeconds[timeframe] - serverNow);
    if (left < 0 || left > timeframeSeconds[timeframe]) return null; // mercado fechado ou sem tick recente
    const h = Math.floor(left / 3600); left -= h * 3600;
    const m = Math.floor(left / 60); const sec = left % 60;
    const two = (value: number) => String(value).padStart(2, '0');
    return h > 0 ? `${two(h)}:${two(m)}:${two(sec)}` : `${two(m)}:${two(sec)}`;
  })();
  const scaleWidth = chartApi ? chartApi.chart.priceScale(settings.scales.position).width() : 0;
  const lastY = chartApi && lastPrice !== null ? chartApi.series.priceToCoordinate(lastPrice) : null;
  const timeAxisHeight = chartApi ? chartApi.chart.timeScale().height() : 28;

  useEffect(() => {
    chartRef.current?.applyOptions({
      localization: { locale: 'pt-BR', timeFormatter: (time: Time) => formatters.full(Number(time)) },
      timeScale: { tickMarkFormatter: (time: Time, type: TickMarkType) => formatters.tick(Number(time), type) },
    });
  }, [formatters, chartApi]);


  const refreshIndicatorData = useCallback(() => {
    const current = indicatorSeriesRef.current;
    const selected = indicatorsRef.current;
    current.sma20?.setData(selected.sma20 ? movingAverage(barsRef.current, 20) : []);
    current.sma50?.setData(selected.sma50 ? movingAverage(barsRef.current, 50) : []);
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const chart = createChart(host, {
      width: Math.max(160, host.clientWidth),
      height: Math.max(130, host.clientHeight),
      layout: {
        background: { type: ColorType.Solid, color: '#0f1218' },
        textColor: '#94a0b4',
        fontFamily: 'Inter, Segoe UI, sans-serif',
        fontSize: 11,
        attributionLogo: false, // crédito à TradingView fica em Configurações > Sobre
      },
      grid: {
        vertLines: { color: 'rgba(170, 190, 220, 0.05)' },
        horzLines: { color: 'rgba(170, 190, 220, 0.05)' },
      },
      rightPriceScale: {
        borderColor: 'rgba(200, 215, 240, 0.08)',
        scaleMargins: { top: 0.12, bottom: 0.12 },
        entireTextOnly: true,
      },
      timeScale: {
        borderColor: 'rgba(200, 215, 240, 0.08)',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 5,
        barSpacing: 9,
        minBarSpacing: 3,
        fixLeftEdge: false,
        fixRightEdge: false,
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: '#6f7d93', width: 1, style: 2, labelBackgroundColor: '#2a3242' },
        horzLine: { color: '#6f7d93', width: 1, style: 2, labelBackgroundColor: '#2a3242' },
      },
      handleScroll: true,
      handleScale: true,
      // Fluidez (como na Open Market): soltou o arraste com velocidade, o gráfico continua deslizando e para devagar.
      kineticScroll: { mouse: true, touch: true },
    });

    const candles = chart.addSeries(CandlestickSeries, {
      upColor: '#3fd3a4', downColor: '#f65d6f', borderUpColor: '#3fd3a4', borderDownColor: '#f65d6f',
      wickUpColor: '#3fd3a4', wickDownColor: '#f65d6f', wickVisible: true, borderVisible: true,
      priceLineColor: '#9aaeb3', priceLineStyle: 2, lastValueVisible: true,
    });
    const sma20 = chart.addSeries(LineSeries, { color: '#e8b65d', lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, title: 'SMA 20' });
    const sma50 = chart.addSeries(LineSeries, { color: '#6eaaff', lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, title: 'SMA 50' });
    chartRef.current = chart;
    seriesRef.current = candles;
    markersRef.current = createSeriesMarkers(candles, []);
    setChartApi({ chart, series: candles });
    indicatorSeriesRef.current = { sma20, sma50 };

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        chart.applyOptions({ width: Math.max(160, Math.floor(entry.contentRect.width)), height: Math.max(130, Math.floor(entry.contentRect.height)) });
        setChartRevision((value) => value + 1);
      }
    });
    const refreshDrawingCoordinates = () => setChartRevision((value) => value + 1);
    chart.timeScale().subscribeVisibleLogicalRangeChange(refreshDrawingCoordinates);
    resizeObserver.observe(host);
    const onCrosshair = (param: MouseEventParams<Time>) => {
      const data = param.seriesData.get(candles) as CandlestickData<Time> | undefined;
      setHoverBar(data && param.time !== undefined ? { time: Number(param.time), open: data.open, high: data.high, low: data.low, close: data.close } : null);
    };
    chart.subscribeCrosshairMove(onCrosshair);

    // Zoom suave da roda do mouse, ancorado onde o mouse está: o gráfico vai até o zoom pedido em poucos quadros
    // em vez de pular de degrau em degrau. Rolagem horizontal do trackpad continua com a biblioteca.
    let zoomTarget: { from: number; to: number } | null = null;
    let zoomFrame = 0;
    const stepZoom = () => {
      zoomFrame = 0;
      const scale = chart.timeScale();
      const current = scale.getVisibleLogicalRange();
      if (!current || !zoomTarget) { zoomTarget = null; return; }
      const from = current.from + (zoomTarget.from - current.from) * 0.35;
      const to = current.to + (zoomTarget.to - current.to) * 0.35;
      const done = Math.abs(zoomTarget.from - from) < 0.03 && Math.abs(zoomTarget.to - to) < 0.03;
      scale.setVisibleLogicalRange(done ? zoomTarget : { from, to });
      if (done) zoomTarget = null; else zoomFrame = requestAnimationFrame(stepZoom);
    };
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.deltaY === 0) return;
      const scale = chart.timeScale();
      const base = zoomTarget ?? scale.getVisibleLogicalRange();
      const width = scale.width();
      if (!base || width <= 0) return;
      event.preventDefault();
      event.stopPropagation();
      const x = Math.min(width, Math.max(0, event.clientX - host.getBoundingClientRect().left - (chart.priceScale('left').width() || 0)));
      const anchor = base.from + (base.to - base.from) * (x / width);
      const delta = Math.max(-240, Math.min(240, event.deltaY * (event.deltaMode === 1 ? 16 : 1)));
      let factor = Math.exp(delta * 0.0022);
      const bars = (base.to - base.from) * factor;
      const minBars = Math.max(6, width / 60);
      const maxBars = width / 3;
      if (bars < minBars) factor = minBars / (base.to - base.from);
      if (bars > maxBars) factor = maxBars / (base.to - base.from);
      zoomTarget = { from: anchor - (anchor - base.from) * factor, to: anchor + (base.to - anchor) * factor };
      if (!zoomFrame) zoomFrame = requestAnimationFrame(stepZoom);
    };
    // Arrastar ou usar os botões cancela o zoom em andamento (o gráfico obedece na hora).
    const cancelZoom = () => { zoomTarget = null; cancelAnimationFrame(zoomFrame); zoomFrame = 0; };
    host.addEventListener('wheel', onWheel, { capture: true, passive: false });
    host.addEventListener('pointerdown', cancelZoom, true);
    watermarkRef.current = createTextWatermark(chart.panes()[0], { horzAlign: 'center', vertAlign: 'center', visible: false, lines: [] });

    return () => {
      cancelZoom();
      host.removeEventListener('wheel', onWheel, true);
      host.removeEventListener('pointerdown', cancelZoom, true);
      resizeObserver.disconnect();
      chart.unsubscribeCrosshairMove(onCrosshair);
      watermarkRef.current = null;
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(refreshDrawingCoordinates);
      setChartApi(null);
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      markersRef.current = null;
      indicatorSeriesRef.current = { sma20: null, sma50: null };
    };
  }, []);


  useEffect(() => { refreshIndicatorData(); }, [indicators.sma20, indicators.sma50, refreshIndicatorData]);

  // Casas decimais da escala de preço conforme o ativo (ou fixas, nas Configurações).
  useEffect(() => {
    seriesRef.current?.applyOptions({ priceFormat: { type: 'price', precision, minMove: 1 / 10 ** precision } });
    // Preço no formato brasileiro, como no TV: 28.520,0 (ponto de milhar, vírgula decimal).
    const number = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: precision, maximumFractionDigits: precision });
    chartRef.current?.applyOptions({ localization: { priceFormatter: (price: number) => number.format(price) } });
  }, [precision, chartApi]);

  // Configurações > Símbolo, Escalas e linhas, Canvas.
  useEffect(() => {
    const chart = chartRef.current;
    const series = seriesRef.current;
    if (!chart || !series) return;
    const { symbol: sym, scales, canvas } = settings;
    const crosshair = { color: canvas.crosshairColor, width: 1 as const, style: LINE_STYLE[canvas.crosshairStyle], labelBackgroundColor: '#2a3242' };
    const scaleOptions = {
      visible: true,
      borderColor: 'rgba(200, 215, 240, 0.08)',
      scaleMargins: { top: canvas.marginTop / 100, bottom: canvas.marginBottom / 100 },
      entireTextOnly: true,
      mode: scales.mode === 'log' ? PriceScaleMode.Logarithmic : scales.mode === 'percent' ? PriceScaleMode.Percentage : PriceScaleMode.Normal,
      invertScale: scales.invert,
    };
    chart.applyOptions({
      layout: {
        background: canvas.background === 'gradient'
          ? { type: ColorType.VerticalGradient, topColor: canvas.backgroundColor, bottomColor: canvas.backgroundColor2 }
          : { type: ColorType.Solid, color: canvas.backgroundColor },
        textColor: canvas.textColor,
        fontSize: canvas.fontSize,
      },
      grid: {
        vertLines: { visible: canvas.vertGrid, color: canvas.gridColor },
        horzLines: { visible: canvas.horzGrid, color: canvas.gridColor },
      },
      crosshair: {
        mode: canvas.crosshairMagnet ? CrosshairMode.Magnet : CrosshairMode.Normal,
        vertLine: { ...crosshair, visible: pointer !== 'arrow', labelVisible: pointer !== 'arrow' },
        horzLine: { ...crosshair, visible: pointer !== 'arrow', labelVisible: pointer !== 'arrow' },
      },
      rightPriceScale: scales.position === 'right' ? scaleOptions : { visible: false },
      leftPriceScale: scales.position === 'left' ? scaleOptions : { visible: false },
      timeScale: { rightOffset: canvas.rightOffset },
    });
    const side = scales.position;
    series.applyOptions({
      priceScaleId: side,
      upColor: sym.showBody ? sym.upBody : 'rgba(0,0,0,0)',
      downColor: sym.showBody ? sym.downBody : 'rgba(0,0,0,0)',
      borderVisible: sym.showBorder,
      borderUpColor: sym.upBorder,
      borderDownColor: sym.downBorder,
      wickVisible: sym.showWick,
      wickUpColor: sym.upWick,
      wickDownColor: sym.downWick,
      priceLineVisible: scales.lastPriceLine,
      lastValueVisible: scales.lastPriceLabel,
    });
    // "Apenas escala de preço": as médias não entram no ajuste automático da escala.
    const autoscaleInfoProvider = scales.priceOnly ? () => null : (base: () => AutoscaleInfo | null) => base();
    indicatorSeriesRef.current.sma20?.applyOptions({ priceScaleId: side, autoscaleInfoProvider });
    indicatorSeriesRef.current.sma50?.applyOptions({ priceScaleId: side, autoscaleInfoProvider });
    watermarkRef.current?.applyOptions({
      visible: canvas.watermark,
      lines: [{ text: `${symbol}, ${timeframe}`, color: 'rgba(170, 188, 214, 0.09)', fontSize: 56, fontStyle: '600' }],
    });
    // Recolore os candles quando "colorir pelo fechamento anterior" muda.
    if (barsRef.current.length) series.setData(barsRef.current.map((bar, index) => styledBar(bar, index > 0 ? barsRef.current[index - 1].close : null, sym)));
  }, [settings, symbol, timeframe, pointer]);
  // Ponteiro laser: arrastar risca em vez de mover o gráfico (a roda do mouse continua dando zoom/rolagem).
  useEffect(() => {
    chartApi?.chart.applyOptions({ handleScroll: { mouseWheel: true, pressedMouseMove: pointer !== 'laser' || tool !== 'cursor', horzTouchDrag: true, vertTouchDrag: true } });
  }, [chartApi, pointer, tool]);


  const setCandleData = useCallback((candles: Candle[], demo: boolean) => {
    const series = seriesRef.current;
    const chart = chartRef.current;
    if (!series || !chart || candles.length === 0) return;
    const normalized = candles
      .filter((bar) => Number.isFinite(bar.time) && [bar.open, bar.high, bar.low, bar.close].every(Number.isFinite))
      .sort((a, b) => a.time - b.time)
      .map((bar) => ({ time: bar.time as UTCTimestamp, open: bar.open, high: bar.high, low: bar.low, close: bar.close }));
    if (!normalized.length) return;
    barsRef.current = normalized.map((bar) => ({ ...bar, time: Number(bar.time) }));
    const sym = settingsRef.current.symbol;
    series.setData(barsRef.current.map((bar, index) => styledBar(bar, index > 0 ? barsRef.current[index - 1].close : null, sym)));
    const visibleBars = Math.min(64, normalized.length);
    chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, normalized.length - visibleBars), to: normalized.length + 3 });
    refreshIndicatorData();
    setLastPrice(normalized[normalized.length - 1].close);
    demoHistoryRef.current = demo;
    setIsDemo(demo);
    setChartRevision((value) => value + 1);
  }, [refreshIndicatorData]);

  useEffect(() => {
    let cancelled = false;
    // Semanal/mensal: as velas iniciais já cobrem todo o histórico da corretora (não pede mais ao rolar).
    olderRef.current = { loading: false, done: timeframe === 'MN1' };
    if (replayOnRef.current) return; // replay carrega as próprias velas
    const load = async () => {
      let problem: string | null = null;
      if (connected) {
        try {
          // Diário/semanal/mensal: menos velas = abre bem mais rápido (rolar para a esquerda busca o resto).
          const count = timeframe === 'MN1' ? 300 : timeframe === 'W1' ? 600 : timeframe === 'D1' ? 1000 : INITIAL_BARS;
          const query = new URLSearchParams({ symbol, timeframe, count: String(count) });
          const response = await fetch(`${apiBase}/api/mt5/rates?${query.toString()}`, { signal: AbortSignal.timeout(15000) });
          const payload = await response.json() as { rates?: Candle[]; broker_symbol?: string; detail?: string };
          if (response.ok && payload.rates?.length) {
            // Uma leitura ao vivo que termina depois de o replay começar não pode sobrescrever as velas dele.
            if (!cancelled && !replayOnRef.current) {
              setBrokerSymbol(payload.broker_symbol && payload.broker_symbol !== symbol ? payload.broker_symbol : null);
              setDataError(null);
              setCandleData(payload.rates, false);
            }
            return;
          }
          problem = typeof payload.detail === 'string' ? payload.detail : 'A corretora não devolveu candles para este ativo.';
        } catch (error) {
          problem = error instanceof Error && error.name === 'TimeoutError' ? 'O conector demorou para responder.' : 'Não foi possível falar com o conector.';
        }
      }
      if (!cancelled && !replayOnRef.current) {
        setBrokerSymbol(null);
        setDataError(problem ? `${problem}${connected ? ' Tentando de novo…' : ''}` : problem);
        if (!connected) {
          if (demoHistoryRef.current || !barsRef.current.length) setCandleData(makeDemoCandles(symbol, timeframe), true);
        } else {
          // Com o MT5 conectado nunca mostra velas inventadas nem as do período anterior com o nome do novo:
          // limpa o gráfico e avisa que está carregando (o MT5 costuma baixar o diário/semanal na primeira vez).
          if (barsRef.current.length || demoHistoryRef.current) {
            barsRef.current = [];
            seriesRef.current?.setData([]);
            demoHistoryRef.current = false;
            setIsDemo(false);
            setLastPrice(null);
            refreshIndicatorData();
            setChartRevision((value) => value + 1);
          }
          // MT5 ocupado (troca de conta, baixando histórico): continua tentando sozinho até os dados reais chegarem.
          attempts += 1; retry = window.setTimeout(() => void load(), Math.min(10000, 1500 * attempts));
        }
      }
    };
    let attempts = 0;
    let retry = 0;
    void load();
    return () => { cancelled = true; window.clearTimeout(retry); };
  }, [connected, symbol, timeframe, setCandleData, liveEpoch]);

  // Layout sincronizado: cruz e horário entre os gráficos (como no TV).
  useEffect(() => {
    const chart = chartRef.current; const series = seriesRef.current;
    if (!chart || !series || (!syncCrosshair && !syncTime)) return;
    let applying = false;
    const offs: (() => void)[] = [];
    if (syncCrosshair) {
      const onMove = (param: MouseEventParams<Time>) => { if (!applying && param.sourceEvent) chartBus.crosshair({ from: id, time: param.time === undefined ? null : Number(param.time) }); };
      chart.subscribeCrosshairMove(onMove);
      offs.push(() => chart.unsubscribeCrosshairMove(onMove));
      offs.push(chartBus.onCrosshair((msg) => {
        if (msg.from === id) return;
        applying = true;
        try {
          if (msg.time === null) { chart.clearCrosshairPosition(); return; }
          const bars = barsRef.current;
          if (!bars.length) return;
          // Vela deste gráfico que contém aquele horário (os períodos podem ser diferentes).
          let lo = 0; let hi = bars.length - 1;
          while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (bars[mid].time <= msg.time) lo = mid; else hi = mid - 1; }
          chart.setCrosshairPosition(bars[lo].close, bars[lo].time as UTCTimestamp, series);
        } finally { applying = false; }
      }));
    }
    if (syncTime) {
      const onRange = () => {
        if (applying) return;
        const range = chart.timeScale().getVisibleRange();
        if (range) chartBus.range({ from: id, range: { from: Number(range.from), to: Number(range.to) } });
      };
      chart.timeScale().subscribeVisibleTimeRangeChange(onRange);
      offs.push(() => chart.timeScale().unsubscribeVisibleTimeRangeChange(onRange));
      offs.push(chartBus.onRange((msg) => {
        if (msg.from === id || !barsRef.current.length) return;
        applying = true;
        try { chart.timeScale().setVisibleRange({ from: msg.range.from as UTCTimestamp, to: msg.range.to as UTCTimestamp }); } catch { /* fora do histórico carregado */ }
        window.setTimeout(() => { applying = false; }, 0);
      }));
    }
    return () => offs.forEach((off) => off());
  }, [chartApi, syncCrosshair, syncTime, id]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !connected) return;
    const loadOlder = async (range: { from: number; to: number } | null) => {
      const state = olderRef.current;
      if (!range || range.from > 40 || state.loading || state.done || demoHistoryRef.current || replayOnRef.current) return;
      const first = barsRef.current[0];
      if (!first) return;
      state.loading = true;
      setLoadingOlder(true);
      try {
        const query = new URLSearchParams({ symbol, timeframe, count: String(OLDER_BARS), before: String(first.time) });
        const response = await fetch(`${apiBase}/api/mt5/rates?${query.toString()}`, { signal: AbortSignal.timeout(8000) });
        const payload = await response.json() as { rates?: Candle[] };
        const series = seriesRef.current;
        if (!response.ok || !series || chartRef.current !== chart || barsRef.current[0]?.time !== first.time) return;
        const older = (payload.rates ?? []).filter((bar) => bar.time < first.time && [bar.open, bar.high, bar.low, bar.close].every(Number.isFinite)).sort((a, b) => a.time - b.time);
        if (!older.length) { state.done = true; return; }
        const visible = chart.timeScale().getVisibleLogicalRange();
        barsRef.current = [...older.map((bar) => ({ time: bar.time, open: bar.open, high: bar.high, low: bar.low, close: bar.close })), ...barsRef.current];
        const sym = settingsRef.current.symbol;
        series.setData(barsRef.current.map((bar, index) => styledBar(bar, index > 0 ? barsRef.current[index - 1].close : null, sym)));
        // Mantém a tela onde estava: os índices andam o tanto de barras que entraram.
        if (visible) chart.timeScale().setVisibleLogicalRange({ from: visible.from + older.length, to: visible.to + older.length });
        refreshIndicatorData();
        setChartRevision((value) => value + 1);
        if (older.length < OLDER_BARS * 0.5) state.done = true;
      } catch { /* tenta de novo na próxima rolagem */ } finally {
        state.loading = false;
        setLoadingOlder(false);
      }
    };
    const onRange = (range: { from: number; to: number } | null) => { void loadOlder(range); };
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRange);
    return () => chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRange);
  }, [chartApi, connected, symbol, timeframe, refreshIndicatorData]);

  // Execuções do histórico no gráfico: seta na entrada e resultado na saída.
  const firstBarTime = barsRef.current[0]?.time ?? 0;
  const barCount = barsRef.current.length;
  useEffect(() => {
    const plugin = markersRef.current;
    if (!plugin) return;
    const bars = barsRef.current;
    if (replayPhase === 'on') {
      const sim: SeriesMarker<Time>[] = [];
      for (const t of simTrades) {
        if (t.openTime !== undefined) sim.push({ time: t.openTime as UTCTimestamp, position: t.buy ? 'belowBar' : 'aboveBar', shape: t.buy ? 'arrowUp' : 'arrowDown', color: t.buy ? '#4d8dff' : '#ff7a59', text: `${t.buy ? 'C' : 'V'} ${t.lot}` });
        if (t.status === 'closed' && t.closeTime !== undefined && t.exit !== undefined) {
          const r = ((t.exit - t.entry) * (t.buy ? 1 : -1)) / (Math.abs(t.entry - t.stop) || 1);
          sim.push({ time: t.closeTime as UTCTimestamp, position: t.buy ? 'aboveBar' : 'belowBar', shape: 'circle', color: r >= 0 ? '#3fd3a4' : '#f65d6f', text: `${r >= 0 ? '+' : ''}${r.toFixed(1)}R` });
        }
      }
      sim.sort((a, b) => Number(a.time) - Number(b.time));
      plugin.setMarkers(sim);
      return;
    }
    if (!settings.trade.showExecutions || isDemo || !bars.length) { plugin.setMarkers([]); return; }
    const mine = (name: string) => name === symbol || (brokerSymbol !== null && name === brokerSymbol);
    // Candle que contém o horário (busca binária): funciona em qualquer período, inclusive W1/MN1.
    const barAt = (time: number): number | null => {
      if (time < bars[0].time) return null;
      let lo = 0; let hi = bars.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (bars[mid].time <= time) lo = mid; else hi = mid - 1; }
      return bars[lo].time;
    };
    const markers: SeriesMarker<Time>[] = [];
    for (const trade of history) {
      if (!mine(trade.symbol)) continue;
      const buy = trade.type === 'BUY';
      const openBar = barAt(trade.open_time);
      const closeBar = barAt(trade.close_time);
      if (openBar !== null) markers.push({ time: openBar as UTCTimestamp, position: buy ? 'belowBar' : 'aboveBar', shape: buy ? 'arrowUp' : 'arrowDown', color: buy ? '#4d8dff' : '#ff7a59', text: `${buy ? 'C' : 'V'} ${trade.volume}` });
      if (closeBar !== null) markers.push({ time: closeBar as UTCTimestamp, position: buy ? 'aboveBar' : 'belowBar', shape: 'circle', color: trade.net >= 0 ? '#3fd3a4' : '#f65d6f', text: `${trade.net >= 0 ? '+' : '−'}${Math.abs(trade.net).toFixed(2)}` });
    }
    markers.sort((a, b) => Number(a.time) - Number(b.time));
    plugin.setMarkers(markers);
  }, [history, symbol, brokerSymbol, isDemo, settings.trade.showExecutions, firstBarTime, barCount, timeframe, replayPhase, simTrades]);

  useEffect(() => {
    if (!connected) return;
    const query = new URLSearchParams({ timeframe });
    const socket = new WebSocket(`${apiBase.replace(/^http/, 'ws')}/ws/market/${encodeURIComponent(symbol)}?${query.toString()}`);
    // Tempo real: a vela anda a cada tick e o resto (status, Bid/Ask, spread, linhas de ordem e P&L)
    // acompanha a cada quadro de tela (até 60×/s) — ticks que chegam no mesmo quadro viram um desenho
    // só, então não há atraso visível e nada é desenhado à toa. Minimizado: 1×/s.
    let pending: { price?: number; quote?: { bid: number; ask: number }; live?: boolean } = {};
    let flushTimer = 0;
    const flush = () => {
      flushTimer = 0; flushFrame = 0;
      const next = pending; pending = {};
      refreshIndicatorData();
      if (next.price !== undefined) setLastPrice(next.price);
      if (next.quote) { const q2 = next.quote; setQuote((q) => (q && q.bid === q2.bid && q.ask === q2.ask ? q : q2)); }
      if (next.live) setIsDemo(false);
      setChartRevision((value) => value + 1);
    };
    let flushFrame = 0;
    const schedule = () => {
      if (flushTimer || flushFrame) return;
      if (document.hidden) flushTimer = window.setTimeout(flush, 1000);
      else flushFrame = requestAnimationFrame(flush);
    };
    socket.onmessage = (event) => {
      try {
        const tick = JSON.parse(event.data) as { time: number; time_msc?: number; bid: number; ask: number; last?: number; type?: string; bars?: Candle[] };
        if (tick.type === 'error' || replayOnRef.current) return;
        if (tick.type === 'bars' && tick.bars) {
          // Velas oficiais do MT5: corrige a atual e a anterior (máxima/mínima/fechamento exatos).
          if (demoHistoryRef.current) return;
          const series = seriesRef.current;
          const bars = barsRef.current;
          if (!series || !bars.length) return;
          let rewriteAll = false;
          let pushed = 0;
          for (const official of tick.bars) {
            if (![official.open, official.high, official.low, official.close].every(Number.isFinite)) continue;
            const clean = { time: official.time, open: official.open, high: official.high, low: official.low, close: official.close };
            const last = bars[bars.length - 1];
            if (clean.time > last.time) { bars.push(clean); pushed += 1; if (pushed > 1) rewriteAll = true; continue; }
            const index = clean.time === last.time ? bars.length - 1 : bars.length >= 2 && clean.time === bars[bars.length - 2].time ? bars.length - 2 : -1;
            if (index < 0) continue;
            const current = bars[index];
            if (current.open === clean.open && current.high === clean.high && current.low === clean.low && current.close === clean.close) continue;
            // A vela atual mantém o preço mais novo do tick se ele chegou depois da leitura do MT5.
            bars[index] = index === bars.length - 1 ? { ...clean, high: Math.max(clean.high, current.close), low: Math.min(clean.low, current.close), close: current.close } : clean;
            if (index !== bars.length - 1) rewriteAll = true;
          }
          const sym = settingsRef.current.symbol;
          if (rewriteAll) series.setData(bars.map((bar, i) => styledBar(bar, i > 0 ? bars[i - 1].close : null, sym)));
          else series.update(styledBar(bars[bars.length - 1], bars.length > 1 ? bars[bars.length - 2].close : null, sym));
          schedule();
          return;
        }
        lastTickRef.current = { server: tick.time_msc ? tick.time_msc / 1000 : tick.time, at: Date.now() };
        // Nunca misturar ticks reais com candles de demonstração.
        if (demoHistoryRef.current) return;
        const price = tick.bid > 0 ? tick.bid : tick.last ?? tick.ask;
        if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(tick.time)) return;
        const interval = timeframeSeconds[timeframe];
        // Semana/mês não se alinham por divisão simples: só atualiza o último candle (o MT5 manda o novo no recarregamento).
        const candleTime = timeframe === 'W1' || timeframe === 'MN1' ? (barsRef.current[barsRef.current.length - 1]?.time ?? 0) : Math.floor(tick.time / interval) * interval;
        const previous = barsRef.current[barsRef.current.length - 1];
        if (!previous) return;
        const next: Candle = candleTime > previous.time
          ? { time: candleTime, open: price, high: price, low: price, close: price }
          : { ...previous, high: Math.max(previous.high, price), low: Math.min(previous.low, price), close: price };
        const series = seriesRef.current;
        if (!series) return;
        const before = candleTime > previous.time ? previous : barsRef.current[barsRef.current.length - 2];
        series.update(styledBar(next, before ? before.close : null, settingsRef.current.symbol));
        if (candleTime > previous.time) barsRef.current = [...barsRef.current, next];
        else barsRef.current[barsRef.current.length - 1] = next;
        pending.price = price;
        if (tick.ask > 0 && tick.bid > 0) pending.quote = { bid: tick.bid, ask: tick.ask };
        pending.live = true;
        schedule();
      } catch { /* Ignore malformed local connector messages. */ }
    };
    return () => { socket.close(); window.clearTimeout(flushTimer); cancelAnimationFrame(flushFrame); };
  }, [connected, symbol, timeframe, refreshIndicatorData]);


  // Preço grande (visual Foco): último preço e variação desde a primeira vela do dia.
  const bigPrice = (() => {
    const bars = barsRef.current;
    const last = bars[bars.length - 1];
    if (!last) return null;
    const dayStart = Math.floor(Number(last.time) / 86400) * 86400;
    let i = bars.length - 1;
    while (i > 0 && Number(bars[i - 1].time) >= dayStart) i -= 1;
    const base = timeframeSeconds[timeframe] >= 86400 ? bars[bars.length - 2]?.close : bars[i]?.open;
    const pct = base ? ((last.close - base) / base) * 100 : null;
    return { price: lastPrice ?? last.close, pct };
  })();

  const statusBar = (() => {
    const bars = barsRef.current;
    if (!bars.length) return null;
    const index = hoverBar ? bars.findIndex((item) => item.time === hoverBar.time) : bars.length - 1;
    const bar = index >= 0 ? bars[index] : hoverBar;
    if (!bar) return null;
    const previous = index > 0 ? bars[index - 1] : null;
    const change = previous ? bar.close - previous.close : null;
    const sma = (period: number) => (index >= period - 1 ? bars.slice(index - period + 1, index + 1).reduce((sum, item) => sum + item.close, 0) / period : null);
    return {
      bar,
      change,
      percent: previous && previous.close ? ((bar.close - previous.close) / previous.close) * 100 : 0,
      up: change === null ? bar.close >= bar.open : change >= 0,
      sma20: sma(20),
      sma50: sma(50),
    };
  })();


  // Barra de tempo do topo (visual novo): a setinha abre o menu de todos os períodos do gráfico ativo.
  useEffect(() => {
    const open = (event: Event) => { const d = (event as CustomEvent<{ x: number; y: number; id?: string }>).detail; if (d && d.id === id) setTfMenu((cur) => (cur ? null : { x: d.x, y: d.y })); };
    window.addEventListener('apex:tf-menu', open);
    return () => window.removeEventListener('apex:tf-menu', open);
  }, [id]);

  return (
    <section className={`chart-card ${active ? 'active' : ''}`} data-symbol={brokerSymbol ?? symbol} data-tf={timeframe} onPointerDownCapture={() => onActivate(id)}>
      <header className="chart-card-header">
        <div className="chart-symbol-group">
          <span className="drag-handle" draggable title="Arrastar para reorganizar gráfico"><GripVertical size={13} /></span>
          {account && accounts.length > 1 && <span className="acct-chip-wrap">
            <button className="acct-chip" style={{ '--acct': account.color } as CSSProperties} title={`Conta deste gráfico: ${account.name} (clique para trocar)`} aria-label={`Conta deste gráfico: ${account.name}`}
              onClick={(event) => { const rect = event.currentTarget.getBoundingClientRect(); setAcctMenu(acctMenu ? null : { x: rect.left, y: rect.bottom + 6 }); }}>{account.name}<ChevronDown size={11} /></button>
            {acctMenu && createPortal(<div className="b-glass b-menu acct-menu" style={{ position: 'fixed', left: acctMenu.x, top: acctMenu.y }} onPointerDown={(event) => event.stopPropagation()}>
              <div className="b-menu-title">CONTA DESTE GRÁFICO</div>
              {accounts.map((a) => <button key={a.id} className={a.id === account.id ? 'selected' : ''} onClick={() => { setAcctMenu(null); if (a.id !== account.id) onAccountChange?.(a.id); }}>
                <i className="acct-dot" style={{ background: a.color }} />{a.name}</button>)}
            </div>, document.body)}
          </span>}
          <button className="symbol-select symbol-button" aria-label="Pesquisar ativo" title="Pesquisar ativo (Ctrl+K)" onClick={() => onOpenSymbolSearch(id)}><SymbolIcon symbol={symbol} size={18} />{symbol}<ChevronDown size={13} /></button>
          <div className="tf-group" role="group" aria-label="Período">
            {[...new Set([...tfFavorites, timeframe])].sort((a, b) => timeframeSeconds[a] - timeframeSeconds[b]).map((item) => <button key={item} className={item === timeframe ? 'active' : ''} onClick={() => onTimeframeChange(item)} title={timeframeLabel(item)}>{item}</button>)}
            <button className="tf-more" aria-label="Todos os períodos" title="Todos os períodos do MT5" onClick={(event) => { const rect = event.currentTarget.getBoundingClientRect(); setTfMenu(tfMenu ? null : { x: rect.left, y: rect.bottom + 6 }); }}><ChevronDown size={12} /></button>
          </div>
          {tfMenu && createPortal(<>
            <div className="tf-menu-backdrop" onPointerDown={() => setTfMenu(null)} />
            <div className="b-glass b-menu tf-menu" role="menu" style={{ position: 'fixed', left: Math.min(tfMenu.x, window.innerWidth - 250), top: tfMenu.y }}>
              {TIMEFRAME_GROUPS.map((group) => (
                <div key={group.label}>
                  <div className="b-menu-title">{group.label}</div>
                  {group.items.map((item) => (
                    <div key={item} className={`tf-row ${item === timeframe ? 'selected' : ''}`}>
                      <button role="menuitem" onClick={() => { onTimeframeChange(item); setTfMenu(null); }}><b>{item}</b><span>{timeframeLabel(item)}</span></button>
                      <button className={`tf-star ${tfFavorites.includes(item) ? 'on' : ''}`} aria-label={`Favoritar ${item}`} title={tfFavorites.includes(item) ? 'Tirar da barra' : 'Mostrar na barra'} onClick={() => toggleTfFavorite(item)}><Star size={13} /></button>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </>, document.body)}
          {brokerSymbol && <span className="broker-symbol" title="Nome do ativo na corretora">{brokerSymbol}</span>}
          <span className="chart-quote">{lastPrice?.toFixed(precision) ?? '—'}</span>
        </div>
        <div className="chart-card-actions">
          <button className={`replay-btn ${replayPhase !== 'off' ? 'on' : ''}`} title={replayPhase === 'off' ? 'Replay de mercado: volte a um dia passado e opere vela a vela (simulado)' : 'Sair do replay'} aria-pressed={replayPhase !== 'off'}
            onClick={() => (replayPhase === 'off' ? (setReplayNote(null), setReplayPhase('pick')) : exitReplay())}><Rewind size={13} />Replay</button>
          <span className={`data-tag ${replayPhase === 'on' ? 'replay' : isDemo ? 'demo' : 'live'}`}>{replayPhase === 'on' ? 'REPLAY' : isDemo ? 'DEMO' : 'LIVE'}</span>
          <button className="icon-button" title="Configurações do gráfico" aria-label="Configurações do gráfico" onClick={onOpenSettings}><Settings2 size={13} /></button>
          <button className="icon-button" title={maximized ? 'Restaurar layout' : 'Maximizar gráfico'} aria-label={maximized ? 'Restaurar layout' : 'Maximizar gráfico'} onClick={() => onMaximize(id)}>{maximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />}</button>
          <button className="icon-button" title="Opções do gráfico" aria-label="Opções do gráfico" onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            setMenuPos(menuPos ? null : { x: rect.right, y: rect.bottom + 6 });
          }}><MoreHorizontal size={16} /></button>
          {ctxMenu && createPortal((() => {
            const p = ctxMenu.price;
            const text = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: precision, maximumFractionDigits: precision }).format(p);
            const below = lastPrice !== null ? p < lastPrice : true;
            const act = (fn: () => void) => () => { fn(); setCtxMenu(null); };
            const left = Math.min(ctxMenu.x, window.innerWidth - 270); const top = Math.min(ctxMenu.y, window.innerHeight - 330);
            return (
              <div className="b-glass b-menu chart-ctx" role="menu" style={{ position: 'fixed', left, top }}>
                <button role="menuitem" onClick={act(resetView)}><RotateCcw size={14} /> Restaurar gráfico <kbd>Alt+R</kbd></button>
                <span className="chart-ctx-sep" />
                <button role="menuitem" onClick={() => { void navigator.clipboard?.writeText(p.toFixed(precision)).then(() => setCopied(true)).catch(() => undefined); window.setTimeout(() => setCtxMenu(null), 600); }}>{copied ? 'Copiado!' : <>Copiar preço <b>{text}</b></>}</button>
                {onAlertCreate && <button role="menuitem" onClick={act(() => onAlertCreate(symbol, Number(p.toFixed(precision)), lastPrice))}><Bell size={14} /> Criar alerta em <b>{text}</b></button>}
                <button role="menuitem" onClick={act(() => setAddLine({ price: p, time: ctxMenu.time, nonce: Date.now() }))}><Minus size={14} /> Linha horizontal em <b>{text}</b></button>
                {onTradeAt && <>
                  <span className="chart-ctx-sep" />
                  <div className="b-menu-title">ORDEM EM {text} (abre a boleta)</div>
                  {below
                    ? <><button role="menuitem" className="buy" onClick={act(() => onTradeAt(symbol, 'LIMIT', 'BUY', p))}>Comprar limite</button><button role="menuitem" className="sell" onClick={act(() => onTradeAt(symbol, 'STOP', 'SELL', p))}>Vender stop</button></>
                    : <><button role="menuitem" className="sell" onClick={act(() => onTradeAt(symbol, 'LIMIT', 'SELL', p))}>Vender limite</button><button role="menuitem" className="buy" onClick={act(() => onTradeAt(symbol, 'STOP', 'BUY', p))}>Comprar stop</button></>}
                </>}
                <span className="chart-ctx-sep" />
                <button role="menuitem" onClick={act(onOpenSettings)}><Settings2 size={14} /> Configurações do gráfico…</button>
              </div>
            );
          })(), document.body)}
          {scaleMenu && createPortal((() => {
            const sc = settings.scales;
            const act = (fn: () => void) => () => { fn(); setScaleMenu(null); };
            const left = Math.min(scaleMenu.x, window.innerWidth - 290); const top = Math.min(scaleMenu.y, window.innerHeight - 300);
            const item = (on: boolean, label: string, fn: () => void, kbd?: string, disabled = false) => (
              <button role="menuitemcheckbox" aria-checked={on} className={`scale-item ${on ? 'on' : ''}`} disabled={disabled} onClick={act(fn)}>
                <span className="scale-check">{on ? '✓' : ''}</span>{label}{kbd && <kbd>{kbd}</kbd>}
              </button>
            );
            return (
              <div className="b-glass b-menu chart-ctx scale-ctx" role="menu" aria-label="Escala de preço" style={{ position: 'fixed', left, top }}>
                {item(scaleMenu.auto && !ratioLock, 'Auto (adapta dados à tela)', toggleAutoScale)}
                {item(ratioLock, 'Fixar razão preço por barra', () => setRatioLock((v) => !v))}
                {item(sc.priceOnly, 'Apenas escala de preço', () => onScalesChange?.({ priceOnly: !sc.priceOnly }), undefined, !onScalesChange)}
                {item(sc.invert, 'Inverter escala', () => onScalesChange?.({ invert: !sc.invert }), 'Alt+I', !onScalesChange)}
                <span className="chart-ctx-sep" />
                {item(sc.mode === 'normal', 'Normal', () => onScalesChange?.({ mode: 'normal' }), undefined, !onScalesChange)}
                {item(sc.mode === 'percent', 'Percentual', () => onScalesChange?.({ mode: 'percent' }), undefined, !onScalesChange)}
                {item(sc.mode === 'log', 'Logarítmica', () => onScalesChange?.({ mode: 'log' }), undefined, !onScalesChange)}
                <span className="chart-ctx-sep" />
                <button role="menuitem" onClick={act(resetView)}><RotateCcw size={14} /> Restaurar gráfico <kbd>Alt+R</kbd></button>
              </div>
            );
          })(), document.body)}
          {menuPos && createPortal(<div className="b-glass b-menu chart-menu-fixed" style={{ position: 'fixed', left: menuPos.x - 230, top: menuPos.y, width: 230 }}>
            <button onClick={() => { onOpenSettings(); setMenuPos(null); }}>Configurações do gráfico…</button>
            <button onClick={() => { onMaximize(id); setMenuPos(null); }}>{maximized ? 'Restaurar layout' : 'Maximizar este gráfico'}</button>
            <button onClick={() => { resetView(); setMenuPos(null); }}>Voltar à visualização padrão <kbd>Alt+R</kbd></button>
            <button onClick={() => { setMenuPos(null); window.setTimeout(() => { if (window.apexDesktop?.capture) { onActivate(id); window.setTimeout(() => void shootChart(), 30); } else saveImage(); }, 60); }}>Print do gráfico em alta resolução <kbd>Alt+S</kbd></button>
            <button disabled={!canClose} onClick={() => { onRemove(id); setMenuPos(null); }}>{canClose ? 'Fechar este gráfico' : 'Fechar (precisa de outro gráfico aberto)'}</button>
          </div>, document.body)}
          {canClose && <button className="icon-button close-chart" title="Fechar gráfico" aria-label="Fechar gráfico" onClick={() => onRemove(id)}><X size={14} /></button>}
        </div>
      </header>
      <div ref={setWrapper} className={`chart-canvas-wrap ${tool !== 'cursor' ? 'drawing-mode' : `ptr-${pointer}`}`} onContextMenu={openCtxMenu}>
        <div ref={hostRef} className="chart-canvas" />
        <LaserPointer wrapper={wrapper} enabled={replayPhase !== 'pick'} sticky={tool === 'cursor' && pointer === 'laser'} />
        {quickTrade && replayPhase === 'off' && <QuickTradePill symbol={symbol} />}
        <PreviewLines chart={chartApi?.chart ?? null} series={chartApi?.series ?? null} wrapper={wrapper} symbol={symbol} enabled={replayPhase === 'off'} />
        <HtfCandles series={chartApi?.series ?? null} chart={chartApi?.chart ?? null} enabled={studies.htf && replayPhase !== 'pick'} symbol={symbol} timeframe={timeframe}
          apiBase={apiBase} live={connected && !isDemo && replayPhase === 'off'} bars={barsRef} revision={barCount} lastPrice={lastPrice} serverOffset={offset} />
        {bigPrice && <div className="chart-bigprice" aria-hidden="true" style={statusInk(settings.canvas.backgroundColor)}>{bigPrice.price.toFixed(precision)}
          {bigPrice.pct !== null && <small className={bigPrice.pct >= 0 ? 'pos' : 'neg'}>{bigPrice.pct >= 0 ? '+' : ''}{bigPrice.pct.toFixed(2).replace('.', ',')}%</small>}</div>}
        {settings.status.show && statusBar && <div className="status-line" aria-hidden="true" style={statusInk(settings.canvas.backgroundColor)}>
          {settings.status.showSymbol && <span className="status-symbol">{brokerSymbol ?? symbol} · {timeframe}</span>}
          {settings.status.showOhlc && <span>A <b>{statusBar.bar.open.toFixed(precision)}</b> M <b>{statusBar.bar.high.toFixed(precision)}</b> m <b>{statusBar.bar.low.toFixed(precision)}</b> F <b className={statusBar.up ? 'pos' : 'neg'}>{statusBar.bar.close.toFixed(precision)}</b></span>}
          {settings.scales.showSpread && quote && <span>Spread <b>{Math.round((quote.ask - quote.bid) * 10 ** precision)}</b></span>}
          {settings.status.showChange && statusBar.change !== null && <span className={statusBar.up ? 'pos' : 'neg'}>{statusBar.change >= 0 ? '+' : ''}{statusBar.change.toFixed(precision)} ({statusBar.percent >= 0 ? '+' : ''}{statusBar.percent.toFixed(2)}%)</span>}
          {settings.status.showIndicators && indicators.sma20 && statusBar.sma20 !== null && <span style={{ color: '#e8b65d' }}>SMA 20 {statusBar.sma20.toFixed(precision)}</span>}
          {settings.status.showIndicators && indicators.sma50 && statusBar.sma50 !== null && <span style={{ color: '#6eaaff' }}>SMA 50 {statusBar.sma50.toFixed(precision)}</span>}
        </div>}
        <DrawingLayer
          addRequest={addLine}
          onSendPosition={replayPhase === 'on' || (connected && !isDemo && !tradingBlocked) ? (order) => void sendFromTool(order) : undefined}
          chart={chartApi?.chart ?? null}
          series={chartApi?.series ?? null}
          wrapper={wrapper}
          bars={barsRef}
          interval={timeframeSeconds[timeframe]}
          precision={precision}
          storageKey={drawingsKey}
          tool={tool}
          onToolDone={onToolDone}
          magnet={drawingOptions.magnet}
          lockAll={drawingOptions.lockAll}
          hideAll={drawingOptions.hideAll}
          clearToken={drawingOptions.clearToken}
          formatTime={formatTime}
          symbol={brokerSymbol ?? symbol}
          spec={spec}
          timeframe={timeframe}
        />
        <ChartOverlays chart={chartApi?.chart ?? null} series={chartApi?.series ?? null} wrapper={wrapper} bars={barsRef} interval={timeframeSeconds[timeframe]}
          serverOffset={isDemo ? 0 : serverOffset} symbol={symbol} studies={studies} news={news} precision={precision} revision={barCount} sessionsCfg={sessionsCfg} />
        <AlertLines chart={chartApi?.chart ?? null} series={chartApi?.series ?? null} wrapper={wrapper} alerts={alerts} precision={precision}
          onMove={(id, price) => onAlertMove?.(id, price, lastPrice)} onRemove={(id) => onAlertRemove?.(id)} />
        {replayPhase === 'on' && (() => {
          const sim = asMt5(simTrades, brokerSymbol ?? symbol, lastPrice ?? 0, replaySpec());
          return <TradeLines chart={chartApi?.chart ?? null} series={chartApi?.series ?? null} wrapper={wrapper} symbol={brokerSymbol ?? symbol} brokerSymbol={null}
            positions={sim.positions} orders={sim.orders} spec={replaySpec()} precision={precision} trade={{ ...settings.trade, showPositions: true, showStops: true, showOrders: true, showProfit: true }}
            onDone={() => undefined} executor={simExecutor} />;
        })()}
        {replayPhase === 'pick' && <div className="replay-pick">
          {pickX !== null && <div className="replay-pick-shade" style={{ left: pickX + (chartApi?.chart.priceScale('left').width() ?? 0) }} />}
          <div className="replay-pick-hint">{replayLoading ? 'Carregando o replay…' : <>Clique na vela onde o replay começa <span>(ou escolha a data na barra abaixo)</span></>}</div>
        </div>}
        {replayPhase !== 'off' && <ReplayBar
          phase={replayPhase} playing={replayPlaying} speed={replaySpeed} loading={replayLoading} note={replayNote}
          end={replayEnd} formatTime={formatTime} trades={simTrades} spec={replaySpec()} price={lastPrice ?? 0} timezone={timezone} serverOffset={offset}
          onPlay={() => setReplayPlaying((value) => !value)} onStep={() => { setReplayPlaying(false); stepReplay(); }} onSpeed={setReplaySpeed}
          onPickDate={(serverTime) => void loadReplay(serverTime)} onRepick={() => { setReplayPlaying(false); setReplayPhase('pick'); }}
          onBuy={(risk) => quickSim(true, risk)} onSell={(risk) => quickSim(false, risk)} onExit={exitReplay}
          onCloseAll={() => setSimTrades((current) => current.map((t) => t.status === 'open' ? { ...t, status: 'closed' as const, exit: replayPrice(), closeTime: replayTime(), reason: 'manual' as const } : t).filter((t) => t.status !== 'pending'))} />}
        {!isDemo && replayPhase !== 'on' && <TradeLines
          apiBase={apiBase}
          chart={chartApi?.chart ?? null}
          series={chartApi?.series ?? null}
          wrapper={wrapper}
          symbol={symbol}
          brokerSymbol={brokerSymbol}
          positions={positions}
          orders={orders}
          spec={spec}
          precision={precision}
          trade={settings.trade}
          onDone={onTradeDone}
        />}
        {!isDemo && replayPhase !== 'on' && <MirrorTradeLines chart={chartApi?.chart ?? null} series={chartApi?.series ?? null} wrapper={wrapper}
          symbol={symbol} chartAccountId={account?.id ?? null} chartBid={quote?.bid ?? lastPrice} precision={precision} trade={settings.trade} onDone={onTradeDone} />}
        {loadingOlder && <div className="older-loading">Carregando histórico…</div>}
        {toolToast && <div className={`tl-toast ${toolToast.ok ? 'ok' : 'err'}`}>{toolToast.text}</div>}
        {countdown && replayPhase !== 'on' && lastY !== null && scaleWidth > 0 && settings.scales.lastPriceLabel && (
          <div className="candle-countdown" style={{ top: lastY + 10, width: scaleWidth, [settings.scales.position]: 0 }}>{countdown}</div>
        )}
        <button className="chart-clock" style={{ height: timeAxisHeight, width: Math.max(scaleWidth, 64), [settings.scales.position === 'right' ? 'right' : 'left']: 0 }} onClick={() => setClockMenu((value) => !value)} title={`${clockText} — clique para trocar o fuso horário`}>{clockText.split(' ')[0]}</button>
        {clockMenu && <div className="b-glass b-menu clock-menu" style={{ [settings.scales.position === 'right' ? 'right' : 'left']: 4, bottom: timeAxisHeight + 4 }}>
          <div className="b-menu-title">FUSO HORÁRIO</div>
          {TIMEZONES.map(([value, label]) => <button key={value} className={value === timezone ? 'selected' : ''} onClick={() => { onTimezoneChange(value); setClockMenu(false); }}>{label}</button>)}
        </div>}
        <div className="chart-nav" role="toolbar" aria-label="Navegação do gráfico">
          <button onClick={() => zoom(0.8)} title="Diminuir zoom" aria-label="Diminuir zoom"><Minus size={14} /></button>
          <button onClick={() => zoom(1.25)} title="Aumentar zoom" aria-label="Aumentar zoom"><Plus size={14} /></button>
          <button onClick={() => scroll(-10)} title="Voltar no tempo" aria-label="Voltar no tempo"><ChevronLeft size={14} /></button>
          <button onClick={() => scroll(10)} title="Avançar no tempo" aria-label="Avançar no tempo"><ChevronRight size={14} /></button>
          <button onClick={resetView} title="Voltar à visualização padrão (Alt+R)" aria-label="Voltar à visualização padrão"><RotateCcw size={14} /></button>
        </div>
        {isDemo && <div className="demo-watermark">DADOS DEMONSTRATIVOS · NÃO SÃO COTAÇÕES REAIS</div>}
        {isDemo && connected && dataError && <div className="data-error" role="alert"><strong>Sem dados da corretora para {symbol}</strong><span>{dataError}</span><span>O gráfico abaixo é só demonstração.</span></div>}
        {!isDemo && connected && dataError && !barCount && replayPhase !== 'on' && <div className="data-error loading" role="status"><strong>Carregando {symbol} {timeframeLabel(timeframe)} do MT5…</strong><span>{dataError}</span></div>}
      </div>
    </section>
  );
}

/** Cor da linha de status (ativo, A/M/m/F) pelo fundo do GRÁFICO, não pelo tema do app:
 *  tema preto com fundo de gráfico branco continua legível (e vice-versa). */
function statusInk(background: string): CSSProperties | undefined {
  const m = background.trim().match(/^#?([0-9a-f]{6})/i) ?? background.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
  if (!m) return undefined;
  const [r, g, b] = m.length === 2 ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : [m[1], m[2], m[3]].map(Number);
  const light = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.55;
  return light
    ? ({ color: '#5b6577', '--b-ink': '#131722' } as CSSProperties)
    : ({ color: '#8a94a8', '--b-ink': '#e6ebf5' } as CSSProperties);
}
