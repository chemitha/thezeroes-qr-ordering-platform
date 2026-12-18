import { useState } from 'react';
import { Cookie } from 'lucide-react';
import { isNativeAppShell } from '../utils/appShell';

interface CookieNoticeBannerProps {
  onNavigate: (path: string) => void;
}

const ACK_KEY = 'tz_cookie_notice_ack';

export function CookieNoticeBanner({ onNavigate }: CookieNoticeBannerProps) {
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(ACK_KEY) === '1';
    } catch {
      return true;
    }
  });

  if (dismissed || isNativeAppShell()) return null;

  const handleAcknowledge = () => {
    try {
      window.localStorage.setItem(ACK_KEY, '1');
    } catch {
      // ignore storage failure
    }
    setDismissed(true);
  };

  return (
    <aside
      aria-label="Cookie and storage notice"
      className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-md z-40 rounded-2xl bg-white/95 dark:bg-[#1C1C1E]/95 backdrop-blur-xl border border-black/10 dark:border-white/12 p-4 shadow-xl"
    >
      <div className="flex items-start gap-3">
        <span className="w-8 h-8 rounded-full bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center shrink-0">
          <Cookie className="w-4 h-4" />
        </span>
        <div className="space-y-2 text-xs text-[#3C3C43] dark:text-[#EBEBF5]/80">
          <p className="leading-relaxed">
            We use strictly necessary browser storage for your table session, cart, and theme preference (no ad trackers).
          </p>
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('/cookies')}
                className="font-semibold text-[#007AFF] hover:underline cursor-pointer"
              >
                Cookie Policy
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/privacy')}
                className="font-semibold text-[#007AFF] hover:underline cursor-pointer"
              >
                Privacy
              </button>
            </div>
            <button
              type="button"
              onClick={handleAcknowledge}
              className="h-8 px-4 rounded-full bg-black dark:bg-white text-white dark:text-black font-semibold cursor-pointer ios-press"
            >
              Got it
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
