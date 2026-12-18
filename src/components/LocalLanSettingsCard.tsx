import { useEffect, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  QrCode,
  RefreshCw,
  Wifi,
  X,
} from 'lucide-react';
import type { Restaurant } from '../shared/types';
import { apiRequest } from '../utils/api';
import { saveOfflineLanProfile } from '../utils/offlineQueue';
import { IosSheet } from './IosSheet';
import { IosSwitch } from './ui/IosSwitch';

interface LocalLanSettingsCardProps {
  restaurant: Restaurant;
  token: string;
  onUpdated: (next: Restaurant, message: string) => void;
  onError: (msg: string) => void;
}

export function LocalLanSettingsCard({
  restaurant,
  token,
  onUpdated,
  onError,
}: LocalLanSettingsCardProps) {
  const lc = restaurant.localLanConfig;
  const [enabled, setEnabled] = useState(Boolean(lc?.enabled));
  const [localHubUrl, setLocalHubUrl] = useState(lc?.localHubUrl ?? '');
  const [showWifi, setShowWifi] = useState(Boolean(lc?.showWifiOnOfflinePage));
  const [preferLocalHubBanner, setPreferLocalHubBanner] = useState(
    Boolean(lc?.preferLocalHubBanner),
  );
  const [wifiSsid, setWifiSsid] = useState(lc?.wifiSsid ?? restaurant.wifiSsid ?? '');
  const [wifiPassword, setWifiPassword] = useState(
    lc?.wifiPassword ?? restaurant.wifiPassword ?? '',
  );
  const [busy, setBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [showSyncKey, setShowSyncKey] = useState(false);

  // Explicit Wi-Fi Permission Prompt when enabling Local Hub with Wi-Fi display OFF
  const [wifiPermPromptOpen, setWifiPermPromptOpen] = useState(false);

  useEffect(() => {
    const cfg = restaurant.localLanConfig;
    setEnabled(Boolean(cfg?.enabled));
    if (cfg?.localHubUrl) setLocalHubUrl(cfg.localHubUrl);
    setShowWifi(Boolean(cfg?.showWifiOnOfflinePage));
    setPreferLocalHubBanner(Boolean(cfg?.preferLocalHubBanner));
    setWifiSsid(cfg?.wifiSsid ?? restaurant.wifiSsid ?? '');
    setWifiPassword(cfg?.wifiPassword ?? restaurant.wifiPassword ?? '');
    saveOfflineLanProfile(restaurant);
  }, [restaurant]);

  const normalizeAndValidateLanUrl = (raw: string): { ok: true; url: string } | { ok: false; error: string } => {
    let trimmed = raw.trim().replace(/\/+$/, '');
    if (!trimmed) {
      return { ok: false, error: 'Please enter your Counter PC Local Hub URL (e.g. http://192.168.1.50:3000).' };
    }
    if (!/^https?:\/\//i.test(trimmed)) {
      trimmed = `http://${trimmed}`;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { ok: false, error: 'Local Hub URL must start with http:// or https://.' };
      }
      const host = parsed.hostname.toLowerCase();
      const isPrivateLan =
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host.endsWith('.local') ||
        /^192\.168\.\d{1,3}\.\d{1,3}$/.test(host) ||
        /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
        /^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(host);
      if (!isPrivateLan) {
        return {
          ok: false,
          error: 'Local Hub URL must be a local LAN address (e.g. 192.168.x.x, 10.x.x.x, localhost, or *.local).',
        };
      }
      return { ok: true, url: `${parsed.protocol}//${parsed.host}` };
    } catch {
      return { ok: false, error: 'Please enter a valid Local Hub URL (e.g. http://192.168.1.50:3000).' };
    }
  };

  const persistLanConfig = async (overrides?: {
    enabled?: boolean;
    showWifiOnOfflinePage?: boolean;
    preferLocalHubBanner?: boolean;
  }) => {
    const nextEnabled = overrides?.enabled ?? enabled;
    const nextShowWifi = overrides?.showWifiOnOfflinePage ?? showWifi;
    const nextPreferBanner = overrides?.preferLocalHubBanner ?? preferLocalHubBanner;
    let finalUrl = localHubUrl.trim();
    if (nextEnabled) {
      const check = normalizeAndValidateLanUrl(finalUrl);
      if (!check.ok) {
        onError(check.error);
        return;
      }
      finalUrl = check.url;
      setLocalHubUrl(finalUrl);
    }
    setBusy(true);
    try {
      const res = await apiRequest<{ restaurant: Restaurant }>('/api/tenant/settings', {
        method: 'PATCH',
        token,
        body: {
          localLanConfig: {
            enabled: nextEnabled,
            localHubUrl: finalUrl,
            showWifiOnOfflinePage: nextShowWifi,
            preferLocalHubBanner: nextPreferBanner,
            wifiSsid: wifiSsid.trim(),
            wifiPassword: wifiPassword.trim(),
          },
        },
      });
      saveOfflineLanProfile(res.restaurant);
      onUpdated(res.restaurant, 'Offline & Local LAN Hub settings saved.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not save Local LAN settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (enabled && !showWifi) {
      // Ask clear permission before saving with Wi-Fi hidden
      setWifiPermPromptOpen(true);
      return;
    }
    void persistLanConfig();
  };

  const handleRotateKey = async () => {
    setBusy(true);
    try {
      const res = await apiRequest<{ hubSyncKey: string; restaurant: Restaurant }>(
        '/api/tenant/local-hub/rotate-key',
        { method: 'POST', token },
      );
      onUpdated(res.restaurant, 'Generated a new Hub Sync Key.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not rotate sync key.');
    } finally {
      setBusy(false);
    }
  };

  const downloadLauncher = (platform: 'win' | 'unix') => {
    const cloudOrigin = window.location.origin;
    const key = restaurant.localLanConfig?.hubSyncKey ?? 'GENERATE_KEY_FIRST';
    const safeName = restaurant.name.replace(/[&|<>^"%`]/g, '').trim() || 'Store';
    const content =
      platform === 'win'
        ? `@echo off\r\ncd /d "%~dp0"\r\necho Starting TheZeroes Local LAN Hub for ${safeName}...\r\nif not exist "package.json" (\r\n  echo.\r\n  echo [!] Move this file into your TheZeroes project folder ^(where package.json is^) and double-click it again.\r\n  echo.\r\n  pause\r\n  exit /b 1\r\n)\r\nset "LOCAL_HUB_MODE=true"\r\nset "CLOUD_ORIGIN=${cloudOrigin}"\r\nset "HUB_SYNC_KEY=${key}"\r\ncall npm run local-hub\r\necho.\r\npause\r\n`
        : `#!/usr/bin/env bash\ncd "$(dirname "$0")" || exit 1\necho "Starting TheZeroes Local LAN Hub for ${safeName}..."\nif [ ! -f "package.json" ]; then\n  echo ""\n  echo "[!] Move this file into your TheZeroes project folder (where package.json is) and run it again."\n  echo ""\n  read -r -p "Press Enter to close..."\n  exit 1\nfi\nexport LOCAL_HUB_MODE=true\nexport CLOUD_ORIGIN="${cloudOrigin}"\nexport HUB_SYNC_KEY="${key}"\nnpm run local-hub\n`;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = platform === 'win' ? 'start-thezeroes-hub.bat' : 'start-thezeroes-hub.sh';
    a.click();
    URL.revokeObjectURL(url);
  };

  const hubSyncKey = restaurant.localLanConfig?.hubSyncKey;

  const savedUrl = lc?.localHubUrl ?? '';
  const savedShowWifi = Boolean(lc?.showWifiOnOfflinePage);
  const savedSsid = lc?.wifiSsid ?? restaurant.wifiSsid ?? '';
  const savedPass = lc?.wifiPassword ?? restaurant.wifiPassword ?? '';

  const isDirty =
    localHubUrl.trim() !== savedUrl.trim() ||
    showWifi !== savedShowWifi ||
    wifiSsid.trim() !== savedSsid.trim() ||
    wifiPassword.trim() !== savedPass.trim();

  return (
    <>
      <form
        onSubmit={handleFormSubmit}
        className="bg-white rounded-[22px] border border-black/8 p-6 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-black flex items-center gap-2">
              <Wifi className="w-4 h-4 text-[#007AFF]" />
              Offline Mode &amp; Local LAN Hub (0 Data)
            </h2>
            <p className="text-xs text-[#3C3C43]/70 mt-0.5">
              Run TheZeroes on your counter PC over Store Wi-Fi so guests &amp; staff can keep ordering and using POS even with 0 mobile data or when internet drops.
            </p>
          </div>
          <IosSwitch
            checked={enabled}
            disabled={busy}
            ariaLabel="Enable Local LAN Hub"
            onToggle={() => {
              const next = !enabled;
              setEnabled(next);
              if (next && !showWifi) {
                setWifiPermPromptOpen(true);
              } else {
                void persistLanConfig({ enabled: next });
              }
            }}
          />
        </div>

        {enabled && (
          <div className="space-y-4 pt-2 border-t border-black/6">
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Counter PC Local Hub URL *
              </label>
              <input
                type="url"
                required
                value={localHubUrl}
                onChange={(e) => setLocalHubUrl(e.target.value)}
                placeholder="http://192.168.1.50:3000"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm font-mono text-black focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
              <p className="text-[11px] text-[#3C3C43]/65 mt-1">
                When you run the Local Hub launcher on your counter computer, it prints your PC&apos;s real <code className="font-mono">http://192.168.x.x:3000</code> address, then paste it here.
              </p>
              {lc?.detectedLanUrls && lc.detectedLanUrls.length > 0 && (
                <div className="space-y-1.5 mt-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-bold text-[#15803D]">
                      Detected from your running PC:
                    </span>
                    {lc.detectedLanUrls.map((u) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() => setLocalHubUrl(u)}
                        className={`h-6 px-2.5 rounded-full text-[11px] font-mono font-semibold cursor-pointer transition ${
                          localHubUrl.trim() === u
                            ? 'bg-[#007AFF] text-white'
                            : 'bg-[#34C759]/15 text-[#15803D] hover:bg-[#34C759]/25'
                        }`}
                      >
                        {u}
                      </button>
                    ))}
                  </div>
                  {localHubUrl.trim() && !lc.detectedLanUrls.includes(localHubUrl.trim()) && (
                    <div className="text-[11px] font-semibold text-amber-600">
                      This URL doesn&apos;t match your running PC&apos;s detected LAN addresses above &mdash; tap a green address to avoid connection timeouts.
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Store Wi-Fi Display Toggle */}
            <div className="rounded-2xl bg-[#F2F2F7] p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-black">
                    Show Store Wi-Fi Name &amp; Password on Offline Page
                  </div>
                  <div className="text-[11px] text-[#3C3C43]/70">
                    Helps guests &amp; staff with 0 mobile data join your Store Wi-Fi and open the Local Hub automatically.
                  </div>
                </div>
                <IosSwitch
                  checked={showWifi}
                  disabled={busy}
                  ariaLabel="Show Store Wi-Fi on Offline Page"
                  onToggle={() => setShowWifi((v) => !v)}
                />
              </div>

              {showWifi && (
                <div className="space-y-2.5 pt-1">
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#3C3C43] mb-1">
                        Store Wi-Fi Name (SSID)
                      </label>
                      <input
                        type="text"
                        value={wifiSsid}
                        onChange={(e) => setWifiSsid(e.target.value)}
                        placeholder="e.g. CeylonRoast-WiFi"
                        className="w-full h-9 px-3 rounded-xl bg-white border border-black/10 text-xs text-black"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#3C3C43] mb-1">
                        Store Wi-Fi Password
                      </label>
                      <input
                        type="text"
                        value={wifiPassword}
                        onChange={(e) => setWifiPassword(e.target.value)}
                        placeholder="Optional if open Wi-Fi"
                        className="w-full h-9 px-3 rounded-xl bg-white border border-black/10 text-xs text-black font-mono"
                      />
                    </div>
                  </div>
                  {wifiSsid.trim() && (
                    <button
                      type="button"
                      onClick={async () => {
                        const ssid = wifiSsid.trim().replace(/([\\;,:"])/g, '\\$1');
                        const pass = wifiPassword.trim().replace(/([\\;,:"])/g, '\\$1');
                        const payload = pass
                          ? `WIFI:T:WPA;S:${ssid};P:${pass};;`
                          : `WIFI:T:nopass;S:${ssid};;`;
                        const dataUrl = await QRCode.toDataURL(payload, {
                          width: 420,
                          margin: 2,
                        });
                        const a = document.createElement('a');
                        a.href = dataUrl;
                        a.download = `wifi-qr-${wifiSsid.trim().toLowerCase().replace(/\s+/g, '-')}.png`;
                        a.click();
                      }}
                      className="h-8 px-3.5 rounded-full bg-white hover:bg-[#E5E5EA] border border-black/10 text-black text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ios-press"
                    >
                      <QrCode className="w-3.5 h-3.5 text-[#34C759]" />
                      <span>Download Store Wi-Fi QR (for 0-Data Guests)</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Store Internet Down Global Banner Toggle */}
            <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-black">
                  Store Internet Down &mdash; Notify Guests &amp; Staff to Use Local Hub
                </div>
                <div className="text-[11px] text-[#3C3C43]/75">
                  Shows a clickable top banner across Guest Menu, Kitchen, Waiter &amp; Cashier pages when opened online, guiding everyone to Store Wi-Fi &amp; the Local Hub.
                </div>
              </div>
              <IosSwitch
                checked={preferLocalHubBanner}
                disabled={busy}
                ariaLabel="Toggle Store Internet Down Local Hub Banner"
                onToggle={() => {
                  const next = !preferLocalHubBanner;
                  setPreferLocalHubBanner(next);
                  void persistLanConfig({ preferLocalHubBanner: next });
                }}
              />
            </div>

            {/* Hub Sync Key & 1-Click Launchers */}
            <div className="rounded-2xl border border-black/8 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-black flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-[#007AFF]" />
                    Cloud Relay Sync Key
                  </div>
                  <div className="text-[10px] text-[#3C3C43]/65">
                    If you rotate this key, re-download the launcher (.bat / .sh) so your PC has the new key.
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleRotateKey()}
                  className="h-7 px-2.5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  {hubSyncKey ? 'Rotate Key' : 'Generate Key'}
                </button>
              </div>
              {hubSyncKey && (
                <div className="flex items-center gap-2">
                  <code className="flex-1 text-[11px] font-mono bg-[#F2F2F7] px-3 py-2 rounded-xl truncate text-black select-all">
                    {showSyncKey ? hubSyncKey : '••••••••••••••••••••••••••••••••'}
                  </code>
                  <button
                    type="button"
                    onClick={() => setShowSyncKey((v) => !v)}
                    aria-label={showSyncKey ? 'Hide sync key' : 'Show sync key'}
                    className="h-8 w-8 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[#3C3C43] inline-flex items-center justify-center cursor-pointer shrink-0"
                  >
                    {showSyncKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(hubSyncKey);
                      setCopiedKey(true);
                      window.setTimeout(() => setCopiedKey(false), 2000);
                    }}
                    className="h-8 px-3 rounded-full bg-[#007AFF]/12 text-[#007AFF] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    {copiedKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedKey ? 'Copied' : 'Copy'}
                  </button>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => downloadLauncher('win')}
                  className="h-8 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Windows Launcher (.bat)
                </button>
                <button
                  type="button"
                  onClick={() => downloadLauncher('unix')}
                  className="h-8 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Mac / Linux Launcher (.sh)
                </button>
                <a
                  href="/offline.html"
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => saveOfflineLanProfile(restaurant)}
                  className="h-8 px-3 rounded-full bg-[#007AFF]/12 hover:bg-[#007AFF]/20 text-[#007AFF] text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Preview Offline Page
                </a>
              </div>
              {restaurant.localLanConfig?.lastSyncedAt && (
                <div className="text-[11px] text-[#15803D] font-medium">
                  Last synced with Cloud: {new Date(restaurant.localLanConfig.lastSyncedAt).toLocaleString()}
                </div>
              )}
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy || !isDirty}
                className="h-10 px-5 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ios-press"
              >
                {busy ? 'Saving...' : 'Save Local LAN Settings'}
              </button>
            </div>
          </div>
        )}
      </form>

      {/* Explicit Permission Prompt when Wi-Fi Display is OFF */}
      <IosSheet
        open={wifiPermPromptOpen}
        onClose={() => setWifiPermPromptOpen(false)}
        ariaLabel="Show Store Wi-Fi When Offline?"
        maxWidthClass="sm:max-w-md"
      >
        <div className="p-6 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div className="w-11 h-11 rounded-2xl bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center shrink-0">
              <Wifi className="w-5 h-5" />
            </div>
            <button
              type="button"
              onClick={() => setWifiPermPromptOpen(false)}
              className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="space-y-1.5">
            <h3 className="text-base font-bold text-black">
              Allow showing your Store Wi-Fi when offline?
            </h3>
            <p className="text-xs text-[#3C3C43]/80 leading-relaxed">
              When a guest or staff member has <strong>0 mobile data</strong> or your internet goes down, they won&apos;t know which Wi-Fi to connect to in order to reach your Local Store Server.
            </p>
            <p className="text-xs text-[#3C3C43]/80 leading-relaxed">
              If you allow this, the offline screen will gently ask if they want to connect and show your <strong>Store Wi-Fi Name &amp; Password</strong> so they can order and use POS with <strong>0 data usage</strong>.
            </p>
          </div>
          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setShowWifi(true);
                setWifiPermPromptOpen(false);
                void persistLanConfig({ enabled: true, showWifiOnOfflinePage: true });
              }}
              className="w-full h-11 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-bold cursor-pointer ios-press"
            >
              Yes, Allow Showing Store Wi-Fi (Recommended)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setShowWifi(false);
                setWifiPermPromptOpen(false);
                void persistLanConfig({ enabled: true, showWifiOnOfflinePage: false });
              }}
              className="w-full h-10 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-semibold cursor-pointer"
            >
              No, Keep Wi-Fi Hidden (Staff Will Share Manually)
            </button>
          </div>
        </div>
      </IosSheet>
    </>
  );
}
