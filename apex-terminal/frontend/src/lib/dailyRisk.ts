/** Limites do dia (como o PDLL/PDPT da Tradesea): perda máxima e meta, com ação automática. */
export interface DailyRisk { loss: number; target: number; action: 'warn' | 'flatten' | 'flatten_block' }
export const DEFAULT_DAILY_RISK: DailyRisk = { loss: 0, target: 0, action: 'warn' };
export function loadDailyRisk(): DailyRisk {
  try { return { ...DEFAULT_DAILY_RISK, ...JSON.parse(localStorage.getItem('apex:daily-risk') ?? '{}') }; } catch { return DEFAULT_DAILY_RISK; }
}
export function saveDailyRisk(value: DailyRisk): void { try { localStorage.setItem('apex:daily-risk', JSON.stringify(value)); } catch { /* sem armazenamento */ } }
/** Dia de negociação = dia do servidor da corretora (o mesmo do D1 do MT5). */
export const serverDay = (serverTime: number) => Math.floor(serverTime / 86400);
export function blockedDay(): number | null { try { const v = Number(localStorage.getItem('apex:blocked-day')); return Number.isFinite(v) && v > 0 ? v : null; } catch { return null; } }
export function setBlockedDay(day: number | null): void { try { if (day) localStorage.setItem('apex:blocked-day', String(day)); else localStorage.removeItem('apex:blocked-day'); } catch { /* sem armazenamento */ } }
