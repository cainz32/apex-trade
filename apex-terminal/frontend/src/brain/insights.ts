/** Diagnóstico automático (Apex 2.0): lê só o histórico do MT5 (sem precisar revisar) e aponta, com números,
 *  o que te faz perder dinheiro e o que funciona. Cada achado vem com UMA dica objetiva e, quando dá,
 *  um botão que transforma a dica em regra do Guarda-costas. */
import type { HistoryTrade } from '../lib/types';
import type { GuardSettings } from '../lib/guard';
import { sessionOf } from './data';
import { dayOf, rOf } from './stats';

export interface Agg { n: number; wins: number; net: number; r: number; rN: number }
export interface Insight {
  id: string;
  kind: 'leak' | 'edge';
  title: string;
  /** Números que sustentam o achado (chips). */
  facts: string[];
  tip: string;
  /** Impacto em US$ (negativo = quanto custou; positivo = quanto rendeu). */
  money: number;
  r: number | null;
  n: number;
  /** Trades envolvidos (para "e se tivesse seguido a regra"). */
  positions: number[];
  /** Regra do Guarda-costas que resolve. */
  guard?: { label: string; patch: Partial<GuardSettings> };
}

const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const money = (v: number) => `${v >= 0 ? '+' : '−'}US$ ${Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
const rTxt = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })}R`;
const pct = (a: number, b: number) => `${b ? Math.round((a / b) * 100) : 0}%`;
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

export function agg(list: HistoryTrade[]): Agg {
  const out: Agg = { n: 0, wins: 0, net: 0, r: 0, rN: 0 };
  for (const t of list) { out.n += 1; out.wins += t.net > 0 ? 1 : 0; out.net += t.net; const r = rOf(t); if (r !== null) { out.r += r; out.rN += 1; } }
  return out;
}
const facts = (a: Agg) => [`${a.n} trades`, money(a.net), ...(a.rN ? [rTxt(a.r)] : []), `${pct(a.wins, a.n)} de acerto`];
const localHour = (serverTime: number, offset: number) => new Date((serverTime - offset) * 1000).getHours();
const hourLabel = (h: number) => `${h}h às ${(h + 1) % 24}h`;

function groupBy(list: HistoryTrade[], key: (t: HistoryTrade) => string | null) {
  const map = new Map<string, HistoryTrade[]>();
  for (const t of list) { const k = key(t); if (k === null) continue; map.set(k, [...(map.get(k) ?? []), t]); }
  return map;
}

/** Pior e melhor grupo (mínimo de trades para não tirar conclusão de 2 operações). */
function extremes(list: HistoryTrade[], key: (t: HistoryTrade) => string | null, min = 4) {
  const rows = Array.from(groupBy(list, key), ([k, ts]) => ({ k, ts, a: agg(ts) })).filter((x) => x.a.n >= min);
  rows.sort((x, y) => x.a.net - y.a.net);
  return { worst: rows[0] ?? null, best: rows[rows.length - 1] ?? null, rows };
}

export interface Diagnosis { total: Agg; leaks: Insight[]; edges: Insight[]; tomorrow: Insight | null; ifFollowed: number | null; byHour: { h: number; a: Agg }[] }

