import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canClaimBriefing,
  canDeleteBriefingRecord,
  canEditBriefingContent,
  canEditBriefingStatus,
  canStartBriefingWork,
  canWriteBriefingRecord,
  isBriefingAssignee,
  isRecipientOnly,
  isUnclaimedBriefing,
} from '../src/utils/briefingPermissions.js';
import { applyBriefingRealtimeChange, shouldShowBriefingNotification } from '../src/utils/briefingRealtime.js';
import { findMemberScore, formatBriefingPoints, getBonusLevelDetails, getBriefingAwardedPoints, getBriefingMemberScores, BRIEFING_POINT_CHOICES, getBriefingPointOptions, getBriefingPointsError, getMemberAwardDetails, getMemberBriefingAward, getScoreAdjustmentPreview, getUnscoredAssigneeIds, isBriefingEarnedByMember, isBriefingScoreLocked } from '../src/utils/briefingScore.js';
import { formatBangkokDateTime, formatBangkokTime, getLatestSubmission, summarizeBriefingDay } from '../src/utils/briefingDailySummary.js';
import { getBangkokMonthRange, getBriefingReviewParticipants, getLatePenaltyPoints, getNetTeamPoints, getOverdueDays, summarizePointLedger, toBangkokDateKey } from '../src/utils/briefingPointLedger.js';
import { normalizeExternalLink } from '../src/utils/externalLinks.js';
import { updateGateDecision } from '../src/utils/updateGate.js';
import { describeReviewAmount, getLatestReviewInstruction, MAX_REVIEW_COMMENT_IMAGES, requiresReviewComment, REVIEW_ACTION_LABELS, sanitizeReviewCommentImages, summarizeReviewNotes } from '../src/utils/briefingReviewNotes.js';
import { briefingSelectAt, BRIEFING_SELECT_LADDER, BRIEFING_SELECT_RETRY_MS, isMissingSchemaField, nextBriefingSelectIndex, readBriefingSelectIndex, rememberBriefingSelectIndex } from '../src/utils/briefingSchema.js';
import { describeReviewError, isOutdatedReviewFunction } from '../src/utils/briefingReviewErrors.js';
import { BRIEFING_SORT_OPTIONS, compareBriefingsByDueDate, compareBriefingsByDueDateLatest, compareBriefingsForReview, getBriefingComparator, isBriefingFinished, sortBriefingsByDueDate, sortBriefingsForReview } from '../src/utils/briefingOrder.js';
import { computeMemberScore, filterMemberLedger, isBriefingInMemberRange } from '../src/utils/briefingMemberScore.js';

test('recipient cannot alter the assigning brief, including a JSON-assignee record', () => {
  const briefing = { CreatorID: 'creator', Assignees: '["recipient", "other"]' };
  assert.equal(isBriefingAssignee(briefing, 'recipient'), true);
  assert.equal(isRecipientOnly(briefing, 'recipient'), true);
  assert.equal(canEditBriefingContent({ briefing, userId: 'recipient', isAdmin: true, isDepartmentHead: true }), false);
  assert.equal(canEditBriefingStatus({ briefing, userId: 'recipient', isAdmin: true }), false);
});

test('creator and non-recipient head retain their intended controls', () => {
  const briefing = { CreatorID: 'creator', Assignees: ['recipient'] };
  assert.equal(canEditBriefingContent({ briefing, userId: 'creator', isAdmin: false, isDepartmentHead: false }), true);
  assert.equal(canEditBriefingStatus({ briefing, userId: 'creator', isAdmin: false }), true);
  assert.equal(canEditBriefingContent({ briefing, userId: 'head', isAdmin: false, isDepartmentHead: true }), true);
  assert.equal(canEditBriefingStatus({ briefing, userId: 'head', isAdmin: false }), false);
  assert.equal(canEditBriefingContent({ briefing: null, userId: 'creator', isAdmin: false, isDepartmentHead: false }), true);
  assert.equal(canEditBriefingStatus({ briefing: null, userId: 'creator', isAdmin: false }), false);
});

test('a creator who assigned the work to themselves can still send it to review', () => {
  const selfAssigned = { CreatorID: 'same-user', Assignees: ['same-user'] };
  // They stay a recipient for the delivery half of the screen...
  assert.equal(isRecipientOnly(selfAssigned, 'same-user'), true);
  // ...and still own the brief itself, so they can move their own deadline.
  assert.equal(canEditBriefingContent({ briefing: selfAssigned, userId: 'same-user', isAdmin: false, isDepartmentHead: false }), true);
  assert.equal(canEditBriefingContent({ briefing: selfAssigned, userId: 'same-user', isAdmin: true, isDepartmentHead: true }), true);
  // A different person assigned to that brief is still locked out of it.
  const selfAssignedWithHelper = { CreatorID: 'same-user', Assignees: ['same-user', 'helper'] };
  assert.equal(canEditBriefingContent({ briefing: selfAssignedWithHelper, userId: 'helper', isAdmin: true, isDepartmentHead: true }), false);
  // ...but the status control is theirs, otherwise nobody could press ส่งตรวจ.
  assert.equal(canEditBriefingStatus({ briefing: selfAssigned, userId: 'same-user', isAdmin: false }), true);
  assert.equal(canEditBriefingStatus({ briefing: selfAssigned, userId: 'same-user', isAdmin: true }), true);

  // An assigned admin or head is still not the creator, so somebody else's
  // brief keeps its status locked to the person who wrote it.
  const otherBrief = { CreatorID: 'creator', Assignees: ['assigned-admin'] };
  assert.equal(canEditBriefingStatus({ briefing: otherBrief, userId: 'assigned-admin', isAdmin: true }), false);
});

test('a creator who assigned the work to themselves can delete their own brief', () => {
  const selfAssigned = { CreatorID: 'same-user', Assignees: ['same-user', 'helper'] };
  assert.equal(canDeleteBriefingRecord({ briefing: selfAssigned, userId: 'same-user', isAdmin: false, isDepartmentHead: false }), true);
  // The helper on that brief — even an admin or head — cannot delete it.
  assert.equal(canDeleteBriefingRecord({ briefing: selfAssigned, userId: 'helper', isAdmin: true, isDepartmentHead: true }), false);
  // Unassigned admins and department heads keep their delete control.
  assert.equal(canDeleteBriefingRecord({ briefing: selfAssigned, userId: 'admin', isAdmin: true, isDepartmentHead: false }), true);
  assert.equal(canDeleteBriefingRecord({ briefing: selfAssigned, userId: 'head', isAdmin: false, isDepartmentHead: true }), true);
  assert.equal(canDeleteBriefingRecord({ briefing: selfAssigned, userId: 'stranger', isAdmin: false, isDepartmentHead: false }), false);
  assert.equal(canDeleteBriefingRecord({ briefing: null, userId: 'same-user', isAdmin: true, isDepartmentHead: true }), false);
});

