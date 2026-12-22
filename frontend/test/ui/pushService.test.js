import { Buffer } from 'node:buffer';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const KEY = Buffer.alloc(65, 4).toString('base64url');
const OTHER_KEY = Buffer.alloc(65, 9).toString('base64url');
const bytes = (key) => Uint8Array.from(Buffer.from(key, 'base64url')).buffer;
const staff = { ID: '3', Username: 'staff', _p: 'pw' };

// A browser with one push subscription at most, and a backend that answers
// from `replies` (a code string means an error reply).
function browser({ permission = 'granted', answer = permission, existing = null, replies = {}, subscribe } = {}) {
  const world = { subscription: null, calls: [], closed: 0, shown: [], made: 0, signIns: 0 };
  const make = (key, endpoint) => ({
    endpoint,
    options: { applicationServerKey: bytes(key) },
    toJSON: () => ({ endpoint }),
    unsubscribe: vi.fn(async () => { world.subscription = null; }),
  });
  if (existing) world.subscription = make(existing, 'existing');
  const registration = {
    pushManager: {
      getSubscription: async () => world.subscription,
      subscribe: subscribe || (async () => { world.made += 1; world.subscription = make(KEY, `device-${world.made}`); return world.subscription; }),
    },
    getNotifications: async () => [{ close: () => { world.closed += 1; } }],
    showNotification: async (...args) => { world.shown.push(args); },
  };
  world.register = vi.fn(async () => registration);
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { register: world.register, ready: Promise.resolve(registration) } });
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('PushManager', class {});
  const notification = Object.assign(vi.fn(), { permission, requestPermission: vi.fn(async () => { notification.permission = answer; return answer; }) });
  vi.stubGlobal('Notification', notification);
  world.notification = notification;
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const path = new URL(url, 'https://work.example').pathname.split('/').pop();
    world.calls.push([path, options.body ? JSON.parse(options.body) : null, options.headers.Authorization]);
    let reply = replies[path];
    if (Array.isArray(reply)) reply = reply.shift();
    if (reply === 'offline') throw new TypeError('Failed to fetch');
    if (reply === 'html') return { ok: false, json: async () => { throw new Error('not json'); } };
    if (reply) return { ok: false, json: async () => ({ status: 'error', code: reply }) };
    const data = { publicKey: KEY };
    if (path === 'session') data.token = `token-${world.signIns += 1}`;
    return { ok: true, json: async () => ({ status: 'success', data }) };
  }));
  return world;
}

async function load() {
  vi.resetModules();
  const { pushService, usePushStatus } = await import('../../src/services/pushService');
  const { renderHook, act } = await import('@testing-library/react');
  const hook = renderHook(() => usePushStatus());
  return { pushService, status: () => hook.result.current, act, unmount: hook.unmount };
}
const paths = (world) => world.calls.map(([path]) => path);

