import { useState } from 'react';
import { ChevronLeft, ChevronRight, Pencil, Star } from 'lucide-react';
import type { Trade } from '../lib/store';
import { toggleStar, useData } from '../lib/store';
import { fmtMoney, fmtR, net, rOf, sessionOf } from '../lib/stats';
import { Modal } from './ui';
import TradeChart from './TradeChart';

/** Ver a operação: gráfico com entrada e saída em destaque, números, notas e prints. Setas passam para a próxima. */
export default function TradeView({ list, start, onClose, onEdit }: { list: Trade[]; start: number; onClose: () => void; onEdit: (t: Trade) => void }) {
  const d = useData(); const cur = d.settings.currency;
  const [i, setI] = useState(start);
  const t = d.trades.find((x) => x.id === list[i]?.id) ?? list[i];
  if (!t) return null;
  const n = net(t); const r = rOf(t);
  const acc = d.accounts.find((a) => a.id === t.accountId)?.name;
  const mins = t.close ? Math.round((Date.parse(t.close) - Date.parse(t.open)) / 60000) : null;
  const dur = mins === null ? '—' : mins < 60 ? `${mins} min` : mins < 1440 ? `${Math.floor(mins / 60)}h${String(mins % 60).padStart(2, '0')}` : `${Math.round(mins / 1440)} dias`;
  const num = (v?: number) => (typeof v === 'number' ? v.toLocaleString('pt-BR', { maximumFractionDigits: 6 }) : '—');
  return (
    <Modal title={`${t.symbol} · ${t.side}`} onClose={onClose} wide
      footer={<>
        <button className="ghost sm" disabled={i <= 0} onClick={() => setI(i - 1)} aria-label="Operação anterior"><ChevronLeft size={15} /></button>
        <span className="muted">{i + 1} de {list.length}</span>
        <button className="ghost sm" disabled={i >= list.length - 1} onClick={() => setI(i + 1)} aria-label="Próxima operação"><ChevronRight size={15} /></button>
        <span className="sp" />
        <button className={`ghost ${t.starred ? 'on-star' : ''}`} onClick={() => toggleStar(t.id)}><Star size={15} /> {t.starred ? 'Na Vitrine' : 'Fixar'}</button>
        <button className="primary" onClick={() => onEdit(t)}><Pencil size={14} /> Editar</button>
      </>}>
      <div className="tv">
        <div className="tv-head">
          <span className={`side ${t.side === 'Compra' ? 'b' : 's'}`}>{t.side === 'Compra' ? 'COMPRA' : 'VENDA'}</span>
          <b className={`tv-net ${n >= 0 ? 'pos' : 'neg'}`}>{fmtMoney(n, cur, true)}</b>
          {r !== null && <span className="chip">{fmtR(r)}</span>}
          <span className="muted">{new Date(t.open).toLocaleString('pt-BR', { dateStyle: 'medium', timeStyle: 'short' })} · {sessionOf(t.open)}{acc ? ` · ${acc}` : ''}</span>
        </div>
        <TradeChart key={t.id} trade={t} />
        <div className="tv-nums">
          <div><small>Entrada</small><b>{num(t.entry)}</b></div><div><small>Saída</small><b>{num(t.exit)}</b></div>
          <div><small>Stop</small><b className="neg">{num(t.sl)}</b></div><div><small>Alvo</small><b className="pos">{num(t.tp)}</b></div>
          <div><small>Lote</small><b>{num(t.qty)}</b></div><div><small>Duração</small><b>{dur}</b></div>
        </div>
        {(t.setup || t.tags.length > 0 || t.mistakes.length > 0) && <div className="sc-tags">{t.setup && <span className="tag blue">{t.setup}</span>}{t.tags.map((x) => <span key={x} className="tag">{x}</span>)}{t.mistakes.map((x) => <span key={x} className="tag red">{x}</span>)}</div>}
        {t.notes && <p className="tv-notes">{t.notes}</p>}
        {t.images.length > 0 && <div className="tv-imgs">{t.images.map((src, k) => <a key={k} href={src} target="_blank" rel="noreferrer"><img src={src} alt={`Print ${k + 1}`} /></a>)}</div>}
      </div>
    </Modal>
  );
}
