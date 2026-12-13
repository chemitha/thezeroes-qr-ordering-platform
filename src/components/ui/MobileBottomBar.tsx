import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import GradualBlur from './GradualBlur';

export interface MobileBottomNavItem<T extends string> {
  id: T;
  label: string;
  icon: ReactNode;
  badge?: number;
}

interface MobileBottomBarProps<T extends string> {
  items: readonly MobileBottomNavItem<T>[];
  activeId: T;
  onSelect: (id: T) => void;
  layoutId?: string;
  ariaLabel?: string;
  trailingActions?: ReactNode;
  visibilityClass?: string;
}

/**
 * Reusable mobile floating liquid-glass bottom navigation bar with GradualBlur backdrop
 * and optional detached circular action buttons.
 */
export function MobileBottomBar<T extends string>({
  items,
  activeId,
  onSelect,
  layoutId = 'mobile-nav-pill',
  ariaLabel = 'Bottom navigation',
  trailingActions,
  visibilityClass = 'sm:hidden',
}: MobileBottomBarProps<T>) {
  return (
    <>
      <GradualBlur
        position="bottom"
        target="page"
        height="6rem"
        strength={1.5}
        layers={8}
        curve="ease-out"
        tint="var(--gb-bottom-tint)"
        autoHide
        zIndex={25}
        className={visibilityClass}
      />

      <div className={`${visibilityClass} fixed bottom-0 left-0 right-0 z-30 px-4 pt-2 safe-bottom pointer-events-none flex items-center justify-center gap-2.5`.trim()}>
        <nav
          aria-label={ariaLabel}
          className="ios-glass-pill rounded-full p-1.5 flex items-center gap-1 pointer-events-auto"
        >
          {items.map((item) => {
            const active = activeId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                className={`relative min-w-[68px] h-11 px-3.5 rounded-full flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ios-press ${
                  active ? 'text-[#007AFF]' : 'text-[#3C3C43]/75'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={layoutId}
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-full bg-black/8"
                  />
                )}
                <span className="relative z-10">{item.icon}</span>
                <span className="text-[10px] font-semibold relative z-10">{item.label}</span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="absolute top-1.5 right-3 z-10 min-w-[16px] h-4 px-1 rounded-full bg-[#34C759] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {trailingActions}
      </div>
    </>
  );
}
