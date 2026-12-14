import type { ReactNode } from 'react';
import { X } from 'lucide-react';

export function Modal({ title, onClose, children, wide = false, footer }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  return (
    <div className="modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-label={title}>
        <header><h2>{title}</h2><button className="icon" onClick={onClose} aria-label="Fechar"><X size={18} /></button></header>
        <div className="modal-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
}

export function Field({ label, children, hint, span = 1 }: { label: string; children: ReactNode; hint?: string; span?: number }) {
  return <label className="field" style={{ gridColumn: `span ${span}` }}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

export function Card({ title, extra, children, className = '' }: { title?: string; extra?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{(title || extra) && <h3><span>{title}</span>{extra}</h3>}{children}</section>;
}

export function Kpi({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'pos' | 'neg' | '' }) {
  return <div className="kpi"><small>{label}</small><b className={tone ?? ''}>{value}</b>{sub && <em>{sub}</em>}</div>;
}

export function Chips({ options, value, onChange, multi = false }: { options: string[]; value: string[]; onChange: (v: string[]) => void; multi?: boolean }) {
  return (
    <div className="chips">{options.map((o) => {
      const on = value.includes(o);
      return <button key={o} type="button" className={on ? 'on' : ''} onClick={() => onChange(multi ? (on ? value.filter((x) => x !== o) : [...value, o]) : on ? [] : [o])}>{o}</button>;
    })}</div>
  );
}
