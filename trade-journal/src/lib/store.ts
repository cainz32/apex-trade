import { tradingDay } from './stats';
/** Dados do diário: tudo num objeto só, salvo no seu PC (arquivo journal.json) pelo app do Windows.
 *  No navegador (testes) usa o armazenamento local. */
import { useSyncExternalStore } from 'react';
import { FIRMS, type AssetDef, type FirmType } from './catalog';
import { initCloud, queueSync } from './cloud';

export interface Firm { id: string; name: string; type: FirmType; platforms: string[]; site?: string; notes?: string }
export type Phase = 'Avaliação F1' | 'Avaliação F2' | 'Avaliação F3' | 'Financiada' | 'Real' | 'Demo' | 'Reprovada';
export interface Account {
  id: string; name: string; firmId: string; platform: string; phase: Phase; status: 'Ativa' | 'Pausada' | 'Encerrada';
  size: number; startBalance: number; currency: string; cost: number;
  dailyLoss: number; maxLoss: number; target: number; profitSplit: number; startDate: string; notes?: string;
  /** Liga a conta às operações que chegam do Apex (nome ou número da conta no MT5/cTrader). */
  externalId?: string;
  /** Regra de consistência da mesa (% máx. do lucro num dia só), ex.: 40. */
  consistency?: number;
}
export interface Trade {
  id: string; accountId: string; symbol: string; side: 'Compra' | 'Venda';
  open: string; close?: string; qty: number; entry?: number; exit?: number; sl?: number; tp?: number;
  pnl: number; fees: number; risk?: number; setup?: string; mistakes: string[]; tags: string[];
  emotion?: string; rating?: number; planFollowed?: boolean; notes?: string; images: string[];
  source: 'manual' | 'apex' | 'csv'; extId?: string;
  /** Sessão escolhida à mão (senão vem do horário). */ session?: 'Ásia' | 'Londres' | 'Nova York';
  /** Nome do ativo na corretora (ex.: GER40.cash), para buscar as velas do gráfico. */
  rawSymbol?: string;
  /** Fixado na Vitrine (seus melhores trades). */
  starred?: boolean;
}
export interface MoneyMove { id: string; date: string; kind: 'Saque recebido' | 'Custo de avaliação' | 'Reset' | 'Taxa/assinatura' | 'Depósito' | 'Retirada'; amount: number; accountId?: string; firmId?: string; note?: string }
export interface Investment { id: string; name: string; kind: 'Renda fixa' | 'Ações' | 'FIIs' | 'Cripto' | 'Fundos' | 'Reserva' | 'Outro'; invested: number; current: number; currency: 'BRL' | 'USD'; updated: string; note?: string }
export interface DiaryDay { date: string; mood?: number; sleep?: number; plan?: string; review?: string; lesson?: string; grade?: number;
  /** Plano pré-mercado */ bias?: 'Alta' | 'Baixa' | 'Neutro'; levels?: string; reminder?: string; avoid?: string;
  /** Itens do checklist marcados hoje (índices). */ checks?: number[] }
export interface Setup { id: string; name: string; color: string; rules: string[]; notes?: string; minRR?: number; short?: string }
export type ThemeName = 'midnight' | 'onyx' | 'platinum' | 'light';
export type Particle = 'none' | 'snow' | 'stars' | 'bokeh';
export interface Look { theme: ThemeName; accent: string; win: string; loss: string; be: string;
  /** Fundo: '' nenhum, 'scene' (cena original), 'image' (sua foto/link), 'video' (seu vídeo). */
  bgKind: '' | 'scene' | 'image' | 'video'; scene?: string; bg?: string; video?: string;
  bgDim: number; bgBlur: boolean; blur: number; glass: number; particles: Particle; motion: boolean; parallax: boolean; autoMatch: boolean; beBand: number; cursor?: string }
export interface SavedLook { id: string; name: string; look: Look }
export interface Settings { currency: string; monthGoal: number; maxTradesDay: number; maxLossDay: number; name: string; apexSync: boolean;
  look: Look; looks?: SavedLook[]; checklist: string[]; hideApexBanner?: boolean;
  /** Idioma da saudação (pt, en, es). */ lang?: string;
  /** Foto do perfil (pequena, já reduzida). */ avatar?: string;
  /** No site: só procura o Apex depois que a pessoa pediu (evita pedir permissão a quem não usa o Apex). */ apexWeb?: boolean; lockOnLimit?: boolean }
