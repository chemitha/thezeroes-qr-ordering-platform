import { normalizeLocationType } from './orderLogic.js';
import type { Category, MenuItem, Order, OrderStatus, ServiceLocationType } from './types.js';

export type AnalyticsTimeframe = '7d' | '14d' | '28d' | '90d' | '365d' | 'all' | 'custom';

export interface CustomDateRange {
  start: string; // YYYY-MM-DD
  end: string;   // YYYY-MM-DD
}

export interface DailyRevenuePoint {
  dateKey: string;
  label: string;
  revenue: number;
  orders: number;
  cancelled: number;
  avgOrderValue: number;
}

export interface HourlyOrderPoint {
  hour24: number;
  label: string;
  shortLabel: string;
  orders: number;
  revenue: number;
  isPeak: boolean;
}

export interface PeakHoursSummary {
  hourly: HourlyOrderPoint[];
  peakHourLabel: string;
  peakHourRange: string;
  peakOrders: number;
  peakRevenue: number;
}

export interface StatusBreakdownPoint {
  status: OrderStatus;
  label: string;
  count: number;
  percentage: number;
  revenue: number;
  color: string;
}

export interface CategoryBreakdownPoint {
  categoryId: string;
  name: string;
  revenue: number;
  units: number;
  sharePct: number;
  color: string;
}

export interface TopDishPoint {
  menuItemId: string;
  name: string;
  units: number;
  revenue: number;
  orderCount: number;
}

export interface ChannelBreakdownPoint {
  channel: ServiceLocationType;
  label: string;
  orders: number;
  revenue: number;
  sharePct: number;
}

export interface OrderAnalysisSummary {
  totalOrders: number;
  validOrders: number;
  servedOrders: number;
  activeOrders: number;
  cancelledOrders: number;
  grossRevenue: number;
  servedRevenue: number;
  avgOrderValue: number;
  completionRate: number;
  cancellationRate: number;
  statusBreakdown: StatusBreakdownPoint[];
  categoryBreakdown: CategoryBreakdownPoint[];
  topItems: TopDishPoint[];
  channelBreakdown: ChannelBreakdownPoint[];
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function toLocalDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function formatHourLabel(hour24: number): string {
  const normalized = ((hour24 % 24) + 24) % 24;
  if (normalized === 0) return '12 AM';
  if (normalized === 12) return '12 PM';
  return normalized < 12 ? `${normalized} AM` : `${normalized - 12} PM`;
}

export function formatCompactHour(hour24: number): string {
  const normalized = ((hour24 % 24) + 24) % 24;
  if (normalized === 0) return '12a';
  if (normalized === 12) return '12p';
  return normalized < 12 ? `${normalized}a` : `${normalized - 12}p`;
}

function parseLocalDateInput(dateStr: string, endOfDay: boolean): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d, endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0, endOfDay ? 999 : 0);
  return Number.isNaN(dt.getTime()) ? null : dt.getTime();
}

export function filterOrdersByTimeframe(
  orders: Order[],
  timeframe: AnalyticsTimeframe,
  nowMs: number = Date.now(),
  customRange?: CustomDateRange,
): Order[] {
  if (timeframe === 'all') {
    return [...orders];
  }
  if (timeframe === 'custom' && customRange) {
    const startMs = parseLocalDateInput(customRange.start, false);
    const endMs = parseLocalDateInput(customRange.end, true);
    if (startMs !== null && endMs !== null && startMs <= endMs) {
      return orders.filter((order) => {
        const ts = Date.parse(order.createdAt);
        return Number.isFinite(ts) && ts >= startMs && ts <= endMs;
      });
    }
    return [...orders];
  }
  const days =
    timeframe === '7d'
      ? 7
      : timeframe === '14d'
        ? 14
        : timeframe === '28d'
          ? 28
          : timeframe === '90d'
            ? 90
            : 365;
  const start = new Date(nowMs);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  const startMs = start.getTime();
  return orders.filter((order) => {
    const ts = Date.parse(order.createdAt);
    return Number.isFinite(ts) && ts >= startMs;
  });
}

