/** Print (até 4K) e gravação de tela (60 fps) do Apex. Funcionam no app instalado (Electron);
 *  no navegador o print do gráfico usa a imagem do próprio gráfico. */

export type ShotQuality = 'auto' | 1 | 2 | 3;


const QKEY = 'apex:shot-quality';
export function loadShotQuality(): ShotQuality {
  try { const v = localStorage.getItem(QKEY); return v === '1' ? 1 : v === '2' ? 2 : v === '3' ? 3 : 'auto'; } catch { return 'auto'; }
}
export function saveShotQuality(q: ShotQuality) { try { localStorage.setItem(QKEY, String(q)); } catch { /* sem armazenamento */ } }

/** Quanto ampliar para o print ter pelo menos ~3840 px de largura (4K), sem passar de 3×. */
export function scaleFor(widthCss: number, quality: ShotQuality): number {
  if (quality !== 'auto') return quality;
  const dpr = window.devicePixelRatio || 1;
  // Monitor 4K (densidade já alta): print nativo. Senão amplia até ~3840 px de largura.
  if (widthCss * dpr >= 3000) return 1;
  return Math.min(3, Math.max(1, Math.ceil(3840 / Math.max(1, widthCss * dpr))));
}

export interface ShotResult { ok: boolean; path?: string; width?: number; height?: number; message?: string }
const notify = (detail: { kind: 'shot' | 'rec'; ok: boolean; text: string; path?: string }) => window.dispatchEvent(new CustomEvent('apex:media', { detail }));

function activeChartEl(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.chart-slot .chart-card.active') ?? document.querySelector<HTMLElement>('.chart-card');
}
function chartName(el: HTMLElement | null): string {
  const sym = el?.dataset.symbol ?? 'grafico';
  const tf = el?.dataset.tf ?? '';
  return `Apex_${sym}${tf ? `_${tf}` : ''}`;
}

/** Durante o print: esconde a mira e os botões de navegação que aparecem com o mouse (print limpo). */
async function cleanShot<T>(fn: () => Promise<T>): Promise<T> {
  document.documentElement.classList.add('apex-shooting');
  window.dispatchEvent(new CustomEvent('apex:clear-crosshair'));
  await new Promise((r) => requestAnimationFrame(() => r(null)));
  try { return await fn(); } finally { document.documentElement.classList.remove('apex-shooting'); }
}

/** Print do gráfico ativo (com desenhos, linhas e estudos, exatamente como está na tela). */
export async function shootChart(quality: ShotQuality = loadShotQuality()): Promise<ShotResult> {
  const el = activeChartEl();
  const desktop = window.apexDesktop;
  if (!el) { notify({ kind: 'shot', ok: false, text: 'Nenhum gráfico na tela.' }); return { ok: false }; }
  if (!desktop?.capture) {
    window.dispatchEvent(new CustomEvent('apex:chart-png'));
    notify({ kind: 'shot', ok: true, text: 'Imagem do gráfico baixada (no app instalado o print sai em até 4K).' });
    return { ok: true };
  }
  const r = el.getBoundingClientRect();
  document.querySelectorAll('[data-apex-shot]').forEach((x) => x.removeAttribute('data-apex-shot'));
  el.setAttribute('data-apex-shot', '1');
  const result = await cleanShot(() => desktop.capture!({ rect: { x: r.left, y: r.top, width: r.width, height: r.height }, selector: '[data-apex-shot]', scale: scaleFor(r.width, quality), name: chartName(el) }));
  el.removeAttribute('data-apex-shot');
  notify({ kind: 'shot', ok: result.ok, text: result.ok ? `Print salvo (${result.width}×${result.height}) e copiado` : `Print falhou: ${result.message}`, path: result.path });
  return result;
}

/** Print da janela inteira do Apex. */
export async function shootWindow(quality: ShotQuality = loadShotQuality()): Promise<ShotResult> {
  const desktop = window.apexDesktop;
  if (!desktop?.capture) { notify({ kind: 'shot', ok: false, text: 'O print da tela inteira funciona no app instalado.' }); return { ok: false }; }
  const result = await cleanShot(() => desktop.capture!({ scale: scaleFor(window.innerWidth, quality), name: 'Apex_tela' }));
  notify({ kind: 'shot', ok: result.ok, text: result.ok ? `Print da tela salvo (${result.width}×${result.height}) e copiado` : `Print falhou: ${result.message}`, path: result.path });
  return result;
}

