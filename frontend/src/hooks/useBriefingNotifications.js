import { useCallback, useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import { apiService, supabase } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { pushService } from '../services/pushService';
import { shouldShowBriefingNotification } from '../utils/briefingRealtime';

const toAssigneeList = (value) => {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return []; }
  }
  return [];
};

// A single Realtime subscription replaces the old 60-second full-list poll.
// A lightweight focus reconciliation remains only for a tab that was asleep
// or temporarily disconnected from the WebSocket.
export const useBriefingNotifications = () => {
  const { user } = useAuth();
  const knownUpdates = useRef({});
  const usersById = useRef(new Map());
  const lastFocusCheck = useRef(0);

  const refreshUsers = useCallback(async () => {
    const people = await apiService.getUsers({ includeImage: false });
    usersById.current = new Map((people || []).map((person) => [String(person.ID), person]));
    return usersById.current;
  }, []);

  const isRelevant = useCallback(async (briefing) => {
    if (String(briefing.CreatorID) === String(user?.ID)) return true;
    if (toAssigneeList(briefing.Assignees).some((id) => String(id) === String(user?.ID))) return true;
    if (user?.Role !== 'Head') return false;
    if (!usersById.current.size) await refreshUsers();
    return usersById.current.get(String(briefing.CreatorID))?.Department === user?.Department;
  }, [refreshUsers, user?.Department, user?.ID, user?.Role]);

  const announce = useCallback(async (briefing, previousUpdatedAt) => {
    if (!briefing) return;
    const updatedAt = new Date(briefing.UpdatedAt || briefing.CreatedAt || Date.now()).getTime();
    const id = String(briefing.ID);
    if (previousUpdatedAt === undefined) {
      knownUpdates.current[id] = updatedAt;
      return;
    }
    if (updatedAt <= (knownUpdates.current[id] || 0)) return;
    knownUpdates.current[id] = updatedAt;
    // Every open page gets every change and applies its own visibility rule.
    // Filtering here hid two cases: a new brief with nobody assigned (it must
    // appear in everyone's "ไม่มีผู้รับผิดชอบ" pool) and a brief someone else
    // just claimed (it must leave everyone else's pool without a refresh).
    window.dispatchEvent(new CustomEvent('remote-briefing-update', {
      detail: { eventType: 'UPDATE', briefing },
    }));
    // A second tab with the same account must still update its UI immediately.
    // Suppress only the toast/OS notification for the user's own change.
    if (!shouldShowBriefingNotification({ lastUpdatedBy: briefing.LastUpdatedBy, userId: user?.ID })) return;
    const unclaimed = toAssigneeList(briefing.Assignees).length === 0
      && !['เสร็จสิ้น', 'ยกเลิกงาน'].includes(String(briefing.Status || ''));
    if (!unclaimed && !await isRelevant(briefing)) return;

    const isReview = briefing.Status === 'ส่งตรวจ';
    const title = unclaimed ? 'มีงานรอคนรับ' : isReview ? 'มีงานรอตรวจ' : 'บรีฟงานมีการอัปเดต';
    const body = unclaimed
      ? `บรีฟ #${briefing.RunningID || ''} ยังไม่มีผู้รับผิดชอบ กดรับได้ที่หน้าบรีฟ`
      : isReview
        ? `บรีฟ #${briefing.RunningID || ''} ถูกส่งเข้าตรวจแล้ว`
        : `บรีฟ #${briefing.RunningID || ''} เปลี่ยนสถานะเป็น ${briefing.Status || 'อัปเดตใหม่'}`;
    // With Web Push on, the backend sends the same news to this device itself.
    if (!pushService.isOn()) {
      const creatorDepartment = usersById.current.get(String(briefing.CreatorID))?.Department;
      const reviews = user?.Role === 'Admin' || (user?.Role === 'Head' && creatorDepartment === user?.Department);
      const page = isReview && reviews ? '/briefing/review' : '/briefing';
      pushService.showLocal(title, { body, tag: `briefing-${id}`, url: `${page}?open=${encodeURIComponent(id)}` })
        .catch((error) => console.warn('[Briefing realtime] system notification failed', error));
    }
    toast.success(`${title}: ${body}`, { duration: 6000, position: 'bottom-right' });
  }, [isRelevant, user?.Department, user?.ID, user?.Role]);

  useEffect(() => {
    if (!user?.ID || !supabase?.channel) return undefined;
    let mounted = true;

    // A one-off baseline has no user-facing notification. It prevents a stale
    // event from being reported as new immediately after opening the app.
    apiService.getBriefingsNoCache()
      .then((items) => Promise.all((items || []).map((item) => announce(item, undefined))))
      .catch((error) => console.warn('[Briefing realtime] initial baseline failed', error));

    const channel = supabase
      .channel(`briefing-notifications:${user.ID}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'Briefings' }, (payload) => {
        if (!mounted) return;
        if (payload.eventType === 'DELETE') {
          window.dispatchEvent(new CustomEvent('remote-briefing-update', {
            detail: { eventType: 'DELETE', briefing: payload.old },
          }));
          return;
        }
        announce(payload.new, knownUpdates.current[String(payload.new?.ID)] ?? 0).catch((error) => console.warn('[Briefing realtime] notification failed', error));
      })
      .subscribe();

    const reconcileOnFocus = async () => {
      if (document.hidden || Date.now() - lastFocusCheck.current < 5 * 60 * 1000) return;
      lastFocusCheck.current = Date.now();
      try {
        const items = await apiService.getBriefingsNoCache();
        if (mounted) await Promise.all((items || []).map((item) => announce(item, knownUpdates.current[String(item.ID)] ?? 0)));
      } catch (error) {
        console.warn('[Briefing realtime] focus reconciliation failed', error);
      }
    };
    window.addEventListener('focus', reconcileOnFocus);

    return () => {
      mounted = false;
      window.removeEventListener('focus', reconcileOnFocus);
      supabase.removeChannel(channel);
    };
  }, [announce, user?.ID]);
};
