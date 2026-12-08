/* Project Book 오프라인 지원
 * - 앱 화면(HTML·JS·CSS)은 인터넷이 되면 새 버전을 받고, 안 되면 저장해 둔 것을 쓴다.
 * - 그림·글꼴은 한 번 받으면 저장해 두고 계속 쓴다.
 * 앱 파일을 바꿀 때는 VERSION 을 올린다.
 */
const VERSION = 'v19';
const CACHE = 'projectbook-' + VERSION;
const SHELL = [
  './', 'index.html', 'style.css', 'app.js', 'config.js', 'manifest.webmanifest', 'fonts/fonts.css',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/favicon.png',
  'bg/plain.jpg', 'bg/fog.jpg', 'bg/ink.jpg', 'bg/rain.jpg', 'bg/pencil.jpg', 'bg/cloud.jpg', 'bg/ash.jpg',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('projectbook-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;

  const isShell = req.mode === 'navigate' || /\.(html|js|css|webmanifest)$/.test(url.pathname) || url.pathname.endsWith('/');
  if (isShell) {
    // 새 버전 우선, 안 되면 저장본
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) caches.open(CACHE).then((c) => c.put(req, res.clone()));
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match('index.html')))
    );
  } else {
    // 저장본 우선 (그림·글꼴)
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      }))
    );
  }
});
