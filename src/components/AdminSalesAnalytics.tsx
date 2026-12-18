import { useMemo, useState } from 'react';
import { Calendar, Check, ChevronDown, ChevronRight, Download, X } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  buildDailyRevenueSeries,
  buildOrderAnalysis,
  buildPeakHoursSeries,
  filterOrdersByTimeframe,
  toLocalDateKey,
  type AnalyticsTimeframe,
  type CategoryBreakdownPoint,
  type CustomDateRange,
  type DailyRevenuePoint,
  type HourlyOrderPoint,
  type StatusBreakdownPoint,
} from '../shared/analytics';
import { calculateFinalBill, formatLkr, normalizeLocationType, normalizeServiceMode } from '../shared/orderLogic';
import type { Category, MenuItem, Order, Restaurant, ServiceMode } from '../shared/types';
import { IosSheet } from './IosSheet';
import { SwipeableCarousel } from './ui/SwipeableCarousel';

interface AdminSalesAnalyticsProps {
  orders: Order[];
  menuItems: MenuItem[];
  categories: Category[];
  billingConfig?: Restaurant['billingConfig'];
  activeServiceMode?: ServiceMode;
  onSwitchToOrders?: () => void;
  compact?: boolean;
  onOpenFullAnalytics?: () => void;
}

interface TooltipPayloadEntry<T> {
  payload?: T;
  value?: number;
}

interface CustomTooltipProps<T> {
  active?: boolean;
  payload?: ReadonlyArray<TooltipPayloadEntry<T>>;
}

