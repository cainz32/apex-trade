import { useEffect, useMemo, useState } from 'react';
import { BarChart3, BookOpen, Building2, ChevronsLeft, ChevronsRight, GraduationCap, LayoutDashboard, Menu, NotebookPen, Palette, Plus, Settings, SlidersHorizontal, Star, Upload, Wallet, X, Cloud, CloudOff } from 'lucide-react';
import { getData, isReady, loadData, useData, type Trade } from './lib/store';
import { syncApex } from './lib/importers';
import { prefetchCandles } from './lib/tradeCandles';
import { applyLook } from './lib/look';
import { activeCount, applyFilter, defaultFilter, scope, type Filter } from './lib/filters';
import { localDay, net, setBeBand } from './lib/stats';
import Dashboard from './pages/Dashboard';
import Journal from './pages/Journal';
import Showcase from './pages/Showcase';
import Playbook from './pages/Playbook';
import Study from './pages/Study';
import Analytics from './pages/Analytics';
import PropFirm from './pages/PropFirm';
import ImportPage from './pages/ImportPage';
import SettingsPage from './pages/SettingsPage';
import TradeForm from './components/TradeForm';
import Desk from './components/Desk';
import Rail from './components/Rail';
import Coach from './components/Coach';
import Backdrop from './components/Backdrop';
import LookModal from './components/LookModal';
import FiltersModal from './components/FiltersModal';
import { Welcome, useCloud } from './components/CloudCard';
import Splash from './components/Splash';
import { cloudAvailable } from './lib/cloud';

const NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }, { id: 'diario', label: 'Diário', icon: NotebookPen },
  { id: 'vitrine', label: 'Vitrine', icon: Star }, { id: 'estrategia', label: 'Estratégia', icon: BookOpen },
  { id: 'estudos', label: 'Estudos', icon: GraduationCap }, { id: 'analises', label: 'Análises', icon: BarChart3 },
  { id: 'prop', label: 'Prop firm', icon: Building2 },
] as const;
type Page = (typeof NAV)[number]['id'] | 'importar' | 'config';

