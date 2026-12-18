// Outreach OS web app (GitHub Pages): keeps a copy of the app on the device so it opens without internet.
// Network first, so a new version shows up as soon as you're online; the saved copy is only used offline.
// Your data isn't cached here (it's private); the page keeps its own last copy on the device.
const CACHE = 'outreach-os-20261218164443';
const FILES = ['./', 'index.html', 'lib.js', 'routes.js', 'gh-data.js', 'outreach.js', 'icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;   // GitHub API calls go straight to the network
  e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
