import { useEffect, useMemo, useState, memo } from 'react';
import type { MutableRefObject, ReactNode } from 'react';
import type { IChartApi, ISeriesApi, Logical } from 'lightweight-charts';
import type { Candle } from '../lib/types';
import { watchChartView } from '../lib/chartView';

/** Estudos ICT e notícias desenhados por cima do gráfico (não recebem clique). */
export interface Studies {
  sessions: boolean;
  levels: boolean;
  fvg: boolean;
  news: boolean;
  /** Aviso (som + notificação) 5 min antes de notícia de alto impacto. */
  newsSound: boolean;
  /** Velas de tempo maior ao lado do preço (HTF). */
  htf: boolean;
}
/** Killzones configuráveis (como o indicador KZ do TV): horário de NY "HH:MM", cor, transparência e preenchimento. */
export interface SessionConfig { name: string; show: boolean; start: string; end: string; color: string; transparency: number; fill: boolean }
export type WmPosition = 'top_left' | 'top_center' | 'top_right' | 'middle_left' | 'middle_center' | 'middle_right' | 'bottom_left' | 'bottom_center' | 'bottom_right';
export type WmSize = 'tiny' | 'small' | 'normal' | 'large' | 'huge';
export const WM_SIZES: Record<WmSize, number> = { tiny: 10, small: 12, normal: 14, large: 19, huge: 27 };
/** O indicador "Killzones em Degraus | WYLLAN FX" (KZ WYLLAN FX), com as mesmas opções do script do TV. */
export interface SessionsSettings {
  lineWidth: number;
  sessions: SessionConfig[];
  midnightLine: boolean; midnightColor: string; midnightWidth: number;
  watermark: { show: boolean; title: string; subtitle: string; position: WmPosition; titleColor: string; titleTrans: number; subtitleColor: string; subtitleTrans: number; titleSize: WmSize; subtitleSize: WmSize };
  info: { showSymbol: boolean; showDate: boolean; position: WmPosition; color: string; trans: number; size: WmSize };
}
export const DEFAULT_SESSIONS: SessionsSettings = {
  lineWidth: 1,
  sessions: [
    { name: 'Ásia', show: true, start: '20:00', end: '00:00', color: '#87a7c0', transparency: 65, fill: true },
    { name: 'Londres', show: true, start: '02:00', end: '05:00', color: '#978bbe', transparency: 70, fill: true },
    { name: 'Nova York', show: true, start: '07:00', end: '10:00', color: '#7db49b', transparency: 70, fill: true },
  ],
  midnightLine: true, midnightColor: '#505050', midnightWidth: 1,
  watermark: { show: true, title: 'WYLLAN FX', subtitle: 'PACIÊNCIA | DISCIPLINA | CORAGEM', position: 'top_center', titleColor: '#808080', titleTrans: 25, subtitleColor: '#808080', subtitleTrans: 45, titleSize: 'large', subtitleSize: 'normal' },
  info: { showSymbol: true, showDate: true, position: 'bottom_center', color: '#808080', trans: 40, size: 'normal' },
};
export function loadSessions(): SessionsSettings {
  try {
    const raw = JSON.parse(localStorage.getItem('apex:sessions:v2') ?? 'null');
    if (!raw || !Array.isArray(raw.sessions)) return DEFAULT_SESSIONS;
    return { ...DEFAULT_SESSIONS, ...raw, watermark: { ...DEFAULT_SESSIONS.watermark, ...(raw.watermark ?? {}) }, info: { ...DEFAULT_SESSIONS.info, ...(raw.info ?? {}) } };
  } catch { return DEFAULT_SESSIONS; }
}
export function saveSessions(value: SessionsSettings): void { try { localStorage.setItem('apex:sessions:v2', JSON.stringify(value)); } catch { /* sem armazenamento */ } }
/** Cor com transparência no padrão do TV (0 = opaca, 100 = invisível). */
export function withTrans(hex: string, trans: number): string {
  const h = hex.replace('#', ''); const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.max(0, Math.min(1, (100 - trans) / 100))})`;
}
const toMinutes = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return ((h || 0) % 24) * 60 + (m || 0); };
const inSession = (minutes: number, start: number, end: number) => (start <= end ? minutes >= start && minutes < end : minutes >= start || minutes < end);

export const DEFAULT_STUDIES: Studies = { sessions: false, levels: false, fvg: false, news: false, newsSound: false, htf: false };

export interface NewsEvent { id: string; time: number; currency: string; impact: string; ff_impact: string | null; title: string }

interface Props {
  chart: IChartApi | null;
  series: ISeriesApi<'Candlestick'> | null;
  wrapper: HTMLDivElement | null;
  bars: MutableRefObject<Candle[]>;
  interval: number;
  /** Horário do servidor − UTC (s): converte para Nova York nas sessões. */
  serverOffset: number;
  symbol: string;
  studies: Studies;
  news: NewsEvent[];
  precision: number;
  revision: number;
  sessionsCfg?: SessionsSettings;
}


const nyParts = (() => {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit' });
  return (utcSeconds: number) => {
    const p: Record<string, string> = {};
    for (const part of fmt.formatToParts(new Date(utcSeconds * 1000))) p[part.type] = part.value;
    return { minutes: (Number(p.hour) % 24) * 60 + Number(p.minute), day: `${p.year}-${p.month}-${p.day}` };
  };
})();

/** Moedas que mexem com o ativo (para filtrar as notícias). */
function currenciesOf(symbol: string): string[] {
  const s = symbol.toUpperCase().replace(/[^A-Z]/g, '');
  const found = ['USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'NZD', 'CHF', 'CNY'].filter((c) => s.includes(c));
  if (/XAU|XAG|GOLD|SILVER|US100|NAS|US500|SPX|US30|DJ|DXY|BTC|ETH|OIL|WTI/.test(s) && !found.includes('USD')) found.push('USD');
  if (/GER|DAX|EU50|FRA/.test(s) && !found.includes('EUR')) found.push('EUR');
  if (/UK100|FTSE/.test(s) && !found.includes('GBP')) found.push('GBP');
  if (/JP225|NIK/.test(s) && !found.includes('JPY')) found.push('JPY');
  return found.length ? found : ['USD'];
}

function ChartOverlays({ chart, series, wrapper, bars, interval, serverOffset, symbol, studies, news, precision, revision, sessionsCfg = DEFAULT_SESSIONS }: Props) {
  const [, setFrame] = useState(0);
  // Acompanha zoom/rolagem/escala (mesma técnica das linhas de ordem).
  useEffect(() => {
    if (!chart || !series) return;
    let last = '';
    return watchChartView(chart, wrapper, () => {
      const range = chart.timeScale().getVisibleLogicalRange();
      const signature = `${range?.from}|${range?.to}|${series.priceToCoordinate(1)}|${series.priceToCoordinate(2)}|${wrapper?.clientWidth}|${wrapper?.clientHeight}`;
      if (signature !== last) { last = signature; setFrame((v) => v + 1); }
    });
  }, [chart, series, wrapper]);

  const list = bars.current;
  const intraday = interval <= 3600;

  // Sessões: blocos contínuos de velas dentro de cada killzone.
  const sessionBlocks = useMemo(() => {
    if (!studies.sessions || !intraday) return [];
    const out: { name: string; color: string; from: number; to: number; high: number; low: number; opacity: number; fill: boolean; highs: number[]; lows: number[] }[] = [];
    const active = sessionsCfg.sessions.filter((item) => item.show).map((item) => ({ ...item, from: toMinutes(item.start), to: toMinutes(item.end), opacity: Math.max(0.03, (100 - item.transparency) / 100) }));
    let current: (typeof out)[number] | null = null;
    for (let i = 0; i < list.length; i++) {
      const ny = nyParts(list[i].time - serverOffset).minutes;
      const s = active.find((item) => inSession(ny, item.from, item.to));
      if (s && current && current.name === s.name && i === current.to + 1) {
        current.to = i; current.high = Math.max(current.high, list[i].high); current.low = Math.min(current.low, list[i].low);
        current.highs.push(current.high); current.lows.push(current.low); continue;
      }
      if (current) out.push(current);
      current = s ? { name: s.name, color: s.color, from: i, to: i, high: list[i].high, low: list[i].low, opacity: s.opacity, fill: s.fill, highs: [list[i].high], lows: [list[i].low] } : null;
    }
    if (current) out.push(current);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studies.sessions, intraday, list.length, list[0]?.time, serverOffset, revision, sessionsCfg]);

  // Linha vertical da meia-noite de NY (em cada dia carregado).
  const midnights = useMemo(() => {
    if (!studies.sessions || !sessionsCfg.midnightLine || !intraday) return [];
    // Como no script: linha no preço de abertura da vela das 00:00 NY, até a última vela daquele dia.
    const out: { from: number; to: number; price: number }[] = [];
    for (let i = 1; i < list.length; i++) {
      const now = nyParts(list[i].time - serverOffset);
      if (now.day === nyParts(list[i - 1].time - serverOffset).day || now.minutes !== 0) continue;
      let end = i;
      while (end + 1 < list.length && nyParts(list[end + 1].time - serverOffset).day === now.day) end++;
      out.push({ from: i, to: end, price: list[i].open });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studies.sessions, sessionsCfg.midnightLine, intraday, list.length, list[0]?.time, serverOffset, revision]);

  // Níveis: dia/semana anteriores pelo dia do servidor (o mesmo do D1 do MT5) e a abertura da meia-noite de NY.
  const levels = useMemo(() => {
    if (!studies.levels || !intraday || list.length < 3) return [];
    const dayOf = (t: number) => Math.floor(t / 86400);
    const weekOf = (t: number) => Math.floor((dayOf(t) + 3) / 7); // semana começando na segunda
    const lastDay = dayOf(list[list.length - 1].time);
    const lastWeek = weekOf(list[list.length - 1].time);
    let pdh = -Infinity; let pdl = Infinity; let pdStart = -1;
    let pwh = -Infinity; let pwl = Infinity; let pwStart = -1;
    const prevDay = (() => { for (let i = list.length - 1; i >= 0; i--) if (dayOf(list[i].time) < lastDay) return dayOf(list[i].time); return null; })();
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (prevDay !== null && dayOf(b.time) === prevDay) { if (pdStart < 0) pdStart = i; pdh = Math.max(pdh, b.high); pdl = Math.min(pdl, b.low); }
      if (weekOf(b.time) === lastWeek - 1) { if (pwStart < 0) pwStart = i; pwh = Math.max(pwh, b.high); pwl = Math.min(pwl, b.low); }
    }
    const out: { label: string; price: number; from: number; color: string }[] = [];
    if (pdStart >= 0) out.push({ label: 'PDH', price: pdh, from: pdStart, color: '#3fd3a4' }, { label: 'PDL', price: pdl, from: pdStart, color: '#f65d6f' });
    if (pwStart >= 0) out.push({ label: 'PWH', price: pwh, from: pwStart, color: '#2fa585' }, { label: 'PWL', price: pwl, from: pwStart, color: '#c9485a' });
    // Abertura da meia-noite de NY (do dia mais recente).
    for (let i = list.length - 1; i > 0; i--) {
      const now = nyParts(list[i].time - serverOffset); const before = nyParts(list[i - 1].time - serverOffset);
      if (now.day !== before.day) { out.push({ label: 'Meia-noite NY', price: list[i].open, from: i, color: '#8fc4ff' }); break; }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studies.levels, intraday, list.length, list[0]?.time, serverOffset, revision]);

  // FVG automático: buraco entre a vela 1 e a 3; some quando o preço preenche.
  const fvgs = useMemo(() => {
    if (!studies.fvg || list.length < 20) return [];
    const start = Math.max(2, list.length - 400);
    const avg = list.slice(start).reduce((sum, b) => sum + (b.high - b.low), 0) / Math.max(1, list.length - start);
    const out: { from: number; to: number; top: number; bottom: number; bull: boolean }[] = [];
    for (let i = start; i < list.length; i++) {
      const a = list[i - 2]; const c = list[i];
      const bull = c.low > a.high && c.low - a.high >= avg * 0.3;
      const bear = c.high < a.low && a.low - c.high >= avg * 0.3;
      if (!bull && !bear) continue;
      const top = bull ? c.low : a.low; const bottom = bull ? a.high : c.high;
      let to = -1;
      for (let j = i + 1; j < list.length; j++) { if (bull ? list[j].low <= bottom : list[j].high >= top) { to = j; break; } }
      if (to === -1) out.push({ from: i - 1, to, top, bottom, bull });
    }
    return out.slice(-6);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studies.fvg, list.length, list[0]?.time, revision]);

  const relevantNews = useMemo(() => {
    if (!studies.news || !list.length) return [];
    const ccy = currenciesOf(symbol);
    return news.filter((e) => ccy.includes(e.currency) && (e.ff_impact ?? e.impact) === 'high');
  }, [studies.news, news, symbol, list.length]);

  if (!chart || !series || !wrapper || !list.length) return null;
  const left = chart.priceScale('left').width();
  const width = chart.timeScale().width();
  const height = wrapper.clientHeight - chart.timeScale().height();
  // logicalToCoordinate só aceita velas inteiras (frações viram 0): interpola entre a vela de antes e a de depois.
  const xOf = (index: number) => {
    const scale = chart.timeScale();
    const i0 = Math.floor(index); const f = index - i0;
    const a = scale.logicalToCoordinate(i0 as Logical);
    if (a === null) return null;
    if (f === 0) return a + left;
    const b = scale.logicalToCoordinate((i0 + 1) as Logical);
    return (b === null ? a : a + (b - a) * f) + left;
  };
  const yOf = (price: number) => series.priceToCoordinate(price);
  const lastIndex = list.length - 1;
  const fmt = (p: number) => p.toFixed(precision);
  const parts: ReactNode[] = [];

  for (const [k, b] of sessionBlocks.entries()) {
    const x0 = xOf(b.from - 0.5); const x1 = xOf(b.to + 0.5);
    if (x0 === null || x1 === null || x1 < left || x0 > left + width) continue;
    // "Killzones em Degraus": máxima e mínima acumuladas vela a vela (steplinebr) e a área entre elas.
    let top = ''; let bottom = ''; let ok = true;
    for (let j = 0; j < b.highs.length; j++) {
      const xa = xOf(b.from + j - 0.5); const xb = xOf(b.from + j + 0.5); const yh = yOf(b.highs[j]); const yl = yOf(b.lows[j]);
      if (xa === null || xb === null || yh === null || yl === null) { ok = false; break; }
      top += `${j ? 'L' : 'M'}${xa.toFixed(1)},${yh.toFixed(1)}H${xb.toFixed(1)}`;
      bottom = `L${xb.toFixed(1)},${yl.toFixed(1)}H${xa.toFixed(1)}` + bottom;
    }
    if (!ok) continue;
    const bottomLine = 'M' + bottom.slice(1);
    if (b.fill) parts.push(<path key={`sf${k}`} d={`${top}${bottom}Z`} fill={b.color} fillOpacity={b.opacity} stroke="none" />);
    parts.push(<path key={`sh${k}`} d={top} fill="none" stroke={b.color} strokeWidth={sessionsCfg.lineWidth} />);
    parts.push(<path key={`sl${k}`} d={bottomLine} fill="none" stroke={b.color} strokeWidth={sessionsCfg.lineWidth} />);
  }
  for (const [k, m] of midnights.entries()) {
    const xa = xOf(m.from - 0.5); const xb = xOf(m.to + 0.5); const y = yOf(m.price);
    if (xa === null || xb === null || y === null || xb < left || xa > left + width) continue;
    parts.push(<line key={`m${k}`} x1={xa} x2={xb} y1={y} y2={y} stroke={sessionsCfg.midnightColor} strokeWidth={sessionsCfg.midnightWidth} />);
  }
  for (const [k, f] of fvgs.entries()) {
    const x0 = xOf(f.from - 0.5); const yTop = yOf(f.top); const yBottom = yOf(f.bottom);
    if (x0 === null || yTop === null || yBottom === null) continue;
    if (yBottom < 0 || yTop > height) continue; // fora da tela
    const x1 = Math.min(left + width, xOf(Math.min(lastIndex, f.from + 30) + 0.5) ?? left + width);
    if (x0 > x1) continue;
    parts.push(<rect key={`f${k}`} x={x0} y={yTop} width={Math.max(1, x1 - x0)} height={Math.max(1, yBottom - yTop)} fill={f.bull ? '#3fd3a4' : '#f65d6f'} fillOpacity={0.12} stroke={f.bull ? '#3fd3a4' : '#f65d6f'} strokeOpacity={0.35} />);
    parts.push(<text key={`ft${k}`} x={x1 - 6} y={(yTop + yBottom) / 2 + 3} textAnchor="end" fill={f.bull ? '#3fd3a4' : '#f65d6f'} fontSize={9} opacity={0.9} fontFamily="Inter, sans-serif">FVG</text>);
  }
  for (const [k, l] of levels.entries()) {
    const x0 = Math.max(left, xOf(l.from) ?? left); const y = yOf(l.price);
    if (y === null) continue;
    parts.push(<line key={`l${k}`} x1={x0} x2={left + width} y1={y} y2={y} stroke={l.color} strokeWidth={1} strokeDasharray={l.label.startsWith('Meia') ? '2 3' : '6 4'} opacity={0.8} />);
    parts.push(<text key={`lt${k}`} x={left + width - 6} y={y - 4} textAnchor="end" fill={l.color} fontSize={10} fontFamily="Inter, sans-serif">{l.label} {fmt(l.price)}</text>);
  }
  for (const e of relevantNews) {
    const logical = lastIndex + (e.time - list[lastIndex].time) / interval;
    if (logical < 0) continue;
    const x = xOf(logical);
    if (x === null || x < left || x > left + width) continue;
    parts.push(<g key={`n${e.id}`}><line x1={x} x2={x} y1={0} y2={height} stroke="#f65d6f" strokeWidth={1} strokeDasharray="4 4" opacity={0.7} />
      <rect x={x - 11} y={height - 22} width={22} height={16} rx={4} fill="#f65d6f" /><text x={x} y={height - 10} textAnchor="middle" fill="#fff" fontSize={9} fontWeight={700} fontFamily="Inter, sans-serif">{e.currency}</text>
      <title>{`${e.currency} · ${e.title}`}</title></g>);
  }
  // Marca-d'água do indicador (nome + frase; ativo | período e data de NY).
  const wm = sessionsCfg.watermark; const info = sessionsCfg.info;
  const showWm = studies.sessions && wm.show && (wm.title || wm.subtitle);
  const tfText = interval < 86400 ? `${interval / 60}m` : interval === 86400 ? 'D' : interval === 604800 ? 'W' : 'M';
  const lastNy = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/New_York', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date((list[lastIndex].time - serverOffset) * 1000));
  const showInfo = studies.sessions && (info.showSymbol || info.showDate);
  const place = (pos: WmPosition) => { const [v, h] = pos.split('_'); return { left, width, height, alignItems: h === 'left' ? 'flex-start' : h === 'right' ? 'flex-end' : 'center', justifyContent: v === 'top' ? 'flex-start' : v === 'bottom' ? 'flex-end' : 'center' } as const; };
  if (!parts.length && !showWm && !showInfo) return null;
  return (
    <>
      {parts.length > 0 && <svg className="chart-overlays" width="100%" height="100%">
        <defs><clipPath id={`ov-${symbol}`}><rect x={left} y={0} width={width} height={height} /></clipPath></defs>
        <g clipPath={`url(#ov-${symbol})`}>{parts}</g>
      </svg>}
      {showWm && <div className="kz-wm" style={place(wm.position)}>
        {wm.title && <b style={{ color: withTrans(wm.titleColor, wm.titleTrans), fontSize: WM_SIZES[wm.titleSize] }}>{wm.title}</b>}
        {wm.subtitle && <span style={{ color: withTrans(wm.subtitleColor, wm.subtitleTrans), fontSize: WM_SIZES[wm.subtitleSize] }}>{wm.subtitle}</span>}
      </div>}
      {showInfo && <div className="kz-wm" style={place(info.position)}>
        {info.showSymbol && <span style={{ color: withTrans(info.color, info.trans), fontSize: WM_SIZES[info.size] }}>{symbol} | {tfText}</span>}
        {info.showDate && <span style={{ color: withTrans(info.color, info.trans), fontSize: WM_SIZES[info.size] }}>{lastNy}</span>}
      </div>}
    </>
  );
}

// Só redesenha quando muda algo dele (vela nova, vista do gráfico, estudos) — não a cada tick.
export default memo(ChartOverlays);
