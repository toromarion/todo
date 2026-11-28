// toromarion.github.io は他のアプリ（kakeibo、practice-app など）と同じオリジンを共有する。
// キャッシュ名は必ず "todo/sw-" で始め、消すのも自分の古いキャッシュだけにする。
const PREFIX = 'todo/sw-';
const CACHE = `${PREFIX}v22`;
// ページは正規URL ./ だけを取得して保存する（配信先によっては index.html が ./ へ転送されるため）。
// ./ と ./index.html のどちらへの移動にも、下の fetch 処理で同じ保存済みページを返す。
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
  event.waitUntil((async () => { for(const key of await caches.keys()) { if(key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key); } await self.clients.claim(); })());
});
self.addEventListener('fetch', event => {
  if(event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  // 同じオリジンで、このファイルが置かれたフォルダ（/todo/）より下のURLだけを扱う。
  if(url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return;
  if(event.request.mode === 'navigate' && (url.pathname === base.pathname || url.pathname === new URL('./index.html',base).pathname)) {
    event.respondWith((async () => { const cache = await caches.open(CACHE); return await cache.match(new URL('./',base).href) || await fetch(event.request); })());
  } else if(shellURLs.has(url.href)) {
    event.respondWith((async () => { const cache = await caches.open(CACHE); return await cache.match(event.request) || await fetch(event.request); })());
  }
});
