/** "O trader que você é": lê o histórico real do MT5 e o diário e aponta onde você ganha e onde o dinheiro vaza.
 *  Tudo calculado aqui no computador, a partir dos trades fechados do período. */
import type { HistoryTrade } from './types';
import type { SessionsSettings } from '../components/ChartOverlays';

export interface JournalLike { tags: string[]; rating: number; note: string; mood?: string; plan?: 'yes' | 'no' }

export interface Group { label: string; count: number; net: number; winRate: number; avgR: number | null }
export interface Leak { id: string; title: string; why: string; count: number; net: number; winRate: number; restWinRate: number; netWithout: number; rule?: string }
export interface Profile {
  total: { count: number; net: number };
  sessions: Group[];
  moods: Group[];
  plan: { yes: Group | null; no: Group | null };
  leaks: Leak[];
  strengths: string[];
}

export const MOODS = ['Calmo', 'Confiante', 'Ansioso', 'Com raiva', 'FOMO', 'Cansado'] as const;

const group = (label: string, list: HistoryTrade[]): Group => {
  const wins = list.filter((t) => t.net > 0).length;
  const rs = list.map((t) => t.r_multiple).filter((r): r is number => typeof r === 'number');
  return { label, count: list.length, net: list.reduce((s, t) => s + t.net, 0), winRate: list.length ? (wins / list.length) * 100 : 0, avgR: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null };
};
const money = (v: number) => `${v >= 0 ? '+' : '−'}US$ ${Math.abs(v).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`;
const pct = (v: number) => `${Math.round(v)}%`;

/** Hora de Nova York (minutos do dia) de um horário do servidor. */
function nyMinutes(serverOffset: number) {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return (serverTime: number) => {
    const p: Record<string, string> = {};
    for (const part of fmt.formatToParts(new Date((serverTime - serverOffset) * 1000))) p[part.type] = part.value;
    return (Number(p.hour) % 24) * 60 + Number(p.minute);
  };
}
const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return ((h || 0) % 24) * 60 + (m || 0); };
const inside = (m: number, a: number, b: number) => (a <= b ? m >= a && m < b : m >= a || m < b);

