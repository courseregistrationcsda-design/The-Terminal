'use client';

import { useEffect, useRef, useState } from 'react';

type ReleaseInfo = { version: string; buildId: string; summary: string; deployedAt?: string | null };
type ToastInfo = { version: string; summary: string };

const UPDATED_INFO_KEY = 'terminal_just_updated_info';

export default function AutoUpdateWatcher() {
  const [toast, setToast] = useState<ToastInfo | null>(null);
  const initialBuildIdRef = useRef<string | null>(null);
  const pendingReleaseRef = useRef<ReleaseInfo | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const checkInProgressRef = useRef(false);

  useEffect(() => {
    let disposed = false;
    const showUpdateToast = (info: ToastInfo) => {
      setToast(info);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => setToast(null), 9000);
    };

    try {
      const saved = sessionStorage.getItem(UPDATED_INFO_KEY);
      if (saved) {
        sessionStorage.removeItem(UPDATED_INFO_KEY);
        const parsed: unknown = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          const value = parsed as Partial<ToastInfo>;
          if (typeof value.version === 'string' && typeof value.summary === 'string') {
            showUpdateToast({ version: value.version, summary: value.summary });
          }
        }
      }
    } catch { /* Storage may be unavailable in restricted browser contexts. */ }

    const isSafeToReload = () => {
      const active = document.activeElement;
      const tag = active instanceof HTMLElement ? active.tagName : '';
      const editing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean((active as HTMLElement | null)?.isContentEditable);
      return !editing && !document.querySelector('[role="dialog"]');
    };

    const attemptPendingUpdate = async () => {
      if (disposed || !pendingReleaseRef.current) return;
      if (!isSafeToReload()) {
        if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = window.setTimeout(() => { void attemptPendingUpdate(); }, 3000);
        return;
      }
      const release = pendingReleaseRef.current;
      pendingReleaseRef.current = null;
      try {
        sessionStorage.setItem(UPDATED_INFO_KEY, JSON.stringify({ version: release.version, summary: release.summary }));
      } catch { /* Continue with the safe reload even when storage is disabled. */ }
      try {
        if ('serviceWorker' in navigator) {
          const registrations = await navigator.serviceWorker.getRegistrations();
          await Promise.all(registrations.map(async (registration) => {
            if (registration.waiting) registration.waiting.postMessage({ type: 'SKIP_WAITING' });
            try { await registration.update(); } catch { /* The new worker may already be installing. */ }
          }));
        }
      } catch { /* A service worker is optional; the page reload still fetches fresh assets. */ }
      if (!disposed) window.location.reload();
    };

    const checkVersion = async () => {
      if (disposed || checkInProgressRef.current) return;
      checkInProgressRef.current = true;
      try {
        const response = await fetch('/api/version', { cache: 'no-store', headers: { 'cache-control': 'no-cache' } });
        if (!response.ok) return;
        const latest = await response.json() as ReleaseInfo;
        if (typeof latest.buildId !== 'string') return;
        if (initialBuildIdRef.current === null) {
          initialBuildIdRef.current = latest.buildId;
          return;
        }
        if (latest.buildId !== initialBuildIdRef.current) {
          pendingReleaseRef.current = latest;
          await attemptPendingUpdate();
        }
      } catch { /* Keep the current session alive when the version endpoint is temporarily unavailable. */ }
      finally { checkInProgressRef.current = false; }
    };

    void checkVersion();
    const interval = window.setInterval(() => { void checkVersion(); }, 30_000);
    const onFocus = () => { void checkVersion(); };
    const onVisibility = () => { if (document.visibilityState === 'visible') void checkVersion(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      disposed = true;
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  if (!toast) return null;
  return <aside role="status" aria-live="polite" className="fixed bottom-5 right-5 z-[10000] w-[min(360px,calc(100vw-40px))] rounded-2xl border border-emerald-200 bg-white p-4 text-zinc-900 shadow-xl print:hidden">
    <div className="flex items-start gap-3"><span aria-hidden="true" className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500 shadow-[0_0_0_4px_rgba(16,185,129,.12)]"/><div className="min-w-0 flex-1"><p className="text-xs font-bold tracking-wide text-emerald-800">Updated to v{toast.version}</p><p className="mt-1 text-sm leading-5 text-zinc-700">{toast.summary}</p></div><button type="button" aria-label="Dismiss update notice" onClick={() => { setToast(null); if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current); }} className="-mr-1 -mt-1 rounded-md px-2 py-1 text-lg leading-none text-zinc-500 hover:bg-zinc-100">×</button></div>
  </aside>;
}
