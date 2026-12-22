import React, { useState, useEffect, useRef, useCallback } from 'react';
import { RefreshCw, Sparkles } from 'lucide-react';
import {
  UPDATE_ATTEMPT_KEY,
  updateGateDecision,
} from '../utils/updateGate';

// The build time injected version
/* global __APP_VERSION__ */
const CURRENT_VERSION = __APP_VERSION__;

function formatPublishedAt(timestamp) {
  const date = new Date(Number(timestamp));
  if (Number.isNaN(date.getTime())) return 'เพิ่งเผยแพร่';
  return new Intl.DateTimeFormat('th-TH', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

// A page left open keeps running the old version. This offers the new one as a
// bar inside the page: it never reloads by itself and never covers a form.
export const UpdateNotifier = () => {
  const [updateInfo, setUpdateInfo] = useState(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const lastCheckTime = useRef(0);
  const checkInterval = useRef(null);
  const isNavigating = useRef(false);

  // Clears caches only. Never unregister the service worker here: the push
  // subscription lives on its registration, so every device would go silent.
  const clearOldCaches = useCallback(async () => {
    if (!('caches' in window)) return;
    try {
      const cacheNames = await caches.keys();
      await Promise.all(cacheNames.map((name) => caches.delete(name)));
    } catch (error) {
      console.error('Cache clear failed', error);
    }
  }, []);

  const rememberAttemptedVersion = useCallback((serverVersion) => {
    try {
      localStorage.setItem(UPDATE_ATTEMPT_KEY, String(serverVersion));
      localStorage.removeItem('notified_stale_update');
    } catch {
      // sessionStorage is a fallback for browsers that block persistent data.
      sessionStorage.setItem(UPDATE_ATTEMPT_KEY, String(serverVersion));
    }
  }, []);

  const reloadForVersion = useCallback(async (serverVersion) => {
    if (isNavigating.current) return;
    isNavigating.current = true;
    rememberAttemptedVersion(serverVersion);
    await clearOldCaches();
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('v', String(serverVersion));
    window.location.replace(nextUrl.toString());
  }, [clearOldCaches, rememberAttemptedVersion]);

  const checkForUpdates = useCallback(async () => {
    // Throttle checks to at most once every 10 minutes
    if (Date.now() - lastCheckTime.current < 10 * 60 * 1000) {
      return;
    }
    lastCheckTime.current = Date.now();

    try {
      // Use standard no-cache fetch so CDN / ETag handles verification efficiently
      const res = await fetch('/version.json', { cache: 'no-cache' });
      if (!res.ok) return;
      const data = await res.json();
      
      const serverVersion = data.lastUpdated || data.timestamp || 0;
      
      let attemptedVersion = '';
      try {
        attemptedVersion = localStorage.getItem(UPDATE_ATTEMPT_KEY)
          || sessionStorage.getItem(UPDATE_ATTEMPT_KEY)
          || '';
      } catch {
        attemptedVersion = sessionStorage.getItem(UPDATE_ATTEMPT_KEY) || '';
      }
      const decision = updateGateDecision({
        currentVersion: CURRENT_VERSION,
        serverVersion,
        attemptedVersion,
      });

      if (decision === 'none') {
        // The new bundle is active. Clear the acknowledgement so a genuinely
        // newer server version can prompt normally in the future.
        try { localStorage.removeItem(UPDATE_ATTEMPT_KEY); } catch { /* no-op */ }
        sessionStorage.removeItem(UPDATE_ATTEMPT_KEY);
        setUpdateInfo(null);
        return;
      }

      if (decision === 'acknowledged') {
        // The user already pressed update for this exact release on this
        // device. Never show the same offer again, even if a PWA/CDN
        // still reports the previous bundle version for a short period.
        setUpdateInfo(null);
        return;
      }

      setUpdateInfo({ ...data, timestamp: serverVersion });
    } catch (err) {
      console.error('Failed to check for updates:', err);
    }
  }, []);

  useEffect(() => {
    // Check initially after a brief delay so it doesn't block rendering
    setTimeout(() => {
      lastCheckTime.current = 0; // Force first check
      checkForUpdates();
    }, 5000);
    
    // Check every 30 minutes
    checkInterval.current = setInterval(checkForUpdates, 30 * 60 * 1000);
    
    const handleFocus = () => {
      // Check on focus if last check was more than 15 minutes ago
      if (Date.now() - lastCheckTime.current > 15 * 60 * 1000) {
        checkForUpdates();
      }
    };

    // An installed app on a phone is resumed, not reloaded, and does not
    // reliably get a focus event when that happens.
    const handleVisible = () => { if (!document.hidden) handleFocus(); };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisible);
    
    return () => {
      clearInterval(checkInterval.current);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisible);
    };
  }, [checkForUpdates]);

  const handleUpdate = () => {
    setIsUpdating(true);
    reloadForVersion(updateInfo.timestamp);
  };

  if (!updateInfo) return null;

  const changelog = Array.isArray(updateInfo.changelog) ? updateInfo.changelog.slice(0, 4) : [];

  return (
    <div role="status" className="border-b border-violet-200 bg-violet-50 px-4 py-2.5 text-slate-800 md:px-8">
      <div className="flex items-center gap-3">
        <Sparkles size={20} className="shrink-0 text-violet-600" aria-hidden="true" />
        <p className="min-w-0 flex-1 text-sm font-medium">มีเวอร์ชันใหม่ บันทึกงานที่ทำค้างก่อน แล้วกดอัปเดต</p>
        <button
          type="button"
          onClick={handleUpdate}
          disabled={isUpdating}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-violet-700 disabled:opacity-60"
        >
          <RefreshCw size={15} className={isUpdating ? 'animate-spin' : ''} />
          {isUpdating ? 'กำลังอัปเดต' : 'อัปเดต'}
        </button>
      </div>
      {changelog.length > 0 && (
        <details className="pl-8 text-sm text-slate-600">
          <summary className="w-fit cursor-pointer py-1 text-violet-700">มีอะไรใหม่ ({formatPublishedAt(updateInfo.timestamp)})</summary>
          <ul className="list-disc space-y-1 pb-1 pl-5">
            {changelog.map((item) => <li key={item}>{item}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
};
