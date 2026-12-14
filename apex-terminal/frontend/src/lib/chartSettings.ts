/** Configurações visuais dos gráficos do Apex (valem para todos os gráficos; salvas no computador). */
export interface ChartSettings {
  symbol: {
    colorByPreviousClose: boolean;
    showBody: boolean;
    showBorder: boolean;
    showWick: boolean;
    upBody: string;
    downBody: string;
    upBorder: string;
    downBorder: string;
    upWick: string;
    downWick: string;
    precision: 'auto' | 0 | 1 | 2 | 3 | 4 | 5 | 6;
    /** Fuso só dos rótulos de hora; os dados continuam no horário do servidor. */
    timezone: string;
  };
  status: {
    show: boolean;
    showSymbol: boolean;
    showOhlc: boolean;
    showChange: boolean;
    showIndicators: boolean;
  };
  scales: {
    position: 'right' | 'left';
    mode: 'normal' | 'log' | 'percent';
    invert: boolean;
    lastPriceLine: boolean;
    lastPriceLabel: boolean;
    /** Linha do Ask (como no MT5): a distância até o Bid é o spread. */
    askLine: boolean;
    askColor: string;
    /** Spread em pontos na linha de status. */
    showSpread: boolean;
    /** Ajuste automático considera só as velas (médias e outros estudos não esticam a escala), como no TV. */
    priceOnly: boolean;
  };
  canvas: {
    background: 'solid' | 'gradient';
    backgroundColor: string;
    backgroundColor2: string;
    vertGrid: boolean;
    horzGrid: boolean;
    gridColor: string;
    crosshairColor: string;
    crosshairStyle: 'dashed' | 'dotted' | 'solid';
    crosshairMagnet: boolean;
    watermark: boolean;
    textColor: string;
    fontSize: number;
    marginTop: number;
    marginBottom: number;
    rightOffset: number;
  };
  trade: {
    showPositions: boolean;
    showStops: boolean;
    showOrders: boolean;
    showProfit: boolean;
    /** Setas de entrada/saída das operações fechadas. */
    showExecutions: boolean;
  };
}

export const DEFAULT_CHART_SETTINGS: ChartSettings = {
  symbol: {
    colorByPreviousClose: false,
    showBody: true,
    showBorder: true,
    showWick: true,
    upBody: '#3fd3a4',
    downBody: '#f65d6f',
    upBorder: '#3fd3a4',
    downBorder: '#f65d6f',
    upWick: '#3fd3a4',
    downWick: '#f65d6f',
    precision: 'auto',
    timezone: 'America/New_York',
  },
  status: { show: true, showSymbol: true, showOhlc: true, showChange: true, showIndicators: true },
  scales: { position: 'right', mode: 'normal', invert: false, lastPriceLine: true, lastPriceLabel: true, askLine: false, askColor: '#f65d6f', showSpread: false, priceOnly: true },
  canvas: {
    background: 'solid',
    backgroundColor: '#0f1218',
    backgroundColor2: '#161b26',
    vertGrid: true,
    horzGrid: true,
    gridColor: '#1a1f2a',
    crosshairColor: '#6f7d93',
    crosshairStyle: 'dashed',
    crosshairMagnet: false,
    watermark: false,
    textColor: '#94a0b4',
    fontSize: 11,
    marginTop: 12,
    marginBottom: 12,
    rightOffset: 5,
  },
  trade: { showPositions: true, showStops: true, showOrders: true, showProfit: true, showExecutions: true },
};

const STORAGE_KEY = 'apex:chart-settings:v1';

export const TIMEZONES: [string, string][] = [
  ['America/New_York', '(UTC-5/-4) Nova York'],
  ['America/Sao_Paulo', '(UTC-3) São Paulo'],
  ['Europe/London', '(UTC+0/+1) Londres'],
  ['UTC', 'UTC'],
  ['server', 'Horário do servidor da corretora (MT5)'],
  ['local', 'Horário deste computador'],
];

function merge<T extends object>(base: T, saved: unknown): T {
  if (!saved || typeof saved !== 'object') return base;
  const out = { ...base } as Record<string, unknown>;
  for (const [key, value] of Object.entries(base)) {
    const incoming = (saved as Record<string, unknown>)[key];
    if (value && typeof value === 'object') out[key] = merge(value as object, incoming);
    else if (incoming !== undefined && typeof incoming === typeof value) out[key] = incoming;
    else if (key === 'precision' && (incoming === 'auto' || typeof incoming === 'number')) out[key] = incoming;
  }
  return out as T;
}

export function loadChartSettings(): ChartSettings {
  try {
    return merge(DEFAULT_CHART_SETTINGS, JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'));
  } catch {
    return DEFAULT_CHART_SETTINGS;
  }
}

export function saveChartSettings(settings: ChartSettings): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch { /* armazenamento indisponível */ }
}