test('the service-layer write guard follows the same self-assigned rule as the screen', () => {
  // The screen let the self-assigned creator press ส่งตรวจ, then the write guard
  // in api.js rejected the very same click. Both sides read one rule now.
  const selfAssigned = { CreatorID: 'same-user', Assignees: '["same-user"]' };
  assert.equal(canWriteBriefingRecord({ briefing: selfAssigned, userId: 'same-user' }), true);

  const assignedOut = { CreatorID: 'creator', Assignees: ['recipient'] };
  assert.equal(canWriteBriefingRecord({ briefing: assignedOut, userId: 'creator' }), true);
  assert.equal(canWriteBriefingRecord({ briefing: assignedOut, userId: 'recipient' }), false);
  assert.equal(canWriteBriefingRecord({ briefing: assignedOut, userId: 'head' }), true);
  assert.equal(canWriteBriefingRecord({ briefing: null, userId: 'creator' }), false);
});

test('realtime changes patch every open tab, while own changes suppress only notifications', () => {
  const initial = [{ ID: 'brief-1', Status: 'ดำเนินการ', Title: 'เดิม' }];
  const updated = applyBriefingRealtimeChange(initial, {
    eventType: 'UPDATE',
    briefing: { ID: 'brief-1', Status: 'ส่งตรวจ', UpdatedAt: '2026-08-20T10:00:00Z' },
  });
  assert.equal(updated[0].Status, 'ส่งตรวจ');
  assert.equal(updated[0].Title, 'เดิม');
  assert.deepEqual(applyBriefingRealtimeChange(updated, { eventType: 'DELETE', briefing: { ID: 'brief-1' } }), []);
  assert.equal(shouldShowBriefingNotification({ lastUpdatedBy: 'same-user', userId: 'same-user' }), false);
  assert.equal(shouldShowBriefingNotification({ lastUpdatedBy: 'creator', userId: 'recipient' }), true);
});

test('score adjustment calculates only the difference from the already-awarded amount', () => {
  const completed = { Points: 4, FinalPoints: 4, BonusPoints: 0, ScoreAdjustment: 0 };
  const first = getScoreAdjustmentPreview(completed, 5);
  assert.deepEqual(first, { currentPoints: 4, targetPoints: 5, delta: 1, scoreAdjustment: 1 });
  const afterFirst = { ...completed, ScoreAdjustment: first.scoreAdjustment };
  assert.equal(getBriefingAwardedPoints(afterFirst), 5);
  const repeated = getScoreAdjustmentPreview(afterFirst, 5);
  assert.deepEqual(repeated, { currentPoints: 5, targetPoints: 5, delta: 0, scoreAdjustment: 1 });
  assert.equal(getBriefingAwardedPoints({ Points: 6, DeductedPoints: 2, BonusPoints: 2, ScoreAdjustment: -1 }), 5);
});

test('special score levels use the remaining score and preserve half points', () => {
  assert.deepEqual(getBonusLevelDetails('standard', 5), {
    value: 'standard', label: 'มาตรฐาน ×1', multiplier: 1, flatBonus: 0,
    basePoints: 5, bonusPoints: 0, totalPoints: 5,
  });
  assert.equal(getBonusLevelDetails('good', 5).bonusPoints, 2.5);
  assert.equal(getBonusLevelDetails('good', 5).totalPoints, 7.5);
  assert.equal(getBonusLevelDetails('excellent', 4).totalPoints, 8);
  assert.equal(getBonusLevelDetails('viral', 4).bonusPoints, 30);
  assert.equal(getBonusLevelDetails('viral', 4).totalPoints, 34);
  assert.equal(getBriefingAwardedPoints({ FinalPoints: 5, BonusPoints: 2.5 }), 7.5);
  assert.equal(formatBriefingPoints(7.5), '7.5');
});

test('mandatory update gate remembers an acknowledged release on this device', () => {
  assert.equal(updateGateDecision({ currentVersion: 200, serverVersion: 200 }), 'none');
  assert.equal(updateGateDecision({ currentVersion: 200, serverVersion: 201 }), 'prompt');
  assert.equal(updateGateDecision({ currentVersion: 200, serverVersion: 201, attemptedVersion: 201 }), 'acknowledged');
  assert.equal(updateGateDecision({ currentVersion: 200, serverVersion: 202, attemptedVersion: 201 }), 'prompt');
  assert.equal(updateGateDecision({ currentVersion: 200, serverVersion: 150 }), 'prompt');
  assert.equal(updateGateDecision({ currentVersion: 200, serverVersion: 0 }), 'none');
});

test('reference links open only safe external web URLs', () => {
  assert.equal(normalizeExternalLink('https://docs.google.com/document/d/123'), 'https://docs.google.com/document/d/123');
  assert.equal(normalizeExternalLink('docs.google.com/document/d/123'), 'https://docs.google.com/document/d/123');
  assert.equal(normalizeExternalLink(' javascript:alert(1) '), '');
  assert.equal(normalizeExternalLink('ftp://example.com/file'), '');
  assert.equal(normalizeExternalLink('not a valid link'), '');
  assert.equal(normalizeExternalLink(''), '');
});

test('lateness penalties use capped tiers and monthly deductions never make net points negative', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 6, 7, 99].map(getLatePenaltyPoints), [0, 1, 4, 4, 8, 8, 8, 8]);
  const ledger = [
    { EntryType: 'LATE_PENALTY', Points: 8 },
    { EntryType: 'LATE_REFUND', Points: 4 },
    { EntryType: 'ERROR_PENALTY', Points: 5 },
    { EntryType: 'SEVERE_ERROR_PENALTY', Points: 50 },
  ];
  assert.deepEqual(summarizePointLedger(ledger), {
    latePenalty: 8,
    errorPenalty: 5,
    severePenalty: 50,
    refunded: 4,
    deducted: 63,
    netDeduction: 59,
  });
  assert.equal(getNetTeamPoints(100, ledger), 41);
  assert.equal(getNetTeamPoints(10, ledger), 0);
});

