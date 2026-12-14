/** Aplica o visual escolhido (tema, cores do dinheiro, fundo) na janela inteira. */
import type { Look, ThemeName } from './store';
import { setBeBand } from './stats';

export const THEMES: { id: ThemeName; name: string; sub: string; swatch: [string, string, string] }[] = [
  { id: 'midnight', name: 'Midnight', sub: 'Azul-noite, o padrão', swatch: ['#0a0f1c', '#121a2c', '#3b6cff'] },
  { id: 'onyx', name: 'Onyx', sub: 'Preto puro', swatch: ['#000000', '#111111', '#ffffff'] },
  { id: 'platinum', name: 'Platinum', sub: 'Cinza claro metálico', swatch: ['#e7e8ec', '#f6f7f9', '#1d4ed8'] },
  { id: 'light', name: 'Light', sub: 'Branco e limpo', swatch: ['#ffffff', '#f4f5f7', '#2563eb'] },
];
export const ACCENTS = ['#3b6cff', '#2563eb', '#7c5cff', '#a855f7', '#ec4899', '#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#06b6d4', '#64748b'];
export const MONEY_PRESETS: { name: string; win: string; loss: string; be: string }[] = [
  { name: 'Clássico', win: '#22c193', loss: '#f0545a', be: '#3b82f6' },
  { name: 'Neon', win: '#2bff88', loss: '#ff3b6b', be: '#7c5cff' },
  { name: 'Suave', win: '#4ade80', loss: '#fb7185', be: '#94a3b8' },
  { name: 'Mono', win: '#e5e7eb', loss: '#6b7280', be: '#9ca3af' },
  { name: 'Azul e laranja', win: '#3b82f6', loss: '#f97316', be: '#a3a3a3' },
];

const rgb = (hex: string) => { const h = hex.replace('#', ''); const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16); return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`; };

export function applyLook(l: Look) {
  const r = document.documentElement;
  r.dataset.theme = l.theme;
  r.style.setProperty('--acc', l.accent); r.style.setProperty('--acc-rgb', rgb(l.accent));
  r.style.setProperty('--pos', l.win); r.style.setProperty('--pos-rgb', rgb(l.win));
  r.style.setProperty('--neg', l.loss); r.style.setProperty('--neg-rgb', rgb(l.loss));
  r.style.setProperty('--be', l.be);
  r.style.setProperty('--bg-dim', String(l.bgDim));
  r.style.setProperty('--glass', `${Math.round(l.glass * 100)}%`);
  r.style.setProperty('--tile-glass', `${Math.round(Math.min(1, l.glass + 0.16) * 100)}%`);
  r.style.setProperty('--blur', `${l.blur}px`);
  const has = (l.bgKind === 'scene' && l.scene) || (l.bgKind === 'image' && l.bg) || (l.bgKind === 'video' && l.video);
  if (has) r.dataset.bg = l.blur > 0 ? 'blur' : 'on'; else delete r.dataset.bg;
  r.dataset.motion = l.motion ? 'on' : 'off';
  if (l.cursor && l.cursor !== 'normal') r.dataset.cursor = l.cursor; else delete r.dataset.cursor;
  setBeBand(l.beBand);
}

/** Cor média e claridade de uma imagem: o painel escolhe tema claro/escuro e a cor de destaque que combinam com ela. */
export function matchImage(src: string): Promise<{ theme: ThemeName; accent: string } | null> {
  return new Promise((ok) => {
    const img = new Image(); img.crossOrigin = 'anonymous';
    img.onerror = () => ok(null);
    img.onload = () => {
      try {
        const c = document.createElement('canvas'); c.width = 48; c.height = 27; const x = c.getContext('2d')!; x.drawImage(img, 0, 0, 48, 27);
        const px = x.getImageData(0, 0, 48, 27).data; let lum = 0, best = -1, acc = '#3b6cff';
        for (let i = 0; i < px.length; i += 4) {
          const [R, G, B] = [px[i], px[i + 1], px[i + 2]]; lum += 0.2126 * R + 0.7152 * G + 0.0722 * B;
          const mx = Math.max(R, G, B), mn = Math.min(R, G, B); const sat = mx ? (mx - mn) / mx : 0; const score = sat * (mx / 255) * (mx > 60 && mx < 245 ? 1 : 0.3);
          if (score > best) { best = score; acc = `#${[R, G, B].map((v) => v.toString(16).padStart(2, '0')).join('')}`; }
        }
        lum /= px.length / 4;
        ok({ theme: lum > 150 ? 'light' : lum > 110 ? 'platinum' : 'midnight', accent: best > 0.25 ? acc : '#3b6cff' });
      } catch { ok(null); }
    };
    img.src = src;
  });
}

/** Reduz a imagem de fundo para caber no arquivo do diário (máx. 2560 px, JPEG de alta qualidade). */
export function shrinkImage(file: File, max = 2560): Promise<string> {
  return new Promise((ok, fail) => {
    const rd = new FileReader();
    rd.onerror = () => fail(new Error('não li a imagem'));
    rd.onload = () => { const img = new Image(); img.onerror = () => fail(new Error('imagem inválida')); img.onload = () => { const k = Math.min(1, max / img.width); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height); ok(c.toDataURL("image/jpeg", 0.9)); }; img.src = String(rd.result); };
    rd.readAsDataURL(file);
  });
}
