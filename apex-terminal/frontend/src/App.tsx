import { Suspense, lazy, memo, useCallback, useEffect, useRef, useState } from 'react';
// Abrir mais rápido: Dashboard e Notícias só carregam quando você abre a aba.
const Dashboard = lazy(() => import('./components/Dashboard'));
const EconomicCalendar = lazy(() => import('./components/EconomicCalendar'));
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import {
  ArrowDownUp, Bell, CandlestickChart, ChevronDown, ChevronUp, CircleHelp,
  BarChart3, CalendarDays, Command, Database, History, LayoutGrid, List, Plus,
  Copy, Moon, Pencil, Search, Settings2, ShieldCheck, SlidersHorizontal, Sun, Trash2, Wallet, X,
} from 'lucide-react';
import AccountSwitcher from './components/AccountSwitcher';
import AccountBar, { ACCOUNTS_VIEW_KEY, AccountsStrip, loadAccountsView, type AccountsView, type LiveAccount } from './components/AccountBar';
import AccountWatch, { type AccountWatchState } from './components/AccountWatch';
import Watchlist from './components/Watchlist';
import { baseSymbol, loadWatchlist, saveWatchlist } from './lib/watchlist';
import { MAIN_API, shortAccountName, useAccounts, useExtraAccountData, type Account } from './lib/accounts';
import Boleta2, { type ExecAccount } from './components/Boleta2';
import HistoryPanel from './components/HistoryPanel';
import { DEFAULT_STUDIES, loadSessions, saveSessions, type NewsEvent, type SessionsSettings, type Studies } from './components/ChartOverlays';
import SessionsDialog from './components/SessionsDialog';
import HtfDialog from './components/HtfDialog';
import { loadSync, saveSync, type LayoutSync } from './lib/chartSync';
import { blockedDay, loadDailyRisk, serverDay, setBlockedDay, type DailyRisk } from './lib/dailyRisk';
import { crossed, desktopNotify, loadAlerts, makeAlert, playAlertSound, saveAlerts, type PriceAlert } from './lib/alerts';
import ChartSettingsDialog from './components/ChartSettingsDialog';
import SymbolSearch, { DEMO_CATALOG, type CatalogItem } from './components/SymbolSearch';
import DrawingToolbar, { FavoritesBar } from './components/DrawingToolbar';
import type { DrawingTool } from './lib/drawings';
import { loadGuard } from './lib/guard';
import { DayPlanChip, DayPlanDialog, FlattenAllDialog, useDayPlan } from './components/DayPlan';
import { DEFAULT_CHART_SETTINGS, loadChartSettings, saveChartSettings, type ChartSettings } from './lib/chartSettings';
import { BUILTIN_THEMES, loadActiveTheme, loadUserThemes, saveActiveTheme, saveUserThemes, snapshotTheme, type ThemeTemplate } from './lib/themes';
import StatusBar from './components/StatusBar';
import MediaControls from './components/MediaControls';
import { shootChart, shootWindow, startRecording } from './lib/capture';
import ApexLogo from './components/ApexLogo';
import { BrainButton, GuardChip, ThemeMenu, WorkspaceTabs } from './components/TopExtras';
import MarketChartBase from './components/MarketChart';
import { setMirrorAccounts } from './lib/mirrorStore';
import { CHART_BROKER, lockChartOnly, setChartOnly, useChartOnly } from './lib/chartOnly';
import { useTopClean } from './lib/topClean';
import { useUiNova } from './lib/uiNova';
import { ExecCard, TopSymbol, TopTimeframes, type ExecItem } from './components/TopNova';

// Desempenho: um gráfico só redesenha quando algo DELE muda (ativo, período, posições da conta dele...).
// Funções passadas como props não contam: as do App leem o estado atual por referência (sem valor velho).
type ChartProps = Parameters<typeof MarketChartBase>[0];
const sameTag = (a?: { id: string; name: string; color: string } | null, b?: { id: string; name: string; color: string } | null) => (a?.id === b?.id && a?.name === b?.name && a?.color === b?.color);
const sameList = (a: unknown, b: unknown) => (Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((x, i) => x === b[i]) : a === b);
const MarketChart = memo(MarketChartBase, (prev: ChartProps, next: ChartProps) => {
  for (const key of new Set([...Object.keys(prev), ...Object.keys(next)]) as Set<keyof ChartProps>) {
    const a = prev[key]; const b = next[key];
    if (typeof a === 'function' && typeof b === 'function') continue;
    if (key === 'account') { if (!sameTag(a as ChartProps['account'], b as ChartProps['account'])) return false; continue; }
    if (key === 'accounts') { const x = (a ?? []) as { id: string; name: string; color: string }[]; const y = (b ?? []) as typeof x; if (x.length !== y.length || x.some((t, i) => !sameTag(t, y[i]))) return false; continue; }
    if (key === 'alerts') { if (!sameList(a, b)) return false; continue; }
    if (a !== b) return false;
  }
  return true;
});
import PropPanel from './components/PropPanel';
import { defaultWorkspaces, loadActiveWorkspace, loadWorkspaces, newId, saveActiveWorkspace, saveWorkspaces, type Workspace } from './lib/workspaces';
import GridSplitters, { gridTemplate, loadGridSizes, type GridSizes } from './components/GridSplitters';
import SettingsDialog, { type Section as SettingsSection } from './components/SettingsDialog';
import CommandPalette, { type Command as PaletteCommand } from './components/CommandPalette';
import { computeProp, loadPropConfig, savePropConfig, type AccountStats, type PropConfig } from './lib/propRules';
import type { HistoryTrade, Mt5Order, Mt5Position, Mt5Status, Timeframe } from './lib/types';

const API = 'http://127.0.0.1:8765';
const APP_VERSION = '2.2.2';
/** Aberto no navegador pelo Apex online (porteiro do PC): só análise, sem boleta nem Zerar tudo. */
const REMOTE = typeof window !== 'undefined' && Boolean((window as unknown as { __APEX_REMOTE__?: unknown }).__APEX_REMOTE__);

const NO_POSITIONS: Mt5Position[] = [];
const NO_ORDERS: Mt5Order[] = [];
const NO_HISTORY: HistoryTrade[] = [];

type ChartConfig = { id: string; symbol: string; timeframe: Timeframe; /** Várias contas: MT5 deste gráfico (vazio = o principal). */ account?: string };

const CHARTS_STORAGE_KEY = 'apex:workspace:charts:v0.2';
const initialCharts: ChartConfig[] = [
  { id: 'chart-1', symbol: 'EURUSD', timeframe: 'M5' },
];

function loadSavedCharts(): ChartConfig[] {
  try {
    const saved = JSON.parse(localStorage.getItem(CHARTS_STORAGE_KEY) ?? 'null') as ChartConfig[] | null;
    if (Array.isArray(saved) && saved.length >= 1 && saved.length <= 6 && saved.every((item) => item.id && item.symbol && item.timeframe)) return saved;
  } catch {
    // Fall back to the default workspace when local data is malformed.
  }
  return initialCharts;
}