beforeEach(() => {
  localStorage.clear();
  vi.stubEnv('PROD', true);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('turning notifications on', () => {
  test('registers this device under the signed-in user', async () => {
    const world = browser({ permission: 'default', answer: 'granted' });
    const { pushService, status, act } = await load();
    await act(() => pushService.sync(staff));
    expect(status()).toBe('off');
    await act(() => pushService.enable(staff));
    expect(status()).toBe('on');
    expect(pushService.isOn()).toBe(true);
    expect(world.calls.at(-1)).toEqual(['subscribe', { subscription: { endpoint: 'device-1' }, device: expect.stringContaining('คอมพิวเตอร์') }, 'Bearer token-1']);
    await pushService.sendTest(staff);
    expect(world.calls.at(-1).slice(0, 2)).toEqual(['test', { endpoint: 'device-1' }]);
  });

  test.each([['denied', 'denied', 'denied'], ['default', 'off', 'dismissed']])('permission answered with %s', async (answer, expected, code) => {
    browser({ permission: 'default', answer });
    const { pushService, status, act } = await load();
    await act(() => expect(pushService.enable(staff)).rejects.toMatchObject({ code }));
    expect(status()).toBe(expected);
  });

  test('a browser that refuses gets a helpful message, and stays off', async () => {
    browser({ subscribe: async () => { throw new Error('push service error'); } });
    const { pushService, status, act } = await load();
    await act(() => pushService.sync(staff));
    await act(() => expect(pushService.enable(staff)).rejects.toMatchObject({ code: 'subscribe_failed' }));
    expect(status()).toBe('off');
  });

  test('a network that blocks push ends in an error instead of an endless spinner', async () => {
    vi.useFakeTimers();
    browser({ subscribe: () => new Promise(() => {}) });
    const { pushService, act } = await load();
    const attempt = expect(pushService.enable(staff)).rejects.toMatchObject({ code: 'subscribe_failed' });
    await act(() => vi.advanceTimersByTimeAsync(91 * 1000));
    await attempt;
    vi.useRealTimers();
  });
});

describe('the login token', () => {
  const signIns = (world) => world.calls.filter(([path]) => path === 'session').map(([, body]) => body);

  test('is fetched once with the password the person signed in with', async () => {
    const world = browser();
    const { pushService, act } = await load();
    await act(() => pushService.enable({ ...staff, _u: 'typed-name' }));
    await pushService.sendTest(staff);
    expect(signIns(world)).toEqual([{ username: 'typed-name', password: 'pw' }]);
  });

  test('is replaced once when the server no longer accepts it', async () => {
    const world = browser({ replies: { subscribe: ['session_required', null] } });
    const { pushService, act } = await load();
    await act(() => pushService.enable(staff));
    expect(world.calls.at(-1)[2]).toBe('Bearer token-2');
    expect(signIns(world)).toHaveLength(2);
  });

  test('is never used for someone else, nor kept after signing out', async () => {
    const world = browser();
    const { pushService, act } = await load();
    await act(() => pushService.enable(staff));
    await pushService.sendTest({ ID: '4', Username: 'other', _p: 'pw4' });
    expect(world.calls.at(-1)[2]).toBe('Bearer token-2');
    act(() => pushService.signOut());
    await pushService.sendTest({ ID: '4', Username: 'other', _p: 'pw4' });
    expect(signIns(world).map((body) => body.username)).toEqual(['staff', 'other', 'other']);
  });

  test('without a way to get one, the user is asked to sign in again', async () => {
    browser({ replies: { session: ['invalid_credentials', 'database_unavailable'] } });
    const { pushService } = await load();
    await expect(pushService.sendTest({ ID: '3' })).rejects.toMatchObject({ code: 'session_required' });
    await expect(pushService.sendTest(null)).rejects.toMatchObject({ code: 'session_required' });
    await expect(pushService.sendTest(staff)).rejects.toThrow(/เข้าใหม่/);
    await expect(pushService.sendTest(staff)).rejects.toThrow(/ขัดข้องชั่วคราว/);
  });

  test('other server errors are explained in plain words', async () => {
    browser({ replies: { test: ['not_your_device', 'database_unavailable', 'html', 'something_new', 'offline'] } });
    const { pushService } = await load();
    await expect(pushService.sendTest(staff)).rejects.toThrow(/บัญชีอื่น/);
    await expect(pushService.sendTest(staff)).rejects.toThrow(/ขัดข้องชั่วคราว/);
    await expect(pushService.sendTest(staff)).rejects.toThrow(/เชื่อมต่อระบบแจ้งเตือนไม่สำเร็จ/);
    await expect(pushService.sendTest(staff)).rejects.toThrow(/เชื่อมต่อระบบแจ้งเตือนไม่สำเร็จ/);
    await expect(pushService.sendTest(staff)).rejects.toThrow(/เชื่อมต่อระบบแจ้งเตือนไม่สำเร็จ/);
  });
});

describe('every app start', () => {
  const owned = () => localStorage.setItem('dw_push_user', '3');

  test('after an update the same subscription is confirmed, not replaced', async () => {
    owned();
    const world = browser({ existing: KEY });
    const { pushService, status, act } = await load();
    await act(() => pushService.sync(staff));
    expect(status()).toBe('on');
    await act(() => pushService.sync(staff));
    expect(status()).toBe('on');
    expect(world.made).toBe(0);
    expect(world.calls.at(-1)[1].subscription.endpoint).toBe('existing');
  });

  test('a subscription lost or made with an old server key is replaced', async () => {
    owned();
    const world = browser({ existing: OTHER_KEY });
    const { pushService, status, act } = await load();
    await act(() => pushService.sync({ id: '3', Username: 'staff', _p: 'pw' }));
    expect(world.made).toBe(1);
    expect(status()).toBe('on');
  });

  test('with the backend down an existing device stays on, a missing one is off', async () => {
    owned();
    browser({ existing: KEY, replies: { 'public-key': 'network' } });
    let app = await load();
    await app.act(() => app.pushService.sync(staff));
    expect(app.status()).toBe('on');
    browser({ replies: { 'public-key': 'network' } });
    app = await load();
    await app.act(() => app.pushService.sync(staff));
    expect(app.status()).toBe('off');
  });

  test.each([['denied', 'denied'], ['default', 'off']])('permission taken away (%s)', async (permission, expected) => {
    owned();
    browser({ permission });
    const { pushService, status, act } = await load();
    await act(() => pushService.sync(staff));
    expect(status()).toBe(expected);
  });

  test('unblocking in the browser settings is noticed when coming back', async () => {
    owned();
    const world = browser({ permission: 'denied' });
    const { pushService, status, act } = await load();
    pushService.recheckPermission(staff);
    await act(() => pushService.sync(staff));
    pushService.recheckPermission(staff);
    expect(status()).toBe('denied');
    world.notification.permission = 'granted';
    await act(async () => { pushService.recheckPermission(staff); await vi.waitFor(() => expect(pushService.isOn()).toBe(true)); });
  });

  test.each([[true], [false]])('a browser that cannot run the service worker (owner known: %s)', async (known) => {
    if (known) owned();
    const world = browser({ permission: known ? 'default' : 'granted' });
    world.register.mockRejectedValue(new Error('blocked'));
    const { pushService, status, act } = await load();
    await act(() => pushService.sync(staff));
    expect(status()).toBe('unsupported');
  });

  test('a worker that fails while permission is granted counts as off', async () => {
    owned();
    browser().register.mockRejectedValue(new Error('blocked'));
    const { pushService, status, act } = await load();
    await act(() => pushService.sync(staff));
    expect(status()).toBe('off');
  });
});

describe('changing hands', () => {
  test('signing out stops delivery at once and clears what is on screen', async () => {
    const world = browser();
    const { pushService, status, act } = await load();
    await act(() => pushService.enable(staff));
    const device = world.subscription;
    world.calls.length = 0;
    act(() => pushService.signOut());
    expect(status()).toBe('off');
    expect(world.calls).toEqual([['unsubscribe', { endpoint: 'device-1' }, undefined]]);
    await vi.waitFor(() => expect(world.closed).toBe(1));
    expect(device.unsubscribe).toHaveBeenCalled();
  });

  test('signing out works even when the backend cannot be reached or the worker is gone', async () => {
    const world = browser({ existing: KEY, replies: { unsubscribe: 'network' } });
    let app = await load();
    app.act(() => app.pushService.signOut());
    await vi.waitFor(() => expect(world.subscription).toBeNull());
    browser().register.mockRejectedValue(new Error('gone'));
    app = await load();
    app.act(() => app.pushService.signOut());
    await vi.waitFor(() => expect(console.warn).toHaveBeenCalledWith('[Push] sign-out cleanup failed', expect.any(Error)));
  });

  test('a leftover subscription is removed when nobody or someone else is signed in', async () => {
    localStorage.setItem('dw_push_user', '3');
    for (const user of [null, { ID: '4' }]) {
      const world = browser({ existing: KEY });
      const { pushService, status, act } = await load();
      await act(() => pushService.sync(user));
      expect(world.subscription).toBeNull();
      expect(paths(world)).toContain('unsubscribe');
      expect(status()).toBe('off');
    }
  });

  test('blocked notifications and a backend without keys are told apart', async () => {
    browser({ permission: 'denied' });
    let app = await load();
    await app.act(() => app.pushService.sync(staff));
    expect(app.status()).toBe('denied');
    browser({ replies: { 'public-key': 'push_not_configured' } });
    app = await load();
    await app.act(() => app.pushService.sync(staff));
    expect(app.status()).toBe('unavailable');
  });

  test('turning it off forgets the owner, so signing in does not turn it back on', async () => {
    const world = browser();
    const { pushService, status, act } = await load();
    await act(() => pushService.enable(staff));
    await act(() => pushService.disable());
    expect([status(), world.subscription, localStorage.getItem('dw_push_user')]).toEqual(['off', null, null]);
  });

  test('blocked storage does not break anything', async () => {
    browser();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    const { pushService, status, act } = await load();
    await act(() => pushService.sync(staff));
    await act(() => pushService.enable(staff));
    expect(status()).toBe('on');
  });
});

describe('notifications while the page is open', () => {
  const news = { body: 'b', tag: 't', url: '/briefing?open=1' };

  test('go through the service worker, which Android requires', async () => {
    const world = browser();
    const { pushService } = await load();
    await pushService.showLocal('มีงาน', news);
    expect(world.shown[0]).toEqual(['มีงาน', expect.objectContaining({ body: 'b', tag: 't', data: { url: '/briefing?open=1' } })]);
  });

  test('fall back to the plain kind, or stay quiet without permission', async () => {
    let world = browser();
    vi.stubEnv('PROD', false);
    let app = await load();
    await app.pushService.showLocal('มีงาน', news);
    expect(world.notification).toHaveBeenCalledOnce();
    expect(app.status()).toBe('unsupported');
    await app.pushService.sync(staff);
    app.pushService.signOut();
    expect(world.calls).toEqual([]);
    world = browser({ permission: 'default' });
    app = await load();
    await app.pushService.showLocal('มีงาน', news);
    expect(world.shown).toEqual([]);
  });

  test('talks to the same website, not to another server', async () => {
    browser();
    const app = await load();
    await app.act(() => app.pushService.sync(staff));
    expect(fetch.mock.calls[0][0]).toBe('/api/push/public-key');
    app.unmount();
  });
});