// ---------- Voz (microfone) ----------
export interface VoiceSettings { on: boolean; deviceId: string; startMuted: boolean }
const VKEY = 'apex:rec-voice';
export function loadVoice(): VoiceSettings {
  try { const v = JSON.parse(localStorage.getItem(VKEY) ?? 'null') as Partial<VoiceSettings> | null; return { on: Boolean(v?.on), deviceId: v?.deviceId ?? '', startMuted: Boolean(v?.startMuted) }; } catch { return { on: false, deviceId: '', startMuted: false }; }
}
export function saveVoice(v: VoiceSettings) { try { localStorage.setItem(VKEY, JSON.stringify(v)); } catch { /* sem armazenamento */ } }
/** Microfones do computador (os nomes aparecem depois da primeira permissão). */
export async function listMics(): Promise<{ id: string; label: string }[]> {
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === 'audioinput').map((d, i) => ({ id: d.deviceId, label: d.label || (d.deviceId === 'default' ? 'Microfone padrão' : `Microfone ${i + 1}`) }));
  } catch { return []; }
}
interface Voice { mic: MediaStream; ctx: AudioContext; gain: GainNode; analyser: AnalyserNode; buf: Uint8Array<ArrayBuffer>; muted: boolean }
let voice: Voice | null = null;
async function openVoice(settings: VoiceSettings): Promise<{ track: MediaStreamTrack | null; error?: string }> {
  try {
    const mic = await navigator.mediaDevices.getUserMedia({
      audio: { deviceId: settings.deviceId && settings.deviceId !== 'default' ? { exact: settings.deviceId } : undefined, echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      video: false,
    });
    const ctx = new AudioContext({ sampleRate: 48000 });
    const src = ctx.createMediaStreamSource(mic);
    const gain = ctx.createGain();
    gain.gain.value = settings.startMuted ? 0 : 1;
    const analyser = ctx.createAnalyser(); analyser.fftSize = 512;
    const out = ctx.createMediaStreamDestination();
    src.connect(analyser); src.connect(gain); gain.connect(out);
    voice = { mic, ctx, gain, analyser, buf: new Uint8Array(new ArrayBuffer(analyser.fftSize)), muted: settings.startMuted };
    return { track: out.stream.getAudioTracks()[0] ?? null };
  } catch (error) {
    const name = (error as { name?: string })?.name ?? '';
    return { track: null, error: name === 'NotAllowedError' ? 'o Windows bloqueou o microfone (Configurações > Privacidade > Microfone)' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'microfone não encontrado' : 'não foi possível abrir o microfone' };
  }
}
function closeVoice() {
  if (!voice) return;
  voice.mic.getTracks().forEach((t) => t.stop());
  void voice.ctx.close().catch(() => undefined);
  voice = null;
}
export const hasVoice = () => voice !== null;
export const isMicMuted = () => voice?.muted ?? true;
/** Liga/desliga a sua voz no meio da gravação (o vídeo continua). */
export function setMicMuted(muted: boolean) {
  if (!voice) return;
  voice.muted = muted;
  voice.gain.gain.setTargetAtTime(muted ? 0 : 1, voice.ctx.currentTime, 0.015); // sem estalo
  window.dispatchEvent(new CustomEvent('apex:mic', { detail: { muted } }));
}
/** Nível da voz agora (0 a 1), para o medidor. */
export function micLevel(): number {
  if (!voice) return 0;
  voice.analyser.getByteTimeDomainData(voice.buf);
  let peak = 0;
  for (const v of voice.buf) peak = Math.max(peak, Math.abs(v - 128));
  return Math.min(1, peak / 90);
}

// ---------- Gravação ----------
interface RecState { recorder: MediaRecorder; stream: MediaStream; id: string | null; chunks: Blob[]; started: number; ext: 'mp4' | 'webm'; pending: Promise<unknown> }
let rec: RecState | null = null;
export const isRecording = () => rec !== null;
export const recordingStarted = () => rec?.started ?? 0;

function pickMime(withAudio: boolean): { mime: string; ext: 'mp4' | 'webm' } {
  const options: [string, 'mp4' | 'webm'][] = withAudio ? [
    ['video/mp4;codecs=avc1.640033,mp4a.40.2', 'mp4'], ['video/mp4;codecs=avc1,mp4a.40.2', 'mp4'], ['video/mp4;codecs=avc1.640033,opus', 'mp4'],
    ['video/webm;codecs=vp9,opus', 'webm'], ['video/webm;codecs=vp8,opus', 'webm'], ['video/webm', 'webm'],
  ] : [
    ['video/mp4;codecs=avc1.640033', 'mp4'], ['video/mp4;codecs=avc1', 'mp4'], ['video/mp4', 'mp4'],
    ['video/webm;codecs=vp9', 'webm'], ['video/webm;codecs=vp8', 'webm'], ['video/webm', 'webm'],
  ];
  for (const [mime, ext] of options) if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) return { mime, ext };
  return { mime: '', ext: 'webm' };
}

