import { useCallback, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown } from 'lucide-react';

type GuardDuration = '8h' | '1w' | 'forever';

interface OwnerActionGuardProps {
  scope: 'kds' | 'waiter';
  isOwner: boolean;
  theme?: 'dark' | 'light';
}

const STORAGE_KEY_PREFIX = 'tz_owner_guard_skip_until_';

function isGuardSkipped(scope: 'kds' | 'waiter'): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_KEY_PREFIX}${scope}`);
    if (!raw) return false;
    if (raw === 'forever') return true;
    const until = Number(raw);
    return Number.isFinite(until) && Date.now() < until;
  } catch {
    return false;
  }
}

function saveGuardSkip(scope: 'kds' | 'waiter', duration: GuardDuration) {
  if (typeof window === 'undefined') return;
  try {
    const value =
      duration === 'forever'
        ? 'forever'
        : String(
            Date.now() +
              (duration === '8h' ? 8 * 60 * 60 * 1000 : 7 * 24 * 60 * 60 * 1000),
          );
    window.localStorage.setItem(`${STORAGE_KEY_PREFIX}${scope}`, value);
  } catch {
    // Ignore storage errors
  }
}

export function useOwnerActionGuard({ scope, isOwner, theme = 'light' }: OwnerActionGuardProps) {
  const [open, setOpen] = useState(false);
  const [actionLabel, setActionLabel] = useState('');
  const [dontAskAgain, setDontAskAgain] = useState(false);
  const [duration, setDuration] = useState<GuardDuration>('8h');
  const pendingActionRef = useRef<(() => void) | null>(null);

  const guardAction = useCallback(
    (label: string, fn: () => void) => {
      if (!isOwner || isGuardSkipped(scope)) {
        fn();
        return;
      }
      pendingActionRef.current = fn;
      setActionLabel(label);
      setDontAskAgain(false);
      setOpen(true);
    },
    [isOwner, scope],
  );

  const handleConfirm = () => {
    if (dontAskAgain) {
      saveGuardSkip(scope, duration);
    }
    const fn = pendingActionRef.current;
    pendingActionRef.current = null;
    setOpen(false);
    fn?.();
  };

  const handleCancel = () => {
    pendingActionRef.current = null;
    setOpen(false);
  };

  const isDark = theme === 'dark';

  const modal = open ? (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Confirm Owner Action"
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={handleCancel}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-sm rounded-2xl p-5 space-y-4 shadow-2xl border ${
          isDark
            ? 'bg-[#16161B] border-white/12 text-white'
            : 'bg-white border-black/10 text-black'
        }`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
              isDark ? 'bg-[#FF9500]/20 text-[#FF9500]' : 'bg-[#FF9500]/15 text-[#B45309]'
            }`}
          >
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold">Owner Mode Warning</h3>
            <p className={`text-xs mt-1 leading-relaxed ${isDark ? 'text-white/70' : 'text-[#3C3C43]'}`}>
              You&apos;re viewing as Owner. Proceed with{' '}
              <strong className={isDark ? 'text-white' : 'text-black'}>
                {actionLabel || 'this staff action'}
              </strong>
              ?
            </p>
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
          <input
            type="checkbox"
            checked={dontAskAgain}
            onChange={(e) => setDontAskAgain(e.target.checked)}
            className="w-4 h-4 rounded accent-[#007AFF] cursor-pointer"
          />
          <span className={isDark ? 'text-white/80' : 'text-[#3C3C43]'}>
            Don&apos;t ask again for{' '}
            <span className="relative inline-flex items-center">
              <select
                value={duration}
                onChange={(e) => setDuration(e.target.value as GuardDuration)}
                onClick={(e) => e.stopPropagation()}
                aria-label="Skip duration"
                className={`appearance-none bg-transparent pr-4 font-semibold border-b border-dashed focus:outline-none cursor-pointer ${
                  isDark
                    ? 'text-white border-white/50'
                    : 'text-black border-black/45'
                }`}
              >
                <option value="8h" className="text-black bg-white">
                  8 hours
                </option>
                <option value="1w" className="text-black bg-white">
                  1 week
                </option>
                <option value="forever" className="text-black bg-white">
                  forever
                </option>
              </select>
              <ChevronDown className="w-3 h-3 pointer-events-none -ml-3.5 opacity-70" />
            </span>
          </span>
        </label>

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleCancel}
            className={`flex-1 h-10 rounded-full text-xs font-semibold cursor-pointer ios-press ${
              isDark
                ? 'bg-white/10 hover:bg-white/15 text-white'
                : 'bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black'
            }`}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="flex-1 h-10 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold cursor-pointer ios-press"
          >
            Proceed
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return { guardAction, ownerGuardModal: modal };
}
