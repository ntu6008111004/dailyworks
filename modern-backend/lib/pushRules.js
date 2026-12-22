// Decides who hears about a change, and in what words.
//
// Briefings follow the rule the open web page already uses for its own
// notifications (frontend/src/hooks/useBriefingNotifications.js): the person
// who briefed the work, the people assigned to it and the head of the briefer's
// department. Work nobody took goes to everyone who can open the briefing page.
// Whoever made the change is never told about it.
//
// The text shows on lock screens, so it carries the briefing number and what
// happened, never titles, details or scores.

const CLOSED_STATUSES = new Set(['เสร็จสิ้น', 'ยกเลิกงาน']);
const WAITING_APPROVAL = 'ส่งตรวจ';
// More changes than this in one go (a bulk approval, a backlog after downtime)
// become a single "มี N เรื่อง" line instead of a phone that will not stop.
const MAX_SEPARATE_NOTIFICATIONS = 3;

const STATUS_MESSAGES = {
  'เสร็จสิ้น': ['งานได้รับอนุมัติแล้ว', 'ผ่านการตรวจและเสร็จสิ้นแล้ว'],
  'สั่งแก้ไข': ['งานถูกส่งกลับให้แก้ไข', 'มีรายการที่ต้องแก้ไข'],
  'รอแก้ไข': ['งานถูกส่งกลับให้แก้ไข', 'มีรายการที่ต้องแก้ไข'],
  'แก้ไข': ['งานถูกส่งกลับให้แก้ไข', 'มีรายการที่ต้องแก้ไข'],
  'สั่งเพิ่มงาน': ['มีงานเพิ่มในบรีฟ', 'มีงานเพิ่มจากผู้ตรวจ'],
  'ยกเลิกงาน': ['บรีฟถูกยกเลิก', 'ยกเลิกแล้ว ไม่ต้องทำต่อ'],
};
const PERIOD_LABELS = { weekly: 'ประจำสัปดาห์', monthly: 'ประจำเดือน' };

function toIdList(value) {
  let list = value;
  if (typeof list === 'string') {
    try { list = JSON.parse(list); } catch { return []; }
  }
  return Array.isArray(list) ? list.map(String) : [];
}

const isAdmin = user => user.Role === 'Admin';
const canOpenBriefingPage = user => isAdmin(user) || Boolean(user.Permissions?.canViewBriefingPage);

// The department's heads, or the admins when that department has no head, so a
// request for approval never goes nowhere.
function approversOf(department, users) {
  const heads = users.filter(user => user.Role === 'Head' && department && user.Department === department);
  return new Set((heads.length ? heads : users.filter(isAdmin)).map(user => String(user.ID)));
}

function readBriefingChange(row, users) {
  const event = row.Event;
  const isNew = event.op === 'INSERT';
  const assignees = toIdList(event.assignees);
  const before = isNew ? [] : toIdList(event.oldAssignees);
  const status = String(event.status || '');
  const creatorId = String(event.creatorId || '');
  const department = users.find(user => String(user.ID) === creatorId)?.Department || '';
  const unclaimed = assignees.length === 0 && !CLOSED_STATUSES.has(status);
  return {
    id: String(row.RefID),
    label: `บรีฟ #${event.runningId || ''}`,
    creatorId,
    department,
    approvers: approversOf(department, users),
    actorId: String(event.actorId || ''),
    status,
    isNew,
    statusChanged: isNew || status !== String(event.oldStatus || ''),
    assignees,
    added: assignees.filter(id => !before.includes(id)),
    becameUnclaimed: unclaimed && (isNew || before.length > 0),
    claimed: !isNew && before.length === 0 && assignees.length > 0,
    dueChanged: Boolean(event.dueChanged),
    edited: Boolean(event.edited),
    faulted: Boolean(event.faulted),
  };
}

