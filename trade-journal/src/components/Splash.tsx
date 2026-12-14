import { useEffect, useState } from 'react';
import { useData } from '../lib/store';
import { cloudAvailable } from '../lib/cloud';
import { useCloud } from './CloudCard';

export type Lang = 'pt' | 'en' | 'es';
export const LANGS: { id: Lang; label: string }[] = [{ id: 'pt', label: 'Português' }, { id: 'en', label: 'English' }, { id: 'es', label: 'Español' }];
/** Idioma do aparelho, se a pessoa ainda não escolheu. */
export const deviceLang = (): Lang => { const l = (navigator.language || 'pt').slice(0, 2); return l === 'en' || l === 'es' ? l : 'pt'; };

const TEXT: Record<Lang, { hi: (n: string) => string; hiAnon: string; quote: string; tap: string }> = {
  pt: { hi: (n) => `Bem-vindo, ${n}`, hiAnon: 'Bem-vindo de volta', quote: 'Pela aerodinâmica, a abelha não deveria conseguir voar. Mas ela não sabe disso — e voa assim mesmo.', tap: 'toque para entrar' },
  en: { hi: (n) => `Welcome, ${n}`, hiAnon: 'Welcome back', quote: 'Aerodynamically, the bumblebee shouldn’t be able to fly. But the bumblebee doesn’t know it — so it goes on flying anyway.', tap: 'tap to continue' },
  es: { hi: (n) => `Bienvenido, ${n}`, hiAnon: 'Bienvenido de nuevo', quote: 'Según la aerodinámica, la abeja no debería poder volar. Pero ella no lo sabe — y vuela de todos modos.', tap: 'toca para entrar' },
};

/** Abertura: saudação com o nome e a frase da abelha. Uma vez por visita; some sozinha ou com um toque. */
export default function Splash() {
  const d = useData();
  const c = useCloud();
  // no site com nuvem: a saudação só vem depois do login
  const gated = cloudAvailable && window.tj?.web === 'browser' && !c.user;
  const [show, setShow] = useState(() => { try { return sessionStorage.getItem('tj:splash') !== '1'; } catch { return true; } });
  const [leaving, setLeaving] = useState(false);
  const close = () => { setLeaving(true); window.setTimeout(() => setShow(false), 450); try { sessionStorage.setItem('tj:splash', '1'); } catch { /* ok */ } };
  useEffect(() => { if (!show || gated) return; const t = window.setTimeout(close, 3600); return () => window.clearTimeout(t); }, [show, gated]);
  // depois de entrar ou criar a conta: mostra de novo, já com o nome
  useEffect(() => { const f = () => { setLeaving(false); setShow(true); }; addEventListener('tj:hello', f); return () => removeEventListener('tj:hello', f); }, []);
  if (!show || gated) return null;
  const t = TEXT[(d.settings.lang as Lang) || deviceLang()] ?? TEXT.pt;
  const name = d.settings.name.trim().split(/\s+/)[0];
  return (
    <div className={`splash ${leaving ? 'out' : ''}`} onClick={close} role="dialog" aria-label={name ? t.hi(name) : t.hiAnon}>
      <div className="sp-in">
        <svg className="sp-bee" viewBox="0 0 64 64" aria-hidden="true">
          <ellipse cx="22" cy="20" rx="12" ry="8" transform="rotate(-25 22 20)" fill="currentColor" opacity=".28" />
          <ellipse cx="40" cy="19" rx="12" ry="8" transform="rotate(25 40 19)" fill="currentColor" opacity=".28" />
          <ellipse cx="32" cy="38" rx="15" ry="12" fill="var(--gold, #e8b65d)" />
          <path d="M24 30v17M32 26v24M40 30v17" stroke="#141414" strokeWidth="4" strokeLinecap="round" opacity=".85" />
          <circle cx="47" cy="36" r="2" fill="#141414" />
        </svg>
        <h1>{name ? t.hi(name) : t.hiAnon}</h1>
        <blockquote>“{t.quote}”</blockquote>
        <small>{t.tap}</small>
      </div>
    </div>
  );
}
