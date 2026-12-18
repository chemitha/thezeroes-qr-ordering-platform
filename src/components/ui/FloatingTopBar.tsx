import type { ReactNode } from 'react';
import GradualBlur from './GradualBlur';

interface FloatingTopBarProps {
  left?: ReactNode;
  right?: ReactNode;
  maxWidthClass?: string;
  blurHeight?: string;
  blurTint?: string;
  visibilityClass?: string;
}

/**
 * Reusable pinned top navbar with GradualBlur backdrop on scroll.
 */
export function FloatingTopBar({
  left,
  right,
  maxWidthClass = 'max-w-3xl',
  blurHeight = '5.5rem',
  blurTint = 'var(--gb-top-tint)',
  visibilityClass = '',
}: FloatingTopBarProps) {
  return (
    <>
      <GradualBlur
        position="top"
        target="page"
        height={blurHeight}
        strength={1.5}
        layers={8}
        curve="ease-out"
        tint={blurTint}
        autoHide
        zIndex={25}
        className={visibilityClass}
      />
      <div className={`${visibilityClass} sticky top-0 left-0 right-0 z-30 h-0 overflow-visible safe-top pointer-events-none`.trim()}>
        <div
          className={`${maxWidthClass} mx-auto px-4 pt-3 flex items-center justify-between gap-3 pointer-events-auto`}
        >
          <div className="flex items-center gap-2">{left}</div>
          <div className="flex items-center gap-2">{right}</div>
        </div>
      </div>
    </>
  );
}