/** Celular / tela estreita: navegação embaixo e uma coluna só. */
function useNarrow() {
  const q = '(max-width: 760px)';
  const [n, setN] = useState(() => window.matchMedia(q).matches);
  useEffect(() => { const m = window.matchMedia(q); const f = () => setN(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  return n;
}
const MOBILE_MAIN = ['dashboard', 'diario', 'vitrine', 'analises'] as const;

const LS = (k: string, def: boolean) => { try { const v = localStorage.getItem(`tj:${k}`); return v === null ? def : v === '1'; } catch { return def; } };
const SAVE = (k: string, v: boolean) => { try { localStorage.setItem(`tj:${k}`, v ? '1' : '0'); } catch { /* ok */ } };

export default function App() {
  const d = useData();
  const [ready, setReady] = useState(isReady());
  const [page, setPage] = useState<Page>('dashboard');
  const [filter, setFilter] = useState<Filter>(defaultFilter);
  const [newTrade, setNewTrade] = useState(false);
  const [edit, setEdit] = useState<Trade | null>(null);
  const [look, setLook] = useState(false);
  const [filters, setFilters] = useState(false);
  const [sync, setSync] = useState<string | null>(null);
  const [desk, setDesk] = useState(() => LS('desk', window.innerWidth >= 1250));
  const [rail, setRail] = useState(() => LS('rail', window.innerWidth >= 1450));
  const narrow = useNarrow();
  const cloud = useCloud();
  const [more, setMore] = useState(false);
  const [mDesk, setMDesk] = useState(false);
  useEffect(() => { void loadData().then(() => setReady(true)); }, []);
  useEffect(() => { setMore(false); setMDesk(false); }, [page]);
  setBeBand(d.settings.look.beBand);
  useEffect(() => { applyLook(d.settings.look); }, [d.settings.look]);
  // Busca do Apex: ao abrir e a cada 5 minutos (se ligado)
  useEffect(() => {
    if (!d.settings.apexSync || (window.tj?.web === 'browser' && !d.settings.apexWeb)) return;
    const run = () => void syncApex(30).then((r) => { if (r.added) setSync(`${r.added} operações novas do Apex`); });
    const first = window.setTimeout(run, 2500); const t = window.setInterval(run, 5 * 60 * 1000);
    return () => { window.clearTimeout(first); window.clearInterval(t); };
  }, [d.settings.apexSync, d.settings.apexWeb]);
  // Guarda no PC as velas de cada operação (uma vez só): depois o gráfico abre sem internet e sem o Apex.
  useEffect(() => {
    if (!ready) return;
    const run = () => void prefetchCandles(getData().trades);
    const first = window.setTimeout(run, 8000); const t = window.setInterval(run, 10 * 60 * 1000);
    return () => { window.clearTimeout(first); window.clearInterval(t); };
  }, [ready]);
  useEffect(() => { if (!sync) return; const t = window.setTimeout(() => setSync(null), 6000); return () => window.clearTimeout(t); }, [sync]);

  const scoped = useMemo(() => scope(d.trades, filter, d), [d, filter]);
  const trades = useMemo(() => applyFilter(d.trades, filter, d), [d, filter]);
  const today = scoped.filter((t) => localDay(t.open) === localDay(new Date().toISOString()));
  const todayNet = today.reduce((s, t) => s + net(t), 0);
  const limit = d.settings.lockOnLimit && ((d.settings.maxTradesDay > 0 && today.length >= d.settings.maxTradesDay) || (d.settings.maxLossDay > 0 && todayNet <= -d.settings.maxLossDay));
  const nf = activeCount(filter);
  const tog = (k: 'desk' | 'rail', v: boolean) => { SAVE(k, v); (k === 'desk' ? setDesk : setRail)(v); };
  const go = (p: string) => setPage(p as Page);
  const where = cloud.user ? `Na nuvem · ${cloud.user.email}` : window.tj?.web === 'browser' ? 'Seus dados ficam só neste navegador' : 'Seus dados ficam só neste PC';
  return (
    <div className="app2">
      <Backdrop look={d.settings.look} />
      <header className="topnav">
        <button className="brand2" onClick={() => setPage('dashboard')}><i className="mark" /><span>Trade<em>Journal</em></span></button>
        <nav>{NAV.map((n) => <button key={n.id} className={page === n.id ? 'on' : ''} onClick={() => setPage(n.id)}><n.icon size={14} />{n.label}</button>)}</nav>
        <span className="sp" />
        <button className={`tn-btn ${nf ? 'on' : ''}`} onClick={() => setFilters(true)} title="Filtros"><SlidersHorizontal size={15} />{nf > 0 && <em>{nf}</em>}</button>
        <button className="tn-btn" onClick={() => setLook((v) => !v)} title="Aparência"><Palette size={15} /></button>
        <button className={`tn-btn ${page === 'importar' ? 'on' : ''}`} onClick={() => setPage('importar')} title="Importar"><Upload size={15} /></button>
        <button className={`tn-btn ${page === 'config' ? 'on' : ''}`} onClick={() => setPage('config')} title="Configurações"><Settings size={15} /></button>
        {cloudAvailable && <button className={`tn-btn cl-btn ${cloud.user ? `in ${cloud.status}` : ''}`} onClick={() => setPage('config')} title={cloud.user ? `Conta: ${cloud.user.email}` : 'Entrar na conta'}>{cloud.user ? <Cloud size={15} /> : <CloudOff size={15} />}</button>}
        <button className="primary sm" onClick={() => setNewTrade(true)} aria-label="Registrar trade"><Plus size={14} /><span className="tn-label">Registrar trade</span></button>
      </header>
      <div className={`body2 ${desk ? '' : 'no-desk'} ${rail ? '' : 'no-rail'}`}>
        {narrow ? null : desk ? <Desk filter={filter} setFilter={setFilter} onAccounts={() => setPage('prop')} onClose={() => tog('desk', false)} /> : <button className="reopen l" onClick={() => tog('desk', true)} title="Mostrar a mesa"><ChevronsRight size={14} /></button>}
        <main className="center panel">
          <div className="scroll">
          {limit && <div className="banner bad"><b>Limite do dia atingido.</b><small>Você bateu {today.length >= d.settings.maxTradesDay && d.settings.maxTradesDay ? `${today.length} trades` : 'a perda máxima'} hoje. Feche a plataforma e volte amanhã.</small></div>}
          {page === 'dashboard' && <Dashboard trades={trades} scoped={scoped} filter={filter} setFilter={setFilter} go={go} />}
          {page === 'diario' && <Journal trades={trades} scoped={scoped} onNew={() => setNewTrade(true)} />}
          {page === 'vitrine' && <Showcase all={scoped} />}
          {page === 'estrategia' && <Playbook trades={trades} />}
          {page === 'estudos' && <Study trades={scoped} />}
          {page === 'analises' && <Analytics trades={trades} filter={filter} onFilters={() => setFilters(true)} />}
          {page === 'prop' && <PropFirm />}
          {page === 'importar' && <ImportPage />}
          {page === 'config' && <SettingsPage />}
          </div>
          <Coach trades={trades} />
        </main>
        {narrow ? null : rail ? <Rail trades={scoped} onTrade={setEdit} onClose={() => tog('rail', false)} /> : <button className="reopen r" onClick={() => tog('rail', true)} title="Mostrar o plano"><ChevronsLeft size={14} /></button>}
      </div>
      <footer className="foot">
        <div className="pillbar xs dark">{(['real', 'sim'] as const).map((m) => <button key={m} className={filter.mode === m ? 'on' : ''} onClick={() => setFilter({ ...filter, mode: m, account: '' })}>{m === 'real' ? 'Dinheiro real' : 'Dinheiro simulado'}</button>)}</div>
        <span className="sp" /><span className="muted">{where}</span><span className="sp" />
        <span className="muted">{d.accounts.length} contas · {d.trades.length} trades</span>
      </footer>
      {narrow && <nav className="mnav" aria-label="Navegação">
        {NAV.filter((n) => (MOBILE_MAIN as readonly string[]).includes(n.id)).map((n) => <button key={n.id} className={page === n.id ? 'on' : ''} onClick={() => setPage(n.id)}><n.icon size={19} /><span>{n.label}</span></button>)}
        <button className={more || !(MOBILE_MAIN as readonly string[]).includes(page) ? 'on' : ''} onClick={() => setMore((v) => !v)}><Menu size={19} /><span>Mais</span></button>
      </nav>}
      {narrow && more && <div className="msheet-bg" onClick={() => setMore(false)}><div className="msheet" onClick={(e) => e.stopPropagation()}>
        <div className="msheet-h"><b>Mais</b><button className="icon" onClick={() => setMore(false)} aria-label="Fechar"><X size={16} /></button></div>
        <div className="msheet-g">
          {NAV.filter((n) => !(MOBILE_MAIN as readonly string[]).includes(n.id)).map((n) => <button key={n.id} className={page === n.id ? 'on' : ''} onClick={() => setPage(n.id)}><n.icon size={18} />{n.label}</button>)}
          <button onClick={() => { setMore(false); setMDesk(true); }}><Wallet size={18} />Contas e mesa</button>
          <button className={page === 'importar' ? 'on' : ''} onClick={() => setPage('importar')}><Upload size={18} />Importar</button>
          <button className={page === 'config' ? 'on' : ''} onClick={() => setPage('config')}><Settings size={18} />Configurações</button>
        </div>
        <div className="pillbar xs dark">{(['real', 'sim'] as const).map((m) => <button key={m} className={filter.mode === m ? 'on' : ''} onClick={() => setFilter({ ...filter, mode: m, account: '' })}>{m === 'real' ? 'Dinheiro real' : 'Dinheiro simulado'}</button>)}</div>
        <small className="muted">{where} · {d.accounts.length} contas · {d.trades.length} trades</small>
      </div></div>}
      {narrow && mDesk && <div className="msheet-bg" onClick={() => setMDesk(false)}><div className="msheet tall panel" onClick={(e) => e.stopPropagation()}>
        <Desk filter={filter} setFilter={setFilter} onAccounts={() => { setMDesk(false); setPage('prop'); }} onClose={() => setMDesk(false)} />
      </div></div>}
      <Welcome />
      {ready && <Splash />}
      {sync && <div className="toast">{sync}</div>}
      {newTrade && <TradeForm onClose={() => setNewTrade(false)} />}
      {edit && <TradeForm trade={edit} onClose={() => setEdit(null)} />}
      {look && <LookModal onClose={() => setLook(false)} />}
      {filters && <FiltersModal filter={filter} setFilter={setFilter} onClose={() => setFilters(false)} />}
    </div>
  );
}