test('monthly ledger dates are grouped by Bangkok date instead of UTC date', () => {
  assert.equal(toBangkokDateKey('2026-08-20T18:30:00.000Z'), '2026-08-21');
  assert.equal(toBangkokDateKey('invalid-date'), '');
});

test('monthly error deductions can target both creator and assignees without duplicates', () => {
  const users = [
    { ID: 'creator', Name: 'Creator' },
    { ID: 'recipient', Name: 'Recipient' },
  ];
  assert.deepEqual(
    getBriefingReviewParticipants({ CreatorID: 'creator', Assignees: '["creator","recipient"]' }, users),
    [
      { id: 'creator', person: users[0], roleLabel: 'ผู้บรีฟงาน' },
      { id: 'recipient', person: users[1], roleLabel: 'ผู้รับงาน' },
    ],
  );
});

test('a head instruction reaches the briefing page with its mandatory note', () => {
  const users = [{ ID: 'head-1', Name: 'หัวหน้ากราฟิก' }];
  const history = [
    { ID: 1, Action: 'NEEDS_REVISION', Comment: 'แก้สีโลโก้', PointsDeducted: 1, ReviewerID: 'head-1', CreatedAt: '2026-08-19T03:00:00.000Z' },
    { ID: 2, Action: 'EXTRA_WORK', Comment: 'ทำแบนเนอร์เพิ่ม 2 ชิ้น', ExtraPoints: 3, ReviewerID: 'head-1', CreatedAt: '2026-08-20T03:00:00.000Z' },
    { ID: 3, Action: 'DEADLINE_EXTENDED', Comment: 'รอไฟล์ลูกค้า', ExtensionDays: 2, NewDueDate: '2026-08-24', ReviewerID: 'head-1', CreatedAt: '2026-08-20T02:00:00.000Z' },
    { ID: 4, Action: 'BONUS_UPDATED', Comment: '', BonusLevel: 'good', ReviewerID: 'head-1', CreatedAt: '2026-08-20T04:00:00.000Z' },
  ];

  const notes = summarizeReviewNotes(history, users);
  assert.deepEqual(notes.map((note) => note.action), ['EXTRA_WORK', 'DEADLINE_EXTENDED', 'NEEDS_REVISION']);
  assert.equal(notes[0].label, 'สั่งงานเพิ่ม');
  assert.equal(notes[0].amount, 'เพิ่มคะแนนงาน +3');
  assert.equal(notes[0].comment, 'ทำแบนเนอร์เพิ่ม 2 ชิ้น');
  assert.equal(notes[0].reviewer, 'หัวหน้ากราฟิก');
  assert.equal(notes[1].amount, 'ขยาย 2 วัน ถึง 2026-08-24');
  assert.equal(notes[2].amount, 'หักคะแนนงาน 1');
  assert.equal(getLatestReviewInstruction(history, users).action, 'EXTRA_WORK');
  assert.equal(getLatestReviewInstruction([]), null);
  assert.equal(describeReviewAmount({ Action: 'APPROVED' }), '');
  assert.equal(summarizeReviewNotes(null)[0], undefined);
  assert.equal(summarizeReviewNotes([{ ID: 9, Action: 'REJECTED', ReviewerID: 'ghost' }])[0].reviewer, 'หัวหน้าแผนก');
  assert.equal(REVIEW_ACTION_LABELS.SEVERE_ERROR, 'ความผิดพลาดร้ายแรง');
});

test('a review note carries at most six Storage images and never base64', () => {
  assert.equal(MAX_REVIEW_COMMENT_IMAGES, 6);
  const images = sanitizeReviewCommentImages([
    'https://cdn.example.com/a.webp',
    '  https://cdn.example.com/b.webp  ',
    'https://cdn.example.com/a.webp',
    'data:image/png;base64,AAAA',
    'javascript:alert(1)',
    '',
    null,
    42,
    `https://cdn.example.com/${'x'.repeat(1000)}.webp`,
  ]);
  assert.deepEqual(images, ['https://cdn.example.com/a.webp', 'https://cdn.example.com/b.webp']);
  assert.equal(sanitizeReviewCommentImages(null).length, 0);
  assert.equal(sanitizeReviewCommentImages('not-an-array').length, 0);

  const seven = Array.from({ length: 7 }, (_, index) => `https://cdn.example.com/${index}.webp`);
  assert.equal(sanitizeReviewCommentImages(seven).length, MAX_REVIEW_COMMENT_IMAGES);
});

test('review instructions surface the attached pictures of the mistake', () => {
  const users = [{ ID: 'head-1', Name: 'หัวหน้าแผนก' }];
  const notes = summarizeReviewNotes([
    {
      ID: 1,
      Action: 'NEEDS_REVISION',
      Comment: 'แก้คำผิดบรรทัดแรก',
      CommentImages: ['https://cdn.example.com/wrong-1.webp', 'https://cdn.example.com/wrong-2.webp'],
      ReviewerID: 'head-1',
      CreatedAt: '2026-08-29T02:00:00.000Z',
    },
    // Stored as a JSON string by older PostgREST responses.
    {
      ID: 2,
      Action: 'REJECTED',
      Comment: 'โลโก้ผิด',
      CommentImages: '["https://cdn.example.com/logo.webp"]',
      ReviewerID: 'head-1',
      CreatedAt: '2026-08-29T01:00:00.000Z',
    },
    { ID: 3, Action: 'EXTRA_WORK', Comment: 'เพิ่มงาน', ReviewerID: 'head-1', CreatedAt: '2026-08-29T00:00:00.000Z' },
  ], users);

  assert.deepEqual(notes[0].images, ['https://cdn.example.com/wrong-1.webp', 'https://cdn.example.com/wrong-2.webp']);
  assert.deepEqual(notes[1].images, ['https://cdn.example.com/logo.webp']);
  assert.deepEqual(notes[2].images, []);
});

test('every corrective review action forces a note, approval stays optional', () => {
  ['needs_revision', 'rejected', 'severe_error', 'extra_work', 'extend_deadline'].forEach((action) => {
    assert.equal(requiresReviewComment(action), true, action);
  });
  assert.equal(requiresReviewComment('approved'), false);
  assert.equal(requiresReviewComment('bonus'), false);
  assert.equal(requiresReviewComment(null), false);
});

