import { CheckCircle2, AlertCircle, Undo2, X } from 'lucide-react';

interface StatusBannerProps {
  message: string;
  tone?: 'info' | 'error';
  onDismiss?: () => void;
  undoLabel?: string;
  undoBusy?: boolean;
  onUndo?: () => void;
  className?: string;
}

/**
 * Clean status & alert banner matching iOS/Studio UI in both Light and Dark themes.
 */
export function StatusBanner({
  message,
  tone = 'info',
  onDismiss,
  undoLabel = 'Undo',
  undoBusy = false,
  onUndo,
  className = '',
}: StatusBannerProps) {
  const isError = tone === 'error';

  return (
    <div
      role={isError ? 'alert' : 'status'}
      className={`px-4 py-3 rounded-2xl border text-sm flex items-center justify-between gap-3 transition-colors ${
        isError
          ? 'bg-red-50 border-red-200 text-red-800 dark-banner-error'
          : 'bg-blue-50 border-blue-200 text-blue-900 dark-banner-info'
      } ${className}`.trim()}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {isError ? (
          <AlertCircle className="w-4 h-4 shrink-0 text-[#FF3B30]" />
        ) : (
          <CheckCircle2 className="w-4 h-4 shrink-0 text-[#007AFF]" />
        )}
        <span className="min-w-0 font-medium">{message}</span>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {onUndo && (
          <button
            type="button"
            disabled={undoBusy}
            onClick={onUndo}
            className="h-8 px-3 rounded-full bg-white/90 border border-blue-300/80 hover:bg-white text-xs font-semibold text-blue-800 inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer ios-press"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span>{undoBusy ? 'Undoing...' : undoLabel}</span>
          </button>
        )}
        {onDismiss && (
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={onDismiss}
            className="w-7 h-7 rounded-full hover:bg-black/8 flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}
