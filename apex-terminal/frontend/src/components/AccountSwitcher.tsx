import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, LogIn, Plus, Trash2, X } from 'lucide-react';
import type { Mt5Status } from '../lib/types';
import TerminalSwitcher, { type Terminal } from './TerminalSwitcher';
import { shortAccountName } from '../lib/accounts';

const API = 'http://127.0.0.1:8765';
const LOCAL_KEY = 'apex:accounts:browser';

export interface SavedAccount { login: number; server: string; name: string; hasPassword: boolean }
interface Current { login?: number; name?: string; company?: string; server?: string; balance?: number; currency?: string; trade_mode?: string }

interface Props {
  status: Mt5Status;
  backendReachable: boolean;
  onSwitched: () => void;
  /** MT5 principal é "só gráfico" (ex.: OANDA): o botão não mostra o nome nem a conta dela. */
  hideName?: boolean;
  /** Topo limpo: só a bolinha de conexão (o nome aparece ao passar o mouse e no painel). */
  compact?: boolean;
}

// No app instalado a lista e as senhas ficam no Electron (criptografadas). No navegador, só login/servidor.
const desktop = () => window.apexDesktop?.accounts;
async function listAccounts(): Promise<SavedAccount[]> {
  const api = desktop();
  if (api) return api.list();
  try { return JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '[]') as SavedAccount[]; } catch { return []; }
}
async function saveAccount(input: { login: number; server: string; name: string; password: string; remember: boolean }): Promise<SavedAccount[]> {
  const api = desktop();
  if (api) return api.save(input);
  const list = (await listAccounts()).filter((a) => !(a.login === input.login && a.server === input.server));
  list.push({ login: input.login, server: input.server, name: input.name, hasPassword: false });
  localStorage.setItem(LOCAL_KEY, JSON.stringify(list));
  return list;
}
async function removeAccount(account: SavedAccount): Promise<SavedAccount[]> {
  const api = desktop();
  if (api) return api.remove({ login: account.login, server: account.server });
  const list = (await listAccounts()).filter((a) => !(a.login === account.login && a.server === account.server));
  localStorage.setItem(LOCAL_KEY, JSON.stringify(list));
  return list;
}
async function loginAccount(input: { login: number; server: string; password?: string }): Promise<{ ok: boolean; message?: string }> {
  const api = desktop();
  if (api) return api.login(input);
  const response = await fetch(`${API}/api/mt5/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input), signal: AbortSignal.timeout(30000) });
  const payload = await response.json() as { detail?: unknown };
  return response.ok ? { ok: true } : { ok: false, message: typeof payload.detail === 'string' ? payload.detail : 'O MT5 recusou a troca de conta.' };
}

export default function AccountSwitcher({ status, backendReachable, onSwitched, hideName = false, compact = false }: Props) {
  const [open, setOpen] = useState(false);
  const [accounts, setAccounts] = useState<SavedAccount[]>([]);
  const [current, setCurrent] = useState<Current | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [form, setForm] = useState({ login: '', server: '', password: '', name: '', remember: true });
  const [servers, setServers] = useState<string[]>([]);
  useEffect(() => {
    if (!adding || !status.connected) return;
    fetch(`${API}/api/mt5/servers`, { signal: AbortSignal.timeout(4000) })
      .then((response) => (response.ok ? response.json() : { servers: [] }))
      .then((data: { servers?: string[] }) => setServers(data.servers ?? []))
      .catch(() => setServers([]));
  }, [adding, status.connected]);
  const serverKnown = !form.server.trim() || !servers.length || servers.some((name) => name.toLowerCase() === form.server.trim().toLowerCase());
  const ref = useRef<HTMLDivElement>(null);
  // Vários MT5: nome do que está em uso aparece no botão do topo.
  const [terms, setTerms] = useState<Terminal[]>([]);
  const [showSaved, setShowSaved] = useState(false);
  useEffect(() => {
    if (!backendReachable) return;
    fetch(`${API}/api/terminals`, { signal: AbortSignal.timeout(6000) })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { terminals?: Terminal[] } | null) => { if (data?.terminals) setTerms(data.terminals); })
      .catch(() => undefined);
  }, [backendReachable, status.terminal_id, status.connected]);
  const activeTerm = terms.find((t) => t.id === status.terminal_id);

  const refresh = useCallback(async () => {
    setAccounts(await listAccounts());
    if (!status.connected) { setCurrent(null); return; }
    try {
      const response = await fetch(`${API}/api/mt5/account`, { signal: AbortSignal.timeout(3000) });
      if (response.ok) setCurrent(await response.json() as Current);
    } catch { /* mantém */ }
  }, [status.connected]);

  useEffect(() => { if (open) void refresh(); }, [open, refresh]);
  // Toda conta em que o MT5 entrar (mesmo trocada pelo próprio MT5) passa a aparecer na lista,
  // para da próxima vez trocar pelo Apex. Sem senha: o MT5 usa a que ele já tem salva.
  useEffect(() => {
    if (!status.connected) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`${API}/api/mt5/account`, { signal: AbortSignal.timeout(4000) });
        if (!response.ok) return;
        const acc = await response.json() as Current;
        if (cancelled || !acc.login || !acc.server) return;
        setCurrent(acc);
        const list = await listAccounts();
        if (list.some((a) => a.login === acc.login && a.server === acc.server)) return;
        const name = [acc.company, acc.trade_mode === 'DEMO' ? 'demo' : ''].filter(Boolean).join(' · ');
        const saved = await saveAccount({ login: acc.login, server: acc.server, name, password: '', remember: false });
        if (!cancelled) setAccounts(saved);
      } catch { /* tenta de novo na próxima mudança */ }
    })();
    return () => { cancelled = true; };
  }, [status.connected, status.server, status.masked_login]);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false); };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);

  const enter = async (account: { login: number; server: string }, password?: string) => {
    setBusy(`${account.login}@${account.server}`);
    setMessage(null);
    try {
      const result = await loginAccount({ ...account, password: password || undefined });
      if (result.ok) { setMessage({ ok: true, text: `Conta ${account.login} conectada.` }); onSwitched(); await refresh(); }
      else {
        // Sem senha guardada: abre o formulário já preenchido pedindo a senha.
        const saved = accounts.find((a) => a.login === account.login && a.server === account.server);
        if (!password && saved && !saved.hasPassword) {
          setForm({ login: String(account.login), server: account.server, password: '', name: saved.name, remember: true });
          setAdding(true);
          setMessage({ ok: false, text: `${result.message ?? 'O MT5 pediu a senha.'} Digite a senha desta conta e clique em "Salvar e entrar".` });
        } else setMessage({ ok: false, text: result.message ?? 'Não foi possível trocar de conta.' });
      }
    } catch {
      setMessage({ ok: false, text: 'Não foi possível falar com o conector.' });
    } finally {
      setBusy(null);
    }
  };

  const submit = async (andEnter: boolean) => {
    const login = Number(form.login);
    if (!Number.isInteger(login) || login <= 0 || !form.server.trim()) { setMessage({ ok: false, text: 'Informe o número da conta (login) e o servidor exatamente como no MT5.' }); return; }
    try {
      setAccounts(await saveAccount({ login, server: form.server.trim(), name: form.name.trim(), password: form.password, remember: form.remember && Boolean(form.password) }));
      const typed = form.password;
      setAdding(false);
      setForm({ login: '', server: '', password: '', name: '', remember: true });
      if (andEnter) await enter({ login, server: form.server.trim() }, typed);
      else setMessage({ ok: true, text: 'Conta salva.' });
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : 'Não foi possível salvar a conta.' });
    }
  };

  const label = status.connected
    ? hideName ? 'MT5' : `${activeTerm && terms.length > 1 ? shortAccountName(activeTerm.name, status.company) : (status.server ?? 'MT5')}${status.masked_login ? ` · ${status.masked_login}` : ''}`
    : backendReachable ? 'MT5 offline' : 'Demonstração';
  const isCurrent = (a: SavedAccount) => current?.login === a.login && (current?.server ?? '') === a.server;

  return (
    <div className="acc" ref={ref}>
      <button className={`b-conn acc-button ${status.connected ? 'on' : ''} ${compact && status.connected ? 'compact' : ''}`} onClick={() => setOpen((value) => !value)} aria-expanded={open}
        title={status.connected ? `Contas e MT5 · ${label}` : 'Contas do MT5'} aria-label={`Contas e MT5: ${label}`}>
        <span />{compact && status.connected ? null : label}<ChevronDown size={12} />
      </button>
      {open && (
        <div className="b-glass acc-panel">
          <div className="acc-head"><strong>Conta no MT5</strong><button className="b-icon" aria-label="Fechar" onClick={() => setOpen(false)}><X size={15} /></button></div>
          {current?.login ? (
            <div className="acc-current">
              <b>{current.name || `Conta ${current.login}`}</b>
              <span>{current.login} · {current.server}</span>
              <span>{current.company} · <em className={current.trade_mode === 'DEMO' ? 'demo' : 'real'}>{current.trade_mode}</em> · saldo {current.balance?.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} {current.currency}</span>
            </div>
          ) : <p className="acc-note">{status.connected ? 'Lendo a conta…' : 'Abra o MetaTrader 5 para trocar de conta pelo Apex.'}</p>}

          <TerminalSwitcher connected={status.connected} activeId={status.terminal_id} onListing={setTerms}
            onActivated={() => { onSwitched(); void refresh(); }} />

          {terms.length > 1 && !showSaved
            ? <button className="acc-add" onClick={() => setShowSaved(true)}>Trocar de conta dentro deste MT5…</button>
            : <>
          <div className="b-menu-title">{terms.length > 1 ? 'TROCAR DE CONTA NESTE MT5' : 'CONTAS SALVAS'}</div>
          {accounts.length === 0 && <p className="acc-note">Nenhuma conta salva ainda.</p>}
          {accounts.map((a) => (
            <div key={`${a.login}@${a.server}`} className={`acc-row ${isCurrent(a) ? 'current' : ''}`}>
              <span><b>{a.name || a.login}</b><small>{a.login} · {a.server}{a.hasPassword ? ' · senha salva' : ''}</small></span>
              {isCurrent(a) ? <em>atual</em> : (
                <button className="acc-enter" disabled={!status.connected || busy !== null} onClick={() => void enter(a)}>
                  {busy === `${a.login}@${a.server}` ? 'Entrando…' : <><LogIn size={13} /> Entrar</>}
                </button>
              )}
              <button className="b-icon" aria-label="Remover conta" title="Remover da lista" onClick={() => void removeAccount(a).then(setAccounts)}><Trash2 size={14} /></button>
            </div>
          ))}

          {adding ? (
            <div className="acc-form">
              <label>Login (número da conta)<input inputMode="numeric" value={form.login} onChange={(e) => setForm({ ...form, login: e.target.value.replace(/\D/g, '') })} /></label>
              <label>Servidor
                {servers.length > 0
                  ? <select value={servers.includes(form.server) ? form.server : '__other'} onChange={(e) => setForm({ ...form, server: e.target.value === '__other' ? '' : e.target.value })}>
                      <option value="__other">{form.server && !servers.includes(form.server) ? form.server : 'Escolha o servidor…'}</option>
                      {servers.map((name) => <option key={name} value={name}>{name}</option>)}
                    </select>
                  : <input value={form.server} placeholder="ex.: GoatFunded-Server2" onChange={(e) => setForm({ ...form, server: e.target.value })} />}
              </label>
              {servers.length > 0 && !servers.includes(form.server) && <input className="acc-server-other" value={form.server} placeholder="ou digite outro servidor" onChange={(e) => setForm({ ...form, server: e.target.value })} />}
              <p className={`acc-note ${serverKnown ? '' : 'warn'}`}>{serverKnown
                ? 'A lista mostra os servidores que o seu MT5 já conhece. Corretora nova? Faça uma vez no MT5: Arquivo › Abrir uma conta › procure a empresa › "Conectar-se a uma conta existente". Depois ela aparece aqui.'
                : 'Esse servidor ainda não está no seu MT5. Antes, no MT5: Arquivo › Abrir uma conta › procure a empresa › "Conectar-se a uma conta existente" (login, senha e servidor). Depois o Apex troca sozinho.'}</p>
              <label>Senha <small>(opcional se já estiver salva no MT5)</small><input type="password" autoComplete="off" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></label>
              <label>Apelido <small>(opcional)</small><input value={form.name} placeholder="ex.: Mesa 50k fase 1" onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
              {window.apexDesktop?.accounts
                ? <label className="acc-check"><input type="checkbox" checked={form.remember} onChange={(e) => setForm({ ...form, remember: e.target.checked })} /> Lembrar a senha neste computador (criptografada pelo Windows)</label>
                : <p className="acc-note">No navegador a senha não é guardada; use o app instalado para lembrar senhas.</p>}
              <div className="acc-actions">
                <button className="secondary-button" onClick={() => setAdding(false)}>Cancelar</button>
                <button className="secondary-button" onClick={() => void submit(false)}>Salvar</button>
                <button className="acc-primary" disabled={!status.connected} onClick={() => void submit(true)}>Salvar e entrar</button>
              </div>
            </div>
          ) : (
            <button className="acc-add" onClick={() => { setAdding(true); setMessage(null); }}><Plus size={14} /> Adicionar conta</button>
          )}
          </>}
          {message && <div className={`acc-msg ${message.ok ? 'ok' : 'err'}`}>{message.text}</div>}
          <p className="acc-note">Contas em que você entrar pelo MT5 aparecem aqui sozinhas. A troca acontece no MT5 aberto (como em Arquivo › Conectar). Para cada MT5 entrar sempre na mesma conta, use a chave ao lado dele.</p>
        </div>
      )}
    </div>
  );
}