test('the briefing select degrades newest column first and remembers the working level', () => {
  assert.match(briefingSelectAt(0), /ScoreAdjustment/);
  assert.match(briefingSelectAt(1), /BonusLevel/);
  assert.doesNotMatch(briefingSelectAt(1), /ScoreAdjustment/);
  assert.doesNotMatch(briefingSelectAt(2), /BonusLevel/);
  assert.doesNotMatch(briefingSelectAt(3), /LatePenaltyEnabled/);
  assert.equal(briefingSelectAt(99), BRIEFING_SELECT_LADDER.at(-1));
  assert.equal(nextBriefingSelectIndex(0), 1);
  assert.equal(nextBriefingSelectIndex(BRIEFING_SELECT_LADDER.length - 1), -1);

  assert.equal(isMissingSchemaField({ code: '42703', message: 'column Briefings.ScoreAdjustment does not exist' }), true);
  assert.equal(isMissingSchemaField({ message: 'Could not find BonusLevel in the schema cache' }), true);
  assert.equal(isMissingSchemaField({ code: '401', message: 'JWT expired' }), false);
  assert.equal(isMissingSchemaField(null), false);

  const store = new Map();
  const storage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
  assert.equal(readBriefingSelectIndex(storage), 0);
  rememberBriefingSelectIndex(1, storage);
  assert.equal(readBriefingSelectIndex(storage), 1);
  rememberBriefingSelectIndex(0, storage);
  assert.equal(readBriefingSelectIndex(storage), 1, 'level 0 is the default, never worth storing');

  // A narrowed level expires: after the retry window the full select is probed
  // again, so a finished migration stops hiding new columns from the lists.
  rememberBriefingSelectIndex(2, storage, 1_000);
  assert.equal(readBriefingSelectIndex(storage, 2_000), 2);
  assert.equal(readBriefingSelectIndex(storage, 1_000 + BRIEFING_SELECT_RETRY_MS + 1), 0);

  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(readBriefingSelectIndex(blocked), 0);
  rememberBriefingSelectIndex(2, blocked);
  assert.equal(readBriefingSelectIndex(undefined), 0);
});

test('a review rejected by the database is explained in Thai instead of a bare 400', () => {
  assert.equal(
    describeReviewError({ code: 'P0001', message: 'A selected user is not a participant in this briefing' }),
    'มีผู้ที่เลือกไว้ไม่ได้เกี่ยวข้องกับงานนี้ กรุณาเลือกเฉพาะผู้บรีฟงานหรือผู้รับงาน',
  );
  assert.equal(
    describeReviewError({ code: 'P0001', message: 'A comment is required for this review action' }),
    'กรุณาระบุหมายเหตุหรือเหตุผลก่อนส่งคำสั่งนี้',
  );
  assert.match(
    describeReviewError({ code: 'PGRST202', message: 'Could not find the function public.review_briefing(p_target_user_ids)' }),
    /migration .*20261006_briefing_member_scores\.sql/,
  );
  assert.equal(isOutdatedReviewFunction({ message: 'function public.review_briefing does not exist' }), true);
  assert.equal(isOutdatedReviewFunction({ code: 'P0001', message: 'Briefing not found' }), false);
  assert.equal(isOutdatedReviewFunction(null), false);
  assert.equal(describeReviewError({ message: 'network unreachable' }), 'network unreachable');
  assert.equal(describeReviewError(null), 'ตรวจงานไม่สำเร็จ');
  assert.equal(describeReviewError({}), 'ตรวจงานไม่สำเร็จ');
});

test('the briefing queue is ordered by deadline, undated work last', () => {
  const ordered = sortBriefingsByDueDate([
    { ID: 'later', DueDate: '2026-09-01', CreatedAt: '2026-08-01T00:00:00.000Z' },
    { ID: 'undated', DueDate: '', CreatedAt: '2026-08-19T00:00:00.000Z' },
    { ID: 'due-soon-old', DueDate: '2026-08-21', CreatedAt: '2026-08-02T00:00:00.000Z' },
    { ID: 'due-soon-new', DueDate: '2026-08-21', CreatedAt: '2026-08-18T00:00:00.000Z' },
    { ID: 'start-only', StartDate: '2026-08-20', CreatedAt: '2026-08-03T00:00:00.000Z' },
    { ID: 'broken-date', DueDate: 'unknown', CreatedAt: '2026-08-04T00:00:00.000Z' },
  ]);
  assert.deepEqual(ordered.map((item) => item.ID), ['start-only', 'due-soon-new', 'due-soon-old', 'later', 'undated', 'broken-date']);
  assert.equal(compareBriefingsByDueDate({ DueDate: '2026-08-21' }, { DueDate: '2026-08-21' }), 0);
  assert.deepEqual(sortBriefingsByDueDate(), []);
  assert.deepEqual(sortBriefingsByDueDate(null), []);
});

test('a briefing score is paid per person, not divided between briefer and recipients', () => {
  // 5 points, approved, nothing deducted: everyone involved earns the same 5.
  const approved = { Status: 'เสร็จสิ้น', Points: 5, DeductedPoints: 0, FinalPoints: 5, BonusPoints: 0 };
  const briefer = { isCreator: true, isAssignee: false, memberStatus: 'เสร็จสิ้น' };
  const firstRecipient = { isCreator: false, isAssignee: true, memberStatus: 'เสร็จสิ้น' };
  const secondRecipient = { isCreator: false, isAssignee: true, memberStatus: 'เสร็จสิ้น' };
  assert.equal(getMemberBriefingAward(approved, briefer), 5);
  assert.equal(getMemberBriefingAward(approved, firstRecipient), 5);
  assert.equal(getMemberBriefingAward(approved, secondRecipient), 5);

  // Someone who briefed the work and also received it is still paid once.
  assert.equal(getMemberBriefingAward(approved, { isCreator: true, isAssignee: true, memberStatus: 'เสร็จสิ้น' }), 5);

  // A Task deduction lowers every share by the same amount, never one side only.
  const corrected = { Status: 'เสร็จสิ้น', Points: 5, DeductedPoints: 1, FinalPoints: 4, BonusPoints: 0 };
  assert.equal(getMemberBriefingAward(corrected, briefer), 4);
  assert.equal(getMemberBriefingAward(corrected, firstRecipient), 4);

  // Extra work raises the shared Task score, so both sides gain it together.
  const withExtraWork = { Status: 'เสร็จสิ้น', Points: 8, DeductedPoints: 0, FinalPoints: 8, BonusPoints: 4 };
  assert.equal(getMemberBriefingAward(withExtraWork, briefer), 12);
  assert.equal(getMemberBriefingAward(withExtraWork, firstRecipient), 12);

  // Nothing is earned before approval, and an outsider never earns anything.
  const waiting = { Status: 'ส่งตรวจ', Points: 5, DeductedPoints: 0, BonusPoints: 0 };
  assert.equal(getMemberBriefingAward(waiting, briefer), 0);
  assert.equal(isBriefingEarnedByMember(waiting, briefer), false);
  assert.equal(isBriefingEarnedByMember(waiting, { isCreator: false, isAssignee: true, memberStatus: 'เสร็จสิ้น' }), true);
  assert.equal(isBriefingEarnedByMember(approved, { isCreator: false, isAssignee: false }), false);
  assert.equal(isBriefingEarnedByMember(approved), false);
  assert.equal(getMemberBriefingAward(approved, { isCreator: false, isAssignee: false }), 0);
});

