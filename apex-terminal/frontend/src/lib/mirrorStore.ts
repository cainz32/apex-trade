/** Posições e ordens de TODAS as contas, para cada gráfico mostrar as das outras contas no mesmo ativo
 *  (ex.: gráfico da OANDA mostrando a ordem que está na Goat). Fica fora do React do App: o gráfico
 *  só redesenha as linhas, não o gráfico inteiro, quando uma conta muda. */
import { useSyncExternalStore } from 'react';
import type { Mt5Order, Mt5Position } from './types';

export interface MirrorAccount { id: string; name: string; color: string; api: string; positions: Mt5Position[]; orders: Mt5Order[] }

let data: MirrorAccount[] = [];
const subs = new Set<() => void>();

export function setMirrorAccounts(next: MirrorAccount[]) {
  data = next;
  subs.forEach((fn) => fn());
}

export function useMirrorAccounts(): MirrorAccount[] {
  return useSyncExternalStore((fn) => { subs.add(fn); return () => { subs.delete(fn); }; }, () => data, () => data);
}
