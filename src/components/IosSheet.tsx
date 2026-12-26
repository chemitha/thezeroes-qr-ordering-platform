import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  animate,
  AnimatePresence,
  motion,
  useDragControls,
  useMotionValue,
  type PanInfo,
} from 'motion/react';
import { useAnimationTier } from '../utils/perfTier';

interface IosSheetProps {
  open: boolean;
  onClose: () => void;
  ariaLabel: string;
  maxWidthClass?: string;
  showGrabber?: boolean;
  overlayGrabber?: boolean;
  dark?: boolean;
  children: ReactNode;
}

const SKIRT_HEIGHT = 84;

// Shared sheet stack so closing one IosSheet while opening another (e.g. Go Live -> Passkey step-up)
// never triggers a stale async `window.history.back()` popstate that immediately closes the new sheet.
interface SheetStackEntry {
  id: number;
  onClose: () => void;
}
let nextSheetId = 1;
const activeSheetStack: SheetStackEntry[] = [];
let hasSheetHistoryGuard = false;
let pendingProgrammaticBacks = 0;
let popstateListenerAttached = false;

function ensureSheetPopstateListener() {
  if (popstateListenerAttached || typeof window === 'undefined') return;
  popstateListenerAttached = true;
  window.addEventListener('popstate', () => {
    if (pendingProgrammaticBacks > 0) {
      pendingProgrammaticBacks -= 1;
      return;
    }
    if (activeSheetStack.length === 0) {
      hasSheetHistoryGuard = false;
      return;
    }
    const top = activeSheetStack.pop()!;
    hasSheetHistoryGuard = false;
    if (activeSheetStack.length > 0) {
      window.history.pushState({ ...(window.history.state ?? {}), __iosSheet: true }, '');
      hasSheetHistoryGuard = true;
    }
    top.onClose();
  });
}

function registerSheetInStack(onClose: () => void): number {
  const id = nextSheetId++;
  activeSheetStack.push({ id, onClose });
  if (typeof window !== 'undefined') {
    ensureSheetPopstateListener();
    if (!hasSheetHistoryGuard) {
      window.history.pushState({ ...(window.history.state ?? {}), __iosSheet: true }, '');
      hasSheetHistoryGuard = true;
    }
  }
  return id;
}

function unregisterSheetFromStack(id: number) {
  const idx = activeSheetStack.findIndex((entry) => entry.id === id);
  if (idx !== -1) {
    activeSheetStack.splice(idx, 1);
  }
  // Defer history.back() so a sibling IosSheet opening in the same commit can claim the guard
  queueMicrotask(() => {
    if (activeSheetStack.length === 0 && hasSheetHistoryGuard && typeof window !== 'undefined') {
      hasSheetHistoryGuard = false;
      pendingProgrammaticBacks += 1;
      window.history.back();
    }
  });
}

/**
 * Native iOS-style bottom sheet on mobile (slide-up + pull-down-to-close)
 * and blur-in / blur-out centered dialog on desktop, with background scroll lock.
 */