test('the briefing and team views pin their date filter to the Bangkok month', () => {
  // 18:30 UTC is already the 21st in Bangkok, so the range is that month.
  assert.deepEqual(getBangkokMonthRange('2026-08-20T18:30:00.000Z'), { start: '2026-08-01', end: '2026-08-31' });
  assert.deepEqual(getBangkokMonthRange('2024-02-05T00:00:00.000Z'), { start: '2024-02-01', end: '2024-02-29' });
  assert.deepEqual(getBangkokMonthRange('2026-12-31T17:30:00.000Z'), { start: '2027-01-01', end: '2027-01-31' });
  assert.deepEqual(getBangkokMonthRange('invalid'), { start: '', end: '' });
});

test('a briefing cannot be saved by its creator without a positive score', () => {
  assert.notEqual(getBriefingPointsError(0), '');
  assert.notEqual(getBriefingPointsError(''), '');
  assert.notEqual(getBriefingPointsError(-3), '');
  assert.notEqual(getBriefingPointsError('abc'), '');
  assert.notEqual(getBriefingPointsError(null), '');
  assert.equal(getBriefingPointsError(0.5), '');
  assert.equal(getBriefingPointsError(5), '');
  assert.equal(getBriefingPointsError('8'), '');
});

test('unfinished briefings outrank closed work regardless of deadline', () => {
  const ordered = sortBriefingsByDueDate([
    { ID: 'done-early', Status: 'เสร็จสิ้น', DueDate: '2026-08-01', CreatedAt: '2026-08-01T00:00:00.000Z' },
    { ID: 'active-late', Status: 'ดำเนินการ', DueDate: '2026-09-15', CreatedAt: '2026-08-02T00:00:00.000Z' },
    { ID: 'cancelled', Status: 'ยกเลิกงาน', DueDate: '2026-08-02', CreatedAt: '2026-08-03T00:00:00.000Z' },
    { ID: 'waiting-review', Status: 'ส่งตรวจ', DueDate: '2026-08-25', CreatedAt: '2026-08-04T00:00:00.000Z' },
  ]);
  assert.deepEqual(ordered.map((item) => item.ID), ['waiting-review', 'active-late', 'done-early', 'cancelled']);
  assert.equal(isBriefingFinished({ Status: 'เสร็จสิ้น' }), true);
  assert.equal(isBriefingFinished({ Status: 'เสร็จ' }), true);
  assert.equal(isBriefingFinished({ Status: 'รอตรวจ' }), false);
  assert.equal(isBriefingFinished(null), false);
});

test('the dashboard and team overview share one member score rulebook', () => {
  const briefings = [
    // Approved 5-point briefing completed this month: briefer and recipient both earn 5.
    { ID: 'b1', Status: 'เสร็จสิ้น', CreatorID: 'boss', Assignees: ['worker'], Points: 5, FinalPoints: 5, BonusPoints: 0, CompletedAt: '2026-08-10T04:00:00.000Z' },
    // Waiting review: nobody is paid yet.
    { ID: 'b2', Status: 'ส่งตรวจ', CreatorID: 'boss', Assignees: ['worker'], Points: 3, StartDate: '2026-08-05' },
    // Completed outside the range: excluded.
    { ID: 'b3', Status: 'เสร็จสิ้น', CreatorID: 'boss', Assignees: ['worker'], Points: 9, FinalPoints: 9, BonusPoints: 0, CompletedAt: '2026-07-20T04:00:00.000Z' },
  ];
  const ledger = [
    { UserID: 'worker', EntryType: 'LATE_PENALTY', Points: 4, CreatedAt: '2026-08-11T04:00:00.000Z' },
    { UserID: 'worker', EntryType: 'LATE_REFUND', Points: 3, CreatedAt: '2026-08-12T04:00:00.000Z' },
    { UserID: 'worker', EntryType: 'ERROR_PENALTY', Points: 5, CreatedAt: '2026-07-01T04:00:00.000Z' },
    { UserID: 'boss', EntryType: 'SEVERE_ERROR_PENALTY', Points: 50, CreatedAt: '2026-08-13T04:00:00.000Z' },
  ];
  const range = { startDate: '2026-08-01', endDate: '2026-08-31' };

  const worker = computeMemberScore({ briefings, responses: [], ledger, memberId: 'worker', ...range });
  assert.equal(worker.totalPoints, 5);
  assert.equal(worker.deductionSummary.netDeduction, 1, 'July penalty stays out of the August window');
  assert.equal(worker.netPoints, 4);
  assert.equal(worker.ledgerEntries.length, 2);

  const boss = computeMemberScore({ briefings, responses: [], ledger, memberId: 'boss', ...range });
  assert.equal(boss.totalPoints, 5, 'the briefer earns the same 5, not a split share');
  assert.equal(boss.netPoints, 0, 'net points never go below zero');

  const outsider = computeMemberScore({ briefings, responses: [], ledger, memberId: 'ghost', ...range });
  assert.deepEqual([outsider.totalPoints, outsider.netPoints], [0, 0]);

  // A recipient whose own delivery is complete earns before the whole briefing closes.
  const partial = computeMemberScore({
    briefings: [{ ID: 'b4', Status: 'รอตรวจ', CreatorID: 'boss', Assignees: ['worker'], Points: 2, StartDate: '2026-08-06' }],
    responses: [{ BriefingID: 'b4', UserID: 'worker', Status: 'เสร็จสิ้น' }],
    ledger: [],
    memberId: 'worker', ...range,
  });
  assert.equal(partial.totalPoints, 2);

  assert.equal(isBriefingInMemberRange({ Status: 'ดำเนินการ', StartDate: '2026-08-05' }, '2026-08-01', '2026-08-31'), true);
  assert.equal(isBriefingInMemberRange({ Status: 'เสร็จสิ้น', CompletedAt: '2026-07-20T04:00:00.000Z' }, '2026-08-01', '2026-08-31'), false);
  assert.equal(isBriefingInMemberRange({ Status: 'ดำเนินการ' }, '2026-08-01', '2026-08-31'), true, 'undated work stays visible');
  assert.equal(filterMemberLedger(null, 'worker', '', '').length, 0);
});

