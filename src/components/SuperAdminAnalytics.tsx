import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Clock,
  Download,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ErrorLogEntry, ShopRequest } from '../shared/types';

export interface AnalyticsRestaurantRow {
  id: string;
  name: string;
  slug: string;
  isOpen: boolean;
  status?: string;
  trialEndsAt?: string;
  createdAt?: string;
  activeServiceMode?: string;
  stats: {
    totalOrders: number;
    activeOrders?: number;
    revenueLkr: number;
    activeTables: number;
    activeRooms?: number;
    staffCount?: number;
  };
}

interface SuperAdminAnalyticsProps {
  restaurants: AnalyticsRestaurantRow[];
  shopRequests: ShopRequest[];
  errorLogs: ErrorLogEntry[];
  isDark?: boolean;
  onOpenShopRequests?: () => void;
  onOpenLogs?: () => void;
}

type RangeKey = '7d' | '30d' | '90d' | '1y' | 'all' | 'custom';

function getBucketKey(date: Date, useMonthly: boolean): { sortKey: string; label: string } {
  const iso = date.toISOString();
  if (useMonthly) {
    const ym = iso.slice(0, 7);
    return { sortKey: ym, label: ym };
  }
  const ymd = iso.slice(0, 10);
  return { sortKey: ymd, label: ymd.slice(5) };
}

