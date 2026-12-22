const test = require('node:test');
const assert = require('node:assert/strict');
const { createRequireSession } = require('../lib/requireSession');
const { createRateLimiter } = require('../lib/rateLimiter');
const { signSession } = require('../lib/aiSecurity');

const env = { AI_SESSION_SECRET: 'require-session-test-secret-32-characters' };
const request = () => ({ get: () => `Bearer ${signSession({ sub: 'u1' }, env.AI_SESSION_SECRET)}` });
const usersAnswering = (reply) => {
  const query = { select: () => query, eq: () => query, maybeSingle: async () => reply };
  return { from: () => query };
};

async function check(supabase, { env: settings = env, req = request() } = {}) {
  const outcome = {};
  const res = { status: (status) => ({ json: ({ code }) => Object.assign(outcome, { status, code }) }) };
  await createRequireSession({ supabase, env: settings })(req, res, (error) => Object.assign(outcome, { passed: !error, error: error?.message }));
  return { ...outcome, user: req.aiUser };
}

test('a signed token lets the current account in', async () => {
  assert.deepEqual(await check(usersAnswering({ data: { ID: 'u1' }, error: null })), { passed: true, error: undefined, user: { ID: 'u1' } });
});

test('no token, a deleted account or an unreadable one all mean signing in again', async () => {
  const expected = { status: 401, code: 'session_required', user: undefined };
  assert.deepEqual(await check({}, { req: { get: () => undefined } }), expected);
  assert.deepEqual(await check(usersAnswering({ data: null, error: null })), expected);
  assert.deepEqual(await check(usersAnswering({ data: null, error: { message: 'down' } })), expected);
});

test('without a session secret nothing is let in', async () => {
  assert.deepEqual(await check({}, { env: {} }), { status: 503, code: 'ai_not_configured', user: undefined });
});

test('an unexpected fault goes to the error handler', async () => {
  const broken = { from: () => { throw new Error('boom'); } };
  assert.deepEqual(await check(broken), { passed: false, error: 'boom', user: undefined });
});

test('the rate limiter forgets old visitors', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const allow = createRateLimiter();
  for (let index = 0; index < 5001; index += 1) allow(`visitor-${index}`);
  t.mock.timers.tick(61 * 1000);
  assert.equal(allow('someone-new'), true);
  assert.equal(allow('visitor-1'), true);
});
