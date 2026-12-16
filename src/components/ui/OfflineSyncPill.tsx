import { useEffect, useState } from 'react';
import { CloudOff, RefreshCw } from 'lucide-react';
import { flushOfflineQueue, subscribeOfflineQueue } from '../../utils/offlineQueue';

export function OfflineSyncPill() {
  const [state, setState] = useState({
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    pendingCount: 0,
    syncing: false,
    lastConflict: null as string | null,
  });

  useEffect(() => {
    return subscribeOfflineQueue(setState);
  }, []);

  if (state.online && state.pendingCount === 0 && !state.syncing) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={() => {
        if (state.online && state.pendingCount > 0) {
          void flushOfflineQueue();
        }
      }}
      title={
        state.lastConflict ??
        (!state.online
          ? 'Offline mode active — actions are saved locally and will sync automatically when back online.'
          : 'Click to retry syncing queued offline actions.')
      }
      className={`h-8 px-2.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1.5 shrink-0 transition cursor-pointer ${
        !state.online
          ? 'bg-[#FF9500]/15 text-[#C96A00] border border-[#FF9500]/30'
          : 'bg-[#007AFF]/15 text-[#007AFF] border border-[#007AFF]/30'
      }`}
    >
      {!state.online ? (
        <CloudOff className="w-3.5 h-3.5" />
      ) : (
        <RefreshCw className={`w-3.5 h-3.5 ${state.syncing ? 'animate-spin' : ''}`} />
      )}
      <span>
        {!state.online
          ? state.pendingCount > 0
            ? `Offline · ${state.pendingCount} queued`
            : 'Offline Mode'
          : state.syncing
            ? `Syncing ${state.pendingCount}…`
            : `Sync ${state.pendingCount} queued`}
      </span>
    </button>
  );
}