/** Uma linha da nota de estudo; com t (segundos) ela fica presa a um momento do vídeo. */
export interface NoteLine { id: string; text: string; t?: number }
export interface StudyNote { id: string; title: string; folder: string; videos: string[]; tradeId?: string; stamps: boolean; lines: NoteLine[]; created: string; updated: string; seconds: number }
export interface Data { version: 1; firms: Firm[]; accounts: Account[]; trades: Trade[]; money: MoneyMove[]; investments: Investment[]; diary: Record<string, DiaryDay>; setups: Setup[]; customAssets: AssetDef[]; settings: Settings;
  /** Contas do Apex que não entram no diário (ex.: a conta que só gera o gráfico). Ficam assim até você trazer de volta. */
  hiddenApex: string[]; chartCleanup?: boolean;
  notes: StudyNote[]; studyLog: Record<string, number> }

export const DEFAULT_LOOK: Look = { theme: 'midnight', accent: '#3b6cff', win: '#22c193', loss: '#f0545a', be: '#3b82f6', bgKind: '', bgDim: 0.2, bgBlur: true, blur: 10, glass: 0.36, particles: 'none', motion: true, parallax: true, autoMatch: true, beBand: 0 };

/** Visual salvo pela 1.x/2.0 (só imagem) vira o formato novo. */
function fixLook(l?: Partial<Look>): Look { const x = { ...DEFAULT_LOOK, ...(l ?? {}) }; if (!l?.bgKind && l?.bg) x.bgKind = 'image'; if (l && l.blur === undefined && l.bgBlur === false) x.blur = 0; return x; }

export const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export const emptyData = (): Data => ({
  version: 1,
  firms: FIRMS.map((f) => ({ id: uid(), ...f })),
  accounts: [], trades: [], money: [], investments: [], diary: {},
  setups: [
    { id: uid(), name: 'Rompimento', color: '#6e8bff', rules: ['Rompeu com volume', 'Reteste confirmado', 'Stop atrás da estrutura'] },
    { id: uid(), name: 'Pullback', color: '#22c193', rules: ['Tendência clara no H1', 'Volta à média/zona', 'Gatilho no M5'] },
    { id: uid(), name: 'FVG', color: '#b48cff', rules: ['FVG no tempo maior', 'Entrada no meio do FVG', 'Alvo na liquidez'] },
    { id: uid(), name: 'Varredura de liquidez', color: '#f0a33a', rules: ['Pegou máxima/mínima anterior', 'Mudança de estrutura', 'Entrada no reteste'] },
  ],
  customAssets: [], hiddenApex: [],
  notes: [], studyLog: {},
  settings: { currency: 'USD', monthGoal: 0, maxTradesDay: 3, maxLossDay: 0, name: '', apexSync: true, look: { ...DEFAULT_LOOK },
    checklist: ['Você leu o tempo maior?', 'Tem o FVG / a zona marcada?', 'O stop está atrás da estrutura?', 'Pensou bem nesta entrada antes de entrar?'] },
});

declare global {
  interface Window { tj?: { web?: 'apex' | 'browser'; load: () => Promise<Data | null>; save: (d: Data) => Promise<boolean>; openFile: (f?: unknown) => Promise<{ name: string; text: string } | null>; saveFile: (n: string, t: string) => Promise<boolean>; openDataFolder?: () => Promise<void>; candles?: (url: string) => Promise<unknown>; candleGet?: (id: string) => Promise<unknown>; candlePut?: (id: string, pack: unknown) => Promise<boolean>; candleList?: () => Promise<string[]> } }
}

const LS = 'tj:data';
let data: Data = emptyData();
let ready = false;
const subs = new Set<() => void>();
let saveTimer = 0;

export async function loadData() {
  let loaded: Data | null = null;
  try { loaded = window.tj ? await window.tj.load() : JSON.parse(localStorage.getItem(LS) ?? 'null'); } catch { loaded = null; }
  if (loaded && loaded.version === 1) data = { ...emptyData(), ...loaded, settings: { ...emptyData().settings, ...loaded.settings, look: fixLook(loaded.settings?.look) } };
  // Conserta operações salvas com data vazia ou inválida (antes derrubavam o programa ao abrir).
  const ok = (v?: string) => Boolean(v) && !isNaN(Date.parse(v!));
  data = { ...data, trades: data.trades.map((t) => (ok(t.open) ? { ...t, close: ok(t.close) ? t.close : undefined } : { ...t, open: ok(t.close) ? t.close! : new Date().toISOString(), close: ok(t.close) ? t.close : undefined, notes: `${t.notes ?? ''}${t.notes ? '\n' : ''}(data corrigida: confira o dia e a hora)` })) };
  const before = data;
  data = hideChartAccounts(data);
  ready = true;
  subs.forEach((fn) => fn());
  if (data !== before) persist();
  void initCloud({ get: () => data, put: replaceData, empty: emptyData });
}

