// Service worker minimal : coque statique + notifications push.
// Ne met JAMAIS en cache Supabase/API ni les requêtes non-GET.
// VERSION peut être remplacée au déploiement pour forcer la mise à jour du worker.
const VERSION = 'dev';
const CACHE = 'club-wushu-shell-' + VERSION;
const CACHE_PREFIX = 'club-wushu-shell-';
const SCOPE_URL = new URL(self.registration.scope);
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'css/app.css', 'js/main.js', 'vendor/supabase.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/favicon-32.png', 'icons/apple-touch-icon.png'];
const ALLOWED_HASH = /^#\/(admin|calendrier)$/;

self.addEventListener('install', (event) => {
  // Pas de skipWaiting automatique : la page propose de recharger (message SKIP_WAITING).
  event.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(SHELL.map((u) => c.add(u)))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;            // Supabase, CDN : jamais interceptés
  if (!url.pathname.startsWith(SCOPE_URL.pathname)) return;
  event.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res && res.ok && res.type === 'basic') {
        const copy = res.clone();
        event.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {}));
      }
      return res;
    } catch (err) {
      const hit = await caches.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const shell = await caches.match('index.html') || await caches.match('./');
        if (shell) return shell;
      }
      throw err;
    }
  })());
});

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const clip = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const title = clip(data.title, 80) || 'Club Wushu';
  const body = clip(data.body, 200);
  const url = ALLOWED_HASH.test(data.url || '') ? data.url : '#/calendrier';
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: 'icons/icon-192.png',
    badge: 'icons/favicon-32.png',
    tag: clip(data.tag, 60) || 'club-wushu',
    data: { url },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const d = event.notification.data || {};
  const hash = ALLOWED_HASH.test(d.url || '') ? d.url : '#/calendrier';
  event.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of list) {
      if (new URL(c.url).origin === SCOPE_URL.origin && c.url.startsWith(SCOPE_URL.href)) {
        await c.focus();
        c.postMessage({ type: 'navigate', hash });
        return;
      }
    }
    await self.clients.openWindow(new URL(SCOPE_URL.href + hash).href);
  })());
});