// One change, one person, at most one notification: the first rule that fits,
// from "you have to do something" down to "for your information".
function briefingNotification(change, user) {
  const { id, label, status, assignees } = change;
  const userId = String(user.ID);
  if (userId === change.actorId) return null;

  const isCreator = userId === change.creatorId;
  const isAssignee = assignees.includes(userId);
  const isApprover = change.approvers.has(userId);
  const isHead = user.Role === 'Head' && change.department !== '' && user.Department === change.department;
  const say = (title, text, path = '/briefing') => ({
    title,
    body: `${label} ${text}`,
    url: `${path}?open=${encodeURIComponent(id)}`,
    tag: `briefing-${id}`,
  });

  if (change.statusChanged && status === WAITING_APPROVAL && isApprover) {
    return say('มีงานรออนุมัติ', 'ส่งเข้าตรวจแล้ว รอคุณอนุมัติ', '/briefing/review');
  }
  if (change.becameUnclaimed && canOpenBriefingPage(user)) {
    return say('มีงานรอคนรับ', 'ยังไม่มีผู้รับผิดชอบ กดรับได้ที่หน้าบรีฟ');
  }
  if (change.added.includes(userId)) return say('มีบรีฟใหม่ถึงคุณ', 'มอบหมายให้คุณแล้ว');
  if (!isCreator && !isAssignee && !isHead) return null;

  if (change.isNew) return say('มีบรีฟใหม่ในแผนก', 'ถูกสร้างแล้ว');
  if (change.statusChanged) {
    if (status === 'รอตรวจ' && isCreator) return say('มีงานส่งมาให้ตรวจ', 'ผู้รับงานส่งงานแล้ว');
    const [title, text] = STATUS_MESSAGES[status] || ['บรีฟงานมีการอัปเดต', `เปลี่ยนสถานะเป็น ${status}`];
    return say(title, text);
  }
  if (change.claimed) return say('มีคนรับงานแล้ว', 'มีผู้รับผิดชอบแล้ว');
  // The rest matters to the people doing the work, not to every department head.
  if (!isCreator && !isAssignee) return null;
  if (change.faulted) return say('มีบันทึกจากผู้ตรวจ', 'ผู้ตรวจบันทึกข้อผิดพลาด แตะเพื่อดูรายละเอียด');
  if (change.dueChanged) return say('กำหนดส่งเปลี่ยน', 'เปลี่ยนกำหนดส่งแล้ว');
  if (change.edited) return say('บรีฟมีการแก้ไข', 'แก้ไขรายละเอียดแล้ว');
  return null;
}

function reportNotification(row, user, users) {
  const event = row.Event;
  const userId = String(user.ID);
  if (userId === String(event.creatorId || '')) return null;
  if (!approversOf(event.department, users).has(userId)) return null;
  return {
    title: 'มีสรุปงานใหม่',
    body: `มีคนในแผนกส่งสรุปงาน${PERIOD_LABELS[event.periodType] || ''}แล้ว`,
    url: `/reports/${encodeURIComponent(row.RefID)}`,
    tag: `report-${row.RefID}`,
  };
}

// events: rows of "PushOutbox", oldest first. Returns Map<userId, notification[]>.
function buildNotifications(events, users) {
  const perUser = new Map(users.map(user => [String(user.ID), new Map()]));
  for (const row of events) {
    const change = row.Kind === 'briefing' ? readBriefingChange(row, users) : null;
    for (const user of users) {
      const notification = change ? briefingNotification(change, user) : reportNotification(row, user, users);
      // Keyed by tag: only the latest news about one briefing is worth showing.
      if (notification) perUser.get(String(user.ID)).set(notification.tag, notification);
    }
  }

  const result = new Map();
  for (const [userId, byTag] of perUser) {
    const list = [...byTag.values()];
    if (list.length === 0) continue;
    result.set(userId, list.length <= MAX_SEPARATE_NOTIFICATIONS ? list : [{
      title: 'มีการอัปเดตหลายเรื่อง',
      body: `มี ${list.length} เรื่องที่เปลี่ยนแปลง แตะเพื่อดูทั้งหมด`,
      url: '/briefing',
      tag: 'summary',
    }]);
  }
  return result;
}

module.exports = { MAX_SEPARATE_NOTIFICATIONS, buildNotifications, toIdList };
