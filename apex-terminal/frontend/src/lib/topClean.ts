/** Topo limpo (Apex 2.0): menos informação na barra de cima. Ligado por padrão; dá para voltar ao topo completo
 *  em Configurações › Geral. Marca <html data-top="clean|full"> (o CSS esconde os textos e os números extras). */
import { useSyncExternalStore } from 'react';

const KEY = 'apex2:top-clean';
const read = (): boolean => { try { return localStorage.getItem(KEY) !== '0'; } catch { return true; } };
let on = read();
const subs = new Set<() => void>();
const paint = () => { if (typeof document !== 'undefined') document.documentElement.dataset.top = on ? 'clean' : 'full'; };
paint();

export function setTopClean(next: boolean) {
  on = next;
  try { localStorage.setItem(KEY, next ? '1' : '0'); } catch { /* sem armazenamento */ }
  paint();
  subs.forEach((fn) => fn());
}

export function useTopClean(): boolean {
  return useSyncExternalStore((fn) => { subs.add(fn); return () => { subs.delete(fn); }; }, () => on, () => on);
}
