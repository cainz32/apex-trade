import { StrictMode, Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';
import './theme-b.css';
import './theme-light.css';
import './theme-light-manual.css';
import './theme-limpo.css';
import './theme-v2.css';
import './theme-nova.css';

// Trava do dia: toda entrada (boleta, gráfico, Ctrl+K) passa pela conferência do Apex do PC antes de sair.
const dayplan = window.apexDesktop?.dayplan;
if (dayplan) {
  const original = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    if (method === 'POST' && /\/api\/bridge\/entry$/.test(url.split('?')[0])) {
      let body: { risk?: number | null; risk_unit?: string } = {};
      try { body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}'); } catch { /* sem corpo */ }
      const verdict = await dayplan.check(new URL(url, location.href).origin, typeof body.risk === 'number' ? body.risk : null, body.risk_unit);
      if (!verdict.ok) return new Response(JSON.stringify({ detail: verdict.reason ?? 'Trava do dia: entrada bloqueada.' }), { status: 409, headers: { 'Content-Type': 'application/json' } });
    }
    return original(input, init);
  };
}

// #brain abre o Trade Brain Apex (janela própria, mesmo conector); o resto é o Apex.
const BrainApp = lazy(() => import('./brain/BrainApp'));
const isBrain = location.hash.startsWith('#brain');

ReactDOM.createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isBrain ? <Suspense fallback={null}><BrainApp /></Suspense> : <App />}
  </StrictMode>,
);
