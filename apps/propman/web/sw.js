// Caches only the app shell so the app opens offline. API responses are never cached: they hold a landlord's records.
const id = 'propman-shell-v1', files = ['./', './help.html', './style.css', './app.js', './icon.svg', './icon-192.png', './icon-512.png', './manifest.webmanifest']
const urls = new Set(files.map(f => new URL(f, self.registration.scope).href))
self.addEventListener('install', e => e.waitUntil(caches.open(id).then(c => c.addAll(files)).then(() => self.skipWaiting())))
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('propman-shell-') && k !== id).map(k => caches.delete(k)))).then(() => self.clients.claim())))
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !urls.has(e.request.url) || e.request.headers.has('authorization')) return
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); caches.open(id).then(c => c.put(e.request, copy)) } return r }).catch(() => caches.match(e.request)))
})