export function buildDailyRevenueSeries(
  orders: Order[],
  timeframe: AnalyticsTimeframe,
  nowMs: number = Date.now(),
  customRange?: CustomDateRange,
): DailyRevenuePoint[] {
  const today = new Date(nowMs);
  today.setHours(0, 0, 0, 0);

  let endAnchor = new Date(today);
  let dayCount =
    timeframe === '7d'
      ? 7
      : timeframe === '14d'
        ? 14
        : timeframe === '28d'
          ? 28
          : timeframe === '90d'
            ? 90
            : timeframe === '365d'
              ? 60
              : 7;

  if (timeframe === 'custom' && customRange) {
    const startMs = parseLocalDateInput(customRange.start, false);
    const endMs = parseLocalDateInput(customRange.end, false);
    if (startMs !== null && endMs !== null && startMs <= endMs) {
      endAnchor = new Date(endMs);
      const diffDays = Math.round((endMs - startMs) / (1000 * 60 * 60 * 24)) + 1;
      dayCount = Math.max(1, Math.min(90, diffDays));
    }
  } else if (timeframe === 'all' && orders.length > 0) {
    let minMs = today.getTime();
    for (const order of orders) {
      const ts = Date.parse(order.createdAt);
      if (Number.isFinite(ts) && ts < minMs) {
        minMs = ts;
      }
    }
    const earliest = new Date(minMs);
    earliest.setHours(0, 0, 0, 0);
    const diffDays = Math.round((today.getTime() - earliest.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    dayCount = Math.max(7, Math.min(30, diffDays));
  }

  const buckets = new Map<string, DailyRevenuePoint>();
  const orderedKeys: string[] = [];

  for (let offset = dayCount - 1; offset >= 0; offset -= 1) {
    const d = new Date(endAnchor);
    d.setDate(endAnchor.getDate() - offset);
    const key = toLocalDateKey(d);
    const label = d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    });
    orderedKeys.push(key);
    buckets.set(key, {
      dateKey: key,
      label,
      revenue: 0,
      orders: 0,
      cancelled: 0,
      avgOrderValue: 0,
    });
  }

  for (const order of orders) {
    const ts = Date.parse(order.createdAt);
    if (!Number.isFinite(ts)) continue;
    const key = toLocalDateKey(new Date(ts));
    const bucket = buckets.get(key);
    if (!bucket) continue;

    if (order.status === 'cancelled') {
      bucket.cancelled += 1;
    } else {
      bucket.revenue += order.subtotal;
      bucket.orders += 1;
    }
  }

  return orderedKeys.map((key) => {
    const point = buckets.get(key)!;
    return {
      ...point,
      avgOrderValue: point.orders > 0 ? Math.round(point.revenue / point.orders) : 0,
    };
  });
}

export function buildPeakHoursSeries(orders: Order[]): PeakHoursSummary {
  const validOrders = orders.filter((o) => o.status !== 'cancelled');
  let minHour = 7;
  let maxHour = 22;

  const counts = new Map<number, { orders: number; revenue: number }>();
  for (const order of validOrders) {
    const ts = Date.parse(order.createdAt);
    if (!Number.isFinite(ts)) continue;
    const h = new Date(ts).getHours();
    if (h < minHour) minHour = h;
    if (h > maxHour) maxHour = h;
    const cur = counts.get(h) ?? { orders: 0, revenue: 0 };
    cur.orders += 1;
    cur.revenue += order.subtotal;
    counts.set(h, cur);
  }

  let bestHour = -1;
  let bestOrders = 0;
  let bestRevenue = 0;

  for (let h = minHour; h <= maxHour; h += 1) {
    const stats = counts.get(h) ?? { orders: 0, revenue: 0 };
    if (
      stats.orders > bestOrders ||
      (stats.orders === bestOrders && stats.orders > 0 && stats.revenue > bestRevenue)
    ) {
      bestHour = h;
      bestOrders = stats.orders;
      bestRevenue = stats.revenue;
    }
  }

  const hourly: HourlyOrderPoint[] = [];
  for (let h = minHour; h <= maxHour; h += 1) {
    const stats = counts.get(h) ?? { orders: 0, revenue: 0 };
    hourly.push({
      hour24: h,
      label: formatHourLabel(h),
      shortLabel: formatCompactHour(h),
      orders: stats.orders,
      revenue: stats.revenue,
      isPeak: h === bestHour && bestOrders > 0,
    });
  }

  const peakHourLabel = bestHour >= 0 ? formatHourLabel(bestHour) : '-';
  const peakHourRange =
    bestHour >= 0
      ? `${formatHourLabel(bestHour)} – ${formatHourLabel((bestHour + 1) % 24)}`
      : 'No orders in range';

  return {
    hourly,
    peakHourLabel,
    peakHourRange,
    peakOrders: bestOrders,
    peakRevenue: bestRevenue,
  };
}

