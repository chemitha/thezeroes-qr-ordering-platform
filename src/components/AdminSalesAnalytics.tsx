import { useMemo, useState } from 'react';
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
  type AnalyticsTimeframe,
  type CategoryBreakdownPoint,
  type DailyRevenuePoint,
  type HourlyOrderPoint,
  type StatusBreakdownPoint,
} from '../shared/analytics';
import { formatLkr, normalizeServiceMode } from '../shared/orderLogic';
import type { Category, MenuItem, Order, ServiceMode } from '../shared/types';

interface AdminSalesAnalyticsProps {
  orders: Order[];
  menuItems: MenuItem[];
  categories: Category[];
  activeServiceMode?: ServiceMode;
  onSwitchToOrders?: () => void;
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

const TIMEFRAME_OPTIONS: Array<{ id: AnalyticsTimeframe; label: string }> = [
  { id: '7d', label: 'Last 7 Days' },
  { id: '14d', label: 'Last 14 Days' },
  { id: 'all', label: 'All History' },
];

export function AdminSalesAnalytics({
  orders,
  menuItems,
  categories,
  activeServiceMode = 'tables_rooms',
  onSwitchToOrders,
}: AdminSalesAnalyticsProps) {
  const [timeframe, setTimeframe] = useState<AnalyticsTimeframe>('7d');
  const resolvedMode = normalizeServiceMode(activeServiceMode);

  const scopedOrders = useMemo(
    () => filterOrdersByTimeframe(orders, timeframe),
    [orders, timeframe],
  );

  const dailySeries = useMemo(
    () => buildDailyRevenueSeries(scopedOrders, timeframe),
    [scopedOrders, timeframe],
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

  return (
    <section aria-label="Sales and order analytics" className="space-y-6">
      {/* Analytics Header & Timeframe Control */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-950">
            Sales &amp; Order Analytics
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {analysis.validOrders} valid {analysis.validOrders === 1 ? 'order' : 'orders'} ·{' '}
            Avg ticket {formatLkr(analysis.avgOrderValue)} · Peak window {peakHours.peakHourRange}
          </p>
        </div>

        <div
          role="group"
          aria-label="Analytics timeframe"
          className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg self-start"
        >
          {TIMEFRAME_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setTimeframe(opt.id)}
              className={`h-8 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                timeframe === opt.id
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Primary Charts Grid: Daily Revenue (7 cols) + Peak Ordering Hours (5 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Daily Revenue Chart */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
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
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    padding={{ left: 8, right: 8 }}
                    minTickGap={18}
                    interval={dailySeries.length > 10 ? 'preserveStartEnd' : 0}
                  />
                  <YAxis
                    tickFormatter={formatAxisLkr}
                    tick={{ fontSize: 11, fill: '#64748B' }}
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

        {/* Peak Ordering Hours Chart */}
        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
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
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    interval={1}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: '#F1F5F9' }}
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
      </div>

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
                className="border border-slate-200 rounded-lg p-4 bg-slate-50/70"
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-bold text-slate-900">
                    {ch.label}
                  </span>
                  <span className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
                    {ch.sharePct}% of sales
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2 mb-2.5">
                  <span className="font-mono text-lg font-bold text-slate-950 tabular-nums">
                    {formatLkr(ch.revenue)}
                  </span>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {ch.orders} {ch.orders === 1 ? 'order' : 'orders'}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      ch.channel === 'room' ? 'bg-sky-600' : 'bg-blue-600'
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
                        tick={{ fontSize: 10, fill: '#64748B' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={124}
                        tick={{ fontSize: 11, fill: '#334155' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: '#F1F5F9' }}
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
    </section>
  );
}
