/** Motor de desenhos do Apex: tipos, catálogo de ferramentas e armazenamento. */

export type DrawingKind =
  | 'trendline' | 'ray' | 'extended' | 'horizontal' | 'hray' | 'vertical' | 'channel'
  | 'fib'
  | 'rectangle' | 'brush' | 'highlighter' | 'path'
  | 'text' | 'arrow'
  | 'long' | 'short' | 'range'
  | 'crossline' | 'zone' | 'ellipse' | 'arrowup' | 'arrowdown';

/** 'fibict' cria um Fibonacci ('fib') já com os níveis do ICT (OTE + desvios). */
export type DrawingTool = 'cursor' | 'measure' | 'fibict' | DrawingKind;

/** Desenho que a ferramenta cria (a maioria é a própria ferramenta). */
export const kindOfTool = (tool: Exclude<DrawingTool, 'cursor' | 'measure'>): DrawingKind => (tool === 'fibict' ? 'fib' : tool);

/** Ponto ancorado em tempo (unix, horário do servidor como no MT5) e preço. */
export interface AnchorPoint { time: number; price: number }

export interface DrawingStyle {
  color: string;
  width: number;
  dash: 'solid' | 'dashed' | 'dotted';
}

/** Ferramenta Long/Short: conta e risco para o lote ser calculado sozinho. */
export interface PositionSettings {
  account: number;
  risk: number;
  riskUnit: 'pct' | 'money';
}

/** Último risco usado na ferramenta Compra/Venda: o próximo desenho já nasce com ele (não volta para 1%). */
const POS_KEY = 'apex:position-risk';
export function loadPositionRisk(): Pick<PositionSettings, 'risk' | 'riskUnit'> {
  try {
    const raw = JSON.parse(localStorage.getItem(POS_KEY) ?? 'null') as Partial<PositionSettings> | null;
    if (raw && typeof raw.risk === 'number' && raw.risk > 0 && (raw.riskUnit === 'pct' || raw.riskUnit === 'money')) return { risk: raw.risk, riskUnit: raw.riskUnit };
  } catch { /* sem armazenamento */ }
  return { risk: 1, riskUnit: 'pct' };
}
export function savePositionRisk(patch: Partial<PositionSettings>, current: PositionSettings) {
  if (patch.risk === undefined && patch.riskUnit === undefined) return;
  const next = { risk: patch.risk ?? current.risk, riskUnit: patch.riskUnit ?? current.riskUnit };
  try { localStorage.setItem(POS_KEY, JSON.stringify(next)); } catch { /* sem armazenamento */ }
}

export interface FibLevel { level: number; color: string; show: boolean }

/** Opções de cada desenho (janela de configurações, como no TV). */
export interface DrawingOptions {
  extendLeft: boolean;
  extendRight: boolean;
  showPrices: boolean;
  showStats: boolean;
  fill: string;
  fillOpacity: number;
  fontSize: number;
  bold: boolean;
  textBackground: boolean;
  showMiddle: boolean;
  fibLevels: FibLevel[];
  fibExtendRight: boolean;
  fibShowPrices: boolean;
  fibReverse: boolean;
  /** Fundo colorido entre os níveis (desligue para só as linhas). */
  fibFill: boolean;
  /** Níveis em porcentagem (61,8%) em vez de 0.618. */
  fibPercent: boolean;
  /** Períodos em que o desenho aparece; vazio = todos. */
  visibility: string[];
  /** Retângulo/intervalo: mostrar a borda (desligue para só o preenchimento, como no TV). */
  showBorder: boolean;
  /** Texto do desenho (linhas e formas): cor ('' = cor do desenho), itálico e posição. */
  textColor: string;
  italic: boolean;
  textV: 'top' | 'middle' | 'bottom';
  textH: 'left' | 'center' | 'right';
  /** Posição Long/Short (como no TV): cores, transparência, linha de entrada e etiquetas. */
  posTargetColor: string;
  posStopColor: string;
  posFillOpacity: number;
  posBorder: boolean;
  posEntryColor: string;
  posEntryWidth: number;
  posTextColor: string;
  posFontSize: number;
  /** Etiquetas: só ao passar o mouse/selecionar (padrão), sempre ou nunca. */
  posLabels: 'hover' | 'always' | 'never';
  posShowPrice: boolean;
  posShowPercent: boolean;
  posShowMoney: boolean;
  posShowCenter: boolean;
}

export interface Drawing {
  id: string;
  kind: DrawingKind;
  points: AnchorPoint[];
  style: DrawingStyle;
  text?: string;
  locked?: boolean;
  position?: PositionSettings;
  options?: Partial<DrawingOptions>;
}

