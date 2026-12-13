import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

export interface DirectoryRowItem {
  id: string;
  label: string;
  subtitle?: string;
  icon: ReactNode;
  iconBgClass?: string;
  badge?: string | number;
  badgeTone?: 'neutral' | 'blue' | 'purple' | 'red' | 'amber' | 'green';
  onClick: () => void;
}

export interface DirectoryGroup {
  title: string;
  items: readonly DirectoryRowItem[];
}

interface DirectoryListProps {
  groups: readonly DirectoryGroup[];
}

const BADGE_CLASSES = {
  neutral: 'bg-[#767680]/12 text-[#3C3C43]',
  blue: 'bg-[#007AFF]/12 text-[#007AFF]',
  purple: 'bg-[#9333EA]/12 text-[#9333EA]',
  red: 'bg-[#FF3B30] text-white',
  amber: 'bg-[#FF9500]/15 text-[#B45309]',
  green: 'bg-[#34C759]/15 text-[#15803D]',
} as const;

/**
 * Notion Mobile-inspired grouped directory list for workspaces with >5 destinations.
 */
export function DirectoryList({ groups }: DirectoryListProps) {
  return (
    <div className="space-y-5">
      {groups.map((group) => (
        <section key={group.title} className="space-y-1.5">
          <h3 className="px-1 text-[12px] font-semibold uppercase tracking-[0.04em] text-[#3C3C43]/65">
            {group.title}
          </h3>
          <div className="bg-white rounded-2xl border border-black/6 divide-y divide-black/6 overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
            {group.items.map((item) => {
              const badgeClass = BADGE_CLASSES[item.badgeTone ?? 'neutral'];
              const showBadge =
                item.badge !== undefined &&
                item.badge !== null &&
                item.badge !== '' &&
                item.badge !== 0;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  className="w-full min-h-[54px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#F2F2F7]/65 active:bg-[#F2F2F7] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 ${
                        item.iconBgClass ?? 'bg-[#F2F2F7] text-black'
                      }`}
                    >
                      {item.icon}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[15px] font-semibold text-black truncate">
                        {item.label}
                      </div>
                      {item.subtitle && (
                        <div className="text-[12px] text-[#3C3C43]/65 truncate">
                          {item.subtitle}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {showBadge && (
                      <span
                        className={`min-w-[22px] h-6 px-2 rounded-full text-[12px] font-bold inline-flex items-center justify-center tabular-nums ${badgeClass}`}
                      >
                        {item.badge}
                      </span>
                    )}
                    <ChevronRight className="w-4 h-4 text-[#3C3C43]/40" />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
