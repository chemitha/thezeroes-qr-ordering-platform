import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle } from 'lucide-react';

export type TooltipPlacement = 'auto' | 'top' | 'bottom' | 'left' | 'right';

export interface TooltipProps {
  content: ReactNode;
  placement?: TooltipPlacement;
  maxWidth?: number;
  maxHeight?: number;
  ariaLabel?: string;
  children?: ReactNode;
  className?: string;
}

interface ComputedCoords {
  top: number;
  left: number;
  resolvedPlacement: Exclude<TooltipPlacement, 'auto'>;
  maxWidth: number;
  maxHeight: number;
}

/**
 * Content- & viewport-aware Tooltip (`(!)` trigger by default).
 * Supports `auto` (default) or manual `top | bottom | left | right` placement;
 * if a manual direction overflows the viewport, it automatically switches to
 * content-aware placement so it never clips off-screen.
 */
export function Tooltip({
  content,
  placement = 'auto',
  maxWidth = 280,
  maxHeight = 220,
  ariaLabel = 'More information',
  children,
  className = '',
}: TooltipProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [coords, setCoords] = useState<ComputedCoords | null>(null);

  const clearCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const openNow = () => {
    clearCloseTimer();
    setOpen(true);
  };

  const scheduleClose = () => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => setOpen(false), 120);
  };

  const computePosition = useCallback(() => {
    const trig = triggerRef.current;
    const tip = tipRef.current;
    if (!trig || !tip) return;

    const PAD = 8;
    const GAP = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const tr = trig.getBoundingClientRect();

    const effectiveMaxW = Math.min(maxWidth, vw - PAD * 2);
    const effectiveMaxH = Math.min(maxHeight, vh - PAD * 2);

    const tipRect = tip.getBoundingClientRect();
    const tw = Math.min(tipRect.width || effectiveMaxW, effectiveMaxW);
    const th = Math.min(tipRect.height || 64, effectiveMaxH);

    const spaceTop = tr.top - PAD - GAP;
    const spaceBottom = vh - tr.bottom - PAD - GAP;
    const spaceLeft = tr.left - PAD - GAP;
    const spaceRight = vw - tr.right - PAD - GAP;

    const fits: Record<Exclude<TooltipPlacement, 'auto'>, boolean> = {
      top: spaceTop >= th,
      bottom: spaceBottom >= th,
      left: spaceLeft >= tw,
      right: spaceRight >= tw,
    };

    let chosen: Exclude<TooltipPlacement, 'auto'>;
    if (placement !== 'auto' && fits[placement]) {
      chosen = placement;
    } else {
      // Content-aware auto selection (or fallback when manual placement overflows)
      if (fits.top) chosen = 'top';
      else if (fits.bottom) chosen = 'bottom';
      else if (fits.right) chosen = 'right';
      else if (fits.left) chosen = 'left';
      else {
        const ranked: Array<[Exclude<TooltipPlacement, 'auto'>, number]> = [
          ['top', spaceTop],
          ['bottom', spaceBottom],
          ['right', spaceRight],
          ['left', spaceLeft],
        ];
        ranked.sort((a, b) => b[1] - a[1]);
        chosen = ranked[0][0];
      }
    }

    let top = 0;
    let left = 0;

    if (chosen === 'top') {
      top = tr.top - GAP - th;
      left = tr.left + tr.width / 2 - tw / 2;
    } else if (chosen === 'bottom') {
      top = tr.bottom + GAP;
      left = tr.left + tr.width / 2 - tw / 2;
    } else if (chosen === 'left') {
      top = tr.top + tr.height / 2 - th / 2;
      left = tr.left - GAP - tw;
    } else {
      top = tr.top + tr.height / 2 - th / 2;
      left = tr.right + GAP;
    }

    // Clamp cleanly inside viewport bounds
    left = Math.max(PAD, Math.min(left, vw - tw - PAD));
    top = Math.max(PAD, Math.min(top, vh - th - PAD));

    setCoords({
      top,
      left,
      resolvedPlacement: chosen,
      maxWidth: effectiveMaxW,
      maxHeight: effectiveMaxH,
    });
  }, [maxHeight, maxWidth, placement]);

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    computePosition();
    const raf = window.requestAnimationFrame(computePosition);
    return () => window.cancelAnimationFrame(raf);
  }, [open, content, computePosition]);

  useEffect(() => {
    if (!open) return;
    const onScrollOrResize = () => {
      window.requestAnimationFrame(computePosition);
    };
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !triggerRef.current?.contains(target) &&
        !tipRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open, computePosition]);

  useEffect(() => () => clearCloseTimer(), []);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onMouseEnter={openNow}
        onMouseLeave={scheduleClose}
        onFocus={openNow}
        onBlur={scheduleClose}
        onClick={() => setOpen((v) => !v)}
        className={
          children
            ? `inline-flex items-center cursor-pointer ${className}`
            : `inline-flex items-center justify-center w-4 h-4 rounded-full text-[#3C3C43]/70 hover:text-[#007AFF] hover:bg-[#007AFF]/10 transition-colors cursor-pointer align-middle ${className}`
        }
      >
        {children ?? <AlertCircle className="w-3.5 h-3.5" />}
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={tipRef}
                role="tooltip"
                onMouseEnter={openNow}
                onMouseLeave={scheduleClose}
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.14 }}
                style={{
                  position: 'fixed',
                  top: coords ? coords.top : -9999,
                  left: coords ? coords.left : -9999,
                  maxWidth: coords ? coords.maxWidth : maxWidth,
                  maxHeight: coords ? coords.maxHeight : maxHeight,
                  visibility: coords ? 'visible' : 'hidden',
                }}
                className="z-[9999] overflow-y-auto rounded-2xl bg-[#1C1C1E] text-white border border-white/15 px-3.5 py-2.5 text-[11px] leading-relaxed shadow-xl"
              >
                {content}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
