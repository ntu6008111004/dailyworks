const test = require('node:test');
const assert = require('node:assert/strict');
const { buildNotifications, toIdList } = require('../lib/pushRules');

const page = { canViewBriefingPage: true };
const users = [
  { ID: 'admin', Role: 'Admin', Department: 'HQ', Permissions: {} },
  { ID: 'head', Role: 'Head', Department: 'IT', Permissions: page },
  { ID: 'other-head', Role: 'Head', Department: 'HR', Permissions: page },
  { ID: 'creator', Role: 'Staff', Department: 'IT', Permissions: page },
  { ID: 'worker', Role: 'Staff', Department: 'HR', Permissions: page },
  { ID: 'no-page', Role: 'Staff', Department: 'IT', Permissions: null },
];
let nextId = 0;
const briefing = (Event, RefID = 'b1') => ({
  ID: (nextId += 1),
  Kind: 'briefing',
  RefID,
  Event: {
    op: 'UPDATE', runningId: 'BR-1', creatorId: 'creator', status: 'กำลังทำ', oldStatus: 'กำลังทำ',
    assignees: ['worker'], oldAssignees: ['worker'], ...Event,
  },
});
// { recipient: 'title → url' } for a single event
const told = (event, people = users) => Object.fromEntries([...buildNotifications([event], people)]
  .map(([id, list]) => [id, `${list[0].title} → ${list[0].url}`]));
const status = (value, actorId) => briefing({ status: value, actorId });

test('a new assignment reaches the assignee and the department head, not its author', () => {
  assert.deepEqual(told(briefing({ op: 'INSERT', actorId: 'creator', status: 'รอดำเนินการ' })), {
    head: 'มีบรีฟใหม่ในแผนก → /briefing?open=b1',
    worker: 'มีบรีฟใหม่ถึงคุณ → /briefing?open=b1',
  });
});

test('a request for approval goes to the approver on the review page', () => {
  assert.deepEqual(told(status('ส่งตรวจ', 'creator')), {
    head: 'มีงานรออนุมัติ → /briefing/review?open=b1',
    worker: 'บรีฟงานมีการอัปเดต → /briefing?open=b1',
  });
});

test('a department without a head sends its approvals to the admins', () => {
  assert.equal(told(status('ส่งตรวจ', 'creator'), users.filter((user) => user.ID !== 'head')).admin, 'มีงานรออนุมัติ → /briefing/review?open=b1');
  const orphan = briefing({ creatorId: null, status: 'ส่งตรวจ', actorId: 'worker' });
  assert.deepEqual(Object.keys(told(orphan)), ['admin']);
});

test('approved, sent back, extra work and cancelled each say so to the people involved', () => {
  const title = (value) => {
    const result = told(status(value, 'head'));
    assert.deepEqual(Object.keys(result).sort(), ['creator', 'worker']);
    assert.equal(result.creator, result.worker);
    return result.creator.split(' → ')[0];
  };
  assert.equal(title('เสร็จสิ้น'), 'งานได้รับอนุมัติแล้ว');
  assert.equal(title('สั่งแก้ไข'), 'งานถูกส่งกลับให้แก้ไข');
  assert.equal(title('สั่งเพิ่มงาน'), 'มีงานเพิ่มในบรีฟ');
  assert.equal(title('ยกเลิกงาน'), 'บรีฟถูกยกเลิก');
});

test('delivered work asks the briefer to check it', () => {
  assert.equal(told(status('รอตรวจ', 'worker')).creator, 'มีงานส่งมาให้ตรวจ → /briefing?open=b1');
});

test('unclaimed work goes to everyone who can open the page, once', () => {
  const created = briefing({ op: 'INSERT', actorId: 'creator', assignees: [] });
  assert.deepEqual(Object.keys(told(created)).sort(), ['admin', 'head', 'other-head', 'worker']);
  assert.match(told(created).admin, /^มีงานรอคนรับ/);
  const later = briefing({ actorId: 'creator', assignees: [], oldAssignees: [], status: 'แก้ไข' });
  assert.deepEqual(Object.keys(told(later)), ['head']);
});

test('claiming tells the briefer; cancelled work without an assignee is not offered', () => {
  assert.match(told(briefing({ actorId: 'worker', oldAssignees: [] })).creator, /^มีคนรับงานแล้ว/);
  const cancelled = told(briefing({ actorId: 'creator', status: 'ยกเลิกงาน', assignees: [] }));
  assert.deepEqual(Object.keys(cancelled), ['head']);
});

test('edits reach the people doing the work, not the department head or outsiders', () => {
  const edited = (flags) => told(briefing({ actorId: 'admin', ...flags }));
  assert.deepEqual(Object.keys(edited({ edited: true })).sort(), ['creator', 'worker']);
  assert.match(edited({ edited: true }).worker, /^บรีฟมีการแก้ไข/);
  assert.match(edited({ dueChanged: true, edited: true }).worker, /^กำหนดส่งเปลี่ยน/);
  assert.match(edited({ faulted: true }).worker, /^มีบันทึกจากผู้ตรวจ/);
});

test('taking one person off a shared briefing bothers nobody', () => {
  assert.deepEqual(told(briefing({ actorId: 'admin', oldAssignees: ['worker', 'no-page'] })), {});
});

test('a work report goes to the head of the author’s department only', () => {
  const report = (Event) => ({ ID: 1, Kind: 'report', RefID: 'r-1', Event });
  assert.deepEqual(told(report({ creatorId: 'creator', department: 'IT', periodType: 'weekly' })), { head: 'มีสรุปงานใหม่ → /reports/r-1' });
  assert.deepEqual(told(report({ creatorId: 'head', department: 'IT', periodType: 'other' })), {});
  assert.deepEqual(Object.keys(told(report({ creatorId: null, department: '' }))), ['admin']);
});

test('several changes to one briefing become one notification with the latest status', () => {
  const [latest, ...rest] = buildNotifications([status('รอตรวจ', 'head'), status('เสร็จสิ้น', 'head')], users).get('worker');
  assert.equal(latest.title, 'งานได้รับอนุมัติแล้ว');
  assert.deepEqual(rest, []);
});

test('a bulk change becomes a single summary', () => {
  const events = Array.from({ length: 40 }, (_, index) => briefing({ actorId: 'admin', status: 'เสร็จสิ้น' }, `b${index}`));
  const list = buildNotifications(events, users).get('worker');
  assert.deepEqual(list.map((item) => item.tag), ['summary']);
  assert.match(list[0].body, /40 เรื่อง/);
});

test('nothing private reaches a lock screen, even if it slips into the queue', () => {
  const secret = { title: 'เงินเดือน 45,000', detail: '1-2345-67890-12-3', points: 99 };
  const kinds = [{ op: 'INSERT' }, { edited: true }, { faulted: true }, { status: 'เสร็จสิ้น' }, { status: 'ส่งตรวจ' }];
  for (const flags of kinds) {
    const all = JSON.stringify([...buildNotifications([briefing({ actorId: 'admin', ...flags, ...secret })], users).values()]);
    assert.ok(all.includes('BR-1'));
    assert.doesNotMatch(all, /45,000|67890|99/);
  }
});

test('incomplete rows do not break the batch', () => {
  assert.deepEqual(toIdList('["7", 8]'), ['7', '8']);
  assert.deepEqual(toIdList('not json'), []);
  assert.deepEqual(toIdList(null), []);
  const bare = { ID: 1, Kind: 'briefing', RefID: 'x', Event: { op: 'UPDATE' } };
  assert.deepEqual(Object.keys(told(bare)), []);
});
