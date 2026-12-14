/** Contas "só gráfico" (ex.: OANDA): dão o preço de TODOS os gráficos, não mostram saldo e não aparecem
 *  na boleta. Guardado por id do MT5 (o mesmo id da lista de MT5 do Apex). */
import { useSyncExternalStore } from 'react';

const KEY = 'apex2:chart-only';
const read = (): string[] => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown; return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; } catch { return []; } };
let ids = read();
/** Corretoras que servem SÓ de gráfico (Alpha Capital Group/ACG Markets, OANDA): nunca recebem ordens, sem opção de mudar. */
export const CHART_BROKER = /oanda|alpha\s*capital|acg\s*markets|\bacg\b/i;
let locked: string[] = [];
let view: string[] = ids;
const subs = new Set<() => void>();
const recompute = () => { view = Array.from(new Set([...ids, ...locked])); };
const emit = () => { recompute(); subs.forEach((fn) => fn()); };

export function setChartOnly(id: string, on: boolean) {
  if (!on && locked.includes(id)) return; // conta de gráfico (Alpha/OANDA): não vira conta de ordens
  ids = on ? Array.from(new Set([...ids, id])) : ids.filter((x) => x !== id);
  try { localStorage.setItem(KEY, JSON.stringify(ids)); } catch { /* sem armazenamento */ }
  emit();
}

/** MT5 de corretora de gráfico: sempre "Só gráfico", fora da boleta, mesmo que tenha sido marcado como "Ordens" antes. */
export function lockChartOnly(next: string[]) {
  const sorted = [...new Set(next)].sort();
  if (sorted.join(',') === locked.join(',')) return;
  locked = sorted;
  emit();
}
export const isChartLocked = (id: string) => locked.includes(id);

export function useChartOnly(): string[] {
  return useSyncExternalStore((fn) => {
    subs.add(fn);
    const onStorage = (e: StorageEvent) => { if (e.key === KEY) { ids = read(); emit(); } };
    window.addEventListener('storage', onStorage);
    return () => { subs.delete(fn); window.removeEventListener('storage', onStorage); };
  }, () => view, () => view);
}
