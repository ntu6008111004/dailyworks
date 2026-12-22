import { useSyncExternalStore } from 'react';
import { detectBrowser, detectPlatform } from '../utils/pwaEnvironment';
import { decodeBase64Url, isSameKey } from '../utils/pushKeys';
import { withTimeout } from '../utils/fetchTimeout';

// Web Push for this device: turning it on and off, keeping it alive across app
// updates, and handing it over cleanly when someone signs out.

// Runs on Vercel next to this website: api/push.js.
const API_BASE = '/api/push';
const REQUEST_TIMEOUT_MS = 15 * 1000;
// On a network that blocks the push service the browser never answers at all.
// Do not shorten this: the first subscription ever made in a Chrome profile was
// measured at 36 s, because Chrome registers with Google first.
const SUBSCRIBE_TIMEOUT_MS = 90 * 1000;

// Which account pressed "เปิดแจ้งเตือน" on this device. Signing back in to the
// same account turns it on again by itself; any other account has to ask.
const OWNER_KEY = 'dw_push_user';

const SUPPORTED = typeof window !== 'undefined'
  // The dev server shares localhost ports with other projects; a service worker
  // left behind there would keep answering for them.
  && import.meta.env.PROD
  && window.isSecureContext
  && 'serviceWorker' in navigator
  && 'PushManager' in window
  && 'Notification' in window;

export class PushError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const MESSAGES = {
  session_required: 'เซสชันหมดอายุ กรุณาออกจากระบบแล้วเข้าใหม่ จากนั้นลองอีกครั้ง',
  push_not_configured: 'เซิร์ฟเวอร์ยังไม่ได้เปิดระบบแจ้งเตือน กรุณาแจ้งผู้ดูแลระบบ',
  subscription_expired: 'การแจ้งเตือนของเครื่องนี้หมดอายุ กรุณาปิดแล้วเปิดใหม่',
  unknown_device: 'เซิร์ฟเวอร์ไม่รู้จักเครื่องนี้ กรุณาปิดแล้วเปิดแจ้งเตือนใหม่',
  not_your_device: 'เครื่องนี้ลงทะเบียนไว้กับบัญชีอื่น กรุณาปิดแล้วเปิดแจ้งเตือนใหม่',
  database_unavailable: 'ระบบแจ้งเตือนขัดข้องชั่วคราว กรุณาลองใหม่ภายหลัง',
  rate_limit: 'กดถี่เกินไป กรุณารอสักครู่แล้วลองใหม่',
  denied: 'เครื่องนี้บล็อกการแจ้งเตือนของเว็บไว้',
  dismissed: 'ยังไม่ได้กดอนุญาต กดเปิดแจ้งเตือนอีกครั้งแล้วเลือก “อนุญาต”',
  subscribe_failed: 'เครื่องนี้เปิดรับแจ้งเตือนไม่สำเร็จ ลองเปลี่ยนเป็นเน็ตมือถือ (เน็ตบางที่บล็อกไว้) หรือใช้ Chrome รุ่นล่าสุด',
};
const fail = (code) => new PushError(code, MESSAGES[code] || 'เชื่อมต่อระบบแจ้งเตือนไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');

// ── Status shared by every screen ───────────────────────────────────────────
// checking | unsupported | unavailable (server) | denied | off | on
let status = SUPPORTED ? 'checking' : 'unsupported';
const listeners = new Set();
function setStatus(next) {
  if (next === status) return;
  status = next;
  listeners.forEach((listener) => listener());
}
const subscribeStatus = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const usePushStatus = () => useSyncExternalStore(subscribeStatus, () => status);

const userIdOf = (user) => String(user?.ID || user?.id || '');

