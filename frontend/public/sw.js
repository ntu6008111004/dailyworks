// WorkLogs service worker: shows notifications while the app is closed, opens
// the right page when one is tapped, and shows a "no internet" page.
//
// It stores nothing on the device. There is no cache here on purpose: pages and
// API answers always come from the network, so a phone never keeps work data
// around and a new deploy reaches everyone without reinstalling the app.
// Keep it that way: the offline page below is part of this file, not a cache.

// The backend address is passed in when the page registers this file.
const PUSH_API = new URL(self.location.href).searchParams.get('api') || '';

const OFFLINE_PAGE = `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>ไม่มีอินเทอร์เน็ต — WorkLogs</title>
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f8fafc;color:#1e293b;font-family:Kanit,system-ui,sans-serif;text-align:center;padding:24px;box-sizing:border-box}
h1{font-size:20px;margin:0 0 8px}
p{margin:0 0 24px;color:#64748b;line-height:1.6}
button{font:inherit;font-weight:700;color:#fff;background:#2563eb;border:0;border-radius:12px;padding:12px 28px}
</style>
</head>
<body>
<main>
<h1>เชื่อมต่ออินเทอร์เน็ตไม่ได้</h1>
<p>ตรวจสอบ Wi-Fi หรือเน็ตมือถือ แล้วลองอีกครั้ง</p>
<button onclick="location.reload()">ลองอีกครั้ง</button>
</main>
<script>addEventListener('online', () => location.reload())</script>
</body>
</html>`;

// A new version takes over at once. Nothing is cached, so there is no old copy
// for it to clash with, and the push subscription belongs to the registration,
// not to this file: it survives every update.
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Start the page request while this worker is still waking up.
    await self.registration.navigationPreload?.enable();
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith((async () => {
    try {
      return (await event.preloadResponse) || (await fetch(event.request));
    } catch {
      return new Response(OFFLINE_PAGE, {
        status: 503,
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }
  })());
});

self.addEventListener('push', (event) => {
  let message = {};
  try { message = event.data?.json() || {}; } catch { /* shown with the default text */ }
  // Always show something: iPhones cancel the subscription of an app that
  // receives a push silently.
  event.waitUntil(self.registration.showNotification(message.title || 'WorkLogs', {
    body: message.body || 'มีการอัปเดตใหม่',
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    lang: 'th',
    tag: message.tag || 'worklogs',
    renotify: true,
    data: { url: message.url || '/' },
  }));
});

// Only pages of this app, whatever the message says.
function appUrl(value) {
  try {
    const url = new URL(value || '/', self.location.origin);
    if (url.origin === self.location.origin) return url.href;
  } catch { /* fall through */ }
  return new URL('/', self.location.origin).href;
}

// Lets the running app change page by itself, without reloading. No answer
// means it is still loading or the phone has frozen it.
function askPageToOpen(client, url) {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(false), 1500);
    channel.port1.onmessage = () => { clearTimeout(timer); resolve(true); };
    client.postMessage({ type: 'OPEN_URL', url }, [channel.port2]);
  });
}

async function openPage(url) {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const app = windows.find((client) => client.visibilityState === 'visible') || windows[0];
  if (!app) return self.clients.openWindow(url);
  try { await app.focus(); } catch { /* not allowed right now; still change page */ }
  if (await askPageToOpen(app, url)) return undefined;
  try { return await app.navigate(url); } catch { return self.clients.openWindow(url); }
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(openPage(appUrl(event.notification.data?.url)));
});

// The browser replaced the subscription on its own. Tell the backend so this
// device keeps receiving; if it fails, the app repairs it on the next start.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    const previous = event.oldSubscription;
    if (!previous || !PUSH_API) return;
    const next = event.newSubscription || await self.registration.pushManager.subscribe(previous.options);
    await fetch(`${PUSH_API}/rotate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ oldEndpoint: previous.endpoint, subscription: next.toJSON() }),
    });
  })());
});
