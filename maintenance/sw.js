/* Starfall Maintenance Log – service worker for phone notifications and the Home Screen badge (added 15/12/2026).
   It caches nothing, so the app always loads the latest version. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  const title = d.title || 'Starfall actions';
  const jobs = [self.registration.showNotification(title, {
    body: d.body || '',
    icon: 'app-icon.png',
    badge: 'app-icon.png',
    tag: d.tag || 'starfall-actions',
    data: { url: d.url || './#actions' }
  })];
  if ('setAppBadge' in self.navigator) {
    const n = Number(d.badge) || 0;
    jobs.push(n ? self.navigator.setAppBadge(n) : self.navigator.clearAppBadge());
  }
  e.waitUntil(Promise.all(jobs).catch(() => {}));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './#actions', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) { if (c.url.startsWith(self.registration.scope)) { c.navigate(url).catch(() => {}); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});
