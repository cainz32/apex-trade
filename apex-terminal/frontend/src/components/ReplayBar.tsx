import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { ChevronDown, ChevronUp, GripVertical, MousePointerClick, Pause, Play, StepForward, X } from 'lucide-react';
import { money, type SymbolSpec } from '../lib/drawings';
import { summarize, tradeMoney, tradeR, type SimTrade } from '../lib/replay';

interface Props {
  phase: 'pick' | 'on';
  playing: boolean;
  speed: number;
  loading: boolean;
  note: string | null;
  /** Fim da última vela mostrada (horário do servidor). */
  end: number | null;
  formatTime: (time: number) => string;
  trades: SimTrade[];
  spec: SymbolSpec;
  price: number;
  timezone: string;
  serverOffset: number;
  onPlay: () => void;
  onStep: () => void;
  onSpeed: (speed: number) => void;
  onPickDate: (serverTime: number) => void;
  onRepick: () => void;
  onBuy: (risk: number) => void;
  onSell: (risk: number) => void;
  onCloseAll: () => void;
  onExit: () => void;
}

const SPEEDS: [number, string][] = [[0.5, '0,5×'], [1, '1×'], [2, '2×'], [4, '4×'], [10, '10×']];

/** Diferença (s) entre o horário de parede do fuso e o UTC naquele instante. */
function zoneOffset(zone: string, ms: number): number {
  const d = new Date(ms);
  return (Date.parse(d.toLocaleString('en-US', { timeZone: zone })) - Date.parse(d.toLocaleString('en-US', { timeZone: 'UTC' }))) / 1000;
}
/** "AAAA-MM-DDTHH:MM" no fuso do gráfico → horário do servidor (o mesmo dos candles). */
function toServer(value: string, timezone: string, serverOffset: number): number | null {
  const asUtc = Date.parse(`${value}:00Z`);
  if (!Number.isFinite(asUtc)) return null;
  if (timezone === 'server') return asUtc / 1000;
  if (timezone === 'local') return new Date(value).getTime() / 1000 + serverOffset;
  let utc = asUtc - zoneOffset(timezone, asUtc) * 1000;
  utc = asUtc - zoneOffset(timezone, utc) * 1000; // horário de verão
  return Math.floor(utc / 1000) + serverOffset;
}
function defaultStart(timezone: string): string {
  const zone = timezone === 'server' || timezone === 'local' ? undefined : timezone;
  try { return `${new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() - 86400000))}T00:00`; } catch { return ''; }
}
/** Posição da barra dentro do gráfico em frações (0–1): vale para qualquer tamanho de janela. */
type BarPos = { x: number; y: number };
const POS_KEY = 'apex:replay-bar-pos';
const readPos = (): BarPos | null => { try { const v = JSON.parse(localStorage.getItem(POS_KEY) ?? 'null') as BarPos | null; return v && Number.isFinite(v.x) && Number.isFinite(v.y) ? v : null; } catch { return null; } };
const readRisk = () => { try { const v = Number(localStorage.getItem('apex:replay-risk')); return v > 0 ? v : 100; } catch { return 100; } };