export function IosSheet({
  open,
  onClose,
  ariaLabel,
  maxWidthClass = 'sm:max-w-lg',
  showGrabber = true,
  overlayGrabber = false,
  dark = false,
  children,
}: IosSheetProps) {
  const dragControls = useDragControls();
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const overlayDownYRef = useRef<number>(0);
  const overlayDraggedRef = useRef<boolean>(false);
  const closingFromDragRef = useRef<boolean>(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const y = useMotionValue(0);
  const animTier = useAnimationTier();
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 640px)').matches : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 640px)');
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  // Single unified slide-up animation on open (adapted to measured device FPS)
  useLayoutEffect(() => {
    if (!open || isDesktop) {
      y.set(0);
      return;
    }
    closingFromDragRef.current = false;
    if (animTier === 'low') {
      y.set(0);
      return;
    }
    const startY = typeof window !== 'undefined' ? window.innerHeight : 700;
    y.set(animTier === 'medium' ? Math.min(startY, 260) : startY);
    const controls = animate(y, 0, {
      duration: animTier === 'medium' ? 0.2 : 0.3,
      ease: [0.32, 0.72, 0, 1],
    });
    return () => controls.stop();
  }, [open, isDesktop, y, animTier]);

  // Lock background page scroll while any sheet/modal is open
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    const prevOverscroll = document.body.style.overscrollBehavior;
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const top = activeSheetStack[activeSheetStack.length - 1];
        if (!top || top.id === sheetId) onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKey);

    const sheetId = registerSheetInStack(() => onCloseRef.current());

    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.overscrollBehavior = prevOverscroll;
      window.removeEventListener('keydown', onKey);
      unregisterSheetFromStack(sheetId);
    };
  }, [open]);

  const handleDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.y > 65 || info.velocity.y > 280) {
      closingFromDragRef.current = true;
      const targetY = typeof window !== 'undefined' ? window.innerHeight : 700;
      void animate(y, targetY, {
        duration: 0.22,
        ease: [0.32, 0.72, 0, 1],
      }).then(() => {
        onClose();
      });
    } else {
      animate(y, 0, { type: 'spring', stiffness: 420, damping: 34 });
    }
  };

  // Start drag from non-scrollable areas, or from scrollable areas only if they don't overflow
  const handleSheetPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDesktop) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, textarea, select, a, [role="button"]')) {
      return;
    }
    const scrollable = target?.closest('.overflow-y-auto') as HTMLElement | null;
    if (!scrollable) {
      dragControls.start(e);
      return;
    }
    const hasOverflow = scrollable.scrollHeight > scrollable.clientHeight + 2;
    if (!hasOverflow) {
      dragControls.start(e);
    }
  };

  const exitY = typeof window !== 'undefined' ? window.innerHeight : 700;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={
            isDesktop
              ? { duration: animTier === 'low' ? 0.12 : 0.18 }
              : {
                  duration: animTier === 'low' ? 0.12 : animTier === 'medium' ? 0.18 : 0.24,
                  ease: [0.32, 0.72, 0, 1],
                }
          }
          onPointerDown={(e) => {
            if (isDesktop || e.target !== e.currentTarget) return;
            overlayDownYRef.current = e.clientY;
            overlayDraggedRef.current = false;
            dragControls.start(e);
          }}
          onPointerMove={(e) => {
            if (isDesktop) return;
            if (Math.abs(e.clientY - overlayDownYRef.current) > 6) {
              overlayDraggedRef.current = true;
            }
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget && !overlayDraggedRef.current) {
              onClose();
            }
            overlayDraggedRef.current = false;
          }}
          className={`fixed inset-0 !m-0 z-50 ${
            animTier === 'high' && isDesktop
              ? 'bg-black/45 backdrop-blur-[4px]'
              : animTier === 'high'
                ? 'bg-black/50 backdrop-blur-[2px]'
                : 'bg-black/55'
          } flex items-end sm:items-center justify-center sm:p-4 touch-none`}
        >
          <motion.div
            ref={sheetRef}
            style={
              isDesktop
                ? { willChange: 'transform, opacity' }
                : { y, willChange: 'transform' }
            }
            initial={
              isDesktop
                ? animTier === 'high'
                  ? { opacity: 0, scale: 0.96, filter: 'blur(10px)' }
                  : { opacity: 0, scale: 0.97 }
                : false
            }
            animate={
              isDesktop
                ? animTier === 'high'
                  ? { opacity: 1, scale: 1, filter: 'blur(0px)' }
                  : { opacity: 1, scale: 1 }
                : undefined
            }
            exit={
              isDesktop
                ? animTier === 'high'
                  ? { opacity: 0, scale: 0.96, filter: 'blur(10px)' }
                  : { opacity: 0, scale: 0.97 }
                : animTier === 'low'
                  ? { opacity: 0, transition: { duration: 0.12 } }
                  : {
                      y: exitY,
                      transition: {
                        duration: animTier === 'medium' ? 0.18 : 0.24,
                        ease: [0.32, 0.72, 0, 1],
                      },
                    }
            }
            transition={
              isDesktop
                ? { duration: animTier === 'low' ? 0.12 : 0.2, ease: [0.22, 1, 0.36, 1] }
                : undefined
            }
            drag={isDesktop ? false : 'y'}
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0 }}
            dragElastic={{ top: 0.45, bottom: 0 }}
            transformTemplate={({ y: latestY }) => {
              if (isDesktop) return 'none';
              const num =
                typeof latestY === 'string' ? parseFloat(latestY) : Number(latestY ?? 0);
              if (!Number.isFinite(num)) return 'translateY(0px)';
              if (num >= 0) return `translateY(${num}px)`;
              const pulled = -num;
              const damped = -SKIRT_HEIGHT * (pulled / (pulled + SKIRT_HEIGHT));
              return `translateY(${damped.toFixed(2)}px)`;
            }}
            onDragEnd={handleDragEnd}
            onPointerDown={handleSheetPointerDown}
            onClick={(e) => e.stopPropagation()}
            className={`${dark ? 'bg-[#0b0d14] border border-white/12 text-zinc-100' : 'bg-white'} w-full ${maxWidthClass} rounded-t-[24px] sm:rounded-[22px] max-h-[90vh] pb-[84px] -mb-[84px] sm:pb-0 sm:mb-0 flex flex-col overflow-hidden relative ios-shadow-float touch-auto`}
          >
            {showGrabber && (
              <div
                onPointerDown={(e) => {
                  if (!isDesktop) dragControls.start(e);
                }}
                title="Pull down to close"
                className={
                  overlayGrabber
                    ? 'sm:hidden absolute top-0 inset-x-0 z-20 flex justify-center pt-2 pb-5 cursor-grab active:cursor-grabbing touch-none'
                    : 'sm:hidden flex justify-center pt-2.5 pb-2 cursor-grab active:cursor-grabbing touch-none shrink-0'
                }
              >
                <div
                  className={`w-10 h-[5px] rounded-full ${
                    overlayGrabber
                      ? 'bg-white/90 shadow-xs'
                      : dark
                        ? 'bg-white/25'
                        : 'bg-[#C6C6C8]'
                  }`}
                />
              </div>
            )}
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
