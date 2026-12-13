import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  DatabaseBackup,
  Download,
  Plus,
  ShieldCheck,
  Store,
  X,
} from 'lucide-react';
import {
  formatLkr,
  formatServiceModeLabel,
  getTrialDaysRemaining,
  isRestaurantAccessible,
  normalizeServiceMode,
} from '../shared/orderLogic';
import type {
  AuthSession,
  BackupMeta,
  ErrorLogEntry,
  Restaurant,
  ServiceMode,
  ThemePreference,
} from '../shared/types';
import { apiRequest } from '../utils/api';
import { KpiCard } from './ui/KpiCard';
import { SegmentedTabs } from './ui/SegmentedTabs';
import { ThemeSwitch } from './ui/ThemeSwitch';
import { CustomDropdown } from './ui/CustomDropdown';

interface SuperRestaurantRow extends Restaurant {
  stats: {
    totalOrders: number;
    activeOrders: number;
    revenueLkr: number;
    activeTables: number;
    activeRooms?: number;
    staffCount: number;
  };
}

interface SuperOverviewResponse {
  restaurants: SuperRestaurantRow[];
  errorLogs: ErrorLogEntry[];
  backups: BackupMeta[];
}

interface SuperAdminConsoleProps {
  session: AuthSession;
  onNavigate: (path: string) => void;
  onLogout: () => void;
  theme?: ThemePreference;
  onToggleTheme?: (next: ThemePreference) => void;
}

