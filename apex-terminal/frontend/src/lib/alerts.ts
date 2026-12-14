/** Alertas de preço (como no TV): disparam uma vez quando o preço cruza a linha. */
export interface PriceAlert {
  id: string;
  symbol: string;
  price: number;
  /** 'up' = dispara quando o preço sobe até a linha; 'down' = quando cai até ela. */
  direction: 'up' | 'down';
  created: number;
  triggered?: number;
}

const KEY = 'apex:alerts:v1';

export function loadAlerts(): PriceAlert[] {
  try { const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as PriceAlert[]; return Array.isArray(raw) ? raw.filter((a) => a && Number.isFinite(a.price)) : []; } catch { return []; }
}
export function saveAlerts(list: PriceAlert[]): void {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(-200))); } catch { /* sem armazenamento */ }
}
export function makeAlert(symbol: string, price: number, current: number | null): PriceAlert {
  return { id: `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, symbol, price, direction: current !== null && current > price ? 'down' : 'up', created: Date.now() };
}
export function crossed(alert: PriceAlert, bid: number): boolean {
  return alert.direction === 'up' ? bid >= alert.price : bid <= alert.price;
}

/** Som curto de dois tons (sem arquivo de áudio). */
export function playAlertSound(): void {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [880, 1320, 880].forEach((freq, i) => {
      const osc = ctx.createOscillator(); const gain = ctx.createGain();
      osc.frequency.value = freq; osc.type = 'sine';
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + i * 0.16 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.16 + 0.14);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.16); osc.stop(ctx.currentTime + i * 0.16 + 0.15);
    });
    window.setTimeout(() => void ctx.close(), 900);
  } catch { /* sem áudio */ }
}

export function desktopNotify(title: string, body: string): void {
  try {
    if (!('Notification' in window)) return;
    if (Notification.permission === 'granted') new Notification(title, { body, silent: true });
    else if (Notification.permission !== 'denied') void Notification.requestPermission();
  } catch { /* sem notificação */ }
}
