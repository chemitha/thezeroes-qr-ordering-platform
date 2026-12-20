import type {
  Language,
  OrderStatus,
  Restaurant,
  SelectedOption,
  ServiceLocationType,
  ServiceMode,
  StaffServiceScope,
} from './types.js';

export const ORDER_STATUS_FLOW: readonly OrderStatus[] = [
  'received',
  'preparing',
  'ready',
  'served',
];

const ALLOWED_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  received: ['preparing', 'ready', 'cancelled'],
  preparing: ['ready', 'served', 'cancelled'],
  ready: ['served', 'cancelled'],
  served: [],
  cancelled: [],
};

export function canTransitionOrderStatus(
  from: OrderStatus,
  to: OrderStatus,
): boolean {
  if (from === to) return false;
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function getNextOrderStatus(current: OrderStatus): OrderStatus | null {
  switch (current) {
    case 'received':
      return 'preparing';
    case 'preparing':
      return 'ready';
    case 'ready':
      return 'served';
    default:
      return null;
  }
}

export function validateCancelReason(reason: string | undefined): {
  valid: boolean;
  cleaned: string;
  error?: string;
} {
  const cleaned = (reason ?? '').trim();
  if (cleaned.length < 3) {
    return {
      valid: false,
      cleaned,
      error: 'Cancellation reason must be at least 3 characters.',
    };
  }
  if (cleaned.length > 240) {
    return {
      valid: false,
      cleaned: cleaned.slice(0, 240),
      error: 'Cancellation reason must be 240 characters or fewer.',
    };
  }
  return { valid: true, cleaned };
}

export function calculateItemUnitPrice(
  basePrice: number,
  selectedOptions: SelectedOption[],
): number {
  const safeBase = Number.isFinite(basePrice) && basePrice >= 0 ? basePrice : 0;
  const deltaSum = selectedOptions.reduce((sum, opt) => {
    const delta = Number.isFinite(opt.priceDelta) ? opt.priceDelta : 0;
    return sum + delta;
  }, 0);
  return Math.max(0, Math.round(safeBase + deltaSum));
}

export function calculateLineTotal(unitPrice: number, quantity: number): number {
  const safeQty = Math.max(0, Math.floor(Number.isFinite(quantity) ? quantity : 0));
  const safeUnit = Math.max(0, Math.round(Number.isFinite(unitPrice) ? unitPrice : 0));
  return safeUnit * safeQty;
}

export function calculateOrderSubtotal(
  items: Array<{ lineTotal: number }>,
): number {
  return items.reduce((sum, item) => {
    const total = Number.isFinite(item.lineTotal) && item.lineTotal > 0 ? item.lineTotal : 0;
    return sum + total;
  }, 0);
}

export function calculateCartCount(items: Array<{ quantity: number }>): number {
  return items.reduce((sum, item) => {
    const qty = Number.isFinite(item.quantity) && item.quantity > 0 ? Math.floor(item.quantity) : 0;
    return sum + qty;
  }, 0);
}

export interface OrderInputLine {
  menuItemId: string;
  quantity: number;
  selectedOptionChoiceIds?: string[];
  notes?: string;
}

export function validateOrderSubmission(input: {
  tableCode?: string;
  idempotencyKey?: string;
  items?: OrderInputLine[];
}): { valid: boolean; error?: string } {
  if (!input.tableCode || !input.tableCode.trim()) {
    return { valid: false, error: 'Table or room identifier is required.' };
  }
  if (!input.idempotencyKey || input.idempotencyKey.trim().length < 6) {
    return { valid: false, error: 'Missing order protection key.' };
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    return { valid: false, error: 'Cart cannot be empty.' };
  }
  for (const item of input.items) {
    if (!item.menuItemId || typeof item.menuItemId !== 'string') {
      return { valid: false, error: 'Invalid menu item in cart.' };
    }
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 50) {
      return { valid: false, error: 'Item quantity must be between 1 and 50.' };
    }
  }
  return { valid: true };
}