const STATUS_META: Array<{ status: OrderStatus; label: string; color: string }> = [
  { status: 'served', label: 'Served', color: '#16A34A' },
  { status: 'ready', label: 'Ready', color: '#0D9488' },
  { status: 'preparing', label: 'Preparing', color: '#D97706' },
  { status: 'received', label: 'Received', color: '#2563EB' },
  { status: 'cancelled', label: 'Cancelled', color: '#DC2626' },
];

const CATEGORY_PALETTE = [
  '#2563EB',
  '#9333EA',
  '#0D9488',
  '#D97706',
  '#4F46E5',
  '#64748B',
];

export function buildOrderAnalysis(
  orders: Order[],
  menuItems: MenuItem[],
  categories: Category[],
): OrderAnalysisSummary {
  const totalOrders = orders.length;
  const cancelledOrders = orders.filter((o) => o.status === 'cancelled').length;
  const nonCancelled = orders.filter((o) => o.status !== 'cancelled');
  const validOrders = nonCancelled.length;
  const servedOrders = orders.filter((o) => o.status === 'served').length;
  const activeOrders = orders.filter(
    (o) => o.status === 'received' || o.status === 'preparing' || o.status === 'ready',
  ).length;

  const grossRevenue = nonCancelled.reduce((sum, o) => sum + o.subtotal, 0);
  const servedRevenue = orders
    .filter((o) => o.status === 'served')
    .reduce((sum, o) => sum + o.subtotal, 0);

  const avgOrderValue = validOrders > 0 ? Math.round(grossRevenue / validOrders) : 0;
  const completionRate = totalOrders > 0 ? Math.round((servedOrders / totalOrders) * 100) : 0;
  const cancellationRate = totalOrders > 0 ? Math.round((cancelledOrders / totalOrders) * 100) : 0;

  const statusBreakdown: StatusBreakdownPoint[] = STATUS_META.map((meta) => {
    const matching = orders.filter((o) => o.status === meta.status);
    const count = matching.length;
    const revenue = matching.reduce((sum, o) => sum + o.subtotal, 0);
    return {
      status: meta.status,
      label: meta.label,
      count,
      percentage: totalOrders > 0 ? Math.round((count / totalOrders) * 100) : 0,
      revenue,
      color: meta.color,
    };
  });

  const itemToCategory = new Map<string, string>();
  for (const item of menuItems) {
    itemToCategory.set(item.id, item.categoryId);
  }
  const categoryNameById = new Map<string, string>();
  for (const cat of categories) {
    categoryNameById.set(cat.id, cat.name);
  }

  const categoryTotals = new Map<string, { categoryId: string; name: string; revenue: number; units: number }>();
  const dishTotals = new Map<
    string,
    { menuItemId: string; name: string; units: number; revenue: number; orderIds: Set<string> }
  >();

  let totalCategoryRevenue = 0;

  for (const order of nonCancelled) {
    for (const line of order.items) {
      const catId = itemToCategory.get(line.menuItemId) ?? 'uncategorized';
      const catName = categoryNameById.get(catId) ?? 'Specialty & Other';
      const catCur = categoryTotals.get(catId) ?? {
        categoryId: catId,
        name: catName,
        revenue: 0,
        units: 0,
      };
      catCur.revenue += line.lineTotal;
      catCur.units += line.quantity;
      categoryTotals.set(catId, catCur);
      totalCategoryRevenue += line.lineTotal;

      const dishCur = dishTotals.get(line.menuItemId) ?? {
        menuItemId: line.menuItemId,
        name: line.name,
        units: 0,
        revenue: 0,
        orderIds: new Set<string>(),
      };
      dishCur.units += line.quantity;
      dishCur.revenue += line.lineTotal;
      dishCur.orderIds.add(order.id);
      dishTotals.set(line.menuItemId, dishCur);
    }
  }

  const categoryBreakdown: CategoryBreakdownPoint[] = Array.from(categoryTotals.values())
    .sort((a, b) => b.revenue - a.revenue || b.units - a.units || a.name.localeCompare(b.name))
    .map((c, idx) => ({
      ...c,
      sharePct:
        totalCategoryRevenue > 0 ? Math.round((c.revenue / totalCategoryRevenue) * 100) : 0,
      color: CATEGORY_PALETTE[idx % CATEGORY_PALETTE.length],
    }));

  const topItems: TopDishPoint[] = Array.from(dishTotals.values())
    .map((d) => ({
      menuItemId: d.menuItemId,
      name: d.name,
      units: d.units,
      revenue: d.revenue,
      orderCount: d.orderIds.size,
    }))
    .sort((a, b) => b.revenue - a.revenue || b.units - a.units)
    .slice(0, 6);

  let tableOrders = 0;
  let tableRevenue = 0;
  let roomOrders = 0;
  let roomRevenue = 0;

  for (const order of nonCancelled) {
    const locType = normalizeLocationType(order.locationType, order.tableNumber);
    if (locType === 'room') {
      roomOrders += 1;
      roomRevenue += order.subtotal;
    } else {
      tableOrders += 1;
      tableRevenue += order.subtotal;
    }
  }

  const channelBreakdown: ChannelBreakdownPoint[] = [
    {
      channel: 'table',
      label: 'Dining Tables',
      orders: tableOrders,
      revenue: tableRevenue,
      sharePct: grossRevenue > 0 ? Math.round((tableRevenue / grossRevenue) * 100) : 0,
    },
    {
      channel: 'room',
      label: 'Hotel Rooms',
      orders: roomOrders,
      revenue: roomRevenue,
      sharePct: grossRevenue > 0 ? Math.round((roomRevenue / grossRevenue) * 100) : 0,
    },
  ];

  return {
    totalOrders,
    validOrders,
    servedOrders,
    activeOrders,
    cancelledOrders,
    grossRevenue,
    servedRevenue,
    avgOrderValue,
    completionRate,
    cancellationRate,
    statusBreakdown,
    categoryBreakdown,
    topItems,
    channelBreakdown,
  };
}

