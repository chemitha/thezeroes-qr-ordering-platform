import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { apiRequest } from '../utils/api';

const CLIENT_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.7.0';
const DISMISSED_VER_KEY = 'tz_dismissed_update_ver';

function compareSemVer(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Global non-blocking update notification toast/banner for Web, PWA, and future
 * mobile/desktop app shells. Never exposes raw SemVer X.Y.Z numbers to guests/clients.
 */
export function AppUpdateBanner() {
  const [updateReady, setUpdateReady] = useState(false);
  const [targetVersion, setTargetVersion] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [reloading, setReloading] = useState(false);

  const checkForUpdate = useCallback(async () => {
    try {
      const status = await apiRequest<{
        appVersion?: string;
        lastNotifiedVersion?: string | null;
      }>('/api/public/platform-status');
      const serverVer = status.appVersion?.trim() || '';
      const notifiedVer = status.lastNotifiedVersion?.trim() || '';
      const newerServer = serverVer && compareSemVer(serverVer, CLIENT_VERSION) > 0 ? serverVer : '';
      const newerNotified =
        notifiedVer && compareSemVer(notifiedVer, CLIENT_VERSION) > 0 ? notifiedVer : '';
      const nextVer = newerServer || newerNotified;
      if (nextVer) {
        const acked = (() => {
          try {
            return sessionStorage.getItem(DISMISSED_VER_KEY);
          } catch {
            return null;
          }
        })();
        if (acked && compareSemVer(nextVer, acked) <= 0) {
          return;
        }
        setTargetVersion(nextVer);
        setUpdateReady(true);
      } else {
        setUpdateReady(false);
      }
    } catch {
      // Ignore offline / transient errors
    }
  }, []);

  useEffect(() => {
    void checkForUpdate();
    const timer = window.setInterval(() => void checkForUpdate(), 60_000);
    const onFocus = () => void checkForUpdate();
    window.addEventListener('focus', onFocus);

    const onSwControllerChange = () => setUpdateReady(true);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', onSwControllerChange);
    }

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', onSwControllerChange);
      }
    };
  }, [checkForUpdate]);

  const handleReload = async () => {
    setReloading(true);
    try {
      if (targetVersion) {
        sessionStorage.setItem(DISMISSED_VER_KEY, targetVersion);
      }
    } catch {
      // ignore storage errors
    }
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update().catch(() => {})));
      }
    } finally {
      window.location.reload();
    }
  };

  if (!updateReady || dismissed) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[80] w-[calc(100%-2rem)] max-w-sm rounded-xl bg-white/95 dark:bg-[#18181B]/95 backdrop-blur-md text-slate-950 dark:text-white border border-slate-200/90 dark:border-white/12 shadow-[0_8px_30px_rgba(0,0,0,0.12)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.45)] pl-3.5 pr-2 py-2 flex items-center justify-between gap-3 no-print"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
          <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-500/60 animate-ping" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
        </span>
        <div className="min-w-0 leading-tight">
          <div className="text-[13px] font-semibold tracking-tight text-slate-950 dark:text-white truncate">
            Update ready
          </div>
          <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
            Reload to apply the latest build.
          </div>
        </div>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          disabled={reloading}
          onClick={() => void handleReload()}
          className="h-8 px-3 rounded-lg bg-slate-950 hover:bg-slate-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors"
        >
          <RefreshCw className={`w-3 h-3 ${reloading ? 'animate-spin' : ''}`} />
          <span>{reloading ? 'Reloading' : 'Reload'}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setDismissed(true);
            try {
              if (targetVersion) {
                sessionStorage.setItem(DISMISSED_VER_KEY, targetVersion);
              }
            } catch {
              // ignore storage errors
            }
          }}
          aria-label="Dismiss update notification"
          className="w-7 h-7 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 flex items-center justify-center text-slate-400 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-white cursor-pointer transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
