/** Sincronização entre os gráficos do layout (cruz e horário), sem passar pelo React (sem travar). */
export interface LayoutSync { symbol: boolean; timeframe: boolean; crosshair: boolean; time: boolean }
export const DEFAULT_SYNC: LayoutSync = { symbol: false, timeframe: false, crosshair: true, time: false };

type CrosshairMsg = { from: string; time: number | null };
type RangeMsg = { from: string; range: { from: number; to: number } };
const crosshairListeners = new Set<(msg: CrosshairMsg) => void>();
const rangeListeners = new Set<(msg: RangeMsg) => void>();

export const chartBus = {
  crosshair(msg: CrosshairMsg) { crosshairListeners.forEach((fn) => fn(msg)); },
  range(msg: RangeMsg) { rangeListeners.forEach((fn) => fn(msg)); },
  onCrosshair(fn: (msg: CrosshairMsg) => void) { crosshairListeners.add(fn); return () => { crosshairListeners.delete(fn); }; },
  onRange(fn: (msg: RangeMsg) => void) { rangeListeners.add(fn); return () => { rangeListeners.delete(fn); }; },
};

export function loadSync(): LayoutSync {
  try { return { ...DEFAULT_SYNC, ...JSON.parse(localStorage.getItem('apex:layout-sync') ?? '{}') }; } catch { return DEFAULT_SYNC; }
}
export function saveSync(value: LayoutSync): void { try { localStorage.setItem('apex:layout-sync', JSON.stringify(value)); } catch { /* sem armazenamento */ } }
