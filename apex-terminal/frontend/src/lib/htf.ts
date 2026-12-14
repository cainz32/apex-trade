/** "Velas de tempo maior" (HTF candles, como o indicador do TradingView): velas de períodos maiores
 *  desenhadas à direita do preço. Configurável e lembrado neste computador. */
import type { Timeframe } from './types';

export interface HtfSlot { tf: Timeframe; show: boolean }
export interface HtfSettings {
  /** 'auto': os 3 períodos acima do gráfico (M5 → M15, H1, H4). 'manual': os escolhidos abaixo. */
  mode: 'auto' | 'manual';
  slots: HtfSlot[];
  count: number;
  width: number;
  gap: number;
  groupGap: number;
  offset: number;
  up: string;
  down: string;
  hollowUp: boolean;
  label: boolean;
  timer: boolean;
  /** Linhas pontilhadas de abertura, máxima e mínima da vela atual de cada período. */
  levels: boolean;
  /** Escala automática inclui as velas HTF (senão podem passar da tela). */
  fitScale: boolean;
}

export const HTF_CHOICES: Timeframe[] = ['M5', 'M15', 'M30', 'H1', 'H2', 'H4', 'H6', 'H8', 'H12', 'D1', 'W1', 'MN1'];

export const DEFAULT_HTF: HtfSettings = {
  mode: 'auto',
  slots: [{ tf: 'H1', show: true }, { tf: 'H4', show: true }, { tf: 'D1', show: true }],
  count: 5,
  width: 9,
  gap: 3,
  groupGap: 26,
  offset: 44,
  up: '#3fd3a4',
  down: '#f65d6f',
  hollowUp: false,
  label: true,
  timer: true,
  levels: false,
  fitScale: false,
};

const AUTO: Partial<Record<Timeframe, Timeframe[]>> = {
  M1: ['M5', 'M15', 'H1'], M2: ['M15', 'H1', 'H4'], M3: ['M15', 'H1', 'H4'], M4: ['M15', 'H1', 'H4'], M5: ['M15', 'H1', 'H4'],
  M6: ['H1', 'H4', 'D1'], M10: ['H1', 'H4', 'D1'], M12: ['H1', 'H4', 'D1'], M15: ['H1', 'H4', 'D1'], M20: ['H1', 'H4', 'D1'], M30: ['H4', 'D1', 'W1'],
  H1: ['H4', 'D1', 'W1'], H2: ['H4', 'D1', 'W1'], H3: ['D1', 'W1', 'MN1'], H4: ['D1', 'W1', 'MN1'], H6: ['D1', 'W1', 'MN1'], H8: ['D1', 'W1', 'MN1'], H12: ['D1', 'W1', 'MN1'],
  D1: ['W1', 'MN1'], W1: ['MN1'], MN1: [],
};
const ORDER: Timeframe[] = ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M10', 'M12', 'M15', 'M20', 'M30', 'H1', 'H2', 'H3', 'H4', 'H6', 'H8', 'H12', 'D1', 'W1', 'MN1'];

/** Períodos a desenhar para o gráfico atual (sempre maiores que ele, do menor para o maior). */
export function htfFor(chartTf: Timeframe, s: HtfSettings): Timeframe[] {
  if (s.mode === 'auto') return AUTO[chartTf] ?? [];
  const rank = ORDER.indexOf(chartTf);
  const list = s.slots.filter((x) => x.show && ORDER.indexOf(x.tf) > rank).map((x) => x.tf);
  return Array.from(new Set(list)).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
}

const KEY = 'apex:htf:v1';
export function loadHtf(): HtfSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<HtfSettings> | null;
    if (!raw) return DEFAULT_HTF;
    const slots = Array.isArray(raw.slots) && raw.slots.length === 3 ? raw.slots : DEFAULT_HTF.slots;
    return { ...DEFAULT_HTF, ...raw, slots };
  } catch { return DEFAULT_HTF; }
}
export function saveHtf(value: HtfSettings) {
  try { localStorage.setItem(KEY, JSON.stringify(value)); } catch { /* sem armazenamento */ }
  window.dispatchEvent(new CustomEvent('apex:htf', { detail: value }));
}
