import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { Buffer } from 'node:buffer';
import { detectBrowser, detectInAppBrowser, detectPlatform, getExternalBrowserUrl, getInstallLink, getIosVersion, iosSupportsPush, readEnvironment } from '../src/utils/pwaEnvironment.js';
import { decodeBase64Url, isSameKey } from '../src/utils/pushKeys.js';
import { canSeeBriefing } from '../src/utils/briefingPermissions.js';

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  oldIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.3 Mobile/15E148 Safari/604.1',
  ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  lineAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/x; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36 Line/14.17.0/IAB',
  lineIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.17.0',
  facebookAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/x; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/480.0.0.0;]',
  facebookIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/480.0.0.0;]',
};

test('each device is recognised, including an iPad that says it is a Mac', () => {
  assert.equal(detectPlatform(UA.iphone), 'ios');
  assert.equal(detectPlatform(UA.ipad, 5), 'ios');
  assert.equal(detectPlatform(UA.ipad, 0), 'desktop');
  assert.equal(detectPlatform(UA.android), 'android');
  assert.equal(detectPlatform(UA.windows), 'desktop');
  assert.equal(detectPlatform(undefined), 'desktop');
});

test('browsers built on Chrome are told apart', () => {
  assert.equal(detectBrowser(UA.windows), 'Chrome');
  assert.equal(detectBrowser(`${UA.windows} Edg/130.0`), 'Edge');
  assert.equal(detectBrowser(`${UA.android} SamsungBrowser/26.0`), 'Samsung Internet');
  assert.equal(detectBrowser('Mozilla/5.0 Gecko/20100101 Firefox/132.0'), 'Firefox');
  assert.equal(detectBrowser(UA.iphone), 'Safari');
  assert.equal(detectBrowser(''), 'เบราว์เซอร์');
});

test('iPhones need iOS 16.4 for push', () => {
  assert.deepEqual(getIosVersion(UA.iphone), { major: 17, minor: 5 });
  assert.deepEqual(getIosVersion(UA.ipad), { major: 17, minor: 4 });
  assert.equal(iosSupportsPush(UA.iphone), true);
  assert.equal(iosSupportsPush(UA.oldIphone), false);
  assert.equal(iosSupportsPush(UA.oldIphone.replaceAll('16_3', '16_4')), true);
  assert.equal(iosSupportsPush('unknown'), true);
});

test('in-app browsers are recognised, normal browsers are not', () => {
  assert.equal(detectInAppBrowser(UA.lineAndroid).id, 'line');
  assert.equal(detectInAppBrowser(UA.lineIos).id, 'line');
  assert.equal(detectInAppBrowser(UA.facebookAndroid).id, 'facebook');
  assert.equal(detectInAppBrowser(UA.facebookIos).id, 'facebook');
  for (const name of ['iphone', 'ipad', 'android', 'windows']) assert.equal(detectInAppBrowser(UA[name]), null);
});

