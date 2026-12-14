import { useEffect, useRef, useState } from 'react';
import type { Look } from '../lib/store';
import { getMedia } from '../lib/media';
import { photoBySrc, photoFg, photoHover, type Photo } from '../lib/photos';
import { Particles, SceneSvg, sceneById } from './Scenes';

/** O fundo da janela inteira: cena animada, fundo da galeria (com camada 3D ou rastro do mouse), sua foto ou seu vídeo. */
export default function Backdrop({ look }: { look: Look }) {
  const [video, setVideo] = useState<string | null>(null);
  useEffect(() => {
    if (look.bgKind !== 'video' || !look.video) { setVideo(null); return; }
    let url = ''; let dead = false;
    void getMedia('bg-video').then((b) => { if (b && !dead) { url = URL.createObjectURL(b); setVideo(url); } });
    return () => { dead = true; if (url) URL.revokeObjectURL(url); };
  }, [look.bgKind, look.video]);
  // efeito 3D: as camadas andam com o mouse (uma atualização por quadro)
  useEffect(() => {
    const r = document.documentElement;
    if (!look.parallax || !look.motion) { r.style.setProperty('--mx', '0'); r.style.setProperty('--my', '0'); return; }
    let raf = 0; let mx = 0, my = 0;
    const fn = (e: MouseEvent) => { mx = (e.clientX / innerWidth - 0.5) * 2; my = (e.clientY / innerHeight - 0.5) * 2; if (!raf) raf = requestAnimationFrame(() => { raf = 0; r.style.setProperty('--mx', mx.toFixed(3)); r.style.setProperty('--my', my.toFixed(3)); }); };
    addEventListener('mousemove', fn, { passive: true });
    return () => { removeEventListener('mousemove', fn); cancelAnimationFrame(raf); };
  }, [look.parallax, look.motion]);
  const scene = look.bgKind === 'scene' ? sceneById(look.scene) : undefined;
  const photo = look.bgKind === 'image' ? photoBySrc(look.bg) : undefined;
  const light = look.theme === 'light' || look.theme === 'platinum';
  return (
    <div className="backdrop" aria-hidden>
      {scene && <SceneSvg scene={scene} className="bd-scene" />}
      {photo && <Gallery p={photo} src={look.bg!} motion={look.motion} />}
      {look.bgKind === 'image' && look.bg && !photo && <div className="bd-img" style={{ backgroundImage: `url("${look.bg}")` }} />}
      {video && <video className="bd-img" src={video} autoPlay muted loop playsInline />}
      {look.bgKind && <div className="bd-dim" style={{ background: light ? `rgba(255,255,255,${look.bgDim})` : `rgba(0,0,0,${look.bgDim})` }} />}
      {look.particles !== 'none' && <Particles kind={look.particles} />}
    </div>
  );
}

/** Fundo da galeria num quadro 16:9 que cobre a tela: o primeiro plano anda mais que o fundo (3D) e o rastro do mouse revela a outra versão (HOVER). */
function Gallery({ p, src, motion }: { p: Photo; src: string; motion: boolean }) {
  const frame = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (p.fx !== 'hover' || !p.hv || !motion) return;
    const c = cv.current!, f = frame.current!; const ctx = c.getContext('2d')!;
    const mask = document.createElement('canvas'); const mctx = mask.getContext('2d')!;
    const hv = new Image(); hv.src = photoHover(p.id);
    const pts: { x: number; y: number; t: number }[] = [];
    let raf = 0; let rect = f.getBoundingClientRect();
    const size = () => { rect = f.getBoundingClientRect(); const k = Math.min(1, 1600 / rect.width); c.width = mask.width = Math.round(rect.width * k); c.height = mask.height = Math.round(rect.height * k); };
    size();
    const LIFE = 1400;
    const draw = () => {
      raf = 0; const now = performance.now();
      while (pts.length && now - pts[0].t > LIFE) pts.shift();
      ctx.clearRect(0, 0, c.width, c.height);
      if (!pts.length || !hv.complete) return;
      mctx.clearRect(0, 0, mask.width, mask.height);
      const k = c.width / rect.width; const R = 110 * k;
      for (const q of pts) {
        const a = 1 - (now - q.t) / LIFE; const x = q.x * k, y = q.y * k;
        const g = mctx.createRadialGradient(x, y, 0, x, y, R); g.addColorStop(0, `rgba(0,0,0,${0.55 * a})`); g.addColorStop(1, 'rgba(0,0,0,0)');
        mctx.fillStyle = g; mctx.fillRect(x - R, y - R, R * 2, R * 2);
      }
      ctx.globalCompositeOperation = 'source-over'; ctx.drawImage(hv, 0, 0, c.width, c.height);
      ctx.globalCompositeOperation = 'destination-in'; ctx.drawImage(mask, 0, 0);
      raf = requestAnimationFrame(draw);
    };
    let last = 0;
    const move = (e: MouseEvent) => {
      const now = performance.now(); if (now - last < 16) return; last = now;
      pts.push({ x: e.clientX - rect.left, y: e.clientY - rect.top, t: now }); if (pts.length > 90) pts.shift();
      if (!raf) raf = requestAnimationFrame(draw);
    };
    addEventListener('mousemove', move, { passive: true }); addEventListener('resize', size);
    return () => { removeEventListener('mousemove', move); removeEventListener('resize', size); cancelAnimationFrame(raf); };
  }, [p, motion]);
  return (
    <div className="bd-frame" ref={frame}>
      <img className="bd-l bd-base" src={src} alt="" draggable={false} />
      {p.fx === 'hover' && p.hv && <canvas className="bd-l bd-trail" ref={cv} />}
      {p.fg && <img className="bd-fg" src={photoFg(p.id)} alt="" draggable={false} style={{ left: `${p.fg[0]}%`, top: `${p.fg[1]}%`, width: `${p.fg[2]}%`, height: `${p.fg[3]}%` }} />}
    </div>
  );
}
