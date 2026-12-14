import { useCallback, useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, MonitorUp, Plus, Settings2, Trash2 } from 'lucide-react';
import type { AutoLoginList } from '../desktop';
import { CHART_BROKER, isChartLocked, setChartOnly, useChartOnly } from '../lib/chartOnly';

const API = 'http://127.0.0.1:8765';

export interface Terminal {
  id: string; path: string; name: string; running: boolean; active?: boolean; window_hidden?: boolean;
  account?: { server?: string | null; masked_login?: string | null; trade_mode?: string | null } | null;
}
interface Listing { terminals: Terminal[]; discovered: Terminal[]; minimized: boolean; max: number; windows: boolean; hide_mt5?: boolean }

interface Props {
  connected: boolean;
  activeId?: string | null;
  onActivated: () => void;
  onListing?: (list: Terminal[]) => void;
}

const post = async (path: string, body: unknown, timeout = 15000) => {
  const response = await fetch(`${API}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
  const payload = await response.json() as Record<string, unknown>;
  if (!response.ok) throw new Error(typeof payload.detail === 'string' ? payload.detail : 'O conector recusou o pedido.');
  return payload;
};

/** Um MT5 por corretora/mesa: o Apex abre todos e você escolhe qual está usando (sem login, sem tirar a boleta). */
export default function TerminalSwitcher({ connected, activeId, onActivated, onListing }: Props) {
  const [data, setData] = useState<Listing | null>(null);
  const [managing, setManaging] = useState(false);
  const [draft, setDraft] = useState<{ path: string; name: string }[]>([]);
  const [minimized, setMinimized] = useState(true);
  const [manual, setManual] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const chartOnly = useChartOnly();
  // Login automático por MT5 (Apex 2.0): cada MT5 entra sozinho na conta dele.
  const auto = typeof window !== 'undefined' ? window.apexDesktop?.autologin : undefined;
  const [logins, setLogins] = useState<AutoLoginList>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState({ login: '', server: '', password: '' });
  useEffect(() => {
    if (!auto) return;
    const read = () => void auto.get().then(setLogins).catch(() => undefined);
    read();
    const t = window.setInterval(read, 10000);
    return () => window.clearInterval(t);
  }, [auto]);
  const openLogin = (t: Terminal) => {
    const bound = logins[t.id];
    setEditing(editing === t.id ? null : t.id); setMessage(null);
    setForm({ login: bound ? String(bound.login) : '', server: bound?.server ?? t.account?.server ?? '', password: '' });
  };
  const saveLogin = async (t: Terminal) => {
    if (!auto) return;
    setBusy(`login-${t.id}`); setMessage(null);
    try {
      const r = await auto.set({ id: t.id, login: Number(form.login), server: form.server.trim(), password: form.password || undefined, name: t.name });
      if (r.list) setLogins(r.list);
      setMessage({ ok: r.ok, text: r.ok ? `${t.name}: ${r.message} Daqui em diante ele entra sozinho nessa conta.` : `${t.name}: ${r.message}` });
      if (r.ok) { setEditing(null); setForm({ login: '', server: '', password: '' }); }
    } catch (error) { setMessage({ ok: false, text: error instanceof Error ? error.message : 'Não foi possível salvar.' }); } finally { setBusy(null); }
  };
  const stopLogin = async (t: Terminal) => {
    if (!auto) return;
    setLogins(await auto.remove(t.id)); setEditing(null);
    setMessage({ ok: true, text: `${t.name} não entra mais sozinho (a senha continua guardada nas contas salvas).` });
  };

  const load = useCallback(async () => {
    try {
      const response = await fetch(`${API}/api/terminals`, { signal: AbortSignal.timeout(6000) });
      if (!response.ok) return;
      const next = await response.json() as Listing;
      setData(next); onListing?.(next.terminals);
    } catch { /* conector fora: a seção some */ }
  }, [onListing]);
  useEffect(() => { void load(); const t = window.setInterval(() => void load(), 5000); return () => window.clearInterval(t); }, [load]);

  if (!data) return null;
  const startManage = () => {
    setDraft(data.terminals.map((t) => ({ path: t.path, name: t.name })));
    setMinimized(data.minimized); setManaging(true); setMessage(null);
  };
  const saveManage = async () => {
    setBusy('save');
    try {
      const next = await post('/api/terminals/config', { terminals: draft, minimized }) as unknown as Listing;
      setData(next); onListing?.(next.terminals); setManaging(false);
      setMessage({ ok: true, text: draft.length ? 'Lista salva. O Apex abre esses MT5 sempre que iniciar.' : 'Lista vazia: o Apex usa o MT5 padrão.' });
    } catch (error) { setMessage({ ok: false, text: error instanceof Error ? error.message : 'Não foi possível salvar.' }); } finally { setBusy(null); }
  };
  const activate = async (t: Terminal) => {
    setBusy(t.id); setMessage(null);
    try {
      await post('/api/terminals/activate', { id: t.id }, 40000);
      setMessage({ ok: true, text: `Usando ${t.name}.` });
      onActivated(); void load();
    } catch (error) { setMessage({ ok: false, text: error instanceof Error ? error.message : 'O MT5 não respondeu.' }); } finally { setBusy(null); }
  };
  const setHideMode = async (on: boolean) => {
    setBusy('hide'); setMessage(null);
    try { const next = await post('/api/terminals/hide-mode', { on }) as unknown as Listing; setData(next); setMessage({ ok: true, text: on ? 'MT5 escondidos: eles continuam rodando por trás.' : 'MT5 de volta na barra de tarefas (minimizados).' }); }
    catch (error) { setMessage({ ok: false, text: error instanceof Error ? error.message : 'Não foi possível.' }); } finally { setBusy(null); }
  };
  const showWindow = async (t: Terminal, show: boolean) => {
    setBusy(`win-${t.id}`); setMessage(null);
    try { const next = await post('/api/terminals/window', { id: t.id, show }) as unknown as Listing; setData(next); if (show) setMessage({ ok: true, text: `${t.name} na tela. Quando terminar, clique no olho para esconder de novo (o X do MT5 fecha o programa).` }); }
    catch (error) { setMessage({ ok: false, text: error instanceof Error ? error.message : 'Não foi possível.' }); } finally { setBusy(null); }
  };
  const openOnly = async (t: Terminal) => {
    setBusy(`open-${t.id}`);
    try { await post('/api/terminals/open', { id: t.id }); window.setTimeout(() => void load(), 3000); } catch (error) { setMessage({ ok: false, text: error instanceof Error ? error.message : 'Não abriu.' }); } finally { setBusy(null); }
  };
  const label = (t: Terminal) => {
    const bound = logins[t.id];
    const auto_ = bound ? (bound.last && !bound.last.ok ? ` · login falhou: ${bound.last.message}` : ` · entra sozinho (••••${String(bound.login).slice(-4)})`) : '';
    return `${t.account?.masked_login ? `${t.account.server ?? ''} · ${t.account.masked_login}` : t.running ? 'aberto' : 'fechado'}${data?.hide_mt5 && t.running ? (t.window_hidden ? ' · escondido' : ' · na tela') : ''}${auto_}`;
  };
  const current = (t: Terminal) => connected && (activeId ? t.id === activeId : t.active);

  return (
    <div className="term">
      {!managing && data.terminals.length > 0 && data.windows && <button className={`term-hide ${data.hide_mt5 ? 'on' : ''}`} disabled={busy !== null}
        onClick={() => void setHideMode(!data.hide_mt5)} aria-pressed={Boolean(data.hide_mt5)}>
        {data.hide_mt5 ? <EyeOff size={15} /> : <Eye size={15} />}
        <span><b>MT5 escondidos</b><small>Só o Apex na tela. Os MT5 seguem rodando por trás (gráficos, contas e ordens) e gastam menos processador.</small></span>
        <i className={`sync-switch ${data.hide_mt5 ? 'on' : ''}`} aria-hidden="true" />
      </button>}
      <div className="b-menu-title term-title">MT5 NESTE PC {data.terminals.length > 0 && <small>{data.terminals.length}/{data.max}</small>}
        {!managing && <button className="term-manage" onClick={startManage}><Settings2 size={12} /> Gerenciar</button>}
      </div>
      {!managing && data.terminals.length === 0 && <p className="acc-note">Opere várias corretoras e mesas sem trocar de conta: instale o MT5 de cada uma (ex.: OANDA para o gráfico, a da sua mesa para as ordens) e marque-os em <b>Gerenciar</b>. O Apex abre todos (escondidos, se quiser) e cada um entra sozinho na conta dele.</p>}
      {!managing && data.terminals.map((t) => (
        <div key={t.id} className={`acc-row term-row ${current(t) ? 'current' : ''}`}>
          <i className={`term-dot ${t.running ? 'on' : ''}`} title={t.running ? 'Aberto' : 'Fechado'} />
          <span><b>{t.name}</b><small>{label(t)}</small></span>
          {data.hide_mt5 && t.running && <button className="b-icon term-eye" disabled={busy !== null}
            title={t.window_hidden ? 'Mostrar este MT5 (configurar a boleta, ver o Diário)' : 'Esconder este MT5 de novo'}
            aria-label={t.window_hidden ? `Mostrar ${t.name}` : `Esconder ${t.name}`} onClick={() => void showWindow(t, Boolean(t.window_hidden))}>
            {t.window_hidden ? <Eye size={14} /> : <EyeOff size={14} />}</button>}
          {isChartLocked(t.id) || CHART_BROKER.test(`${t.name} ${t.account?.server ?? ''}`)
            ? <span className="term-role on" title="Conta de gráfico (Alpha Capital/ACG, OANDA): só dá o preço dos gráficos. Nunca recebe ordens.">Só gráfico</span>
            : <button className={`term-role ${chartOnly.includes(t.id) ? 'on' : ''}`} aria-pressed={chartOnly.includes(t.id)}
            title={chartOnly.includes(t.id) ? 'Só gráfico: o preço de todos os gráficos vem deste MT5; ele não aparece na boleta nem mostra saldo. Clique para virar conta de operação.' : 'Conta de operação (aparece na boleta). Clique para usar este MT5 só para o gráfico.'}
            onClick={() => setChartOnly(t.id, !chartOnly.includes(t.id))}>{chartOnly.includes(t.id) ? 'Só gráfico' : 'Ordens'}</button>}
          {auto && <button className={`b-icon ${logins[t.id] ? 'term-key-on' : ''}`} disabled={busy !== null} title={logins[t.id] ? 'Conta ligada: este MT5 entra sozinho. Clique para trocar.' : 'Entrar sozinho: ligue uma conta a este MT5 (login, servidor e senha uma vez só)'}
            aria-label={`Login automático de ${t.name}`} aria-expanded={editing === t.id} onClick={() => openLogin(t)}><KeyRound size={14} /></button>}
          {current(t) ? <em>{data.terminals.length > 1 ? 'principal' : 'em uso'}</em> : <>
            {!t.running && <button className="b-icon" title="Só abrir este MT5" aria-label={`Abrir ${t.name}`} disabled={busy !== null} onClick={() => void openOnly(t)}><MonitorUp size={14} /></button>}
            <button className="acc-enter" disabled={busy !== null} title="Tornar este o MT5 principal (recarrega os gráficos). Para ver outra conta num gráfico, use a etiqueta da conta no próprio gráfico."
              onClick={() => void activate(t)}>{busy === t.id ? 'Ligando…' : 'Usar'}</button>
          </>}
        </div>
      ))}
      {!managing && editing && (() => { const t = data.terminals.find((x) => x.id === editing); if (!t) return null; return (
        <div className="term-login" role="group" aria-label={`Login automático de ${t.name}`}>
          <strong>{t.name}: entrar sozinho</strong>
          <small>Digite uma vez. A senha fica guardada criptografada no Windows e o Apex entra nessa conta sempre que este MT5 abrir (mesmo escondido).</small>
          <div className="term-login-grid">
            <label>Login<input inputMode="numeric" autoComplete="off" value={form.login} onChange={(e) => setForm((f) => ({ ...f, login: e.target.value.replace(/\D/g, '') }))} /></label>
            <label>Servidor<input autoComplete="off" value={form.server} placeholder="ex.: OANDA-Demo-1" onChange={(e) => setForm((f) => ({ ...f, server: e.target.value }))} /></label>
          </div>
          <label>Senha<input type="password" autoComplete="new-password" value={form.password} placeholder={logins[t.id] ? 'deixe vazio para manter a guardada' : 'senha da conta'} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} /></label>
          <div className="acc-actions">
            {logins[t.id] && <button className="secondary-button" disabled={busy !== null} onClick={() => void stopLogin(t)}>Parar de entrar sozinho</button>}
            <button className="secondary-button" onClick={() => setEditing(null)}>Cancelar</button>
            <button className="acc-primary" disabled={busy !== null || !form.login || !form.server.trim()} onClick={() => void saveLogin(t)}>{busy === `login-${t.id}` ? 'Entrando…' : 'Salvar e entrar'}</button>
          </div>
        </div>); })()}
      {managing && <div className="term-form">
        {draft.length === 0 && <p className="acc-note">Nenhum MT5 marcado. Escolha abaixo os que o Apex deve usar (até {data.max}).</p>}
        {draft.map((d, i) => (
          <div key={d.path} className="term-edit">
            <input value={d.name} maxLength={40} aria-label="Apelido" onChange={(e) => setDraft((list) => list.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
            <small title={d.path}>{d.path}</small>
            <button className="b-icon" aria-label="Tirar da lista" title="Tirar da lista (não desinstala)" onClick={() => setDraft((list) => list.filter((_, j) => j !== i))}><Trash2 size={13} /></button>
          </div>
        ))}
        {(() => {
          const free = [...data.terminals, ...data.discovered].filter((t) => !draft.some((d) => d.path.toLowerCase() === t.path.toLowerCase()));
          return free.length > 0 && <>
            <div className="b-menu-title">ENCONTRADOS NESTE PC</div>
            {free.map((t) => (
              <button key={t.id} className="term-found" disabled={draft.length >= data.max} onClick={() => setDraft((list) => [...list, { path: t.path, name: t.name }])}>
                <Plus size={13} /><span><b>{t.name}</b><small>{t.path}</small></span>
              </button>
            ))}
          </>;
        })()}
        {!data.windows && <p className="acc-note">A procura automática só funciona no Windows.</p>}
        <label className="term-manual">Outro MT5 (caminho do terminal64.exe)
          <span><input value={manual} placeholder="C:\…\terminal64.exe" onChange={(e) => setManual(e.target.value)} />
            <button className="secondary-button" disabled={!manual.trim() || draft.length >= data.max} onClick={() => { setDraft((list) => [...list, { path: manual.trim().replace(/^"|"$/g, ''), name: '' }]); setManual(''); }}>Adicionar</button></span>
        </label>
        <label className="acc-check"><input type="checkbox" checked={minimized} onChange={(e) => setMinimized(e.target.checked)} /> Abrir os MT5 minimizados</label>
        <p className="acc-note">Em cada MT5 ligue o Algo Trading uma vez. Depois use o botão de chave ao lado de cada MT5 para ele entrar sozinho na conta. Não precisa de EA no gráfico: o Apex 2.0 manda as ordens direto.</p>
        <div className="acc-actions">
          <button className="secondary-button" onClick={() => setManaging(false)}>Cancelar</button>
          <button className="acc-primary" disabled={busy !== null} onClick={() => void saveManage()}>{busy === 'save' ? 'Salvando…' : 'Salvar'}</button>
        </div>
      </div>}
      {message && <div className={`acc-msg ${message.ok ? 'ok' : 'err'}`}>{message.text}</div>}
    </div>
  );
}
