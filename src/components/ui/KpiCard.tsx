import type { ReactNode } from 'react';

export type KpiTone = 'default' | 'blue' | 'purple' | 'amber' | 'green' | 'red';

interface KpiCardProps {
  label: string;
  value: ReactNode;
  subtitle?: string;
  tone?: KpiTone;
  active?: boolean;
  onClick?: () => void;
  className?: string;
}

const VALUE_TONE_CLASSES: Record<KpiTone, string> = {
  default: 'text-slate-950',
  blue: 'text-[#007AFF]',
  purple: 'text-[#9333EA]',
  amber: 'text-amber-600',
  green: 'text-[#16A34A]',
  red: 'text-[#FF3B30]',
};

/**
 * Reusable KPI metric card that can also act as a clickable chart-tab button.
 */
export function KpiCard({
  label,
  value,
  subtitle,
  tone = 'default',
  active = false,
  onClick,
  className = '',
}: KpiCardProps) {
  const baseClasses = `bg-white rounded-2xl p-4 sm:p-5 text-left transition-all border ${
    active
      ? 'border-[#007AFF] ring-2 ring-[#007AFF]/15'
      : 'border-black/8'
  } ${onClick ? 'hover:border-black/20 cursor-pointer ios-press' : ''} ${className}`.trim();

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={baseClasses}>
        <div className="text-xs font-medium text-slate-500">{label}</div>
        <div className={`text-2xl font-bold mt-1 tabular-nums ${VALUE_TONE_CLASSES[tone]}`}>
          {value}
        </div>
        {subtitle && (
          <div className="text-[11px] text-slate-500 mt-1 tabular-nums truncate">
            {subtitle}
          </div>
        )}
      </button>
    );
  }

  return (
    <div className={baseClasses}>
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={`text-2xl font-bold mt-1 tabular-nums ${VALUE_TONE_CLASSES[tone]}`}>
        {value}
      </div>
      {subtitle && (
        <div className="text-[11px] text-slate-500 mt-1 tabular-nums truncate">
          {subtitle}
        </div>
      )}
    </div>
  );
}