// ── Backend ─────────────────────────────────────────────────────────────────
async function call(path, { body, token, keepalive = false } = {}) {
  const request = fetch(`${API_BASE}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    keepalive,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const response = await request.catch(() => { throw fail('network'); });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.status !== 'success') throw fail(payload?.code || 'network');
  return payload.data;
}

// Proof of who is signed in, kept in memory only and tied to one account.
let session = { userId: '', token: '' };
async function newToken(user) {
  if (!user?._p) throw fail('session_required');
  const { token } = await call('/session', { body: { username: user._u || user.Username, password: user._p } })
    .catch((error) => { throw error.code === 'invalid_credentials' ? fail('session_required') : error; });
  session = { userId: userIdOf(user), token };
  return token;
}

async function callAsUser(user, path, body) {
  const token = session.token && session.userId === userIdOf(user) ? session.token : await newToken(user);
  try {
    return await call(path, { body, token });
  } catch (error) {
    if (error.code !== 'session_required') throw error;
    return call(path, { body, token: await newToken(user) });
  }
}

let publicKey = '';
async function loadPublicKey() {
  if (!publicKey) ({ publicKey } = await call('/public-key'));
  return publicKey;
}

// ── This device ─────────────────────────────────────────────────────────────
let registration = null;
// Kept in memory so signing out can tell the backend immediately, without
// waiting for the browser to look it up while the page may be closing.
let endpoint = '';

// One change at a time: signing out and in again quickly must not interleave.
let queue = Promise.resolve();
const inOrder = (task) => {
  const result = queue.then(task);
  queue = result.catch(() => {});
  return result;
};

function registerWorker() {
  registration ??= (async () => {
    const api = new URL(API_BASE, window.location.origin).href;
    await navigator.serviceWorker.register(`/sw.js?api=${encodeURIComponent(api)}`);
    return navigator.serviceWorker.ready;
  })();
  return registration;
}

function deviceLabel() {
  const platform = detectPlatform(navigator.userAgent, navigator.maxTouchPoints);
  return `${{ ios: 'iPhone/iPad', android: 'Android', desktop: 'คอมพิวเตอร์' }[platform]} · ${detectBrowser(navigator.userAgent)}`;
}

const readOwner = () => { try { return localStorage.getItem(OWNER_KEY) || ''; } catch { return ''; } };
const writeOwner = (id) => {
  try {
    if (id) localStorage.setItem(OWNER_KEY, id);
    else localStorage.removeItem(OWNER_KEY);
  } catch { /* storage may be disabled */ }
};

async function subscribeDevice(user) {
  const { pushManager } = await registerWorker();
  const key = await loadPublicKey();
  let subscription = await pushManager.getSubscription();
  // The server got a new key pair: the old subscription can never work again.
  if (subscription && !isSameKey(subscription.options?.applicationServerKey, key)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  if (!subscription) {
    try {
      subscription = await withTimeout(
        pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeBase64Url(key) }),
        SUBSCRIBE_TIMEOUT_MS,
      );
    } catch (error) {
      console.warn('[Push] browser refused to subscribe', error);
      throw fail('subscribe_failed');
    }
  }
  await callAsUser(user, '/subscribe', { subscription: subscription.toJSON(), device: deviceLabel() });
  endpoint = subscription.endpoint;
}

async function forgetDevice() {
  const known = endpoint;
  endpoint = '';
  const tellBackend = (value) => call('/unsubscribe', { body: { endpoint: value }, keepalive: true })
    .catch((error) => console.warn('[Push] backend was not told', error.message));
  if (known) tellBackend(known);
  await inOrder(async () => {
    const worker = await registerWorker();
    const subscription = await worker.pushManager.getSubscription();
    if (!subscription) return;
    if (subscription.endpoint !== known) tellBackend(subscription.endpoint);
    // This alone stops delivery, even when the backend cannot be reached: the
    // push service rejects the address and the backend then deletes the row.
    await subscription.unsubscribe();
    (await worker.getNotifications()).forEach((notification) => notification.close());
  });
}

export const pushService = {
  isOn: () => status === 'on',

  // Runs on every app start and every sign-in. Repairs whatever went missing
  // since last time (new app version, new server key, expired subscription).
  sync(user) {
    if (!SUPPORTED) return Promise.resolve();
    const userId = userIdOf(user);
    if (!userId || readOwner() !== userId) {
      // Nobody is signed in, or someone else is: the previous person's
      // notifications must not reach this device.
      return forgetDevice()
        .then(() => {
          if (Notification.permission === 'denied') return 'denied';
          if (!userId) return 'off';
          return loadPublicKey().then(() => 'off', () => 'unavailable');
        })
        .then(setStatus, (error) => { console.warn('[Push] unavailable', error); setStatus('unsupported'); });
    }
    if (Notification.permission !== 'granted') {
      setStatus(Notification.permission === 'denied' ? 'denied' : 'off');
      return registerWorker().catch(() => setStatus('unsupported'));
    }
    return inOrder(async () => {
      try {
        await subscribeDevice(user);
        setStatus('on');
      } catch (error) {
        console.warn('[Push] sync failed', error);
        const existing = await registerWorker().then((worker) => worker.pushManager.getSubscription()).catch(() => null);
        endpoint = existing?.endpoint || '';
        // An existing subscription keeps working while our backend restarts.
        setStatus(existing ? 'on' : 'off');
      }
    });
  },

  // The user may have unblocked notifications in the browser settings meanwhile.
  recheckPermission(user) {
    if (status === 'denied' && Notification.permission !== 'denied') this.sync(user);
  },

  // Must be called straight from a click: iPhones ignore the permission
  // request otherwise.
  async enable(user) {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      setStatus(permission === 'denied' ? 'denied' : 'off');
      throw fail(permission === 'denied' ? 'denied' : 'dismissed');
    }
    await inOrder(() => subscribeDevice(user));
    writeOwner(userIdOf(user));
    setStatus('on');
  },

  async disable() {
    writeOwner('');
    await forgetDevice();
    setStatus('off');
  },

  // Signing out. The owner is remembered so the same person is not asked again
  // next time, but nothing is delivered until they sign in.
  signOut() {
    if (!SUPPORTED) return;
    session = { userId: '', token: '' };
    forgetDevice().catch((error) => console.warn('[Push] sign-out cleanup failed', error));
    setStatus('off');
  },

  sendTest(user) {
    return callAsUser(user, '/test', { endpoint });
  },

  // For news that arrives while the page is open on a device without push.
  // Android only allows notifications through the service worker.
  async showLocal(title, { body, tag, url }) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const options = { body, tag, icon: '/icons/icon-192.png', badge: '/icons/badge-96.png', data: { url } };
    if (SUPPORTED) {
      await (await registerWorker()).showNotification(title, options);
      return;
    }
    new Notification(title, options);
  },
};