/** Barra do replay: escolher o início, play/pausa/avançar, velocidade e operar simulado. */
export default function ReplayBar(p: Props) {
  const [date, setDate] = useState(() => defaultStart(p.timezone));
  const [risk, setRisk] = useState(readRisk);
  const [list, setList] = useState(false);
  const setRiskSaved = (v: number) => { setRisk(v); try { localStorage.setItem('apex:replay-risk', String(v)); } catch { /* sem armazenamento */ } };
  const sum = summarize(p.trades, p.spec);
  const open = p.trades.filter((t) => t.status === 'open');
  const openMoney = open.reduce((a, t) => a + tradeMoney(t, p.spec, p.price), 0);
  const cur = p.spec.currency;
  const signed = (v: number) => `${v >= 0 ? '+' : '−'}${money(Math.abs(v), cur)}`;
  // Arrastar pela alça (⋮⋮); duplo clique na alça volta ao lugar padrão.
  const barRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<BarPos | null>(readPos);
  const [, setSize] = useState(0);
  useEffect(() => {
    const parent = barRef.current?.parentElement;
    if (!parent || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setSize((v) => v + 1));
    ro.observe(parent);
    return () => ro.disconnect();
  }, []);
  const place = (): { left: number; top: number } | null => {
    const bar = barRef.current; const parent = bar?.parentElement;
    if (!pos || !bar || !parent) return null;
    const maxX = Math.max(0, parent.clientWidth - bar.offsetWidth); const maxY = Math.max(0, parent.clientHeight - bar.offsetHeight);
    return { left: Math.round(pos.x * maxX), top: Math.round(pos.y * maxY) };
  };
  const startDrag = (event: ReactPointerEvent) => {
    const bar = barRef.current; const parent = bar?.parentElement;
    if (!bar || !parent || event.button !== 0) return;
    event.preventDefault();
    const pr = parent.getBoundingClientRect(); const br = bar.getBoundingClientRect();
    const dx = event.clientX - br.left; const dy = event.clientY - br.top;
    let last: BarPos | null = null;
    const move = (e: PointerEvent) => {
      const maxX = Math.max(1, pr.width - br.width); const maxY = Math.max(1, pr.height - br.height);
      last = { x: Math.min(1, Math.max(0, (e.clientX - pr.left - dx) / maxX)), y: Math.min(1, Math.max(0, (e.clientY - pr.top - dy) / maxY)) };
      setPos(last);
    };
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      if (last) { try { localStorage.setItem(POS_KEY, JSON.stringify(last)); } catch { /* sem armazenamento */ } }
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const resetPos = () => { setPos(null); try { localStorage.removeItem(POS_KEY); } catch { /* sem armazenamento */ } };
  const placed = place();
  const listBelow = placed !== null && pos !== null && pos.y < 0.4;

  const start = () => { const t = toServer(date, p.timezone, p.serverOffset); if (t !== null) p.onPickDate(t); };

  return (
    <div ref={barRef} className={`replay-bar ${placed ? 'moved' : ''} ${listBelow ? 'list-below' : ''}`} role="toolbar" aria-label="Replay de mercado" style={placed ?? undefined} onPointerDown={(event) => event.stopPropagation()}>
      <span className="rb-grip" title="Arraste para mover a barra (duplo clique: volta ao lugar padrão)" aria-label="Mover a barra do replay" onPointerDown={startDrag} onDoubleClick={resetPos}><GripVertical size={14} /></span>
      <span className="rb-tag">REPLAY</span>
      {p.phase === 'pick' ? <>
        <span className="rb-hint"><MousePointerClick size={13} /> Clique na vela de início ou</span>
        <input type="datetime-local" aria-label="Data e hora de início" value={date} onChange={(event) => setDate(event.target.value)} />
        <button className="rb-main" disabled={p.loading || !date} onClick={start}>{p.loading ? 'Carregando…' : 'Começar'}</button>
      </> : <>
        <span className="rb-time" title="Fim da última vela mostrada">{p.end ? p.formatTime(p.end) : '—'}</span>
        <button className="rb-icon" aria-label={p.playing ? 'Pausar' : 'Reproduzir'} title={`${p.playing ? 'Pausar' : 'Reproduzir'} (Shift+↓)`} onClick={p.onPlay}>{p.playing ? <Pause size={15} /> : <Play size={15} />}</button>
        <button className="rb-icon" aria-label="Avançar uma vela" title="Avançar uma vela (Shift+→)" onClick={p.onStep}><StepForward size={15} /></button>
        <select aria-label="Velocidade" value={p.speed} onChange={(event) => p.onSpeed(Number(event.target.value))}>{SPEEDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <button className="rb-link" onClick={p.onRepick} title="Escolher outro ponto de início">Outro início</button>
        <span className="rb-sep" />
        <label className="rb-risk">Risco<input type="number" min={1} value={risk} onChange={(event) => { const v = Number(event.target.value); if (v > 0) setRiskSaved(v); }} /><small>{cur}</small></label>
        <button className="rb-buy" onClick={() => p.onBuy(risk)} title="Compra simulada a mercado: stop 1,5×ATR e alvo 2R (arraste as linhas)">Comprar</button>
        <button className="rb-sell" onClick={() => p.onSell(risk)} title="Venda simulada a mercado: stop 1,5×ATR e alvo 2R (arraste as linhas)">Vender</button>
        {open.length > 0 && <button className="rb-link" onClick={p.onCloseAll}>Zerar ({open.length}) <b className={openMoney >= 0 ? 'pos' : 'neg'}>{signed(openMoney)}</b></button>}
        <span className="rb-sep" />
        <button className="rb-stats" onClick={() => setList((v) => !v)} aria-expanded={list} title="Resultados deste replay">
          <span>{sum.trades} {sum.trades === 1 ? 'trade' : 'trades'}</span>
          {sum.trades > 0 && <><span>{Math.round(sum.winRate * 100)}% acerto</span><b className={sum.totalR >= 0 ? 'pos' : 'neg'}>{sum.totalR >= 0 ? '+' : ''}{sum.totalR.toFixed(1)}R</b><b className={sum.money >= 0 ? 'pos' : 'neg'}>{signed(sum.money)}</b></>}
          {list ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
        </button>
      </>}
      {p.note && <span className="rb-note">{p.note}</span>}
      <span className="b-spacer" />
      <button className="rb-icon" aria-label="Sair do replay" title="Sair do replay (volta ao tempo real)" onClick={p.onExit}><X size={15} /></button>
      {list && p.phase === 'on' && (
        <div className="rb-list">
          {p.trades.length === 0 && <p>Nenhuma operação ainda. Use Comprar/Vender aqui ou a ferramenta de posição (botão direito › Comprar/Vender) — tudo simulado.</p>}
          {[...p.trades].reverse().map((t) => {
            const r = tradeR(t, p.price); const m = tradeMoney(t, p.spec, p.price);
            return (
              <div key={t.id} className={`rb-row ${t.status}`}>
                <b className={t.buy ? 'buy' : 'sell'}>{t.buy ? 'COMPRA' : 'VENDA'}</b>
                <span>{p.formatTime(t.openTime ?? t.placedTime)}</span>
                <span>lote {t.lot}</span>
                <span>{t.status === 'pending' ? 'pendente' : t.status === 'open' ? 'aberta' : t.reason === 'stop' ? 'stop' : t.reason === 'target' ? 'alvo' : 'manual'}</span>
                <b className={r >= 0 ? 'pos' : 'neg'}>{t.status === 'pending' ? '—' : `${r >= 0 ? '+' : ''}${r.toFixed(2)}R`}</b>
                <b className={m >= 0 ? 'pos' : 'neg'}>{t.status === 'pending' ? '' : signed(m)}</b>
              </div>
            );
          })}
          <p className="rb-foot">Stop e alvo na mesma vela contam como stop (conservador). Ao sair, o resultado fica salvo no computador.</p>
        </div>
      )}
    </div>
  );
}
