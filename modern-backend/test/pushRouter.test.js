const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createPushRouter } = require('../pushRouter');
const { createRequireSession } = require('../lib/requireSession');
const { createRateLimiter } = require('../lib/rateLimiter');
const { signSession } = require('../lib/aiSecurity');
const { createFakeSupabase } = require('./pushFakes');

const env = { AI_SESSION_SECRET: 'push-router-test-secret-with-32-characters' };
const tokenFor = (id) => signSession({ sub: id }, env.AI_SESSION_SECRET);
const subscription = (name) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
  keys: { p256dh: Buffer.alloc(65, 4).toString('base64url'), auth: Buffer.alloc(16, 1).toString('base64url') },
});

const DOWN = { data: null, error: { message: 'connection refused' } };
const downTable = {
  select: () => downTable, delete: () => downTable, eq: () => downTable,
  maybeSingle: async () => DOWN, upsert: async () => DOWN, then: (resolve) => resolve(DOWN),
};

async function withApi(run, { sendResult = { sent: 1, gone: 0, failed: 0 }, configured = true, breakTable = () => null } = {}) {
  const supabase = createFakeSupabase({ tables: { Users: [{ ID: 'u1' }, { ID: 'u2' }], PushSubscriptions: [] } });
  const { from } = supabase;
  supabase.from = (name) => breakTable(name) || from(name);
  const sent = [];
  const sender = { configured, publicKey: 'the-public-key', send: async (jobs) => { sent.push(...jobs); return sendResult; } };
  const app = express();
  app.use(express.json());
  app.use('/api/push', createPushRouter({ supabase, sender, env }));
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const post = async (path, body, user) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/push${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', ...(user ? { Authorization: `Bearer ${tokenFor(user)}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: await response.json() };
  };
  try {
    await run({ post, sent, devices: () => supabase.tables.PushSubscriptions.map((row) => [row.UserID, row.Endpoint.split('/').pop()]) });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('subscribing needs a signed session and stores the device under that user', async () => {
  await withApi(async ({ post, devices }) => {
    assert.equal((await post('/subscribe', { subscription: subscription('a') })).status, 401);
    assert.equal((await post('/subscribe', { subscription: subscription('a') }, 'deleted-user')).status, 401);
    assert.equal((await post('/subscribe', { subscription: subscription('a') }, 'u1')).status, 200);
    assert.equal((await post('/subscribe', { subscription: subscription('b') }, 'u1')).status, 200);
    assert.deepEqual(devices(), [['u1', 'a'], ['u1', 'b']]);
  });
});

test('a device moves to whoever signed in last instead of serving two people', async () => {
  await withApi(async ({ post, devices }) => {
    await post('/subscribe', { subscription: subscription('shared') }, 'u1');
    await post('/subscribe', { subscription: subscription('shared') }, 'u2');
    assert.deepEqual(devices(), [['u2', 'shared']]);
  });
});

test('signing out removes the device without needing a token', async () => {
  await withApi(async ({ post, devices }) => {
    await post('/subscribe', { subscription: subscription('a') }, 'u1');
    assert.equal((await post('/unsubscribe', {})).status, 400);
    assert.equal((await post('/unsubscribe', { endpoint: subscription('a').endpoint })).status, 200);
    assert.deepEqual(devices(), []);
  });
});

test('a subscription replaced by the browser keeps its owner', async () => {
  await withApi(async ({ post, devices }) => {
    await post('/subscribe', { subscription: subscription('old') }, 'u1');
    assert.equal((await post('/rotate', { oldEndpoint: 'https://unknown', subscription: subscription('x') })).status, 404);
    assert.equal((await post('/rotate', { oldEndpoint: subscription('old').endpoint, subscription: subscription('new') })).status, 200);
    assert.deepEqual(devices(), [['u1', 'new']]);
  });
});

test('invalid subscriptions are refused', async () => {
  await withApi(async ({ post, devices }) => {
    const local = { ...subscription('a'), endpoint: 'https://127.0.0.1/steal' };
    assert.equal((await post('/subscribe', { subscription: local }, 'u1')).status, 400);
    assert.equal((await post('/rotate', { oldEndpoint: 'x', subscription: local })).status, 400);
    assert.deepEqual(devices(), []);
  });
});

test('the test button only reaches a device of the signed-in user', async () => {
  await withApi(async ({ post, sent }) => {
    await post('/subscribe', { subscription: subscription('a'), device: 'iPhone' }, 'u1');
    assert.equal((await post('/test', { endpoint: subscription('a').endpoint })).status, 401);
    assert.equal((await post('/test', { endpoint: subscription('a').endpoint }, 'u2')).status, 403);
    assert.equal(sent.length, 0);
    assert.equal((await post('/test', { endpoint: subscription('a').endpoint }, 'u1')).status, 200);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].notification.tag, 'push-test');
  });
});

