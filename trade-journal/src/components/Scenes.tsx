/** Fundos originais do Trade Journal: cenas desenhadas (SVG), leves, com camadas que se mexem com o mouse (efeito 3D). */
import type { ReactNode } from 'react';

export interface Scene { id: string; name: string; tone: 'dark' | 'light'; accent: string; thumb: string; draw: () => ReactNode }

/** Números "aleatórios" sempre iguais (a cena não muda a cada abertura). */
const rng = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

/** Cordilheira: linha de picos de ponta a ponta. */
function ridge(seed: number, base: number, amp: number, n: number, w = 1800, x0 = -100) {
  const r = rng(seed); let d = `M${x0},900 L${x0},${base}`;
  for (let i = 0; i <= n; i++) { const x = x0 + (i / n) * w; const peak = i % 2 === 1; d += ` L${x.toFixed(0)},${(base - (peak ? amp * (0.55 + r() * 0.45) : amp * r() * 0.35)).toFixed(0)}`; }
  return `${d} L${x0 + w},900 Z`;
}
/** Colinas/dunas suaves. */
function hills(seed: number, base: number, amp: number, n: number) {
  const r = rng(seed); let d = `M-100,900 L-100,${base}`; const step = 1800 / n;
  for (let i = 0; i < n; i++) { const x = -100 + i * step; const y = base - amp * (0.3 + r() * 0.7); d += ` Q${(x + step / 2).toFixed(0)},${y.toFixed(0)} ${(x + step).toFixed(0)},${(base - amp * r() * 0.2).toFixed(0)}`; }
  return `${d} L1700,900 Z`;
}
function stars(seed: number, n: number, h = 900, cls = 'tw') {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => <circle key={i} className={i % 5 === 0 ? cls : undefined} cx={(r() * 1600).toFixed(0)} cy={(r() * h).toFixed(0)} r={(r() * 1.3 + 0.3).toFixed(2)} fill="#fff" opacity={(0.35 + r() * 0.65).toFixed(2)} style={{ animationDelay: `${(r() * 4).toFixed(1)}s` }} />);
}
function pines(seed: number, base: number, size: number, n: number, color: string) {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => { const x = -60 + (i / n) * 1720 + r() * 30; const h = size * (0.6 + r() * 0.6); const y = base + r() * 30; return <path key={i} fill={color} d={`M${x},${y - h} L${x + h * 0.22},${y - h * 0.55} L${x + h * 0.12},${y - h * 0.55} L${x + h * 0.32},${y - h * 0.2} L${x + h * 0.16},${y - h * 0.2} L${x + h * 0.38},${y + 2} L${x - h * 0.38},${y + 2} L${x - h * 0.16},${y - h * 0.2} L${x - h * 0.32},${y - h * 0.2} L${x - h * 0.12},${y - h * 0.55} L${x - h * 0.22},${y - h * 0.55} Z`} />; });
}
function skyline(seed: number, base: number, maxH: number, color: string, lit: number) {
  const r = rng(seed); const out: ReactNode[] = []; let x = -80;
  while (x < 1680) {
    const w = 40 + r() * 70; const h = maxH * (0.3 + r() * 0.7);
    out.push(<rect key={`b${x}`} x={x} y={base - h} width={w} height={h + 400} fill={color} />);
    for (let wy = base - h + 12; wy < base - 8; wy += 16) for (let wx = x + 7; wx < x + w - 8; wx += 12) if (r() < lit) out.push(<rect key={`w${wx}-${wy}`} className={r() < 0.05 ? 'tw' : undefined} x={wx} y={wy} width="5" height="7" fill="#ffd58a" opacity={(0.5 + r() * 0.5).toFixed(2)} />);
    x += w + 2;
  }
  return out;
}
const L = ({ d, children }: { d: number; children: ReactNode }) => <g className="ly" style={{ ['--d' as string]: d }}>{children}</g>;
const grad = (id: string, stops: [number, string, number?][], x2 = 0, y2 = 1) => <linearGradient id={id} x1="0" y1="0" x2={x2} y2={y2}>{stops.map(([o, c, op], i) => <stop key={i} offset={o} stopColor={c} stopOpacity={op ?? 1} />)}</linearGradient>;

