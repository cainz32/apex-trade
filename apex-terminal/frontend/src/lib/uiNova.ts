/** Apex 2.1 "nova cara": topo numa linha (ativo, tempo gráfico e a conta), gráfico, boleta, lista, posições e
 *  barra de status com o visual novo. Ligado por padrão; dá para voltar em Configurações › Geral › Visual novo.
 *  Marca <html data-ui="nova|classico"> (o CSS em theme-nova.css só vale com "nova"). */
import { useSyncExternalStore } from 'react';

const KEY = 'apex2:nova';
const read = (): boolean => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } };
let on = read();
const subs = new Set<() => void>();
const paint = () => { if (typeof document !== 'undefined') document.documentElement.dataset.ui = on ? 'nova' : 'classico'; };
paint();

export function setUiNova(next: boolean) {
  on = next;
  try { localStorage.setItem(KEY, next ? '1' : '0'); } catch { /* sem armazenamento */ }
  paint();
  subs.forEach((fn) => fn());
}

export function useUiNova(): boolean {
  return useSyncExternalStore((fn) => { subs.add(fn); return () => { subs.delete(fn); }; }, () => on, () => on);
}

/** Tempo gráfico do MT5 → rótulo curto do topo (M5 → 5m, H1 → 1H, D1 → D). */
export function tfShort(tf: string): string {
  const m = /^([MHDW]|MN)(\d+)$/.exec(tf);
  if (!m) return tf;
  const [, unit, n] = m;
  if (unit === 'M') return `${n}m`;
  if (unit === 'H') return `${n}H`;
  if (unit === 'D') return n === '1' ? 'D' : `${n}D`;
  if (unit === 'W') return n === '1' ? 'S' : `${n}S`;
  return 'Mês';
}
