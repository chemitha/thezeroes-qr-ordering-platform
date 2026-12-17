import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Sparkles, X } from 'lucide-react';
import { apiRequest } from '../utils/api';

const CLIENT_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.7.0';

/**
 * Global non-blocking update notification toast/banner for Web, PWA, and future
 * mobile/desktop app shells. Never exposes raw SemVer X.Y.Z numbers to guests/clients.
 */
export function AppUpdateBanner() {
  const [updateReady, setUpdateReady] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [reloading, setReloading] = useState(false);

  const checkForUpdate = useCallback(async () => {
    try {
      const status = await apiRequest<{
        appVersion?: string;
        lastNotifiedVersion?: string | null;
      }>('/api/public/platform-status');
      const serverVer = status.appVersion?.trim();
      const notifiedVer = status.lastNotifiedVersion?.trim();
      if (
        (notifiedVer && notifiedVer !== CLIENT_VERSION) ||
        (serverVer && serverVer !== CLIENT_VERSION)
      ) {
        setUpdateReady(true);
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
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[80] w-[calc(100%-2rem)] max-w-md rounded-2xl bg-[#1C1C1E] text-white border border-white/15 shadow-2xl px-4 py-3 flex items-center justify-between gap-3 no-print"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="w-8 h-8 rounded-full bg-[#007AFF]/25 text-[#60A5FA] flex items-center justify-center shrink-0">
          <Sparkles className="w-4 h-4" />
        </span>
        <div className="min-w-0">
          <div className="text-xs font-bold text-white truncate">New update available</div>
          <div className="text-[11px] text-white/70 truncate">
            Refresh to load the latest improvements.
          </div>
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          disabled={reloading}
          onClick={() => void handleReload()}
          className="h-8 px-3 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3 h-3 ${reloading ? 'animate-spin' : ''}`} />
          <span>{reloading ? 'Updating...' : 'Update'}</span>
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss update notification"
          className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/80 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
