/** Coach do diário: respostas tiradas só dos seus trades, calculadas no PC (sem internet, sem custo). */
import type { Data, Trade } from './store';
import { accountState, breakdown, dayKey, fmtMoney, fmtPct, fmtR, groupBy, hourOf, insights, isLoss, net, sessionOf, summarize, WEEKDAYS, weekdayOf } from './stats';

export interface Answer { title: string; lines: string[]; bars?: { key: string; value: number }[]; pct?: boolean; tone?: 'good' | 'bad' | 'tip' }

export const QUESTIONS = {
  coach: ['Onde estou perdendo mais dinheiro?', 'Segui minhas regras esta semana?', 'Qual é o meu melhor cenário?', 'Como está minha cabeça (psicologia)?', 'Resumo da semana'],
  prop: ['Quão perto estou do saque?', 'Quanto posso perder hoje?', 'As mesas estão me pagando?'],
} as const;

const weekStart = () => { const x = new Date(); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };

function leaks(trades: Trade[], d: Data): Answer {
  const cur = d.settings.currency;
  if (trades.length < 3) return { title: 'Ainda faltam trades', lines: ['Registre pelo menos 5 operações e eu mostro onde o dinheiro está indo embora.'], tone: 'tip' };
  const items: { key: string; value: number }[] = [];
  for (const r of breakdown(trades.filter((t) => t.mistakes.length), (t) => t.mistakes)) if (r.net < 0) items.push({ key: r.key, value: r.net });
  const sorted = [...trades].sort((a, b) => a.open.localeCompare(b.open));
  const after: Trade[] = [];
  for (let i = 1; i < sorted.length; i++) if (dayKey(sorted[i].open) === dayKey(sorted[i - 1].open) && isLoss(sorted[i - 1])) after.push(sorted[i]);
  const a = summarize(after); if (after.length >= 2 && a.net < 0) items.push({ key: 'Trade logo depois de loss', value: a.net });
  const extra: Trade[] = []; for (const l of groupBy(sorted, (t) => dayKey(t.open)).values()) extra.push(...l.slice(d.settings.maxTradesDay || 3));
  const e = summarize(extra); if (extra.length >= 2 && e.net < 0) items.push({ key: `Depois do ${d.settings.maxTradesDay || 3}º trade do dia`, value: e.net });
  const ses = breakdown(trades, (t) => sessionOf(t.open)).filter((r) => r.count >= 3 && r.net < 0).pop(); if (ses) items.push({ key: `Sessão ${ses.key}`, value: ses.net });
  const sym = breakdown(trades, (t) => t.symbol).filter((r) => r.count >= 3 && r.net < 0).pop(); if (sym) items.push({ key: `Ativo ${sym.key}`, value: sym.net });
  const out = trades.filter((t) => t.planFollowed === false); const o = summarize(out); if (out.length >= 2 && o.net < 0) items.push({ key: 'Fora do plano', value: o.net });
  items.sort((x, y) => x.value - y.value);
  if (!items.length) return { title: 'Nenhum vazamento claro', lines: ['Nada está te custando dinheiro de forma repetida. Continue registrando erros e emoções em cada trade para eu achar padrões mais finos.'], tone: 'good' };
  const top = items[0]; const rest = items.slice(1).reduce((s, x) => s + x.value, 0);
  return { title: `${top.key} é o seu maior vazamento`, tone: 'bad', bars: items.slice(0, 6),
    lines: [`Ele custou ${fmtMoney(top.value, cur)}${items.length > 1 && Math.abs(top.value) > Math.abs(rest) ? ', mais do que todos os outros juntos' : ''}.`,
      'Você não perde mais nos setups ruins: perde no que faz depois que algo dá errado.',
      `Regra para a próxima sessão: ${rule(top.key, d)}`] };
}

function rule(k: string, d: Data) {
  if (/depois de loss/i.test(k)) return 'depois de 1 loss, feche a plataforma por 15 minutos. Sem trade de revanche.';
  if (/º trade/i.test(k)) return `no máximo ${d.settings.maxTradesDay || 3} trades por dia. Bateu o limite, acabou.`;
  if (/sessão/i.test(k)) return `não opere a ${k.toLowerCase()} até ter 20 trades de teste nela.`;
  if (/ativo/i.test(k)) return `tire ${k.replace('Ativo ', '')} da sua lista por 2 semanas.`;
  if (/plano/i.test(k)) return 'só entre se o checklist estiver todo marcado.';
  return `antes de cada entrada, pergunte: "isso é ${k.toLowerCase()}?". Se for, não entre.`;
}