export function buildProfile(trades: HistoryTrade[], journal: Record<string, JournalLike>, serverOffset: number, kz: SessionsSettings, maxTradesPerDay = 3): Profile {
  const chrono = [...trades].sort((a, b) => a.open_time - b.open_time);
  const total = group('Total', chrono);
  const ny = nyMinutes(serverOffset);

  // Sessões pelas suas Killzones (horário de NY da entrada); o resto é "Fora das killzones".
  const kzs = kz.sessions.filter((s) => s.show);
  const sessionOf = (t: HistoryTrade) => { const m = ny(t.open_time); return kzs.find((s) => inside(m, toMin(s.start), toMin(s.end)))?.name ?? 'Fora das killzones'; };
  const sessionNames = [...kzs.map((s) => s.name), 'Fora das killzones'];
  const sessions = sessionNames.map((name) => group(name, chrono.filter((t) => sessionOf(t) === name))).filter((g) => g.count);

  const moods = [...new Set(chrono.map((t) => journal[t.position]?.mood).filter((m): m is string => Boolean(m)))]
    .map((m) => group(m, chrono.filter((t) => journal[t.position]?.mood === m))).sort((a, b) => b.net - a.net);
  const planYes = chrono.filter((t) => journal[t.position]?.plan === 'yes');
  const planNo = chrono.filter((t) => journal[t.position]?.plan === 'no');

  // ---------- Vazamentos ----------
  const leaks: Leak[] = [];
  const leak = (id: string, title: string, why: string, hit: HistoryTrade[], rule?: string) => {
    if (hit.length < 2) return;
    const set = new Set(hit.map((t) => t.position));
    const rest = chrono.filter((t) => !set.has(t.position));
    const g = group(title, hit); const r = group('resto', rest);
    if (g.net >= 0) return; // só aponta o que custou dinheiro
    leaks.push({ id, title, why, count: g.count, net: g.net, winRate: g.winRate, restWinRate: r.winRate, netWithout: total.net - g.net, rule });
  };
  // 1) Vingança: entrou até 15 min depois de fechar um trade no prejuízo.
  const revenge = chrono.filter((t) => chrono.some((p) => p.position !== t.position && p.net < 0 && p.close_time <= t.open_time && t.open_time - p.close_time <= 15 * 60));
  leak('revenge', 'Trade logo depois de um loss', 'entrou até 15 min depois de fechar no prejuízo (vingança / pressa de recuperar)', revenge, 'Pausa de 15 min depois de um loss');
  // 2) Lote/risco acima do normal (1,5× a mediana do período).
  const sizeOf = (t: HistoryTrade) => (typeof t.risk_money === 'number' && t.risk_money > 0 ? t.risk_money : t.volume);
  const sizes = chrono.map(sizeOf).sort((a, b) => a - b);
  const median = sizes.length ? sizes[Math.floor(sizes.length / 2)] : 0;
  leak('oversize', 'Risco acima do seu normal', `risco/lote maior que 1,5× o seu normal do período`, chrono.filter((t) => median > 0 && sizeOf(t) > median * 1.5), 'Risco máximo por trade');
  // 3) Perda além do stop (stop afastado, sem respeitar, ou derrapagem grande).
  leak('beyond', 'Perda maior que o stop', 'fechou perdendo mais de 1R: stop afastado ou não respeitado', chrono.filter((t) => typeof t.r_multiple === 'number' && t.r_multiple < -1.1));
  // 4) Sem stop na entrada.
  leak('nostop', 'Trade sem stop', 'entrou sem stop definido', chrono.filter((t) => t.sl_initial === null), 'Bloquear entrada sem stop');
  // 5) Excesso de trades no dia (do (N+1)º trade do dia em diante).
  const byDay = new Map<number, HistoryTrade[]>();
  for (const t of chrono) { const d = Math.floor(t.open_time / 86400); byDay.set(d, [...(byDay.get(d) ?? []), t]); }
  const extra = [...byDay.values()].flatMap((list) => list.slice(maxTradesPerDay));
  leak('overtrade', `Mais de ${maxTradesPerDay} trades no dia`, `trades do ${maxTradesPerDay + 1}º em diante no mesmo dia`, extra, `Máximo de ${maxTradesPerDay} trades por dia`);
  // 6) Fora do plano (marcado no diário).
  leak('offplan', 'Fora do plano', 'trades que você marcou como "não seguiu o plano"', planNo);
  // 7) Pior sessão, se ela perde dinheiro.
  const worstSession = [...sessions].sort((a, b) => a.net - b.net)[0];
  if (worstSession && worstSession.net < 0 && sessions.length > 1) leak('session', `Operar em ${worstSession.label}`, `entradas em ${worstSession.label}`, chrono.filter((t) => sessionOf(t) === worstSession.label));
  leaks.sort((a, b) => a.net - b.net);

  // ---------- Pontos fortes ----------
  const strengths: string[] = [];
  const bestSession = [...sessions].filter((s) => s.count >= 3).sort((a, b) => b.net - a.net)[0];
  if (bestSession && bestSession.net > 0) strengths.push(`${bestSession.label} é a sua sessão: ${money(bestSession.net)} em ${bestSession.count} trades, acerto ${pct(bestSession.winRate)}.`);
  const tags = [...new Set(chrono.flatMap((t) => journal[t.position]?.tags ?? []))].map((tag) => group(tag, chrono.filter((t) => (journal[t.position]?.tags ?? []).includes(tag)))).filter((g) => g.count >= 3).sort((a, b) => b.net - a.net);
  if (tags[0] && tags[0].net > 0) strengths.push(`Seu melhor setup é "${tags[0].label}": ${money(tags[0].net)} em ${tags[0].count} trades.`);
  const yes = group('Seguiu o plano', planYes);
  if (planYes.length >= 3 && yes.net > 0) strengths.push(`Quando segue o plano: ${money(yes.net)}, acerto ${pct(yes.winRate)}.`);
  const bestMood = moods.find((m) => m.count >= 3 && m.net > 0);
  if (bestMood) strengths.push(`Você opera melhor ${bestMood.label.toLowerCase()}: ${money(bestMood.net)} em ${bestMood.count} trades.`);
  const rs = chrono.map((t) => t.r_multiple).filter((r): r is number => typeof r === 'number');
  const respected = rs.filter((r) => r < 0).every((r) => r >= -1.1);
  if (rs.filter((r) => r < 0).length >= 3 && respected) strengths.push('Você respeita o stop: nenhuma perda passou de 1R.');

  return { total: { count: total.count, net: total.net }, sessions, moods, plan: { yes: planYes.length ? yes : null, no: planNo.length ? group('Fora do plano', planNo) : null }, leaks, strengths };
}
