// Service Worker：ホーム画面アプリ化（PWA）とプッシュ通知の表示
const CACHE = 'pqa-v1';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/manifest.webmanifest', '/icon-192.png'])));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// 画面遷移はネット優先、オフライン時のみキャッシュ
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => caches.match('/')));
});

// FCM から届くプッシュ（data のみのメッセージを送る前提）
self.addEventListener('push', (e) => {
  let payload = {};
  try { payload = e.data ? e.data.json() : {}; } catch { payload = { data: { body: e.data && e.data.text() } }; }
  const d = payload.data || {};
  const n = payload.notification || {};
  const title = d.title || n.title || '一ア当九';
  e.waitUntil(self.registration.showNotification(title, {
    body: d.body || n.body || '',
    icon: '/icon-192.png',
    // Android の小さいアイコン：白い形＋透明な背景（色のある画像だと四角になるか出ない）
    badge: '/badge-q-96.png',
    tag: d.tag || 'pqa',
    data: { url: d.url || '/' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ('focus' in c) { c.navigate(url); return c.focus(); }
      }
      return self.clients.openWindow(url);
    }),
  );
});