function getCutoffMs(range: RangeKey, customStart: string): number {
  const now = Date.now();
  if (range === '7d') return now - 7 * 86400000;
  if (range === '30d') return now - 30 * 86400000;
  if (range === '90d') return now - 90 * 86400000;
  if (range === '1y') return now - 365 * 86400000;
  if (range === 'custom' && customStart) {
    const parsed = Date.parse(customStart);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function getEndMs(range: RangeKey, customEnd: string): number {
  if (range === 'custom' && customEnd) {
    const parsed = Date.parse(customEnd);
    return Number.isFinite(parsed) ? parsed + 86400000 - 1 : Number.MAX_SAFE_INTEGER;
  }
  return Number.MAX_SAFE_INTEGER;
}

export function SuperAdminAnalytics({
  restaurants,
  shopRequests,
  errorLogs,
  isDark = false,
  onOpenShopRequests,
  onOpenLogs,
}: SuperAdminAnalyticsProps) {
  const [range, setRange] = useState<RangeKey>('30d');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [excludeDemo, setExcludeDemo] = useState(true);

  const invertedCustomRange = Boolean(
    range === 'custom' &&
      customStart &&
      customEnd &&
      Date.parse(customStart) > Date.parse(customEnd),
  );

  const metrics = useMemo(() => {
    const startMs = getCutoffMs(range, customStart);
    const endMs = getEndMs(range, customEnd);
    const inRange = (iso?: string) => {
      if (invertedCustomRange) return false;
      if (!iso) return range === 'all';
      const ts = Date.parse(iso);
      if (!Number.isFinite(ts)) return false;
      return ts >= startMs && ts <= endMs;
    };

    const filteredRestaurants = restaurants.filter((r) => {
      if (excludeDemo && /demo|test|sandbox/i.test(`${r.name} ${r.slug}`)) return false;
      return true;
    });

    const filteredRequests = shopRequests.filter((r) => inRange(r.createdAt));
    const filteredErrors = errorLogs.filter((e) => inRange(e.timestamp));

    const totalOrders = filteredRestaurants.reduce(
      (sum, r) => sum + (r.stats.totalOrders ?? 0),
      0,
    );
    const totalGmv = filteredRestaurants.reduce(
      (sum, r) => sum + (r.stats.revenueLkr ?? 0),
      0,
    );

    const reqTotal = filteredRequests.length;
    const reqConverted = filteredRequests.filter((r) => r.status === 'converted').length;
    const reqPending = filteredRequests.filter((r) => r.status === 'pending').length;
    const reqDenied = filteredRequests.filter((r) => r.status === 'denied').length;
    const conversionRate = reqTotal > 0 ? Math.round((reqConverted / reqTotal) * 100) : 0;

    const convertDurations = filteredRequests
      .filter((r) => r.status === 'converted' && r.convertedAt)
      .map((r) => Math.max(0, (Date.parse(r.convertedAt!) - Date.parse(r.createdAt)) / 3600000))
      .filter((h) => Number.isFinite(h));
    const avgConvertHours =
      convertDurations.length > 0
        ? Math.round(convertDurations.reduce((a, b) => a + b, 0) / convertDurations.length)
        : null;

    const now = Date.now();
    const activeCount = filteredRestaurants.filter((r) => r.isOpen).length;
    const trialsExpiringSoon = filteredRestaurants.filter((r) => {
      if (!r.trialEndsAt) return false;
      const diff = Date.parse(r.trialEndsAt) - now;
      return diff >= 0 && diff <= 7 * 86400000;
    });
    const inactiveVenues = filteredRestaurants.filter(
      (r) => (r.stats.totalOrders ?? 0) === 0,
    );

    const useMonthly = range === '1y' || range === 'all';
    const dayMap = new Map<
      string,
      { day: string; requests: number; converted: number; errors: number }
    >();
    const pushBucket = (iso?: string, field?: 'requests' | 'converted' | 'errors') => {
      if (!iso || !field) return;
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return;
      const { sortKey, label } = getBucketKey(d, useMonthly);
      const cur = dayMap.get(sortKey) ?? { day: label, requests: 0, converted: 0, errors: 0 };
      cur[field] += 1;
      dayMap.set(sortKey, cur);
    };

    filteredRequests.forEach((r) => {
      pushBucket(r.createdAt, 'requests');
      if (r.status === 'converted') {
        pushBucket(r.convertedAt || r.updatedAt || r.createdAt, 'converted');
      }
    });
    filteredErrors.forEach((e) => pushBucket(e.timestamp, 'errors'));

    const timeline = Array.from(dayMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, v]) => v);

    const funnel = [
      { stage: 'Pending', count: reqPending },
      { stage: 'Converted', count: reqConverted },
      { stage: 'Denied', count: reqDenied },
    ];

    const topVenues = [...filteredRestaurants]
      .sort((a, b) => (b.stats.revenueLkr ?? 0) - (a.stats.revenueLkr ?? 0))
      .slice(0, 6);

    const modeSplit = {
      tablesOnly: filteredRestaurants.filter((r) => r.activeServiceMode === 'tables').length,
      roomsOnly: filteredRestaurants.filter((r) => r.activeServiceMode === 'rooms').length,
      both: filteredRestaurants.filter(
        (r) => !r.activeServiceMode || r.activeServiceMode === 'tables_rooms',
      ).length,
    };

    return {
      filteredRestaurants,
      totalOrders,
      totalGmv,
      reqTotal,
      reqConverted,
      reqPending,
      reqDenied,
      conversionRate,
      avgConvertHours,
      activeCount,
      trialsExpiringSoon,
      inactiveVenues,
      errorCount: filteredErrors.length,
      timeline,
      funnel,
      topVenues,
      modeSplit,
    };
  }, [
    restaurants,
    shopRequests,
    errorLogs,
    range,
    customStart,
    customEnd,
    excludeDemo,
    invertedCustomRange,
  ]);

  const handleExportCsv = () => {
    const rows: string[][] = [
      ['Metric', 'Value'],
      ['Range', range === 'custom' ? `${customStart || '...'} to ${customEnd || '...'}` : range],
      ['Exclude Demo/Test', excludeDemo ? 'Yes' : 'No'],
      ['Cumulative GMV (LKR)', String(metrics.totalGmv)],
      ['Cumulative Orders', String(metrics.totalOrders)],
      ['Open Venues', String(metrics.activeCount)],
      ['0-Order Venues', String(metrics.inactiveVenues.length)],
      ['Shop Requests in Range', String(metrics.reqTotal)],
      ['Converted Requests in Range', String(metrics.reqConverted)],
      ['Conversion Rate (%)', String(metrics.conversionRate)],
      ['Avg Convert Time (hours)', metrics.avgConvertHours !== null ? String(metrics.avgConvertHours) : 'N/A'],
      ['Error Logs in Range', String(metrics.errorCount)],
      ['', ''],
      ['Top Venue', 'Orders / Revenue (LKR)'],
      ...metrics.topVenues.map((v) => [
        v.name,
        `${v.stats.totalOrders ?? 0} orders / LKR ${v.stats.revenueLkr ?? 0}`,
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `thezeroes-sa-analytics-${range}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const axisTickColor = isDark ? '#A1A1AA' : '#52525B';
  const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
  const tooltipStyle = isDark
    ? {
        backgroundColor: '#16161B',
        border: '1px solid rgba(255,255,255,0.14)',
        borderRadius: '12px',
        color: '#F4F4F5',
        fontSize: '12px',
      }
    : {
        backgroundColor: '#FFFFFF',
        border: '1px solid rgba(0,0,0,0.1)',
        borderRadius: '12px',
        color: '#111827',
        fontSize: '12px',
      };

  return (
    <div className="space-y-5">
      {/* Range Filter + Controls */}
      <div className="bg-white border border-black/8 rounded-[22px] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['7d', '30d', '90d', '1y', 'all', 'custom'] as RangeKey[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setRange(key)}
              className={`h-8 px-3 rounded-full text-xs font-semibold uppercase transition-colors cursor-pointer ${
                range === key
                  ? 'bg-black text-white'
                  : 'bg-[#F2F2F7] text-[#3C3C43] hover:bg-[#E5E5EA]'
              }`}
            >
              {key === 'all' ? 'All Time' : key}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {range === 'custom' && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <input
                type="date"
                aria-label="Start date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="h-8 px-2.5 rounded-lg bg-[#F2F2F7] border border-black/10 text-xs text-black"
              />
              <span className="text-[#3C3C43]/60">to</span>
              <input
                type="date"
                aria-label="End date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="h-8 px-2.5 rounded-lg bg-[#F2F2F7] border border-black/10 text-xs text-black"
              />
            </div>
          )}

          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#3C3C43] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={excludeDemo}
              onChange={(e) => setExcludeDemo(e.target.checked)}
              className="rounded border-black/20"
            />
            Exclude Demo/Test
          </label>

          <button
            type="button"
            onClick={handleExportCsv}
            className="h-8 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {invertedCustomRange && (
        <div
          role="alert"
          className="rounded-2xl bg-[#FF3B30]/10 border border-[#FF3B30]/25 px-4 py-2.5 text-xs font-semibold text-[#FF3B30]"
        >
          Start date is after end date. Swap the dates to view metrics for this range.
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-black/8 rounded-[20px] p-4">
          <div className="text-[11px] font-semibold text-[#3C3C43]/70">Cumulative GMV</div>
          <div className="text-xl sm:text-2xl font-bold text-black tabular-nums mt-1">
            LKR {metrics.totalGmv.toLocaleString()}
          </div>
          <div className="text-[11px] text-[#3C3C43]/60 mt-1">
            {metrics.totalOrders.toLocaleString()} total orders · {metrics.filteredRestaurants.length} venues
          </div>
        </div>

        <div className="bg-white border border-black/8 rounded-[20px] p-4">
          <div className="text-[11px] font-semibold text-[#3C3C43]/70 flex items-center gap-1">
            <TrendingUp className="w-3.5 h-3.5 text-[#34C759]" />
            Request Conversion
          </div>
          <div className="text-xl sm:text-2xl font-bold text-[#34C759] tabular-nums mt-1">
            {metrics.conversionRate}%
          </div>
          <div className="text-[11px] text-[#3C3C43]/60 mt-1">
            {metrics.reqConverted} of {metrics.reqTotal} requests
            {metrics.avgConvertHours !== null ? ` · avg ${metrics.avgConvertHours}h` : ''}
          </div>
        </div>

        <div className="bg-white border border-black/8 rounded-[20px] p-4">
          <div className="text-[11px] font-semibold text-[#3C3C43]/70">Open vs. 0-Order</div>
          <div className="text-xl sm:text-2xl font-bold text-[#007AFF] tabular-nums mt-1">
            {metrics.activeCount} / {metrics.inactiveVenues.length}
          </div>
          <div className="text-[11px] text-[#3C3C43]/60 mt-1">
            Open now vs. no orders yet
          </div>
        </div>

        <div className="bg-white border border-black/8 rounded-[20px] p-4">
          <div className="text-[11px] font-semibold text-[#3C3C43]/70 flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5 text-[#FF9500]" />
            Errors in Range
          </div>
          <div className="text-xl sm:text-2xl font-bold text-[#FF9500] tabular-nums mt-1">
            {metrics.errorCount}
          </div>
          <button
            type="button"
            onClick={onOpenLogs}
            className="text-[11px] font-semibold text-[#007AFF] hover:underline mt-1 inline-flex items-center gap-0.5 cursor-pointer"
          >
            Inspect Logs <ArrowUpRight className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Charts */}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 bg-white border border-black/8 rounded-[22px] p-5">
          <h3 className="text-sm font-bold text-black mb-1">Leads &amp; Error Trend</h3>
          <p className="text-xs text-[#3C3C43]/65 mb-4">
            Spot sales spikes and catch error surges right after deployments.
          </p>
          {metrics.timeline.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-[#3C3C43]/60">
              No requests or error events in this range.
            </div>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={metrics.timeline}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                  <XAxis dataKey="day" tick={{ fontSize: 11, fill: axisTickColor }} stroke={gridStroke} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: axisTickColor }} stroke={gridStroke} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Area type="monotone" dataKey="requests" stroke="#007AFF" fill="#007AFF" fillOpacity={0.18} name="Shop Requests" />
                  <Area type="monotone" dataKey="converted" stroke="#34C759" fill="#34C759" fillOpacity={0.18} name="Converted" />
                  <Area type="monotone" dataKey="errors" stroke="#FF3B30" fill="#FF3B30" fillOpacity={0.14} name="Errors" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-4 bg-white border border-black/8 rounded-[22px] p-5">
          <div className="flex items-center justify-between mb-1">
            <h3 className="text-sm font-bold text-black">Shop Request Funnel</h3>
            <button
              type="button"
              onClick={onOpenShopRequests}
              className="text-[11px] font-semibold text-[#007AFF] hover:underline cursor-pointer"
            >
              Open Tab
            </button>
          </div>
          <p className="text-xs text-[#3C3C43]/65 mb-4">Pending vs. converted vs. denied.</p>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.funnel}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                <XAxis dataKey="stage" tick={{ fontSize: 11, fill: axisTickColor }} stroke={gridStroke} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: axisTickColor }} stroke={gridStroke} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)' }} />
                <Bar dataKey="count" fill="#5B5CE6" radius={[8, 8, 0, 0]} name="Requests" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Bottom Actionable Lists */}
      <div className="grid lg:grid-cols-12 gap-4">
        {/* Top Venues */}
        <div className="lg:col-span-7 bg-white border border-black/8 rounded-[22px] p-5">
          <h3 className="text-sm font-bold text-black mb-3">Top Venues (Cumulative GMV)</h3>
          {metrics.topVenues.length === 0 ? (
            <p className="text-xs text-[#3C3C43]/60 py-6 text-center">No venues found.</p>
          ) : (
            <div className="divide-y divide-black/6">
              {metrics.topVenues.map((v, idx) => (
                <div key={v.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0 truncate">
                    <span className="font-mono text-[#3C3C43]/50 mr-2">#{idx + 1}</span>
                    <span className="font-semibold text-black">{v.name}</span>
                    <span className="text-[#3C3C43]/60 ml-2">
                      {v.stats.totalOrders ?? 0} orders
                    </span>
                  </div>
                  <span className="font-mono font-bold text-black tabular-nums shrink-0">
                    LKR {(v.stats.revenueLkr ?? 0).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Churn / Follow-up Watchlist */}
        <div className="lg:col-span-5 bg-white border border-black/8 rounded-[22px] p-5 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-black flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-[#FF9500]" />
              Trials Expiring (≤ 7d)
            </h3>
            {metrics.trialsExpiringSoon.length === 0 ? (
              <p className="text-xs text-[#3C3C43]/60 mt-1.5">No trials expiring this week.</p>
            ) : (
              <ul className="mt-2 space-y-1.5 text-xs">
                {metrics.trialsExpiringSoon.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-black truncate">{r.name}</span>
                    <span className="font-mono text-[#FF9500] shrink-0">
                      {r.trialEndsAt ? new Date(r.trialEndsAt).toLocaleDateString() : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {metrics.inactiveVenues.length > 0 && (
            <div className="pt-3 border-t border-black/8">
              <h3 className="text-xs font-bold text-black uppercase tracking-wide">
                0-Order Venues ({metrics.inactiveVenues.length})
              </h3>
              <ul className="mt-2 space-y-1 text-xs max-h-24 overflow-y-auto pr-1">
                {metrics.inactiveVenues.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2 text-[#3C3C43]/80">
                    <span className="truncate">{r.name}</span>
                    <span className="text-[10px] font-mono text-[#FF9500] shrink-0">Needs follow-up</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="pt-3 border-t border-black/8">
            <h3 className="text-xs font-bold text-black uppercase tracking-wide">
              Service Mode Split
            </h3>
            <div className="mt-2 grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded-xl bg-[#F2F2F7] py-2">
                <div className="font-bold text-black tabular-nums">{metrics.modeSplit.tablesOnly}</div>
                <div className="text-[10px] text-[#3C3C43]/70">Tables</div>
              </div>
              <div className="rounded-xl bg-[#F2F2F7] py-2">
                <div className="font-bold text-black tabular-nums">{metrics.modeSplit.roomsOnly}</div>
                <div className="text-[10px] text-[#3C3C43]/70">Rooms</div>
              </div>
              <div className="rounded-xl bg-[#F2F2F7] py-2">
                <div className="font-bold text-black tabular-nums">{metrics.modeSplit.both}</div>
                <div className="text-[10px] text-[#3C3C43]/70">Both</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
