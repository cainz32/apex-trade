/**
 * Conta na nuvem (opcional): cada pessoa entra com e-mail e senha e vê só os próprios dados.
 * Os dados ficam no aparelho como sempre; a nuvem guarda uma cópia item por item (cada trade, conta, dia…),
 * então dois aparelhos editando coisas diferentes não brigam. As regras do banco (RLS) só deixam cada
 * pessoa ler e gravar as linhas dela.
 */
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import type { Data } from './store';

let URL_ = (import.meta.env.VITE_SB_URL as string | undefined) || '';
let KEY = (import.meta.env.VITE_SB_KEY as string | undefined) || '';
export let cloudAvailable = Boolean(URL_ && KEY);
/** Ponte de cotações (função da nuvem) para o gráfico no site. */
export let candlesProxy = (import.meta.env.VITE_CANDLES_PROXY as string | undefined) || '';

/** Também lê cloud.json ao lado do site: dá para ligar a nuvem só editando esse arquivo, sem recompilar.
 *  { "url": "https://xxxx.supabase.co", "anonKey": "eyJ…" }  (a chave anon é pública; quem protege é a regra do banco) */
/** Cabeçalhos para chamar as funções da nuvem. */
export const cloudHeaders = (): Record<string, string> => (KEY ? { apikey: KEY, Authorization: `Bearer ${KEY}` } : {});

export async function loadCloudConfig() {
  if (cloudAvailable || !location.protocol.startsWith('http')) return;
  try {
    const r = await fetch('cloud.json', { cache: 'no-store', signal: AbortSignal.timeout(3000) });
    if (!r.ok) return;
    const j = (await r.json()) as { url?: string; anonKey?: string; candles?: string };
    if (j.url && j.anonKey && /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(j.url)) {
      URL_ = j.url.replace(/\/$/, ''); KEY = j.anonKey; cloudAvailable = true;
      candlesProxy = j.candles || `${URL_}/functions/v1/candles`;
    }
  } catch { /* sem arquivo: só neste aparelho */ }
}

let sb: SupabaseClient | null = null;
const client = () => (sb ??= createClient(URL_, KEY, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'tj-auth' } }));

// ---------- estado (para a tela) ----------
export interface CloudState { user: { id: string; email: string } | null; status: 'off' | 'idle' | 'syncing' | 'error' | 'offline'; checked?: boolean; last?: number; error?: string }
let state: CloudState = { user: null, status: 'off' };
const subs = new Set<() => void>();
const set = (p: Partial<CloudState>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };
export const cloudState = () => state;
export const onCloud = (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn); }; };

