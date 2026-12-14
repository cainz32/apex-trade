// Trade Journal no navegador: abre mesmo sem internet. Os dados (api/) nunca ficam em cache.
const C = 'tj-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/api/')) return;
  const fixed = /\/(assets|bg)\//.test(u.pathname); // arquivos com nome fixo por versão e fotos: direto do cache
  e.respondWith(caches.open(C).then(async (c) => {
    const hit = await c.match(e.request);
    if (fixed && hit) return hit;
    try { const r = await fetch(e.request); if (r.ok) c.put(e.request, r.clone()); return r; } catch (err) { if (hit) return hit; throw err; }
  }));
});