test('pressing test repeatedly is slowed down, and so is hammering the API', async () => {
  await withApi(async ({ post }) => {
    assert.equal((await post('/test', {}, 'u1')).status, 404);
    assert.equal((await post('/test', {}, 'u1')).status, 429);
  });
  await withApi(async ({ post }) => {
    const answers = await Promise.all(Array.from({ length: 15 }, () => post('/public-key')));
    assert.ok(answers.some((answer) => answer.status === 429));
  });
});

test('a database that is down gives 503, never a crash or a false sign-out', async (t) => {
  t.mock.method(console, 'error', () => {});
  await withApi(async ({ post }) => {
    assert.deepEqual([(await post('/subscribe', { subscription: subscription('a') }, 'u1')).status], [503]);
  }, { breakTable: () => downTable });
  await withApi(async ({ post }) => {
    const results = [
      await post('/subscribe', { subscription: subscription('a') }, 'u1'),
      await post('/unsubscribe', { endpoint: 'a' }),
      await post('/rotate', { oldEndpoint: 'a', subscription: subscription('b') }),
      await post('/test', { endpoint: 'a' }, 'u1'),
    ];
    assert.deepEqual(results.map((item) => [item.status, item.body.code]), Array(4).fill([503, 'database_unavailable']));
  }, { breakTable: (name) => (name === 'PushSubscriptions' ? downTable : null) });
});

test('an unexpected fault while checking the account goes to the error handler', async (t) => {
  t.mock.method(console, 'error', () => {});
  const requireSession = createRequireSession({ supabase: { from: () => { throw new Error('boom'); } }, env });
  let passed;
  await requireSession({ get: () => `Bearer ${tokenFor('u1')}` }, {}, (error) => { passed = error; });
  assert.equal(passed.message, 'boom');
});

test('without a session secret nobody can subscribe', async () => {
  const answers = [];
  const res = { status: (code) => { answers.push(code); return { json: (body) => answers.push(body.code) }; } };
  await createRequireSession({ supabase: {}, env: {} })({ get: () => '' }, res, () => {});
  assert.deepEqual(answers, [503, 'ai_not_configured']);
});

test('the AI routes keep answering 401 when the account cannot be read', async () => {
  const answers = [];
  const res = { status: (code) => { answers.push(code); return { json: () => {} }; } };
  await createRequireSession({ supabase: { from: () => downTable }, env })({ get: () => `Bearer ${tokenFor('u1')}` }, res, () => {});
  assert.deepEqual(answers, [401]);
});

test('the rate limiter forgets old visitors', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const allow = createRateLimiter();
  for (let index = 0; index < 5001; index += 1) allow(`visitor-${index}`);
  t.mock.timers.tick(61 * 1000);
  assert.equal(allow('someone-new'), true);
  assert.equal(allow('visitor-1'), true);
});

test('a re-registration from the same address keeps one row', async () => {
  await withApi(async ({ post, devices }) => {
    await post('/subscribe', { subscription: subscription('a') }, 'u1');
    assert.equal((await post('/rotate', { oldEndpoint: subscription('a').endpoint, subscription: subscription('a') })).status, 200);
    assert.deepEqual(devices(), [['u1', 'a']]);
  });
});

test('the push service being unreachable is reported as such', async () => {
  await withApi(async ({ post }) => {
    await post('/subscribe', { subscription: subscription('a') }, 'u1');
    assert.equal((await post('/test', { endpoint: subscription('a').endpoint }, 'u1')).status, 502);
  }, { sendResult: { sent: 0, gone: 0, failed: 1 } });
});

test('a dead device is reported as expired', async () => {
  await withApi(async ({ post }) => {
    await post('/subscribe', { subscription: subscription('a') }, 'u1');
    const result = await post('/test', { endpoint: subscription('a').endpoint }, 'u1');
    assert.deepEqual([result.status, result.body.code], [410, 'subscription_expired']);
  }, { sendResult: { sent: 0, gone: 1, failed: 0 } });
});

test('the public key is served, and everything is off without server keys', async () => {
  await withApi(async ({ post }) => {
    assert.equal((await post('/public-key')).body.data.publicKey, 'the-public-key');
  });
  await withApi(async ({ post }) => {
    assert.equal((await post('/public-key')).status, 503);
  }, { configured: false });
});
