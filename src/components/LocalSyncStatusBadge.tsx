import { useEffect, useState } from 'react';
import { Cloud, CloudOff } from 'lucide-react';
import type { LocalSyncGuardState } from '../shared/types';
import { apiRequest } from '../utils/api';
import { ButtonSpinner } from './ui/ButtonSpinner';

interface LocalSyncStatusBadgeProps {
  guard?: LocalSyncGuardState | null;
  token: string;
  onSynced: () => Promise<void> | void;
}

function formatAgeShort(iso: string | null): string {
  if (!iso) return 'Not synced';
  const mins = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ago`;
}

export function LocalSyncStatusBadge({
  guard,
  token,
  onSynced,
}: LocalSyncStatusBadgeProps) {
  const [busy, setBusy] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);

  if (!guard?.isLocalHub || !guard.cloudLinked) {
    return null;
  }

  const syncMs = guard.lastCloudSyncAt ? Date.parse(guard.lastCloudSyncAt) : 0;
  const ageMins = syncMs ? Math.max(0, Math.floor((Date.now() - syncMs) / 60000)) : 999;
  const isStale = Boolean(guard.lastCloudSyncError) || !guard.lastCloudSyncAt || ageMins >= 5;
  const ageText = formatAgeShort(guard.lastCloudSyncAt);

  const handleSyncNow = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await apiRequest('/api/local-hub/sync-now', {
        method: 'POST',
        token,
      });
    } catch {
      // Workspace refresh will surface updated lastCloudSyncError
    } finally {
      await Promise.resolve(onSynced());
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void handleSyncNow()}
      title={
        guard.lastCloudSyncError
          ? `Cloud sync issue: ${guard.lastCloudSyncError}. Click to retry.`
          : guard.lastCloudSyncAt
            ? `Last synced with Cloud: ${new Date(guard.lastCloudSyncAt).toLocaleString()}. Click to sync now.`
            : 'Click to sync with Cloud now.'
      }
      className={`h-9 px-2.5 sm:px-3 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ios-press disabled:opacity-60 ${
        isStale
          ? 'bg-[#FF9F0A]/12 dark:bg-[#FF9F0A]/15 border-[#FF9F0A]/30 text-[#B45309] dark:text-[#FFD60A] hover:bg-[#FF9F0A]/20'
          : 'bg-[#34C759]/12 dark:bg-[#30D158]/15 border-[#34C759]/30 text-[#15803D] dark:text-[#30D158] hover:bg-[#34C759]/20'
      }`}
    >
      {busy ? (
        <ButtonSpinner />
      ) : isStale ? (
        <CloudOff className="w-3.5 h-3.5 shrink-0" />
      ) : (
        <Cloud className="w-3.5 h-3.5 shrink-0" />
      )}
      <span className="hidden sm:inline">
        {isStale ? `Offline · ${ageText}` : `Synced ${ageText}`}
      </span>
      <span className="sm:hidden">{ageText}</span>
    </button>
  );
}
