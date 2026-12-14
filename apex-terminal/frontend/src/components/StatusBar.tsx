import { memo, useEffect, useState } from 'react';
import type { NewsEvent, SessionsSettings } from './ChartOverlays';

interface Props {
  accounts: number;
  connected: boolean;
  news: NewsEvent[];
  serverOffset: number;
  sessions: SessionsSettings;
  timezone: string;
  onNews: () => void;
  onAccounts: () => void;
  /** Nova cara: cada conta com bolinha e o tempo de resposta (a "só gráfico" aparece como gráfico). */
  links?: { id: string; name: string; color: string; ok: boolean; ms: number | null; chartOnly: boolean }[];
  /** Nova cara: quanto do plano do dia já foi usado. */
  plan?: string | null;
}

const fmtLeft = (sec: number) => {
  const m = Math.max(0, Math.round(sec / 60));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
};
const nyMinutesNow = () => {
  const p: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date())) p[part.type] = part.value;
  return (Number(p.hour) % 24) * 60 + Number(p.minute) + Number(p.second) / 60;
};
const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return ((h || 0) % 24) * 60 + (m || 0); };

/** Barra de status (visual Limpo, como na Open Market): contas, próxima notícia forte, sessão, fuso e relógio.
 *  Atualiza sozinha a cada segundo sem redesenhar o resto do Apex. */
function StatusBar({ accounts, connected, news, serverOffset, sessions, timezone, onNews, onAccounts, links, plan }: Props) {
  const [, tick] = useState(0);
  useEffect(() => { const t = window.setInterval(() => tick((v) => v + 1), 1000); return () => window.clearInterval(t); }, []);
  const now = Date.now() / 1000;
  const next = news.filter((e) => (e.ff_impact ?? e.impact) === 'high').map((e) => ({ e, left: e.time - serverOffset - now })).filter((x) => x.left > -300).sort((a, b) => a.left - b.left)[0];
  // Sessão: a que está aberta (e quando fecha) ou a próxima a abrir (horário de NY das suas killzones).
  const nm = nyMinutesNow();
  let session = '';
  const list = sessions.sessions.filter((s) => s.show);
  for (const s of list) {
    const a = toMin(s.start); const b = toMin(s.end);
    const open = a <= b ? nm >= a && nm < b : nm >= a || nm < b;
    if (open) { session = `${s.name} fecha em ${fmtLeft(((b - nm + 1440) % 1440) * 60)}`; break; }
  }
  if (!session && list.length) {
    const upcoming = list.map((s) => ({ s, left: ((toMin(s.start) - nm + 1440) % 1440) * 60 })).sort((a, b) => a.left - b.left)[0];
    session = `${upcoming.s.name} abre em ${fmtLeft(upcoming.left)}`;
  }
  let clock = ''; let tzLabel = timezone.split('/').pop()?.replace('_', ' ') ?? '';
  try {
    clock = new Intl.DateTimeFormat('pt-BR', { timeZone: timezone, hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date());
    const off = new Intl.DateTimeFormat('en-US', { timeZone: timezone, timeZoneName: 'shortOffset' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value;
    if (off) tzLabel = off.replace('GMT', 'UTC').replace('-', '−');
  } catch { clock = new Date().toLocaleTimeString('pt-BR'); }
  return (
    <footer className="b-status" aria-label="Barra de status">
      {links && links.length > 0
        ? links.map((l) => <button key={l.id} className="chip nv-link" onClick={onAccounts} title={l.ok ? `${l.name}: conectada${l.ms !== null ? ` · resposta em ${l.ms} ms` : ''}` : `${l.name}: sem conexão`}>
          <span className={`dot ${l.ok ? (l.chartOnly ? 'chart' : '') : 'off'}`} />{l.name}<em>{!l.ok ? 'offline' : l.chartOnly ? 'gráfico' : l.ms !== null ? `${l.ms} ms` : ''}</em></button>)
        : <button className="chip" onClick={onAccounts} title="Contas do MT5"><span className={`dot ${connected ? '' : 'off'}`} />{connected ? `${accounts} conta${accounts === 1 ? '' : 's'} · MT5` : 'MT5 desconectado'}</button>}
      {next && <button className="ev chip" onClick={onNews} title={`${next.e.currency} · ${next.e.title}`}><i />{next.e.currency} {next.e.title.length > 28 ? `${next.e.title.slice(0, 28)}…` : next.e.title} {next.left > 0 ? `em ${fmtLeft(next.left)}` : 'agora'}</button>}
      {session && <span>{session}</span>}
      <span className="sp" />
      {plan && <span className="nv-plan">{plan}</span>}
      <span>{tzLabel}</span>
      <b>{clock}</b>
    </footer>
  );
}

export default memo(StatusBar);
