import React, { useState } from 'react';
import { X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { hideInstallBanner, isInstallBannerHidden, promptInstall, useInstallState } from '../services/pwaInstall';
import { readEnvironment } from '../utils/pwaEnvironment';

const ACTION = 'shrink-0 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-blue-700';

// Invites people who use the website on a phone to install it. Closing it is
// respected for 14 days.
export const InstallBanner = () => {
  const { canPrompt, justInstalled } = useInstallState();
  const [environment] = useState(readEnvironment);
  const [hidden, setHidden] = useState(() => isInstallBannerHidden());

  if (hidden || justInstalled || environment.standalone || environment.platform === 'desktop') return null;

  const close = () => {
    hideInstallBanner();
    setHidden(true);
  };

  return (
    <aside aria-label="ชวนติดตั้งแอป" className="flex items-center gap-3 border-b border-blue-200 bg-blue-50 py-2 pl-4 pr-2 text-slate-800">
      <img src="/icons/icon-192.png" alt="" width="36" height="36" className="h-9 w-9 shrink-0" />
      <p className="min-w-0 flex-1 text-sm font-medium leading-snug">ติดตั้งเป็นแอป รับแจ้งเตือนแม้ปิดแอปอยู่</p>
      {canPrompt
        ? <button type="button" onClick={promptInstall} className={ACTION}>ติดตั้ง</button>
        : <Link to="/install" className={ACTION}>ติดตั้ง</Link>}
      <button type="button" onClick={close} aria-label="ปิด ไม่ถามอีก 14 วัน" className="shrink-0 rounded-lg p-2 text-slate-500 hover:bg-blue-100">
        <X size={18} />
      </button>
    </aside>
  );
};