/** Troca o diário inteiro (chegou da nuvem, ou outra conta entrou). */
export function replaceData(d: Data) {
  data = { ...emptyData(), ...d, settings: { ...emptyData().settings, ...d.settings, look: fixLook(d.settings?.look) } };
  persist(false);
  subs.forEach((f) => f());
}

/** Corretoras que no Apex servem só de gráfico (Alpha Capital/ACG, OANDA). */
export const CHART_BROKER = /oanda|alpha\s*capital|acg\s*markets|\bacg\b/i;

/** Uma vez só: tira do diário a conta de gráfico que o Apex criou sozinho (sem você mexer nela) e esconde de vez. */
function hideChartAccounts(d: Data): Data {
  if (d.chartCleanup) return d;
  const auto = d.accounts.filter((a) => a.externalId && CHART_BROKER.test(a.externalId) && a.name === a.externalId);
  const ids = new Set(auto.map((a) => a.id));
  return { ...d, chartCleanup: true,
    accounts: d.accounts.filter((a) => !ids.has(a.id)),
    trades: d.trades.filter((t) => !(ids.has(t.accountId) && t.source === 'apex')),
    hiddenApex: [...new Set([...(d.hiddenApex ?? []), ...auto.map((a) => a.externalId!)])] };
}

/** Apaga a conta. Se ela vem do Apex, fica escondida de vez (não volta sozinha) e as operações puxadas dela saem junto. */
export const removeAccount = (id: string) => update((d) => {
  const a = d.accounts.find((x) => x.id === id); const ext = a?.externalId;
  return { ...d, accounts: d.accounts.filter((x) => x.id !== id),
    trades: ext ? d.trades.filter((t) => !(t.accountId === id && t.source === 'apex')) : d.trades,
    hiddenApex: ext ? [...new Set([...d.hiddenApex, ext])] : d.hiddenApex };
});
export const unhideApex = (ext: string) => update((d) => ({ ...d, hiddenApex: d.hiddenApex.filter((x) => x !== ext) }));

function persist(toCloud = true) {
  if (toCloud) queueSync();
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    if (window.tj) void window.tj.save(data);
    else try { localStorage.setItem(LS, JSON.stringify(data)); } catch { /* cheio */ }
  }, 300);
}

export function update(fn: (d: Data) => Data) {
  data = fn(data);
  persist();
  subs.forEach((f) => f());
}
export const getData = () => data;
export function useData(): Data { return useSyncExternalStore((fn) => { subs.add(fn); return () => { subs.delete(fn); }; }, () => data, () => data); }
export const isReady = () => ready;

// atalhos
export const upsert = <K extends 'firms' | 'accounts' | 'trades' | 'money' | 'investments' | 'setups' | 'notes'>(key: K, item: Data[K][number]) =>
  update((d) => { const list = d[key] as { id: string }[]; const i = list.findIndex((x) => x.id === (item as { id: string }).id); const next = i >= 0 ? list.map((x, k) => (k === i ? item : x)) : [...list, item]; return { ...d, [key]: next }; });
export const remove = (key: 'firms' | 'accounts' | 'trades' | 'money' | 'investments' | 'setups' | 'notes', id: string) =>
  update((d) => ({ ...d, [key]: (d[key] as { id: string }[]).filter((x) => x.id !== id) }));

export const setSettings = (p: Partial<Settings>) => update((x) => ({ ...x, settings: { ...x.settings, ...p } }));
export const setLook = (p: Partial<Look>) => update((x) => ({ ...x, settings: { ...x.settings, look: { ...x.settings.look, ...p } } }));
export const todayKey = () => tradingDay(new Date().toISOString());
export const setDiary = (day: string, p: Partial<DiaryDay>) => update((x) => ({ ...x, diary: { ...x.diary, [day]: { ...(x.diary[day] ?? { date: day }), ...p } } }));
export const toggleStar = (id: string) => update((x) => ({ ...x, trades: x.trades.map((t) => (t.id === id ? { ...t, starred: !t.starred } : t)) }));
