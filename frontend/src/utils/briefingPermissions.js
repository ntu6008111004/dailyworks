function toIdList(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function isBriefingCreator(briefing, userId) {
  return Boolean(briefing) && String(briefing.CreatorID) === String(userId);
}

export function isBriefingAssignee(briefing, userId) {
  return toIdList(briefing?.Assignees).some((id) => String(id) === String(userId));
}

export function isRecipientOnly(briefing, userId) {
  // Recipient controls always win for a briefing in which the current user is
  // assigned. This also covers self-assigned creators and assigned admins/heads:
  // on the received-work side they may edit only their own delivery response.
  return Boolean(briefing) && isBriefingAssignee(briefing, userId);
}

export function canEditBriefingStatus({ briefing, userId, isAdmin }) {
  if (!briefing) return false;
  // Self-assigned work has no second party to protect: the same person briefed
  // it and delivers it, so they keep the status control that sends the work to
  // the head's queue. Every other recipient — admins and heads included — still
  // leaves the assigner's status alone.
  if (isBriefingCreator(briefing, userId)) return true;
  return !isRecipientOnly(briefing, userId) && Boolean(isAdmin);
}

// The service layer repeats the screen's rule before it writes a briefing row.
// It guards the assigner's record against the people they assigned it to, so a
// creator who briefed the work to themselves is never the one being guarded
// against — otherwise their own rule locks them out of their own briefing.
export function canWriteBriefingRecord({ briefing, userId }) {
  if (!briefing) return false;
  return isBriefingCreator(briefing, userId) || !isRecipientOnly(briefing, userId);
}

// Deleting follows the brief-ownership rule above: the creator — including one
// who assigned the work to themselves — or an admin/department head who is not
// themselves assigned to it.  api.js repeats this through canWriteBriefingRecord.
export function canDeleteBriefingRecord({ briefing, userId, isAdmin, isDepartmentHead }) {
  if (!briefing) return false;
  return canEditBriefingContent({ briefing, userId, isAdmin, isDepartmentHead });
}

// Work already in the head's queue, closed or cancelled cannot be "started"
// again; everything else a recipient may flip to กำลังทำ with one button.
const START_LOCKED_STATUSES = new Set(['ส่งตรวจ', 'เสร็จสิ้น', 'ยกเลิกงาน']);

export function canStartBriefingWork({ briefing, userId, status }) {
  if (!briefing || !isBriefingAssignee(briefing, userId)) return false;
  const current = String(status ?? briefing.Status ?? '');
  if (START_LOCKED_STATUSES.has(current)) return false;
  return current !== 'กำลังทำ';
}

export function canEditBriefingContent({ briefing, userId, isAdmin, isDepartmentHead }) {
  if (!briefing) return true;
  // Same rule as status and the write guard: a creator who briefed the work to
  // themselves is not a second party to protect the brief from, so they keep
  // its title, dates and points.  Without this they could never move their own
  // deadline.  Anyone else who is assigned — admins and heads included — still
  // edits only their delivery.
  if (isBriefingCreator(briefing, userId)) return true;
  return !isRecipientOnly(briefing, userId)
    && (Boolean(isAdmin) || Boolean(isDepartmentHead));
}

// A brief saved without an assignee waits in "ไม่มีผู้รับผิดชอบ" on the
// briefing page. Anyone may claim it there until someone does, or until it is
// closed or cancelled. claim_briefing() repeats this rule under a row lock.
const UNCLAIMABLE_STATUSES = new Set(['เสร็จสิ้น', 'ยกเลิกงาน']);

export function isUnclaimedBriefing(briefing) {
  if (!briefing) return false;
  if (UNCLAIMABLE_STATUSES.has(String(briefing.Status ?? '').trim())) return false;
  return toIdList(briefing.Assignees).length === 0;
}

// Who may open a briefing at all: admins, its creator, its assignees and the
// head of the creator's department. Unclaimed work is open to everyone.
export function canSeeBriefing({ briefing, user, creatorDepartment }) {
  if (!briefing) return false;
  if (user?.Role === 'Admin' || isUnclaimedBriefing(briefing)) return true;
  if (isBriefingCreator(briefing, user?.ID) || isBriefingAssignee(briefing, user?.ID)) return true;
  return user?.Role === 'Head' && creatorDepartment === user?.Department;
}

export function canClaimBriefing({ briefing, userId }) {
  return Boolean(userId) && isUnclaimedBriefing(briefing);
}