/** Especificação do ativo na corretora (via MT5) para converter preço em dinheiro. */
export interface SymbolSpec {
  tickSize: number;
  tickValue: number;
  volumeMin: number;
  volumeMax: number;
  volumeStep: number;
  currency: string;
  balance: number | null;
  /** Casas decimais do ativo na corretora (quando veio do MT5). */
  digits?: number;
  /** true quando não veio do MT5 (sem conexão): valores aproximados. */
  estimated: boolean;
}

/** Aproximação usada só sem MT5 conectado (contratos padrão de Forex, ouro, índices e cripto). */
export function estimatedSpec(symbol: string, price: number): SymbolSpec {
  const s = symbol.toUpperCase();
  const base = { volumeMin: 0.01, volumeMax: 100, volumeStep: 0.01, currency: 'USD', balance: null, estimated: true };
  if (s.includes('XAU') || s.includes('GOLD')) return { ...base, tickSize: 0.01, tickValue: 1 };
  if (s.includes('BTC') || s.includes('ETH')) return { ...base, tickSize: 0.01, tickValue: 0.01 };
  if (/US100|US500|US30|NAS|SPX|DJ|GER|DAX|UK100/.test(s)) return { ...base, tickSize: 0.1, tickValue: 0.1 };
  if (s.includes('JPY')) return { ...base, tickSize: 0.001, tickValue: price > 0 ? (0.001 * 100000) / price : 0.66 };
  if (s.startsWith('USD') && price > 0) return { ...base, tickSize: 0.00001, tickValue: (0.00001 * 100000) / price };
  return { ...base, tickSize: 0.00001, tickValue: 1 };
}

export interface PositionMath {
  riskMoney: number;
  lot: number;
  lossMoney: number;
  rewardMoney: number;
  belowMin: boolean;
}

/** Lote pelo risco (arredondado para baixo no passo do lote) e resultado em dinheiro no stop e no alvo. */
export function positionMath(entry: number, stop: number, target: number, settings: PositionSettings, spec: SymbolSpec): PositionMath {
  const riskMoney = settings.riskUnit === 'pct' ? (settings.account * settings.risk) / 100 : settings.risk;
  const perLot = (distance: number) => (spec.tickSize > 0 ? (Math.abs(distance) / spec.tickSize) * spec.tickValue : 0);
  const lossPerLot = perLot(entry - stop);
  const raw = lossPerLot > 0 ? riskMoney / lossPerLot : 0;
  const step = spec.volumeStep > 0 ? spec.volumeStep : 0.01;
  const lot = Math.min(spec.volumeMax, Math.floor(raw / step + 1e-9) * step);
  const decimals = Math.max(0, Math.min(8, Math.round(-Math.log10(step))));
  const rounded = Number(lot.toFixed(decimals));
  return {
    riskMoney,
    lot: rounded,
    lossMoney: rounded * lossPerLot,
    rewardMoney: rounded * perLot(target - entry),
    belowMin: rounded < spec.volumeMin,
  };
}

export function money(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency, maximumFractionDigits: 2 }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

export interface ToolInfo { tool: DrawingTool; label: string; hint: string }
export interface ToolGroup { id: string; label: string; tools: ToolInfo[] }

