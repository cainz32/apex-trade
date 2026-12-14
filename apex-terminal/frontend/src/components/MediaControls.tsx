import { useEffect, useRef, useState } from 'react';
import { Camera, Circle, FolderOpen, Mic, MicOff, Monitor, Square } from 'lucide-react';
import { hasVoice, isMicMuted, isRecording, listMics, loadShotQuality, loadVoice, micLevel, recordingStarted, saveShotQuality, saveVoice, setMicMuted, shootChart, shootWindow, startRecording, stopRecording, type ShotQuality, type VoiceSettings } from '../lib/capture';

/** Câmera no topo: print do gráfico (Alt+S), da tela (Alt+Shift+S) e gravação a 60 fps (Alt+Shift+R). */
export default function MediaControls() {
  const [open, setOpen] = useState(false);
  const [quality, setQuality] = useState<ShotQuality>(loadShotQuality);
  const [recording, setRecording] = useState(false);
  const [, tick] = useState(0);
  const [toast, setToast] = useState<{ ok: boolean; text: string; path?: string } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [voiceCfg, setVoiceCfg] = useState<VoiceSettings>(loadVoice);
  const [mics, setMics] = useState<{ id: string; label: string }[]>([]);
  const [muted, setMuted] = useState(true);
  const meter = useRef<HTMLSpanElement>(null);
  const setVoice = (patch: Partial<VoiceSettings>) => setVoiceCfg((cur) => { const next = { ...cur, ...patch }; saveVoice(next); return next; });
  // Liga a voz: pede o microfone uma vez (o Windows mostra os nomes dos microfones depois disso).
  const enableVoice = async (on: boolean) => {
    setVoice({ on });
    if (!on) return;
    try { const s = await navigator.mediaDevices.getUserMedia({ audio: true }); s.getTracks().forEach((t) => t.stop()); } catch { /* o aviso sai ao gravar */ }
    setMics(await listMics());
  };
  useEffect(() => { if (open && voiceCfg.on) void listMics().then(setMics); }, [open, voiceCfg.on]);
  // Medidor da voz (anel no botão do microfone) enquanto grava.
  useEffect(() => {
    if (!recording) return;
    let raf = 0;
    const loop = () => { const el = meter.current; if (el) el.style.setProperty('--lvl', String(isMicMuted() ? 0 : micLevel())); raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [recording]);
  const desktop = typeof window !== 'undefined' ? window.apexDesktop : undefined;

  useEffect(() => {
    const onMedia = (event: Event) => {
      const d = (event as CustomEvent<{ kind: string; ok: boolean; text: string; path?: string }>).detail;
      setRecording(isRecording());
      setMuted(isMicMuted());
      setToast({ ok: d.ok, text: d.text, path: d.path });
    };
    const onKey = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.code === 'KeyS') { event.preventDefault(); void (event.shiftKey ? shootWindow() : shootChart()); }
      if (event.code === 'KeyR' && event.shiftKey) { event.preventDefault(); if (isRecording()) stopRecording(); else void startRecording(); }
      if (event.code === 'KeyM' && event.shiftKey && hasVoice()) { event.preventDefault(); setMicMuted(!isMicMuted()); }
    };
    const onMic = (event: Event) => setMuted((event as CustomEvent<{ muted: boolean }>).detail.muted);
    window.addEventListener('apex:mic', onMic);
    window.addEventListener('apex:media', onMedia);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('apex:media', onMedia); window.removeEventListener('keydown', onKey); window.removeEventListener('apex:mic', onMic); };
  }, []);
  useEffect(() => {
    if (!recording) return;
    const t = window.setInterval(() => tick((v) => v + 1), 1000);
    return () => window.clearInterval(t);
  }, [recording]);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);

  const secs = recording ? Math.floor((Date.now() - recordingStarted()) / 1000) : 0;
  const run = (fn: () => unknown) => { setOpen(false); window.setTimeout(() => void fn(), 60); }; // fecha o menu antes do print
  const pickQuality = (q: ShotQuality) => { setQuality(q); saveShotQuality(q); };
  return (
    <div className="b-menu-wrap media" ref={ref}>
      {recording
        ? <span className="rec-group">
          {hasVoice() && <button className={`rec-mic ${muted ? 'muted' : ''}`} onClick={() => setMicMuted(!muted)} title={muted ? 'Ligar a sua voz (Alt+Shift+M)' : 'Silenciar a sua voz (Alt+Shift+M)'} aria-label={muted ? 'Ligar microfone' : 'Silenciar microfone'} aria-pressed={!muted}>
            <span className="lvl" ref={meter} />{muted ? <MicOff size={13} /> : <Mic size={13} />}</button>}
          <button className="rec-pill" onClick={stopRecording} title="Parar gravação (Alt+Shift+R)"><i />{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}<Square size={11} /></button>
        </span>
        : <button className={`b-icon ${open ? 'active' : ''}`} onClick={() => setOpen((v) => !v)} aria-label="Print e gravação" title="Print e gravação (Alt+S)"><Camera size={16} /></button>}
      {open && <div className="b-glass b-menu right media-menu">
        <div className="b-menu-title">CAPTURA</div>
        <button onClick={() => run(shootChart)}><Camera size={14} /> Print do gráfico <kbd>Alt+S</kbd></button>
        <button onClick={() => run(shootWindow)}><Monitor size={14} /> Print da tela inteira <kbd>Alt+Shift+S</kbd></button>
        <button onClick={() => run(startRecording)}><Circle size={14} className="rec-dot" /> Gravar a tela (60 fps) <kbd>Alt+Shift+R</kbd></button>
        <div className="b-menu-title">SUA VOZ NA GRAVAÇÃO</div>
        <button className="media-toggle" role="switch" aria-checked={voiceCfg.on} onClick={() => void enableVoice(!voiceCfg.on)}><Mic size={14} /> Gravar minha voz<i className={voiceCfg.on ? 'on' : ''} /></button>
        {voiceCfg.on && <>
          <select className="media-select" value={voiceCfg.deviceId} onChange={(e) => setVoice({ deviceId: e.target.value })} aria-label="Microfone">
            <option value="">Microfone padrão do Windows</option>
            {mics.filter((m) => m.id && m.id !== 'default' && m.id !== 'communications').map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
          <button className="media-toggle" role="switch" aria-checked={voiceCfg.startMuted} onClick={() => setVoice({ startMuted: !voiceCfg.startMuted })}><MicOff size={14} /> Começar mudo<i className={voiceCfg.startMuted ? 'on' : ''} /></button>
          <small className="media-note">Mudo, você fala só quando quiser. Gravando: clique no microfone ao lado do tempo ou use <kbd>Alt+Shift+M</kbd> para falar / silenciar.</small>
        </>}
        <div className="b-menu-title">QUALIDADE DO PRINT</div>
        <div className="media-q" role="radiogroup" aria-label="Qualidade do print">
          {([['auto', '4K'], [1, 'Tela'], [2, '2×'], [3, '3×']] as [ShotQuality, string][]).map(([q, label]) => (
            <button key={String(q)} role="radio" aria-checked={quality === q} className={quality === q ? 'on' : ''} onClick={() => pickQuality(q)}>{label}</button>
          ))}
        </div>
        <small className="media-note">4K: amplia até ~3840 px de largura. O print também vai para a área de transferência (Ctrl+V).</small>
        {desktop?.openMediaFolder && <>
          <button onClick={() => { setOpen(false); void desktop.openMediaFolder!('image'); }}><FolderOpen size={14} /> Abrir pasta dos prints</button>
          <button onClick={() => { setOpen(false); void desktop.openMediaFolder!('video'); }}><FolderOpen size={14} /> Abrir pasta das gravações</button>
        </>}
      </div>}
      {toast && <div className={`media-toast ${toast.ok ? 'ok' : 'err'}`} role="status">
        <span>{toast.text}</span>
        {toast.path && desktop?.showFile && <button onClick={() => void desktop.showFile!(toast.path!)}>Mostrar</button>}
      </div>}
    </div>
  );
}
