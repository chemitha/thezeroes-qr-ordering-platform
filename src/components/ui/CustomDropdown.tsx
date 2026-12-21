import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';

export interface CustomDropdownOption {
  value: string;
  label: string;
  description?: string;
  icon?: ReactNode;
  disabled?: boolean;
  dividerBefore?: boolean;
  children?: CustomDropdownOption[];
}

export interface CustomDropdownProps {
  value: string;
  onChange: (value: string) => void;
  options: CustomDropdownOption[];
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
  id?: string;
  className?: string;
  menuClassName?: string;
  variant?: 'default' | 'pill' | 'inline';
  placement?: 'auto' | 'top' | 'bottom';
  align?: 'auto' | 'left' | 'right';
  maxHeight?: number;
  minMenuWidth?: number;
  maxMenuWidth?: number;
  dark?: boolean;
}

function findSelectedOption(
  options: CustomDropdownOption[],
  value: string,
): CustomDropdownOption | undefined {
  for (const opt of options) {
    if (opt.value === value && (!opt.children || opt.children.length === 0)) {
      return opt;
    }
    if (opt.children?.length) {
      const found = findSelectedOption(opt.children, value);
      if (found) return found;
    }
  }
  return options.find((o) => o.value === value);
}

/**
 * Context-aware accessible dropdown with smart viewport positioning,
 * scrollable max-height, icons, dividers, and nested submenus.
 */