export function diagnose(all: HistoryTrade[], offset: number, guard: GuardSettings, days: number, nowSec = Date.now() / 1000): Diagnosis {
  const trades = all.filter((t) => t.close_time >= nowSec + offset - days * 86400).sort((a, b) => a.open_time - b.open_time);
  const total = agg(trades);
  const leaks: Insight[] = []; const edges: Insight[] = [];
  const byHour = Array.from(groupBy(trades, (t) => String(localHour(t.open_time, offset))), ([h, ts]) => ({ h: Number(h), a: agg(ts) })).sort((a, b) => a.h - b.h);
  if (trades.length < 5) return { total, leaks, edges, tomorrow: null, ifFollowed: null, byHour };

  // 1) Horário
  const hours = extremes(trades, (t) => String(localHour(t.open_time, offset)));
  if (hours.worst && hours.worst.a.net < 0 && hours.worst.a.wins / hours.worst.a.n < 0.45) {
    const h = Number(hours.worst.k);
    const good = hours.rows.filter((x) => x.a.net > 0).sort((a, b) => b.a.net - a.a.net).slice(0, 2).map((x) => hourLabel(Number(x.k)));
    leaks.push({ id: 'hour', kind: 'leak', title: `Das ${hourLabel(h)} você perde dinheiro.`, facts: facts(hours.worst.a), money: hours.worst.a.net, r: hours.worst.a.rN ? hours.worst.a.r : null, n: hours.worst.a.n, positions: hours.worst.ts.map((t) => t.position),
      tip: `Não abra operação das ${hourLabel(h)}.${good.length ? ` Seus melhores horários: ${good.join(' e ')}.` : ''}` });
  }
  if (hours.best && hours.best.a.net > 0 && hours.best.a.wins / hours.best.a.n >= 0.5) {
    edges.push({ id: 'hour+', kind: 'edge', title: `Seu melhor horário: das ${hourLabel(Number(hours.best.k))}.`, facts: facts(hours.best.a), money: hours.best.a.net, r: hours.best.a.rN ? hours.best.a.r : null, n: hours.best.a.n, positions: [], tip: 'Concentre suas entradas nesse horário.' });
  }

  // 2) Dia da semana
  const wd = extremes(trades, (t) => String(new Date((t.open_time - offset) * 1000).getDay()));
  if (wd.worst && wd.worst.a.net < 0 && wd.worst.a.wins / wd.worst.a.n < 0.45) {
    const name = WEEKDAYS[Number(wd.worst.k)];
    leaks.push({ id: 'weekday', kind: 'leak', title: `Na ${name} o resultado é ruim.`, facts: facts(wd.worst.a), money: wd.worst.a.net, r: wd.worst.a.rN ? wd.worst.a.r : null, n: wd.worst.a.n, positions: wd.worst.ts.map((t) => t.position),
      tip: `Na ${name}, opere com metade do risco ou só observe.` });
  }

  // 3) Ativo
  const sym = extremes(trades, (t) => t.symbol.replace(/[._-].*$/, '').toUpperCase());
  if (sym.worst && sym.worst.a.net < 0 && sym.rows.length > 1) {
    leaks.push({ id: 'symbol', kind: 'leak', title: `${sym.worst.k} está tirando o seu resultado.`, facts: facts(sym.worst.a), money: sym.worst.a.net, r: sym.worst.a.rN ? sym.worst.a.r : null, n: sym.worst.a.n, positions: sym.worst.ts.map((t) => t.position),
      tip: `Tire ${sym.worst.k} do seu dia até ter um setup claro nele.${sym.best && sym.best.a.net > 0 ? ` Foque em ${sym.best.k}.` : ''}` });
  }
  if (sym.best && sym.best.a.net > 0) edges.push({ id: 'symbol+', kind: 'edge', title: `${sym.best.k} é onde você ganha.`, facts: facts(sym.best.a), money: sym.best.a.net, r: sym.best.a.rN ? sym.best.a.r : null, n: sym.best.a.n, positions: [], tip: `Faça de ${sym.best.k} o seu ativo principal.` });

  // 4) Depois de um loss (vingança)
  const pause = Math.max(10, guard.cooldownMin || 15);
  const revenge: HistoryTrade[] = [];
  for (const t of trades) {
    const lastLoss = trades.filter((x) => x.net < 0 && x.close_time <= t.open_time && t.open_time - x.close_time <= pause * 60 && x.position !== t.position);
    if (lastLoss.length) revenge.push(t);
  }
  const rv = agg(revenge); const calm = agg(trades.filter((t) => !revenge.includes(t)));
  if (rv.n >= 3 && rv.net < 0) {
    leaks.push({ id: 'revenge', kind: 'leak', title: `Entrar logo depois de um loss está te custando caro.`, facts: [...facts(rv), `fora disso: ${pct(calm.wins, calm.n)} de acerto`], money: rv.net, r: rv.rN ? rv.r : null, n: rv.n, positions: revenge.map((t) => t.position),
      tip: `Depois de um loss, espere ${Math.max(20, pause)} minutos antes da próxima entrada.`, guard: guard.enabled && guard.cooldownMin >= 20 ? undefined : { label: `Ligar pausa de ${Math.max(20, pause)} min depois de loss`, patch: { enabled: true, cooldownMin: Math.max(20, pause) } } });
  }

  // 5) Excesso de trades: 3ª operação do dia em diante
  const byDay = groupBy(trades, (t) => dayOf(t.open_time, offset));
  const late: HistoryTrade[] = []; const early: HistoryTrade[] = [];
  for (const list of byDay.values()) list.forEach((t, i) => (i >= 2 ? late : early).push(t));
  const la = agg(late); const ea = agg(early);
  if (la.n >= 4 && la.net < 0) {
    leaks.push({ id: 'overtrade', kind: 'leak', title: `Da 3ª operação do dia em diante você devolve o que ganhou.`, facts: [...facts(la), `1ª e 2ª: ${money(ea.net)}`], money: la.net, r: la.rN ? la.r : null, n: la.n, positions: late.map((t) => t.position),
      tip: 'No máximo 2 operações por dia.', guard: guard.enabled && guard.maxTrades > 0 && guard.maxTrades <= 2 ? undefined : { label: 'Limitar a 2 entradas por dia', patch: { enabled: true, maxTrades: 2 } } });
  }

  // 6) Sem stop
  const noStop = trades.filter((t) => !t.sl_initial);
  const ns = agg(noStop);
  if (ns.n >= 2 && ns.net < 0) {
    leaks.push({ id: 'nostop', kind: 'leak', title: `Operações sem stop no MT5.`, facts: facts(ns), money: ns.net, r: null, n: ns.n, positions: noStop.map((t) => t.position),
      tip: 'Toda entrada sai com stop. A boleta do Apex já manda o stop junto.', guard: guard.enabled && guard.requireStop ? undefined : { label: 'Bloquear entrada sem stop', patch: { enabled: true, requireStop: true } } });
  }

  // 7) Perdas maiores que o stop (stop afastado, sem stop, derrapagem)
  const deep = trades.filter((t) => { const r = rOf(t); return r !== null && r < -1.15; });
  if (deep.length >= 2) {
    const extra = deep.reduce((s, t) => s + ((rOf(t) ?? 0) + 1), 0);
    const extraMoney = deep.reduce((s, t) => s + (t.risk_money ? t.net + t.risk_money : 0), 0);
    leaks.push({ id: 'deep', kind: 'leak', title: `Perdas maiores que o stop planejado.`, facts: [`${deep.length} trades`, `${rTxt(extra)} além do −1R`, ...(extraMoney < 0 ? [money(extraMoney)] : [])], money: extraMoney < 0 ? extraMoney : deep.reduce((s, t) => s + t.net, 0) * 0.3, r: extra, n: deep.length, positions: deep.map((t) => t.position),
      tip: 'Stop nunca se afasta. Se mudou de ideia, saia. Perda máxima por trade = 1R.' });
  }

  // 8) Sai cedo nos ganhos
  const winners = trades.filter((t) => t.net > 0 && typeof t.planned_rr === 'number' && t.planned_rr > 0 && rOf(t) !== null);
  const early_ = winners.filter((t) => (rOf(t) ?? 0) < (t.planned_rr ?? 0) * 0.6);
  if (winners.length >= 4 && early_.length / winners.length >= 0.5) {
    const avgGot = early_.reduce((s, t) => s + (rOf(t) ?? 0), 0) / early_.length;
    const avgPlan = early_.reduce((s, t) => s + (t.planned_rr ?? 0), 0) / early_.length;
    const missed = early_.reduce((s, t) => s + ((t.planned_rr ?? 0) - (rOf(t) ?? 0)), 0);
    leaks.push({ id: 'early', kind: 'leak', title: `Você sai cedo das operações que estão dando certo.`, facts: [`${early_.length} de ${winners.length} ganhos`, `média ${rTxt(avgGot)} com alvo de ${rTxt(avgPlan).replace('+', '')}`, `${rTxt(-missed).replace('−', '')} deixados na mesa`], money: 0, r: -missed, n: early_.length, positions: [],
      tip: 'Deixe o alvo trabalhar. Se quiser garantir, faça parcial de 50% em 1R e leve o resto ao alvo.' });
  }

  // 9) Segura perdedor mais que vencedor
  const dur = (t: HistoryTrade) => Math.max(0, t.close_time - t.open_time) / 60;
  const lossD = median(trades.filter((t) => t.net < 0).map(dur)); const winD = median(trades.filter((t) => t.net > 0).map(dur));
  if (lossD !== null && winD !== null && trades.filter((t) => t.net < 0).length >= 4 && lossD > winD * 1.6 && lossD - winD >= 5) {
    leaks.push({ id: 'hold', kind: 'leak', title: `Você segura o perdedor e corta o vencedor.`, facts: [`perdedor: ${Math.round(lossD)} min`, `vencedor: ${Math.round(winD)} min`], money: 0, r: null, n: trades.length, positions: [],
      tip: 'Quando o trade vai contra, o stop resolve. Não espere "voltar".' });
  }

  // 10) Risco acima do normal
  const risks = trades.map((t) => t.risk_money).filter((v): v is number => typeof v === 'number' && v > 0);
  const med = median(risks);
  if (med) {
    const big = trades.filter((t) => (t.risk_money ?? 0) > med * 1.5);
    const ba = agg(big);
    if (ba.n >= 3 && ba.net < 0) {
      const cap = Math.round(med * 1.2);
      leaks.push({ id: 'risk', kind: 'leak', title: `Quando você aumenta o risco, perde.`, facts: [...facts(ba), `risco normal: US$ ${Math.round(med)}`], money: ba.net, r: ba.rN ? ba.r : null, n: ba.n, positions: big.map((t) => t.position),
        tip: `Risco fixo por trade. Nada acima de US$ ${cap}.`, guard: guard.enabled && guard.maxRisk > 0 && guard.maxRisk <= cap ? undefined : { label: `Risco máximo de US$ ${cap} por trade`, patch: { enabled: true, maxRisk: cap } } });
    }
  }

  // 11) Dia seguinte a um dia ruim
  const dayNet = Array.from(groupBy(trades, (t) => dayOf(t.close_time, offset)), ([d, ts]) => ({ d, net: agg(ts).net, ts })).sort((a, b) => a.d.localeCompare(b.d));
  const medRisk = med ?? Math.abs(median(trades.filter((t) => t.net < 0).map((t) => t.net)) ?? 0);
  const after = dayNet.filter((_x, i) => i > 0 && dayNet[i - 1].net < -2 * medRisk && medRisk > 0);
  const aa = { n: after.reduce((s, x) => s + x.ts.length, 0), net: after.reduce((s, x) => s + x.net, 0) };
  if (after.length >= 2 && aa.net < 0) {
    leaks.push({ id: 'tilt', kind: 'leak', title: `Depois de um dia ruim, o dia seguinte também é.`, facts: [`${after.length} dias`, `${aa.n} trades`, money(aa.net)], money: aa.net, r: null, n: aa.n, positions: after.flatMap((x) => x.ts.map((t) => t.position)),
      tip: 'Dia seguinte a um dia vermelho: metade do risco e no máximo 1 operação.' });
  }

  // 12) Sessão (killzones)
  const ses = extremes(trades, (t) => sessionOf(t.open_time, offset));
  if (ses.worst && ses.worst.a.net < 0 && ses.rows.length > 1 && !leaks.some((l) => l.id === 'hour' && l.positions.length === ses.worst!.ts.length)) {
    leaks.push({ id: 'session', kind: 'leak', title: `${ses.worst.k}: resultado negativo.`, facts: facts(ses.worst.a), money: ses.worst.a.net, r: ses.worst.a.rN ? ses.worst.a.r : null, n: ses.worst.a.n, positions: ses.worst.ts.map((t) => t.position),
      tip: ses.best && ses.best.a.net > 0 ? `Opere só em ${ses.best.k}.` : `Evite operar em ${ses.worst.k}.` });
  }
  if (ses.best && ses.best.a.net > 0 && ses.rows.length > 1) edges.push({ id: 'session+', kind: 'edge', title: `${ses.best.k} é a sua sessão.`, facts: facts(ses.best.a), money: ses.best.a.net, r: ses.best.a.rN ? ses.best.a.r : null, n: ses.best.a.n, positions: [], tip: 'Monte o seu dia em volta dela.' });

  // 13) Compra x venda
  const buys = agg(trades.filter((t) => t.type === 'BUY')); const sells = agg(trades.filter((t) => t.type === 'SELL'));
  if (buys.n >= 5 && sells.n >= 5) {
    const [bad, good, badName, goodName] = buys.net < sells.net ? [buys, sells, 'compras', 'vendas'] : [sells, buys, 'vendas', 'compras'];
    if (bad.net < 0 && good.net > 0) leaks.push({ id: 'side', kind: 'leak', title: `Suas ${badName} perdem; as ${goodName} ganham.`, facts: [`${badName}: ${money(bad.net)} (${pct(bad.wins, bad.n)})`, `${goodName}: ${money(good.net)} (${pct(good.wins, good.n)})`], money: bad.net, r: bad.rN ? bad.r : null, n: bad.n,
      positions: trades.filter((t) => (t.type === 'BUY') === (badName === 'compras')).map((t) => t.position), tip: `Nas ${badName}, exija o checklist completo ou faça só ${goodName} nesta fase.` });
  }

  // 1ª operação do dia (borda)
  const first = agg(Array.from(byDay.values()).map((l) => l[0]));
  if (first.n >= 4 && first.net > 0 && first.wins / first.n >= 0.5) edges.push({ id: 'first+', kind: 'edge', title: 'A sua 1ª operação do dia é a melhor.', facts: facts(first), money: first.net, r: first.rN ? first.r : null, n: first.n, positions: [], tip: 'Bateu a meta na 1ª? Encerre o dia.' });

  // Ordem: o que mais custa, com peso para o que é mais acionável (horário, vingança, excesso, risco)
  // do que o genérico (sessão, dia da semana). Achados com as mesmas operações aparecem uma vez só.
  const WEIGHT: Record<string, number> = { revenge: 1.15, overtrade: 1.15, risk: 1.1, nostop: 1.1, hour: 1.05, symbol: 1, deep: 1, tilt: 0.9, side: 0.9, weekday: 0.85, session: 0.8 };
  const money_ = leaks.filter((l) => l.money < 0).sort((a, b) => a.money * (WEIGHT[a.id] ?? 1) - b.money * (WEIGHT[b.id] ?? 1));
  const kept: Insight[] = [];
  for (const l of money_) {
    const mine = new Set(l.positions);
    const dup = kept.some((k) => { if (!mine.size || !k.positions.length) return false; const inter = k.positions.filter((p) => mine.has(p)).length; return inter / Math.min(mine.size, k.positions.length) > 0.6; });
    if (!dup) kept.push(l);
  }
  const behavior = leaks.filter((l) => l.money >= 0);
  const finalLeaks = [...kept.slice(0, 5), ...behavior.slice(0, 2)];
  const goodEdges = edges.filter((e) => e.money > 0 && (e.r === null || e.r >= 0)).sort((a, b) => b.money - a.money);
  const top = kept.filter((l) => l.positions.length).slice(0, 3);
  const flagged = new Set(top.flatMap((l) => l.positions));
  const ifFollowed = top.length ? trades.filter((t) => !flagged.has(t.position)).reduce((s, t) => s + t.net, 0) : null;
  return { total, leaks: finalLeaks, edges: goodEdges.slice(0, 3), tomorrow: kept[0] ?? behavior[0] ?? null, ifFollowed, byHour };
}
