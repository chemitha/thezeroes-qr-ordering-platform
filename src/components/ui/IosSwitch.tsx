import { useState } from 'react';
import { Loader2 } from 'lucide-react';

interface IosSwitchProps {
  checked: boolean;
  onToggle: () => void | Promise<unknown>;
  disabled?: boolean;
  loading?: boolean;
  ariaLabel: string;
}

/**
 * Reusable Apple HIG 51x31pt toggle switch with built-in async spinner & multi-click lock.
 */
export function IosSwitch({
  checked,
  onToggle,
  disabled = false,
  loading = false,
  ariaLabel,
}: IosSwitchProps) {
  const [pending, setPending] = useState(false);
  const isBusy = loading || pending;

  const handleClick = () => {
    if (disabled || isBusy) return;
    try {
      const result = onToggle();
      if (result && typeof (result as Promise<unknown>).then === 'function') {
        setPending(true);
        void Promise.resolve(result).finally(() => setPending(false));
      }
    } catch {
      setPending(false);
    }
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-busy={isBusy}
      aria-label={ariaLabel}
      disabled={disabled || isBusy}
      onClick={handleClick}
      className={`relative inline-flex w-[51px] h-[31px] shrink-0 rounded-full p-[2px] transition-colors duration-200 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
        checked ? 'bg-[#34C759]' : 'bg-[#E9E9EA] dark:bg-[#3A3A3C]'
      }`}
    >
      <span
        className={`flex items-center justify-center w-[27px] h-[27px] rounded-full bg-white shadow-sm transform transition-transform duration-200 ${
          checked ? 'translate-x-[20px]' : 'translate-x-0'
        }`}
      >
        {isBusy && (
          <Loader2
            className={`w-3.5 h-3.5 animate-spin ${
              checked ? 'text-[#34C759]' : 'text-slate-500'
            }`}
          />
        )}
      </span>
    </button>
  );
}
