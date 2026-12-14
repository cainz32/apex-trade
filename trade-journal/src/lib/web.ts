/**
 * Versão site: quando o diário abre no navegador (sem o app do Windows), esta camada faz o papel do app.
 * 1) Servido pelo Apex (http://127.0.0.1:8765/journal/): lê e grava o MESMO arquivo journal.json do app, com cópias diárias.
 * 2) Sem o Apex: guarda no próprio navegador (IndexedDB), e dá para exportar/importar o backup.
 */
import type { Data } from './store';

type Tj = NonNullable<Window['tj']>;
const H = { 'X-TJ': '1' };
let stamp = '0'; // versão do arquivo que temos; se outro app gravar no meio, o servidor avisa

/** Banco do navegador (cabe muito mais que o localStorage). */
function idb(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => { const r = indexedDB.open('tj-data', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
}
async function idbGet<T>(k: string): Promise<T | null> { const db = await idb(); return new Promise((ok) => { const r = db.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => ok((r.result as T) ?? null); r.onerror = () => ok(null); }); }
async function idbPut(k: string, v: unknown) { const db = await idb(); await new Promise<void>((ok, fail) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => ok(); t.onerror = () => fail(t.error); }); }
async function idbKeys(prefix: string): Promise<string[]> { const db = await idb(); return new Promise((ok) => { const r = db.transaction('kv').objectStore('kv').getAllKeys(); r.onsuccess = () => ok((r.result as string[]).filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length))); r.onerror = () => ok([]); }); }

function pickFile(accept: string): Promise<{ name: string; text: string } | null> {
  return new Promise((ok) => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept;
    i.onchange = async () => { const f = i.files?.[0]; ok(f ? { name: f.name, text: await f.text() } : null); };
    addEventListener('focus', () => setTimeout(() => { if (!i.files?.length) ok(null); }, 800), { once: true });
    i.click();
  });
}
function download(name: string, text: string) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text])); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); return Promise.resolve(true); }

/** Onde os dados estão guardados nesta janela. */
export let webMode: 'app' | 'apex' | 'browser' = 'app';

export async function installWeb() {
  if (window.tj) return; // app do Windows: nada a fazer
  let server = false;
  try { const r = await fetch('api/ping', { headers: H, signal: AbortSignal.timeout(2500) }); server = r.ok && (await r.json()).journal === true; } catch { server = false; }
  webMode = server ? 'apex' : 'browser';
  const accept = (f?: unknown) => (Array.isArray(f) ? f.flatMap((x: { extensions?: string[] }) => x.extensions ?? []).map((e) => `.${e}`).join(',') : '.csv,.xlsx,.xls,.json,.html,.htm,.txt');
  const tj: Tj = {
    web: webMode,
    load: async () => {
      if (server) { const r = await fetch('api/data', { headers: H }); if (!r.ok) throw new Error('não li os dados do Apex'); stamp = r.headers.get('X-TJ-Stamp') ?? '0'; return (await r.json()) as Data | null; }
      const v = await idbGet<Data>('data');
      if (v) return v;
      try { return JSON.parse(localStorage.getItem('tj:data') ?? 'null') as Data | null; } catch { return null; } // dados da versão antiga do navegador
    },
    save: async (d: Data) => {
      if (!server) { await idbPut('data', d); return true; }
      const r = await fetch('api/data', { method: 'PUT', headers: { ...H, 'Content-Type': 'application/json', 'X-TJ-Base': stamp }, body: JSON.stringify(d) });
      if (r.status === 409) { if (confirm('O diário foi alterado em outra janela (ou no app). Recarregar para ver a versão mais nova?\n\nCancelar = manter esta e gravar por cima.')) { location.reload(); return false; } stamp = '0'; return tj.save(d); }
      if (!r.ok) return false;
      stamp = r.headers.get('X-TJ-Stamp') ?? stamp; return true;
    },
    openFile: (f?: unknown) => pickFile(accept(f)),
    saveFile: (n: string, t: string) => download(n, t),
    candles: server ? async (url: string) => { const r = await fetch(`api/candles?url=${encodeURIComponent(url)}`, { headers: H }); if (!r.ok) throw new Error(`cotações indisponíveis (${r.status})`); return r.json(); } : undefined,
    candleGet: (id: string) => idbGet(`c:${id}`),
    candlePut: async (id: string, pack: unknown) => { await idbPut(`c:${id}`, pack); return true; },
    candleList: () => idbKeys('c:'),
  };
  window.tj = tj;
  // instalar como aplicativo (atalho na área de trabalho, janela própria, abre sem internet)
  if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !/:(5173|5180)$/.test(location.host)) void navigator.serviceWorker.register('sw.js').catch(() => undefined);
}