export const SCENES: Scene[] = [
  { id: 'alpes', name: 'Alpes na neve', tone: 'light', accent: '#2563eb', thumb: 'linear-gradient(#dfe7f1, #8d9bb0)', draw: () => <>
    <defs>{grad('al-s', [[0, '#cfdcec'], [0.6, '#eef3f9'], [1, '#f8fafc']])}{grad('al-1', [[0, '#ffffff'], [0.35, '#e8eef5'], [1, '#b7c4d4']])}{grad('al-2', [[0, '#ffffff'], [0.3, '#dbe3ec'], [1, '#93a3b8']])}{grad('al-3', [[0, '#f5f8fb'], [0.25, '#9aa9bd'], [1, '#5f6e84']])}{grad('al-m', [[0, '#fff', 0], [1, '#fff', 0.95]])}</defs>
    <rect width="1600" height="900" fill="url(#al-s)" />
    <L d={4}><path d={ridge(3, 520, 260, 14)} fill="url(#al-1)" opacity=".75" /></L>
    <L d={9}><path d={ridge(11, 640, 300, 10)} fill="url(#al-2)" /></L>
    <rect y="560" width="1600" height="200" fill="url(#al-m)" opacity=".6" />
    <L d={16}><path d={ridge(23, 800, 240, 8)} fill="url(#al-3)" /></L>
    <L d={24}><path d={hills(5, 900, 90, 5)} fill="#f4f7fa" /></L>
  </> },
  { id: 'noite', name: 'Montanhas à noite', tone: 'dark', accent: '#6d8bff', thumb: 'linear-gradient(#0b1026, #2a3a6a)', draw: () => <>
    <defs>{grad('nt-s', [[0, '#060a1c'], [0.7, '#18224a'], [1, '#2b3b6e']])}<radialGradient id="nt-g"><stop offset="0" stopColor="#dfe8ff" stopOpacity=".5" /><stop offset="1" stopColor="#dfe8ff" stopOpacity="0" /></radialGradient></defs>
    <rect width="1600" height="900" fill="url(#nt-s)" />
    <L d={2}>{stars(9, 160, 560)}</L>
    <L d={3}><circle cx="1180" cy="190" r="140" fill="url(#nt-g)" /><circle cx="1180" cy="190" r="46" fill="#eef2ff" /></L>
    <L d={6}><path d={ridge(4, 620, 280, 12)} fill="#1d2850" /></L>
    <L d={12}><path d={ridge(17, 740, 260, 9)} fill="#141c3b" /></L>
    <L d={20}><path d={ridge(29, 900, 200, 7)} fill="#0b1128" /></L>
  </> },
  { id: 'aurora', name: 'Aurora', tone: 'dark', accent: '#2dd4bf', thumb: 'linear-gradient(160deg, #04070f, #0f3b3a, #2a1650)', draw: () => <>
    <defs>{grad('au-a', [[0, '#34d399', 0], [0.5, '#34d399', 0.55], [1, '#34d399', 0]], 1, 0)}{grad('au-b', [[0, '#22d3ee', 0], [0.5, '#22d3ee', 0.4], [1, '#a78bfa', 0]], 1, 0)}{grad('au-c', [[0, '#a78bfa', 0], [0.5, '#c084fc', 0.35], [1, '#c084fc', 0]], 1, 0)}{grad('au-s', [[0, '#03050c'], [1, '#081322']])}</defs>
    <rect width="1600" height="900" fill="url(#au-s)" />
    <L d={2}>{stars(21, 120, 900)}</L>
    <L d={5}><path className="drift a" d="M-200,380 C200,180 500,520 900,300 S1500,200 1900,360 L1900,470 C1500,330 1300,420 900,430 S200,330 -200,500 Z" fill="url(#au-a)" /></L>
    <L d={8}><path className="drift b" d="M-200,260 C300,120 600,380 1000,220 S1600,120 1900,260 L1900,330 C1500,210 1200,330 900,320 S300,230 -200,350 Z" fill="url(#au-b)" /></L>
    <L d={11}><path className="drift c" d="M-200,470 C300,380 700,560 1100,430 S1600,420 1900,480 L1900,540 C1500,480 1200,560 900,540 S300,470 -200,560 Z" fill="url(#au-c)" /></L>
    <L d={18}><path d={ridge(41, 900, 150, 14)} fill="#02040a" /></L>
  </> },
  { id: 'oceano', name: 'Oceano', tone: 'dark', accent: '#38bdf8', thumb: 'linear-gradient(#0d1b2a, #1e4d7a 55%, #0a2540)', draw: () => <>
    <defs>{grad('oc-s', [[0, '#0b1626'], [0.55, '#244a73'], [0.62, '#e8b98a'], [0.64, '#2a5a86']])}<radialGradient id="oc-sun"><stop offset="0" stopColor="#ffe2b0" /><stop offset="1" stopColor="#ffe2b0" stopOpacity="0" /></radialGradient></defs>
    <rect width="1600" height="900" fill="url(#oc-s)" />
    <L d={3}><circle cx="800" cy="560" r="180" fill="url(#oc-sun)" opacity=".55" /></L>
    {[['#1d4a72', 600, 10, 4], ['#173d61', 660, 16, 7], ['#123250', 730, 22, 11], ['#0c2540', 810, 28, 16]].map(([c, y, a, dd], i) => (
      <L key={i} d={dd as number}><path className={`wave w${i}`} fill={c as string} d={`M-1600,${y} ${Array.from({ length: 16 }, (_, k) => `q100,${k % 2 ? a : -(a as number)} 200,0`).join(' ')} L1600,900 L-1600,900 Z`} /></L>))}
  </> },
  { id: 'cidade', name: 'Cidade à noite', tone: 'dark', accent: '#f59e0b', thumb: 'linear-gradient(#090b1a, #2a1640 70%, #120a20)', draw: () => <>
    <defs>{grad('ci-s', [[0, '#05060f'], [0.6, '#1f1238'], [1, '#3b1d4a']])}</defs>
    <rect width="1600" height="900" fill="url(#ci-s)" />
    <L d={2}>{stars(77, 70, 400)}</L>
    <L d={6}>{skyline(5, 760, 380, '#1a1530', 0.06)}</L>
    <L d={14}>{skyline(13, 900, 460, '#0c0a18', 0.12)}</L>
  </> },
  { id: 'floresta', name: 'Floresta', tone: 'dark', accent: '#4ade80', thumb: 'linear-gradient(#10241d, #2f5244 60%, #0b1512)', draw: () => <>
    <defs>{grad('fl-s', [[0, '#0c1a16'], [0.65, '#365a4b'], [1, '#5c7f6c']])}{grad('fl-f', [[0, '#9fc2ae', 0], [1, '#9fc2ae', 0.5]])}</defs>
    <rect width="1600" height="900" fill="url(#fl-s)" />
    <L d={4}>{pines(3, 620, 220, 34, '#2b4a3e')}</L>
    <rect y="500" width="1600" height="200" fill="url(#fl-f)" />
    <L d={10}>{pines(8, 760, 320, 22, '#1a3028')}</L>
    <L d={20}>{pines(15, 940, 480, 12, '#0a1512')}</L>
  </> },
  { id: 'deserto', name: 'Deserto ao pôr do sol', tone: 'dark', accent: '#fb923c', thumb: 'linear-gradient(#2a1a3a, #f08a4b 60%, #7a3b1d)', draw: () => <>
    <defs>{grad('de-s', [[0, '#1f1430'], [0.45, '#7a3354'], [0.75, '#f0874b'], [1, '#ffd39a']])}</defs>
    <rect width="1600" height="900" fill="url(#de-s)" />
    <L d={3}><circle cx="1040" cy="560" r="120" fill="#ffd8a0" opacity=".9" /></L>
    <L d={7}><path d={hills(2, 660, 120, 4)} fill="#b45b33" /></L>
    <L d={13}><path d={hills(9, 760, 150, 3)} fill="#8a3f22" /></L>
    <L d={22}><path d={hills(31, 900, 160, 3)} fill="#5a2814" /></L>
  </> },
  { id: 'galaxia', name: 'Galáxia', tone: 'dark', accent: '#a78bfa', thumb: 'radial-gradient(circle at 60% 40%, #4c1d95, #0b0720 60%, #02030a)', draw: () => <>
    <defs><radialGradient id="ga-a" cx=".62" cy=".42" r=".5"><stop offset="0" stopColor="#7c3aed" stopOpacity=".55" /><stop offset="1" stopColor="#7c3aed" stopOpacity="0" /></radialGradient><radialGradient id="ga-b" cx=".3" cy=".7" r=".45"><stop offset="0" stopColor="#2563eb" stopOpacity=".4" /><stop offset="1" stopColor="#2563eb" stopOpacity="0" /></radialGradient></defs>
    <rect width="1600" height="900" fill="#02030a" />
    <L d={3}><rect width="1600" height="900" fill="url(#ga-a)" /><rect width="1600" height="900" fill="url(#ga-b)" /></L>
    <L d={6}>{stars(5, 260)}</L>
    <L d={12}>{stars(55, 60)}</L>
  </> },
  { id: 'liquid', name: 'Liquid', tone: 'dark', accent: '#3b6cff', thumb: 'radial-gradient(circle at 30% 30%, #3b6cff, transparent 50%), radial-gradient(circle at 75% 65%, #a855f7, transparent 50%), #06080f', draw: () => <>
    <defs>{(['#3b6cff', '#a855f7', '#06b6d4', '#ec4899'] as const).map((c, i) => <radialGradient key={c} id={`lq-${i}`}><stop offset="0" stopColor={c} stopOpacity=".75" /><stop offset="1" stopColor={c} stopOpacity="0" /></radialGradient>)}</defs>
    <rect width="1600" height="900" fill="#05070e" />
    <L d={6}><circle className="blob b0" cx="420" cy="300" r="420" fill="url(#lq-0)" /></L>
    <L d={10}><circle className="blob b1" cx="1180" cy="620" r="460" fill="url(#lq-1)" /></L>
    <L d={14}><circle className="blob b2" cx="1100" cy="160" r="320" fill="url(#lq-2)" /></L>
    <L d={18}><circle className="blob b3" cx="300" cy="780" r="300" fill="url(#lq-3)" /></L>
  </> },
  { id: 'synth', name: 'Synthwave', tone: 'dark', accent: '#f472b6', thumb: 'linear-gradient(#1a0b2e, #6b2168 55%, #0d0221 56%)', draw: () => <>
    <defs>{grad('sy-s', [[0, '#0d0221'], [0.5, '#3b0f4f'], [0.58, '#8a2a6b']])}{grad('sy-sun', [[0, '#ffe066'], [1, '#ff2f92']])}<clipPath id="sy-c"><rect y="0" width="1600" height="520" /></clipPath></defs>
    <rect width="1600" height="900" fill="url(#sy-s)" />
    <L d={2}>{stars(88, 90, 380)}</L>
    <L d={4}><g clipPath="url(#sy-c)"><circle cx="800" cy="470" r="190" fill="url(#sy-sun)" />{[380, 410, 438, 462, 484, 502].map((y, i) => <rect key={y} y={y} width="1600" height={4 + i * 2} fill="#3b0f4f" />)}</g></L>
    <rect y="520" width="1600" height="380" fill="#0d0221" />
    <L d={12}><g stroke="#ff4fd8" strokeOpacity=".55" strokeWidth="2">{Array.from({ length: 25 }, (_, i) => <line key={i} x1={800} y1={520} x2={-1600 + i * 200} y2={900} />)}<g className="grid-move">{Array.from({ length: 9 }, (_, i) => <line key={i} x1="0" x2="1600" y1={520 + (i * i) * 5.2} y2={520 + (i * i) * 5.2} />)}</g></g></L>
  </> },
  { id: 'nevoa', name: 'Névoa clara', tone: 'light', accent: '#3b6cff', thumb: 'radial-gradient(circle at 25% 30%, #c7d7ff, transparent 55%), radial-gradient(circle at 80% 70%, #e0d4ff, transparent 50%), #f4f6fb', draw: () => <>
    <defs>{(['#b9ccff', '#ddd0ff', '#c8f0ff'] as const).map((c, i) => <radialGradient key={c} id={`nv-${i}`}><stop offset="0" stopColor={c} stopOpacity=".9" /><stop offset="1" stopColor={c} stopOpacity="0" /></radialGradient>)}</defs>
    <rect width="1600" height="900" fill="#f4f6fb" />
    <L d={6}><circle className="blob b0" cx="380" cy="260" r="480" fill="url(#nv-0)" /></L>
    <L d={10}><circle className="blob b1" cx="1250" cy="640" r="520" fill="url(#nv-1)" /></L>
    <L d={14}><circle className="blob b2" cx="1000" cy="120" r="360" fill="url(#nv-2)" /></L>
  </> },
  { id: 'papel', name: 'Papel pontilhado', tone: 'light', accent: '#111827', thumb: 'radial-gradient(#c9c9c4 1px, transparent 1.5px) 0 0 / 10px 10px, #f5f5f2', draw: () => <>
    <defs><pattern id="pp-d" width="26" height="26" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.4" fill="#c9c9c2" /></pattern></defs>
    <rect width="1600" height="900" fill="#f5f5f2" />
    <L d={5}><rect x="-50" y="-50" width="1700" height="1000" fill="url(#pp-d)" /></L>
  </> },
];

