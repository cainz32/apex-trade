import { useEffect, useRef } from 'react';

/** Ponteiro laser (como no TradingView): segure ALT e arraste (ou escolha "Ponteiro laser" no menu) para riscar em vermelho brilhante.
 *  O risco some sozinho ~1 s depois de soltar. Não mexe no gráfico nem fica salvo: é só para mostrar. */
const LIFE_AFTER_UP = 1000; // ms até sumir depois de soltar
const MAX_TRAIL = 4000; // ms: enquanto risca, o começo de um risco muito longo vai apagando
const COLOR = '242, 54, 69';

interface Pt { x: number; y: number; t: number }

export default function LaserPointer({ wrapper, enabled, sticky }: { wrapper: HTMLDivElement | null; enabled: boolean; /** sem precisar do Alt */ sticky: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!wrapper || !canvas || !enabled) return;
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    const strokes: { pts: Pt[]; up: number | null }[] = [];
    let drawing: { pts: Pt[]; up: number | null } | null = null;
    let raf = 0;

    const fit = () => {
      const r = wrapper.getBoundingClientRect(); const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
      canvas.style.width = `${r.width}px`; canvas.style.height = `${r.height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    fit();
    const ro = new ResizeObserver(fit); ro.observe(wrapper);

    const frame = () => {
      const now = performance.now();
      const r = wrapper.getBoundingClientRect();
      ctx.clearRect(0, 0, r.width, r.height);
      for (let i = strokes.length - 1; i >= 0; i--) {
        const s = strokes[i];
        const fade = s.up === null ? 1 : 1 - (now - s.up) / LIFE_AFTER_UP;
        const pts = s.pts.filter((p) => now - p.t < MAX_TRAIL || s.up !== null);
        if (fade <= 0 || pts.length === 0) { if (s.up !== null || pts.length === 0) strokes.splice(i, 1); continue; }
        ctx.save();
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        // brilho por fora + traço por dentro
        for (const [w, a, blur] of [[10, 0.28, 18], [4.5, 0.95, 8]] as const) {
          ctx.beginPath();
          ctx.strokeStyle = `rgba(${COLOR}, ${a * fade})`; ctx.lineWidth = w;
          ctx.shadowColor = `rgba(${COLOR}, ${0.9 * fade})`; ctx.shadowBlur = blur;
          pts.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
          if (pts.length === 1) ctx.lineTo(pts[0].x + 0.1, pts[0].y);
          ctx.stroke();
        }
        ctx.restore();
      }
      raf = strokes.length ? requestAnimationFrame(frame) : 0;
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
    const at = (e: PointerEvent): Pt => { const r = wrapper.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, t: performance.now() }; };

    const wants = (e: MouseEvent) => e.button === 0 && (sticky || e.altKey);
    // O gráfico não pode receber o clique (senão arrasta junto): bloqueia antes dele.
    const block = (e: MouseEvent) => { if (wants(e) && (e.target as HTMLElement | null)?.closest?.('.chart-canvas') && e.target instanceof HTMLCanvasElement) { e.preventDefault(); e.stopPropagation(); } };
    const down = (e: PointerEvent) => {
      if (!wants(e)) return;
      // só na área das velas (não nas escalas, botões ou etiquetas)
      const host = (e.target as HTMLElement | null)?.closest?.('.chart-canvas');
      if (!host || !(e.target instanceof HTMLCanvasElement)) return;
      e.preventDefault(); e.stopPropagation();
      drawing = { pts: [at(e)], up: null }; strokes.push(drawing); kick();
      try { wrapper.setPointerCapture(e.pointerId); } catch { /* sem captura */ }
    };
    const move = (e: PointerEvent) => { if (!drawing) return; drawing.pts.push(at(e)); kick(); };
    const up = () => { if (!drawing) return; drawing.up = performance.now(); drawing = null; kick(); };

    // Cursor de laser enquanto o Alt está apertado.
    const key = (e: KeyboardEvent) => wrapper.classList.toggle('laser-alt', e.altKey);
    const blur = () => wrapper.classList.remove('laser-alt');
    window.addEventListener('keydown', key); window.addEventListener('keyup', key); window.addEventListener('blur', blur);
    wrapper.addEventListener('mousedown', block, true);
    wrapper.addEventListener('pointerdown', down, true);
    wrapper.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      ro.disconnect(); cancelAnimationFrame(raf); blur();
      window.removeEventListener('keydown', key); window.removeEventListener('keyup', key); window.removeEventListener('blur', blur);
      wrapper.removeEventListener('mousedown', block, true);
      wrapper.removeEventListener('pointerdown', down, true);
      wrapper.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [wrapper, enabled, sticky]);

  if (!enabled) return null;
  return <canvas ref={canvasRef} className="laser-layer" aria-hidden="true" />;
}
