/** Temas salvos (templates de visual): claro/escuro, visual Atual/Limpo e as cores do gráfico e das velas.
 *  Três prontos e os que você salvar; ficam neste computador. */
import type { ChartSettings } from './chartSettings';

export interface ThemeTemplate {
  id: string;
  name: string;
  hint?: string;
  builtIn?: boolean;
  theme: 'dark' | 'light';
  look: 'atual' | 'limpo';
  canvas?: Partial<ChartSettings['canvas']>;
  symbol?: Partial<ChartSettings['symbol']>;
  /** Amostra no menu: fundo e cor da vela de alta. */
  swatch: [string, string];
}

export const BUILTIN_THEMES: ThemeTemplate[] = [
  { id: 'apex2-nova-claro', name: 'Apex Claro', hint: 'nova cara (2.1)', builtIn: true, theme: 'light', look: 'limpo', swatch: ['#ffffff', '#12a37c'],
    canvas: { background: 'solid', backgroundColor: '#ffffff', backgroundColor2: '#ffffff', vertGrid: true, horzGrid: true, gridColor: '#f0f2f5', crosshairColor: '#9ba2ae', textColor: '#7b8391' },
    symbol: { showBody: true, showBorder: true, showWick: true, upBody: '#12a37c', upBorder: '#12a37c', upWick: '#12a37c', downBody: '#e5484d', downBorder: '#e5484d', downWick: '#e5484d' } },
  { id: 'apex2-nova-escuro', name: 'Apex Escuro', hint: 'nova cara (2.1)', builtIn: true, theme: 'dark', look: 'limpo', swatch: ['#0e1116', '#22c193'],
    canvas: { background: 'solid', backgroundColor: '#0e1116', backgroundColor2: '#0e1116', vertGrid: true, horzGrid: true, gridColor: '#161a21', crosshairColor: '#5d6574', textColor: '#6f7888' },
    symbol: { showBody: true, showBorder: true, showWick: true, upBody: '#22c193', upBorder: '#22c193', upWick: '#22c193', downBody: '#f0545a', downBorder: '#f0545a', downWick: '#f0545a' } },
  { id: 'apex2-grafite', name: 'Apex 2.0 Grafite', hint: 'padrão do Apex 2.0', builtIn: true, theme: 'dark', look: 'limpo', swatch: ['#0a0e15', '#2ebd85'],
    canvas: { background: 'solid', backgroundColor: '#0a0e15', backgroundColor2: '#0a0e15', vertGrid: true, horzGrid: true, gridColor: '#131a26', crosshairColor: '#5b6478', textColor: '#7d879b' },
    symbol: { showBody: true, showBorder: true, showWick: true, upBody: '#2ebd85', upBorder: '#2ebd85', upWick: '#2ebd85', downBody: '#f0616d', downBorder: '#f0616d', downWick: '#f0616d' } },
  { id: 'apex2-claro', name: 'Apex 2.0 Claro', hint: 'grafite em versão clara', builtIn: true, theme: 'light', look: 'limpo', swatch: ['#ffffff', '#0f9f74'],
    canvas: { background: 'solid', backgroundColor: '#ffffff', backgroundColor2: '#ffffff', vertGrid: true, horzGrid: true, gridColor: '#eef1f5', crosshairColor: '#9aa4b5', textColor: '#556074' },
    symbol: { showBody: true, showBorder: true, showWick: true, upBody: '#0f9f74', upBorder: '#0f9f74', upWick: '#0f9f74', downBody: '#e0384f', downBorder: '#e0384f', downWick: '#e0384f' } },
  { id: 'limpo-escuro', name: 'Limpo escuro', hint: 'estilo Open Market', builtIn: true, theme: 'dark', look: 'limpo', swatch: ['#0e0f11', '#4cc3e6'] },
  { id: 'limpo-branco', name: 'Limpo branco', hint: 'como a Open Market', builtIn: true, theme: 'light', look: 'limpo', swatch: ['#ffffff', '#3fb6d9'] },
  { id: 'apex-classico', name: 'Apex clássico', hint: 'o visual de antes', builtIn: true, theme: 'dark', look: 'atual', swatch: ['#0f1218', '#3fd3a4'] },
];

const KEY = 'apex:themes:v1';
const ACTIVE = 'apex:theme-active';
export function loadUserThemes(): ThemeTemplate[] {
  try { const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as ThemeTemplate[]; return Array.isArray(raw) ? raw.filter((t) => t && t.id && t.name) : []; } catch { return []; }
}
export function saveUserThemes(list: ThemeTemplate[]) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* sem armazenamento */ } }
export function loadActiveTheme(): string | null { try { return localStorage.getItem(ACTIVE); } catch { return null; } }
export function saveActiveTheme(id: string) { try { localStorage.setItem(ACTIVE, id); } catch { /* sem armazenamento */ } }

const SYMBOL_KEYS = ['showBody', 'showBorder', 'showWick', 'upBody', 'downBody', 'upBorder', 'downBorder', 'upWick', 'downWick', 'colorByPreviousClose'] as const;
const CANVAS_KEYS = ['background', 'backgroundColor', 'backgroundColor2', 'vertGrid', 'horzGrid', 'gridColor', 'crosshairColor', 'crosshairStyle', 'textColor', 'fontSize'] as const;

/** Fotografia do visual atual para salvar como tema. */
export function snapshotTheme(name: string, theme: 'dark' | 'light', look: 'atual' | 'limpo', chart: ChartSettings): ThemeTemplate {
  const canvas = Object.fromEntries(CANVAS_KEYS.map((k) => [k, chart.canvas[k]])) as Partial<ChartSettings['canvas']>;
  const symbol = Object.fromEntries(SYMBOL_KEYS.map((k) => [k, chart.symbol[k]])) as Partial<ChartSettings['symbol']>;
  const up = chart.symbol.upBorder || chart.symbol.upBody;
  return { id: `tpl-${Date.now().toString(36)}`, name: name.trim() || 'Meu tema', theme, look, canvas, symbol, swatch: [chart.canvas.backgroundColor, up] };
}