export const sceneById = (id?: string) => SCENES.find((s) => s.id === id);

export function SceneSvg({ scene, className }: { scene: Scene; className?: string }) {
  return <svg className={className} viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden>{scene.draw()}</svg>;
}

/** Partículas por cima do fundo (neve, estrelas, bolhas de luz). */
export function Particles({ kind }: { kind: 'snow' | 'stars' | 'bokeh' }) {
  const r = rng(kind.length * 97);
  const n = kind === 'bokeh' ? 18 : kind === 'stars' ? 70 : 90;
  return <div className={`particles p-${kind}`} aria-hidden>{Array.from({ length: n }, (_, i) => <i key={i} style={{ left: `${(r() * 100).toFixed(2)}%`, top: kind === 'snow' ? `-${(r() * 10).toFixed(0)}%` : `${(r() * 100).toFixed(2)}%`, animationDelay: `-${(r() * 14).toFixed(1)}s`, animationDuration: `${(kind === 'snow' ? 9 + r() * 10 : 3 + r() * 4).toFixed(1)}s`, ['--s' as string]: (kind === 'bokeh' ? 40 + r() * 90 : 2 + r() * 3).toFixed(0) + 'px', ['--x' as string]: `${((r() - 0.5) * 80).toFixed(0)}px` }} />)}</div>;
}