export function SuperAdminConsole({
  session,
  onNavigate,
  onLogout,
  theme = 'light',
  onToggleTheme,
}: SuperAdminConsoleProps) {
  const [data, setData] = useState<SuperOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'tenants' | 'backups' | 'logs'>('tenants');
  const [createOpen, setCreateOpen] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create tenant form
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [address, setAddress] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [trialDays, setTrialDays] = useState('14');
  const [serviceMode, setServiceMode] = useState<ServiceMode>('tables_rooms');

  const loadOverview = useCallback(async () => {
    try {
      const res = await apiRequest<SuperOverviewResponse>('/api/super/overview', {
        token: session.token,
      });
      setData(res);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load platform overview.');
    } finally {
      setLoading(false);
    }
  }, [session.token]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleCreateTenant = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ restaurant: Restaurant }>('/api/super/restaurants', {
        method: 'POST',
        token: session.token,
        body: {
          name,
          slug: slug || undefined,
          address,
          ownerName,
          ownerEmail,
          ownerPassword,
          trialDays: Number(trialDays) || 14,
          provisionedServiceMode: serviceMode,
        },
      });
      setCreateOpen(false);
      setName('');
      setSlug('');
      setAddress('');
      setOwnerName('');
      setOwnerEmail('');
      setOwnerPassword('');
      setServiceMode('tables_rooms');
      setBanner(
        `Property "${res.restaurant.name}" provisioned (${formatServiceModeLabel(res.restaurant.provisionedServiceMode)}).`,
      );
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create property.');
    }
  };

  const handleChangeServiceMode = async (
    r: SuperRestaurantRow,
    nextMode: ServiceMode,
  ) => {
    setErrorMsg(null);
    try {
      await apiRequest(`/api/super/restaurants/${encodeURIComponent(r.id)}`, {
        method: 'PATCH',
        token: session.token,
        body: { provisionedServiceMode: nextMode },
      });
      setBanner(
        `${r.name} provisioned mode updated to ${formatServiceModeLabel(nextMode)}.`,
      );
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update service mode.');
    }
  };

  const handleToggleActive = async (r: SuperRestaurantRow) => {
    try {
      await apiRequest(`/api/super/restaurants/${encodeURIComponent(r.id)}`, {
        method: 'PATCH',
        token: session.token,
        body: { isActive: !r.isActive },
      });
      setBanner(
        `${r.name} is now ${!r.isActive ? 'Activated' : 'Deactivated'}.`,
      );
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Status toggle failed.');
    }
  };

  const handleExtendTrial = async (r: SuperRestaurantRow) => {
    try {
      await apiRequest(`/api/super/restaurants/${encodeURIComponent(r.id)}`, {
        method: 'PATCH',
        token: session.token,
        body: { extendTrialDays: 7 },
      });
      setBanner(`Extended free trial for ${r.name} by 7 days.`);
      await loadOverview();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Trial extension failed.');
    }
  };

  const handleCreateBackup = async () => {
    try {
      const res = await apiRequest<{ backup: BackupMeta; backups: BackupMeta[] }>(
        '/api/super/backups',
        { method: 'POST', token: session.token },
      );
      setData((prev) => (prev ? { ...prev, backups: res.backups } : prev));
      setBanner(`Created backup snapshot ${res.backup.filename}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Backup failed.');
    }
  };

  const handleDownloadBackup = async (filename: string) => {
    try {
      const response = await fetch(
        `/api/super/backups/${encodeURIComponent(filename)}`,
        {
          headers: { Authorization: `Bearer ${session.token}` },
        },
      );
      if (!response.ok) throw new Error('Download failed');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not download backup.');
    }
  };

  const totalOrders = (data?.restaurants ?? []).reduce(
    (s, r) => s + r.stats.totalOrders,
    0,
  );
  const totalGmv = (data?.restaurants ?? []).reduce(
    (s, r) => s + r.stats.revenueLkr,
    0,
  );
  const activeCount = (data?.restaurants ?? []).filter((r) =>
    isRestaurantAccessible(r),
  ).length;

  return (
    <div className="min-h-screen bg-[#F2F2F7] text-black flex flex-col">
      <header className="bg-white/85 backdrop-blur-md border-b border-black/8 px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sticky top-0 z-20 ios-chrome">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            aria-label="Back to portal"
            className="w-9 h-9 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] flex items-center justify-center text-black cursor-pointer ios-press shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-full bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-[15px] font-bold tracking-[-0.01em] text-black truncate">
                TheZeroes · Super Admin
              </div>
              <div className="text-[11px] text-[#3C3C43]/70 hidden sm:block">
                Platform Tenants, Backups &amp; Diagnostics
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onToggleTheme && (
            <ThemeSwitch compact theme={theme} onToggle={onToggleTheme} />
          )}
          <span className="hidden md:inline px-3 py-1.5 rounded-full bg-[#F2F2F7] text-xs font-semibold text-[#3C3C43]">
            {session.user.name}
          </span>
          <button
            type="button"
            onClick={onLogout}
            className="h-9 px-3.5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black cursor-pointer ios-press whitespace-nowrap"
          >
            Sign Out
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto w-full p-4 sm:p-6 space-y-6">
        {banner && (
          <div className="px-4 py-3 rounded-2xl bg-blue-50 border border-blue-200 text-sm text-blue-900 flex items-center justify-between gap-3">
            <span>{banner}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              aria-label="Dismiss notice"
              className="p-1 cursor-pointer text-blue-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {errorMsg && (
          <div className="px-4 py-3 rounded-2xl bg-red-50 border border-red-200 text-sm text-red-800">
            {errorMsg}
          </div>
        )}

        {/* Platform KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <KpiCard
            label="Registered Properties"
            value={data?.restaurants.length ?? 0}
            subtitle="Provisioned tenants"
          />
          <KpiCard
            label="Active Tenants"
            value={activeCount}
            subtitle="Open & accessible"
            tone="green"
          />
          <KpiCard
            label="Platform Orders"
            value={totalOrders}
            subtitle="All-time tracked"
            tone="blue"
          />
          <KpiCard
            label="Tracked Volume"
            value={formatLkr(totalGmv)}
            subtitle="Cumulative GMV"
          />
        </div>

        {/* Navigation Tabs + Primary Action */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <SegmentedTabs
            activeTab={tab}
            onSelect={setTab}
            tabs={[
              { id: 'tenants', label: 'Properties & Trials' },
              { id: 'backups', label: `Daily Backups (${data?.backups.length ?? 0})` },
              { id: 'logs', label: `Error Logs (${data?.errorLogs.length ?? 0})` },
            ]}
          />

          {tab === 'tenants' ? (
            <button
              type="button"
              onClick={() => setCreateOpen((v) => !v)}
              className="h-9 px-4 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer self-start ios-press"
            >
              <Plus className="w-4 h-4" />
              Add Hotel / Restaurant
            </button>
          ) : tab === 'backups' ? (
            <button
              type="button"
              onClick={handleCreateBackup}
              className="h-9 px-4 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer self-start ios-press"
            >
              <DatabaseBackup className="w-4 h-4" />
              Run Backup Now
            </button>
          ) : null}
        </div>

        {/* Create Property Drawer */}
        {createOpen && tab === 'tenants' && (
          <form
            onSubmit={handleCreateTenant}
            className="bg-white border border-black/8 rounded-[22px] p-6 grid sm:grid-cols-2 lg:grid-cols-3 gap-4"
          >
            <div className="sm:col-span-2 lg:col-span-3 flex items-center justify-between">
              <h2 className="text-sm font-bold text-black flex items-center gap-2">
                <Store className="w-4 h-4 text-[#007AFF]" />
                Provision Isolated Property Tenant
              </h2>
              <button
                type="button"
                aria-label="Close tenant form"
                onClick={() => setCreateOpen(false)}
                className="w-8 h-8 rounded-full bg-[#F2F2F7] text-[#3C3C43] hover:text-black flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Hotel / Restaurant Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Galle Fort Espresso"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                URL Slug
              </label>
              <input
                type="text"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="galle-fort-espresso"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Free Trial Days
              </label>
              <input
                type="number"
                min={1}
                max={90}
                value={trialDays}
                onChange={(e) => setTrialDays(e.target.value)}
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Owner Full Name
              </label>
              <input
                type="text"
                required
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="Nimali Jayawardena"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Owner Login Email
              </label>
              <input
                type="email"
                required
                value={ownerEmail}
                onChange={(e) => setOwnerEmail(e.target.value)}
                placeholder="owner@gallefort.lk"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Initial Owner Password (hashed via scrypt)
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={ownerPassword}
                onChange={(e) => setOwnerPassword(e.target.value)}
                placeholder="Min 6 characters"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <span className="block text-xs font-semibold text-[#3C3C43] mb-1.5">
                Property Service Mode (Controls Owner Flexibility)
              </span>
              <div
                role="group"
                aria-label="Provisioned property service mode"
                className="grid sm:grid-cols-3 gap-2.5"
              >
                {(
                  [
                    {
                      id: 'tables',
                      title: 'Dining Tables Only',
                      desc: 'Restaurant-only. Owner cannot enable rooms.',
                    },
                    {
                      id: 'rooms',
                      title: 'Hotel Rooms Only',
                      desc: 'In-room service only. Owner cannot enable tables.',
                    },
                    {
                      id: 'tables_rooms',
                      title: 'Tables + Rooms',
                      desc: 'Resort/hybrid. Owner can switch tables, rooms, or both.',
                    },
                  ] as const
                ).map((opt) => {
                  const selected = serviceMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setServiceMode(opt.id)}
                      className={`text-left p-3.5 rounded-2xl border transition-colors cursor-pointer ios-press ${
                        selected
                          ? 'bg-[#007AFF]/8 border-[#007AFF] text-black'
                          : 'bg-[#F2F2F7]/70 border-black/6 text-[#3C3C43] hover:bg-[#E5E5EA]/70'
                      }`}
                    >
                      <div className="text-xs font-bold text-black">{opt.title}</div>
                      <div className="text-[11px] text-[#3C3C43]/75 mt-0.5">{opt.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="sm:col-span-2 lg:col-span-3 flex items-center justify-between gap-4 pt-2">
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street address (e.g. 14 Pedlar Street, Galle Fort)"
                className="flex-1 h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
              />
              <button
                type="submit"
                className="h-10 px-5 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold cursor-pointer shrink-0 ios-press"
              >
                Create Property
              </button>
            </div>
          </form>
        )}

        {/* Tenants Table */}
        {tab === 'tenants' && (
          <div className="bg-white border border-black/8 rounded-[22px] overflow-hidden">
            {loading ? (
              <div className="h-48 animate-pulse bg-[#F2F2F7]" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#F2F2F7]/70 text-xs text-[#3C3C43]/75 border-b border-black/6">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Property</th>
                      <th className="py-3 px-4 font-semibold whitespace-nowrap">Provisioned Mode</th>
                      <th className="py-3 px-4 font-semibold whitespace-nowrap">Trial Remaining</th>
                      <th className="py-3 px-4 font-semibold whitespace-nowrap">Orders</th>
                      <th className="py-3 px-4 font-semibold whitespace-nowrap">Tables &amp; Rooms</th>
                      <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Volume</th>
                      <th className="py-3 px-4 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/6">
                    {(data?.restaurants ?? []).map((r) => {
                      const daysLeft = getTrialDaysRemaining(r.trialEndsAt);
                      const provisionedMode = normalizeServiceMode(r.provisionedServiceMode);
                      const activeMode = normalizeServiceMode(r.activeServiceMode);
                      return (
                        <tr key={r.id} className="hover:bg-[#F2F2F7]/50 transition-colors">
                          <td className="py-3.5 px-4">
                            <div className="font-bold text-black">{r.name}</div>
                            <div className="font-mono text-xs text-[#3C3C43]/70">
                              /{r.slug} · {r.contactEmail}
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <CustomDropdown
                              variant="pill"
                              ariaLabel={`Service mode for ${r.name}`}
                              value={provisionedMode}
                              onChange={(val) =>
                                handleChangeServiceMode(r, val as ServiceMode)
                              }
                              options={[
                                { value: 'tables', label: 'Tables Only (Locked)' },
                                { value: 'rooms', label: 'Rooms Only (Locked)' },
                                { value: 'tables_rooms', label: 'Tables + Rooms (Owner Choice)' },
                              ]}
                            />
                            {provisionedMode === 'tables_rooms' &&
                              activeMode !== 'tables_rooms' && (
                                <div className="text-[11px] text-[#007AFF] mt-1 font-medium">
                                  Owner active: {formatServiceModeLabel(activeMode)}
                                </div>
                              )}
                          </td>
                          <td className="py-3.5 px-4 font-mono text-xs tabular-nums whitespace-nowrap text-[#3C3C43]">
                            {daysLeft} days left
                          </td>
                          <td className="py-3.5 px-4 font-mono text-xs tabular-nums whitespace-nowrap text-[#3C3C43]">
                            {r.stats.totalOrders} ({r.stats.activeOrders} live)
                          </td>
                          <td className="py-3.5 px-4 font-mono text-xs tabular-nums whitespace-nowrap text-[#3C3C43]">
                            {r.stats.activeTables}T · {r.stats.activeRooms ?? 0}R
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono text-xs font-bold tabular-nums whitespace-nowrap text-black">
                            {formatLkr(r.stats.revenueLkr)}
                          </td>
                          <td className="py-3.5 px-4 text-xs font-semibold">
                            <span
                              className={
                                r.isActive ? 'text-[#15803D]' : 'text-[#FF3B30]'
                              }
                            >
                              {r.isActive ? 'Active' : 'Deactivated'}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right space-x-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleExtendTrial(r)}
                              className="h-8 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black cursor-pointer ios-press"
                            >
                              +7d Trial
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleActive(r)}
                              className={`h-8 px-3 rounded-full text-xs font-semibold cursor-pointer ios-press ${
                                r.isActive
                                  ? 'bg-[#FF3B30]/12 text-[#FF3B30] hover:bg-[#FF3B30]/20'
                                  : 'bg-[#34C759]/15 text-[#15803D] hover:bg-[#34C759]/25'
                              }`}
                            >
                              {r.isActive ? 'Deactivate' : 'Activate'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Backups Table */}
        {tab === 'backups' && (
          <div className="bg-white border border-black/8 rounded-[22px] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F2F2F7]/70 text-xs text-[#3C3C43]/75 border-b border-black/6">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Snapshot File</th>
                    <th className="py-3 px-4 font-semibold">Created</th>
                    <th className="py-3 px-4 font-semibold">Restaurants</th>
                    <th className="py-3 px-4 font-semibold">Orders</th>
                    <th className="py-3 px-4 font-semibold text-right">Size</th>
                    <th className="py-3 px-4 font-semibold text-right">Download</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/6">
                  {(data?.backups ?? []).map((b) => (
                    <tr key={b.filename} className="hover:bg-[#F2F2F7]/50 transition-colors">
                      <td className="py-3 px-4 font-mono text-xs font-semibold text-black">
                        {b.filename}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#3C3C43]/75 tabular-nums">
                        {new Date(b.createdAt).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums text-[#3C3C43]">
                        {b.restaurantCount}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums text-[#3C3C43]">
                        {b.orderCount}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-[#3C3C43]">
                        {(b.sizeBytes / 1024).toFixed(1)} KB
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleDownloadBackup(b.filename)}
                          className="h-8 px-3 rounded-full bg-[#007AFF]/10 hover:bg-[#007AFF]/18 inline-flex items-center gap-1 text-xs font-semibold text-[#007AFF] cursor-pointer ios-press"
                        >
                          <Download className="w-3.5 h-3.5" />
                          JSON
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Error Logs */}
        {tab === 'logs' && (
          <div className="bg-white border border-black/8 rounded-[22px] p-5">
            {(data?.errorLogs ?? []).length === 0 ? (
              <p className="text-sm text-[#3C3C43]/70 py-8 text-center">
                No server errors recorded. All API routes operating cleanly.
              </p>
            ) : (
              <div className="divide-y divide-black/6">
                {data?.errorLogs.map((log) => (
                  <div key={log.id} className="py-3 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-[#FF3B30]">
                        {log.statusCode} · {log.method} {log.route}
                      </span>
                      <span className="font-mono text-[#3C3C43]/65 tabular-nums">
                        {new Date(log.timestamp).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-[#3C3C43]">{log.message}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
