import type { IChartApi, Logical } from 'lightweight-charts';

/**
 * Avisa as camadas por cima do gráfico (desenhos, linhas de ordem, alertas, sessões) quando a vista
 * pode ter mudado. Antes cada camada conferia 60×/s o tempo todo — 4 camadas × cada gráfico, mesmo
 * parado — e o notebook não descansava.
 * Agora: na hora ao rolar/dar zoom (evento do gráfico), a cada quadro só enquanto você está mexendo
 * (mouse pressionado ou roda) e, parado, 4×/s (para a escala automática que muda com o preço).
 */
export function watchChartView(chart: IChartApi, el: HTMLElement | null | undefined, check: () => void): () => void {
  let frame = 0;
  let burstUntil = 0;
  let pointerDown = false;
  const tick = () => {
    check();
    frame = pointerDown || performance.now() < burstUntil ? requestAnimationFrame(tick) : 0;
  };
  const burst = (ms: number) => {
    burstUntil = Math.max(burstUntil, performance.now() + ms);
    if (!frame) frame = requestAnimationFrame(tick);
  };
  const onDown = () => { pointerDown = true; burst(300); };
  const onUp = () => { if (!pointerDown) return; pointerDown = false; burst(400); };
  const onWheel = () => burst(500);
  const onChange = () => check();
  const scale = chart.timeScale();
  scale.subscribeVisibleLogicalRangeChange(onChange);
  scale.subscribeSizeChange(onChange);
  el?.addEventListener('pointerdown', onDown, true);
  el?.addEventListener('wheel', onWheel, { passive: true, capture: true });
  window.addEventListener('pointerup', onUp, true);
  const timer = window.setInterval(check, document.hidden ? 1000 : 250);
  check();
  return () => {
    cancelAnimationFrame(frame);
    window.clearInterval(timer);
    scale.unsubscribeVisibleLogicalRangeChange(onChange);
    scale.unsubscribeSizeChange(onChange);
    el?.removeEventListener('pointerdown', onDown, true);
    el?.removeEventListener('wheel', onWheel, true);
    window.removeEventListener('pointerup', onUp, true);
  };
}

/**
 * Posição X de um índice lógico, também entre velas. A biblioteca devolve 0 para índice com casas
 * decimais — e um desenho feito no M1 cai "entre" as velas do M15/H1, indo parar na borda esquerda.
 * Aqui: posição das duas velas vizinhas e interpolação entre elas.
 */
export function logicalX(chart: IChartApi, logical: number): number | null {
  const scale = chart.timeScale();
  const i = Math.floor(logical);
  const a = scale.logicalToCoordinate(i as Logical);
  if (a === null) return null;
  const f = logical - i;
  if (f < 1e-9) return a;
  const b = scale.logicalToCoordinate((i + 1) as Logical);
  return b === null ? a : a + (b - a) * f;
}
