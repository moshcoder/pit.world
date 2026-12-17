// Caches only the app shell so the installed app opens offline. API responses are never cached: they hold a person's closet.
const id = 'wardrobe-shell-v1', files = ['/closet', '/style.css', '/app.js', '/site.js', '/icon.svg', '/icon-192.png', '/icon-512.png', '/manifest.webmanifest', '/vendor/css/profullstack.css', '/vendor/css/tokens.css', '/vendor/css/widgets.css', '/vendor/css/platform.css', '/vendor/modern/modern.css', '/vendor/modern/functions.css']
const urls = new Set(files.map(f => new URL(f, self.location.origin).href))
self.addEventListener('install', e => e.waitUntil(caches.open(id).then(c => c.addAll(files)).then(() => self.skipWaiting())))
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('wardrobe-shell-') && k !== id).map(k => caches.delete(k)))).then(() => self.clients.claim())))
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !urls.has(e.request.url.split('?')[0]) || e.request.headers.has('authorization')) return
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); caches.open(id).then(c => c.put(e.request, copy)) } return r }).catch(() => caches.match(e.request, {ignoreSearch: true})))
})
