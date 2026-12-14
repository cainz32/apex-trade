/** Tipo de ponteiro sobre o gráfico (como no TradingView): Cruz (mira), Ponto (ponto + linhas), Seta (sem mira) ou Ponteiro laser.
 *  Vale para todos os gráficos e fica lembrado neste computador. */
import { useEffect, useState } from 'react';

export type PointerStyle = 'cross' | 'dot' | 'arrow' | 'laser';

export const POINTERS: { id: PointerStyle; label: string; hint: string }[] = [
  { id: 'cross', label: 'Cruz', hint: 'Mira com as linhas de preço e de tempo' },
  { id: 'dot', label: 'Ponto', hint: 'Ponto no lugar da seta, com as linhas' },
  { id: 'arrow', label: 'Seta', hint: 'Sem mira: só a seta do mouse' },
  { id: 'laser', label: 'Ponteiro laser', hint: 'Arraste para riscar; o risco some sozinho. Em qualquer ponteiro: segure Alt e arraste' },
];

const KEY = 'apex:pointer';
export function loadPointer(): PointerStyle {
  try { const v = localStorage.getItem(KEY); return v === 'dot' || v === 'arrow' || v === 'laser' ? v : 'cross'; } catch { return 'cross'; }
}
export function savePointer(style: PointerStyle) {
  try { localStorage.setItem(KEY, style); } catch { /* sem armazenamento */ }
  window.dispatchEvent(new CustomEvent('apex:pointer', { detail: style }));
}
export function usePointerStyle(): PointerStyle {
  const [style, setStyle] = useState<PointerStyle>(loadPointer);
  useEffect(() => {
    const on = (event: Event) => setStyle((event as CustomEvent<PointerStyle>).detail);
    window.addEventListener('apex:pointer', on);
    return () => window.removeEventListener('apex:pointer', on);
  }, []);
  return style;
}
