import { useEffect, useMemo, useState } from 'react';
import { Bell, BellOff, CandlestickChart, RefreshCw } from 'lucide-react';

const API = 'http://127.0.0.1:8765';
const CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'NZD', 'CHF', 'CNY'];
type Impact = 'high' | 'medium' | 'low' | 'none' | 'holiday';
type Range = 'yesterday' | 'today' | 'tomorrow' | 'week';

interface CalendarEvent {
  id: string; time: number; currency: string; impact: Impact; title: string;
  actual: string; forecast: string; previous: string; country: string; source: 'mt5' | 'ff'; ff_impact: Impact | null;
}
interface Payload { source: 'mt5' | 'ff' | 'mt5+ff' | 'none'; server_offset: number; events: CalendarEvent[] }

const IMPACT_LABEL: Record<Impact, string> = { high: 'Alto', medium: 'Médio', low: 'Baixo', none: 'Sem impacto', holiday: 'Feriado' };
const LEVEL: Record<Impact, number> = { high: 3, medium: 2, low: 1, none: 0, holiday: 0 };

function readPrefs(): { impacts: Impact[]; currencies: string[]; range: Range } {
  try {
    const raw = JSON.parse(localStorage.getItem('apex:calendar-prefs') ?? 'null');
    if (raw && Array.isArray(raw.impacts) && Array.isArray(raw.currencies)) return { impacts: raw.impacts, currencies: raw.currencies, range: raw.range ?? 'today' };
  } catch { /* sem armazenamento */ }
  return { impacts: ['high', 'medium'], currencies: [...CURRENCIES], range: 'today' };
}

/** Número de "256K", "4.2%", "-0.3B"… para comparar Atual × Projeção. */
function num(text: string): number | null {
  const m = text.replace(',', '.').match(/^\s*([-+]?\d*\.?\d+)\s*([KMBT]?)/i);
  if (!m) return null;
  const mult = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[m[2].toUpperCase() as 'K'] ?? 1;
  return Number(m[1]) * mult;
}

interface Props {
  connected: boolean;
  timezone: string;
  /** Moedas dos ativos abertos nos gráficos (filtro "Minhas moedas" e destaque nas linhas). */
  myCurrencies?: string[];
  /** Aviso 5 min antes da notícia forte e linhas das notícias no gráfico (Estudos). */
  alertOn?: boolean;
  onAlert?: () => void;
  onChart?: boolean;
  onToggleChart?: () => void;
}

