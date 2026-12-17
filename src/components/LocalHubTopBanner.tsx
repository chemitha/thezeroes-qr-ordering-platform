import { useState } from 'react';
import { Check, Copy, ExternalLink, Wifi, X } from 'lucide-react';
import type { RestaurantLocalLanConfig } from '../shared/types';
import { IosSheet } from './IosSheet';

interface LocalHubTopBannerProps {
  restaurantName?: string;
  localLanConfig?: RestaurantLocalLanConfig | null;
}

function isAlreadyOnLocalLanHost(): boolean {
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname.toLowerCase();
  return (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h.endsWith('.local') ||
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(h) ||
    /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(h)
  );
}

/**
 * Non-blocking global top banner shown across Guest, Kitchen, Waiter, Cashier & Admin
 * when the store's Admin toggles "Store Internet Down — Notify Guests & Staff to Use Local Hub"
 * and the user is currently viewing the cloud URL instead of the Local LAN Hub.
 */
export function LocalHubTopBanner({
  restaurantName,
  localLanConfig,
}: LocalHubTopBannerProps) {
  const [open, setOpen] = useState(false);
  const [copiedField, setCopiedField] = useState<'ssid' | 'pass' | null>(null);

  if (
    !localLanConfig?.enabled ||
    !localLanConfig?.preferLocalHubBanner ||
    !localLanConfig?.localHubUrl?.trim() ||
    isAlreadyOnLocalLanHost()
  ) {
    return null;
  }

  const baseUrl = localLanConfig.localHubUrl.replace(/\/$/, '');
  const currentPath =
    typeof window !== 'undefined'
      ? `${window.location.pathname}${window.location.search}`
      : '/';
  const targetUrl = `${baseUrl}${currentPath}`;
  const showWifi = Boolean(localLanConfig.showWifiOnOfflinePage && localLanConfig.wifiSsid);

  const handleCopy = async (text: string, field: 'ssid' | 'pass') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 2000);
    } catch {
      // ignore clipboard denial
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full bg-amber-500 hover:bg-amber-400 text-black px-3 py-2 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors no-print z-40"
      >
        <Wifi className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">
          Store internet is down &middot; Tap to switch to Local Store Wi-Fi Hub (0 data &amp; instant)
        </span>
        <span className="px-2 py-0.5 rounded-full bg-black/12 text-[10px] font-bold shrink-0">
          Connect
        </span>
      </button>

      <IosSheet
        open={open}
        onClose={() => setOpen(false)}
        ariaLabel="Switch to Local Store Wi-Fi Hub"
        maxWidthClass="max-w-md"
      >
        <div className="p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-10 h-10 rounded-full bg-amber-500/15 text-amber-600 flex items-center justify-center shrink-0">
                  <Wifi className="w-5 h-5" />
                </span>
                <div>
                  <h2 className="text-base font-bold text-black">
                    Switch to Local Store Wi-Fi Hub
                  </h2>
                  {restaurantName && (
                    <p className="text-[11px] text-[#3C3C43]/70">{restaurantName}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close local hub guide"
                className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-3.5 text-xs text-[#3C3C43] leading-relaxed">
              <strong className="text-black">Why switch?</strong> The store&apos;s main internet
              connection is currently down or unstable. Connect to the Store Wi-Fi and open the
              Local Hub so orders, kitchen updates, and bills stay <strong>100% instant</strong>{' '}
              with <strong>0 mobile data</strong>.
            </div>

            <div className="space-y-2.5">
              <div className="text-xs font-bold text-black">Step 1: Join Store Wi-Fi</div>
              {showWifi ? (
                <div className="rounded-2xl bg-[#F2F2F7] p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#3C3C43]/75">Wi-Fi Name</span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-black">{localLanConfig.wifiSsid}</span>
                      <button
                        type="button"
                        onClick={() => void handleCopy(localLanConfig.wifiSsid ?? '', 'ssid')}
                        aria-label="Copy Wi-Fi name"
                        className="w-7 h-7 rounded-full bg-white border border-black/8 flex items-center justify-center cursor-pointer"
                      >
                        {copiedField === 'ssid' ? (
                          <Check className="w-3.5 h-3.5 text-[#34C759]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-[#3C3C43]" />
                        )}
                      </button>
                    </div>
                  </div>
                  {localLanConfig.wifiPassword && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#3C3C43]/75">Password</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-black">
                          {localLanConfig.wifiPassword}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopy(localLanConfig.wifiPassword ?? '', 'pass')
                          }
                          aria-label="Copy Wi-Fi password"
                          className="w-7 h-7 rounded-full bg-white border border-black/8 flex items-center justify-center cursor-pointer"
                        >
                          {copiedField === 'pass' ? (
                            <Check className="w-3.5 h-3.5 text-[#34C759]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 text-[#3C3C43]" />
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs text-[#3C3C43]/80 rounded-2xl bg-[#F2F2F7] p-3">
                  Connect your device to the restaurant&apos;s Store Wi-Fi network (ask staff if
                  you need the Wi-Fi password).
                </p>
              )}
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold text-black">Step 2: Open Local Store Hub</div>
              <a
                href={targetUrl}
                className="w-full h-11 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-bold flex items-center justify-center gap-2 ios-press"
              >
                <span>Open Local Hub ({baseUrl.replace(/^https?:\/\//, '')})</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </IosSheet>
    </>
  );
}