test('the briefing score dropdown offers 1/4/8 and keeps a legacy value editable', () => {
  assert.deepEqual(BRIEFING_POINT_CHOICES, [1, 4, 8]);
  assert.deepEqual(getBriefingPointOptions(0).map((option) => option.value), ['1', '4', '8']);
  assert.deepEqual(getBriefingPointOptions(4).map((option) => option.value), ['1', '4', '8'], 'a rate-card value adds no duplicate');
  // A legacy or extra-work total outside the rate card stays selectable, so
  // editing an old briefing never silently rewrites its score.
  assert.deepEqual(getBriefingPointOptions(7).map((option) => option.value), ['7', '1', '4', '8']);
  assert.match(getBriefingPointOptions(7)[0].label, /ค่าเดิม/);
  assert.deepEqual(getBriefingPointOptions(2.5).map((option) => option.value), ['2.5', '1', '4', '8']);
  assert.deepEqual(getBriefingPointOptions('abc').map((option) => option.value), ['1', '4', '8']);
});

test('the briefing score is locked only after the head approves the work', () => {
  assert.equal(isBriefingScoreLocked('เสร็จสิ้น'), true, 'อนุมัติแล้วคะแนนล็อก');
  ['ส่งตรวจ', 'ดำเนินการ', 'กำลังทำ', 'รอตรวจ', 'สั่งแก้ไข', 'สั่งเพิ่มงาน', 'ยกเลิกงาน', '', undefined].forEach((status) => {
    assert.equal(isBriefingScoreLocked(status), false, String(status));
  });
});

test('the review queue triages by priority first, then the nearest deadline', () => {
  const ordered = sortBriefingsForReview([
    { ID: 'low-soon', Priority: 'Low', DueDate: '2026-08-21', CreatedAt: '2026-08-01T00:00:00.000Z' },
    { ID: 'high-late', Priority: 'High', DueDate: '2026-09-10', CreatedAt: '2026-08-02T00:00:00.000Z' },
    { ID: 'high-soon', Priority: 'High', DueDate: '2026-08-22', CreatedAt: '2026-08-03T00:00:00.000Z' },
    { ID: 'no-priority', DueDate: '2026-08-20', CreatedAt: '2026-08-04T00:00:00.000Z' },
    { ID: 'medium-soon', Priority: 'Medium', DueDate: '2026-08-25', CreatedAt: '2026-08-05T00:00:00.000Z' },
  ]);
  assert.deepEqual(ordered.map((item) => item.ID), ['high-soon', 'high-late', 'no-priority', 'medium-soon', 'low-soon']);
  assert.equal(compareBriefingsForReview({ Priority: 'High', DueDate: '2026-08-21' }, { Priority: 'High', DueDate: '2026-08-21' }), 0);
  assert.deepEqual(sortBriefingsForReview(null), []);
});

test('the extension field is prefilled with the days the work is overdue in Bangkok', () => {
  // 2026-08-20 17:30 UTC is already 2026-08-21 00:30 in Bangkok.
  const now = new Date('2026-08-20T17:30:00.000Z').getTime();
  assert.equal(getOverdueDays('2026-08-18', now), 3);
  assert.equal(getOverdueDays('2026-08-20', now), 1);
  assert.equal(getOverdueDays('2026-08-21', now), 0, 'due today is not overdue');
  assert.equal(getOverdueDays('2026-08-25', now), 0, 'future due dates stay at zero');
  assert.equal(getOverdueDays('', now), 0);
  assert.equal(getOverdueDays(null, now), 0);
  assert.equal(getOverdueDays('2026-07-01', now), 51, 'long overdue counts every day');
});

test('a recipient can start work with one button until it is in review, closed or cancelled', () => {
  const briefing = { CreatorID: 'creator', Assignees: ['recipient'] };
  ['ดำเนินการ', 'รอดำเนินการ', 'แก้ไข', 'สั่งแก้ไข', 'สั่งเพิ่มงาน', 'รอตรวจ'].forEach((status) => {
    assert.equal(canStartBriefingWork({ briefing, userId: 'recipient', status }), true, status);
  });
  ['ส่งตรวจ', 'เสร็จสิ้น', 'ยกเลิกงาน'].forEach((status) => {
    assert.equal(canStartBriefingWork({ briefing, userId: 'recipient', status }), false, status);
  });
  assert.equal(canStartBriefingWork({ briefing, userId: 'recipient', status: 'กำลังทำ' }), false, 'already started hides the button');
  assert.equal(canStartBriefingWork({ briefing, userId: 'creator', status: 'ดำเนินการ' }), false, 'the briefer is not a recipient');
  assert.equal(canStartBriefingWork({ briefing: { ...briefing, Status: 'ดำเนินการ' }, userId: 'recipient' }), true, 'falls back to the briefing status');
  assert.equal(canStartBriefingWork({ briefing: null, userId: 'recipient', status: 'ดำเนินการ' }), false);
  assert.equal(describeReviewError({ code: 'P0001', message: 'Only an assigned recipient may start this work' }), 'เฉพาะผู้รับงานเท่านั้นที่กดเริ่มงานนี้ได้');
  assert.equal(describeReviewError({ code: 'P0001', message: 'Work in review, completed or cancelled cannot be started' }), 'งานที่ส่งตรวจ เสร็จสิ้น หรือยกเลิกแล้ว กดเริ่มงานใหม่ไม่ได้');
});

