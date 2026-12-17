import { useEffect, useState, type FormEvent } from 'react';
import { CreditCard } from 'lucide-react';
import type { Restaurant } from '../shared/types';
import { apiRequest } from '../utils/api';
import { IosSwitch } from './ui/IosSwitch';

interface LocalPayHereSettingsCardProps {
  restaurant: Restaurant;
  token: string;
  onUpdated: (restaurant: Restaurant, message: string) => void;
  onError: (message: string) => void;
}

/**
 * PayHere Sandbox Online Payment card — rendered ONLY on localhost until a custom domain is configured.
 */
export function LocalPayHereSettingsCard({
  restaurant,
  token,
  onUpdated,
  onError,
}: LocalPayHereSettingsCardProps) {
  const opc = restaurant.onlinePaymentConfig;
  const [enabled, setEnabled] = useState(Boolean(opc?.enabled));
  const [merchantId, setMerchantId] = useState(opc?.merchantId ?? '');
  const [merchantSecret, setMerchantSecret] = useState('');
  const [sandbox, setSandbox] = useState(opc?.sandbox !== false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const cfg = restaurant.onlinePaymentConfig;
    setEnabled(Boolean(cfg?.enabled));
    setMerchantId(cfg?.merchantId ?? '');
    setSandbox(cfg?.sandbox !== false);
  }, [restaurant]);

  const hasSavedCreds = Boolean(opc?.merchantId?.trim() && opc?.hasMerchantSecret);

  const saveConfig = async (overrides?: { enabled?: boolean; sandbox?: boolean }) => {
    const nextEnabled = overrides?.enabled ?? enabled;
    const nextMerchantId = merchantId.trim();
    const hasSecretNow = Boolean(opc?.hasMerchantSecret || merchantSecret.trim());
    if (nextEnabled && (!nextMerchantId || !hasSecretNow)) {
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
            ...(merchantSecret.trim() ? { merchantSecret: merchantSecret.trim() } : {}),
            sandbox: overrides?.sandbox ?? sandbox,
          },
        },
      });
      setMerchantSecret('');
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
    enabled !== Boolean(opc?.enabled) ||
    merchantId.trim() !== (opc?.merchantId ?? '').trim() ||
    merchantSecret.trim().length > 0 ||
    sandbox !== (opc?.sandbox !== false);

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
            <p className="text-xs text-[#3C3C43]/70">
              Test PayHere Sandbox checkout on localhost. Automatically hidden on Vercel until a custom domain is connected.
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
                placeholder="e.g. 122XXXX"
                className="w-full h-10 px-3 rounded-xl bg-[#F2F2F7] border border-black/8 text-xs text-black font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#3C3C43] mb-1">
                Merchant Secret {opc?.hasMerchantSecret ? '(Saved · enter to replace)' : ''}
              </label>
              <input
                type="password"
                value={merchantSecret}
                onChange={(e) => setMerchantSecret(e.target.value)}
                placeholder={opc?.hasMerchantSecret ? '••••••••••••' : 'Paste Sandbox Merchant Secret'}
                className="w-full h-10 px-3 rounded-xl bg-[#F2F2F7] border border-black/8 text-xs text-black font-mono"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-[#3C3C43] cursor-pointer">
              <input
                type="checkbox"
                checked={sandbox}
                onChange={(e) => setSandbox(e.target.checked)}
                className="rounded"
              />
              <span>Use PayHere Sandbox (`sandbox.payhere.lk`)</span>
            </label>
            <button
              type="submit"
              disabled={busy || !isDirty}
              className="h-10 px-5 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ios-press"
            >
              {busy ? 'Saving...' : 'Save PayHere Settings'}
            </button>
          </div>
        </div>
      )}
    </form>
  );
}