export default function App() {
  const [charts, setCharts] = useState<ChartConfig[]>(() => loadSavedCharts());
  const [tool, setTool] = useState<DrawingTool>('cursor');
  // Ímã fica como você deixou (ligado por padrão).
  const [drawingOptions, setDrawingOptions] = useState(() => {
    let magnet = true;
    try { magnet = localStorage.getItem('apex:magnet') !== '0'; } catch { /* sem armazenamento */ }
    return { magnet, lockAll: false, hideAll: false, clearToken: 0 };
  });
  useEffect(() => { try { localStorage.setItem('apex:magnet', drawingOptions.magnet ? '1' : '0'); } catch { /* sem armazenamento */ } }, [drawingOptions.magnet]);
  const [serverOffset, setServerOffset] = useState(0);
  const toolDone = useCallback(() => setTool('cursor'), []);
  const [toolbarCollapsed, setToolbarCollapsed] = useState(() => { try { return localStorage.getItem('apex:toolbar-collapsed') === '1'; } catch { return false; } });
  const [favorites, setFavorites] = useState<DrawingTool[]>(() => { try { return JSON.parse(localStorage.getItem('apex:fav-tools') ?? '[]') as DrawingTool[]; } catch { return []; } });
  const [activeChartId, setActiveChartId] = useState<string | null>(null);
  const [accountKey, setAccountKey] = useState(0);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [symbolSearchFor, setSymbolSearchFor] = useState<string | null>(null);
  const [symbolSearchText, setSymbolSearchText] = useState('');
  const [watchList, setWatchListState] = useState<string[]>(() => loadWatchlist());
  const setWatchList = (list: string[]) => { setWatchListState(list); saveWatchlist(list); };
  const [liveAccount, setLiveAccount] = useState<LiveAccount | null>(null);
  const [status, setStatus] = useState<Mt5Status>({ connected: false, message: 'Conector local não iniciado' });
  // Conector sem responder agora (MT5 ocupado ou reiniciando): o gráfico fica e aparece "Reconectando…".
  const [linkTrouble, setLinkTrouble] = useState(false);
  const [mainLatency, setMainLatency] = useState<number | null>(null);
  const [positions, setPositions] = useState<Mt5Position[]>([]);
  const [orders, setOrders] = useState<Mt5Order[]>([]);
  const [availableSymbols, setAvailableSymbols] = useState<string[]>([]);
  const [backendReachable, setBackendReachable] = useState(false);
  const [activeTab, setActiveTab] = useState<'positions' | 'orders' | 'history' | 'ea' | 'connection' | 'help'>('positions');
  // Histórico de operações fechadas (aba Histórico e marcações no gráfico).
  const [history, setHistory] = useState<HistoryTrade[]>([]);
  const [historyDays, setHistoryDays] = useState<number>(() => { try { return Number(localStorage.getItem('apex:history-days')) || 30; } catch { return 30; } });
  const [historyLoading, setHistoryLoading] = useState(false);
  const [indicators, setIndicators] = useState({ sma20: false, sma50: false });
  // Estudos sobre o gráfico (kit ICT desligado por padrão; notícias ligadas).
  const [studies, setStudies] = useState<Studies>(() => { try { return { ...DEFAULT_STUDIES, ...JSON.parse(localStorage.getItem('apex:studies') ?? '{}') }; } catch { return DEFAULT_STUDIES; } });
  const toggleStudy = (key: keyof Studies) => setStudies((current) => { const next = { ...current, [key]: !current[key] }; try { localStorage.setItem('apex:studies', JSON.stringify(next)); } catch { /* sem armazenamento */ } return next; });
  const [newsEvents, setNewsEvents] = useState<NewsEvent[]>([]);
  // Limites do dia: resultado do dia = fechadas hoje + posições abertas.
  // Limites antigos do navegador (sem o Apex instalado). No Apex do PC quem cuida é a Trava do dia.
  const [dailyRisk] = useState<DailyRisk>(() => loadDailyRisk());
  const [blocked, setBlocked] = useState<number | null>(() => blockedDay());
  const [sessionsCfg, setSessionsCfg] = useState<SessionsSettings>(() => loadSessions());
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [htfOpen, setHtfOpen] = useState(false);
  // Alertas de preço: valem para qualquer ativo, mesmo sem gráfico aberto.
  const [alerts, setAlertsState] = useState<PriceAlert[]>(() => loadAlerts());
  const setAlerts = (update: (list: PriceAlert[]) => PriceAlert[]) => setAlertsState((current) => { const next = update(current); saveAlerts(next); return next; });
  const [toasts, setToasts] = useState<{ id: string; kind: 'alert' | 'news'; text: string }[]>([]);
  const pushToast = (kind: 'alert' | 'news', text: string) => {
    const id = `${Date.now()}${Math.random()}`;
    setToasts((list) => [...list.slice(-3), { id, kind, text }]);
    window.setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 15000);
  };
  const [showWatchlist, setShowWatchlist] = useState(() => { try { return localStorage.getItem('apex:watchlist-open') === '1'; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem('apex:watchlist-open', showWatchlist ? '1' : '0'); } catch { /* sem armazenamento */ } }, [showWatchlist]);
  // Trava do dia: o Apex do PC vigia todas as contas; aqui ficam o plano, o selo e o Zerar tudo.
  const dayPlan = useDayPlan();
  const [dayOpen, setDayOpen] = useState(false);
  const [dayFirst, setDayFirst] = useState(false);
  const [zeroOpen, setZeroOpen] = useState(false);
  const dayAsked = useRef(new Set<string>());
  useEffect(() => {
    // Primeira coisa do dia: conta ligada sem plano para hoje abre o Plano do dia (uma vez por dia/conta;
    // atualizações atrasadas de contas já perguntadas não reabrem).
    // Só abre sozinho quando o plano é obrigatório (Configurações › Boleta); senão é opcional.
    const need = (dayPlan.list ?? []).filter((a) => a.status === 'none' && a.required).map((a) => `${a.id}@${a.day}`);
    const fresh = need.filter((k) => !dayAsked.current.has(k));
    if (fresh.length) { for (const k of need) dayAsked.current.add(k); setDayFirst(true); setDayOpen(true); }
  }, [dayPlan.list]);
  // Trocou o MT5 principal pelas Configurações: recarrega gráficos, símbolos e conta.
  useEffect(() => {
    const on = () => { symbolsLoadedRef.current = false; setAccountKey((v) => v + 1); void refreshStatus(); };
    window.addEventListener('apex:account-switched', on);
    return () => window.removeEventListener('apex:account-switched', on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Boleta: "Definir o risco do dia" abre o Plano do dia.
  useEffect(() => {
    const open = () => { setDayFirst(false); setDayOpen(true); };
    window.addEventListener('apex:open-dayplan', open);
    return () => window.removeEventListener('apex:open-dayplan', open);
  }, []);
  useEffect(() => {
    const off = window.apexDesktop?.dayplan?.onEvent((e) => {
      pushToast('alert', `${e.account ? `${e.account}: ` : ''}${e.title}. ${e.body}`);
      if (e.kind === 'daily') { playAlertSound(); desktopNotify(e.title, e.body); }
    });
    return off;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Apex no celular: o porteiro do PC usa o guarda-costas e as regras da mesa desta tela (avisos e checagem das ordens).
  useEffect(() => {
    const mobileApi = window.apexDesktop?.mobile;
    if (!mobileApi) return;
    const push = () => {
      const props: Record<string, unknown> = {};
      try {
        for (let i = 0; i < localStorage.length; i += 1) {
          const k = localStorage.key(i);
          if (k?.startsWith('apex:prop:v1:')) props[k.slice('apex:prop:v1:'.length)] = JSON.parse(localStorage.getItem(k) ?? 'null');
        }
      } catch { /* sem armazenamento */ }
      void mobileApi.sync({ guard: loadGuard(), props }).catch(() => undefined);
    };
    push();
    const timer = window.setInterval(push, 20000);
    window.addEventListener('apex:guard', push);
    return () => { window.clearInterval(timer); window.removeEventListener('apex:guard', push); };
  }, []);
  // Nova cara: o painel de posições fica aberto (dá para recolher; a escolha fica salva).
  const [panelOpen, setPanelOpen] = useState(() => { try { const v = localStorage.getItem('apex2:panel'); return v === null ? localStorage.getItem('apex2:nova') !== '0' : v === '1'; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem('apex2:panel', panelOpen ? '1' : '0'); } catch { /* sem armazenamento */ } }, [panelOpen]);
  const [indicatorsMenuOpen, setIndicatorsMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('geral');
  const openSettings = (section: SettingsSection = 'geral') => { setSettingsSection(section); setSettingsOpen(true); };
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);
  const [boletaOpenRaw, setBoletaOpen] = useState(false);
  const boletaOpen = boletaOpenRaw && !REMOTE;
  const [view, setView] = useState<'chart' | 'dashboard' | 'calendar'>('chart');
  const viewRef = useRef(view);
  viewRef.current = view;
  // Tema claro/escuro: vale para o app todo (inclusive menus e janelas) e para as cores do gráfico.
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    let saved: 'dark' | 'light' = 'dark';
    try { saved = localStorage.getItem('apex:theme') === 'light' ? 'light' : 'dark'; } catch { /* sem armazenamento */ }
    document.documentElement.dataset.theme = saved; // já no primeiro desenho, sem piscar escuro
    return saved;
  });
  // Efeito vidro removido (pesado e sem uso): barras sempre sólidas.
  document.documentElement.dataset.glass = 'off';
  // Preço grande no canto do gráfico (visual Foco): desligado por padrão.
  const [bigPriceOn, setBigPriceOn] = useState<boolean>(() => {
    let on = false;
    try { on = localStorage.getItem('apex:bigprice') === '1'; } catch { /* sem armazenamento */ }
    document.documentElement.dataset.bigprice = on ? 'on' : 'off';
    return on;
  });
  useEffect(() => {
    document.documentElement.dataset.bigprice = bigPriceOn ? 'on' : 'off';
    try { localStorage.setItem('apex:bigprice', bigPriceOn ? '1' : '0'); } catch { /* sem armazenamento */ }
  }, [bigPriceOn]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('apex:theme', theme); } catch { /* sem armazenamento */ }
  }, [theme]);
  // Boleta lateral: largura ajustável (arrastando a borda) e minimizar para uma faixa fina.
  const [boletaWidth, setBoletaWidth] = useState<number>(() => { try { return Math.min(560, Math.max(300, Number(localStorage.getItem('apex:boleta-width3')) || 340)); } catch { return 340; } });
  const [boletaMin, setBoletaMin] = useState<boolean>(() => { try { return localStorage.getItem('apex:boleta-min') === '1'; } catch { return false; } });
  useEffect(() => { try { localStorage.setItem('apex:boleta-width3', String(boletaWidth)); localStorage.setItem('apex:boleta-min', boletaMin ? '1' : '0'); } catch { /* sem armazenamento */ } }, [boletaWidth, boletaMin]);
  const startBoletaResize = (event: ReactPointerEvent) => {
    event.preventDefault();
    const startX = event.clientX; const startW = boletaWidth;
    document.body.classList.add('b-resizing');
    const move = (e: PointerEvent) => setBoletaWidth(Math.min(560, Math.max(300, startW + (startX - e.clientX))));
    const up = () => { document.body.classList.remove('b-resizing'); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const [chartSettings, setChartSettings] = useState<ChartSettings>(() => loadChartSettings());
  // Visual "Limpo" (estilo Open Market): barras planas, fundo liso sem grade, vela de alta vazada.
  const [look, setLook] = useState<'atual' | 'limpo'>(() => {
    let saved: 'atual' | 'limpo' = 'atual';
    try { saved = localStorage.getItem('apex:look') === 'limpo' ? 'limpo' : 'atual'; } catch { /* sem armazenamento */ }
    document.documentElement.dataset.look = saved;
    return saved;
  });
  const limpoChart = (base: ChartSettings, t: 'dark' | 'light'): ChartSettings => {
    const light = t === 'light';
    const bg = light ? '#ffffff' : '#0e0f11'; const up = light ? '#3fb6d9' : '#4cc3e6'; const down = light ? '#b43542' : '#d0505e';
    return {
      ...base,
      canvas: { ...base.canvas, background: 'solid', backgroundColor: bg, backgroundColor2: bg, vertGrid: false, horzGrid: false, gridColor: light ? '#f2f2f2' : '#17191c', crosshairColor: light ? '#a3a7ad' : '#5b6067', textColor: light ? '#6b6f76' : '#8b9097' },
      symbol: { ...base.symbol, showBody: true, showBorder: true, showWick: true, upBody: bg, upBorder: up, upWick: up, downBody: down, downBorder: down, downWick: down },
    };
  };
  const switchLook = (next: 'atual' | 'limpo') => {
    if (next === look) return;
    let updated = chartSettings;
    try {
      if (next === 'limpo') { localStorage.setItem('apex:chart-before-limpo', JSON.stringify({ theme, canvas: chartSettings.canvas, symbol: chartSettings.symbol })); updated = limpoChart(chartSettings, theme); }
      else {
        const before = JSON.parse(localStorage.getItem('apex:chart-before-limpo') ?? 'null') as (Pick<ChartSettings, 'canvas' | 'symbol'> & { theme?: string }) | null;
        // Trocou de tema enquanto estava no Limpo: as cores do fundo voltam as do tema atual (as velas voltam as suas).
        const themeCanvas = (() => { try { return JSON.parse(localStorage.getItem(`apex:chart-canvas:${theme}`) ?? 'null') as Partial<ChartSettings['canvas']> | null; } catch { return null; } })();
        const factory = theme === 'light'
          ? { background: 'solid', backgroundColor: '#ffffff', backgroundColor2: '#f4f6fa', gridColor: '#eef1f5', crosshairColor: '#9aa4b5', textColor: '#5b6577', vertGrid: true, horzGrid: true }
          : { background: 'solid', backgroundColor: '#0f1218', backgroundColor2: '#161b26', gridColor: '#1a1f2a', crosshairColor: '#6f7d93', textColor: '#94a0b4', vertGrid: true, horzGrid: true };
        const canvas = before && (before.theme ?? theme) === theme ? before.canvas : { ...(before?.canvas ?? {}), ...factory, ...(themeCanvas ?? {}) };
        updated = { ...chartSettings, canvas: { ...chartSettings.canvas, ...canvas } as ChartSettings['canvas'], symbol: before ? { ...chartSettings.symbol, ...before.symbol } : chartSettings.symbol };
      }
      localStorage.setItem('apex:look', next);
    } catch { /* sem armazenamento */ }
    document.documentElement.dataset.look = next;
    setLook(next);
    setChartSettings(updated);
    saveChartSettings(updated);
  };
  const switchTheme = (next: 'dark' | 'light') => {
    if (next === theme) return;
    // Tema do Apex 2.x: claro e escuro trocam para o par do mesmo tema (cores da nova cara).
    const pair: Record<string, string> = { 'apex2-nova-claro': 'apex2-nova-escuro', 'apex2-nova-escuro': 'apex2-nova-claro', 'apex2-claro': 'apex2-grafite', 'apex2-grafite': 'apex2-claro' };
    const twin = BUILTIN_THEMES.find((x) => x.id === pair[activeThemeId ?? '']);
    if (twin && twin.theme === next) { applyTemplate(twin); return; }
    if (look === 'limpo') { const updated = limpoChart(chartSettings, next); setTheme(next); setChartSettings(updated); saveChartSettings(updated); return; }
    // Cada tema guarda as SUAS cores do gráfico: trocar e voltar devolve o fundo/grade/texto que você escolheu.
    const keys = ['background', 'backgroundColor', 'backgroundColor2', 'gridColor', 'crosshairColor', 'textColor'] as const;
    const current = Object.fromEntries(keys.map((key) => [key, chartSettings.canvas[key]]));
    const factory = next === 'light'
      ? { background: 'solid', backgroundColor: '#ffffff', backgroundColor2: '#f4f6fa', gridColor: '#eef1f5', crosshairColor: '#9aa4b5', textColor: '#5b6577' }
      : { background: 'solid', backgroundColor: '#0f1218', backgroundColor2: '#161b26', gridColor: '#1a1f2a', crosshairColor: '#6f7d93', textColor: '#94a0b4' };
    let saved: Partial<ChartSettings['canvas']> | null = null;
    try {
      localStorage.setItem(`apex:chart-canvas:${theme}`, JSON.stringify(current));
      saved = JSON.parse(localStorage.getItem(`apex:chart-canvas:${next}`) ?? 'null') as Partial<ChartSettings['canvas']> | null;
    } catch { /* sem armazenamento */ }
    setTheme(next);
    const updated = { ...chartSettings, canvas: { ...chartSettings.canvas, ...(saved ?? factory) } as ChartSettings['canvas'] };
    setChartSettings(updated);
    saveChartSettings(updated);
  };
  // Temas salvos: prontos (Limpo escuro/branco, Apex clássico) + os seus.
  const [userThemes, setUserThemes] = useState<ThemeTemplate[]>(() => loadUserThemes());
  const allThemes = [...BUILTIN_THEMES, ...userThemes];
  const [activeThemeId, setActiveThemeId] = useState<string | null>(() => loadActiveTheme());
  const applyTemplate = (t: ThemeTemplate) => {
    document.documentElement.dataset.v2 = t.id.startsWith('apex2') ? 'on' : 'off';
    const light = t.theme === 'light';
    const classic: ChartSettings = {
      ...chartSettings,
      canvas: { ...chartSettings.canvas, background: 'solid', backgroundColor: light ? '#ffffff' : '#0f1218', backgroundColor2: light ? '#f4f6fa' : '#161b26', gridColor: light ? '#eef1f5' : '#1a1f2a', crosshairColor: light ? '#9aa4b5' : '#6f7d93', textColor: light ? '#5b6577' : '#94a0b4', vertGrid: true, horzGrid: true },
      symbol: { ...chartSettings.symbol, ...Object.fromEntries(['showBody', 'showBorder', 'showWick', 'upBody', 'downBody', 'upBorder', 'downBorder', 'upWick', 'downWick'].map((k) => [k, DEFAULT_CHART_SETTINGS.symbol[k as keyof ChartSettings['symbol']]])) },
    };
    let next = t.look === 'limpo' ? limpoChart(chartSettings, t.theme) : classic;
    if (t.canvas) next = { ...next, canvas: { ...next.canvas, ...t.canvas } };
    if (t.symbol) next = { ...next, symbol: { ...next.symbol, ...t.symbol } };
    try { localStorage.setItem('apex:look', t.look); } catch { /* sem armazenamento */ }
    document.documentElement.dataset.look = t.look;
    document.documentElement.dataset.theme = t.theme;
    setLook(t.look); setTheme(t.theme);
    setChartSettings(next); saveChartSettings(next);
    setActiveThemeId(t.id); saveActiveTheme(t.id);
  };
  // Apex 2.0: na primeira abertura aplica o visual Grafite uma vez (dá para voltar em Tema).
  useEffect(() => {
    document.documentElement.dataset.v2 = (activeThemeId ?? '').startsWith('apex2') ? 'on' : 'off';
    let first = false;
    // 'apex2:visual2': o visual 2.0 com tudo encaixado (topo, ferramentas, boleta, posições e status).
    try { first = !localStorage.getItem('apex2:visual2'); localStorage.setItem('apex2:visual2', '1'); } catch { /* sem armazenamento */ }
    if (first) { const t = BUILTIN_THEMES.find((x) => x.id === (theme === 'light' ? 'apex2-claro' : 'apex2-grafite')); if (t) applyTemplate(t); }
    // Apex 2.1 (nova cara): aplica uma vez as cores novas, no claro ou no escuro que você já usa.
    let firstNova = false;
    try { firstNova = !localStorage.getItem('apex2:nova-applied'); localStorage.setItem('apex2:nova-applied', '1'); } catch { /* sem armazenamento */ }
    if (firstNova && localStorage.getItem('apex2:nova') !== '0') { const t = BUILTIN_THEMES.find((x) => x.id === (theme === 'light' ? 'apex2-nova-claro' : 'apex2-nova-escuro')); if (t) applyTemplate(t); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const saveTemplate = (name: string) => {
    const t = snapshotTheme(name, theme, look, chartSettings);
    const next = [...userThemes, t];
    setUserThemes(next); saveUserThemes(next);
    setActiveThemeId(t.id); saveActiveTheme(t.id);
  };
  const changeScales = useCallback((patch: Partial<ChartSettings['scales']>) => setChartSettings((current) => {
    const next = { ...current, scales: { ...current.scales, ...patch } };
    saveChartSettings(next);
    return next;
  }), []);
  const [settingsPreview, setSettingsPreview] = useState<ChartSettings | null>(null);
  const [chartSettingsOpen, setChartSettingsOpen] = useState(false);
  const previewSettings = useCallback((next: ChartSettings) => setSettingsPreview(next), []);
  const [boletaSymbol, setBoletaSymbol] = useState('EURUSD');
  const [boletaPrefill, setBoletaPrefill] = useState<{ kind: 'LIMIT' | 'STOP'; side: 'BUY' | 'SELL'; entry: number; nonce: number } | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [maximizedChartId, setMaximizedChartId] = useState<string | null>(null);
  const symbolsLoadedRef = useRef(false);

  useEffect(() => {
    localStorage.setItem(CHARTS_STORAGE_KEY, JSON.stringify(charts));
  }, [charts]);

  // Gráfico ativo = o último clicado. A boleta e a lista de ativos seguem ele.
  const activeChart = charts.find((chart) => chart.id === activeChartId) ?? charts[0];

  useEffect(() => {
    if (activeChart?.symbol) setBoletaSymbol(activeChart.symbol);
  }, [activeChart?.symbol, activeChart?.id]);
  useEffect(() => { try { localStorage.setItem('apex:toolbar-collapsed', toolbarCollapsed ? '1' : '0'); } catch { /* sem armazenamento */ } }, [toolbarCollapsed]);
  useEffect(() => { try { localStorage.setItem('apex:fav-tools', JSON.stringify(favorites)); } catch { /* sem armazenamento */ } }, [favorites]);

  // Posições e ordens em tempo real pelo conector (o resultado acompanha o MT5 sem esperar o ciclo de 4 s).
  useEffect(() => {
    if (!status.connected) return;
    let socket: WebSocket | null = null;
    let retry = 0;
    let closed = false;
    let flushTimer = 0;
    const open = () => {
      socket = new WebSocket('ws://127.0.0.1:8765/ws/account');
      // Tempo real: mensagens que chegam juntas viram um desenho só (no próximo quadro); minimizado, 1 a cada 2 s.
      let latest: { positions?: Mt5Position[]; orders?: Mt5Order[]; account?: LiveAccount | null } = {};
      let lastKey = '';
      const apply = () => {
        flushTimer = 0;
        const data = latest; latest = {};
        if (data.positions) setPositions(data.positions);
        if (data.orders) setOrders(data.orders);
        if (data.account !== undefined) setLiveAccount(data.account);
      };
      socket.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data) as { positions?: Mt5Position[]; orders?: Mt5Order[]; account?: LiveAccount | null };
          if (Array.isArray(data.positions)) latest.positions = data.positions;
          if (Array.isArray(data.orders)) latest.orders = data.orders;
          if (data.account !== undefined) latest.account = data.account;
          const key = `${(data.positions ?? []).map((p) => p.ticket).join(',')}|${(data.orders ?? []).map((o) => `${o.ticket}:${o.price_open}`).join(',')}`;
          if (key !== lastKey) { lastKey = key; window.clearTimeout(flushTimer); apply(); return; }
          if (!flushTimer) flushTimer = document.hidden ? window.setTimeout(apply, 2000) : window.setTimeout(apply, 16);
        } catch { /* mensagem inválida */ }
      };
      socket.onclose = () => { if (!closed) retry = window.setTimeout(open, 2000); };
    };
    open();
    return () => { closed = true; window.clearTimeout(retry); window.clearTimeout(flushTimer); socket?.close(); setLiveAccount(null); };
  }, [status.connected, accountKey]);

  // Recarrega o histórico ao conectar, ao mudar o período, quando uma posição fecha e a cada 30 s.
  useEffect(() => {
    if (!status.connected) { setHistory([]); return; }
    let cancelled = false;
    const load = async () => {
      setHistoryLoading(true);
      try {
        const response = await fetch(`${API}/api/mt5/history?days=${historyDays}`, { signal: AbortSignal.timeout(8000) });
        if (response.ok && !cancelled) setHistory(((await response.json()) as { trades: HistoryTrade[] }).trades ?? []);
      } catch { /* mantém o último */ } finally { if (!cancelled) setHistoryLoading(false); }
    };
    void load();
    const timer = window.setInterval(() => void load(), 30000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [status.connected, historyDays, positions.length, accountKey]);

  const statusFailures = useRef(0);
  const disconnectStreak = useRef(0);
  const statusRef = useRef(status);
  statusRef.current = status;
  // Conta trocada direto no MT5 (ou pelo Apex): recarrega gráficos, símbolos e histórico da conta nova.
  const lastAccountRef = useRef<string | null>(null);
  useEffect(() => {
    if (!status.connected) return;
    const id = `${status.server ?? ''}|${status.masked_login ?? ''}`;
    if (lastAccountRef.current !== null && lastAccountRef.current !== id) { symbolsLoadedRef.current = false; setAccountKey((value) => value + 1); }
    lastAccountRef.current = id;
  }, [status.connected, status.server, status.masked_login]);

  useEffect(() => {
    if (!status.connected || (!studies.news && !studies.newsSound)) { setNewsEvents([]); return; }
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch(`${API}/api/calendar`, { signal: AbortSignal.timeout(12000) });
        if (response.ok && !cancelled) setNewsEvents(((await response.json()) as { events: NewsEvent[] }).events ?? []);
      } catch { /* mantém */ }
    };
    void load();
    const timer = window.setInterval(() => void load(), 60000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [status.connected, studies.news, studies.newsSound]);

  const todayServer = serverDay(Date.now() / 1000 + serverOffset);
  const dayNet = history.filter((t) => serverDay(t.close_time) === todayServer).reduce((sum, t) => sum + t.net, 0)
    + positions.reduce((sum, p) => sum + p.profit, 0);
  const isBlocked = blocked !== null && blocked === todayServer;

  // Várias contas ao mesmo tempo: cada MT5 com o seu conector; cada gráfico escolhe a conta dele.
  const rawAccounts = useAccounts(backendReachable, status.terminal_id, accountKey);
  const extraData = useExtraAccountData(rawAccounts.filter((a) => !a.main));
  // Nome curto para as etiquetas (o nome de fábrica do MT5 cortava: "GOAT FUNDED M…").
  const accounts = rawAccounts.map((a) => ({ ...a, name: shortAccountName(a.name, a.main ? status.company : extraData[a.id]?.status?.company) }));
  const multi = accounts.length > 1;
  const mainAccount = accounts.find((a) => a.main) ?? null;
  const extraAccounts = accounts.filter((a) => !a.main);
  const [accountsView, setAccountsViewState] = useState<AccountsView>(() => loadAccountsView());
  const setAccountsView = (v: AccountsView) => { setAccountsViewState(v); try { localStorage.setItem(ACCOUNTS_VIEW_KEY, v); } catch { /* sem armazenamento */ } };
  // Contas "só gráfico" (ex.: OANDA): sem saldo no topo e fora do padrão da boleta.
  const chartOnlyIds = useChartOnly();
  const topClean = useTopClean();
  const nova = useUiNova();
  const mainKey = mainAccount?.id ?? 'main';
  // Contas de gráfico (Alpha Capital Group/ACG Markets, OANDA): SEMPRE "Só gráfico". Nunca recebem ordens,
  // nem se tiverem sido marcadas como "Ordens" antes. As ordens vão só para os MT5 das suas contas de operação.
  const chartBrokerIds = accounts.filter((a) => CHART_BROKER.test(`${a.name} ${a.main ? status.company ?? '' : extraData[a.id]?.status?.company ?? ''}`)).map((a) => a.id);
  const chartBrokerKey = chartBrokerIds.join(',');
  useEffect(() => { lockChartOnly(chartBrokerKey ? chartBrokerKey.split(',') : []); }, [chartBrokerKey]);
  const accountItems = accounts.map((a) => ({ id: a.id, name: a.name, color: a.color, live: a.main ? liveAccount : extraData[a.id]?.live ?? null, chartOnly: chartOnlyIds.includes(a.id) }));
  // Contas extras: histórico, regras da mesa e proteção automática de cada uma (vigia por conta).
  const [extraWatch, setExtraWatch] = useState<Record<string, AccountWatchState>>({});
  const [watchVersion, setWatchVersion] = useState<Record<string, { config: number; unblock: number }>>({});
  const bumpWatch = (id: string, key: 'config' | 'unblock') => setWatchVersion((v) => ({ ...v, [id]: { config: v[id]?.config ?? 0, unblock: v[id]?.unblock ?? 0, [key]: (v[id]?.[key] ?? 0) + 1 } }));
  const onWatchState = useCallback((id: string, state: AccountWatchState) => setExtraWatch((cur) => ({ ...cur, [id]: state })), []);
  // Conta "só gráfico" (ex.: OANDA): todos os gráficos usam ela e não há escolha de conta no gráfico.
  // Mais de uma conta "só gráfico" (ex.: OANDA e Alpha Capital): vale a marcada por último (a mais nova substitui a antiga).
  const chartSource = multi ? [...chartOnlyIds].reverse().map((id) => accounts.find((a) => a.id === id)).find(Boolean) ?? null : null;
  // MT5 do gráfico travado/reconectando: o gráfico usa na hora as velas de outra conta ligada (ex.: Pepperstone),
  // em vez de ficar em branco ou cair em demonstração. Volta sozinho quando ele responder de novo.
  const mainDown = linkTrouble || !backendReachable;
  const isUp = (a: Account) => (a.main ? !mainDown : extraData[a.id]?.status?.connected !== false);
  const backupChart = extraAccounts.find((a) => !chartOnlyIds.includes(a.id) && extraData[a.id]?.status?.connected) ?? extraAccounts.find((a) => extraData[a.id]?.status?.connected) ?? null;
  const accountOf = (chart?: ChartConfig): Account | null => {
    if (!multi) return null;
    const want = chartSource ?? accounts.find((a) => a.id === chart?.account) ?? mainAccount;
    return want && !isUp(want) && backupChart && backupChart.id !== want.id ? backupChart : want;
  };
  const ctxFor = (acct: Account | null) => {
    if (!acct || acct.main) return { api: MAIN_API, connected: status.connected, positions, orders, offset: serverOffset, history, blockedHere: isBlocked };
    const d = extraData[acct.id];
    const w = extraWatch[acct.id];
    return { api: acct.api, connected: Boolean(d?.status?.connected), positions: d?.positions ?? NO_POSITIONS, orders: d?.orders ?? NO_ORDERS, offset: d?.serverOffset ?? serverOffset, history: w?.history ?? NO_HISTORY, blockedHere: Boolean(w?.blockedDay) };
  };
  // A boleta segue a conta do gráfico clicado (e dá para trocar na própria boleta).
  const [boletaAccountId, setBoletaAccountId] = useState<string | null>(null);
  const activeChartAccount = accountOf(activeChart);
  useEffect(() => { setBoletaAccountId(activeChartAccount?.id ?? null); }, [activeChartAccount?.id, activeChart?.id]);
  const boletaAccount = multi ? accounts.find((a) => a.id === boletaAccountId) ?? activeChartAccount : null;
  const boletaCtx = ctxFor(boletaAccount);
  // Apex 2.0: a boleta usa o preço do GRÁFICO ativo (pode ser uma conta só de gráfico, ex.: OANDA) e
  // manda a ordem para as contas marcadas (uma ou várias), cada uma com o lote do risco dela.
  const chartCtx = ctxFor(activeChartAccount);
  // Boleta: só as contas de operação (mesas e corretoras). As "só gráfico" nunca aparecem.
  const execAccounts: ExecAccount[] = (accounts.length
    ? accounts.map((a) => ({ id: a.id, name: a.name, color: a.color, api: a.api, chartOnly: chartOnlyIds.includes(a.id) }))
    : status.connected ? [{ id: 'main', name: shortAccountName(status.company ?? 'MT5', status.company), color: '#3fd3a4', api: MAIN_API, chartOnly: chartOnlyIds.includes('main') }] : []).filter((a) => !a.chartOnly);
  const [execIdsRaw, setExecIdsRaw] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('apex2:exec') ?? '[]') as string[]; } catch { return []; } });
  const execIds = (() => {
    const known = execIdsRaw.filter((id) => execAccounts.some((a) => a.id === id));
    if (known.length) return known;
    // Padrão: a primeira conta de operação (não "só gráfico"); se só houver a de gráfico, ela mesma.
    const fallback = execAccounts[0]?.id;
    return fallback ? [fallback] : [];
  })();
  const setExecIds = (ids: string[]) => { setExecIdsRaw(ids); try { localStorage.setItem('apex2:exec', JSON.stringify(ids)); } catch { /* sem armazenamento */ } };
  const execCtx = ctxFor(accounts.find((a) => a.id === execIds[0]) ?? activeChartAccount);
  // Nova cara: cartão "Executando em" (conta(s) da boleta) com patrimônio e resultado de hoje (fechado + aberto).
  const dayOf = (acct: Account | null) => {
    const c = ctxFor(acct);
    const today = serverDay(Date.now() / 1000 + c.offset);
    return c.history.filter((t) => serverDay(t.close_time) === today).reduce((s, t) => s + t.net, 0) + c.positions.reduce((s, p) => s + p.profit, 0);
  };
  const execItems: ExecItem[] = execAccounts.filter((a) => execIds.includes(a.id)).map((a) => {
    const acct = accounts.find((x) => x.id === a.id) ?? null;
    const live = !acct || acct.main ? liveAccount : extraData[acct.id]?.live ?? null;
    return { id: a.id, name: a.name, color: a.color, live, day: ctxFor(acct).connected ? dayOf(acct) : null };
  });
  // Cada gráfico mostra também as ordens das OUTRAS contas no mesmo ativo (ex.: OANDA mostrando a Goat).
  useEffect(() => {
    setMirrorAccounts(multi ? accounts.map((a) => { const c = ctxFor(a); return { id: a.id, name: a.name, color: a.color, api: a.api, positions: c.positions, orders: c.orders }; }) : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  });
  const accountTag = (acct: Account | null) => (acct ? { id: acct.id, name: acct.name, color: acct.color } : null);
  const accountTags = accounts.map((a) => ({ id: a.id, name: a.name, color: a.color }));
  // Painel de baixo: posições de todas as contas (com a etiqueta da conta).
  const allPositions = multi
    ? accounts.flatMap((a) => ctxFor(a).positions.map((p) => ({ ...p, acct: a })))
    : positions.map((p) => ({ ...p, acct: null as Account | null }));
  const allOrders = multi
    ? accounts.flatMap((a) => ctxFor(a).orders.map((o) => ({ ...o, acct: a })))
    : orders.map((o) => ({ ...o, acct: null as Account | null }));
  const [dashAccountId, setDashAccountId] = useState<string | null>(null);
  const dashAccount = multi ? accounts.find((a) => a.id === dashAccountId) ?? mainAccount : null;
  const dashCtx = ctxFor(dashAccount);
  const allOrdersCount = multi ? accounts.reduce((n, a) => n + ctxFor(a).orders.length, 0) : orders.length;

  // Layouts salvos (Foco, Duas contas, Análise, Execução e os seus). Trocar guarda o atual antes.
  const [workspaces, setWorkspacesState] = useState<Workspace[]>(() => loadWorkspaces() ?? []);
  const [activeWsId, setActiveWsId] = useState<string | null>(() => loadActiveWorkspace());
  const [wsEdit, setWsEdit] = useState<{ id: string; name: string } | null>(null);
  const wsList = workspaces.length ? workspaces : defaultWorkspaces(charts, accounts.map((a) => a.id));
  const activeWs = wsList.find((w) => w.id === activeWsId) ?? null;
  const commitWs = (list: Workspace[]) => { setWorkspacesState(list); saveWorkspaces(list); };
  const snapshotWs = (w: Workspace): Workspace => ({ ...w, charts: charts.map((c) => ({ ...c })), boleta: boletaOpen ? (boletaMin ? 'min' : 'open') : 'off', watchlist: showWatchlist, panel: panelOpen });
  const withCurrentSaved = () => wsList.map((w) => (w.id === activeWsId ? snapshotWs(w) : w));
  const switchWorkspace = (id: string) => {
    const saved = withCurrentSaved();
    const target = saved.find((w) => w.id === id);
    if (!target) return;
    commitWs(saved);
    const known = new Set(accounts.map((a) => a.id));
    setCharts(target.charts.map((c) => { if (c.account && !known.has(c.account)) { const { account: _drop, ...rest } = c; void _drop; return rest; } return { ...c }; }));
    setMaximizedChartId(null);
    setBoletaOpen(target.boleta !== 'off'); setBoletaMin(target.boleta === 'min');
    setShowWatchlist(target.watchlist); setPanelOpen(target.panel);
    setActiveWsId(id); saveActiveWorkspace(id); setView('chart'); setLayoutMenuOpen(false);
  };
  const saveAsWorkspace = () => {
    const saved = withCurrentSaved();
    const ws = snapshotWs({ id: newId(), name: `Meu layout ${saved.length + 1}`, charts: [], boleta: 'off', watchlist: false, panel: false });
    commitWs([...saved, ws]); setActiveWsId(ws.id); saveActiveWorkspace(ws.id); setWsEdit({ id: ws.id, name: ws.name });
  };
  const duplicateWorkspace = (id: string) => {
    const saved = withCurrentSaved(); const from = saved.find((w) => w.id === id); if (!from) return;
    const copy: Workspace = { ...from, id: newId(), name: `${from.name} (cópia)`, charts: from.charts.map((c, i) => ({ ...c, id: `chart-${Date.now()}-${i}` })) };
    commitWs([...saved, copy]); setWsEdit({ id: copy.id, name: copy.name });
  };
  const renameWorkspace = (id: string, name: string) => { commitWs(wsList.map((w) => (w.id === id ? { ...w, name: name.trim().slice(0, 30) || w.name } : w))); setWsEdit(null); };
  const removeWorkspace = (id: string) => {
    if (wsList.length <= 1) return;
    commitWs(wsList.filter((w) => w.id !== id));
    if (activeWsId === id) { setActiveWsId(null); saveActiveWorkspace(null); }
  };
  const wsShortcutRef = useRef<(n: number) => void>(() => undefined);
  wsShortcutRef.current = (n: number) => { const w = wsList[n]; if (w) switchWorkspace(w.id); };
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Regras da mesa: detectadas pela corretora do MT5; números da conta pelo histórico (saldo inicial, início do dia, pico).
  const [propAccount, setPropAccount] = useState<{ id: string; company: string; server: string; currency: string } | null>(null);
  const [propStats, setPropStats] = useState<AccountStats | null>(null);
  const [prop, setProp] = useState<{ config: PropConfig; saved: boolean } | null>(null);
  useEffect(() => {
    if (!status.connected) { setPropStats(null); return; }
    let cancelled = false;
    const load = async () => {
      try {
        const [accRes, statsRes] = await Promise.all([
          fetch(`${API}/api/mt5/account`, { signal: AbortSignal.timeout(6000) }),
          fetch(`${API}/api/mt5/account-stats`, { signal: AbortSignal.timeout(10000) }),
        ]);
        if (cancelled) return;
        if (accRes.ok) {
          const acc = await accRes.json() as { login: number; company: string; server: string; currency: string };
          const id = `${acc.login}@${acc.server}`;
          setPropAccount((cur) => (cur?.id === id ? cur : { id, company: acc.company, server: acc.server, currency: acc.currency }));
          setProp((cur) => (cur && propAccountIdRef.current === id ? cur : loadPropConfig(id, acc.company, acc.server)));
          propAccountIdRef.current = id;
        }
        if (statsRes.ok) setPropStats(await statsRes.json() as AccountStats);
      } catch { /* mantém o último */ }
    };
    void load();
    const timer = window.setInterval(() => void load(), 20000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [status.connected, accountKey, positions.length, history.length]);
  const propAccountIdRef = useRef<string | null>(null);
  const setPropConfig = (config: PropConfig) => { if (!propAccount) return; savePropConfig(propAccount.id, config); setProp({ config, saved: true }); };
  const liveEquity = propStats ? propStats.balance + positions.reduce((sum, p) => sum + p.profit, 0) : 0;
  const propStatus = prop && propStats && prop.config.enabled ? computeProp(prop.config, propStats, liveEquity) : null;
  const propNode = (variant: 'full' | 'mini') => (prop && propAccount ? <PropPanel variant={variant} config={prop.config} status={propStatus} currency={propAccount.currency || 'USD'} company={propAccount.company} confirmed={prop.saved} onConfig={setPropConfig} /> : null);
  /** Regras da mesa da conta escolhida (principal ou extra). */
  const propNodeFor = (acct: Account | null, variant: 'full' | 'mini') => {
    if (!acct || acct.main) return propNode(variant);
    const p = extraWatch[acct.id]?.prop;
    if (!p) return null;
    return <PropPanel key={acct.id} variant={variant} config={p.config} status={p.status} currency={p.currency || 'USD'} company={p.company} confirmed={p.saved}
      onConfig={(config) => { savePropConfig(p.id, config); setExtraWatch((cur) => ({ ...cur, [acct.id]: { ...cur[acct.id], prop: { ...p, config, saved: true } } })); bumpWatch(acct.id, 'config'); }} />;
  };
  const actedRef = useRef<string>('');
  useEffect(() => {
    if (!status.connected) return;
    // Com a Trava do dia (Apex instalado) a perda/meta do dia é cuidada pelo Apex do PC, em todas as contas.
    const keeperOn = Boolean(window.apexDesktop?.dayplan);
    const hitLoss = !keeperOn && dailyRisk.loss > 0 && dayNet <= -dailyRisk.loss;
    const hitTarget = !keeperOn && dailyRisk.target > 0 && dayNet >= dailyRisk.target;
    const propBreach = propStatus?.breach ?? null;
    if (!hitLoss && !hitTarget && !propBreach) return;
    const key = `${todayServer}-${propBreach ? 'prop' : hitLoss ? 'loss' : 'target'}`;
    if (actedRef.current === key) return;
    actedRef.current = key;
    const what = propBreach ?? (hitLoss ? `Perda máxima do dia atingida (${dayNet.toFixed(2)})` : `Meta do dia atingida (+${dayNet.toFixed(2)})`);
    const action = propBreach && prop ? prop.config.action : dailyRisk.action;
    playAlertSound(); desktopNotify(propBreach ? 'Regras da mesa' : 'Limite do dia', what);
    if (action === 'warn') { pushToast('alert', `${what}.`); return; }
    // Zerar: encerra posições e cancela pendentes de cada ativo (direto no MT5).
    const symbols = [...new Set([...positions.map((p) => p.symbol), ...orders.map((o) => o.symbol)])];
    void (async () => {
      for (const symbol of symbols) for (const action of ['CLOSE', 'CANCEL']) {
        await fetch(`${API}/api/bridge/action`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ symbol, action }), signal: AbortSignal.timeout(12000) }).catch(() => null);
      }
      void refreshStatus();
    })();
    if (action === 'flatten_block') { setBlockedDay(todayServer); setBlocked(todayServer); }
    pushToast('alert', `${what}: posições zeradas${action === 'flatten_block' ? ' e boleta bloqueada até amanhã' : ''}.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayNet, dailyRisk, status.connected, todayServer, propStatus?.breach]);

  // Confere os alertas a cada segundo com o preço do MT5.
  const alertsRef = useRef(alerts);
  alertsRef.current = alerts;
  useEffect(() => {
    if (!status.connected) return;
    let running = false;
    const timer = window.setInterval(async () => {
      const active = alertsRef.current.filter((a) => !a.triggered);
      if (!active.length || running) return;
      running = true;
      try {
        for (const symbol of [...new Set(active.map((a) => a.symbol))]) {
          const response = await fetch(`${API}/api/mt5/tick?symbol=${encodeURIComponent(symbol)}`, { signal: AbortSignal.timeout(2000) }).catch(() => null);
          if (!response?.ok) continue;
          const tick = await response.json() as { bid: number };
          const hit = active.filter((a) => a.symbol === symbol && crossed(a, tick.bid));
          if (!hit.length) continue;
          setAlerts((list) => list.map((a) => (hit.some((h) => h.id === a.id) ? { ...a, triggered: Date.now() } : a)));
          for (const a of hit) {
            const text = `${a.symbol} ${a.direction === 'up' ? 'subiu até' : 'caiu até'} ${a.price}`;
            pushToast('alert', text); desktopNotify('Alerta Apex', text);
          }
          playAlertSound();
        }
      } finally { running = false; }
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status.connected]);

  // Aviso 5 min antes de notícia de alto impacto (se ligado em Estudos).
  const warnedNews = useRef(new Set<string>());
  useEffect(() => {
    if (!studies.newsSound || !newsEvents.length) return;
    const timer = window.setInterval(() => {
      const now = Date.now() / 1000;
      for (const e of newsEvents) {
        const impact = e.ff_impact ?? e.impact;
        const left = (e.time - serverOffset) - now;
        if (impact !== 'high' || left < 0 || left > 300 || warnedNews.current.has(e.id)) continue;
        warnedNews.current.add(e.id);
        const text = `${e.currency} · ${e.title} em ${Math.max(1, Math.round(left / 60))} min`;
        pushToast('news', text); desktopNotify('Notícia de alto impacto', text); playAlertSound();
      }
    }, 5000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studies.newsSound, newsEvents, serverOffset]);

  const refreshStatus = useCallback(async () => {
    try {
      const t0 = performance.now();
      const response = await fetch(`${API}/api/mt5/status`, { signal: AbortSignal.timeout(1800) });
      if (!response.ok) throw new Error('Connector unavailable');
      const payload = (await response.json()) as Mt5Status;
      setMainLatency(Math.round(performance.now() - t0));
      setBackendReachable(true);
      setLinkTrouble(false);
      // Nunca cai para demonstração por uma resposta isolada (MT5 ocupado baixando o diário/semanal):
      // só aceita "desconectado" depois de 4 respostas seguidas (~16 s). Enquanto isso, segue com a conta real.
      if (!payload.connected && statusRef.current.connected) {
        disconnectStreak.current += 1;
        if (disconnectStreak.current < 4) return;
      }
      disconnectStreak.current = 0;
      setStatus(payload);
      if (payload.connected) {
        if (!symbolsLoadedRef.current) {
          const symbolsResponse = await fetch(`${API}/api/mt5/symbols?limit=5000`, { signal: AbortSignal.timeout(6000) });
          if (symbolsResponse.ok) {
            const symbolsPayload = (await symbolsResponse.json()) as { symbols: CatalogItem[] };
            setAvailableSymbols(symbolsPayload.symbols.map((item) => item.name));
            setCatalog(symbolsPayload.symbols.map((item) => ({ name: item.name, description: item.description ?? '', category: item.category ?? 'other', path: item.path ?? '' })));
            symbolsLoadedRef.current = true;
          }
        }
        // Posições/ordens também chegam pelo canal ao vivo: uma demora aqui não conta como "desconectado".
        try {
        const positionResponse = await fetch(`${API}/api/mt5/positions`, { signal: AbortSignal.timeout(2500) });
        if (positionResponse.ok) {
          const positionPayload = (await positionResponse.json()) as { positions: Mt5Position[] };
          setPositions(positionPayload.positions ?? []);
        }
        const ordersResponse = await fetch(`${API}/api/mt5/orders`, { signal: AbortSignal.timeout(2500) });
        if (ordersResponse.ok) {
          const ordersPayload = (await ordersResponse.json()) as { orders: Mt5Order[] };
          setOrders(ordersPayload.orders ?? []);
        }
        } catch { /* o canal ao vivo cobre */ }
      } else {
        setPositions([]);
        setOrders([]);
        setAvailableSymbols([]);
        symbolsLoadedRef.current = false;
      }
      statusFailures.current = 0;
    } catch {
      // Uma resposta lenta não derruba a conta. Já ligado ao MT5: o gráfico continua (o conector se recupera
      // sozinho em ~1 min, mesmo se travar) e só cai para demonstração depois de 2 min sem resposta.
      statusFailures.current += 1;
      if (statusFailures.current >= 2) setLinkTrouble(true);
      if (statusFailures.current < (statusRef.current.connected ? 30 : 5)) return;
      setLinkTrouble(false);
      setBackendReachable(false);
      setStatus({ connected: false, message: 'Inicie o conector Python para detectar o MT5' });
      setPositions([]);
      setOrders([]);
      setAvailableSymbols([]);
      symbolsLoadedRef.current = false;
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
    const timer = window.setInterval(() => void refreshStatus(), 4000);
    return () => window.clearInterval(timer);
  }, [refreshStatus]);

  // Aquece o histórico do diário, semanal e mensal dos ativos na tela: o MT5 baixa em segundo plano e,
  // quando você troca para D1/W1/MN1, o gráfico abre na hora (antes a 1ª vez demorava e parecia cair).
  const warmed = useRef(new Set<string>());
  const chartSymbolsKey = Array.from(new Set(charts.map((c) => c.symbol))).join(',');
  useEffect(() => {
    if (!status.connected) return;
    let cancelled = false;
    const run = async () => {
      await new Promise((r) => window.setTimeout(r, 4000)); // deixa os gráficos da tela carregarem primeiro
      for (const symbol of chartSymbolsKey.split(',').filter(Boolean)) {
        for (const [tf, count] of [['D1', 1000], ['W1', 600], ['MN1', 300]] as const) {
          const key = `${accountKey}:${symbol}:${tf}`;
          if (cancelled || warmed.current.has(key)) continue;
          warmed.current.add(key);
          try { await fetch(`${API}/api/mt5/rates?symbol=${encodeURIComponent(symbol)}&timeframe=${tf}&count=${count}`, { signal: AbortSignal.timeout(20000) }); } catch { warmed.current.delete(key); }
          await new Promise((r) => window.setTimeout(r, 400));
        }
      }
    };
    void run();
    return () => { cancelled = true; };
  }, [status.connected, accountKey, chartSymbolsKey]);

  // Fuso do servidor da corretora: só para mostrar as horas no fuso escolhido (ex.: Nova York).
  useEffect(() => {
    if (!status.connected) return;
    const load = async () => {
      try {
        const response = await fetch(`${API}/api/mt5/server-time`, { signal: AbortSignal.timeout(4000) });
        if (response.ok) setServerOffset(((await response.json()) as { offset_seconds: number }).offset_seconds);
      } catch { /* mantém o último valor */ }
    };
    void load();
    const timer = window.setInterval(() => void load(), 5 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [status.connected]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      // Alt+1..9: troca de layout salvo.
      if (event.altKey && !event.ctrlKey && !event.metaKey && /^Digit[1-9]$/.test(event.code)) {
        event.preventDefault();
        wsShortcutRef.current(Number(event.code.slice(5)) - 1);
        return;
      }
      // Como no TradingView: com o gráfico na tela, começar a digitar abre a busca de ativo com o texto.
      const target = event.target as HTMLElement | null;
      const typing = target && (/INPUT|TEXTAREA|SELECT/.test(target.tagName) || target.isContentEditable);
      if (!typing && !event.ctrlKey && !event.metaKey && !event.altKey && /^[a-zA-Z0-9]$/.test(event.key)
        && viewRef.current === 'chart' && !document.querySelector('[role="dialog"], .cs-dialog, .settings-modal, .ss-modal, .cp')) {
        event.preventDefault();
        setSymbolSearchText(event.key.toUpperCase());
        setSymbolSearchFor('active');
      }
      if (event.key === 'Escape') {
        setSettingsOpen(false);
        setNotificationsOpen(false);
        setLayoutMenuOpen(false);
        setIndicatorsMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  const [layoutSync, setLayoutSync] = useState<LayoutSync>(() => loadSync());
  const toggleSync = (key: keyof LayoutSync) => setLayoutSync((current) => { const next = { ...current, [key]: !current[key] }; saveSync(next); return next; });
  const layoutSyncRef = useRef(layoutSync);
  layoutSyncRef.current = layoutSync;
  const updateChart = (id: string, patch: Partial<ChartConfig>) => {
    // Layout sincronizado (como no TV): ativo e/ou tempo gráfico mudam em todos os gráficos.
    const shared: Partial<ChartConfig> = {};
    const sync = layoutSyncRef.current;
    if (patch.symbol && sync.symbol) shared.symbol = patch.symbol;
    if (patch.timeframe && sync.timeframe) shared.timeframe = patch.timeframe;
    setCharts((current) => current.map((chart) => chart.id === id ? { ...chart, ...patch } : { ...chart, ...shared }));
  };

  const addChart = () => {
    setCharts((current) => {
      if (current.length >= 6) return current;
      const symbols = ['EURUSD', 'GBPUSD', 'XAUUSD', 'US100', 'BTCUSD', 'USDJPY'];
      const nextSymbol = symbols.find((symbol) => !current.some((chart) => chart.symbol === symbol)) ?? 'EURUSD';
      return [...current, { id: `chart-${Date.now()}`, symbol: nextSymbol, timeframe: 'M5' }];
    });
  };

  const applyLayout = (count: number) => {
    setCharts((current) => {
      const next = current.slice(0, count);
      const symbols = ['EURUSD', 'GBPUSD', 'USDJPY', 'XAUUSD', 'US100', 'US500', 'BTCUSD', 'ETHUSD'];
      while (next.length < count) {
        const symbol = symbols.find((candidate) => !next.some((chart) => chart.symbol === candidate)) ?? symbols[next.length % symbols.length];
        next.push({ id: `chart-${Date.now()}-${next.length}`, symbol, timeframe: 'M5' });
      }
      return next;
    });
    setMaximizedChartId(null);
    setLayoutMenuOpen(false);
  };

  const removeChart = (id: string) => {
    setCharts((current) => current.length <= 1 ? current : current.filter((chart) => chart.id !== id));
    setMaximizedChartId((current) => (current === id ? null : current));
  };

  const moveChart = (targetId: string) => {
    if (!draggedId || draggedId === targetId) return;
    setCharts((current) => {
      const next = [...current];
      const from = next.findIndex((item) => item.id === draggedId);
      const to = next.findIndex((item) => item.id === targetId);
      if (from < 0 || to < 0) return current;
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
    setDraggedId(null);
  };



  const visibleCharts = maximizedChartId ? charts.filter((chart) => chart.id === maximizedChartId) : charts;
  const gridColumns = maximizedChartId ? 1 : charts.length === 1 ? 1 : charts.length <= 4 ? 2 : 3;
  const gridRows = maximizedChartId ? 1 : Math.ceil(charts.length / gridColumns);
  // Tamanho de cada coluna/linha da grade (divisórias arrastáveis), guardado por layout e formato.
  const gridKey = `${activeWsId ?? 'base'}:${gridColumns}x${gridRows}`;
  const [gridSizes, setGridSizes] = useState<{ key: string; sizes: GridSizes }>(() => ({ key: gridKey, sizes: loadGridSizes(gridKey, gridColumns, gridRows) }));
  const sizes = gridSizes.key === gridKey ? gridSizes.sizes : loadGridSizes(gridKey, gridColumns, gridRows);
  useEffect(() => { if (gridSizes.key !== gridKey) setGridSizes({ key: gridKey, sizes: loadGridSizes(gridKey, gridColumns, gridRows) }); }, [gridKey, gridSizes.key, gridColumns, gridRows]);
  const [gridEl, setGridEl] = useState<HTMLDivElement | null>(null);
  const chartGridStyle = {
    gridTemplateColumns: gridTemplate(sizes.cols),
    gridTemplateRows: gridTemplate(sizes.rows),
  };

  // A barra da esquerda nunca passa por baixo da direita (que cresce com os números da conta), vira
  // só ícones quando não cabe numa linha, e o gráfico começa logo abaixo das barras (nunca coberto).
  const toprightRef = useRef<HTMLDivElement>(null);
  const topbarRef = useRef<HTMLElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const [toprightW, setToprightW] = useState(420);
  const [barsH, setBarsH] = useState(64);
  const [topH, setTopH] = useState(64);
  const [topCompact, setTopCompact] = useState(false);
  const fullTopW = useRef(0);
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const root = mainRef.current; const tb = topbarRef.current; const tr = toprightRef.current;
      if (!root || !tb || !tr) return;
      const top = root.getBoundingClientRect().top;
      const trRect = tr.getBoundingClientRect();
      setToprightW(Math.round(trRect.width));
      const bars = Math.round(Math.max(tb.getBoundingClientRect().bottom, trRect.bottom) - top) + 8;
      setBarsH(bars);
      const strip = stripRef.current;
      setTopH(strip ? Math.round(strip.getBoundingClientRect().bottom - top) + 8 : bars);
      const available = root.clientWidth - trRect.width - 64;
      if (!tb.classList.contains('compact')) {
        if (tb.offsetHeight > 56) {
          // Largura que ela precisaria numa linha só (para voltar ao normal quando houver espaço).
          fullTopW.current = Array.from(tb.children).reduce((sum, el) => sum + (el as HTMLElement).offsetWidth + 4, 12);
          setTopCompact(true);
        }
      } else if (fullTopW.current > 0 && available >= fullTopW.current) setTopCompact(false);
    };
    const ro = new ResizeObserver(() => measure());
    [mainRef.current, topbarRef.current, toprightRef.current, stripRef.current].forEach((el) => { if (el) ro.observe(el); });
    measure();
    return () => ro.disconnect();
  }, [multi, accountsView, topCompact]);

  const resetWorkspace = () => {
    setCharts(initialCharts);
    setMaximizedChartId(null);
    setTool('cursor');
    setIndicators({ sma20: false, sma50: false });
    setSettingsOpen(false);
    setLayoutMenuOpen(false);
  };

  const allProfit = allPositions.reduce((sum, position) => sum + position.profit, 0);
  // Nova cara: barra de status com cada conta (bolinha e tempo de resposta) e o plano do dia.
  const statusLinks = multi
    ? accounts.map((a) => ({ id: a.id, name: a.name, color: a.color, ok: a.main ? status.connected : Boolean(extraData[a.id]?.status?.connected), ms: a.main ? mainLatency : extraData[a.id]?.latency ?? null, chartOnly: chartOnlyIds.includes(a.id) }))
    : status.connected ? [{ id: 'main', name: shortAccountName(status.company ?? 'MT5', status.company), color: '#3fd3a4', ok: true, ms: mainLatency, chartOnly: false }] : [];
  const planText = (() => {
    const a = dayPlan.list?.find((x) => x.status === 'active' && x.plan) ?? null;
    if (!a?.plan) return dayPlan.list?.some((x) => x.status === 'locked') ? 'Plano do dia: conta travada' : null;
    const net = a.net ?? 0;
    return `Plano do dia${dayPlan.list && dayPlan.list.length > 1 ? ` (${a.name})` : ''}: ${net >= 0 ? '+' : '−'}US$ ${Math.abs(net).toFixed(0)} de −US$ ${a.plan.loss.toFixed(0)}`;
  })();
  // Nova cara: 0 a 0, parcial e fechar em cada linha da tabela de posições (na conta dona da posição).
  const posAction = async (p: Mt5Position & { acct: Account | null }, what: 'BE' | 'PARTIAL' | 'CLOSE') => {
    if (what === 'CLOSE' && !window.confirm(`Fechar ${p.symbol} ${p.volume} lote${p.acct ? ` na ${p.acct.name}` : ''}?`)) return;
    const api = p.acct?.api ?? MAIN_API;
    const [path, body] = what === 'PARTIAL' ? ['/api/bridge/action', { symbol: p.symbol, action: 'PARTIAL' }]
      : ['/api/bridge/ticket', what === 'BE' ? { symbol: p.symbol, action: 'MODIFY_POSITION', ticket: p.ticket, sl: p.price_open } : { symbol: p.symbol, action: 'CLOSE_POSITION', ticket: p.ticket }];
    try {
      const r = await fetch(`${api}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(12000) });
      const d = await r.json().catch(() => ({})) as { ok?: boolean; message?: string; detail?: unknown };
      if (!r.ok || d.ok === false) pushToast('alert', `${p.acct?.name ?? 'MT5'}: ${typeof d.detail === 'string' ? d.detail : d.message || 'pedido recusado'}`);
    } catch { pushToast('alert', 'Não foi possível falar com o conector.'); }
    void refreshStatus();
  };
  const closeMenus = () => { setLayoutMenuOpen(false); setIndicatorsMenuOpen(false); setNotificationsOpen(false); };

  return (
    <main className={`apex-b foco ${view !== 'chart' ? 'view-dashboard' : ''} ${showWatchlist && view === 'chart' ? 'with-watchlist' : ''} ${toolbarCollapsed ? 'tools-collapsed' : ''} ${boletaOpen ? (boletaMin ? 'with-boleta boleta-min' : 'with-boleta') : ''}`}
      ref={mainRef} style={{ '--boleta-w': `${boletaWidth}px`, '--tr-w': `${toprightW}px`, '--bars-h': `${barsH}px`, '--top-h': `${topH}px` } as CSSProperties}>
      <div className={`b-stage ${panelOpen ? 'with-panel' : ''}`}>
        <div ref={setGridEl} className={`chart-grid ${visibleCharts.length === 1 ? 'single' : ''}`} style={chartGridStyle}>
          {(gridColumns > 1 || gridRows > 1) && <GridSplitters grid={gridEl} sizes={sizes} storageKey={gridKey} onSizes={(next) => setGridSizes({ key: gridKey, sizes: next })} />}
          {visibleCharts.map((chart) => (
            <div
              key={chart.id}
              className={`chart-slot ${draggedId === chart.id ? 'dragging' : ''}`}
              style={multi ? { '--acct': accountOf(chart)?.color } as CSSProperties : undefined}
              onDragStart={() => setDraggedId(chart.id)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={() => moveChart(chart.id)}
              onDragEnd={() => setDraggedId(null)}
            >
              {(() => { const acct = accountOf(chart); const ctx = ctxFor(acct); return (
              <MarketChart
                key={`${chart.id}-${accountKey}-${acct?.id ?? 'main'}-${ctx.api}`}
                apiBase={ctx.api}
                account={accountTag(acct)}
                accounts={chartSource ? [] : accountTags}
                onAccountChange={(accountId) => setCharts((current) => current.map((c) => (c.id === chart.id ? { ...c, account: accountId } : c)))}
                id={chart.id}
                symbol={chart.symbol}
                timeframe={chart.timeframe}
                tool={tool}
                connected={ctx.connected}
                indicators={indicators}
                onSymbolChange={(symbol) => updateChart(chart.id, { symbol })}
                onTimeframeChange={(timeframe) => updateChart(chart.id, { timeframe })}
                onRemove={removeChart}
                availableSymbols={availableSymbols}
                maximized={maximizedChartId === chart.id}
                onMaximize={(id) => setMaximizedChartId((current) => current === id ? null : id)}
                settings={settingsPreview ?? chartSettings}
                positions={ctx.positions}
                orders={ctx.orders}
                onOpenSettings={() => { closeMenus(); setChartSettingsOpen(true); }}
                onToolDone={toolDone}
                active={charts.length > 1 && chart.id === activeChart?.id}
                canClose={charts.length > 1}
                onActivate={setActiveChartId}
                onTradeDone={() => void refreshStatus()}
                onOpenSymbolSearch={(chartId) => { closeMenus(); setActiveChartId(chartId); setSymbolSearchFor(chartId); }}
                onTimezoneChange={(timezone) => setChartSettings((current) => { const next = { ...current, symbol: { ...current.symbol, timezone } }; saveChartSettings(next); return next; })}
                onScalesChange={changeScales}
                focused={chart.id === activeChart?.id}
                drawingOptions={drawingOptions}
                serverOffset={ctx.offset}
                history={ctx.history}
                studies={studies}
                sessionsCfg={sessionsCfg}
                syncCrosshair={layoutSync.crosshair && charts.length > 1}
                syncTime={layoutSync.time && charts.length > 1}
                tradingBlocked={ctx.blockedHere}
                news={newsEvents}
                alerts={alerts.filter((a) => a.symbol === chart.symbol)}
                onAlertCreate={(symbol, price, current) => { setAlerts((list) => [...list, makeAlert(symbol, price, current)]); desktopNotify('Alerta criado', `${symbol} em ${price}`); }}
                onAlertMove={(id, price, current) => setAlerts((list) => list.map((a) => (a.id === id ? { ...a, price, direction: current !== null && current > price ? 'down' : 'up' } : a)))}
                onAlertRemove={(id) => setAlerts((list) => list.filter((a) => a.id !== id))}
                onTradeAt={(symbol, kind, side, price) => { setBoletaSymbol(symbol); setBoletaPrefill({ kind, side, entry: price, nonce: Date.now() }); setBoletaOpen(true); setBoletaMin(false); }}
              />); })()}
            </div>
          ))}
        </div>
      </div>

      {view === 'calendar' && <Suspense fallback={null}><EconomicCalendar connected={status.connected} timezone={chartSettings.symbol.timezone}
        myCurrencies={Array.from(new Set(charts.flatMap((c) => { const s = c.symbol.toUpperCase().replace(/[^A-Z]/g, ''); return s.startsWith('XAU') || s.startsWith('XAG') ? ['USD'] : /^(US30|NAS|US100|SPX|US500|USTEC)/.test(s) ? ['USD'] : [s.slice(0, 3), s.slice(3, 6)]; }).filter((c) => c.length === 3)))}
        alertOn={studies.newsSound} onAlert={() => toggleStudy('newsSound')} onChart={studies.news} onToggleChart={() => toggleStudy('news')} /></Suspense>}
      {multi && extraAccounts.map((a) => { const d = extraData[a.id]; return <AccountWatch key={a.id} accountId={a.id} api={a.api} connected={Boolean(d?.status?.connected)}
        positions={d?.positions ?? []} orders={d?.orders ?? []} serverOffset={d?.serverOffset ?? serverOffset}
        configVersion={watchVersion[a.id]?.config ?? 0} unblockVersion={watchVersion[a.id]?.unblock ?? 0} onState={onWatchState}
        onAlert={(title, text) => { playAlertSound(); desktopNotify(title, text); pushToast('alert', `${a.name}: ${text}`); }} />; })}
      {view === 'dashboard' && <Suspense fallback={null}><Dashboard key={dashAccount?.id ?? 'main'} propSlot={propNodeFor(dashAccount, 'full')} connected={dashCtx.connected}
        accountId={dashAccount && !dashAccount.main ? (extraData[dashAccount.id]?.status?.masked_login ?? dashAccount.id) : (status.masked_login ?? 'conta')} serverOffset={dashCtx.offset}
        apiBase={dashCtx.api} accounts={accountTags} accountSel={dashAccount?.id} onAccountSel={setDashAccountId}
        timezone={chartSettings.symbol.timezone} onOpenSymbol={(symbol) => { if (activeChart) updateChart(activeChart.id, { symbol }); setView('chart'); }} /></Suspense>}

      {multi && accountsView === 'strip' && <div ref={stripRef} className="acc-strip-wrap"><AccountsStrip items={accountItems} /></div>}
      <header ref={topbarRef} className={`b-glass b-topbar ${topCompact ? 'compact' : ''}`}>
        <ApexLogo />
        {nova && view === 'chart' && activeChart && <>
          <TopSymbol api={chartCtx.api} symbol={activeChart.symbol} connected={chartCtx.connected} onSearch={() => { closeMenus(); setSymbolSearchText(''); setSymbolSearchFor('active'); }} />
          <TopTimeframes value={activeChart.timeframe} chartId={activeChart.id} onChange={(tf) => updateChart(activeChart.id, { timeframe: tf })} />
        </>}
        {look === 'limpo' && !nova && <WorkspaceTabs list={wsList} activeId={activeWsId} onSwitch={switchWorkspace} onNew={() => { saveAsWorkspace(); setLayoutMenuOpen(true); }} />}
        <span className="b-divider" />
        <div className="b-views" role="tablist" aria-label="Tela">
          <button role="tab" aria-selected={view === 'chart'} title="Gráfico" className={view === 'chart' ? 'active' : ''} onClick={() => setView('chart')}><CandlestickChart size={14} /> Gráfico</button>
          <button role="tab" aria-selected={view === 'dashboard'} title="Dashboard" className={view === 'dashboard' ? 'active' : ''} onClick={() => { closeMenus(); setView('dashboard'); }}><BarChart3 size={14} /> Dashboard</button>
          <button role="tab" aria-selected={view === 'calendar'} title="Notícias" className={view === 'calendar' ? 'active' : ''} onClick={() => { closeMenus(); setView('calendar'); }}><CalendarDays size={14} /> Notícias</button>
        </div>
        <span className="b-divider" />
        <button className={`b-btn ${showWatchlist ? 'active' : ''}`} onClick={() => { closeMenus(); setShowWatchlist((value) => !value); }} title="Lista de ativos (Ctrl K)"><List size={15} /><span className="b-lbl"> Ativos</span></button>
        <div className="b-menu-wrap">
          <button className={`b-btn ${layoutMenuOpen ? 'active' : ''}`} onClick={() => { const next = !layoutMenuOpen; closeMenus(); setLayoutMenuOpen(next); }} aria-expanded={layoutMenuOpen} title="Layouts salvos (Alt+1…9) e divisão da tela"><LayoutGrid size={15} /><span className="b-lbl"> {activeWs ? activeWs.name : 'Layout'} </span><b>{charts.length}</b><ChevronDown size={12} /></button>
          {layoutMenuOpen && <div className="b-glass b-menu ws-menu">
            <div className="b-menu-title">LAYOUTS SALVOS</div>
            {wsList.map((w, i) => (
              <div key={w.id} className={`ws-row ${w.id === activeWsId ? 'selected' : ''}`}>
                {wsEdit?.id === w.id ? <input className="ws-name" autoFocus value={wsEdit.name} maxLength={30} aria-label="Nome do layout"
                  onChange={(e) => setWsEdit({ id: w.id, name: e.target.value })} onBlur={() => renameWorkspace(w.id, wsEdit.name)}
                  onKeyDown={(e) => { if (e.key === 'Enter') renameWorkspace(w.id, wsEdit.name); if (e.key === 'Escape') { e.stopPropagation(); setWsEdit(null); } }} />
                  : <button className="ws-open" onClick={() => switchWorkspace(w.id)}>
                    <span className={`layout-preview layout-preview-${Math.min(6, w.charts.length) === 3 ? 4 : Math.min(6, w.charts.length) === 5 ? 6 : Math.min(6, w.charts.length)}`} aria-hidden="true">{w.charts.map((c) => <i key={c.id} />)}</span>
                    <b>{w.name}</b>{i < 9 && <kbd>Alt+{i + 1}</kbd>}</button>}
                <button className="b-icon" title="Renomear" aria-label={`Renomear ${w.name}`} onClick={() => setWsEdit({ id: w.id, name: w.name })}><Pencil size={14} /></button>
                <button className="b-icon" title="Duplicar" aria-label={`Duplicar ${w.name}`} onClick={() => duplicateWorkspace(w.id)}><Copy size={14} /></button>
                <button className="b-icon" title="Apagar" aria-label={`Apagar ${w.name}`} disabled={wsList.length <= 1} onClick={() => { if (window.confirm(`Apagar o layout "${w.name}"?`)) removeWorkspace(w.id); }}><Trash2 size={14} /></button>
              </div>
            ))}
            <button className="ws-save" onClick={saveAsWorkspace}><Plus size={13} /> Salvar a tela atual como layout</button>
            <div className="b-menu-title">DIVISÃO DA TELA</div>
            {[1, 2, 4, 6].map((count) => (
              <button key={count} className={charts.length === count ? 'selected' : ''} onClick={() => applyLayout(count)}>
                <span className={`layout-preview layout-preview-${count}`} aria-hidden="true">{Array.from({ length: count }, (_, index) => <i key={index} />)}</span>
                {count === 1 ? 'Um gráfico' : count === 2 ? 'Dois gráficos' : count === 4 ? 'Quatro gráficos' : 'Seis gráficos'}
              </button>
            ))}
            {maximizedChartId && <button onClick={() => { setMaximizedChartId(null); setLayoutMenuOpen(false); }}>Restaurar layout</button>}
            <button onClick={() => { addChart(); setLayoutMenuOpen(false); }} disabled={charts.length >= 6 || Boolean(maximizedChartId)}><Plus size={13} /> Novo painel</button>
            <div className="b-menu-title">SINCRONIZAR NO LAYOUT</div>
            {([['symbol', 'Ativo'], ['timeframe', 'Tempo gráfico'], ['crosshair', 'Cruz (mira)'], ['time', 'Horário (rolagem e zoom)']] as [keyof LayoutSync, string][]).map(([key, label]) => (
              <button key={key} className={`sync-row ${layoutSync[key] ? 'selected' : ''}`} onClick={() => toggleSync(key)}>{label}<span className={`sync-switch ${layoutSync[key] ? 'on' : ''}`} aria-hidden="true" /></button>
            ))}
          </div>}
        </div>
        <div className="b-menu-wrap">
          <button className={`b-btn ${indicatorsMenuOpen ? 'active' : ''}`} onClick={() => { const next = !indicatorsMenuOpen; closeMenus(); setIndicatorsMenuOpen(next); }} aria-expanded={indicatorsMenuOpen} title="Estudos (killzones, PDH/PDL, FVG, notícias, médias)"><SlidersHorizontal size={15} /><span className="b-lbl"> Estudos</span><ChevronDown size={12} /></button>
          {indicatorsMenuOpen && <div className="b-glass b-menu">
            <div className="b-menu-title">NO GRÁFICO</div>
            <button className={studies.news ? 'selected' : ''} onClick={() => toggleStudy('news')}>Notícias de alto impacto <small>{studies.news ? 'LIGADO' : 'DESLIGADO'}</small></button>
            <button className={studies.newsSound ? 'selected' : ''} onClick={() => toggleStudy('newsSound')}>Aviso 5 min antes da notícia <small>{studies.newsSound ? 'LIGADO' : 'DESLIGADO'}</small></button>
            <div className="b-menu-title">KIT ICT</div>
            <button className={studies.sessions ? 'selected' : ''} onClick={() => toggleStudy('sessions')}>KZ WYLLAN FX — killzones em degraus <small>{studies.sessions ? 'LIGADO' : 'DESLIGADO'}</small></button>
            <button onClick={() => { closeMenus(); setSessionsOpen(true); }}>⚙ Configurar KZ WYLLAN FX (sessões, meia-noite, marca-d'água)…</button>
            <button className={studies.levels ? 'selected' : ''} onClick={() => toggleStudy('levels')}>PDH/PDL, PWH/PWL e meia-noite NY <small>{studies.levels ? 'LIGADO' : 'DESLIGADO'}</small></button>
            <button className={studies.fvg ? 'selected' : ''} onClick={() => toggleStudy('fvg')}>FVG automático (não preenchidos) <small>{studies.fvg ? 'LIGADO' : 'DESLIGADO'}</small></button>
            <div className="b-menu-title">TEMPOS MAIORES</div>
            <button className={studies.htf ? 'selected' : ''} onClick={() => toggleStudy('htf')}>Velas de tempo maior ao lado (HTF) <small>{studies.htf ? 'LIGADO' : 'DESLIGADO'}</small></button>
            <button onClick={() => { closeMenus(); setHtfOpen(true); }}>⚙ Configurar velas HTF (períodos, quantidade, cores…)…</button>
            <div className="b-menu-title">MÉDIAS MÓVEIS</div>
            <button className={indicators.sma20 ? 'selected' : ''} onClick={() => setIndicators((value) => ({ ...value, sma20: !value.sma20 }))}><i className="sma-dot sma20" /> SMA 20 <small>{indicators.sma20 ? 'ATIVA' : 'DESLIGADA'}</small></button>
            <button className={indicators.sma50 ? 'selected' : ''} onClick={() => setIndicators((value) => ({ ...value, sma50: !value.sma50 }))}><i className="sma-dot sma50" /> SMA 50 <small>{indicators.sma50 ? 'ATIVA' : 'DESLIGADA'}</small></button>
          </div>}
        </div>
        <button className="b-btn b-cmdk" onClick={() => { closeMenus(); setPaletteOpen(true); }} title="Comandos e ativos (Ctrl+K)" aria-label="Comandos (Ctrl+K)"><Search size={15} /><kbd>Ctrl K</kbd></button>
      </header>

      <div className="b-glass b-topright" ref={toprightRef}>
        {status.connected && (nova
          ? <ExecCard items={execItems} onManage={() => { closeMenus(); setBoletaOpen(true); setBoletaMin(false); }} />
          : <AccountBar live={liveAccount} multi={multi ? accountItems : undefined} view={accountsView} onView={setAccountsView}
            chartOnly={chartOnlyIds.includes(mainKey)} onChartOnly={(on) => setChartOnly(mainKey, on)} />)}
        {linkTrouble && status.connected && <span className="v2-reconnect" role="status" title="O MT5 está demorando para responder (ex.: carregando um ativo novo). O Apex se reconecta sozinho."><i />Reconectando…</span>}
        <AccountSwitcher status={status} backendReachable={backendReachable} hideName={multi && chartOnlyIds.includes(mainKey)} compact={topClean} onSwitched={() => { symbolsLoadedRef.current = false; setAccountKey((value) => value + 1); void refreshStatus(); }} />
        {multi && !topClean && <button className="v2-route" onClick={() => { closeMenus(); setBoletaOpen(true); setBoletaMin(false); }}
          title="De onde vem o preço (gráfico ativo) e para onde vão as ordens (contas marcadas na boleta). Clique para mudar na boleta.">
          <i style={{ background: activeChartAccount?.color }} /><span>Gráfico <b>{activeChartAccount?.name ?? 'MT5'}</b></span>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          {execAccounts.filter((a) => execIds.includes(a.id)).slice(0, 3).map((a) => <span key={a.id} className="v2-route-acc"><i style={{ background: a.color }} /><b>{a.name}</b></span>)}
        </button>}
        {dayPlan.available && dayPlan.list && <DayPlanChip list={dayPlan.list} onOpen={() => { closeMenus(); setDayFirst(false); setDayOpen(true); }} />}
        {REMOTE && <span className="b-remote" title="Apex aberto no navegador, pelo Apex do PC. Ordens só no PC.">Online · só análise</span>}
        {!REMOTE && dayPlan.available && <button className="dp-zerobtn" onClick={() => { closeMenus(); setZeroOpen(true); }} title="Fechar todas as posições e cancelar as pendentes de todas as contas">Zerar tudo</button>}
        <BrainButton trades={history} login={status.masked_login} />
        <GuardChip trades={boletaCtx.history} serverOffset={boletaCtx.offset} onOpen={() => { closeMenus(); openSettings('guarda'); }} />
        <ThemeMenu themes={allThemes} activeId={activeThemeId} onApply={applyTemplate} onSave={saveTemplate}
          onRename={(id, name) => { const next = userThemes.map((t) => (t.id === id ? { ...t, name: name.trim() || t.name } : t)); setUserThemes(next); saveUserThemes(next); }}
          onDuplicate={(t) => { const copy = { ...t, id: `tpl-${Date.now().toString(36)}`, name: `${t.name} (cópia)`, builtIn: false, hint: undefined }; const next = [...userThemes, copy]; setUserThemes(next); saveUserThemes(next); }}
          onDelete={(id) => { const next = userThemes.filter((t) => t.id !== id); setUserThemes(next); saveUserThemes(next); }} />
        {!REMOTE && <button className={`b-boleta ${boletaOpen ? 'active' : ''}`} onClick={() => { closeMenus(); setBoletaOpen((value) => !value); }} aria-expanded={boletaOpen}>Boleta</button>}
        <MediaControls />
        {!topClean && <div className="b-menu-wrap">
          <button className="b-icon" aria-label="Notificações" onClick={() => { const next = !notificationsOpen; closeMenus(); setNotificationsOpen(next); }}><Bell size={16} /></button>
          {notificationsOpen && <div className="b-glass b-menu right"><strong>Notificações</strong><p>{status.connected ? 'Conexão com o MetaTrader 5 detectada.' : 'O Apex está em modo demonstrativo. Inicie o conector para receber dados da corretora.'}</p><button onClick={() => { setActiveTab('connection'); setPanelOpen(true); setNotificationsOpen(false); }}>Ver conexão</button></div>}
        </div>}
        <button className="b-icon" aria-label={theme === 'dark' ? 'Tema claro' : 'Tema escuro'} title={theme === 'dark' ? 'Tema claro' : 'Tema escuro'} onClick={() => switchTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}</button>
        <button className="b-icon" aria-label="Configurações" onClick={() => { closeMenus(); openSettings('geral'); }}><Settings2 size={16} /></button>
      </div>


      <DrawingToolbar
        tool={tool}
        onTool={(next) => { closeMenus(); setTool(next); }}
        magnet={drawingOptions.magnet}
        lockAll={drawingOptions.lockAll}
        hideAll={drawingOptions.hideAll}
        onToggle={(key) => setDrawingOptions((current) => ({ ...current, [key]: !current[key] }))}
        onClearAll={() => setDrawingOptions((current) => ({ ...current, clearToken: current.clearToken + 1 }))}
        favorites={favorites}
        onFavorite={(item) => setFavorites((current) => current.includes(item) ? current.filter((value) => value !== item) : [...current, item])}
        collapsed={toolbarCollapsed}
        onCollapse={setToolbarCollapsed}
      />
      <FavoritesBar favorites={favorites} tool={tool} onTool={(next) => { closeMenus(); setTool(next); }} />

      {showWatchlist && <Watchlist connected={status.connected} catalog={catalog} activeSymbol={activeChart?.symbol} accountKey={accountKey}
        list={watchList} onList={setWatchList} onAdd={() => { closeMenus(); setSymbolSearchFor('watchlist'); }}
        onPick={(symbol) => { if (activeChart) updateChart(activeChart.id, { symbol }); }} grouped={nova} />}

      {boletaOpen && !boletaMin && <div className="boleta-resize" onPointerDown={startBoletaResize} onDoubleClick={() => setBoletaWidth(340)}
        title="Arraste para ajustar a largura (duplo clique: padrão)" role="separator" aria-orientation="vertical" aria-label="Ajustar largura da boleta" />}
      {boletaOpen && <Boleta2
        mini={boletaMin}
        onExpand={() => setBoletaMin(false)}
        prefill={boletaPrefill}
        symbol={boletaSymbol}
        chartApi={chartCtx.api}
        chartName={multi ? activeChartAccount?.name : undefined}
        connected={chartCtx.connected}
        accounts={execAccounts}
        execIds={execIds}
        onExecIds={setExecIds}
        dayPlans={dayPlan.list}
        guardTrades={execCtx.history}
        serverOffset={execCtx.offset}
        onMinimize={() => setBoletaMin(true)}
        onClose={() => setBoletaOpen(false)}
        onExecuted={() => void refreshStatus()}
      />}

      {panelOpen ? (
        <section className="b-glass b-panel" aria-label="Painel">
          <div className="b-panel-tabs">
            <button className={activeTab === 'positions' ? 'active' : ''} onClick={() => setActiveTab('positions')}><Wallet size={13} /> Posições <span>{allPositions.length}</span></button>
            <button className={activeTab === 'orders' ? 'active' : ''} onClick={() => setActiveTab('orders')}><ArrowDownUp size={13} /> Ordens <span>{allOrders.length}</span></button>
            <button className={activeTab === 'history' ? 'active' : ''} onClick={() => setActiveTab('history')}><History size={13} /> Histórico <span>{history.length}</span></button>
            <button className={activeTab === 'ea' ? 'active' : ''} onClick={() => setActiveTab('ea')}><Command size={13} /> EAs</button>
            <button className={activeTab === 'connection' ? 'active' : ''} onClick={() => setActiveTab('connection')}><Database size={13} /> Conexão</button>
            <button className={activeTab === 'help' ? 'active' : ''} onClick={() => setActiveTab('help')}><CircleHelp size={13} /> Ajuda</button>
            <span className="b-spacer" />
            {allPositions.length > 0 && <span className="b-total">Total <b className={allProfit >= 0 ? 'pos' : 'neg'}>{allProfit >= 0 ? '+' : ''}{allProfit.toFixed(2)}</b></span>}
            <span className="b-pill" title="As ordens saem direto pelo Apex no MT5 (sem EA)"><ShieldCheck size={12} /> Direto no MT5</span>
            <button className="b-icon" aria-label="Recolher painel" onClick={() => setPanelOpen(false)}><ChevronDown size={16} /></button>
          </div>
          <div className="b-panel-body">
            {activeTab === 'positions' && (allPositions.length > 0 ? (
              <div className="b-table">
                <div className={`b-row head ${multi ? 'with-acct' : ''} ${nova ? 'with-acts' : ''}`}>{multi && <span>CONTA</span>}<span>ATIVO</span><span>LADO</span><span>LOTE</span><span>ENTRADA</span><span>ATUAL</span><span>SL</span><span>TP</span><span>RESULTADO</span>{nova && <span />}</div>
                {allPositions.map((position) => <div className={`b-row ${multi ? 'with-acct' : ''} ${nova ? 'with-acts' : ''}`} key={`${position.acct?.id ?? ''}${position.ticket}`}>{position.acct && <span className="b-acct" style={{ color: position.acct.color, '--c': position.acct.color } as CSSProperties}>{position.acct.name}</span>}<strong>{position.symbol}</strong><span className={`nv-side ${position.type === 'BUY' ? 'pos buy' : 'neg sell'}`}>{position.type === 'BUY' ? 'COMPRA' : 'VENDA'}</span><span>{position.volume}</span><span>{position.price_open}</span><span>{position.price_current}</span><span className="nv-sl">{position.sl || '—'}</span><span className="nv-tp">{position.tp || '—'}</span><strong className={position.profit >= 0 ? 'pos' : 'neg'}>{position.profit >= 0 ? '+' : ''}{position.profit.toFixed(2)}{nova && (() => {
                    // Resultado em R: quanto o preço andou em relação à distância do stop (sem stop ou no 0 a 0, não mostra).
                    const risk = Math.abs(position.price_open - position.sl);
                    if (!position.sl || risk <= 0) return null;
                    const r = (position.type === 'BUY' ? position.price_current - position.price_open : position.price_open - position.price_current) / risk;
                    return <small className="nv-r"> · {r >= 0 ? '+' : '−'}{Math.abs(r).toFixed(1).replace('.', ',')}R</small>;
                  })()}</strong>
                  {nova && <span className="nv-acts">
                    <button onClick={() => void posAction(position, 'BE')} title="Stop no preço de entrada">0 a 0</button>
                    <button onClick={() => void posAction(position, 'PARTIAL')} title="Fecha 50% das posições deste ativo nesta conta">Parcial</button>
                    <button className="x" onClick={() => void posAction(position, 'CLOSE')} title="Fechar esta posição" aria-label={`Fechar ${position.symbol}`}><X size={13} /></button>
                  </span>}</div>)}
              </div>
            ) : <div className="b-empty"><Wallet size={16} />{status.connected ? 'Nenhuma posição aberta nesta conta.' : 'MT5 offline: posições indisponíveis.'}</div>)}
            {activeTab === 'orders' && (allOrders.length > 0 ? (
              <div className="b-table">
                <div className={`b-row head ${multi ? 'with-acct' : ''}`}>{multi && <span>CONTA</span>}<span>ATIVO</span><span>TICKET</span><span>LOTE</span><span>PREÇO</span><span>SL</span><span>TP</span><span /><span /></div>
                {allOrders.map((order) => <div className={`b-row ${multi ? 'with-acct' : ''}`} key={`${order.acct?.id ?? ''}${order.ticket}`}>{order.acct && <span className="b-acct" style={{ color: order.acct.color }}>{order.acct.name}</span>}<strong>{order.symbol}</strong><span>{order.ticket}</span><span>{order.volume_current}</span><span>{order.price_open}</span><span>{order.sl || '—'}</span><span>{order.tp || '—'}</span><span /><span /></div>)}
              </div>
            ) : <div className="b-empty"><ArrowDownUp size={16} />{status.connected ? 'Nenhuma ordem pendente nesta conta.' : 'MT5 offline: ordens indisponíveis.'}</div>)}
            {activeTab === 'history' && <HistoryPanel trades={history} loading={historyLoading} connected={status.connected} days={historyDays}
              onDays={(days) => { setHistoryDays(days); try { localStorage.setItem('apex:history-days', String(days)); } catch { /* sem armazenamento */ } }}
              serverOffset={serverOffset} timezone={chartSettings.symbol.timezone}
              onOpenSymbol={(symbol) => { if (activeChart) updateChart(activeChart.id, { symbol }); }} />}
            {activeTab === 'ea' && <div className="b-text"><strong>EAs no MetaTrader 5</strong><span>O Apex 2.0 envia as ordens direto ao MT5, sem EA. A BoletaRisco continua funcionando se você quiser usá-la (desligue as ordens diretas em Configurações › Boleta).</span></div>}
            {activeTab === 'connection' && <div className="b-text"><strong>{status.connected ? 'MetaTrader 5 conectado' : 'MetaTrader 5 não conectado'}</strong><span>{status.connected ? `${status.company ?? 'Corretora'} · ${status.server ?? 'Servidor não identificado'} · Conta ${status.masked_login ?? 'conectada'} · ${status.trade_mode ?? ''}` : 'Conector local não detectado. Dados demonstrativos em uso.'}</span></div>}
            {activeTab === 'help' && <div className="b-text"><strong>Como usar</strong><span><b>Desenhos</b> (barra da esquerda): escolha a ferramenta e clique dois pontos ou clique e arraste. Clique num desenho para selecionar e arrastar; <b>Delete</b> apaga, <b>Ctrl+Z / Ctrl+Y</b> desfaz e refaz, botão direito abre cor, espessura e estilo. <b>Esc</b> cancela. <b>Boleta</b> no canto superior direito envia direto ao MT5 (uma ou várias contas). <b>Ctrl K</b> troca o ativo. <b>Alt+R</b> restaura o gráfico e <b>Alt+I</b> inverte a escala; botão direito sobre a escala de preço abre Auto, Inverter e os modos da escala.</span></div>}
          </div>
        </section>
      ) : (
        <button className="b-glass b-dock" onClick={() => setPanelOpen(true)}>
          <span><b>{allPositions.length}</b> {allPositions.length === 1 ? 'posição' : 'posições'}</span>
          {allPositions.slice(0, 3).map((position) => <span key={`${position.acct?.id ?? ''}${position.ticket}`}>{position.acct && <i className="dock-acct" style={{ background: position.acct.color }} title={position.acct.name} />}{position.symbol} <b className={position.profit >= 0 ? 'pos' : 'neg'}>{position.profit >= 0 ? '+' : ''}{position.profit.toFixed(2)}</b></span>)}
          {allPositions.length > 0 && <span>Total <b className={allProfit >= 0 ? 'pos' : 'neg'}>{allProfit >= 0 ? '+' : ''}{allProfit.toFixed(2)}</b></span>}
          <span>{allOrdersCount} pendentes</span>
          <span className="b-dock-open">Abrir painel <ChevronUp size={13} /></span>
        </button>
      )}

      {htfOpen && <HtfDialog onClose={() => setHtfOpen(false)} />}
      {sessionsOpen && <SessionsDialog value={sessionsCfg} onChange={(value) => { setSessionsCfg(value); saveSessions(value); }} onClose={() => setSessionsOpen(false)} />}
      {toasts.length > 0 && <div className="alert-toasts" role="status">
        {toasts.map((t) => <div key={t.id} className={`alert-toast ${t.kind}`}><Bell size={15} /><span>{t.text}</span><button aria-label="Fechar" onClick={() => setToasts((list) => list.filter((x) => x.id !== t.id))}><X size={14} /></button></div>)}
      </div>}
      {status.connected && status.algo_trading === false && <div className="algo-warn" role="alert">
        <strong>Algo Trading desligado no MT5</strong>
        <span>O Apex não consegue enviar ordens. No MT5 aperte <b>Ctrl+E</b> (ou o botão Algo Trading no topo). Para não desligar mais ao trocar de conta: Ferramentas › Opções › Expert Advisors › desmarque <i>“Desabilitar negociação algorítmica quando a conta for alterada”</i>.</span>
      </div>}
      <span className="b-version">{status.connected ? 'Dados da corretora' : 'Dados de demonstração'} · Apex v{APP_VERSION}</span>

      {paletteOpen && <CommandPalette onClose={() => setPaletteOpen(false)}
        symbols={availableSymbols.length ? availableSymbols : catalog.map((c) => c.name)}
        onSymbol={(symbol) => { setView('chart'); if (activeChart) updateChart(activeChart.id, { symbol }); }}
        commands={((): PaletteCommand[] => {
          const list: PaletteCommand[] = wsList.map((w, i) => ({ id: `ws-${w.id}`, group: 'Layouts', label: w.name, hint: i < 9 ? `Alt+${i + 1}` : undefined, keywords: 'layout tela', run: () => switchWorkspace(w.id) }));
          list.push({ id: 'ws-save', group: 'Layouts', label: 'Salvar a tela atual como layout', keywords: 'novo salvar', run: () => { saveAsWorkspace(); setLayoutMenuOpen(true); } });
          list.push({ id: 'boleta', group: 'Boleta', label: boletaOpen ? 'Fechar a boleta' : 'Abrir a boleta', keywords: 'ordem', run: () => setBoletaOpen((v) => !v) });
          if (boletaOpen) {
            list.push({ id: 'boleta-min', group: 'Boleta', label: boletaMin ? 'Expandir a boleta' : 'Recolher a boleta', run: () => setBoletaMin((v) => !v) });
            const trade = (buy: boolean) => window.dispatchEvent(new CustomEvent('apex:quick-trade', { detail: { buy, symbol: boletaSymbol } }));
            const action = (a: string) => window.dispatchEvent(new CustomEvent('apex:boleta-action', { detail: { action: a, symbol: boletaSymbol } }));
            list.push({ id: 'buy', group: 'Boleta', label: `Comprar ${boletaSymbol}`, hint: 'risco/stop/alvo da boleta', keywords: 'buy compra', run: () => trade(true) });
            list.push({ id: 'sell', group: 'Boleta', label: `Vender ${boletaSymbol}`, hint: 'risco/stop/alvo da boleta', keywords: 'sell venda', run: () => trade(false) });
            list.push({ id: 'preview', group: 'Boleta', label: 'Prévia de stop e alvo no gráfico', hint: 'liga/desliga · nada é enviado', keywords: 'olho linhas ver stop alvo take preview', run: () => window.dispatchEvent(new CustomEvent('apex:boleta-preview-toggle')) });
            list.push({ id: 'be', group: 'Boleta', label: `BE em ${boletaSymbol}`, hint: 'pede confirmação', keywords: 'breakeven stop entrada', run: () => action('BE') });
            list.push({ id: 'partial', group: 'Boleta', label: `Parcial em ${boletaSymbol}`, hint: 'pede confirmação', keywords: 'parc 50', run: () => action('PARTIAL') });
            list.push({ id: 'close', group: 'Boleta', label: `Encerrar ${boletaSymbol}`, hint: 'pede confirmação', keywords: 'fechar zerar', run: () => action('CLOSE') });
          }
          if (activeChart) for (const tf of ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1'] as Timeframe[]) list.push({ id: `tf-${tf}`, group: 'Período do gráfico', label: tf, keywords: 'periodo tempo timeframe', run: () => updateChart(activeChart.id, { timeframe: tf }) });
          list.push({ id: 'search', group: 'Gráfico', label: 'Buscar ativo…', keywords: 'simbolo pesquisar', run: () => { setSymbolSearchText(''); setSymbolSearchFor('active'); } });
          for (const n of [1, 2, 4, 6]) list.push({ id: `grid-${n}`, group: 'Gráfico', label: n === 1 ? 'Um gráfico' : `${n} gráficos`, keywords: 'divisao tela grade', run: () => applyLayout(n) });
          if (activeChart) list.push({ id: 'max', group: 'Gráfico', label: maximizedChartId ? 'Restaurar a divisão' : 'Maximizar o gráfico ativo', run: () => setMaximizedChartId((cur) => (cur ? null : activeChart.id)) });
          list.push({ id: 'chart-settings', group: 'Gráfico', label: 'Configurações do gráfico', keywords: 'cores velas escala', run: () => setChartSettingsOpen(true) });
          list.push({ id: 'v-chart', group: 'Telas', label: 'Gráfico', run: () => setView('chart') });
          list.push({ id: 'v-dash', group: 'Telas', label: 'Dashboard', keywords: 'resultado historico', run: () => setView('dashboard') });
          list.push({ id: 'v-news', group: 'Telas', label: 'Notícias (calendário)', keywords: 'calendario economico', run: () => setView('calendar') });
          list.push({ id: 'watch', group: 'Telas', label: showWatchlist ? 'Esconder a lista de ativos' : 'Mostrar a lista de ativos', keywords: 'watchlist', run: () => setShowWatchlist((v) => !v) });
          list.push({ id: 'panel', group: 'Telas', label: panelOpen ? 'Fechar o painel de posições' : 'Abrir o painel de posições', keywords: 'ordens historico', run: () => setPanelOpen((v) => !v) });
          list.push({ id: 'settings', group: 'Apex', label: 'Configurações', keywords: 'opcoes preferencias', run: () => openSettings('geral') });
          list.push({ id: 'shot-chart', group: 'Captura', label: 'Print do gráfico (alta resolução)', hint: 'Alt+S', keywords: 'foto imagem screenshot captura 4k', run: () => window.setTimeout(() => void shootChart(), 120) });
          list.push({ id: 'shot-window', group: 'Captura', label: 'Print da tela inteira', hint: 'Alt+Shift+S', keywords: 'foto imagem screenshot captura janela', run: () => window.setTimeout(() => void shootWindow(), 120) });
          list.push({ id: 'record', group: 'Captura', label: 'Gravar a tela (60 fps)', hint: 'Alt+Shift+R', keywords: 'video gravacao filmar', run: () => void startRecording() });
          list.push({ id: 'look', group: 'Apex', label: look === 'limpo' ? 'Visual Atual' : 'Visual Limpo (estilo Open Market)', keywords: 'tema plano clean minimalista', run: () => switchLook(look === 'limpo' ? 'atual' : 'limpo') });
          list.push({ id: 'theme', group: 'Apex', label: theme === 'dark' ? 'Tema claro' : 'Tema escuro', keywords: 'cor', run: () => switchTheme(theme === 'dark' ? 'light' : 'dark') });
          return list;
        })()} />}
      {symbolSearchFor && <SymbolSearch
        initialQuery={symbolSearchText}
        catalog={catalog.length ? catalog : DEMO_CATALOG}
        current={symbolSearchFor === 'watchlist' ? '' : (charts.find((chart) => chart.id === (symbolSearchFor === 'active' ? activeChart?.id : symbolSearchFor)) ?? activeChart)?.symbol ?? ''}
        onSelect={(symbol) => {
          if (symbolSearchFor === 'watchlist') { const base = baseSymbol(symbol); if (!watchList.includes(base)) setWatchList([...watchList, base]); setSymbolSearchFor(null); return; }
          const target = symbolSearchFor === 'active' ? activeChart?.id : symbolSearchFor; if (target) updateChart(target, { symbol }); setSymbolSearchFor(null);
        }}
        onClose={() => { setSymbolSearchFor(null); setSymbolSearchText(''); }}
      />}

      {chartSettingsOpen && <ChartSettingsDialog
        value={chartSettings}
        onPreview={previewSettings}
        onApply={(next) => { setChartSettings(next); saveChartSettings(next); setSettingsPreview(null); setChartSettingsOpen(false); }}
        onCancel={() => { setSettingsPreview(null); setChartSettingsOpen(false); }}
      />}

      <StatusBar accounts={Math.max(1, accountTags.length)} connected={status.connected} news={newsEvents} serverOffset={serverOffset} sessions={sessionsCfg} timezone={chartSettings.symbol.timezone}
        onNews={() => setView('calendar')} onAccounts={() => { setActiveTab('connection'); setPanelOpen(true); }}
        links={nova ? statusLinks : undefined} plan={nova ? planText : null} />
      {dayOpen && dayPlan.list && <DayPlanDialog list={dayPlan.list} firstOfDay={dayFirst} onClose={() => setDayOpen(false)} />}
      {zeroOpen && dayPlan.list && <FlattenAllDialog list={dayPlan.list} onClose={() => setZeroOpen(false)} onDone={(text, ok) => { pushToast('alert', text); if (!ok) playAlertSound(); }} />}
      {settingsOpen && <SettingsDialog initialSection={settingsSection} version={APP_VERSION} theme={theme} onTheme={switchTheme} look={look} onLook={switchLook} bigPrice={bigPriceOn} onBigPrice={setBigPriceOn}
        connected={status.connected} onClose={() => setSettingsOpen(false)}
        onChartSettings={() => { setSettingsOpen(false); setChartSettingsOpen(true); }}
        onBoletaWidth={() => setBoletaWidth(340)} onResetWorkspace={resetWorkspace}
        onLayouts={() => { setSettingsOpen(false); setLayoutMenuOpen(true); }} />}
    </main>
  );
}