export const TOOL_GROUPS: ToolGroup[] = [
  { id: 'cursor', label: 'Cursor', tools: [{ tool: 'cursor', label: 'Cursor', hint: 'Seleciona, move e edita desenhos' }] },
  {
    id: 'lines', label: 'Linhas', tools: [
      { tool: 'trendline', label: 'Linha de tendência', hint: '2 cliques ou clique e arraste · Alt+T' },
      { tool: 'ray', label: 'Raio', hint: 'Linha que continua para a direita' },
      { tool: 'extended', label: 'Linha estendida', hint: 'Continua para os dois lados' },
      { tool: 'horizontal', label: 'Linha horizontal', hint: '1 clique · Alt+H' },
      { tool: 'hray', label: 'Raio horizontal', hint: '1 clique, segue para a direita · Alt+J' },
      { tool: 'vertical', label: 'Linha vertical', hint: '1 clique · Alt+V' },
      { tool: 'crossline', label: 'Linha cruzada', hint: 'Horizontal + vertical num clique · Alt+C' },
      { tool: 'channel', label: 'Canal paralelo', hint: '2 pontos da linha + largura' },
    ],
  },
  {
    id: 'fib', label: 'Fibonacci', tools: [
      { tool: 'fib', label: 'Retração de Fibonacci', hint: 'Do início ao fim do movimento · Alt+F' },
      { tool: 'fibict', label: 'Fibonacci ICT (OTE e desvios)', hint: '0,62 · 0,705 · 0,79 · 0,5 · −1 · −2 · −2,5 · −4' },
    ],
  },
  {
    id: 'shapes', label: 'Zonas e formas', tools: [
      { tool: 'zone', label: 'Zona (OB / FVG)', hint: 'Canto a canto; estende até a direita · Alt+Z' },
      { tool: 'rectangle', label: 'Retângulo', hint: 'Canto a canto' },
      { tool: 'ellipse', label: 'Elipse', hint: 'Canto a canto' },
    ],
  },
  {
    id: 'freehand', label: 'Desenho livre', tools: [
      { tool: 'brush', label: 'Pincel', hint: 'Clique e arraste para riscar' },
      { tool: 'highlighter', label: 'Marca-texto', hint: 'Traço grosso e translúcido · clique e arraste' },
      { tool: 'path', label: 'Caminho com setas', hint: 'Clique ponto a ponto · duplo clique, Enter ou botão direito termina' },
    ],
  },
  {
    id: 'annotation', label: 'Anotações', tools: [
      { tool: 'text', label: 'Texto', hint: '1 clique e digite' },
      { tool: 'arrow', label: 'Seta', hint: 'Da origem até a ponta' },
      { tool: 'arrowup', label: 'Marca de alta', hint: '1 clique: seta para cima' },
      { tool: 'arrowdown', label: 'Marca de baixa', hint: '1 clique: seta para baixo' },
    ],
  },
  {
    id: 'prediction', label: 'Previsão e medição', tools: [
      { tool: 'long', label: 'Posição comprada (Long)', hint: '1 clique; arraste stop e alvo' },
      { tool: 'short', label: 'Posição vendida (Short)', hint: '1 clique; arraste stop e alvo' },
      { tool: 'range', label: 'Intervalo de preço e data', hint: 'Canto a canto' },
    ],
  },
  { id: 'measure', label: 'Medir', tools: [{ tool: 'measure', label: 'Régua (temporária)', hint: 'Clique e arraste; some no próximo clique' }] },
];

export function toolInfo(tool: DrawingTool): ToolInfo {
  for (const group of TOOL_GROUPS) for (const item of group.tools) if (item.tool === tool) return item;
  return TOOL_GROUPS[0].tools[0];
}

/** Quantos cliques cada desenho precisa. */
export function requiredPoints(kind: DrawingKind | 'measure' | 'fibict'): number {
  if (kind === 'horizontal' || kind === 'hray' || kind === 'vertical' || kind === 'text' || kind === 'long' || kind === 'short'
    || kind === 'crossline' || kind === 'arrowup' || kind === 'arrowdown') return 1;
  if (kind === 'channel') return 3;
  if (kind === 'brush' || kind === 'highlighter') return 0;
  if (kind === 'path') return 99;
  return 2;
}

/** Cores rápidas do TradingView. */
export const PALETTE = ['#2962FF', '#089981', '#F23645', '#FF9800', '#9C27B0', '#00BCD4', '#787B86', '#FFFFFF'];

export function defaultStyle(kind: DrawingKind): DrawingStyle {
  // Cores e espessuras padrão do TradingView.
  const color: Record<DrawingKind, string> = {
    trendline: '#2962FF', ray: '#2962FF', extended: '#2962FF', horizontal: '#2962FF', hray: '#2962FF', vertical: '#2962FF',
    channel: '#2962FF', fib: '#787B86', rectangle: '#9C27B0', brush: '#2962FF', highlighter: '#FFEB3B', path: '#2962FF', text: '#FFFFFF', arrow: '#2962FF',
    long: '#089981', short: '#F23645', range: '#2962FF',
    crossline: '#2962FF', zone: '#2962FF', ellipse: '#9C27B0', arrowup: '#089981', arrowdown: '#F23645',
  };
  const thin = kind === 'fib' || kind === 'rectangle' || kind === 'zone' || kind === 'ellipse' || kind === 'range';
  return { color: color[kind], width: kind === 'highlighter' ? 3 : thin ? 1 : 2, dash: 'solid' };
}

