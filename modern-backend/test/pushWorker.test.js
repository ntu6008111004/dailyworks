const test = require('node:test');
const assert = require('node:assert/strict');
const { createPushWorker } = require('../lib/pushWorker');
const { createFakeSupabase } = require('./pushFakes');

const users = [{ ID: 'worker', Role: 'Staff', Department: 'IT', Permissions: {} }];
const queued = (ID) => ({ ID, Kind: 'briefing', RefID: `b${ID}`, Event: { op: 'INSERT', runningId: `BR-${ID}`, creatorId: 'c', actorId: 'c', assignees: ['worker'] } });

function setup({ sendResult = { sent: 1, gone: 0, failed: 0 }, rpc, now } = {}) {
  const tables = { Users: users, PushOutbox: [queued(1), queued(2)] };
  const supabase = createFakeSupabase({
    tables,
    rpc: rpc || (async () => ({ data: supabase.tables.PushOutbox.map((row) => ({ ...row })), error: null })),
  });
  const calls = [];
  const sender = { sendToUsers: async (notifications) => { calls.push(notifications); return sendResult; } };
  return { supabase, calls, worker: createPushWorker({ supabase, sender, now }) };
}

test('sent events leave the queue and are not sent twice', async () => {
  const { supabase, calls, worker } = setup();
  await worker.tick();
  assert.equal(calls[0].get('worker').length, 2);
  assert.deepEqual(supabase.tables.PushOutbox, []);
  await worker.tick();
  assert.equal(calls.length, 1);
});

test('events stay queued when no push service could be reached', async () => {
  const { supabase, worker } = setup({ sendResult: { sent: 0, gone: 0, failed: 2 } });
  await worker.tick();
  assert.equal(supabase.tables.PushOutbox.length, 2);
});

test('a missing migration is reported once and retried a minute later', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'log', () => {});
  let clock = 0;
  let calls = 0;
  let broken = true;
  const { worker } = setup({
    now: () => clock,
    rpc: async () => { calls += 1; return broken ? { data: null, error: { message: 'no such function' } } : { data: [], error: null }; },
  });
  await worker.tick();
  await worker.tick();
  assert.equal(calls, 1);
  clock += 61 * 1000;
  await worker.tick();
  assert.equal(calls, 2);
  assert.equal(errors.mock.callCount(), 1);
  broken = false;
  clock += 61 * 1000;
  await worker.tick();
  assert.equal(calls, 3);
});

test('a failure while reading people or clearing the queue is reported, not thrown', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  for (const table of ['Users', 'PushOutbox']) {
    const { supabase, worker } = setup();
    const { from } = supabase;
    supabase.from = (name) => {
      if (name !== table) return from(name);
      const broken = { select: () => broken, delete: () => broken, in: () => broken, then: (resolve) => resolve({ data: null, error: { message: `${table} down` } }) };
      return broken;
    };
    assert.equal(await worker.tick(), null);
  }
  assert.deepEqual(errors.mock.calls.map((call) => call.arguments[1]), ['Users down', 'PushOutbox down']);
});

test('no answer from the queue counts as nothing to do', async () => {
  const { calls, worker } = setup({ rpc: async () => ({ data: null, error: null }) });
  assert.equal(await worker.tick(), null);
  assert.equal(calls.length, 0);
});

test('an empty user table sends nothing', async () => {
  const { supabase, calls, worker } = setup();
  const { from } = supabase;
  supabase.from = (name) => (name === 'Users' ? { select: async () => ({ data: null, error: null }) } : from(name));
  await worker.tick();
  assert.equal(calls[0].size, 0);
});

test('a slow batch is not started twice', async () => {
  let calls = 0;
  let release;
  const { worker } = setup({ rpc: () => { calls += 1; return new Promise((resolve) => { release = () => resolve({ data: [], error: null }); }); } });
  const first = worker.tick();
  await worker.tick();
  assert.equal(calls, 1);
  release();
  await first;
});

test('start and stop control the timer', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let calls = 0;
  const { worker } = setup({ rpc: async () => { calls += 1; return { data: [], error: null }; } });
  worker.start();
  worker.start();
  t.mock.timers.tick(5000);
  assert.equal(calls, 1);
  worker.stop();
  t.mock.timers.tick(20000);
  assert.equal(calls, 1);
});
