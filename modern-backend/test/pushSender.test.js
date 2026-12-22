const test = require('node:test');
const assert = require('node:assert/strict');
const { createPushSender, topicFor } = require('../lib/pushSender');
const { isAllowedEndpoint, parseSubscription } = require('../lib/pushSubscription');
const { VAPID_ENV, createFakeSupabase } = require('./pushFakes');

const row = (Endpoint, UserID) => ({ Endpoint, UserID, P256dh: 'p', Auth: 'a' });
const note = { title: 't', body: 'b', url: '/', tag: 'briefing-1' };

function webPushAnswering(statusByEndpoint, sent = []) {
  return async () => ({
    sendNotification: async (subscription, payload, options) => {
      const statusCode = statusByEndpoint[subscription.endpoint];
      if (statusCode) throw Object.assign(new Error('refused'), { statusCode });
      sent.push({ endpoint: subscription.endpoint, payload: JSON.parse(payload), options });
    },
  });
}

test('each person gets only their own notifications, on all of their devices', async () => {
  const supabase = createFakeSupabase({ tables: { PushSubscriptions: [row('phone', 'u1'), row('laptop', 'u1'), row('other', 'u2')] } });
  const sent = [];
  const sender = createPushSender({ supabase, env: VAPID_ENV, loadWebPush: webPushAnswering({}, sent) });
  const result = await sender.sendToUsers(new Map([['u1', [note]]]));
  assert.deepEqual(result, { sent: 2, gone: 0, failed: 0 });
  assert.deepEqual(sent.map((item) => item.endpoint).sort(), ['laptop', 'phone']);
  assert.deepEqual(sent[0].payload, note);
  assert.equal(sent[0].options.topic, topicFor('briefing-1'));
  assert.match(sent[0].options.topic, /^[\w-]{32}$/);
});

test('devices the push service no longer knows are removed, temporary failures are kept', async (t) => {
  t.mock.method(console, 'error', () => {});
  const supabase = createFakeSupabase({ tables: { PushSubscriptions: [row('gone', 'u1'), row('busy', 'u1')] } });
  const sender = createPushSender({ supabase, env: VAPID_ENV, loadWebPush: webPushAnswering({ gone: 410, busy: 503 }) });
  assert.deepEqual(await sender.sendToUsers(new Map([['u1', [note]]])), { sent: 0, gone: 1, failed: 1 });
  assert.deepEqual(supabase.tables.PushSubscriptions.map((item) => item.Endpoint), ['busy']);
});

test('without keys nothing is sent', async () => {
  const sender = createPushSender({ supabase: createFakeSupabase(), env: {} });
  assert.equal(sender.configured, false);
  assert.deepEqual(await sender.sendToUsers(new Map([['u1', [note]]])), { sent: 0, gone: 0, failed: 0 });
});

test('only real push services are accepted as endpoints', () => {
  assert.equal(isAllowedEndpoint('https://fcm.googleapis.com/fcm/send/abc'), true);
  assert.equal(isAllowedEndpoint('https://web.push.apple.com/abc'), true);
  assert.equal(isAllowedEndpoint('https://updates.push.services.mozilla.com/wpush/v2/abc'), true);
  assert.equal(isAllowedEndpoint('https://wns2-sg2p.notify.windows.com/w/?token=abc'), true);
  assert.equal(isAllowedEndpoint('http://fcm.googleapis.com/fcm/send/abc'), false);
  assert.equal(isAllowedEndpoint('https://192.168.1.10/admin'), false);
  assert.equal(isAllowedEndpoint('https://fcm.googleapis.com.evil.example/x'), false);
  assert.equal(isAllowedEndpoint('https://user:pw@fcm.googleapis.com/x'), false);
  assert.equal(isAllowedEndpoint('https://fcm.googleapis.com:8443/x'), false);
  assert.equal(isAllowedEndpoint('https://push.example.com/x', 'push.example.com'), true);
  assert.equal(isAllowedEndpoint('nonsense'), false);
});

test('a subscription needs well-formed keys', () => {
  const keys = { p256dh: Buffer.alloc(65, 4).toString('base64url'), auth: Buffer.alloc(16, 1).toString('base64url') };
  const endpoint = 'https://fcm.googleapis.com/fcm/send/abc';
  assert.deepEqual(parseSubscription({ endpoint, keys }), { endpoint, ...keys });
  assert.equal(parseSubscription({ endpoint, keys: { ...keys, auth: 'short' } }), null);
  assert.equal(parseSubscription({ endpoint }), null);
  assert.equal(parseSubscription(null), null);
});

test('nothing is lost silently: a broken device list is an error, unknown failures are logged', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const broken = { from: () => ({ select: async () => ({ data: null, error: { message: 'db down' } }) }) };
  await assert.rejects(createPushSender({ supabase: broken, env: VAPID_ENV }).sendToUsers(new Map([['u1', [note]]])), /db down/);

  const none = { from: () => ({ select: async () => ({ data: null, error: null }) }) };
  assert.equal((await createPushSender({ supabase: none, env: VAPID_ENV }).sendToUsers(new Map([['u1', [note]]]))).sent, 0);

  const failures = [Object.assign(new Error('x'), { statusCode: 403, body: 'bad key' }), Object.assign(new Error('offline'), { code: 'ENOTFOUND' }), {}, undefined];
  const loadWebPush = async () => ({ sendNotification: async () => { throw failures.shift(); } });
  const sender = createPushSender({ supabase: createFakeSupabase(), env: VAPID_ENV, loadWebPush });
  const jobs = [1, 2, 3, 4].map((n) => ({ row: row(`d${n}`, 'u1'), notification: note }));
  assert.deepEqual(await sender.send(jobs), { sent: 0, gone: 0, failed: 4 });
  assert.deepEqual(errors.mock.calls.map((call) => call.arguments.slice(1)), [[403, 'bad key'], ['ENOTFOUND', 'offline'], ['', ''], ['', '']]);
});

test('the real library accepts what we give it', async () => {
  const { generateVAPIDKeys } = await import('web-push');
  const keys = generateVAPIDKeys();
  const sender = createPushSender({ supabase: createFakeSupabase(), env: { VAPID_SUBJECT: 'https://example.com', VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey } });
  assert.equal(sender.publicKey, keys.publicKey);
  assert.deepEqual(await sender.send([]), { sent: 0, gone: 0, failed: 0 });
});

test('the default loader and environment are the real ones', async (t) => {
  t.mock.method(console, 'error', () => {});
  const sender = createPushSender({ supabase: createFakeSupabase() });
  assert.equal(sender.configured, Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY));
  // Bad keys make the library refuse before anything leaves this machine.
  const real = createPushSender({ supabase: createFakeSupabase(), env: VAPID_ENV });
  assert.equal((await real.send([{ row: row('https://fcm.googleapis.com/fcm/send/x', 'u1'), notification: note }])).failed, 1);
});
