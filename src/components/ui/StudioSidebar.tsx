import type { ReactNode } from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';

export interface StudioSidebarItem<T extends string> {
  id: T;
  label: string;
  icon: ReactNode;
  badge?: number;
  badgeTone?: 'blue' | 'red' | 'amber' | 'green';
}

interface StudioSidebarProps<T extends string> {
  title: string;
  subtitle?: string;
  items: readonly StudioSidebarItem<T>[];
  activeId: T;
  onSelect: (id: T) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  footer?: ReactNode;
}

const BADGE_TONES = {
  blue: 'bg-[#007AFF] text-white',
  red: 'bg-[#FF3B30] text-white',
  amber: 'bg-[#FF9500] text-white',
  green: 'bg-[#34C759] text-white',
} as const;

/**
 * YouTube Studio-inspired collapsible desktop sidebar (256px expanded <-> 72px icon rail).
 */
export function StudioSidebar<T extends string>({
  title,
  subtitle,
  items,
  activeId,
  onSelect,
  collapsed,
  onToggleCollapse,
  footer,
}: StudioSidebarProps<T>) {
  const initials = title
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('') || 'TZ';

  return (
    <aside
      onClick={collapsed ? onToggleCollapse : undefined}
      title={collapsed ? 'Click empty space to expand sidebar' : undefined}
      className={`${
        collapsed ? 'w-[72px] cursor-col-resize' : 'w-64'
      } h-full overflow-y-auto ios-glass border-r-[0.5px] border-[#C6C6C8] hidden lg:flex flex-col justify-between shrink-0 transition-[width] duration-200 ease-out no-print`}
    >
      <div className="min-w-0">
        <div
          className={`h-16 px-3.5 border-b-[0.5px] border-[#C6C6C8]/80 flex items-center ${
            collapsed ? 'justify-center' : 'justify-between gap-2'
          }`}
        >
          {collapsed ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleCollapse();
              }}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="group relative w-9 h-9 rounded-full flex items-center justify-center cursor-pointer ios-press shrink-0"
            >
              <span className="w-9 h-9 rounded-full bg-[#007AFF] text-white text-xs font-bold flex items-center justify-center transition-opacity duration-150 group-hover:opacity-0">
                {initials}
              </span>
              <span className="absolute inset-0 rounded-[10px] bg-[#767680]/12 flex items-center justify-center text-[#3C3C43] hover:text-black opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                <PanelLeftOpen className="w-4 h-4" />
              </span>
            </button>
          ) : (
            <>
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-full bg-[#007AFF] text-white text-xs font-bold flex items-center justify-center shrink-0">
                  {initials}
                </div>
                <div className="min-w-0">
                  <div className="text-[14px] font-bold tracking-[-0.01em] text-black truncate">
                    {title}
                  </div>
                  {subtitle && (
                    <div className="text-[11px] text-[#3C3C43]/65 truncate">{subtitle}</div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleCollapse();
                }}
                aria-label="Collapse sidebar"
                title="Collapse sidebar"
                className="w-8 h-8 rounded-[10px] hover:bg-[#767680]/12 flex items-center justify-center text-[#3C3C43] hover:text-black cursor-pointer shrink-0 ios-press"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            </>
          )}
        </div>

        <nav aria-label="Primary sidebar navigation" className="p-2.5 space-y-1">
          {items.map((item) => {
            const active = activeId === item.id;
            const tone = BADGE_TONES[item.badgeTone ?? 'blue'];
            return (
              <button
                key={item.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect(item.id);
                }}
                title={collapsed ? item.label : undefined}
                className={`relative w-full h-10 px-3 rounded-[10px] text-[14px] font-semibold flex items-center ${
                  collapsed ? 'justify-center' : 'justify-between'
                } gap-2.5 transition-colors cursor-pointer ios-press ${
                  active
                    ? 'bg-[#007AFF]/12 text-[#007AFF]'
                    : 'text-[#3C3C43] hover:bg-[#767680]/10 hover:text-black'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span className="shrink-0">{item.icon}</span>
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span
                    className={`${
                      collapsed ? 'absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 text-[10px]' : 'min-w-[20px] h-5 px-1.5 text-[11px]'
                    } rounded-full font-bold inline-flex items-center justify-center tabular-nums ${tone}`}
                  >
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {footer && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="p-2.5 border-t-[0.5px] border-[#C6C6C8]/80 space-y-1.5 cursor-default"
        >
          {footer}
        </div>
      )}
    </aside>
  );
}