/** Fibonacci do ICT: OTE (0,62–0,79), equilíbrio (0,5) e projeções em desvios-padrão (−1, −2, −2,5, −4). */
export const FIB_ICT_LEVELS: FibLevel[] = [
  { level: 1, color: '#8b95a7', show: true }, { level: 0.79, color: '#3fd3a4', show: true }, { level: 0.705, color: '#3fd3a4', show: true },
  { level: 0.62, color: '#3fd3a4', show: true }, { level: 0.5, color: '#e8b65d', show: true }, { level: 0, color: '#8b95a7', show: true },
  { level: -0.5, color: '#b49bff', show: false }, { level: -1, color: '#8fc4ff', show: true }, { level: -2, color: '#8fc4ff', show: true },
  { level: -2.5, color: '#f65d6f', show: true }, { level: -4, color: '#f65d6f', show: true },
];

/** Níveis e cores do Fibonacci do TradingView. */
export const FIB_LEVELS: { level: number; color: string; show?: boolean }[] = [
  { level: 0, color: '#787B86' }, { level: 0.236, color: '#F23645' }, { level: 0.382, color: '#FF9800' },
  { level: 0.5, color: '#4CAF50' }, { level: 0.618, color: '#089981' }, { level: 0.786, color: '#00BCD4' },
  { level: 1, color: '#787B86' }, { level: 1.618, color: '#2962FF' }, { level: 2.618, color: '#F23645', show: false },
  { level: 3.618, color: '#9C27B0', show: false }, { level: 4.236, color: '#E91E63', show: false },
];

export function optionsFor(d: Pick<Drawing, 'kind' | 'style' | 'options'>): DrawingOptions {
  const base: DrawingOptions = {
    extendLeft: d.kind === 'extended',
    extendRight: d.kind === 'ray' || d.kind === 'extended',
    showPrices: false,
    showStats: false,
    fill: d.style.color,
    fillOpacity: d.kind === 'channel' ? 0.08 : d.kind === 'zone' ? 0.16 : 0.12,
    fontSize: 14,
    bold: true,
    textBackground: false,
    showMiddle: true,
    fibLevels: FIB_LEVELS.map((item) => ({ level: item.level, color: item.color, show: item.show !== false })),
    fibExtendRight: false,
    fibShowPrices: true,
    fibReverse: false,
    fibFill: true,
    fibPercent: false,
    visibility: [],
    showBorder: true,
    textColor: '',
    italic: false,
    textV: 'top',
    textH: d.kind === 'rectangle' || d.kind === 'range' || d.kind === 'zone' || d.kind === 'ellipse' ? 'left' : 'center',
    posTargetColor: '#089981',
    posStopColor: '#F23645',
    posFillOpacity: 0.2,
    posBorder: true,
    posEntryColor: '#e8ecf3',
    posEntryWidth: 1,
    posTextColor: '#0b0d10',
    posFontSize: 11,
    posLabels: 'hover',
    posShowPrice: true,
    posShowPercent: true,
    posShowMoney: true,
    posShowCenter: true,
  };
  return { ...base, ...(d.options ?? {}) };
}

/** Desenhos que aceitam texto (aba Texto), além da própria ferramenta Texto. */
export const LABEL_KINDS: DrawingKind[] = ['trendline', 'ray', 'extended', 'arrow', 'horizontal', 'hray', 'vertical', 'channel', 'rectangle', 'range', 'zone', 'ellipse', 'crossline'];

/** Modelos de desenho (como "Modelo" no TV): padrão de cada ferramenta e modelos com nome. */
export interface DrawingTemplate { name: string; style: DrawingStyle; options: Partial<DrawingOptions> }
interface TemplateStore { [kind: string]: { default?: Omit<DrawingTemplate, 'name'>; list: DrawingTemplate[] } }
const TEMPLATE_KEY = 'apex:drawing-templates:v1';

