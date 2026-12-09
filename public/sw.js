/*
 * TGCG service worker (0053): web push only. No caching, no fetch handler.
 * Registered twice from the same file: scope /v (the volunteer app) and scope /admin (the admin app).
 *
 * push: shows the notification, or replaces the one with the same tag and rings again (an offer re-sent every ~10 s,
 *   an alert until Seen). Open windows of this scope are told, so they poll at once.
 * notificationclick: the Seen button (alerts, Android) posts to /api/admin/push; anywhere else focuses a window of
 *   this scope (moved to the notification's page) or opens one.
 */

const VIBRATE = [300, 150, 300, 150, 600];

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

function scopePath() {
  return new URL(self.registration.scope).pathname.replace(/\/$/, '');
}

function icon() {
  return scopePath().startsWith('/admin') ? '/app-icons/admin-192.png' : '/app-icons/volunteer-192.png';
}

async function scopeWindows() {
  const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const scope = scopePath();
  return all.filter((c) => {
    const path = new URL(c.url).pathname;
    return path === scope || path.startsWith(scope + '/');
  });
}

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'TGCG', body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'TGCG';
  const options = {
    body: data.body || '',
    tag: data.tag || undefined,
    renotify: !!(data.tag && data.renotify),
    requireInteraction: true,
    vibrate: VIBRATE,
    icon: icon(),
    badge: icon(),
    data: { url: data.url || scopePath() || '/', alertId: data.alertId || null },
    actions: data.alertId ? [{ action: 'seen', title: 'Seen' }] : [],
  };
  event.waitUntil(
    (async () => {
      await self.registration.showNotification(title, options);
      for (const c of await scopeWindows()) c.postMessage({ type: 'push', kind: data.kind || null });
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  const n = event.notification;
  const { url, alertId } = n.data || {};
  n.close();

  if (event.action === 'seen' && alertId) {
    event.waitUntil(
      fetch('/api/admin/push', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'seen', alertId }),
      }).catch(() => undefined),
    );
    return;
  }

  event.waitUntil(
    (async () => {
      const target = new URL(url || scopePath() || '/', self.location.origin).href;
      const wins = await scopeWindows();
      const win = wins.find((c) => 'focus' in c);
      if (win) {
        if (win.url !== target && 'navigate' in win) await win.navigate(target).catch(() => undefined);
        return win.focus();
      }
      return self.clients.openWindow(target);
    })(),
  );
});
