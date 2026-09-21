const CACHE = 'hibi-todo-shell-v15';
// Sites redirects index.html to ./; fetch only the canonical page during installation.
// Navigation to either URL is served from the same cached page below.
const ASSETS = ['./','./manifest.webmanifest','./icons/icon.svg','./icons/icon-192.png','./icons/icon-512.png','./icons/apple-touch-icon.png'];
const base = new URL('./', self.location.href);
const shellURLs = new Set(ASSETS.map(path => new URL(path, base).href));
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Never cache an authentication redirect as the offline app shell.
    const responses = await Promise.all(ASSETS.map(async path => { const url = new URL(path,base).href; const response = await fetch(new Request(url,{cache:'reload',credentials:'same-origin'})); if(!response.ok || response.redirected) throw new Error('Offline shell download failed'); return [url,response]; }));
    await Promise.all(responses.map(([url,response]) => cache.put(url,response)));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => { for(const key of await caches.keys()) { if(key.startsWith('hibi-todo-shell-') && key !== CACHE) await caches.delete(key); } await self.clients.claim(); })());
});
self.addEventListener('fetch', event => {
  if(event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if(url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return;
  if(event.request.mode === 'navigate' && (url.pathname === base.pathname || url.pathname === new URL('./index.html',base).pathname)) {
    event.respondWith((async () => { const cache = await caches.open(CACHE); return await cache.match(new URL('./',base).href) || await fetch(event.request); })());
  } else if(shellURLs.has(url.href)) {
    event.respondWith((async () => { const cache = await caches.open(CACHE); return await cache.match(event.request) || await fetch(event.request); })());
  }
});
