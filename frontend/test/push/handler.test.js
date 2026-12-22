import test from 'node:test';
import assert from 'node:assert/strict';
import { createPushHandler } from '../../server/push/handler.js';
import { createRateLimiter } from '../../server/push/rateLimiter.js';
import { sessionSecret, signSession, verifySession } from '../../server/push/session.js';
import { createFakeSupabase } from './fakes.js';

const env = { VAPID_PRIVATE_KEY: 'private-key-used-only-in-this-test' };
const secret = sessionSecret(env.VAPID_PRIVATE_KEY);
const subscription = (name) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
  keys: { p256dh: Buffer.alloc(65, 4).toString('base64url'), auth: Buffer.alloc(16, 1).toString('base64url') },
});

const DOWN = { data: null, error: { message: 'connection refused' } };
const downTable = {
  select: () => downTable, delete: () => downTable, eq: () => downTable, limit: () => downTable,
  maybeSingle: async () => DOWN, upsert: async () => DOWN, then: (resolve) => resolve(DOWN),
};

function api({ sendResult = { sent: 1, gone: 0, failed: 0 }, configured = true, down = [], waiting = [], drain = async () => {} } = {}) {
  const supabase = createFakeSupabase({
    tables: {
      Users: [{ ID: 'u1', Username: 'one', Password: 'cHc=' }, { ID: 'u2', Username: 'two', Password: 'cHc=' }],
      PushSubscriptions: [],
      PushOutbox: waiting,
    },
  });
  const { from } = supabase;
  supabase.from = (name) => (down.includes(name) ? downTable : from(name));
  const sent = [];
  const drains = [];
  const handle = createPushHandler({
    supabase,
    env,
    sender: { configured, publicKey: 'the-public-key', send: async (jobs) => { sent.push(...jobs); return sendResult; } },
    queue: { drain: async () => { drains.push(1); return drain(); } },
  });
  const call = async (path, body, user, headers = {}) => {
    const response = await handle(new Request(`https://work.example/api/push${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...headers, ...(user ? { Authorization: `Bearer ${signSession(user, secret)}` } : {}) },
      body: typeof body === 'string' || body === undefined ? body : JSON.stringify(body),
    }));
    const payload = await response.json();
    return { status: response.status, code: payload.code, data: payload.data, headers: response.headers };
  };
  return {
    call, sent, drains,
    devices: () => supabase.tables.PushSubscriptions.map((row) => [row.UserID, row.Endpoint.split('/').pop()]),
  };
}

test('the public key is served and never cached', async () => {
  const { call } = api();
  const reply = await call('/public-key');
  assert.equal(reply.data.publicKey, 'the-public-key');
  assert.equal(reply.headers.get('cache-control'), 'no-store');
});

test('the action is found whether or not Vercel rewrote the address', async () => {
  const { call } = api();
  assert.equal((await call('?action=public-key')).status, 200);
  assert.equal((await call('/public-key?action=public-key')).status, 200);
  assert.equal((await call('/nothing-here')).status, 404);
  assert.equal((await call('/subscribe')).status, 404);
});

test('without server keys everything is off', async () => {
  const { call } = api({ configured: false });
  assert.deepEqual([(await call('/public-key')).status, (await call('/drain', {})).code], [503, 'push_not_configured']);
});

test('signing in needs the right password and gives a token that works', async () => {
  const { call, devices } = api();
  assert.equal((await call('/session', { username: 'one' })).status, 400);
  assert.equal((await call('/session', 'not json')).status, 400);
  assert.equal((await call('/session', { username: 'one', password: 'wrong' })).status, 401);
  const { data } = await call('/session', { username: ' one ', password: 'cHc=' });
  const reply = await call('/subscribe', { subscription: subscription('a') }, null, { Authorization: `Bearer ${data.token}` });
  assert.equal(reply.status, 200);
  assert.deepEqual(devices(), [['u1', 'a']]);
});

test('guessing passwords is slowed down', async () => {
  const { call } = api();
  const answers = await Promise.all(Array.from({ length: 5 }, () => call('/session', { username: 'one', password: 'guess' })));
  assert.deepEqual(answers.map((item) => item.status), [401, 401, 401, 429, 429]);
});

test('subscribing needs a valid token and stores the device under that user', async () => {
  const { call, devices } = api();
  assert.equal((await call('/subscribe', { subscription: subscription('a') })).status, 401);
  assert.equal((await call('/subscribe', { subscription: subscription('a') }, 'deleted-user')).status, 401);
  assert.equal((await call('/subscribe', { subscription: subscription('a'), device: 'iPhone' }, 'u1')).status, 200);
  assert.equal((await call('/subscribe', { subscription: subscription('b') }, 'u1')).status, 200);
  assert.deepEqual(devices(), [['u1', 'a'], ['u1', 'b']]);
});

test('a device moves to whoever signed in last instead of serving two people', async () => {
  const { call, devices } = api();
  await call('/subscribe', { subscription: subscription('shared') }, 'u1');
  await call('/subscribe', { subscription: subscription('shared') }, 'u2');
  assert.deepEqual(devices(), [['u2', 'shared']]);
});

test('signing out removes the device without needing a token', async () => {
  const { call, devices } = api();
  await call('/subscribe', { subscription: subscription('a') }, 'u1');
  assert.equal((await call('/unsubscribe', {})).status, 400);
  assert.equal((await call('/unsubscribe', { endpoint: subscription('a').endpoint })).status, 200);
  assert.deepEqual(devices(), []);
});

test('a subscription replaced by the browser keeps its owner', async () => {
  const { call, devices } = api();
  await call('/subscribe', { subscription: subscription('old') }, 'u1');
  assert.equal((await call('/rotate', { oldEndpoint: 'https://unknown', subscription: subscription('x') })).status, 404);
  assert.equal((await call('/rotate', { oldEndpoint: subscription('old').endpoint, subscription: subscription('new') })).status, 200);
  assert.equal((await call('/rotate', { oldEndpoint: subscription('new').endpoint, subscription: subscription('new') })).status, 200);
  assert.deepEqual(devices(), [['u1', 'new']]);
});

test('invalid subscriptions are refused', async () => {
  const { call, devices } = api();
  const local = { ...subscription('a'), endpoint: 'https://127.0.0.1/steal' };
  assert.equal((await call('/subscribe', { subscription: local }, 'u1')).status, 400);
  assert.equal((await call('/rotate', { oldEndpoint: 'x', subscription: local })).status, 400);
  assert.equal((await call('/rotate', { subscription: subscription('a') })).status, 400);
  assert.deepEqual(devices(), []);
});

test('the test button only reaches a device of the signed-in user', async () => {
  const { call, sent } = api();
  const endpoint = subscription('a').endpoint;
  await call('/subscribe', { subscription: subscription('a') }, 'u1');
  assert.equal((await call('/test', { endpoint })).status, 401);
  assert.equal((await call('/test', { endpoint }, 'u2')).status, 403);
  assert.equal(sent.length, 0);
  assert.equal((await call('/test', { endpoint }, 'u1')).status, 200);
  assert.equal(sent[0].notification.tag, 'push-test');
  assert.equal((await call('/test', { endpoint }, 'u1')).status, 429);
});

test('the test button says why nothing arrived', async () => {
  const results = [];
  for (const sendResult of [{ sent: 0, gone: 1, failed: 0 }, { sent: 0, gone: 0, failed: 1 }]) {
    const { call } = api({ sendResult });
    await call('/subscribe', { subscription: subscription('a') }, 'u1');
    const reply = await call('/test', { endpoint: subscription('a').endpoint }, 'u1');
    results.push([reply.status, reply.code]);
  }
  assert.deepEqual(results, [[410, 'subscription_expired'], [502, 'push_service_error']]);
  assert.equal((await api().call('/test', {}, 'u1')).status, 404);
});

test('the database can ask for the queue to be sent, however often it calls', async () => {
  const { call, drains } = api();
  const answers = await Promise.all(Array.from({ length: 50 }, () => call('/drain', {})));
  assert.ok(answers.every((item) => item.status === 200));
  assert.equal(drains.length, 50);
});

test('opening the app sends what an earlier call left behind', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const quiet = api();
  await quiet.call('/subscribe', { subscription: subscription('a') }, 'u1');
  assert.equal(quiet.drains.length, 0);
  const behind = api({ waiting: [{ ID: 1 }] });
  await behind.call('/subscribe', { subscription: subscription('a') }, 'u1');
  assert.equal(behind.drains.length, 1);
  // The device is registered either way.
  const failing = api({ waiting: [{ ID: 1 }], drain: async () => { throw new Error('still down'); } });
  assert.equal((await failing.call('/subscribe', { subscription: subscription('a') }, 'u1')).status, 200);
  assert.deepEqual(errors.mock.calls[0].arguments, ['Push leftovers:', 'still down']);
});

test('a database that is down gives 503, never a crash or a false sign-out', async (t) => {
  t.mock.method(console, 'error', () => {});
  const answers = [
    await api({ down: ['Users'] }).call('/subscribe', { subscription: subscription('a') }, 'u1'),
    await api({ down: ['Users'] }).call('/session', { username: 'one', password: 'cHc=' }),
  ];
  const { call } = api({ down: ['PushSubscriptions'] });
  answers.push(
    await call('/subscribe', { subscription: subscription('a') }, 'u1'),
    await call('/unsubscribe', { endpoint: 'a' }),
    await call('/rotate', { oldEndpoint: 'a', subscription: subscription('b') }),
    await call('/test', { endpoint: 'a' }, 'u1'),
  );
  assert.deepEqual(answers.map((item) => [item.status, item.code]), Array(6).fill([503, 'database_unavailable']));
});

test('hammering the API is slowed down per address', async () => {
  const { call } = api();
  const from = (ip) => call('/public-key', undefined, null, { 'x-real-ip': ip });
  const answers = await Promise.all(Array.from({ length: 35 }, () => from('1.1.1.1')));
  assert.ok(answers.some((item) => item.status === 429));
  assert.equal((await from('2.2.2.2')).status, 200);
});

test('the rate limiter forgets old visitors', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const allow = createRateLimiter({ perSecond: 1, perMinute: 2 });
  assert.deepEqual([allow('a'), allow('a')], [true, false]);
  t.mock.timers.tick(1000);
  assert.equal(allow('a'), true);
  t.mock.timers.tick(1000);
  assert.equal(allow('a'), false);
  for (let index = 0; index < 5001; index += 1) allow(`visitor-${index}`);
  t.mock.timers.tick(61 * 1000);
  assert.deepEqual([allow('new'), allow('a')], [true, true]);
});

test('a token is refused when it is forged, malformed or old', () => {
  const token = signSession('u1', secret);
  assert.equal(verifySession(token, secret), 'u1');
  assert.equal(verifySession(token, secret, Date.now() + 13 * 60 * 60 * 1000), null);
  assert.equal(verifySession(token, sessionSecret('another key')), null);
  assert.equal(verifySession(`${token.split('.')[0]}.c2hvcnQ`, secret), null);
  for (const bad of [undefined, '', 'a', `${token}.x`]) assert.equal(verifySession(bad, secret), null);
  assert.equal(sessionSecret(undefined), '');
  assert.equal(verifySession(token, ''), null);
  assert.throws(() => signSession('u1', ''), /too short/);
});
