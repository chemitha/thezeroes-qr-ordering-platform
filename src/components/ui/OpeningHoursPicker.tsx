import { Clock } from 'lucide-react';

interface OpeningHoursPickerProps {
  value: string;
  onChange: (formatted: string) => void;
  disabled?: boolean;
  className?: string;
}

function to24Hour(time12: string, fallback: string): string {
  const m = time12.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return fallback;
  let hh = Number(m[1]);
  const mm = m[2];
  const period = m[3].toUpperCase();
  if (period === 'AM' && hh === 12) hh = 0;
  if (period === 'PM' && hh < 12) hh += 12;
  return `${String(hh).padStart(2, '0')}:${mm}`;
}

function to12Hour(time24: string): string {
  const [hStr, mStr] = time24.split(':');
  const hhRaw = Number(hStr);
  const mm = mStr ?? '00';
  if (Number.isNaN(hhRaw)) return '08:00 AM';
  const period = hhRaw >= 12 ? 'PM' : 'AM';
  const hh12 = hhRaw % 12 === 0 ? 12 : hhRaw % 12;
  return `${String(hh12).padStart(2, '0')}:${mm} ${period}`;
}

function parseOpeningHours(value: string): { is24h: boolean; openTime: string; closeTime: string } {
  const clean = (value || '').trim();
  if (/24\s*hours?|24\/7|always/i.test(clean)) {
    return { is24h: true, openTime: '00:00', closeTime: '23:59' };
  }
  const parts = clean.split(/\s*[–—-]\s*/);
  if (parts.length === 2) {
    return {
      is24h: false,
      openTime: to24Hour(parts[0], '08:00'),
      closeTime: to24Hour(parts[1], '22:00'),
    };
  }
  return { is24h: false, openTime: '08:00', closeTime: '22:00' };
}

export function OpeningHoursPicker({
  value,
  onChange,
  disabled = false,
  className = '',
}: OpeningHoursPickerProps) {
  const { is24h, openTime, closeTime } = parseOpeningHours(value);

  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        {is24h ? (
          <div className="flex-1 min-w-[200px] h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm flex items-center gap-2 text-black">
            <Clock className="w-3.5 h-3.5 text-[#007AFF] shrink-0" />
            <span className="font-medium">Open 24 Hours</span>
          </div>
        ) : (
          <div className="flex-1 min-w-[240px] flex flex-wrap sm:flex-nowrap items-center gap-2">
            <input
              type="time"
              aria-label="Opening time"
              disabled={disabled}
              value={openTime}
              onChange={(e) => {
                const nextOpen = e.target.value || '08:00';
                onChange(`${to12Hour(nextOpen)} – ${to12Hour(closeTime)}`);
              }}
              className="flex-1 min-w-[126px] h-10 px-3 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm tabular-nums disabled:opacity-70 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
            />
            <span className="text-xs font-medium text-[#3C3C43]/60 shrink-0">to</span>
            <input
              type="time"
              aria-label="Closing time"
              disabled={disabled}
              value={closeTime}
              onChange={(e) => {
                const nextClose = e.target.value || '22:00';
                onChange(`${to12Hour(openTime)} – ${to12Hour(nextClose)}`);
              }}
              className="flex-1 min-w-[126px] h-10 px-3 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm tabular-nums disabled:opacity-70 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
            />
          </div>
        )}
        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            onChange(is24h ? `${to12Hour('08:00')} – ${to12Hour('22:00')}` : 'Open 24 Hours')
          }
          className={`h-10 px-3.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer shrink-0 disabled:opacity-60 disabled:cursor-not-allowed ${
            is24h
              ? 'bg-[#007AFF] text-white'
              : 'bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[#3C3C43] border border-black/6'
          }`}
        >
          24h
        </button>
      </div>
    </div>
  );
}
