import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDailyRevenueSeries,
  buildOrderAnalysis,
  buildPeakHoursSeries,
  filterOrdersByTimeframe,
} from './analytics';
import type { Category, MenuItem, Order } from './types';

function makeLocalIso(daysAgo: number, hour: number, baseMs: number): string {
  const d = new Date(baseMs);
  d.setHours(hour, 15, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString();
}

const FIXED_NOW = new Date(2026, 11, 10, 18, 0, 0, 0).getTime();

const SAMPLE_CATEGORIES: Category[] = [
  { id: 'cat-coffee', restaurantId: 'r1', name: 'Coffee & Tea', nameSi: '', sortOrder: 1 },
  { id: 'cat-mains', restaurantId: 'r1', name: 'Kottu & Mains', nameSi: '', sortOrder: 2 },
];

const SAMPLE_ITEMS: MenuItem[] = [
  {
    id: 'item-latte',
    restaurantId: 'r1',
    categoryId: 'cat-coffee',
    name: 'Iced Latte',
    nameSi: '',
    description: '',
    descriptionSi: '',
    price: 1000,
    soldOut: false,
    prepMinutes: 5,
    optionGroups: [],
  },
  {
    id: 'item-kottu',
    restaurantId: 'r1',
    categoryId: 'cat-mains',
    name: 'Chicken Kottu',
    nameSi: '',
    description: '',
    descriptionSi: '',
    price: 1500,
    soldOut: false,
    prepMinutes: 12,
    optionGroups: [],
  },
];

const SAMPLE_ORDERS: Order[] = [
  {
    id: 'o1',
    orderNumber: 'ORD-1',
    restaurantId: 'r1',
    restaurantSlug: 'r1',
    tableId: 't1',
    tableNumber: 'T01',
    status: 'served',
    items: [
      {
        id: 'l1',
        menuItemId: 'item-kottu',
        name: 'Chicken Kottu',
        nameSi: '',
        unitPrice: 1500,
        quantity: 2,
        selectedOptions: [],
        notes: '',
        lineTotal: 3000,
      },
    ],
    customerNotes: '',
    subtotal: 3000,
    idempotencyKey: 'k1',
    createdAt: makeLocalIso(0, 13, FIXED_NOW),
    updatedAt: makeLocalIso(0, 13, FIXED_NOW),
  },
  {
    id: 'o2',
    orderNumber: 'ORD-2',
    restaurantId: 'r1',
    restaurantSlug: 'r1',
    tableId: 't2',
    tableNumber: 'T02',
    status: 'preparing',
    items: [
      {
        id: 'l2',
        menuItemId: 'item-latte',
        name: 'Iced Latte',
        nameSi: '',
        unitPrice: 1000,
        quantity: 1,
        selectedOptions: [],
        notes: '',
        lineTotal: 1000,
      },
    ],
    customerNotes: '',
    subtotal: 1000,
    idempotencyKey: 'k2',
    createdAt: makeLocalIso(0, 13, FIXED_NOW),
    updatedAt: makeLocalIso(0, 13, FIXED_NOW),
  },
  {
    id: 'o3',
    orderNumber: 'ORD-3',
    restaurantId: 'r1',
    restaurantSlug: 'r1',
    tableId: 't3',
    tableNumber: 'T03',
    status: 'cancelled',
    items: [
      {
        id: 'l3',
        menuItemId: 'item-latte',
        name: 'Iced Latte',
        nameSi: '',
        unitPrice: 1000,
        quantity: 2,
        selectedOptions: [],
        notes: '',
        lineTotal: 2000,
      },
    ],
    customerNotes: '',
    subtotal: 2000,
    cancelReason: 'Guest left',
    idempotencyKey: 'k3',
    createdAt: makeLocalIso(2, 19, FIXED_NOW),
    updatedAt: makeLocalIso(2, 19, FIXED_NOW),
  },
  {
    id: 'o4',
    orderNumber: 'ORD-4',
    restaurantId: 'r1',
    restaurantSlug: 'r1',
    tableId: 't1',
    tableNumber: 'T01',
    status: 'served',
    items: [
      {
        id: 'l4',
        menuItemId: 'item-latte',
        name: 'Iced Latte',
        nameSi: '',
        unitPrice: 1000,
        quantity: 2,
        selectedOptions: [],
        notes: '',
        lineTotal: 2000,
      },
    ],
    customerNotes: '',
    subtotal: 2000,
    idempotencyKey: 'k4',
    createdAt: makeLocalIso(9, 9, FIXED_NOW),
    updatedAt: makeLocalIso(9, 9, FIXED_NOW),
  },
];

test('filterOrdersByTimeframe filters 7d vs 14d vs all cleanly', () => {
  const seven = filterOrdersByTimeframe(SAMPLE_ORDERS, '7d', FIXED_NOW);
  assert.equal(seven.length, 3);
  const fourteen = filterOrdersByTimeframe(SAMPLE_ORDERS, '14d', FIXED_NOW);
  assert.equal(fourteen.length, 4);
  const all = filterOrdersByTimeframe(SAMPLE_ORDERS, 'all', FIXED_NOW);
  assert.equal(all.length, 4);
});

test('buildDailyRevenueSeries excludes cancelled revenue and tracks cancelled count', () => {
  const sevenFiltered = filterOrdersByTimeframe(SAMPLE_ORDERS, '7d', FIXED_NOW);
  const series = buildDailyRevenueSeries(sevenFiltered, '7d', FIXED_NOW);
  assert.equal(series.length, 7);

  const todayBucket = series[series.length - 1];
  assert.equal(todayBucket.revenue, 4000);
  assert.equal(todayBucket.orders, 2);
  assert.equal(todayBucket.avgOrderValue, 2000);

  const twoDaysAgoBucket = series[series.length - 3];
  assert.equal(twoDaysAgoBucket.revenue, 0);
  assert.equal(twoDaysAgoBucket.orders, 0);
  assert.equal(twoDaysAgoBucket.cancelled, 1);
});

test('buildPeakHoursSeries identifies the busiest operating hour accurately', () => {
  const peak = buildPeakHoursSeries(SAMPLE_ORDERS);
  assert.equal(peak.peakHourLabel, '1 PM');
  assert.equal(peak.peakHourRange, '1 PM – 2 PM');
  assert.equal(peak.peakOrders, 2);
  assert.equal(peak.peakRevenue, 4000);

  const hour13 = peak.hourly.find((h) => h.hour24 === 13);
  assert.equal(hour13?.isPeak, true);

  // Cancelled 7 PM order must not inflate peak hour orders
  const hour19 = peak.hourly.find((h) => h.hour24 === 19);
  assert.equal(hour19?.orders, 0);
});

test('buildOrderAnalysis computes status funnel, category share, and top dishes', () => {
  const summary = buildOrderAnalysis(SAMPLE_ORDERS, SAMPLE_ITEMS, SAMPLE_CATEGORIES);
  assert.equal(summary.totalOrders, 4);
  assert.equal(summary.validOrders, 3);
  assert.equal(summary.servedOrders, 2);
  assert.equal(summary.cancelledOrders, 1);
  assert.equal(summary.grossRevenue, 6000);
  assert.equal(summary.servedRevenue, 5000);
  assert.equal(summary.avgOrderValue, 2000);
  assert.equal(summary.completionRate, 50);
  assert.equal(summary.cancellationRate, 25);

  assert.equal(summary.categoryBreakdown[0].name, 'Coffee & Tea');
  assert.equal(summary.categoryBreakdown[0].revenue, 3000);
  assert.equal(summary.categoryBreakdown[0].sharePct, 50);

  assert.equal(summary.topItems[0].name, 'Iced Latte');
  assert.equal(summary.topItems[0].units, 3);
  assert.equal(summary.topItems[0].revenue, 3000);
});

test('buildOrderAnalysis splits Dining Tables and Hotel Rooms revenue cleanly', () => {
  const mixedOrders: Order[] = [
    ...SAMPLE_ORDERS,
    {
      id: 'o5-room',
      orderNumber: 'ORD-5',
      restaurantId: 'r1',
      restaurantSlug: 'r1',
      tableId: 'room-101',
      tableNumber: 'R101',
      locationType: 'room',
      status: 'served',
      items: [
        {
          id: 'l5',
          menuItemId: 'item-kottu',
          name: 'Chicken Kottu',
          nameSi: '',
          unitPrice: 1500,
          quantity: 2,
          selectedOptions: [],
          notes: '',
          lineTotal: 3000,
        },
      ],
      customerNotes: 'Deliver to balcony',
      subtotal: 3000,
      idempotencyKey: 'k5',
      createdAt: makeLocalIso(0, 18, FIXED_NOW),
      updatedAt: makeLocalIso(0, 18, FIXED_NOW),
    },
  ];

  const summary = buildOrderAnalysis(mixedOrders, SAMPLE_ITEMS, SAMPLE_CATEGORIES);
  const tablesChannel = summary.channelBreakdown.find((c) => c.channel === 'table');
  const roomsChannel = summary.channelBreakdown.find((c) => c.channel === 'room');

  assert.equal(tablesChannel?.orders, 3);
  assert.equal(tablesChannel?.revenue, 6000);
  assert.equal(tablesChannel?.sharePct, 67);
  assert.equal(roomsChannel?.orders, 1);
  assert.equal(roomsChannel?.revenue, 3000);
  assert.equal(roomsChannel?.sharePct, 33);
});