function formatAxisLkr(value: number): string {
  if (value === 0) return '0';
  if (value >= 1000) {
    const k = value / 1000;
    return `${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return String(value);
}

function RevenueTooltip({ active, payload }: CustomTooltipProps<DailyRevenuePoint>) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="bg-slate-950 text-white rounded-lg px-3.5 py-2.5 text-xs shadow-lg border border-slate-800 space-y-1">
      <div className="font-semibold text-slate-200">{point.label}</div>
      <div className="font-mono text-sm font-bold text-white tabular-nums">
        {formatLkr(point.revenue)}
      </div>
      <div className="text-slate-300 tabular-nums">
        {point.orders} {point.orders === 1 ? 'order' : 'orders'} · Avg{' '}
        {formatLkr(point.avgOrderValue)}
      </div>
      {point.cancelled > 0 && (
        <div className="text-red-300 tabular-nums">
          {point.cancelled} cancelled
        </div>
      )}
    </div>
  );
}

function PeakHoursTooltip({ active, payload }: CustomTooltipProps<HourlyOrderPoint>) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="bg-slate-950 text-white rounded-lg px-3.5 py-2.5 text-xs shadow-lg border border-slate-800 space-y-1">
      <div className="font-semibold text-slate-200">
        {point.label} Window {point.isPeak ? '· Peak Hour' : ''}
      </div>
      <div className="font-mono text-sm font-bold text-white tabular-nums">
        {point.orders} {point.orders === 1 ? 'order' : 'orders'}
      </div>
      <div className="font-mono text-slate-300 tabular-nums">
        {formatLkr(point.revenue)}
      </div>
    </div>
  );
}

function StatusTooltip({ active, payload }: CustomTooltipProps<StatusBreakdownPoint>) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="bg-slate-950 text-white rounded-lg px-3 py-2 text-xs shadow-lg border border-slate-800 space-y-0.5">
      <div className="font-semibold text-white">{point.label}</div>
      <div className="font-mono text-slate-200 tabular-nums">
        {point.count} ({point.percentage}%) · {formatLkr(point.revenue)}
      </div>
    </div>
  );
}

function CategoryTooltip({ active, payload }: CustomTooltipProps<CategoryBreakdownPoint>) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  return (
    <div className="bg-slate-950 text-white rounded-lg px-3 py-2 text-xs shadow-lg border border-slate-800 space-y-0.5">
      <div className="font-semibold text-white">{point.name}</div>
      <div className="font-mono text-slate-200 tabular-nums">
        {formatLkr(point.revenue)} ({point.sharePct}%) · {point.units} items
      </div>
    </div>
  );
}

const TIMEFRAME_OPTIONS: Array<{ id: Exclude<AnalyticsTimeframe, 'custom'>; label: string; sub: string }> = [
  { id: '7d', label: 'Last 7 days', sub: 'Rolling 7-day window' },
  { id: '14d', label: 'Last 14 days', sub: 'Past 2 weeks' },
  { id: '28d', label: 'Last 28 days', sub: 'Past 4 weeks' },
  { id: '90d', label: 'Last 90 days', sub: 'Quarter overview' },
  { id: '365d', label: 'Last 365 days', sub: 'Past 12 months' },
  { id: 'all', label: 'Lifetime', sub: 'All recorded history' },
];

function formatShortDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function AdminSalesAnalytics({
  orders,
  menuItems,
  categories,
  billingConfig,
  activeServiceMode = 'tables_rooms',
  onSwitchToOrders,
  compact = false,
  onOpenFullAnalytics,
}: AdminSalesAnalyticsProps) {
  const todayKey = toLocalDateKey(new Date());
  const weekAgoDate = new Date();
  weekAgoDate.setDate(weekAgoDate.getDate() - 6);
  const weekAgoKey = toLocalDateKey(weekAgoDate);

  const [timeframe, setTimeframe] = useState<AnalyticsTimeframe>('28d');
  const [customRange, setCustomRange] = useState<CustomDateRange>({
    start: weekAgoKey,
    end: todayKey,
  });
  const [draftCustom, setDraftCustom] = useState<CustomDateRange>({
    start: weekAgoKey,
    end: todayKey,
  });
  const [dateSheetOpen, setDateSheetOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const resolvedMode = normalizeServiceMode(activeServiceMode);

  const scopedOrders = useMemo(
    () => filterOrdersByTimeframe(orders, timeframe, Date.now(), customRange),
    [orders, timeframe, customRange],
  );

  const dailySeries = useMemo(
    () => buildDailyRevenueSeries(scopedOrders, timeframe, Date.now(), customRange),
    [scopedOrders, timeframe, customRange],
  );

  const peakHours = useMemo(
    () => buildPeakHoursSeries(scopedOrders),
    [scopedOrders],
  );

  const analysis = useMemo(
    () => buildOrderAnalysis(scopedOrders, menuItems, categories),
    [scopedOrders, menuItems, categories],
  );

  const activeStatusSlices = analysis.statusBreakdown.filter((s) => s.count > 0);

  const taxReport = useMemo(() => {
    const scPct = Math.max(0, Number(billingConfig?.serviceChargePercent ?? 0));
    const vatPct = Math.max(0, Number(billingConfig?.vatPercent ?? 0));
    const applyScToRooms = billingConfig?.applyServiceChargeToRooms !== false;
    const valid = scopedOrders.filter((o) => o.status !== 'cancelled');
    const monthMap = new Map<
      string,
      { monthKey: string; label: string; orders: number; net: number; serviceCharge: number; vat: number; gross: number }
    >();
    let totalNet = 0;
    let totalSc = 0;
    let totalVat = 0;
    let totalGross = 0;
    for (const order of valid) {
      const isRoom = normalizeLocationType(order.locationType, order.tableNumber) === 'room';
      const bill = calculateFinalBill({
        foodSubtotal: order.subtotal,
        isRoom,
        serviceChargePercent: scPct,
        vatPercent: vatPct,
        applyServiceChargeToRooms: applyScToRooms,
      });
      totalNet += bill.subtotal;
      totalSc += bill.serviceCharge;
      totalVat += bill.vat;
      totalGross += bill.grandTotal;

      const dt = new Date(order.createdAt);
      const y = dt.getFullYear();
      const m = dt.getMonth();
      const key = `${y}-${String(m + 1).padStart(2, '0')}`;
      const label = dt.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
      const existing = monthMap.get(key) ?? {
        monthKey: key,
        label,
        orders: 0,
        net: 0,
        serviceCharge: 0,
        vat: 0,
        gross: 0,
      };
      existing.orders += 1;
      existing.net += bill.subtotal;
      existing.serviceCharge += bill.serviceCharge;
      existing.vat += bill.vat;
      existing.gross += bill.grandTotal;
      monthMap.set(key, existing);
    }
    const months = Array.from(monthMap.values()).sort((a, b) => b.monthKey.localeCompare(a.monthKey));
    return { scPct, vatPct, ordersCount: valid.length, totalNet, totalSc, totalVat, totalGross, months };
  }, [scopedOrders, billingConfig]);

  const handleExportTaxCsv = () => {
    const header = ['Month', 'Orders', 'Net Sales (LKR)', `Service Charge (${taxReport.scPct}%) (LKR)`, `VAT (${taxReport.vatPct}%) (LKR)`, 'Gross Total (LKR)'];
    const rows = taxReport.months.map((m) => [m.label, m.orders, m.net, m.serviceCharge, m.vat, m.gross]);
    rows.push(['TOTAL', taxReport.ordersCount, taxReport.totalNet, taxReport.totalSc, taxReport.totalVat, taxReport.totalGross]);
    const csv = [header, ...rows]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `thezeroes-tax-report-${toLocalDateKey(new Date())}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section aria-label="Sales and order analytics" className="space-y-6">
      {/* Analytics Header & Timeframe Control */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          {onOpenFullAnalytics ? (
            <button
              type="button"
              onClick={onOpenFullAnalytics}
              className="group inline-flex items-center gap-1.5 text-base font-bold text-black hover:text-[#007AFF] transition-colors cursor-pointer"
            >
              <span>Sales &amp; Order Analytics</span>
              <ChevronRight className="w-4 h-4 text-[#3C3C43]/60 group-hover:text-[#007AFF] group-hover:translate-x-0.5 transition-all" />
            </button>
          ) : (
            <h2 className="text-base font-bold text-slate-950">
              Sales &amp; Order Analytics
            </h2>
          )}
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {analysis.validOrders} valid {analysis.validOrders === 1 ? 'order' : 'orders'} ·{' '}
            Avg ticket {formatLkr(analysis.avgOrderValue)} · Peak window {peakHours.peakHourRange}
          </p>
        </div>

        {compact && onOpenFullAnalytics ? (
          <button
            type="button"
            onClick={onOpenFullAnalytics}
            className="h-8 px-3.5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black inline-flex items-center gap-1 self-start cursor-pointer ios-press"
          >
            <span>Full Report</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setDraftCustom(customRange);
              setCustomOpen(timeframe === 'custom');
              setDateSheetOpen(true);
            }}
            aria-label="Select analytics date range"
            className="h-10 px-4 rounded-full bg-white border border-black/10 hover:bg-[#F2F2F7] text-left inline-flex items-center gap-2.5 self-start cursor-pointer ios-press shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
          >
            <Calendar className="w-4 h-4 text-[#007AFF] shrink-0" />
            <div className="leading-tight">
              <div className="text-xs font-bold text-black">
                {timeframe === 'custom'
                  ? 'Custom range'
                  : TIMEFRAME_OPTIONS.find((o) => o.id === timeframe)?.label ?? 'Last 28 days'}
              </div>
              <div className="text-[10px] text-[#3C3C43]/65 tabular-nums">
                {timeframe === 'custom'
                  ? `${formatShortDate(customRange.start)} – ${formatShortDate(customRange.end)}`
                  : timeframe === 'all'
                    ? 'All recorded dates'
                    : TIMEFRAME_OPTIONS.find((o) => o.id === timeframe)?.sub}
              </div>
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-[#3C3C43]/60 shrink-0" />
          </button>
        )}
      </div>

      {/* Primary Charts: Mobile SwipeableCarousel + Desktop 12-col Grid */}
      {(() => {
        const revenueCard = (
          <div className="xl:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between h-full">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 sm:gap-4 mb-4">
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-950">Daily Revenue (LKR)</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Excludes cancelled orders · Hover points for ticket averages
              </p>
            </div>
            <div className="sm:text-right shrink-0">
              <div className="font-mono text-lg font-bold text-slate-950 tabular-nums">
                {formatLkr(analysis.grossRevenue)}
              </div>
              <div className="text-xs text-slate-500 tabular-nums">
                {formatLkr(analysis.servedRevenue)} served
              </div>
            </div>
          </div>

          <div className="h-64 w-full" data-testid="daily-revenue-chart">
            {scopedOrders.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                No orders recorded for this timeframe yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={dailySeries}
                  margin={{ top: 8, right: 18, left: 0, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="dailyRevenueFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563EB" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#2563EB" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: 'var(--chart-tick, #64748B)' }}
                    axisLine={false}
                    tickLine={false}
                    padding={{ left: 8, right: 8 }}
                    minTickGap={18}
                    interval={dailySeries.length > 10 ? 'preserveStartEnd' : 0}
                  />
                  <YAxis
                    tickFormatter={formatAxisLkr}
                    tick={{ fontSize: 11, fill: 'var(--chart-tick, #64748B)' }}
                    axisLine={false}
                    tickLine={false}
                    width={46}
                  />
                  <Tooltip content={<RevenueTooltip />} />
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    stroke="#2563EB"
                    strokeWidth={2.25}
                    fill="url(#dailyRevenueFill)"
                    activeDot={{ r: 5, fill: '#2563EB', stroke: '#FFFFFF', strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
        );

        const peakCard = (
          <div className="xl:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between h-full">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 sm:gap-3 mb-4">
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-950">Peak Ordering Hours</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Orders by service hour · Blue marks peak
              </p>
            </div>
            <div className="sm:text-right shrink-0">
              <div className="font-mono text-lg font-bold text-blue-600 tabular-nums">
                {peakHours.peakHourLabel}
              </div>
              <div className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
                {peakHours.peakOrders} {peakHours.peakOrders === 1 ? 'order' : 'orders'} ·{' '}
                {formatLkr(peakHours.peakRevenue)}
              </div>
            </div>
          </div>

          <div className="h-64 w-full" data-testid="peak-hours-chart">
            {analysis.validOrders === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                Hourly traffic appears once orders arrive.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={peakHours.hourly}
                  margin={{ top: 8, right: 4, left: -16, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fontSize: 11, fill: 'var(--chart-tick, #64748B)' }}
                    axisLine={false}
                    tickLine={false}
                    interval={1}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: 'var(--chart-tick, #64748B)' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(120, 120, 128, 0.14)' }}
                    content={<PeakHoursTooltip />}
                  />
                  <Bar dataKey="orders" radius={[4, 4, 0, 0]} maxBarSize={24}>
                    {peakHours.hourly.map((entry) => (
                      <Cell
                        key={entry.hour24}
                        fill={
                          entry.isPeak
                            ? '#2563EB'
                            : entry.orders > 0
                              ? '#334155'
                              : '#E2E8F0'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
        );

        return (
          <>
            <SwipeableCarousel
              className="md:hidden"
              slides={[
                { id: 'revenue', content: revenueCard },
                { id: 'peak', content: peakCard },
              ]}
            />
            <div className="hidden md:grid md:grid-cols-1 xl:grid-cols-12 gap-5">
              {revenueCard}
              {peakCard}
            </div>
          </>
        );
      })()}

      {!compact && (
        <>
          {/* Service Channel Split: Dining Tables vs Hotel Rooms */}
      <div
        className="bg-white border border-slate-200 rounded-xl p-5"
        data-testid="channel-breakdown-panel"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-bold text-slate-950">
              {resolvedMode === 'tables'
                ? 'Dining Table Channel Performance'
                : resolvedMode === 'rooms'
                  ? 'Hotel Room Service Performance'
                  : 'Service Channel Split'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {resolvedMode === 'tables_rooms'
                ? 'Revenue & ticket share across dining tables and in-room service'
                : 'Active property channel revenue & order volume'}
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
            {formatLkr(analysis.grossRevenue)} valid total
          </span>
        </div>

        <div
          className={`grid gap-4 ${
            resolvedMode === 'tables_rooms' ? 'sm:grid-cols-2' : 'grid-cols-1'
          }`}
        >
          {analysis.channelBreakdown
            .filter((ch) => {
              if (resolvedMode === 'tables') return ch.channel === 'table';
              if (resolvedMode === 'rooms') return ch.channel === 'room';
              return true;
            })
            .map((ch) => (
              <div
                key={ch.channel}
                className="border border-black/8 rounded-2xl p-4 bg-[#F2F2F7]"
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-bold text-black">
                    {ch.label}
                  </span>
                  <span className="font-mono text-xs font-semibold text-[#3C3C43]/75 tabular-nums">
                    {ch.sharePct}% of sales
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2 mb-2.5">
                  <span className="font-mono text-lg font-bold text-black tabular-nums">
                    {formatLkr(ch.revenue)}
                  </span>
                  <span className="text-xs text-[#3C3C43]/65 tabular-nums">
                    {ch.orders} {ch.orders === 1 ? 'order' : 'orders'}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-black/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      ch.channel === 'room' ? 'bg-[#9333EA]' : 'bg-[#007AFF]'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, ch.sharePct))}%` }}
                  />
                </div>
              </div>
            ))}
        </div>
      </div>

      {/* Order Analysis Section: Status Mix & Category / Dish Performance */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Order Status Breakdown */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-950">Order Status Analysis</h3>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {analysis.completionRate}% fulfilled · {analysis.cancellationRate}% cancelled
              </p>
            </div>
            {onSwitchToOrders && (
              <button
                type="button"
                onClick={onSwitchToOrders}
                className="text-xs font-semibold text-blue-600 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Inspect queue
              </button>
            )}
          </div>

          {analysis.totalOrders === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
              No order status data in selected timeframe.
            </div>
          ) : (
            <div className="grid sm:grid-cols-12 gap-4 items-center">
              <div className="sm:col-span-5 h-44 relative" data-testid="order-status-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={activeStatusSlices}
                      dataKey="count"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      innerRadius={44}
                      outerRadius={66}
                      paddingAngle={2}
                      stroke="none"
                    >
                      {activeStatusSlices.map((slice) => (
                        <Cell key={slice.status} fill={slice.color} />
                      ))}
                    </Pie>
                    <Tooltip content={<StatusTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="font-mono text-lg font-bold text-slate-950 tabular-nums leading-none">
                    {analysis.totalOrders}
                  </span>
                  <span className="text-[11px] text-slate-500 mt-0.5">orders</span>
                </div>
              </div>

              <div className="sm:col-span-7 divide-y divide-slate-100">
                {analysis.statusBreakdown.map((row) => (
                  <div
                    key={row.status}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-2.5 h-2.5 rounded-xs shrink-0 ${
                          row.status === 'served'
                            ? 'bg-emerald-600'
                            : row.status === 'ready'
                              ? 'bg-teal-600'
                              : row.status === 'preparing'
                                ? 'bg-amber-600'
                                : row.status === 'received'
                                  ? 'bg-blue-600'
                                  : 'bg-red-600'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="font-medium text-slate-800 truncate">
                        {row.label}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                      <span className="text-slate-950 font-semibold">
                        {row.count} ({row.percentage}%)
                      </span>
                      <span className="text-slate-500 w-20 text-right">
                        {formatLkr(row.revenue)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Category Sales Breakdown & Top Dishes */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-950">
                Category &amp; Top Dish Breakdown
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Revenue contribution across menu categories and best-selling items
              </p>
            </div>
            <span className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
              Avg {formatLkr(analysis.avgOrderValue)} / order
            </span>
          </div>

          {analysis.categoryBreakdown.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
              Category breakdown populates when orders are placed.
            </div>
          ) : (
            <div className="grid md:grid-cols-12 gap-5 items-start">
              {/* Category Revenue Share Bar Chart */}
              <div className="md:col-span-6 space-y-2">
                <div className="h-44 w-full" data-testid="category-revenue-chart">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={analysis.categoryBreakdown}
                      layout="vertical"
                      margin={{ top: 2, right: 12, left: 0, bottom: 2 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                      <XAxis
                        type="number"
                        tickFormatter={formatAxisLkr}
                        tick={{ fontSize: 10, fill: 'var(--chart-tick, #64748B)' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={124}
                        tick={{ fontSize: 11, fill: 'var(--chart-label, #334155)' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: 'rgba(120, 120, 128, 0.14)' }}
                        content={<CategoryTooltip />}
                      />
                      <Bar dataKey="revenue" radius={[0, 4, 4, 0]} barSize={16}>
                        {analysis.categoryBreakdown.map((cat) => (
                          <Cell key={cat.categoryId} fill={cat.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Top Dishes Ledger */}
              <div className="md:col-span-6 divide-y divide-slate-100">
                {analysis.topItems.slice(0, 5).map((dish, idx) => (
                  <div
                    key={dish.menuItemId}
                    className="py-2 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-950 truncate">
                        <span className="font-mono text-slate-400 mr-1.5 tabular-nums">
                          0{idx + 1}
                        </span>
                        {dish.name}
                      </div>
                      <div className="text-[11px] text-slate-500 pl-5 tabular-nums">
                        {dish.units} sold · {dish.orderCount}{' '}
                        {dish.orderCount === 1 ? 'order' : 'orders'}
                      </div>
                    </div>
                    <span className="font-mono font-bold text-slate-950 tabular-nums shrink-0">
                      {formatLkr(dish.revenue)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Tax & Service Charge Breakdown */}
      <div className="bg-white dark:bg-[#1C1C1E] border border-slate-200 dark:border-white/10 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-950 dark:text-white">
              Tax &amp; Service Charge Breakdown
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              Net revenue, Service Charge ({taxReport.scPct}%), and VAT ({taxReport.vatPct}%) separated for monthly tax reporting
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportTaxCsv}
            disabled={taxReport.months.length === 0}
            className="h-9 px-3.5 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-950 hover:opacity-90 disabled:opacity-40 text-xs font-semibold inline-flex items-center gap-1.5 self-start sm:self-auto cursor-pointer ios-press"
          >
            <Download className="w-3.5 h-3.5" />
            Export Tax CSV
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#2C2C2E] p-3.5">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Net Sales</div>
            <div className="mt-1 font-mono text-base font-bold text-slate-950 dark:text-white tabular-nums">
              {formatLkr(taxReport.totalNet)}
            </div>
          </div>
          <div className="rounded-xl border border-blue-200/70 dark:border-blue-500/30 bg-blue-50/70 dark:bg-blue-500/10 p-3.5">
            <div className="text-[11px] font-semibold text-blue-700 dark:text-blue-300">
              Service Charge ({taxReport.scPct}%)
            </div>
            <div className="mt-1 font-mono text-base font-bold text-blue-900 dark:text-blue-200 tabular-nums">
              {formatLkr(taxReport.totalSc)}
            </div>
          </div>
          <div className="rounded-xl border border-amber-200/80 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 p-3.5">
            <div className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
              VAT Collected ({taxReport.vatPct}%)
            </div>
            <div className="mt-1 font-mono text-base font-bold text-amber-950 dark:text-amber-200 tabular-nums">
              {formatLkr(taxReport.totalVat)}
            </div>
          </div>
          <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 p-3.5">
            <div className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
              Gross Total
            </div>
            <div className="mt-1 font-mono text-base font-bold text-emerald-950 dark:text-emerald-200 tabular-nums">
              {formatLkr(taxReport.totalGross)}
            </div>
          </div>
        </div>

        {taxReport.months.length === 0 ? (
          <div className="text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-white/10 rounded-xl p-6 text-center">
            Monthly VAT and Service Charge totals will appear once valid orders are recorded.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-white/10">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-[#2C2C2E] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-white/10">
                <tr>
                  <th className="py-2.5 px-3.5 font-semibold">Month</th>
                  <th className="py-2.5 px-3.5 font-semibold text-right">Orders</th>
                  <th className="py-2.5 px-3.5 font-semibold text-right">Net Sales</th>
                  <th className="py-2.5 px-3.5 font-semibold text-right">Service Charge</th>
                  <th className="py-2.5 px-3.5 font-semibold text-right">VAT</th>
                  <th className="py-2.5 px-3.5 font-semibold text-right">Gross Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                {taxReport.months.map((m) => (
                  <tr key={m.monthKey} className="hover:bg-slate-50/70 dark:hover:bg-white/5">
                    <td className="py-2.5 px-3.5 font-semibold text-slate-900 dark:text-white">{m.label}</td>
                    <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">{m.orders}</td>
                    <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-slate-900 dark:text-white">{formatLkr(m.net)}</td>
                    <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-blue-700 dark:text-blue-300">{formatLkr(m.serviceCharge)}</td>
                    <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-amber-700 dark:text-amber-300">{formatLkr(m.vat)}</td>
                    <td className="py-2.5 px-3.5 text-right font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-300">{formatLkr(m.gross)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
        </>
      )}

      {/* YouTube Studio Date Range & Custom Calendar Sheet */}
      <IosSheet
        open={dateSheetOpen}
        onClose={() => {
          setCustomOpen(timeframe === 'custom');
          setDateSheetOpen(false);
        }}
        ariaLabel="Select Analytics Date Range"
        maxWidthClass="sm:max-w-md"
      >
        <div className="p-5 safe-bottom space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-bold text-black">Date Range</h3>
              <p className="text-xs text-[#3C3C43]/65">Choose a preset or pick custom dates</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setCustomOpen(timeframe === 'custom');
                setDateSheetOpen(false);
              }}
              aria-label="Close date range picker"
              className="w-8 h-8 rounded-full bg-[#767680]/12 flex items-center justify-center text-black cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="bg-[#F2F2F7]/70 rounded-2xl border border-black/6 divide-y divide-black/6 overflow-hidden">
            {TIMEFRAME_OPTIONS.map((opt) => {
              const active = !customOpen && timeframe === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setCustomOpen(false);
                    setTimeframe(opt.id);
                    setDateSheetOpen(false);
                  }}
                  className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-white/70 transition-colors cursor-pointer"
                >
                  <div>
                    <div className="text-sm font-semibold text-black">{opt.label}</div>
                    <div className="text-[11px] text-[#3C3C43]/65">{opt.sub}</div>
                  </div>
                  {active && <Check className="w-4 h-4 text-[#007AFF] shrink-0" />}
                </button>
              );
            })}

            <div>
              <button
                type="button"
                onClick={() => setCustomOpen(true)}
                className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-white/70 transition-colors cursor-pointer"
              >
                <div>
                  <div className="text-sm font-semibold text-black">Custom</div>
                  <div className="text-[11px] text-[#3C3C43]/65">
                    {timeframe === 'custom'
                      ? `${formatShortDate(customRange.start)} – ${formatShortDate(customRange.end)}`
                      : 'Pick start & end dates'}
                  </div>
                </div>
                {(customOpen || timeframe === 'custom') && (
                  <Check className="w-4 h-4 text-[#007AFF] shrink-0" />
                )}
              </button>

              {(customOpen || timeframe === 'custom') && (
                <div className="px-4 pb-4 pt-2 space-y-3 border-t border-black/6">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-[#3C3C43] mb-1">
                        Start Date
                      </label>
                      <input
                        type="date"
                        max={draftCustom.end || todayKey}
                        value={draftCustom.start}
                        onChange={(e) => {
                          setCustomOpen(true);
                          setDraftCustom((prev) => ({ ...prev, start: e.target.value }));
                        }}
                        className="w-full h-10 px-3 rounded-xl bg-white border border-black/10 text-xs font-semibold text-black focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#3C3C43] mb-1">
                        End Date
                      </label>
                      <input
                        type="date"
                        min={draftCustom.start}
                        max={todayKey}
                        value={draftCustom.end}
                        onChange={(e) => {
                          setCustomOpen(true);
                          setDraftCustom((prev) => ({ ...prev, end: e.target.value }));
                        }}
                        className="w-full h-10 px-3 rounded-xl bg-white border border-black/10 text-xs font-semibold text-black focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!draftCustom.start || !draftCustom.end || draftCustom.start > draftCustom.end}
                    onClick={() => {
                      setCustomRange(draftCustom);
                      setTimeframe('custom');
                      setCustomOpen(false);
                      setDateSheetOpen(false);
                    }}
                    className="w-full h-10 rounded-full bg-black hover:bg-black/85 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer ios-press"
                  >
                    Apply Custom Range
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </IosSheet>
    </section>
  );
}
