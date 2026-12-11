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
} from '../shared/types';
import { apiRequest } from '../utils/api';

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
}

export function SuperAdminConsole({
  session,
  onNavigate,
  onLogout,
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
      <header className="bg-[#0B0B0F]/95 backdrop-blur-xl text-white border-b-[0.5px] border-white/12 px-6 h-16 flex items-center justify-between gap-4 sticky top-0 z-20 ios-chrome">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            aria-label="Back to portal"
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/18 flex items-center justify-center text-white cursor-pointer ios-press"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#0A84FF]" />
            <span className="text-[15px] font-bold tracking-[-0.01em]">
              TheZeroes · Super Admin Platform
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden sm:inline text-xs text-slate-400">
            {session.user.name}
          </span>
          <button
            type="button"
            onClick={onLogout}
            className="h-9 px-3.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs font-semibold text-slate-200 cursor-pointer"
          >
            Sign Out
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto w-full p-6 space-y-6">
        {banner && (
          <div className="px-4 py-3 rounded-lg bg-blue-50 border border-blue-200 text-sm text-blue-900 flex items-center justify-between">
            <span>{banner}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              aria-label="Dismiss notice"
              className="p-1 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {errorMsg && (
          <div className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
            {errorMsg}
          </div>
        )}

        {/* Platform KPIs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs font-medium text-slate-500">
              Registered Properties
            </div>
            <div className="font-mono text-2xl font-bold text-slate-950 mt-1 tabular-nums">
              {data?.restaurants.length ?? 0}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs font-medium text-slate-500">
              Active Tenants
            </div>
            <div className="font-mono text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
              {activeCount}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs font-medium text-slate-500">
              Platform Orders
            </div>
            <div className="font-mono text-2xl font-bold text-blue-600 mt-1 tabular-nums">
              {totalOrders}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs font-medium text-slate-500">
              Tracked Volume
            </div>
            <div className="font-mono text-2xl font-bold text-slate-950 mt-1 tabular-nums">
              {formatLkr(totalGmv)}
            </div>
          </div>
        </div>

        {/* Navigation Tabs + Primary Action */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start">
            <button
              type="button"
              onClick={() => setTab('tenants')}
              className={`h-9 px-4 rounded-md text-xs font-semibold cursor-pointer ${
                tab === 'tenants' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600'
              }`}
            >
              Properties &amp; Trials
            </button>
            <button
              type="button"
              onClick={() => setTab('backups')}
              className={`h-9 px-4 rounded-md text-xs font-semibold cursor-pointer ${
                tab === 'backups' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600'
              }`}
            >
              Daily Backups ({data?.backups.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setTab('logs')}
              className={`h-9 px-4 rounded-md text-xs font-semibold cursor-pointer ${
                tab === 'logs' ? 'bg-white text-slate-950 shadow-xs' : 'text-slate-600'
              }`}
            >
              Error Logs ({data?.errorLogs.length ?? 0})
            </button>
          </div>

          {tab === 'tenants' ? (
            <button
              type="button"
              onClick={() => setCreateOpen((v) => !v)}
              className="h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer self-start"
            >
              <Plus className="w-4 h-4" />
              Add Hotel / Restaurant
            </button>
          ) : tab === 'backups' ? (
            <button
              type="button"
              onClick={handleCreateBackup}
              className="h-10 px-4 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer self-start"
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
            className="bg-white border border-slate-200 rounded-xl p-6 grid sm:grid-cols-2 lg:grid-cols-3 gap-4"
          >
            <div className="sm:col-span-2 lg:col-span-3 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-950 flex items-center gap-2">
                <Store className="w-4 h-4 text-blue-600" />
                Provision Isolated Property Tenant
              </h2>
              <button
                type="button"
                aria-label="Close tenant form"
                onClick={() => setCreateOpen(false)}
                className="p-1 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Hotel / Restaurant Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Galle Fort Espresso"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                URL Slug
              </label>
              <input
                type="text"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="galle-fort-espresso"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Free Trial Days
              </label>
              <input
                type="number"
                min={1}
                max={90}
                value={trialDays}
                onChange={(e) => setTrialDays(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Owner Full Name
              </label>
              <input
                type="text"
                required
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="Nimali Jayawardena"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Owner Login Email
              </label>
              <input
                type="email"
                required
                value={ownerEmail}
                onChange={(e) => setOwnerEmail(e.target.value)}
                placeholder="owner@gallefort.lk"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Initial Owner Password (hashed via scrypt)
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={ownerPassword}
                onChange={(e) => setOwnerPassword(e.target.value)}
                placeholder="Min 6 characters"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <span className="block text-xs font-semibold text-slate-700 mb-1.5">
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
                      className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-blue-50 border-blue-600 text-slate-950'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <div className="text-xs font-bold">{opt.title}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{opt.desc}</div>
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
                className="flex-1 h-10 px-3 rounded-lg border border-slate-300 text-sm"
              />
              <button
                type="submit"
                className="h-10 px-5 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer shrink-0"
              >
                Create Property
              </button>
            </div>
          </form>
        )}

        {/* Tenants Table */}
        {tab === 'tenants' && (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {loading ? (
              <div className="h-48 animate-pulse bg-slate-100" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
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
                  <tbody className="divide-y divide-slate-100">
                    {(data?.restaurants ?? []).map((r) => {
                      const daysLeft = getTrialDaysRemaining(r.trialEndsAt);
                      const provisionedMode = normalizeServiceMode(r.provisionedServiceMode);
                      const activeMode = normalizeServiceMode(r.activeServiceMode);
                      return (
                        <tr key={r.id} className="hover:bg-slate-50">
                          <td className="py-3.5 px-4">
                            <div className="font-bold text-slate-950">{r.name}</div>
                            <div className="font-mono text-xs text-slate-500">
                              /{r.slug} · {r.contactEmail}
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <select
                              aria-label={`Service mode for ${r.name}`}
                              value={provisionedMode}
                              onChange={(e) =>
                                handleChangeServiceMode(r, e.target.value as ServiceMode)
                              }
                              className="h-8 px-2.5 rounded-md border border-slate-300 bg-white text-xs font-semibold text-slate-900"
                            >
                              <option value="tables">Tables Only (Locked)</option>
                              <option value="rooms">Rooms Only (Locked)</option>
                              <option value="tables_rooms">Tables + Rooms (Owner Choice)</option>
                            </select>
                            {provisionedMode === 'tables_rooms' &&
                              activeMode !== 'tables_rooms' && (
                                <div className="text-[11px] text-blue-700 mt-1">
                                  Owner active: {formatServiceModeLabel(activeMode)}
                                </div>
                              )}
                          </td>
                          <td className="py-3.5 px-4 font-mono text-xs tabular-nums whitespace-nowrap">
                            {daysLeft} days left
                          </td>
                          <td className="py-3.5 px-4 font-mono text-xs tabular-nums whitespace-nowrap">
                            {r.stats.totalOrders} ({r.stats.activeOrders} live)
                          </td>
                          <td className="py-3.5 px-4 font-mono text-xs tabular-nums whitespace-nowrap">
                            {r.stats.activeTables}T · {r.stats.activeRooms ?? 0}R
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono text-xs font-bold tabular-nums whitespace-nowrap">
                            {formatLkr(r.stats.revenueLkr)}
                          </td>
                          <td className="py-3.5 px-4 text-xs font-semibold">
                            <span
                              className={
                                r.isActive ? 'text-emerald-700' : 'text-red-600'
                              }
                            >
                              {r.isActive ? 'Active' : 'Deactivated'}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right space-x-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleExtendTrial(r)}
                              className="px-2.5 py-1.5 rounded-md border border-slate-200 hover:bg-slate-100 text-xs font-medium cursor-pointer"
                            >
                              +7d Trial
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleActive(r)}
                              className={`px-2.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                                r.isActive
                                  ? 'bg-red-50 text-red-700 hover:bg-red-100'
                                  : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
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
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Snapshot File</th>
                    <th className="py-3 px-4 font-semibold">Created</th>
                    <th className="py-3 px-4 font-semibold">Restaurants</th>
                    <th className="py-3 px-4 font-semibold">Orders</th>
                    <th className="py-3 px-4 font-semibold text-right">Size</th>
                    <th className="py-3 px-4 font-semibold text-right">Download</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data?.backups ?? []).map((b) => (
                    <tr key={b.filename} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono text-xs font-semibold">
                        {b.filename}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 tabular-nums">
                        {new Date(b.createdAt).toLocaleString()}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums">
                        {b.restaurantCount}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums">
                        {b.orderCount}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                        {(b.sizeBytes / 1024).toFixed(1)} KB
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleDownloadBackup(b.filename)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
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
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            {(data?.errorLogs ?? []).length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">
                No server errors recorded. All API routes operating cleanly.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {data?.errorLogs.map((log) => (
                  <div key={log.id} className="py-3 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-red-700">
                        {log.statusCode} · {log.method} {log.route}
                      </span>
                      <span className="font-mono text-slate-500 tabular-nums">
                        {new Date(log.timestamp).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-slate-700">{log.message}</p>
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
