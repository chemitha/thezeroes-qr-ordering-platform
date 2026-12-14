import { Moon, Sun } from 'lucide-react';
import type { ThemePreference } from '../../shared/types';

interface ThemeSwitchProps {
  theme: ThemePreference;
  onToggle: (next: ThemePreference) => void;
  compact?: boolean;
  className?: string;
}

/**
 * Reusable Light / Dark theme toggle pill.
 */
export function ThemeSwitch({
  theme,
  onToggle,
  compact = false,
  className = '',
}: ThemeSwitchProps) {
  const isDark = theme === 'dark';
  return (
    <button
      type="button"
      onClick={() => onToggle(isDark ? 'light' : 'dark')}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      className={`h-9 ${
        compact ? 'w-9 justify-center' : 'px-3 gap-1.5'
      } rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-semibold inline-flex items-center cursor-pointer ios-press shrink-0 ${className}`.trim()}
    >
      {isDark ? (
        <Sun className="w-4 h-4 text-[#FF9500]" />
      ) : (
        <Moon className="w-4 h-4 text-current opacity-85" />
      )}
      {!compact && <span>{isDark ? 'Light' : 'Dark'}</span>}
    </button>
  );
}
