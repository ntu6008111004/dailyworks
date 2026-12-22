// The whole path a change takes inside the backend: queue row → rules → worker
// → sender → the phone, with a fake push service at the end. The queue rows
// have the shape the database triggers write (20261222_web_push.sql).
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPushSender } = require('../lib/pushSender');
const { createPushWorker } = require('../lib/pushWorker');
const { VAPID_ENV, createFakeSupabase } = require('./pushFakes');

const page = { canViewBriefingPage: true };

function createSystem() {
  const phones = {};
  const row = (Endpoint, UserID) => ({ Endpoint, UserID, P256dh: 'p', Auth: 'a' });
  const supabase = createFakeSupabase({
    tables: {
      Users: [
        { ID: 'head', Role: 'Head', Department: 'IT', Permissions: page },
        { ID: 'staff', Role: 'Staff', Department: 'IT', Permissions: page },
        { ID: 'outsider', Role: 'Staff', Department: 'HR', Permissions: {} },
      ],
      PushSubscriptions: [row('head-phone', 'head'), row('staff-phone', 'staff'), row('staff-laptop', 'staff'), row('outsider-phone', 'outsider')],
      PushOutbox: [],
    },
    rpc: async () => ({ data: supabase.tables.PushOutbox.map((item) => ({ ...item })), error: null }),
  });
  const loadWebPush = async () => ({
    sendNotification: async ({ endpoint }, payload) => {
      if (phones[endpoint] === 'uninstalled') throw Object.assign(new Error('gone'), { statusCode: 410 });
      (phones[endpoint] ??= []).push(JSON.parse(payload).title);
    },
  });
  const worker = createPushWorker({ supabase, sender: createPushSender({ supabase, env: VAPID_ENV, loadWebPush }) });
  let id = 0;
  return {
    phones,
    supabase,
    change: async (Event) => {
      supabase.tables.PushOutbox.push({ ID: (id += 1), Kind: 'briefing', RefID: 'b1', Event: { op: 'UPDATE', runningId: 'BR-1', creatorId: 'staff', assignees: ['staff'], oldAssignees: ['staff'], ...Event } });
      await worker.tick();
    },
  };
}

test('submit → approver is told → approve → requester is told on every device, outsiders never', async () => {
  const { phones, change, supabase } = createSystem();
  await change({ actorId: 'staff', oldStatus: 'กำลังทำ', status: 'ส่งตรวจ' });
  assert.deepEqual(phones, { 'head-phone': ['มีงานรออนุมัติ'] });
  await change({ actorId: 'head', oldStatus: 'ส่งตรวจ', status: 'เสร็จสิ้น' });
  assert.deepEqual(phones, {
    'head-phone': ['มีงานรออนุมัติ'],
    'staff-phone': ['งานได้รับอนุมัติแล้ว'],
    'staff-laptop': ['งานได้รับอนุมัติแล้ว'],
  });
  assert.deepEqual(supabase.tables.PushOutbox, []);
});

test('open work is announced to the right group only', async () => {
  const { phones, change } = createSystem();
  await change({ op: 'INSERT', actorId: 'staff', status: 'รอดำเนินการ', assignees: [] });
  assert.deepEqual(phones, { 'head-phone': ['มีงานรอคนรับ'] });
});

test('an uninstalled phone is dropped and the other devices still get the news', async () => {
  const { phones, change, supabase } = createSystem();
  phones['staff-phone'] = 'uninstalled';
  await change({ actorId: 'head', oldStatus: 'ส่งตรวจ', status: 'สั่งแก้ไข' });
  assert.deepEqual(phones['staff-laptop'], ['งานถูกส่งกลับให้แก้ไข']);
  assert.equal(supabase.tables.PushSubscriptions.some((item) => item.Endpoint === 'staff-phone'), false);
});
