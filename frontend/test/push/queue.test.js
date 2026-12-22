import test from 'node:test';
import assert from 'node:assert/strict';
import { createPushQueue } from '../../server/push/queue.js';
import { createFakeSupabase } from './fakes.js';

const users = [{ ID: 'worker', Role: 'Staff', Department: 'IT', Permissions: {} }];
const queued = (ID) => ({ ID, Kind: 'briefing', RefID: `b${ID}`, Event: { op: 'INSERT', runningId: `BR-${ID}`, creatorId: 'c', actorId: 'c', assignees: ['worker'] } });

function setup({ sendResult = { sent: 1, gone: 0, failed: 0 }, rpc, wait = async () => {}, realWait = false } = {}) {
  const supabase = createFakeSupabase({
    tables: { Users: users, PushOutbox: [queued(1), queued(2)] },
    rpc: rpc || (async () => ({ data: supabase.tables.PushOutbox.map((row) => ({ ...row })), error: null })),
  });
  const calls = [];
  const sender = { sendToUsers: async (notifications) => { calls.push(notifications); return sendResult; } };
  return { supabase, calls, queue: createPushQueue({ supabase, sender, ...(realWait ? {} : { wait }) }) };
}

test('sent events leave the queue and are not sent twice', async () => {
  const { supabase, calls, queue } = setup();
  await queue.drain();
  assert.equal(calls[0].get('worker').length, 2);
  assert.deepEqual(supabase.tables.PushOutbox, []);
  await queue.drain();
  assert.equal(calls.length, 1);
});

test('events stay queued when no push service could be reached', async () => {
  const { supabase, calls, queue } = setup({ sendResult: { sent: 0, gone: 0, failed: 2 } });
  await queue.drain();
  assert.equal(supabase.tables.PushOutbox.length, 2);
  assert.equal(calls.length, 1);
});

test('a burst of changes is gathered into one round, a later change gets its own', async () => {
  let rounds = 0;
  const releases = [];
  const { queue } = setup({
    wait: () => new Promise((resolve) => { releases.push(resolve); }),
    rpc: async () => { rounds += 1; return { data: [], error: null }; },
  });
  const burst = [queue.drain(), queue.drain(), queue.drain()];
  assert.equal(releases.length, 1);
  releases[0]();
  await Promise.all(burst);
  assert.equal(rounds, 1);
  const later = queue.drain();
  releases[1]();
  await later;
  assert.equal(rounds, 2);
});

test('it really waits a moment by default', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let rounds = 0;
  const { queue } = setup({ realWait: true, rpc: async () => { rounds += 1; return { data: null, error: null }; } });
  const done = queue.drain();
  await Promise.resolve();
  assert.equal(rounds, 0);
  t.mock.timers.tick(2000);
  await done;
  assert.equal(rounds, 1);
});

test('a queue that never empties cannot run forever', async () => {
  const { calls, queue } = setup({ rpc: async () => ({ data: [queued(1)], error: null }) });
  await queue.drain();
  assert.equal(calls.length, 10);
});

test('a database failure is passed on, and the next call works again', async () => {
  let broken = true;
  const { queue } = setup({ rpc: async () => (broken ? { data: null, error: { message: 'no such function' } } : { data: [], error: null }) });
  await assert.rejects(queue.drain(), /no such function/);
  broken = false;
  await queue.drain();
  for (const table of ['Users', 'PushOutbox']) {
    const { supabase, queue: other } = setup();
    const { from } = supabase;
    supabase.from = (name) => {
      if (name !== table) return from(name);
      const down = { select: () => down, delete: () => down, in: () => down, then: (resolve) => resolve({ data: null, error: { message: `${table} down` } }) };
      return down;
    };
    await assert.rejects(other.drain(), new RegExp(`${table} down`));
  }
});

test('an empty user table sends nothing', async () => {
  const { supabase, calls, queue } = setup();
  const { from } = supabase;
  supabase.from = (name) => (name === 'Users' ? { select: async () => ({ data: null, error: null }) } : from(name));
  await queue.drain();
  assert.equal(calls[0].size, 0);
});
