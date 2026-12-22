// Service worker do Checkout: guarda a tela para abrir rápido; sempre tenta a versão nova primeiro.
const CACHE = 'checkout-v3';
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(['./', 'manifest.webmanifest', 'icone-192.png', 'etiqueta.js']))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // API e fontes vão direto
  // a página em si sempre confere com o servidor: a cópia do navegador vale 10 min no GitHub Pages e segurava a tela antiga
  const busca = e.request.mode === 'navigate' ? fetch(e.request.url, { cache: 'no-cache' }) : fetch(e.request);
  e.respondWith(busca.then(r => { const c = r.clone(); caches.open(CACHE).then(k => k.put(e.request, c)); return r; })
    .catch(() => caches.match(e.request)));
});
