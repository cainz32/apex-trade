/** Arquivos grandes do visual (vídeo de fundo) ficam no banco do navegador/app (IndexedDB), fora do arquivo do diário. */
const DB = 'tj-media'; const ST = 'files';
function open(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(ST); r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
}
export async function putMedia(key: string, blob: Blob) { const db = await open(); await new Promise<void>((ok, fail) => { const t = db.transaction(ST, 'readwrite'); t.objectStore(ST).put(blob, key); t.oncomplete = () => ok(); t.onerror = () => fail(t.error); }); }
export async function getMedia(key: string): Promise<Blob | null> { try { const db = await open(); return await new Promise((ok) => { const r = db.transaction(ST).objectStore(ST).get(key); r.onsuccess = () => ok((r.result as Blob) ?? null); r.onerror = () => ok(null); }); } catch { return null; } }
export async function delMedia(key: string) { try { const db = await open(); db.transaction(ST, 'readwrite').objectStore(ST).delete(key); } catch { /* ok */ } }