/** Grava a janela do Apex a até 60 fps. Vai salvando no disco a cada segundo (não pesa na memória). */
export async function startRecording(): Promise<boolean> {
  if (rec) return true;
  if (!navigator.mediaDevices?.getDisplayMedia) { notify({ kind: 'rec', ok: false, text: 'Gravação não disponível aqui.' }); return false; }
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 60, max: 60 } }, audio: false });
  } catch {
    // Reserva (app instalado): captura a própria janela do Apex pelo id dela.
    const sourceId = await window.apexDesktop?.recSource?.().catch(() => null);
    try {
      if (!sourceId) throw new Error('sem fonte');
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: sourceId, maxFrameRate: 60, minFrameRate: 30 } } } as unknown as MediaStreamConstraints);
    } catch { notify({ kind: 'rec', ok: false, text: 'Não foi possível iniciar a gravação da tela.' }); return false; }
  }
  const track = stream.getVideoTracks()[0];
  const settings = track?.getSettings() ?? {};
  const pixels = (settings.width ?? 1920) * (settings.height ?? 1080);
  // ~0,1 bit por pixel por quadro a 60 fps: 1080p ≈ 12 Mbps, 4K ≈ 40 Mbps (nítido e leve de gravar).
  const bitrate = Math.round(Math.min(45_000_000, Math.max(8_000_000, pixels * 60 * 0.1)));
  // Sua voz (opcional): o microfone entra como trilha de áudio; dá para silenciar no meio.
  const vs = loadVoice();
  let voiceNote = '';
  if (vs.on) {
    const v = await openVoice(vs);
    if (v.track) stream = new MediaStream([...stream.getVideoTracks(), v.track]);
    else voiceNote = ` · sem voz: ${v.error}`;
  }
  const withAudio = stream.getAudioTracks().length > 0;
  const { mime, ext } = pickMime(withAudio);
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: bitrate, ...(withAudio ? { audioBitsPerSecond: 160_000 } : {}) });
  } catch {
    closeVoice(); stream.getTracks().forEach((t) => t.stop());
    notify({ kind: 'rec', ok: false, text: 'Não foi possível iniciar a gravação.' }); return false;
  }
  const desktop = window.apexDesktop;
  const opened = desktop?.recOpen ? await desktop.recOpen({ name: 'Apex_gravacao', ext }) : null;
  const state: RecState = { recorder, stream, id: opened?.id ?? null, chunks: [], started: Date.now(), ext, pending: Promise.resolve() };
  recorder.ondataavailable = (event) => {
    if (!event.data.size) return;
    if (state.id && desktop?.recChunk) {
      const id = state.id;
      // Um pedaço que falhar não pode travar os seguintes (senão o vídeo para nos primeiros segundos).
      state.pending = state.pending.then(async () => desktop.recChunk!(id, await event.data.arrayBuffer())).catch(() => false);
    } else state.chunks.push(event.data);
  };
  recorder.onstop = () => void finish(state);
  track?.addEventListener('ended', () => { if (rec === state) stopRecording(); });
  recorder.start(1000);
  rec = state;
  notify({ kind: 'rec', ok: true, text: `Gravando a ${Math.round(settings.frameRate ?? 60)} fps${withAudio ? (isMicMuted() ? ' · voz muda (Alt+Shift+M para falar)' : ' · com a sua voz') : ''}${voiceNote}…` });
  return true;
}

export function stopRecording() {
  if (!rec) return;
  const state = rec;
  rec = null;
  try { state.recorder.stop(); } catch { void finish(state); }
  state.stream.getTracks().forEach((t) => t.stop());
  closeVoice();
}

async function finish(state: RecState) {
  await state.pending;
  const desktop = window.apexDesktop;
  const secs = Math.round((Date.now() - state.started) / 1000);
  if (state.id && desktop?.recClose) {
    const file = await desktop.recClose(state.id);
    notify({ kind: 'rec', ok: Boolean(file), text: file ? `Gravação salva (${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')})` : 'Falha ao salvar a gravação.', path: file ?? undefined });
    return;
  }
  // Navegador: baixa o arquivo.
  const blob = new Blob(state.chunks, { type: state.recorder.mimeType || 'video/webm' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `Apex_gravacao.${state.ext}`; a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  notify({ kind: 'rec', ok: true, text: 'Gravação baixada.' });
}
