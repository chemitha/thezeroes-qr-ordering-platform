import { useState, type FormEvent } from 'react';
import { AlertTriangle, CloudDownload, KeyRound, RefreshCw } from 'lucide-react';
import type { LocalSyncGuardState, UserRole } from '../shared/types';
import { apiRequest } from '../utils/api';
import { ButtonSpinner } from './ui/ButtonSpinner';

interface LocalSyncGuardModalProps {
  guard?: LocalSyncGuardState | null;
  token: string;
  role: UserRole;
  onSynced: () => Promise<void> | void;
}

export function LocalSyncGuardModal({
  guard,
  token,
  role,
  onSynced,
}: LocalSyncGuardModalProps) {
  const [cloudUrl, setCloudUrl] = useState(
    () => guard?.cloudHubUrl || 'https://thezeroes-qr-ordering-platform.vercel.app',
  );
  const [syncKey, setSyncKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(guard?.lastCloudSyncError || null);

  if (!guard?.isLocalHub || !guard.isFreshLocalSeed) {
    return null;
  }

  const canConfigure = role === 'restaurant_owner' || role === 'super_admin';

  const handleConnectCloud = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/local-hub/connect-cloud', {
        method: 'POST',
        token,
        body: { cloudUrl: cloudUrl.trim(), hubSyncKey: syncKey.trim() },
      });
      await onSynced();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sync with Cloud server.');
    } finally {
      setBusy(false);
    }
  };

  const handleUseDemoData = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/local-hub/acknowledge-seed', {
        method: 'POST',
        token,
      });
      await onSynced();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to continue with offline data.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Local database sync required"
      className="fixed inset-0 z-[90] bg-[#0B0B0F]/95 backdrop-blur-xl flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg rounded-[24px] bg-[#1C1C1E] border border-white/12 text-white p-6 sm:p-7 shadow-2xl space-y-5">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-[#FF9F0A]/15 border border-[#FF9F0A]/30 text-[#FF9F0A] flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white leading-snug">
              Local Database Not Synced with Cloud
            </h2>
            <p className="text-xs text-[#B4B4BD] mt-1 leading-relaxed">
              This Local Hub / Desktop POS currently holds fresh demo seed records instead of
              your live Cloud database (orders, bills, cash shifts, and tax settings). Dashboard
              records are paused to prevent data mismatches.
            </p>
          </div>
        </div>

        {error && (
          <div className="px-3.5 py-2.5 rounded-xl bg-[#FF453A]/15 border border-[#FF453A]/35 text-xs text-[#FF9F9A]">
            {error}
          </div>
        )}

        {canConfigure ? (
          <form onSubmit={(e) => void handleConnectCloud(e)} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#B4B4BD] mb-1.5">
                Cloud Server URL
              </label>
              <input
                type="url"
                required
                value={cloudUrl}
                onChange={(e) => setCloudUrl(e.target.value)}
                placeholder="https://thezeroes-qr-ordering-platform.vercel.app"
                className="w-full h-11 px-3.5 rounded-xl bg-[#2C2C2E] border border-white/12 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#0A84FF]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#B4B4BD] mb-1.5">
                Cloud Relay Sync Key
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[#8E8E93] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  value={syncKey}
                  onChange={(e) => setSyncKey(e.target.value)}
                  placeholder="Paste key from Cloud Admin -> Settings -> Local LAN Hub"
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-[#2C2C2E] border border-white/12 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#0A84FF]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full h-11 rounded-xl bg-[#0A84FF] hover:bg-[#0070E0] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {busy ? <ButtonSpinner /> : <CloudDownload className="w-4 h-4" />}
              <span>{busy ? 'Syncing Live Records...' : 'Sync Live Records from Cloud'}</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleUseDemoData()}
              className="w-full h-10 rounded-xl bg-white/8 hover:bg-white/12 text-xs font-semibold text-[#B4B4BD] hover:text-white cursor-pointer disabled:opacity-60"
            >
              Continue with Offline Demo Data Only
            </button>
          </form>
        ) : (
          <div className="space-y-3">
            <div className="p-3.5 rounded-xl bg-white/6 border border-white/10 text-xs text-[#D1D1D6]">
              Ask your <strong>Property Owner / Admin</strong> to sign in on this device and
              connect the Cloud Relay Sync Key first.
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                Promise.resolve(onSynced()).finally(() => setBusy(false));
              }}
              className="w-full h-11 rounded-xl bg-[#0A84FF] hover:bg-[#0070E0] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {busy ? <ButtonSpinner /> : <RefreshCw className="w-4 h-4" />}
              <span>Check Sync Status</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
