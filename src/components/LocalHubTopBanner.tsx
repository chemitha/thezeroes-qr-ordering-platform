import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, RefreshCw, Wifi, WifiOff, X } from 'lucide-react';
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
 * Dynamic, non-blocking global top banner shown across Guest, Kitchen, Waiter, Cashier & Admin:
 * 1) Automatically appears without page reload when the Admin toggles "Store Internet Down"
 *    (via WebSocket `restaurant:updated`) while the user is on the cloud URL.
 * 2) Automatically appears without page reload when the user's own browser loses internet
 *    (`offline` / `online` events), guiding them to Store Wi-Fi / Local Hub or Retry.
 */
export function LocalHubTopBanner({
  restaurantName,
  localLanConfig,
}: LocalHubTopBannerProps) {
  const [open, setOpen] = useState(false);
  const [copiedField, setCopiedField] = useState<'ssid' | 'pass' | null>(null);
  const [browserOffline, setBrowserOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    const onOffline = () => setBrowserOffline(true);
    const onOnline = () => setBrowserOffline(false);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  const onLocalHost = isAlreadyOnLocalLanHost();
  const hasLocalHub = Boolean(localLanConfig?.enabled && localLanConfig?.localHubUrl?.trim());
  const adminBannerActive = Boolean(hasLocalHub && localLanConfig?.preferLocalHubBanner && !onLocalHost);
  const offlineBannerActive = Boolean(browserOffline && !onLocalHost);

  if (!adminBannerActive && !offlineBannerActive) {
    return null;
  }

  const baseUrl = (localLanConfig?.localHubUrl ?? '').replace(/\/$/, '');
  const currentPath =
    typeof window !== 'undefined'
      ? `${window.location.pathname}${window.location.search}`
      : '/';
  const targetUrl = baseUrl ? `${baseUrl}${currentPath}` : '';
  const showWifi = Boolean(localLanConfig?.showWifiOnOfflinePage && localLanConfig?.wifiSsid);

  const handleCopy = async (text: string, field: 'ssid' | 'pass') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 2000);
    } catch {
      // ignore clipboard denial
    }
  };

  const handleRetryConnection = async () => {
    setRetrying(true);
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      if (res.ok) {
        setBrowserOffline(false);
        setOpen(false);
      }
    } catch {
      setBrowserOffline(true);
    } finally {
      setRetrying(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`w-full px-3 py-2 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors no-print z-40 ${
          offlineBannerActive
            ? 'bg-[#FF3B30] hover:bg-[#E0352B] text-white'
            : 'bg-amber-500 hover:bg-amber-400 text-black'
        }`}
      >
        {offlineBannerActive ? (
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <Wifi className="w-3.5 h-3.5 shrink-0" />
        )}
        <span className="truncate">
          {offlineBannerActive
            ? hasLocalHub
              ? 'No internet connection · Tap to connect to Store Wi-Fi & Local Hub'
              : 'No internet connection · Tap to check connection or join Store Wi-Fi'
            : 'Store internet is down · Tap to switch to Local Store Wi-Fi Hub (0 data & instant)'}
        </span>
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
            offlineBannerActive ? 'bg-white/20 text-white' : 'bg-black/12 text-black'
          }`}
        >
          Connect
        </span>
      </button>

      <IosSheet
        open={open}
        onClose={() => setOpen(false)}
        ariaLabel={
          offlineBannerActive
            ? 'No Internet Connection'
            : 'Switch to Local Store Wi-Fi Hub'
        }
        maxWidthClass="max-w-md"
      >
        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span
                className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                  offlineBannerActive
                    ? 'bg-[#FF3B30]/15 text-[#FF3B30]'
                    : 'bg-amber-500/15 text-amber-600'
                }`}
              >
                {offlineBannerActive ? (
                  <WifiOff className="w-5 h-5" />
                ) : (
                  <Wifi className="w-5 h-5" />
                )}
              </span>
              <div>
                <h2 className="text-base font-bold text-black">
                  {offlineBannerActive
                    ? 'No Internet Connection'
                    : 'Switch to Local Store Wi-Fi Hub'}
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

          <div
            className={`rounded-2xl border p-3.5 text-xs text-[#3C3C43] leading-relaxed ${
              offlineBannerActive
                ? 'bg-[#FF3B30]/8 border-[#FF3B30]/20'
                : 'bg-amber-500/10 border-amber-500/25'
            }`}
          >
            <strong className="text-black">
              {offlineBannerActive ? 'You appear to be offline.' : 'Why switch?'}
            </strong>{' '}
            {hasLocalHub
              ? 'Connect to the Store Wi-Fi and open the Local Hub so orders, kitchen updates, and bills stay 100% instant with 0 mobile data.'
              : 'Turn on mobile data or connect to the restaurant Store Wi-Fi, then tap Retry Connection below.'}
          </div>

          {hasLocalHub && (
            <>
              <div className="space-y-2.5">
                <div className="text-xs font-bold text-black">Step 1: Join Store Wi-Fi</div>
                {showWifi ? (
                  <div className="rounded-2xl bg-[#F2F2F7] p-3.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#3C3C43]/75">Wi-Fi Name</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-black">{localLanConfig?.wifiSsid}</span>
                        <button
                          type="button"
                          onClick={() => void handleCopy(localLanConfig?.wifiSsid ?? '', 'ssid')}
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
                    {localLanConfig?.wifiPassword && (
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
            </>
          )}

          {offlineBannerActive && (
            <button
              type="button"
              disabled={retrying}
              onClick={() => void handleRetryConnection()}
              className="w-full h-10 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`} />
              <span>{retrying ? 'Checking Connection...' : 'Retry Internet Connection'}</span>
            </button>
          )}
        </div>
      </IosSheet>
    </>
  );
}
