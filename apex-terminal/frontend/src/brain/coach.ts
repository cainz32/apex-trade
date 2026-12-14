/** Coach: monta o "pacote do dia" (texto pronto para colar no Claude) com as operações, as revisões e os padrões. */
import type { HistoryTrade } from '../lib/types';
import { loadGuard } from '../lib/guard';
import { MGMT_ERRORS, sessionOf, type BrainAccount, type DayClose, type Playbook, type Review } from './data';
import { dayOf, errorCosts, fmtR, rOf, setupStats } from './stats';
import { diagnose } from './insights';

const hm = (t: number, off: number) => new Date((t - off) * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export function dayPackage(day: string, account: BrainAccount, trades: HistoryTrade[], reviews: Record<string, Review>, days: Record<string, DayClose>, playbook: Playbook, challenge: { goal: number; floor: number; profit: number } | null): string {
  const off = account.offset;
  const list = trades.filter((t) => dayOf(t.close_time, off) === day).sort((a, b) => a.open_time - b.open_time);
  const recent = trades.filter((t) => t.close_time > Date.now() / 1000 - 14 * 86400);
  const g = loadGuard();
  const dc = days[day] ?? {};
  const L: string[] = [];
  L.push(`# Trade Brain Apex: pacote do dia ${day.split('-').reverse().join('/')}`);
  L.push('');
  L.push('Você é meu coach de trading (Smart Money / ICT, índices e ouro, mesa proprietária). Analise o meu dia abaixo com franqueza: o que foi processo bom, o que foi erro, qual padrão se repete nas últimas 2 semanas e UMA regra objetiva para amanhã. Responda em português, curto e direto, em tópicos.');
  L.push('');
  L.push('## Conta e regras');
  L.push(`- Conta: ${account.name}${account.company ? ` (${account.company})` : ''}`);
  if (challenge) L.push(`- Challenge: lucro atual ${challenge.profit.toFixed(2)} · meta ${challenge.goal.toFixed(2)} · piso ${challenge.floor.toFixed(2)}`);
  L.push(`- Guarda-costas: ${g.enabled ? 'ligado' : 'desligado'} · máx. ${g.maxTrades || '∞'} trades/dia · para após ${g.maxLosses || '∞'} losses · pausa ${g.cooldownMin || 0} min após loss${g.maxRisk ? ` · risco máx. US$ ${g.maxRisk}` : ''}`);
  L.push(`- Setups do playbook: ${playbook.setups.join(', ')}`);
  L.push(`- Checklist: ${playbook.checklist.map((c) => c.label).join('; ')}`);
  L.push('');
  L.push(`## Operações do dia (${list.length})`);
  if (!list.length) L.push('Nenhuma operação.');
  list.forEach((t, i) => {
    const r = reviews[t.position];
    L.push('');
    L.push(`### ${i + 1}. ${t.symbol} ${t.type === 'BUY' ? 'compra' : 'venda'} · ${hm(t.open_time, off)} → ${hm(t.close_time, off)} · ${sessionOf(t.open_time, off)}`);
    L.push(`- Entrada ${t.open_price} · stop ${t.sl_initial ?? 'sem stop'} · alvo ${t.tp_initial ?? '—'} · saída ${t.close_price} · lote ${t.volume}`);
    L.push(`- Resultado: US$ ${t.net.toFixed(2)} · ${fmtR(rOf(t))}${typeof t.planned_rr === 'number' ? ` · R:R planejado ${t.planned_rr.toFixed(1)}` : ''}`);
    if (!r?.reviewedAt) { L.push('- (ainda não revisado)'); return; }
    if (r.bias || r.context) L.push(`- Contexto: viés ${r.bias ?? '—'}${r.context ? ` · ${r.context}` : ''}`);
    if (r.setup) L.push(`- Setup: ${r.setup}`);
    const ok = playbook.checklist.filter((c) => r.checklist[c.id] === true).map((c) => c.label);
    const no = playbook.checklist.filter((c) => r.checklist[c.id] === false).map((c) => c.label);
    if (ok.length || no.length) L.push(`- Checklist: ✓ ${ok.join('; ') || '—'} | ✕ ${no.join('; ') || '—'}`);
    const errs = [...r.exec, ...r.mgmt.filter((x) => MGMT_ERRORS.includes(x)), ...r.errors];
    const goods = r.mgmt.filter((x) => !MGMT_ERRORS.includes(x));
    if (errs.length) L.push(`- Erros: ${errs.join('; ')}`);
    if (goods.length) L.push(`- Gestão boa: ${goods.join('; ')}`);
    if (r.mood || r.plan) L.push(`- Estado: ${r.mood ?? '—'} · seguiu o plano: ${r.plan === 'yes' ? 'sim' : r.plan === 'no' ? 'não' : '—'}`);
    if (r.process || r.grade) L.push(`- Veredito: processo ${r.process ?? '—'} · nota ${r.grade ?? '—'}`);
    if (r.lesson) L.push(`- Lição: ${r.lesson}`);
    if (r.exclude) L.push('- (erro operacional: fora das estatísticas)');
  });
  L.push('');
  if (dc.closedAt || dc.good || dc.repeat || dc.cut) {
    L.push('## Meu fechamento do dia');
    if (dc.good) L.push(`- Fiz bem: ${dc.good}`);
    if (dc.repeat) L.push(`- Repito amanhã: ${dc.repeat}`);
    if (dc.cut) L.push(`- Corto: ${dc.cut}`);
    if (dc.discipline) L.push(`- Disciplina: ${dc.discipline}/5`);
    L.push('');
  }
  L.push('## Padrões das últimas 2 semanas');
  const rs = recent.map(rOf).filter((v): v is number => v !== null);
  L.push(`- ${recent.length} trades · resultado US$ ${recent.reduce((s, t) => s + t.net, 0).toFixed(2)} · expectativa ${fmtR(rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null)}`);
  for (const c of errorCosts(recent, reviews).slice(0, 4)) L.push(`- Erro "${c.error}": ${c.n}× · ${fmtR(c.r)} · acerto ${Math.round((c.wins / c.n) * 100)}%`);
  for (const s of setupStats(recent, reviews).slice(0, 4)) L.push(`- Setup "${s.setup}": ${s.n} trades · média ${fmtR(s.avgR)} · acerto ${Math.round(s.win * 100)}%`);
  const dg = diagnose(trades, off, g, 30);
  if (dg.leaks.length || dg.edges.length) {
    L.push('');
    L.push('## Diagnóstico automático do Apex (30 dias, só pelo histórico)');
    for (const i of dg.leaks) L.push(`- Vazamento: ${i.title} (${i.facts.join(' · ')}). Dica do Apex: ${i.tip}`);
    for (const i of dg.edges) L.push(`- Ponto forte: ${i.title} (${i.facts.join(' · ')})`);
  }
  return L.join('\n');
}
