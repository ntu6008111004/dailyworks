import { useEffect, useEffectEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { apiService } from '../services/api';

// Opens the briefing named in ?open=<ID>, which is where a notification leads.
// The parameter is removed straight away so closing the window or refreshing
// does not open it again, and tapping the same notification later still works.
export const useBriefingLink = ({ ready, briefings, canOpen, onOpen }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const openId = searchParams.get('open');

  const openLinked = useEffectEvent(async (id, isCurrent) => {
    // The list on screen may be a minute old; a brief created just now is not in it.
    const briefing = briefings.find((item) => String(item.ID) === id)
      || await apiService.getBriefingById(id).catch(() => null);
    if (!isCurrent()) return;
    setSearchParams((params) => { params.delete('open'); return params; }, { replace: true });
    if (briefing && canOpen(briefing)) onOpen(briefing);
    else toast.error('ไม่พบบรีฟนี้ หรือคุณไม่มีสิทธิ์เปิดดู', { position: 'bottom-right' });
  });

  useEffect(() => {
    if (!openId || !ready) return undefined;
    let current = true;
    openLinked(openId, () => current);
    return () => { current = false; };
  }, [openId, ready]);
};
