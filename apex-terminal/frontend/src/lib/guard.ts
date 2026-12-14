/** Guarda-costas: regras de disciplina que o Apex cumpre por você antes de cada entrada (por cima da trava da
 *  BoletaRisco no MT5). Valem para todas as contas; contadas por conta, no dia do servidor da corretora. */
import type { HistoryTrade } from './types';

export interface GuardSettings {
  enabled: boolean;
  /** Máximo de entradas por dia (0 = sem limite). */
  maxTrades: number;
  /** Para de operar no dia depois de N trades perdedores (0 = sem limite). */
  maxLosses: number;
  /** Pausa (min) depois de fechar um trade no prejuízo (0 = sem pausa). */
  cooldownMin: number;
  /** Risco máximo por trade em US$ (0 = sem limite). */
  maxRisk: number;
  /** Não deixa entrar sem stop. */
  requireStop: boolean;
  /** Checklist antes de cada entrada (pede confirmação marcando todos). */
  checklistOn: boolean;
  checklist: string[];
}

export const DEFAULT_GUARD: GuardSettings = {
  enabled: false,
  maxTrades: 3,
  maxLosses: 2,
  cooldownMin: 15,
  maxRisk: 0,
  requireStop: true,
  checklistOn: false,
  checklist: ['Estou na minha sessão (killzone)', 'O setup é do meu plano', 'Sem notícia forte nos próximos 15 min', 'Aceito perder o risco desta entrada'],
};

const KEY = 'apex:guard:v1';
export function loadGuard(): GuardSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<GuardSettings> | null;
    return raw ? { ...DEFAULT_GUARD, ...raw, checklist: Array.isArray(raw.checklist) ? raw.checklist : DEFAULT_GUARD.checklist } : DEFAULT_GUARD;
  } catch { return DEFAULT_GUARD; }
}
export function saveGuard(value: GuardSettings) {
  try { localStorage.setItem(KEY, JSON.stringify(value)); } catch { /* sem armazenamento */ }
  window.dispatchEvent(new CustomEvent('apex:guard', { detail: value }));
}

/** Liga uma regra a partir de um vazamento do Painel ("O trader que você é"). */
export function enableGuardRule(id: string): string {
  const g = { ...loadGuard(), enabled: true };
  let text = '';
  if (id === 'revenge') { g.cooldownMin = g.cooldownMin || 15; text = `Pausa de ${g.cooldownMin} min depois de um loss: ligada.`; }
  else if (id === 'overtrade') { g.maxTrades = g.maxTrades || 3; text = `Máximo de ${g.maxTrades} trades por dia: ligado.`; }
  else if (id === 'nostop') { g.requireStop = true; text = 'Entrada sem stop: bloqueada.'; }
  else if (id === 'oversize') { text = g.maxRisk ? `Risco máximo de US$ ${g.maxRisk} por trade: ligado.` : 'Defina o risco máximo por trade em Configurações > Guarda-costas.'; }
  else text = 'Guarda-costas ligado.';
  saveGuard(g);
  return text;
}

export interface GuardCheck { ok: boolean; reason?: string; info: string }

/** Confere as regras antes de uma entrada. `now` e os horários dos trades estão no horário do servidor. */
export function checkGuard(g: GuardSettings, trades: HistoryTrade[], now: number, entry: { stop: number | null; riskMoney: number | null }): GuardCheck {
  const day = Math.floor(now / 86400);
  const today = trades.filter((t) => Math.floor(t.open_time / 86400) === day || Math.floor(t.close_time / 86400) === day);
  const opened = trades.filter((t) => Math.floor(t.open_time / 86400) === day).length;
  const losses = today.filter((t) => t.net < 0 && Math.floor(t.close_time / 86400) === day);
  const lastLoss = losses.reduce((m, t) => Math.max(m, t.close_time), 0);
  const info = `Hoje: ${opened} entrada${opened === 1 ? '' : 's'} · ${losses.length} loss${losses.length === 1 ? '' : 'es'}`;
  if (!g.enabled) return { ok: true, info };
  if (g.maxLosses > 0 && losses.length >= g.maxLosses) return { ok: false, reason: `Guarda-costas: ${losses.length} losses hoje (limite ${g.maxLosses}). Dia encerrado — volte amanhã.`, info };
  if (g.maxTrades > 0 && opened >= g.maxTrades) return { ok: false, reason: `Guarda-costas: ${opened} entradas hoje (limite ${g.maxTrades}).`, info };
  if (g.cooldownMin > 0 && lastLoss && now - lastLoss < g.cooldownMin * 60) {
    const left = Math.ceil((g.cooldownMin * 60 - (now - lastLoss)) / 60);
    return { ok: false, reason: `Guarda-costas: pausa depois do loss. Faltam ${left} min (respira, revê o plano).`, info };
  }
  if (g.requireStop && entry.stop === null) return { ok: false, reason: 'Guarda-costas: entrada sem stop bloqueada.', info };
  if (g.maxRisk > 0 && entry.riskMoney !== null && entry.riskMoney > g.maxRisk) return { ok: false, reason: `Guarda-costas: risco de US$ ${entry.riskMoney.toFixed(0)} acima do máximo (US$ ${g.maxRisk}).`, info };
  return { ok: true, info };
}