export function loadTemplates(): TemplateStore {
  try { const raw = JSON.parse(localStorage.getItem(TEMPLATE_KEY) ?? '{}') as TemplateStore; return raw && typeof raw === 'object' ? raw : {}; } catch { return {}; }
}
function saveTemplates(store: TemplateStore): void {
  try { localStorage.setItem(TEMPLATE_KEY, JSON.stringify(store)); } catch { /* sem armazenamento */ }
}
/** Só a aparência: posição, texto e períodos visíveis não entram no modelo. */
function appearance(d: Pick<Drawing, 'style' | 'options'>): Omit<DrawingTemplate, 'name'> {
  const { visibility: _visibility, ...options } = d.options ?? {};
  return { style: { ...d.style }, options };
}
export function templatesFor(kind: DrawingKind): DrawingTemplate[] { return loadTemplates()[kind]?.list ?? []; }
export function hasDefaultTemplate(kind: DrawingKind): boolean { return Boolean(loadTemplates()[kind]?.default); }
export function saveTemplate(kind: DrawingKind, name: string, d: Pick<Drawing, 'style' | 'options'>): void {
  const store = loadTemplates();
  const entry = store[kind] ?? { list: [] };
  entry.list = [...entry.list.filter((t) => t.name !== name), { name, ...appearance(d) }].sort((a, b) => a.name.localeCompare(b.name));
  store[kind] = entry; saveTemplates(store);
}
export function deleteTemplate(kind: DrawingKind, name: string): void {
  const store = loadTemplates();
  if (!store[kind]) return;
  store[kind].list = store[kind].list.filter((t) => t.name !== name); saveTemplates(store);
}
export function saveDefaultTemplate(kind: DrawingKind, d: Pick<Drawing, 'style' | 'options'> | null): void {
  const store = loadTemplates();
  const entry = store[kind] ?? { list: [] };
  if (d) entry.default = appearance(d); else delete entry.default;
  store[kind] = entry; saveTemplates(store);
}
/** Aparência de um desenho novo: o padrão salvo pelo usuário, senão o de fábrica. */
export function newDrawingLook(kind: DrawingKind): { style: DrawingStyle; options?: Partial<DrawingOptions> } {
  const saved = loadTemplates()[kind]?.default;
  return saved ? { style: { ...defaultStyle(kind), ...saved.style }, options: { ...saved.options } } : { style: defaultStyle(kind) };
}

/** Desenhos que são linhas retas (aceitam estender, preços e estatísticas). */
export const LINE_KINDS: DrawingKind[] = ['trendline', 'ray', 'extended', 'arrow'];

export function makeId(): string {
  return `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

/** Desenhos à mão livre (pincel e marca-texto): uma trilha de pontos, sem alças. */
export const FREEHAND_KINDS: DrawingKind[] = ['brush', 'highlighter'];

const VALID: DrawingKind[] = ['trendline', 'ray', 'extended', 'horizontal', 'hray', 'vertical', 'channel', 'fib', 'rectangle', 'brush', 'highlighter', 'path', 'text', 'arrow', 'long', 'short', 'range', 'crossline', 'zone', 'ellipse', 'arrowup', 'arrowdown'];

export function loadDrawings(key: string): Drawing[] {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? '[]') as Drawing[];
    if (!Array.isArray(raw)) return [];
    return raw.filter((item) => item && VALID.includes(item.kind) && Array.isArray(item.points)
      && item.points.every((p) => Number.isFinite(p?.time) && Number.isFinite(p?.price)))
      .map((item) => ({ ...item, style: { ...defaultStyle(item.kind), ...(item.style ?? {}) } }));
  } catch {
    return [];
  }
}

/** "Sincronizar desenhos" (como no TradingView): o mesmo ativo compartilha os desenhos em todos os
 *  gráficos e layouts (XAUUSD e XAUUSD.x contam como o mesmo ativo). Ligado por padrão. */
export const normSymbol = (symbol: string) => symbol.toUpperCase().replace(/[^A-Z0-9].*$/, '');
const SYNC_KEY = 'apex:draw-sync';
export function loadDrawSync(): boolean { try { return localStorage.getItem(SYNC_KEY) !== '0'; } catch { return true; } }
export function saveDrawSync(on: boolean) {
  try { localStorage.setItem(SYNC_KEY, on ? '1' : '0'); } catch { /* sem armazenamento */ }
  window.dispatchEvent(new CustomEvent('apex:draw-sync', { detail: on }));
}
export const sharedDrawingsKey = (symbol: string) => `apex:drawings:v3:${normSymbol(symbol)}`;
/** Primeira vez com a sincronização: junta os desenhos que cada gráfico tinha desse ativo (sem repetir). */
export function migrateSharedDrawings(symbol: string): void {
  const key = sharedDrawingsKey(symbol);
  try {
    if (localStorage.getItem(key) !== null) return;
    const sym = normSymbol(symbol);
    const merged: Drawing[] = []; const seen = new Set<string>();
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith('apex:drawings:v2:')) continue;
      if (normSymbol(k.slice(k.lastIndexOf(':') + 1)) !== sym) continue;
      for (const d of loadDrawings(k)) if (!seen.has(d.id)) { seen.add(d.id); merged.push(d); }
    }
    localStorage.setItem(key, JSON.stringify(merged));
  } catch { /* sem armazenamento */ }
}

export function saveDrawings(key: string, drawings: Drawing[]): void {
  try { localStorage.setItem(key, JSON.stringify(drawings)); } catch { /* sem armazenamento */ }
}

export const DASH: Record<DrawingStyle['dash'], string | undefined> = { solid: undefined, dashed: '7 5', dotted: '2 4' };
