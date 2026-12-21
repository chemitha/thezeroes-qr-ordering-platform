import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CreditCard } from 'lucide-react';
import type { Restaurant } from '../shared/types';
import { apiRequest } from '../utils/api';
import { IosSwitch } from './ui/IosSwitch';
import { ButtonSpinner } from './ui/ButtonSpinner';

interface LocalPayHereSettingsCardProps {
  restaurant: Restaurant;
  token: string;
  onUpdated: (restaurant: Restaurant, message: string) => void;
  onError: (message: string) => void;
}

const MASKED_DOTS = '••••••••••••••••••••••••';

/**
 * PayHere Sandbox Online Payment card: rendered ONLY on localhost until a custom domain is configured.
 */
export function LocalPayHereSettingsCard({
  restaurant,
  token,
  onUpdated,
  onError,
}: LocalPayHereSettingsCardProps) {
  const opc = restaurant.onlinePaymentConfig;
  const savedEnabled = Boolean(opc?.enabled);
  const savedMerchantId = (opc?.merchantId ?? '').trim();
  const savedHasSecret = Boolean(opc?.hasMerchantSecret);
  const savedSandbox = opc?.sandbox !== false;

  const [enabled, setEnabled] = useState(savedEnabled);
  const [merchantId, setMerchantId] = useState(savedMerchantId);
  const [merchantSecret, setMerchantSecret] = useState('');
  const [editingSecret, setEditingSecret] = useState(!savedHasSecret);
  const [sandbox, setSandbox] = useState(savedSandbox);
  const [busy, setBusy] = useState(false);

  // Only resync local form state when server's onlinePaymentConfig itself changes
  // (prevents unrelated WebSocket restaurant updates from flipping the toggle OFF)
  const lastSyncedSigRef = useRef(
    `${savedEnabled}|${savedMerchantId}|${savedHasSecret}|${savedSandbox}`,
  );
  useEffect(() => {
    const nextSig = `${savedEnabled}|${savedMerchantId}|${savedHasSecret}|${savedSandbox}`;
    if (nextSig === lastSyncedSigRef.current) return;
    lastSyncedSigRef.current = nextSig;
    setEnabled(savedEnabled);
    setMerchantId(savedMerchantId);
    setSandbox(savedSandbox);
    if (savedHasSecret) {
      setEditingSecret(false);
      setMerchantSecret('');
    }
  }, [savedEnabled, savedMerchantId, savedHasSecret, savedSandbox]);

  const hasSavedCreds = Boolean(savedMerchantId && savedHasSecret);
  const effectiveSecretPresent = savedHasSecret
    ? !editingSecret || merchantSecret.trim().length > 0
    : merchantSecret.trim().length > 0;

  const saveConfig = async (overrides?: { enabled?: boolean; sandbox?: boolean }) => {
    if (busy) return;
    const nextEnabled = overrides?.enabled ?? enabled;
    const nextMerchantId = merchantId.trim();
    const newSecret = editingSecret ? merchantSecret.trim() : '';
    const hasSecretAfterSave = Boolean(savedHasSecret || newSecret);

    if (nextEnabled && (!nextMerchantId || !hasSecretAfterSave)) {
      onError('Enter both PayHere Merchant ID and Merchant Secret before enabling.');
      return;
    }

    setBusy(true);
    try {
      const res = await apiRequest<{ restaurant: Restaurant }>('/api/tenant/settings', {
        method: 'PATCH',
        token,
        body: {
          onlinePaymentConfig: {
            enabled: nextEnabled,
            merchantId: nextMerchantId,
            ...(newSecret ? { merchantSecret: newSecret } : {}),
            sandbox: overrides?.sandbox ?? sandbox,
          },
        },
      });
      setMerchantSecret('');
      if (res.restaurant.onlinePaymentConfig?.hasMerchantSecret) {
        setEditingSecret(false);
      }
      onUpdated(res.restaurant, 'PayHere online payment settings saved.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to save PayHere settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void saveConfig();
  };

  const isDirty =
    merchantId.trim() !== savedMerchantId ||
    (editingSecret && merchantSecret.trim().length > 0) ||
    sandbox !== savedSandbox ||
    (enabled !== savedEnabled && (!enabled || (merchantId.trim().length > 0 && effectiveSecretPresent)));

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-white rounded-[22px] border border-black/8 p-6 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-full bg-[#34C759]/12 text-[#15803D] flex items-center justify-center shrink-0">
            <CreditCard className="w-5 h-5" />
          </span>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-bold text-black">
                Online Payment (PayHere)
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 text-[10px] font-bold">
                Localhost Only
              </span>
            </div>
            <p className="text-xs text-[#3C3C43]/70 dark:text-white/65">
              Test PayHere Sandbox checkout on localhost (no real cards are charged in Sandbox mode). Automatically hidden on Vercel until a custom domain is connected.
            </p>
          </div>
        </div>
        <IosSwitch
          checked={enabled}
          disabled={busy}
          ariaLabel="Toggle Online Payment (PayHere)"
          onToggle={() => {
            const next = !enabled;
            setEnabled(next);
            if (!next || hasSavedCreds) {
              void saveConfig({ enabled: next });
            }
          }}
        />
      </div>

      {enabled && (
        <div className="space-y-3 pt-2 border-t border-black/6">
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#3C3C43] mb-1">
                PayHere Merchant ID
              </label>
              <input
                type="text"
                value={merchantId}
                onChange={(e) => setMerchantId(e.target.value)}
                placeholder="e.g. 1239992"
                className="w-full h-10 px-3 rounded-xl bg-[#F2F2F7] border border-black/8 text-xs text-black font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#3C3C43] mb-1">
                Merchant Secret
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="password"
                  disabled={savedHasSecret && !editingSecret}
                  value={savedHasSecret && !editingSecret ? MASKED_DOTS : merchantSecret}
                  onChange={(e) => setMerchantSecret(e.target.value)}
                  placeholder="Paste Sandbox Merchant Secret"
                  className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[#F2F2F7] border border-black/8 text-xs text-black font-mono disabled:opacity-75 disabled:cursor-not-allowed"
                />
                {savedHasSecret && (
                  <button
                    type="button"
                    onClick={() => {
                      if (editingSecret) {
                        setEditingSecret(false);
                        setMerchantSecret('');
                      } else {
                        setEditingSecret(true);
                        setMerchantSecret('');
                      }
                    }}
                    className="h-10 px-3.5 rounded-xl bg-[#F2F2F7] hover:bg-[#E5E5EA] border border-black/8 text-xs font-semibold text-black cursor-pointer shrink-0 ios-press"
                  >
                    {editingSecret ? 'Cancel' : 'Edit'}
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-[#3C3C43] cursor-pointer">
              <input
                type="checkbox"
                checked={sandbox}
                onChange={(e) => setSandbox(e.target.checked)}
                className="rounded"
              />
              <span>Use PayHere Sandbox (sandbox.payhere.lk)</span>
            </label>
            <button
              type="submit"
              disabled={busy || !isDirty}
              className="h-10 px-5 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ios-press"
            >
              {busy ? (
                <>
                  <ButtonSpinner />
                  <span>Saving...</span>
                </>
              ) : (
                'Save PayHere Settings'
              )}
            </button>
          </div>
        </div>
      )}
    </form>
  );
}
