import React, { useEffect, useState } from 'react';
import { Bell, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import { pushService, usePushStatus } from '../services/pushService';

// Offered once per device. The key is new on purpose: "ไว้ก่อน" on the old
// prompt was about notifications that only worked while the page was open.
const DISMISSED_KEY = 'dw_push_prompt_dismissed';

export const NotificationPermissionModal = () => {
  const { user } = useAuth();
  const status = usePushStatus();
  const [ready, setReady] = useState(false);
  const [dismissed, setDismissed] = useState(() => Boolean(localStorage.getItem(DISMISSED_KEY)));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 1500);
    return () => clearTimeout(timer);
  }, []);

  const dismiss = () => {
    localStorage.setItem(DISMISSED_KEY, 'true');
    setDismissed(true);
  };

  const enable = async () => {
    setBusy(true);
    try {
      await pushService.enable(user);
      toast.success('เปิดแจ้งเตือนบนเครื่องนี้แล้ว');
    } catch (error) {
      toast.error(`${error.message} (เปิดภายหลังได้ที่หน้าบัญชีของฉัน)`, { duration: 7000 });
    } finally {
      setBusy(false);
      dismiss();
    }
  };

  if (!ready || dismissed || status !== 'off') return null;

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="push-prompt-title" className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm px-4">
      <div className="relative w-full max-w-sm overflow-hidden rounded-3xl bg-white p-6 text-center shadow-2xl">
        <button type="button" onClick={dismiss} aria-label="ปิดหน้าต่างนี้" className="absolute right-3 top-3 rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
          <X size={20} />
        </button>
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-100 text-blue-600">
          <Bell size={26} />
        </div>
        <h2 id="push-prompt-title" className="text-xl font-bold text-slate-900">รับแจ้งเตือนแม้ปิดแอปอยู่</h2>
        <p className="mt-2 text-sm text-slate-600">รู้ทันทีเมื่อมีบรีฟใหม่ถึงคุณ งานรอตรวจ หรือสถานะงานเปลี่ยน ปิดได้ทุกเมื่อที่หน้าบัญชีของฉัน</p>
        <button type="button" onClick={enable} disabled={busy} className="mt-6 w-full rounded-xl bg-blue-600 py-3 font-bold text-white transition-colors hover:bg-blue-700 disabled:opacity-60">
          {busy ? 'กำลังเปิด… ครั้งแรกอาจนาน 1 นาที' : 'เปิดแจ้งเตือน'}
        </button>
        <button type="button" onClick={dismiss} disabled={busy} className="mt-2 w-full rounded-xl py-3 font-bold text-slate-500 transition-colors hover:bg-slate-50">
          ไว้ก่อน
        </button>
      </div>
    </div>
  );
};