/**
 * Automatically selects up to 3 "Most Liked / Featured" menu items only after
 * reliable historical order data exists (prevents premature/rapid fluctuations).
 * Gate: >= 15 valid orders across >= 3 distinct active days (or >= 25 orders across >= 5 locations).
 * Each featured dish must have >= 3 separate orders within the rolling 30-day window.
 */
export function resolveSmartFeaturedItemIds(
  orders: Order[],
  menuItems: MenuItem[],
  nowMs: number = Date.now(),
): Set<string> {
  const validOrders = orders.filter((o) => o.status !== 'cancelled');
  if (validOrders.length < 15) {
    return new Set();
  }

  const activeDays = new Set<string>();
  const activeLocations = new Set<string>();
  for (const o of validOrders) {
    const ts = Date.parse(o.createdAt);
    if (Number.isFinite(ts)) {
      activeDays.add(toLocalDateKey(new Date(ts)));
    }
    activeLocations.add(`${o.locationType ?? 'table'}:${o.tableNumber}`);
  }

  const hasReliableTimeSpan = activeDays.size >= 3;
  const hasReliableCustomerBreadth = validOrders.length >= 25 && activeLocations.size >= 5;
  if (!hasReliableTimeSpan && !hasReliableCustomerBreadth) {
    return new Set();
  }

  // Rolling 30-day window for scoring consistency
  const windowStart = new Date(nowMs);
  windowStart.setHours(0, 0, 0, 0);
  windowStart.setDate(windowStart.getDate() - 29);
  const windowStartMs = windowStart.getTime();

  const availableIds = new Set(menuItems.filter((m) => !m.soldOut).map((m) => m.id));
  const stats = new Map<
    string,
    { orderCount: number; units: number; days: Set<string> }
  >();

  for (const o of validOrders) {
    const ts = Date.parse(o.createdAt);
    if (!Number.isFinite(ts) || ts < windowStartMs) continue;
    const dayKey = toLocalDateKey(new Date(ts));
    const seenInOrder = new Set<string>();

    for (const item of o.items) {
      if (!availableIds.has(item.menuItemId)) continue;
      let entry = stats.get(item.menuItemId);
      if (!entry) {
        entry = { orderCount: 0, units: 0, days: new Set() };
        stats.set(item.menuItemId, entry);
      }
      entry.units += item.quantity;
      entry.days.add(dayKey);
      if (!seenInOrder.has(item.menuItemId)) {
        entry.orderCount += 1;
        seenInOrder.add(item.menuItemId);
      }
    }
  }

  const ranked = Array.from(stats.entries())
    .filter(([, s]) => s.orderCount >= 3)
    .map(([id, s]) => ({
      id,
      // Weight unique customer orders & multi-day consistency higher than single-order bulk qty
      score: s.orderCount * 3 + s.days.size * 2 + s.units * 0.5,
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  return new Set(ranked.map((r) => r.id));
}