test('the briefing page can flip to latest due date first while keeping its grouping rules', () => {
  const items = [
    { ID: 'done-late', Status: 'เสร็จสิ้น', DueDate: '2026-09-30', CreatedAt: '2026-08-01T00:00:00.000Z' },
    { ID: 'soon', Status: 'ดำเนินการ', DueDate: '2026-08-22', CreatedAt: '2026-08-02T00:00:00.000Z' },
    { ID: 'later', Status: 'ดำเนินการ', DueDate: '2026-09-10', CreatedAt: '2026-08-03T00:00:00.000Z' },
    { ID: 'undated', Status: 'ดำเนินการ', DueDate: '', CreatedAt: '2026-08-04T00:00:00.000Z' },
    { ID: 'same-day-new', Status: 'ดำเนินการ', DueDate: '2026-09-10', CreatedAt: '2026-08-09T00:00:00.000Z' },
  ];
  assert.deepEqual([...items].sort(compareBriefingsByDueDateLatest).map((item) => item.ID), ['same-day-new', 'later', 'soon', 'undated', 'done-late']);
  assert.deepEqual([...items].sort(getBriefingComparator('dueSoonest')).map((item) => item.ID), ['soon', 'same-day-new', 'later', 'undated', 'done-late']);
  assert.equal(getBriefingComparator('dueLatest'), compareBriefingsByDueDateLatest);
  assert.equal(getBriefingComparator(undefined), compareBriefingsByDueDate, 'unknown or missing settings keep the default order');
  assert.deepEqual(BRIEFING_SORT_OPTIONS.map((option) => option.value), ['dueSoonest', 'dueLatest']);
});

test('the reviewer scores each person; a briefing without rows keeps the old shared score', () => {
  const scores = [
    { BriefingID: 'b1', UserID: 'a', Points: 8, BonusLevel: 'good' },
    { BriefingID: 'b1', UserID: 'b', Points: 4, BonusLevel: 'standard' },
  ];
  const perPerson = { ID: 'b1', Status: 'เสร็จสิ้น', CreatorID: 'boss', Assignees: ['a', 'b'], Points: 0, DeductedPoints: 1 };
  // 8 − 1 deduction = 7, good ×1.5 → 10.5; 4 − 1 = 3.
  assert.equal(getMemberBriefingAward(perPerson, { isAssignee: true, userId: 'a' }, scores), 10.5);
  assert.equal(getMemberBriefingAward(perPerson, { isAssignee: true, userId: 'b' }, scores), 3);
  // The briefer was not scored, so earns nothing on a per-person briefing.
  assert.equal(getMemberBriefingAward(perPerson, { isCreator: true, userId: 'boss' }, scores), 0);
  const legacy = { ID: 'old', Status: 'เสร็จสิ้น', CreatorID: 'boss', Assignees: ['a'], Points: 5, FinalPoints: 5 };
  assert.equal(getMemberBriefingAward(legacy, { isAssignee: true, userId: 'a' }, scores), 5);
  assert.equal(getMemberBriefingAward(legacy, { isCreator: true, userId: 'boss' }, scores), 5);
  assert.deepEqual(getMemberAwardDetails({ Points: 4, BonusLevel: 'viral' }, 10), {
    basePoints: 4, remainingPoints: 0, bonusLevel: 'viral', bonusLabel: 'ไวรัล +30 คะแนน', bonusPoints: 30, totalPoints: 30,
  });
  assert.equal(findMemberScore(scores, 'b1', 'b').Points, 4);
  assert.equal(findMemberScore(scores, 'b1', 'zzz'), null);
  assert.deepEqual(getUnscoredAssigneeIds({ ID: 'b1', Assignees: '["a","c","c"]' }, scores), ['c']);
  assert.deepEqual(getUnscoredAssigneeIds({ ID: 'b1', Assignees: 'not json' }, scores), []);
  assert.deepEqual(getBriefingMemberScores(null, 'b1'), []);

  const range = { startDate: '2026-10-01', endDate: '2026-10-31' };
  const done = { ...perPerson, CompletedAt: '2026-10-06T05:00:00Z' };
  assert.equal(computeMemberScore({ briefings: [done], memberScores: scores, memberId: 'a', ...range }).totalPoints, 10.5);
  assert.equal(computeMemberScore({ briefings: [done], memberScores: scores, memberId: 'a', ...range }).specialPoints, 3.5);
  assert.equal(computeMemberScore({ briefings: [done], memberScores: scores, memberId: 'boss', ...range }).specialPoints, 0);
});

test('the daily summary counts briefs, received work and every submit time per person', () => {
  const briefings = [
    { ID: 'b1', RunningID: 'BR-1', CreatorID: 'boss', Assignees: ['a', 'b'], Status: 'รอตรวจ', CreatedAt: '2026-10-06T02:00:00Z' },
    { ID: 'b2', RunningID: 'BR-2', CreatorID: 'boss', Assignees: '["a"]', Status: 'เสร็จสิ้น', CreatedAt: '2026-10-05T18:30:00Z' },
    { ID: 'b3', RunningID: 'BR-3', CreatorID: 'a', Assignees: ['b'], Status: 'กำลังทำ', CreatedAt: '2026-10-04T02:00:00Z' },
  ];
  const submissions = [
    { BriefingID: 'b1', TargetUserIDs: ['a'], CreatedAt: '2026-10-06T09:15:00Z' },
    { BriefingID: 'b1', TargetUserIDs: '["a"]', CreatedAt: '2026-10-06T03:00:00Z' },
    { BriefingID: 'b3', TargetUserIDs: [], ReviewerID: 'b', CreatedAt: '2026-10-06T04:00:00Z' },
    { BriefingID: 'b1', TargetUserIDs: ['b'], CreatedAt: '2026-10-07T04:00:00Z' },
    { BriefingID: 'gone', TargetUserIDs: ['b'], CreatedAt: '2026-10-06T04:00:00Z' },
  ];
  const rows = summarizeBriefingDay({ briefings, submissions, dateKey: '2026-10-06' });
  const byId = Object.fromEntries(rows.map((row) => [row.userId, row]));
  // b2 was created 01:30 on the 6th in Bangkok, so it counts on the 6th.
  assert.equal(byId.boss.created.length, 2);
  assert.equal(byId.a.received.length, 2);
  assert.deepEqual(byId.a.submissions.map((item) => formatBangkokTime(item.at)), ['10:00', '16:15']);
  assert.equal(byId.a.openInHand, 1);
  assert.equal(byId.b.submissions.length, 1);
  assert.equal(byId.b.openInHand, 2);
  assert.equal(rows[0].userId, 'a');
  assert.deepEqual(summarizeBriefingDay({ briefings, submissions, dateKey: '2026-10-06', userIds: ['b'] }).map((row) => row.userId), ['b']);
  assert.deepEqual(summarizeBriefingDay({ dateKey: '2026-10-06' }), []);
  assert.equal(formatBangkokTime('nope'), '');
  assert.equal(formatBangkokDateTime('nope'), '');
  assert.match(formatBangkokDateTime('2026-10-06T09:15:00Z'), /16:15/);
  const history = [
    { Action: 'SUBMITTED', TargetUserIDs: ['a'], CreatedAt: '2026-10-05T01:00:00Z' },
    { Action: 'SUBMITTED', TargetUserIDs: ['a'], CreatedAt: '2026-10-06T01:00:00Z' },
    { Action: 'APPROVED', TargetUserIDs: ['a'], CreatedAt: '2026-10-07T01:00:00Z' },
  ];
  assert.equal(getLatestSubmission(history, 'a').CreatedAt, '2026-10-06T01:00:00Z');
  assert.equal(getLatestSubmission(history, 'b'), null);
  assert.equal(getLatestSubmission(null, 'a'), null);
});