test('the way out of an in-app browser depends on the app and the phone', () => {
  const page = 'https://work.example/install';
  assert.equal(getExternalBrowserUrl(page, { platform: 'ios', inApp: { id: 'line' } }), `${page}?openExternalBrowser=1`);
  const intent = getExternalBrowserUrl(page, { platform: 'android', inApp: { id: 'facebook' } });
  assert.match(intent, /^intent:\/\/work\.example\/install#Intent;scheme=https;package=com\.android\.chrome;/);
  assert.equal(getExternalBrowserUrl(page, { platform: 'ios', inApp: { id: 'facebook' } }), '');
  assert.equal(getExternalBrowserUrl(page, { platform: 'android', inApp: null }), '');
});

test('the printed QR address is the live site and names no version', () => {
  assert.equal(getInstallLink('https://dailyworks-nu.vercel.app'), 'https://dailyworks-nu.vercel.app/install?openExternalBrowser=1');
});

test('missing browser details fall back to safe answers', () => {
  assert.equal(detectInAppBrowser(undefined), null);
  assert.equal(detectBrowser(undefined), 'เบราว์เซอร์');
  assert.equal(getIosVersion(undefined), null);
  assert.equal(readEnvironment({ navigator: { userAgent: '', maxTouchPoints: 0 } }).standalone, false);
});

test('the environment knows when it runs as an installed app', () => {
  const fake = (userAgent, standalone, displayMode) => ({
    navigator: { userAgent, maxTouchPoints: 5, standalone },
    matchMedia: () => ({ matches: displayMode }),
  });
  assert.equal(readEnvironment(fake(UA.iphone, true, false)).standalone, true);
  assert.equal(readEnvironment(fake(UA.android, undefined, true)).standalone, true);
  const old = readEnvironment(fake(UA.oldIphone, false, false));
  assert.deepEqual([old.standalone, old.iosPushReady, old.platform], [false, false, 'ios']);
});

test('a changed server key is noticed', () => {
  const key = Buffer.from([4, 251, 255, 1]).toString('base64url');
  assert.deepEqual([...decodeBase64Url(key)], [4, 251, 255, 1]);
  assert.equal(isSameKey(Uint8Array.from([4, 251, 255, 1]).buffer, key), true);
  assert.equal(isSameKey(Uint8Array.from([4, 251, 255, 2]).buffer, key), false);
  assert.equal(isSameKey(null, key), true);
});

test('a tapped notification opens only a briefing the person may see', () => {
  const briefing = { CreatorID: 'c', Assignees: ['a'], Status: 'กำลังทำ' };
  const see = (user, item = briefing) => canSeeBriefing({ briefing: item, user, creatorDepartment: 'IT' });
  assert.equal(see({ ID: 'a', Role: 'Staff' }), true);
  assert.equal(see({ ID: 'c', Role: 'Staff' }), true);
  assert.equal(see({ ID: 'x', Role: 'Admin' }), true);
  assert.equal(see({ ID: 'x', Role: 'Head', Department: 'IT' }), true);
  assert.equal(see({ ID: 'x', Role: 'Head', Department: 'HR' }), false);
  assert.equal(see({ ID: 'x', Role: 'Staff', Department: 'IT' }), false);
  assert.equal(see({ ID: 'x', Role: 'Staff' }, { ...briefing, Assignees: [] }), true);
  assert.equal(see({ ID: 'x', Role: 'Admin' }, null), false);
});

// ── Service worker ──────────────────────────────────────────────────────────
const SW_URL = new URL('../public/sw.js', import.meta.url);
const SW_SOURCE = readFileSync(SW_URL, 'utf8');

function loadWorker({ windows = [], fetch = async () => 'from network', api = '?api=https%3A%2F%2Fapi.example%2Fapi%2Fpush', preload = false } = {}) {
  const handlers = {};
  const log = { shown: [], opened: [], fetched: [] };
  const self = {
    location: new URL(`https://work.example/sw.js${api}`),
    addEventListener: (type, handler) => { handlers[type] = handler; },
    skipWaiting: () => { log.skipped = true; },
    registration: {
      navigationPreload: preload ? { enable: async () => { log.preload = true; } } : undefined,
      showNotification: async (title, options) => { log.shown.push({ title, ...options }); },
      pushManager: { subscribe: async () => ({ toJSON: () => ({ endpoint: 'new' }) }) },
    },
    clients: { claim: async () => {}, matchAll: async () => windows, openWindow: async (url) => { log.opened.push(url); } },
  };
  // No `caches` and no `indexedDB` here: touching either would throw.
  vm.runInNewContext(SW_SOURCE, {
    self, URL, Response, MessageChannel, setTimeout, clearTimeout,
    fetch: (...args) => { log.fetched.push(args); return fetch(...args); },
  }, { filename: SW_URL.href });
  const fire = async (type, event = {}) => {
    let work;
    handlers[type]({ waitUntil: (promise) => { work = promise; }, respondWith: (promise) => { work = promise; }, ...event });
    return work;
  };
  return { fire, log };
}
const tap = (url) => ({ notification: { close() {}, data: { url } } });

test('the service worker keeps nothing on the device', () => {
  assert.doesNotMatch(SW_SOURCE.replace(/\/\/.*$/gm, ''), /\bcaches\b|indexedDB/);
});

test('it leaves API calls alone and only steps in when a page cannot load', async () => {
  const online = loadWorker();
  assert.equal(await online.fire('fetch', { request: { mode: 'cors' } }), undefined);
  assert.equal(online.log.fetched.length, 0);
  assert.equal(await online.fire('fetch', { request: { mode: 'navigate' } }), 'from network');
  const offline = loadWorker({ fetch: async () => { throw new TypeError('offline'); } });
  const page = await offline.fire('fetch', { request: { mode: 'navigate' } });
  assert.match(await page.text(), /เชื่อมต่ออินเทอร์เน็ตไม่ได้/);
});

test('a push is always shown, even when its content is unreadable', async () => {
  const { fire, log } = loadWorker();
  await fire('push', { data: { json: () => ({ title: 'มีงานรอตรวจ', body: 'x', tag: 'briefing-1', url: '/briefing?open=1' }) } });
  await fire('push', { data: { json: () => { throw new Error('bad'); } } });
  await fire('push', {});
  assert.deepEqual(log.shown.map((item) => item.title), ['มีงานรอตรวจ', 'WorkLogs', 'WorkLogs']);
  assert.deepEqual({ ...log.shown[0].data }, { url: '/briefing?open=1' });
});

test('tapping opens the briefing, and never another site', async () => {
  const { fire, log } = loadWorker();
  await fire('notificationclick', tap('/briefing?open=1'));
  await fire('notificationclick', tap('https://evil.example/'));
  assert.deepEqual(log.opened, ['https://work.example/briefing?open=1', 'https://work.example/']);
});

test('an open app changes page itself; one that does not answer is navigated', async () => {
  const moved = [];
  const page = (answers) => ({
    visibilityState: 'visible',
    focus: async () => { throw new Error('not allowed'); },
    navigate: async (url) => { moved.push(['reload', url]); },
    postMessage: ({ url }, [port]) => { if (answers) { moved.push(['in app', url]); port.postMessage('ok'); } port.close(); },
  });
  await loadWorker({ windows: [page(true)] }).fire('notificationclick', tap('/briefing?open=1'));
  await loadWorker({ windows: [page(false)] }).fire('notificationclick', tap('/briefing?open=2'));
  assert.deepEqual(moved, [['in app', 'https://work.example/briefing?open=1'], ['reload', 'https://work.example/briefing?open=2']]);
});

test('a new version takes over at once and keeps the registration', async () => {
  for (const preload of [true, false]) {
    const { fire, log } = loadWorker({ preload });
    await fire('install');
    await fire('activate');
    assert.deepEqual([log.skipped, log.preload], [true, preload || undefined]);
  }
  assert.doesNotMatch(SW_SOURCE, /unregister/);
});

test('the page loaded ahead of the worker is used', async () => {
  const { fire, log } = loadWorker();
  assert.equal(await fire('fetch', { request: { mode: 'navigate' }, preloadResponse: Promise.resolve('preloaded') }), 'preloaded');
  assert.equal(log.fetched.length, 0);
});

test('odd notifications still open the app', async () => {
  const { fire, log } = loadWorker();
  await fire('notificationclick', { notification: { close() {}, data: null } });
  await fire('notificationclick', tap('https://['));
  assert.deepEqual(log.opened, ['https://work.example/', 'https://work.example/']);
});

test('a hidden window that cannot be moved is replaced by a new one', async () => {
  const stuck = { visibilityState: 'hidden', focus: async () => {}, postMessage: (_message, [port]) => port.close(), navigate: async () => { throw new Error('refused'); } };
  const { fire, log } = loadWorker({ windows: [stuck] });
  await fire('notificationclick', tap('/briefing?open=3'));
  assert.deepEqual(log.opened, ['https://work.example/briefing?open=3']);
});

test('a worker registered without a backend address does not guess one', async () => {
  const { fire, log } = loadWorker({ api: '' });
  await fire('pushsubscriptionchange', { oldSubscription: { endpoint: 'old' }, newSubscription: { toJSON: () => ({}) } });
  assert.equal(log.fetched.length, 0);
});

test('a subscription replaced by the browser is reported to the backend', async () => {
  const { fire, log } = loadWorker();
  await fire('pushsubscriptionchange', { oldSubscription: { endpoint: 'old', options: {} }, newSubscription: null });
  const [url, request] = log.fetched[0];
  assert.equal(url, 'https://api.example/api/push/rotate');
  assert.deepEqual(JSON.parse(request.body), { oldEndpoint: 'old', subscription: { endpoint: 'new' } });
  await fire('pushsubscriptionchange', { oldSubscription: null });
  assert.equal(log.fetched.length, 1);
  await fire('pushsubscriptionchange', { oldSubscription: { endpoint: 'old' }, newSubscription: { toJSON: () => ({ endpoint: 'given' }) } });
  assert.equal(JSON.parse(log.fetched[1][1].body).subscription.endpoint, 'given');
});
