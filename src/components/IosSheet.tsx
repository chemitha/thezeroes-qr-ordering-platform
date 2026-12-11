import { useEffect, type ReactNode } from 'react';
import {
  AnimatePresence,
  motion,
  useDragControls,
  type PanInfo,
} from 'motion/react';

interface IosSheetProps {
  open: boolean;
  onClose: () => void;
  ariaLabel: string;
  maxWidthClass?: string;
  showGrabber?: boolean;
  overlayGrabber?: boolean;
  children: ReactNode;
}

/**
 * Native iOS-style bottom sheet (mobile) / pop-up dialog (desktop) with
 * backdrop blur fade, spring slide-up, and drag-down grabber-to-close.
 */
export function IosSheet({
  open,
  onClose,
  ariaLabel,
  maxWidthClass = 'sm:max-w-lg',
  showGrabber = true,
  overlayGrabber = false,
  children,
}: IosSheetProps) {
  const dragControls = useDragControls();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const handleDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.y > 100 || info.velocity.y > 420) {
      onClose();
    }
  };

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
          transition={{ duration: 0.22 }}
          onClick={onClose}
          className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[3px] flex items-end sm:items-center justify-center sm:p-4"
        >
          <motion.div
            initial={{ y: '100%', scale: 0.96, opacity: 0.9 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: '100%', scale: 0.96, opacity: 0 }}
            transition={{
              type: 'spring',
              stiffness: 380,
              damping: 36,
              mass: 0.9,
            }}
            drag="y"
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0 }}
            dragElastic={{ top: 0.06, bottom: 0.55 }}
            onDragEnd={handleDragEnd}
            onClick={(e) => e.stopPropagation()}
            className={`bg-white w-full ${maxWidthClass} rounded-t-[24px] sm:rounded-[22px] max-h-[90vh] flex flex-col overflow-hidden relative ios-shadow-float`}
          >
            {showGrabber && (
              <div
                onPointerDown={(e) => dragControls.start(e)}
                title="Drag down to close"
                className={
                  overlayGrabber
                    ? 'sm:hidden absolute top-0 inset-x-0 z-20 flex justify-center pt-2 pb-4 cursor-grab active:cursor-grabbing touch-none'
                    : 'sm:hidden flex justify-center pt-2.5 pb-1.5 cursor-grab active:cursor-grabbing touch-none shrink-0'
                }
              >
                <div
                  className={`w-10 h-[5px] rounded-full ${
                    overlayGrabber ? 'bg-white/85 shadow-xs' : 'bg-[#C6C6C8]'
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