/** Calendário econômico: MT5 em tempo real (pela EA) + impacto do Forex Factory. */
export default function EconomicCalendar({ connected, timezone, myCurrencies = [], alertOn = false, onAlert, onChart = false, onToggleChart }: Props) {
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(false);
  const [prefs, setPrefs] = useState(readPrefs);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { try { localStorage.setItem('apex:calendar-prefs', JSON.stringify(prefs)); } catch { /* sem armazenamento */ } }, [prefs]);
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, []);

  const load = async () => {
    setLoading(true);
    try {
      const response = await fetch(`${API}/api/calendar`, { signal: AbortSignal.timeout(12000) });
      if (response.ok) setData(await response.json() as Payload);
    } catch { /* mantém o último */ } finally { setLoading(false); }
  };
  // A cada 20 s: o "Atual" aparece logo depois da divulgação.
  useEffect(() => { void load(); const t = window.setInterval(() => void load(), 20000); return () => window.clearInterval(t); }, [connected]);

  const offset = data?.server_offset ?? 0;
  const utc = (e: CalendarEvent) => (e.time - offset) * 1000;
  const fmt = useMemo(() => {
    const make = (o: Intl.DateTimeFormatOptions) => { try { return new Intl.DateTimeFormat('pt-BR', { timeZone: timezone, ...o }); } catch { return new Intl.DateTimeFormat('pt-BR', o); } };
    return { day: make({ weekday: 'long', day: '2-digit', month: '2-digit' }), time: make({ hour: '2-digit', minute: '2-digit' }), key: make({ year: 'numeric', month: '2-digit', day: '2-digit' }) };
  }, [timezone]);
  const dayKey = (ms: number) => fmt.key.format(new Date(ms));
  const todayKey = dayKey(now);
  const shift = (days: number) => dayKey(now + days * 86400000);

  const effective = (e: CalendarEvent): Impact => e.ff_impact && e.ff_impact !== 'none' ? e.ff_impact : e.impact;
  const filtered = useMemo(() => (data?.events ?? []).filter((e) => {
    const key = dayKey(utc(e));
    const inRange = prefs.range === 'today' ? key === todayKey : prefs.range === 'tomorrow' ? key === shift(1) : prefs.range === 'yesterday' ? key === shift(-1) : utc(e) >= now - 86400000 && utc(e) <= now + 7 * 86400000;
    const imp = effective(e);
    return inRange && (imp === 'holiday' || prefs.impacts.includes(imp)) && (prefs.currencies.includes(e.currency) || !CURRENCIES.includes(e.currency) && prefs.currencies.length === CURRENCIES.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [data, prefs, todayKey, now]);

  const next = filtered.find((e) => utc(e) > now && LEVEL[effective(e)] >= 2) ?? filtered.find((e) => utc(e) > now);
  const countdown = (ms: number) => {
    const s = Math.max(0, Math.floor((ms - now) / 1000));
    const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const sec = s % 60;
    return h ? `${h}h ${String(m).padStart(2, '0')}min` : `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  };
  const groups = useMemo(() => {
    const out: { key: string; label: string; items: CalendarEvent[] }[] = [];
    for (const e of filtered) {
      const key = dayKey(utc(e));
      let g = out[out.length - 1];
      if (!g || g.key !== key) { g = { key, label: fmt.day.format(new Date(utc(e))), items: [] }; out.push(g); }
      g.items.push(e);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, fmt]);

  const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  const sourceText = !data ? 'Carregando…'
    : data.source === 'mt5+ff' ? 'Tempo real pelo MT5 · impacto do Forex Factory'
      : data.source === 'mt5' ? 'Tempo real pelo MT5 (Forex Factory indisponível)'
        : data.source === 'ff' ? 'Forex Factory: abra a BoletaRisco 2.10 com a ponte ligada para o "Atual" em tempo real'
          : 'Sem dados: abra a BoletaRisco 2.10 ou verifique a internet';

  let nowLinePlaced = false;
  return (
    <section className="ec" aria-label="Calendário econômico">
      <header className="ec-head">
        <div><h2>Calendário econômico</h2><span className={`ec-source ${data?.source?.startsWith('mt5') ? 'live' : ''}`}>{data?.source?.startsWith('mt5') && <i className="ec-dot" />}{sourceText}</span></div>
        {next && (() => {
          const left = utc(next) - now;
          return (
            <div className={`ec-next ${effective(next)} ${left < 15 * 60000 ? 'soon' : ''}`}>
              <span className="ec-next-label"><Bars impact={effective(next)} />Próxima notícia {IMPACT_LABEL[effective(next)].toLowerCase()}</span>
              <b>{next.currency} · {next.title}</b>
              <span className="ec-next-row">
                <span className="ec-count">em {countdown(utc(next))}</span>
                <span className="ec-next-nums">{next.forecast && <>Proj. <b>{next.forecast}</b></>}{next.previous && <> · Ant. <b>{next.previous}</b></>}</span>
              </span>
              <span className="ec-next-acts">
                {onAlert && <button className={alertOn ? 'on' : ''} onClick={onAlert} title="Som e notificação 5 min antes de notícia de alto impacto">{alertOn ? <Bell size={13} /> : <BellOff size={13} />}Aviso 5 min antes</button>}
                {onToggleChart && <button className={onChart ? 'on' : ''} onClick={onToggleChart} title="Linha vertical das notícias de alto impacto no gráfico"><CandlestickChart size={13} />No gráfico</button>}
              </span>
            </div>
          );
        })()}
      </header>
      <div className="ec-filters">
        <div className="db-seg" role="group" aria-label="Período">
          {([['yesterday', 'Ontem'], ['today', 'Hoje'], ['tomorrow', 'Amanhã'], ['week', 'Próximos 7 dias']] as [Range, string][]).map(([v, l]) => <button key={v} className={prefs.range === v ? 'active' : ''} onClick={() => setPrefs({ ...prefs, range: v })}>{l}</button>)}
        </div>
        <div className="ec-impacts" role="group" aria-label="Impacto">
          {(['high', 'medium', 'low'] as Impact[]).map((imp) => <button key={imp} className={`${imp} ${prefs.impacts.includes(imp) ? 'on' : ''}`} aria-pressed={prefs.impacts.includes(imp)} onClick={() => setPrefs({ ...prefs, impacts: toggle(prefs.impacts, imp) })}><Bars impact={imp} />{IMPACT_LABEL[imp]}</button>)}
        </div>
        <div className="ec-ccys" role="group" aria-label="Moedas">
          {CURRENCIES.map((c) => <button key={c} className={prefs.currencies.includes(c) ? 'on' : ''} aria-pressed={prefs.currencies.includes(c)} onClick={() => setPrefs({ ...prefs, currencies: toggle(prefs.currencies, c) })}>{c}</button>)}
          {myCurrencies.length > 0 && <button className="ec-all mine" onClick={() => setPrefs({ ...prefs, currencies: myCurrencies.filter((c) => CURRENCIES.includes(c)) })} title={`Moedas dos gráficos abertos: ${myCurrencies.join(', ')}`}>Minhas moedas</button>}
          <button className="ec-all" onClick={() => setPrefs({ ...prefs, currencies: prefs.currencies.length === CURRENCIES.length ? ['USD'] : [...CURRENCIES] })}>{prefs.currencies.length === CURRENCIES.length ? 'Só USD' : 'Todas'}</button>
        </div>
        <button className="db-icon" aria-label="Atualizar" onClick={() => void load()}><RefreshCw size={14} className={loading ? 'spin' : ''} /></button>
      </div>

      <div className="ec-table">
        <div className="ec-row head"><span>HORA</span><span>MOEDA</span><span>IMPACTO</span><span>EVENTO</span><span>ATUAL</span><span>PROJEÇÃO</span><span>ANTERIOR</span></div>
        {groups.length === 0 && <div className="ec-empty">{data ? 'Nenhuma notícia com esses filtros.' : 'Carregando calendário…'}</div>}
        {groups.map((g) => (
          <div key={g.key}>
            <div className={`ec-day ${g.key === todayKey ? 'today' : ''}`}>{g.label}{g.key === todayKey ? ' · hoje' : ''}</div>
            {g.items.map((e) => {
              const t = utc(e);
              const past = t <= now;
              const showNow = !nowLinePlaced && !past && g.key === todayKey;
              if (showNow) nowLinePlaced = true;
              const imp = effective(e);
              const a = num(e.actual); const f = num(e.forecast);
              const beat = a !== null && f !== null ? (a > f ? 'pos' : a < f ? 'neg' : '') : '';
              const soon = !past && t - now < 15 * 60000;
              return (
                <div key={e.id}>
                  {showNow && <div className="ec-now"><span>agora {fmt.time.format(new Date(now))}</span></div>}
                  <div className={`ec-row ${past ? 'past' : ''} ${soon ? 'soon' : ''} ${imp} ${myCurrencies.includes(e.currency) ? 'mine' : ''}`}>
                    <span className="ec-time">{fmt.time.format(new Date(t))}{soon && <small>em {countdown(t)}</small>}</span>
                    <b>{e.currency}</b>
                    <span title={`${IMPACT_LABEL[imp]}${e.ff_impact && e.source === 'mt5' ? ' (Forex Factory)' : ''}`}><Bars impact={imp} /></span>
                    <span className="ec-title">{e.title}</span>
                    <b className={`ec-num ${beat}`}>{e.actual || (past && e.source === 'mt5' ? '…' : '')}</b>
                    <span className="ec-num">{e.forecast}</span>
                    <span className="ec-num muted">{e.previous}</span>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <p className="ec-foot">Horários no fuso escolhido no gráfico. Atual em verde = acima da projeção; vermelho = abaixo (o efeito na moeda depende do indicador).</p>
    </section>
  );
}

function Bars({ impact }: { impact: Impact }) {
  const level = LEVEL[impact];
  return <span className={`ec-bars ${impact}`} aria-hidden="true">{[1, 2, 3].map((i) => <i key={i} className={i <= level ? 'on' : ''} />)}</span>;
}