function rules(trades: Trade[], d: Data): Answer {
  const cur = d.settings.currency; const w = trades.filter((t) => new Date(t.open) >= weekStart());
  if (!w.length) return { title: 'Sem trades nesta semana', lines: ['Quando você operar, eu confiro plano, limite de trades e perda do dia.'], tone: 'tip' };
  const days = groupBy(w, (t) => dayKey(t.open)); const max = d.settings.maxTradesDay || 0; const ml = d.settings.maxLossDay || 0;
  const over = [...days.entries()].filter(([, l]) => max && l.length > max).map(([k]) => k);
  const lossDays = [...days.entries()].filter(([, l]) => ml && l.reduce((s, t) => s + net(t), 0) < -ml).map(([k]) => k);
  const marked = w.filter((t) => t.planFollowed !== undefined); const ok = marked.filter((t) => t.planFollowed).length;
  const err = w.filter((t) => t.mistakes.length).length;
  const checklistDays = [...days.keys()].filter((k) => (d.diary[k]?.checks?.length ?? 0) >= d.settings.checklist.length && d.settings.checklist.length).length;
  const good = !over.length && !lossDays.length && (!marked.length || ok === marked.length);
  const fmt = (k: string) => new Date(`${k}T12:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit' });
  return { title: good ? 'Sim, semana disciplinada' : 'Quase. Teve furo de regra', tone: good ? 'good' : 'bad',
    lines: [`Plano seguido em ${ok} de ${marked.length || w.length} trades${marked.length ? ` (${fmtPct(ok / marked.length)})` : ''}.`,
      max ? (over.length ? `Passou do limite de ${max} trades em: ${over.map(fmt).join(', ')}.` : `Respeitou o limite de ${max} trades por dia.`) : 'Defina o máximo de trades por dia em Configurações.',
      ml ? (lossDays.length ? `Passou da perda máxima do dia em: ${lossDays.map(fmt).join(', ')}.` : `Nenhum dia passou de ${fmtMoney(-ml, cur)}.`) : 'Defina a perda máxima do dia em Configurações.',
      `${err} trade${err === 1 ? '' : 's'} com erro marcado. Checklist completo em ${checklistDays} de ${days.size} dias.`,
      `Resultado da semana: ${fmtMoney(summarize(w).net, cur, true)}.`] };
}

function best(trades: Trade[], d: Data): Answer {
  const cur = d.settings.currency;
  if (trades.length < 5) return { title: 'Ainda faltam trades', lines: ['Com mais operações eu monto o seu cenário A+.'], tone: 'tip' };
  const pick = (fn: (t: Trade) => string) => breakdown(trades, fn).filter((r) => r.count >= 3 && r.key)[0];
  const parts = [['setup', pick((t) => t.setup ?? '')], ['ativo', pick((t) => t.symbol)], ['sessão', pick((t) => sessionOf(t.open))], ['dia', pick((t) => WEEKDAYS[weekdayOf(t.open)])], ['horário', pick((t) => `${String(hourOf(t.open)).padStart(2, '0')}h`)]] as const;
  const ok = parts.filter(([, r]) => r && r.net > 0);
  if (!ok.length) return { title: 'Nenhum cenário positivo ainda', lines: ['Nenhum grupo com 3+ trades está no lucro. Reduza o risco e foque em um setup só.'], tone: 'bad' };
  return { title: 'Seu cenário A+', tone: 'good', bars: ok.map(([k, r]) => ({ key: `${k}: ${r!.key}`, value: r!.net })),
    lines: ok.map(([k, r]) => `Melhor ${k}: ${r!.key} · ${r!.count} trades · ${fmtPct(r!.winRate)} · ${fmtMoney(r!.net, cur, true)}${r!.avgR !== null ? ` · ${fmtR(r!.avgR)}` : ''}`)
      .concat('Quando esses fatores aparecem juntos, é o trade para pegar com risco cheio.') };
}

function psych(trades: Trade[], d: Data): Answer {
  const cur = d.settings.currency;
  const emo = breakdown(trades.filter((t) => t.emotion), (t) => t.emotion ?? '');
  const moods = Object.values(d.diary).filter((x) => x.mood);
  const lines: string[] = [];
  if (emo.length) { const w = emo[emo.length - 1]; const b = emo[0]; lines.push(`Melhor estado: ${b.key} (${fmtMoney(b.net, cur, true)} em ${b.count}).`); if (w.net < 0) lines.push(`Estado que mais custa: ${w.key} (${fmtMoney(w.net, cur)} em ${w.count}). Se sentir isso, pare.`); }
  else lines.push('Marque a emoção em cada trade para eu ver como sua cabeça aparece nos números.');
  if (moods.length >= 3) {
    const byMood = (ok: (m: number) => boolean) => trades.filter((t) => ok(d.diary[dayKey(t.open)]?.mood ?? 0)).reduce((s, t) => s + net(t), 0);
    lines.push(`Dias de humor bom: ${fmtMoney(byMood((m) => m >= 4), cur, true)}. Dias de humor ruim: ${fmtMoney(byMood((m) => m > 0 && m <= 2), cur, true)}.`);
  }
  const yes = summarize(trades.filter((t) => t.planFollowed === true)); const no = summarize(trades.filter((t) => t.planFollowed === false));
  if (no.count) lines.push(`Seguindo o plano: ${fmtMoney(yes.expectancy, cur, true)} por trade. Fora do plano: ${fmtMoney(no.expectancy, cur, true)}.`);
  return { title: 'Sua cabeça nos números', lines, bars: emo.map((r) => ({ key: r.key, value: r.net })), tone: 'tip' };
}

function week(trades: Trade[], d: Data): Answer {
  const cur = d.settings.currency; const w = trades.filter((t) => new Date(t.open) >= weekStart()); const s = summarize(w);
  if (!w.length) return { title: 'Semana sem trades', lines: ['Nada registrado desde segunda.'], tone: 'tip' };
  const byDay = breakdown(w, (t) => WEEKDAYS[weekdayOf(t.open)]);
  const lesson = Object.values(d.diary).filter((x) => x.lesson && new Date(`${x.date}T12:00`) >= weekStart()).map((x) => x.lesson!).pop();
  return { title: `${fmtMoney(s.net, cur, true)} na semana`, tone: s.net >= 0 ? 'good' : 'bad', bars: byDay.map((r) => ({ key: r.key, value: r.net })),
    lines: [`${s.count} trades · ${s.wins} ganhos · ${s.losses} perdas · ${fmtPct(s.winRate)} de acerto.`, `Melhor trade ${fmtMoney(s.best, cur, true)}, pior ${fmtMoney(s.worst, cur)}.`, ...(lesson ? [`Sua lição anotada: "${lesson}"`] : []),
      ...insights(w, d).slice(0, 2).map((i) => `${i.title}: ${i.text}`)] };
}

function payout(d: Data): Answer {
  const accs = d.accounts.filter((a) => a.status === 'Ativa' && a.phase !== 'Demo' && a.phase !== 'Real');
  if (!accs.length) return { title: 'Nenhuma conta de mesa ativa', lines: ['Cadastre suas contas em Prop firm › Contas com meta e perda máxima.'], tone: 'tip' };
  const lines: string[] = []; const bars: Answer['bars'] = [];
  for (const a of accs) {
    const st = accountState(a, d.trades); const mine = d.trades.filter((t) => t.accountId === a.id);
    const dayNets = [...groupBy(mine, (t) => dayKey(t.open)).values()].map((l) => l.reduce((s, t) => s + net(t), 0));
    const bestDay = Math.max(0, ...dayNets); const cons = st.total > 0 ? bestDay / st.total : 0;
    const left = a.target > 0 ? Math.max(0, a.target - st.total) : 0;
    let txt = `${a.name} (${a.phase}): ${fmtMoney(st.total, a.currency, true)}`;
    if (a.target > 0) txt += left > 0 ? `, faltam ${fmtMoney(left, a.currency)} para a meta` : ', meta batida';
    if (a.consistency && st.total > 0) txt += cons * 100 > a.consistency ? `. Consistência quebrada: melhor dia é ${fmtPct(cons)} do lucro (máx. ${a.consistency}%)` : `. Consistência ok (${fmtPct(cons)} de ${a.consistency}%)`;
    if (a.maxLoss > 0) txt += `. Folga até perder a conta: ${fmtMoney(a.maxLoss + Math.min(0, st.total), a.currency)}`;
    lines.push(`${txt}.`); bars.push({ key: a.name, value: st.targetPct ?? 0 });
  }
  return { title: 'Como estão suas contas', lines, bars, pct: true, tone: 'tip' };
}

function today(d: Data): Answer {
  const accs = d.accounts.filter((a) => a.status === 'Ativa' && a.dailyLoss > 0);
  const cur = d.settings.currency; const t = new Date().toISOString().slice(0, 10);
  const todayNet = d.trades.filter((x) => dayKey(x.open) === t).reduce((s, x) => s + net(x), 0);
  const lines = accs.map((a) => { const st = accountState(a, d.trades); return `${a.name}: pode perder mais ${fmtMoney(Math.max(0, a.dailyLoss + Math.min(0, st.todayNet)), a.currency)} hoje (limite ${fmtMoney(a.dailyLoss, a.currency)}).`; });
  if (d.settings.maxLossDay) lines.push(`Seu limite pessoal: ${fmtMoney(d.settings.maxLossDay, cur)}. Hoje: ${fmtMoney(todayNet, cur, true)}. Sobra ${fmtMoney(Math.max(0, d.settings.maxLossDay + Math.min(0, todayNet)), cur)}.`);
  if (!lines.length) lines.push('Cadastre a perda diária das contas (Prop firm › Contas) ou o seu limite em Configurações.');
  return { title: 'Sua margem de hoje', lines, tone: 'tip' };
}

function firms(d: Data): Answer {
  const cur = d.settings.currency;
  const got = d.money.filter((m) => m.kind === 'Saque recebido').reduce((s, m) => s + m.amount, 0);
  const spent = d.money.filter((m) => ['Custo de avaliação', 'Reset', 'Taxa/assinatura'].includes(m.kind)).reduce((s, m) => s + m.amount, 0);
  if (!got && !spent) return { title: 'Sem lançamentos', lines: ['Lance seus saques e custos de avaliação em Prop firm › Saques e custos.'], tone: 'tip' };
  return { title: got >= spent ? 'Sim, as mesas estão pagando' : 'Ainda não: gastou mais do que recebeu', tone: got >= spent ? 'good' : 'bad',
    lines: [`Recebido: ${fmtMoney(got, cur)}. Gasto: ${fmtMoney(spent, cur)}. Saldo: ${fmtMoney(got - spent, cur, true)}.`, spent ? `Retorno sobre o gasto: ${fmtPct((got - spent) / spent)}.` : ''].filter(Boolean),
    bars: [{ key: 'Recebido', value: got }, { key: 'Gasto', value: -spent }] };
}

export function ask(q: string, trades: Trade[], d: Data): Answer {
  const x = q.toLowerCase();
  if (/saque|payout|perto|meta|consist/.test(x)) return payout(d);
  if (/hoje|posso perder|margem|limite/.test(x)) return today(d);
  if (/mesa|firm|pagando|gast/.test(x)) return firms(d);
  if (/regra|disciplin|plano|segui/.test(x)) return rules(trades, d);
  if (/melhor|a\+|cenário|cenario|onde ganho/.test(x)) return best(trades, d);
  if (/cabeça|cabeca|psico|emo|humor|sinto/.test(x)) return psych(trades, d);
  if (/semana|resumo/.test(x)) return week(trades, d);
  if (/perd|vaza|erro|dinheiro|pior/.test(x)) return leaks(trades, d);
  return { title: 'Pergunte de outro jeito', lines: ['Eu respondo sobre: onde você perde, regras da semana, melhor cenário, psicologia, resumo da semana, saque das mesas e margem de hoje.'], tone: 'tip' };
}