export function computeOrderFingerprint(
  restaurantId: string,
  tableId: string,
  items: OrderInputLine[],
  customerNotes = '',
): string {
  const normalizedItems = [...items]
    .map((i) => ({
      id: i.menuItemId,
      q: i.quantity,
      opts: [...(i.selectedOptionChoiceIds ?? [])].sort(),
      n: (i.notes ?? '').trim().toLowerCase(),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return JSON.stringify({
    restaurantId,
    tableId,
    items: normalizedItems,
    notes: customerNotes.trim().toLowerCase(),
  });
}

export function getTrialDaysRemaining(
  trialEndsAt: string,
  nowMs: number = Date.now(),
): number {
  const endMs = Date.parse(trialEndsAt);
  if (Number.isNaN(endMs)) return 0;
  const diff = endMs - nowMs;
  if (diff <= 0) return 0;
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

export function isRestaurantAccessible(
  restaurant: Pick<Restaurant, 'isActive' | 'trialEndsAt' | 'isFullAccess'>,
  nowMs: number = Date.now(),
): boolean {
  if (!restaurant.isActive) return false;
  if (restaurant.isFullAccess) return true;
  return Date.parse(restaurant.trialEndsAt) > nowMs;
}

export function pickLocalizedText(
  en: string,
  si: string | undefined,
  lang: Language,
): string {
  if (lang === 'si' && si && si.trim().length > 0) {
    return si;
  }
  return en;
}

export function formatLkr(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `LKR ${safe.toLocaleString('en-LK')}`;
}

export function restoreAtScopedIndex<
  T extends { id: string; restaurantId: string },
>(
  list: T[],
  entry: T,
  scopedIndex?: number,
): T[] {
  if (list.some((existing) => existing.id === entry.id)) {
    return list;
  }
  const targetScopedIndex =
    typeof scopedIndex === 'number' && Number.isFinite(scopedIndex) && scopedIndex >= 0
      ? Math.floor(scopedIndex)
      : Number.MAX_SAFE_INTEGER;

  let seenForRestaurant = 0;
  for (let i = 0; i < list.length; i += 1) {
    if (list[i].restaurantId === entry.restaurantId) {
      if (seenForRestaurant === targetScopedIndex) {
        return [...list.slice(0, i), entry, ...list.slice(i)];
      }
      seenForRestaurant += 1;
    }
  }
  return [...list, entry];
}

export function normalizeLocationType(
  locationType?: string | null,
  code?: string,
): ServiceLocationType {
  if (locationType === 'counter') return 'counter';
  if (locationType === 'room') return 'room';
  if (locationType === 'table') return 'table';
  const cleaned = (code ?? '').trim().toUpperCase();
  if (cleaned === 'COUNTER' || /^(CTR|COUNTER)(-|\d|$)/.test(cleaned)) {
    return 'counter';
  }
  if (/^(R|RM|S|SU|SUITE)\d/.test(cleaned) || /^\d{3,}$/.test(cleaned)) {
    return 'room';
  }
  return 'table';
}

export function formatLocationTitle(
  locationType: string | undefined | null,
  number: string,
): string {
  const type = normalizeLocationType(locationType, number);
  if (type === 'counter') {
    return number.trim().toUpperCase() === 'COUNTER'
      ? 'Counter / Takeaway'
      : `Counter ${number}`;
  }
  return `${type === 'room' ? 'Room' : 'Table'} ${number}`;
}

export function validateLocationNumber(raw: string | undefined): {
  valid: boolean;
  cleaned: string;
  error?: string;
} {
  const cleaned = String(raw ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9-]{1,12}$/.test(cleaned)) {
    return {
      valid: false,
      cleaned,
      error: 'Code must be 1–12 alphanumeric characters (e.g. T07 or R201).',
    };
  }
  return { valid: true, cleaned };
}

export function splitLocationsByType<
  T extends { locationType?: ServiceLocationType; number?: string },
>(locations: T[]): { tables: T[]; rooms: T[]; counters: T[] } {
  const tables: T[] = [];
  const rooms: T[] = [];
  const counters: T[] = [];
  for (const loc of locations) {
    const kind = normalizeLocationType(loc.locationType, loc.number);
    if (kind === 'room') {
      rooms.push(loc);
    } else if (kind === 'counter') {
      counters.push(loc);
    } else {
      tables.push(loc);
    }
  }
  return { tables, rooms, counters };
}

export function normalizeServiceMode(mode?: string | null): ServiceMode {
  if (mode === 'tables' || mode === 'rooms' || mode === 'tables_rooms') {
    return mode;
  }
  return 'tables_rooms';
}

export function normalizeStaffServiceScope(
  scope?: string | null,
): StaffServiceScope {
  if (scope === 'tables' || scope === 'rooms' || scope === 'both') {
    return scope;
  }
  return 'both';
}

export function resolveEffectiveServiceMode(
  provisioned?: string | null,
  requestedActive?: string | null,
): ServiceMode {
  const safeProvisioned = normalizeServiceMode(provisioned);
  if (safeProvisioned !== 'tables_rooms') {
    return safeProvisioned;
  }
  return requestedActive ? normalizeServiceMode(requestedActive) : 'tables_rooms';
}

export function canOwnerSwitchServiceMode(provisioned?: string | null): boolean {
  return normalizeServiceMode(provisioned) === 'tables_rooms';
}

export function isLocationAllowedForMode(
  locationType: string | undefined | null,
  activeMode: string | undefined | null,
  code?: string,
): boolean {
  const resolvedLocation = normalizeLocationType(locationType, code);
  if (resolvedLocation === 'counter') return true;
  const resolvedMode = normalizeServiceMode(activeMode);
  if (resolvedMode === 'tables') return resolvedLocation === 'table';
  if (resolvedMode === 'rooms') return resolvedLocation === 'room';
  return true;
}

export function getEffectiveStaffScope(
  staffScope: string | undefined | null,
  activeMode: string | undefined | null,
): StaffServiceScope | 'none' {
  const safeScope = normalizeStaffServiceScope(staffScope);
  const safeMode = normalizeServiceMode(activeMode);

  if (safeMode === 'tables') {
    return safeScope === 'rooms' ? 'none' : 'tables';
  }
  if (safeMode === 'rooms') {
    return safeScope === 'tables' ? 'none' : 'rooms';
  }
  return safeScope;
}

export function canStaffAccessLocation(
  role: string | undefined | null,
  staffScope: string | undefined | null,
  locationType: string | undefined | null,
  activeMode: string | undefined | null,
  code?: string,
): boolean {
  const resolvedLocation = normalizeLocationType(locationType, code);
  if (!isLocationAllowedForMode(resolvedLocation, activeMode, code)) {
    return false;
  }
  if (resolvedLocation === 'counter') {
    return (
      role === 'restaurant_owner' ||
      role === 'super_admin' ||
      role === 'kitchen' ||
      role === 'cashier'
    );
  }
  if (role === 'restaurant_owner' || role === 'super_admin') {
    return true;
  }
  const effective = getEffectiveStaffScope(staffScope, activeMode);
  if (effective === 'none') return false;
  if (effective === 'tables') return resolvedLocation === 'table';
  if (effective === 'rooms') return resolvedLocation === 'room';
  return true;
}

export function formatServiceModeLabel(mode?: string | null): string {
  const safe = normalizeServiceMode(mode);
  if (safe === 'tables') return 'Dining Tables Only';
  if (safe === 'rooms') return 'Hotel Rooms Only';
  return 'Tables + Rooms';
}

export function formatStaffScopeLabel(scope?: string | null): string {
  const safe = normalizeStaffServiceScope(scope);
  if (safe === 'tables') return 'Dining Tables Only';
  if (safe === 'rooms') return 'Hotel Rooms Only';
  return 'Both Tables & Rooms';
}

export function isOpaqueQrUid(
  token: string | undefined | null,
  readableCode?: string | null,
): boolean {
  const cleaned = String(token ?? '').trim();
  if (!/^[A-Za-z0-9_-]{12,64}$/.test(cleaned)) {
    return false;
  }
  const lower = cleaned.toLowerCase();
  if (readableCode) {
    const codeLower = readableCode.trim().toLowerCase();
    if (codeLower.length > 0) {
      if (lower === codeLower || lower.includes(`-${codeLower}`) || lower.startsWith(`${codeLower}-`)) {
        return false;
      }
    }
  }
  return true;
}

export function matchesQrLocationToken(
  table: { qrCodeToken?: string | null },
  incomingToken: string | undefined | null,
): boolean {
  const expected = String(table.qrCodeToken ?? '').trim().toLowerCase();
  const received = String(incomingToken ?? '').trim().toLowerCase();
  if (!expected || !received) return false;
  return expected === received;
}

export const MAX_TABLE_CODE_ATTEMPTS = 3;

export function normalizeTablePinCode(input: unknown): string {
  return String(input ?? '').replace(/\D+/g, '').slice(0, 4);
}

export function isValidTablePinCode(code: string): boolean {
  return /^\d{4}$/.test(code);
}

export function getRemainingCodeAttempts(failedAttempts: number): number {
  const safe = Number.isFinite(failedAttempts) && failedAttempts > 0 ? Math.floor(failedAttempts) : 0;
  return Math.max(0, MAX_TABLE_CODE_ATTEMPTS - safe);
}

export function isDeviceLockedOutForSession(
  session: { failedAttemptsByDevice?: Record<string, number>; lockedDeviceIds?: string[] },
  deviceId: string,
): boolean {
  const cleanId = deviceId.trim();
  if (!cleanId) return false;
  if (session.lockedDeviceIds?.includes(cleanId)) return true;
  const attempts = session.failedAttemptsByDevice?.[cleanId] ?? 0;
  return attempts >= MAX_TABLE_CODE_ATTEMPTS;
}

/**
 * Formats an elapsed duration into compact mins, hours, or days (e.g. "12m", "3h 15m", "2d 4h").
 */
export function formatElapsedDuration(iso: string, nowMs: number = Date.now()): string {
  const totalMins = Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 60000));
  if (totalMins < 60) return `${totalMins}m`;
  const totalHours = Math.floor(totalMins / 60);
  const remMins = totalMins % 60;
  if (totalHours < 24) {
    return remMins > 0 ? `${totalHours}h ${remMins}m` : `${totalHours}h`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

/**
 * Formats an order timestamp cleanly for Admin tables (e.g. "7:42 PM" today, or "Dec 12, 9:41 PM").
 */
export function formatOrderTimestamp(iso: string, nowMs: number = Date.now()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date(nowMs);
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const timeStr = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (sameDay) return timeStr;
  const dateStr = date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `${dateStr}, ${timeStr}`;
}

export interface FinalBillInput {
  foodSubtotal: number;
  isRoom: boolean;
  roomRateLkr?: number;
  roomRateUnit?: 'per_night' | 'fixed_stay';
  nights?: number;
  serviceChargePercent?: number;
  vatPercent?: number;
  applyServiceChargeToRooms?: boolean;
  waiveServiceCharge?: boolean;
}

export interface FinalBillBreakdown {
  foodSubtotal: number;
  roomCharge: number;
  nights: number;
  subtotal: number;
  serviceChargePercent: number;
  serviceCharge: number;
  vatPercent: number;
  vat: number;
  grandTotal: number;
}

/**
 * Computes itemized Final Bill (Food + Optional Room Stay + Optional Service Charge + Optional VAT).
 */
export function calculateFinalBill(input: FinalBillInput): FinalBillBreakdown {
  const foodSubtotal = Math.max(0, Math.round(Number(input.foodSubtotal) || 0));
  const rate = Math.max(0, Math.round(Number(input.roomRateLkr) || 0));
  const nights = Math.max(1, Math.min(90, Math.round(Number(input.nights) || 1)));
  const roomCharge =
    input.isRoom && rate > 0
      ? input.roomRateUnit === 'fixed_stay'
        ? rate
        : rate * nights
      : 0;
  const subtotal = foodSubtotal + roomCharge;

  const scPct = Math.max(0, Math.min(30, Number(input.serviceChargePercent) || 0));
  const vatPct = Math.max(0, Math.min(35, Number(input.vatPercent) || 0));

  const scBase =
    input.isRoom && input.applyServiceChargeToRooms === false ? foodSubtotal : subtotal;
  const serviceCharge = input.waiveServiceCharge
    ? 0
    : Math.round((scBase * scPct) / 100);
  const vat = Math.round(((subtotal + serviceCharge) * vatPct) / 100);
  const grandTotal = subtotal + serviceCharge + vat;

  return {
    foodSubtotal,
    roomCharge,
    nights,
    subtotal,
    serviceChargePercent: input.waiveServiceCharge ? 0 : scPct,
    serviceCharge,
    vatPercent: vatPct,
    vat,
    grandTotal,
  };
}