export function CustomDropdown({
  value,
  onChange,
  options,
  placeholder = 'Select...',
  disabled = false,
  ariaLabel,
  id,
  className = '',
  menuClassName = '',
  variant = 'default',
  placement = 'auto',
  align = 'auto',
  maxHeight = 280,
  minMenuWidth = 190,
  maxMenuWidth = 340,
  dark,
}: CustomDropdownProps) {
  const [open, setOpen] = useState(false);
  const [submenuStack, setSubmenuStack] = useState<CustomDropdownOption[]>([]);
  const [highlightIdx, setHighlightIdx] = useState<number>(-1);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
    direction: 'top' | 'bottom';
  }>({
    top: 0,
    left: 0,
    width: minMenuWidth,
    maxHeight,
    direction: 'bottom',
  });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const activeOptions = useMemo(() => {
    if (submenuStack.length === 0) return options;
    return submenuStack[submenuStack.length - 1].children ?? options;
  }, [options, submenuStack]);

  const selectedOpt = useMemo(() => findSelectedOption(options, value), [options, value]);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;

    const desiredWidth = Math.min(
      Math.max(rect.width, minMenuWidth),
      Math.min(maxMenuWidth, vw - margin * 2),
    );

    let left = rect.left;
    if (align === 'right') {
      left = rect.right - desiredWidth;
    } else if (align === 'auto' && rect.left + desiredWidth > vw - margin) {
      left = rect.right - desiredWidth;
    }
    left = Math.max(margin, Math.min(left, vw - desiredWidth - margin));

    const spaceBelow = vh - rect.bottom - margin;
    const spaceAbove = rect.top - margin;

    let direction: 'top' | 'bottom' = 'bottom';
    if (placement === 'top') {
      direction = 'top';
    } else if (placement === 'bottom') {
      direction = 'bottom';
    } else {
      direction =
        spaceBelow >= Math.min(maxHeight, 180) || spaceBelow >= spaceAbove
          ? 'bottom'
          : 'top';
    }

    const availableVertical = direction === 'bottom' ? spaceBelow : spaceAbove;
    const clampedMaxHeight = Math.max(120, Math.min(maxHeight, availableVertical));

    const measuredHeight = menuRef.current
      ? Math.min(menuRef.current.scrollHeight, clampedMaxHeight)
      : Math.min(activeOptions.length * 40 + 16, clampedMaxHeight);

    const top =
      direction === 'bottom'
        ? Math.min(rect.bottom + 6, vh - measuredHeight - margin)
        : Math.max(margin, rect.top - measuredHeight - 6);

    setCoords({
      top,
      left,
      width: desiredWidth,
      maxHeight: clampedMaxHeight,
      direction,
    });
  }, [activeOptions.length, align, maxHeight, maxMenuWidth, minMenuWidth, placement]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, activeOptions.length, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const close = () => {
      setOpen(false);
      setSubmenuStack([]);
    };

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      close();
    };
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        close();
        triggerRef.current?.focus();
      }
    };
    const onScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      close();
    };

    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', close);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });

    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, updatePosition]);

  const handleToggle = () => {
    if (disabled) return;
    if (open) {
      setOpen(false);
      setSubmenuStack([]);
    } else {
      const idx = options.findIndex((o) => o.value === value && !o.disabled);
      setHighlightIdx(idx >= 0 ? idx : 0);
      setSubmenuStack([]);
      setOpen(true);
    }
  };

  const selectOption = (opt: CustomDropdownOption) => {
    if (opt.disabled) return;
    if (opt.children && opt.children.length > 0) {
      setSubmenuStack((prev) => [...prev, opt]);
      setHighlightIdx(0);
      return;
    }
    onChange(opt.value);
    setOpen(false);
    setSubmenuStack([]);
    triggerRef.current?.focus();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      handleToggle();
      return;
    }
    if (!open) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((i) => (i + 1) % Math.max(activeOptions.length, 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((i) => (i - 1 + activeOptions.length) % Math.max(activeOptions.length, 1));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setHighlightIdx(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setHighlightIdx(Math.max(activeOptions.length - 1, 0));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const target = activeOptions[highlightIdx];
      if (target) selectOption(target);
    } else if (e.key === 'ArrowLeft' && submenuStack.length > 0) {
      e.preventDefault();
      setSubmenuStack((prev) => prev.slice(0, -1));
      setHighlightIdx(0);
    }
  };

  const baseTriggerClass =
    variant === 'inline'
      ? `inline-flex items-center gap-1 font-semibold underline decoration-dashed underline-offset-4 cursor-pointer disabled:opacity-50 focus:outline-none`
      : variant === 'pill'
        ? `h-8 px-3 rounded-full border border-black/8 bg-[#F2F2F7] text-xs font-semibold text-black inline-flex items-center justify-between gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-[#007AFF]`
        : `w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm text-black inline-flex items-center justify-between gap-2 cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-[#007AFF]`;

  const isDarkMenu =
    dark ?? (typeof document !== 'undefined' && document.documentElement.classList.contains('dark'));

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={handleToggle}
        onKeyDown={handleKeyDown}
        className={`${baseTriggerClass} ${className}`.trim()}
      >
        <span className="inline-flex items-center gap-2 min-w-0 truncate">
          {selectedOpt?.icon && <span className="shrink-0">{selectedOpt.icon}</span>}
          <span className="truncate">{selectedOpt?.label ?? placeholder}</span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 opacity-65 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={menuRef}
                role="listbox"
                aria-label={ariaLabel ?? 'Options'}
                initial={{
                  opacity: 0,
                  scale: 0.95,
                  y: coords.direction === 'bottom' ? -6 : 6,
                }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{
                  opacity: 0,
                  scale: 0.95,
                  y: coords.direction === 'bottom' ? -4 : 4,
                }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  position: 'fixed',
                  top: coords.top,
                  left: coords.left,
                  width: coords.width,
                  maxHeight: coords.maxHeight,
                  transformOrigin:
                    coords.direction === 'bottom' ? 'top center' : 'bottom center',
                }}
                className={`z-[120] overflow-y-auto overscroll-contain rounded-2xl border p-1.5 shadow-[0_14px_40px_rgba(0,0,0,0.18)] backdrop-blur-xl ${
                  isDarkMenu
                    ? '!bg-[#1C1C1E]/95 border-white/15 !text-[#F5F5F7]'
                    : '!bg-white/95 border-black/10 !text-black'
                } ${menuClassName}`.trim()}
              >
            {submenuStack.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSubmenuStack((prev) => prev.slice(0, -1));
                  setHighlightIdx(0);
                }}
                className={`w-full px-2.5 py-2 mb-1 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer border-b ${
                  isDarkMenu
                    ? 'text-[#0A84FF] hover:bg-white/8 border-white/10'
                    : 'text-[#007AFF] hover:bg-[#F2F2F7] border-black/6'
                }`}
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span className="truncate">
                  Back · {submenuStack[submenuStack.length - 1].label}
                </span>
              </button>
            )}

            {activeOptions.length === 0 ? (
              <div className="px-3 py-4 text-xs text-center opacity-60">No options</div>
            ) : (
              activeOptions.map((opt, idx) => {
                const isSelected = opt.value === value && !opt.children?.length;
                const isHighlighted = idx === highlightIdx;
                const hasSubmenu = Boolean(opt.children && opt.children.length > 0);
                return (
                  <div key={`${opt.value}-${idx}`}>
                    {opt.dividerBefore && (
                      <div
                        className={`my-1 h-px ${
                          isDarkMenu ? 'bg-white/10' : 'bg-black/8'
                        }`}
                      />
                    )}
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      aria-disabled={opt.disabled}
                      disabled={opt.disabled}
                      onMouseEnter={() => setHighlightIdx(idx)}
                      onClick={() => selectOption(opt)}
                      className={`w-full px-2.5 py-2 rounded-xl text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        isSelected
                          ? isDarkMenu
                            ? 'bg-[#0A84FF]/20 text-[#60A5FA] font-semibold'
                            : 'bg-[#007AFF]/10 text-[#007AFF] font-semibold'
                          : isHighlighted
                            ? isDarkMenu
                              ? 'bg-white/10 !text-white'
                              : '!bg-[#F2F2F7] !text-black'
                            : isDarkMenu
                              ? '!text-[#F5F5F7] hover:bg-white/8'
                              : '!text-black hover:!bg-[#F2F2F7]/70'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {opt.icon && <span className="shrink-0">{opt.icon}</span>}
                        <div className="min-w-0">
                          <div className="truncate">{opt.label}</div>
                          {opt.description && (
                            <div className="text-[11px] opacity-65 truncate">
                              {opt.description}
                            </div>
                          )}
                        </div>
                      </div>
                      {hasSubmenu ? (
                        <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-60" />
                      ) : isSelected ? (
                        <Check className="w-3.5 h-3.5 shrink-0" />
                      ) : null}
                    </button>
                  </div>
                );
              })
            )}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