// ---------- dados em itens ----------
const LISTS = ['firms', 'accounts', 'trades', 'money', 'investments', 'setups', 'notes'] as const;
type Item = { kind: string; id: string; data: unknown };
function explode(d: Data): Map<string, Item> {
  const m = new Map<string, Item>();
  for (const k of LISTS) for (const x of d[k] as { id: string }[]) m.set(`${k}:${x.id}`, { kind: k, id: x.id, data: x });
  for (const [day, v] of Object.entries(d.diary)) m.set(`diary:${day}`, { kind: 'diary', id: day, data: v });
  m.set('meta:meta', { kind: 'meta', id: 'meta', data: { settings: d.settings, customAssets: d.customAssets, hiddenApex: d.hiddenApex, chartCleanup: d.chartCleanup, studyLog: d.studyLog } });
  return m;
}
function implode(base: Data, m: Map<string, Item>): Data {
  const out = { ...base, diary: {} as Data['diary'] } as Data;
  for (const k of LISTS) (out as unknown as Record<string, unknown[]>)[k] = [];
  // mantém a ordem antiga e põe os novos no fim
  const order = new Map<string, number>(); let i = 0;
  for (const k of LISTS) for (const x of base[k] as { id: string }[]) order.set(`${k}:${x.id}`, i++);
  const items = [...m.entries()].sort((a, b) => (order.get(a[0]) ?? 1e9) - (order.get(b[0]) ?? 1e9));
  for (const [, it] of items) {
    if (it.kind === 'meta') Object.assign(out, it.data as object);
    else if (it.kind === 'diary') out.diary[it.id] = it.data as Data['diary'][string];
    else ((out as unknown as Record<string, unknown[]>)[it.kind] ??= []).push(it.data);
  }
  return out;
}
/** Impressão digital curta de um item (para saber o que mudou). */
function hash(v: unknown): string {
  const s = JSON.stringify(v) ?? ''; let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

// ---------- o que já está igual na nuvem (por pessoa, neste aparelho) ----------
interface Mark { owner: string; cursor: string; synced: Record<string, string> }
const MK = 'tj:cloud-mark';
const readMark = (): Mark | null => { try { return JSON.parse(localStorage.getItem(MK) ?? 'null') as Mark | null; } catch { return null; } };
const writeMark = (m: Mark | null) => { try { if (m) localStorage.setItem(MK, JSON.stringify(m)); else localStorage.removeItem(MK); } catch { /* sem espaço */ } };

// ---------- ligação com o diário ----------
let getLocal: () => Data = () => { throw new Error('cloud sem diário'); };
let putLocal: (d: Data) => void = () => undefined;
let emptyData: () => Data = () => { throw new Error('cloud sem diário'); };
let timer = 0; let running: Promise<void> | null = null; let again = false;

export async function initCloud(hooks: { get: () => Data; put: (d: Data) => void; empty: () => Data }) {
  getLocal = hooks.get; putLocal = hooks.put; emptyData = hooks.empty;
  if (!cloudAvailable) return;
  set({ status: 'idle' });
  const c = client();
  try { const { data } = await c.auth.getSession(); await onSession(data.session); }
  catch { set({ checked: true }); }
  c.auth.onAuthStateChange((_e, s) => { if ((s?.user.id ?? null) !== (state.user?.id ?? null)) void onSession(s); });
  addEventListener('online', () => queueSync(500));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') queueSync(300); });
  window.setInterval(() => queueSync(0), 45_000);
}

async function onSession(s: Session | null) {
  set({ user: s ? { id: s.user.id, email: s.user.email ?? '' } : null, error: undefined, checked: true });
  if (s) queueSync(0);
}

/** Chamado a cada gravação local: manda para a nuvem logo depois. */
export function queueSync(delay = 1500) {
  if (!cloudAvailable || !state.user) return;
  window.clearTimeout(timer);
  timer = window.setTimeout(() => { void syncNow(); }, delay);
}

export async function syncNow(): Promise<void> {
  if (!cloudAvailable || !state.user) return;
  if (running) { again = true; return running; }
  running = (async () => {
    try { set({ status: 'syncing' }); await syncOnce(); set({ status: 'idle', last: Date.now(), error: undefined }); }
    catch (e) { set({ status: navigator.onLine ? 'error' : 'offline', error: e instanceof Error ? e.message : String(e) }); }
    finally { running = null; if (again) { again = false; queueSync(800); } }
  })();
  return running;
}

async function syncOnce() {
  const c = client(); const uid = state.user!.id;
  let mark = readMark();
  const fresh = !mark || mark.owner !== uid;
  if (!mark || mark.owner !== uid) mark = { owner: uid, cursor: '1970-01-01T00:00:00Z', synced: {} };
  // aparelho novo e vazio: a conta manda (não cria corretoras e ajustes padrão repetidos na nuvem)
  const start = getLocal();
  const pristine = fresh && !start.trades.length && !start.accounts.length && !start.notes.length && !Object.keys(start.diary).length;
  if (pristine) {
    const { count } = await c.from('tj_items').select('id', { count: 'exact', head: true }).eq('deleted', false);
    if (count) putLocal({ ...start, firms: [], setups: [] });
  }
  // 1) traz o que mudou na nuvem desde a última vez
  let local = explode(getLocal());
  let changed = false;
  // volta 2 minutos: gravações que terminaram fora de ordem não se perdem (as repetidas não mudam nada)
  let since = new Date(Math.max(0, Date.parse(mark.cursor) - 120_000)).toISOString();
  for (let page = 0; page < 200; page++) {
    const { data, error } = await c.from('tj_items').select('kind,id,data,deleted,updated_at').gt('updated_at', since).order('updated_at').limit(500);
    if (error) throw new Error(error.message);
    for (const r of data as { kind: string; id: string; data: unknown; deleted: boolean; updated_at: string }[]) {
      const key = `${r.kind}:${r.id}`; const mine = local.get(key);
      // ajustes (meta) que este aparelho nunca enviou: vale o da conta
      // (sem o item aqui mas já enviado antes = foi apagado aqui: isso vale e sobe abaixo)
      const untouched = (mine ? hash(mine.data) === mark.synced[key] : !(key in mark.synced)) || (r.kind === 'meta' && !(key in mark.synced));
      if (untouched) {
        if (r.deleted) { if (mine) { local.delete(key); changed = true; } delete mark.synced[key]; }
        else { if (!mine || hash(mine.data) !== hash(r.data)) { local.set(key, { kind: r.kind, id: r.id, data: r.data }); changed = true; } mark.synced[key] = hash(r.data); }
      } // os dois mudaram: fica o deste aparelho, que sobe logo abaixo
      mark.cursor = r.updated_at;
    }
    if (data.length < 500) break;
    since = mark.cursor;
  }
  if (changed) { putLocal(implode(getLocal(), local)); local = explode(getLocal()); }
  // 2) manda o que mudou aqui
  const up: { kind: string; id: string; data: unknown; deleted: boolean }[] = [];
  for (const [key, it] of local) { const h = hash(it.data); if (mark.synced[key] !== h) up.push({ kind: it.kind, id: it.id, data: it.data, deleted: false }); }
  for (const key of Object.keys(mark.synced)) if (!local.has(key)) { const [kind, ...rest] = key.split(':'); up.push({ kind, id: rest.join(':'), data: null, deleted: true }); }
  for (let i = 0; i < up.length; i += 50) {
    const part = up.slice(i, i + 50);
    const { error } = await c.from('tj_items').upsert(part.map((x) => ({ ...x, user_id: uid })), { onConflict: 'user_id,kind,id' });
    if (error) throw new Error(error.message);
    for (const x of part) { const key = `${x.kind}:${x.id}`; if (x.deleted) delete mark.synced[key]; else mark.synced[key] = hash(x.data); }
    writeMark(mark);
  }
  writeMark(mark);
}

// ---------- entrar e sair ----------
const msg = (m: string) => (/invalid login/i.test(m) ? 'E-mail ou senha errados.' : /already registered|already exists/i.test(m) ? 'Este e-mail já tem conta. Use “Entrar”.' : /password/i.test(m) && /6|short|weak/i.test(m) ? 'A senha precisa de pelo menos 6 caracteres.' : /rate/i.test(m) ? 'Muitas tentativas. Espere um pouco e tente de novo.' : m);

/** Antes de entrar: se este aparelho tem dados de OUTRA conta, eles saem (não se misturam). */
function prepareFor(uid: string) {
  const mark = readMark();
  if (mark && mark.owner !== uid) { writeMark(null); putLocal(emptyData()); return; }
  if (!mark) {
    const d = getLocal();
    const n = d.trades.length + d.accounts.length;
    if (n && !confirm(`Este aparelho já tem ${d.trades.length} trades e ${d.accounts.length} contas.\n\nOK = levar tudo para a sua conta.\nCancelar = começar a conta sem eles (somem deste aparelho).`)) putLocal(emptyData());
  }
}

export async function signIn(email: string, password: string): Promise<string | null> {
  const c = client();
  const { data, error } = await c.auth.signInWithPassword({ email: email.trim(), password });
  if (error || !data.user) return msg(error?.message ?? 'Não consegui entrar.');
  prepareFor(data.user.id);
  await onSession(data.session);
  return null;
}
export async function signUp(email: string, password: string): Promise<string | null> {
  const c = client();
  const { data, error } = await c.auth.signUp({ email: email.trim(), password });
  if (error) return msg(error.message);
  if (!data.session) return 'Conta criada. Confirme pelo link que chegou no seu e-mail e depois entre.';
  prepareFor(data.user!.id);
  await onSession(data.session);
  return null;
}
export async function resetPassword(email: string): Promise<string> {
  const { error } = await client().auth.resetPasswordForEmail(email.trim(), { redirectTo: location.href.split('#')[0] });
  return error ? msg(error.message) : 'Enviamos um link para criar uma senha nova.';
}
export async function changePassword(password: string): Promise<string | null> {
  const { error } = await client().auth.updateUser({ password }); return error ? msg(error.message) : null;
}
/** Sair: termina de enviar e limpa este aparelho (a próxima pessoa não vê nada). */
export async function signOut(clear = true) {
  try { await syncNow(); } catch { /* segue */ }
  await client().auth.signOut();
  writeMark(null);
  if (clear) putLocal(emptyData());
  try { sessionStorage.removeItem('tj:splash'); } catch { /* ok */ }
  set({ user: null, status: 'idle' });
}
/** Apaga a conta e tudo dela na nuvem. */
export async function deleteAccount(): Promise<string | null> {
  const { error } = await client().rpc('tj_delete_me');
  if (error) return msg(error.message);
  await signOut(true); return null;
}