test('per-person score errors are explained in Thai', () => {
  assert.equal(describeReviewError({ message: 'Score every assignee before approval' }), 'กรุณาให้คะแนนผู้รับงานให้ครบทุกคนก่อนอนุมัติ');
  assert.match(describeReviewError({ message: 'This briefing was closed with a single shared score' }), /คะแนนรวมแบบเดิม/);
});

test('a brief with nobody assigned can be claimed by anyone until it is closed', () => {
  assert.equal(isUnclaimedBriefing({ Status: 'รอดำเนินการ', Assignees: [] }), true);
  assert.equal(isUnclaimedBriefing({ Status: 'กำลังทำ', Assignees: '[]' }), true);
  assert.equal(isUnclaimedBriefing({ Status: 'รอดำเนินการ' }), true);
  assert.equal(isUnclaimedBriefing({ Status: 'รอดำเนินการ', Assignees: ['a'] }), false);
  assert.equal(isUnclaimedBriefing({ Status: 'รอดำเนินการ', Assignees: '["a"]' }), false);
  assert.equal(isUnclaimedBriefing({ Status: 'เสร็จสิ้น', Assignees: [] }), false);
  assert.equal(isUnclaimedBriefing({ Status: 'ยกเลิกงาน', Assignees: [] }), false);
  assert.equal(isUnclaimedBriefing(null), false);
  assert.equal(canClaimBriefing({ briefing: { Status: 'รอดำเนินการ', Assignees: [] }, userId: 'u1' }), true);
  assert.equal(canClaimBriefing({ briefing: { Status: 'รอดำเนินการ', Assignees: [] }, userId: '' }), false);
  assert.equal(describeReviewError({ message: 'This briefing already has an assignee' }), 'งานนี้มีคนรับไปแล้ว กรุณารีเฟรชรายการ');
});

test('a claimed brief counts as received on its claim day, never twice', () => {
  const briefings = [
    { ID: 'p1', CreatorID: 'boss', Assignees: ['a'], Status: 'รอดำเนินการ', CreatedAt: '2026-10-05T02:00:00Z' },
    { ID: 'p2', CreatorID: 'boss', Assignees: ['b'], Status: 'กำลังทำ', CreatedAt: '2026-10-06T02:00:00Z' },
  ];
  const claims = [
    { BriefingID: 'p1', TargetUserIDs: ['a'], CreatedAt: '2026-10-06T03:00:00Z' },
    { BriefingID: 'p2', TargetUserIDs: '["b"]', CreatedAt: '2026-10-06T04:00:00Z' },
    { BriefingID: 'gone', TargetUserIDs: ['a'], CreatedAt: '2026-10-06T04:00:00Z' },
  ];
  const today = Object.fromEntries(summarizeBriefingDay({ briefings, claims, dateKey: '2026-10-06' }).map((row) => [row.userId, row]));
  assert.equal(today.a.received.length, 1);
  assert.equal(today.a.claimed, 1);
  // Created and claimed the same day: one received, not two.
  assert.equal(today.b.received.length, 1);
  assert.equal(today.b.claimed, 1);
  // The brief created the day before is not "received" on its creation day.
  const yesterday = summarizeBriefingDay({ briefings, claims, dateKey: '2026-10-05' });
  assert.deepEqual(yesterday.map((row) => [row.userId, row.received.length]), [['boss', 0]]);
  assert.deepEqual(summarizeBriefingDay({ briefings, claims: null, dateKey: '2026-10-06' }).find((row) => row.userId === 'b').received.length, 1);
});

test('the person who briefed the work may claim their own unassigned brief', () => {
  const brief = { CreatorID: 'boss', Assignees: [], Status: 'รอดำเนินการ' };
  assert.equal(canClaimBriefing({ briefing: brief, userId: 'boss' }), true);
  // Once claimed they are creator and assignee: the self-assigned rules apply,
  // so they keep the brief's content and can send their own work to review.
  const claimed = { ...brief, Assignees: ['boss'] };
  assert.equal(canClaimBriefing({ briefing: claimed, userId: 'boss' }), false);
  assert.equal(canEditBriefingContent({ briefing: claimed, userId: 'boss', isAdmin: false, isDepartmentHead: false }), true);
  assert.equal(canEditBriefingStatus({ briefing: claimed, userId: 'boss', isAdmin: false }), true);
  assert.equal(canStartBriefingWork({ briefing: claimed, userId: 'boss' }), true);
  // A claimer who did not brief it edits only their delivery.
  const taken = { ...brief, Assignees: ['worker'] };
  assert.equal(canEditBriefingContent({ briefing: taken, userId: 'worker', isAdmin: false, isDepartmentHead: false }), false);
  assert.equal(canEditBriefingContent({ briefing: taken, userId: 'boss', isAdmin: false, isDepartmentHead: false }), true);
});
