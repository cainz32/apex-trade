import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';

/** Controle do vídeo usado pelas notas (marcar o tempo, pular, velocidade). */
export interface PlayerApi { time: () => number; seek: (t: number) => void; rate: (r: number) => void; playing: () => boolean }

declare global { interface Window { YT?: { Player: new (el: HTMLElement, o: unknown) => YTPlayer; PlayerState: { PLAYING: number } }; onYouTubeIframeAPIReady?: () => void } }
interface YTPlayer { getCurrentTime(): number; seekTo(t: number, a: boolean): void; setPlaybackRate(r: number): void; getPlayerState(): number; destroy(): void }

export function youtubeId(url: string) {
  const m = url.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/))([\w-]{11})/);
  return m ? m[1] : null;
}
export const isDirectVideo = (url: string) => /^https?:\/\/.+\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(url);
export const fmtTime = (s: number) => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };

let ytLoad: Promise<void> | null = null;
function loadYT() {
  if (window.YT?.Player) return Promise.resolve();
  if (ytLoad) return ytLoad;
  ytLoad = new Promise<void>((ok, fail) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); ok(); };
    const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.async = true;
    s.onerror = () => { ytLoad = null; fail(new Error('sem internet')); };
    document.head.appendChild(s);
  });
  return ytLoad;
}

/** Vídeo do YouTube ou arquivo de vídeo (link direto .mp4/.webm). */
const VideoPlayer = forwardRef<PlayerApi, { url: string }>(function VideoPlayer({ url }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const yt = useRef<YTPlayer | null>(null);
  const vid = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState('');
  const id = youtubeId(url);
  useImperativeHandle(ref, () => ({
    time: () => (yt.current ? yt.current.getCurrentTime() : vid.current?.currentTime ?? 0),
    seek: (t) => { if (yt.current) yt.current.seekTo(Math.max(0, t), true); else if (vid.current) vid.current.currentTime = Math.max(0, t); },
    rate: (r) => { if (yt.current) yt.current.setPlaybackRate(r); else if (vid.current) vid.current.playbackRate = r; },
    playing: () => (yt.current ? yt.current.getPlayerState() === window.YT?.PlayerState.PLAYING : Boolean(vid.current && !vid.current.paused)),
  }), []);
  useEffect(() => {
    if (!id || !host.current) return;
    let dead = false; setErr('');
    const el = document.createElement('div'); host.current.innerHTML = ''; host.current.appendChild(el);
    loadYT().then(() => {
      if (dead || !window.YT) return;
      yt.current = new window.YT.Player(el, { videoId: id, width: '100%', height: '100%', host: 'https://www.youtube-nocookie.com',
        playerVars: { rel: 0, modestbranding: 1, playsinline: 1, origin: location.protocol.startsWith('http') ? location.origin : undefined },
        events: { onError: (e: { data: number }) => setErr(e.data === 101 || e.data === 150 ? 'O dono do vídeo não deixa ele tocar fora do YouTube.' : e.data === 153 ? 'O YouTube recusou este player. Atualize o Trade Journal.' : 'Não consegui tocar este vídeo.') } });
    }).catch(() => setErr('Sem internet: o vídeo do YouTube precisa de conexão.'));
    return () => { dead = true; try { yt.current?.destroy(); } catch { /* ok */ } yt.current = null; };
  }, [id]);
  if (id) return <div className="vp"><div ref={host} className="vp-host" />{err && <div className="vp-err">{err}<a href={url} target="_blank" rel="noreferrer">Abrir no YouTube</a></div>}</div>;
  if (isDirectVideo(url)) return <div className="vp"><video ref={vid} src={url} controls className="vp-host" /></div>;
  return <div className="vp"><div className="vp-err">Link não reconhecido. Use um link do YouTube ou de um arquivo .mp4.<a href={url} target="_blank" rel="noreferrer">Abrir link</a></div></div>;
});
export default VideoPlayer;
