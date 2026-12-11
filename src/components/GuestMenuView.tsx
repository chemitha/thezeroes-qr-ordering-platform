import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BedDouble,
  Bell,
  Check,
  Clock,
  KeyRound,
  Lock,
  Minus,
  Plus,
  Receipt,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { GUEST_COPY } from '../shared/i18n';
import {
  calculateCartCount,
  calculateItemUnitPrice,
  calculateLineTotal,
  calculateOrderSubtotal,
  formatLkr,
  normalizeLocationType,
  ORDER_STATUS_FLOW,
  pickLocalizedText,
} from '../shared/orderLogic';
import type {
  Category,
  Language,
  MenuItem,
  Order,
  PublicTableSessionState,
  SelectedOption,
  ServiceLocationType,
  TableRequest,
  TableRequestType,
  WsEvent,
} from '../shared/types';
import { apiRequest, useRestaurantSocket } from '../utils/api';
import { DishVisual } from './DishVisual';

interface PublicMenuResponse {
  restaurant: {
    id: string;
    slug: string;
    name: string;
    nameSi: string;
    tagline: string;
    address: string;
    openingHours: string;
    logoColor: string;
    logoInitials: string;
    isOpen: boolean;
  };
  table: {
    id: string;
    locationType?: ServiceLocationType;
    number: string;
    label: string;
    seats: number;
    qrCodeToken?: string;
  };
  tableSession: PublicTableSessionState;
  categories: Category[];
  menuItems: MenuItem[];
  orders: Order[];
  openRequests: TableRequest[];
}

interface CartEntry {
  cartKey: string;
  menuItem: MenuItem;
  quantity: number;
  selectedOptions: SelectedOption[];
  notes: string;
  unitPrice: number;
  lineTotal: number;
}

interface GuestMenuViewProps {
  slug: string;
  tableCode: string;
  onExit: () => void;
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ord-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function getOrCreateGuestDeviceId(): string {
  const storageKey = 'tz_guest_device_id';
  try {
    const existing = window.localStorage.getItem(storageKey);
    if (existing && existing.trim().length >= 6) {
      return existing.trim();
    }
    const created =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(storageKey, created);
    return created;
  } catch {
    return `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function GuestMenuView({ slug, tableCode, onExit }: GuestMenuViewProps) {
  const [guestDeviceId] = useState<string>(getOrCreateGuestDeviceId);
  const [lang, setLang] = useState<Language>('en');
  const [data, setData] = useState<PublicMenuResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [activeTab, setActiveTab] = useState<'menu' | 'orders'>('menu');

  // Table verification state
  const [codeInput, setCodeInput] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  // Item customization modal state
  const [customizingItem, setCustomizingItem] = useState<MenuItem | null>(null);
  const [chosenChoices, setChosenChoices] = useState<Record<string, string>>({});
  const [itemQty, setItemQty] = useState(1);
  const [itemNotes, setItemNotes] = useState('');

  // Cart & checkout state
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [orderNotes, setOrderNotes] = useState('');
  const [checkoutKey, setCheckoutKey] = useState<string>(generateIdempotencyKey);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<TableRequestType | null>(null);

  const t = GUEST_COPY[lang];

  const loadMenu = useCallback(async () => {
    try {
      const res = await apiRequest<PublicMenuResponse>(
        `/api/public/menu/${encodeURIComponent(slug)}/${encodeURIComponent(tableCode)}?deviceId=${encodeURIComponent(guestDeviceId)}`,
      );
      setData(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load table menu.');
    } finally {
      setLoading(false);
    }
  }, [slug, tableCode, guestDeviceId]);

  useEffect(() => {
    setLoading(true);
    loadMenu();
  }, [loadMenu]);

  const handleWsEvent = useCallback(
    (event: WsEvent) => {
      if (!data) return;
      if (event.type === 'order:created') {
        const order = event.payload.order;
        if (order.tableId !== data.table.id) return;
        setData((prev) => {
          if (!prev) return prev;
          if (prev.orders.some((o) => o.id === order.id)) return prev;
          return { ...prev, orders: [order, ...prev.orders] };
        });
      } else if (event.type === 'order:updated') {
        const updated = event.payload.order;
        if (updated.tableId !== data.table.id) return;
        setData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            orders: prev.orders
              .map((o) => (o.id === updated.id ? updated : o))
              .filter((o) => o.status !== 'cancelled'),
          };
        });
      } else if (event.type === 'table_request:created') {
        const reqItem = event.payload.request;
        if (reqItem.tableId !== data.table.id) return;
        setData((prev) => {
          if (!prev) return prev;
          if (prev.openRequests.some((r) => r.id === reqItem.id)) return prev;
          return { ...prev, openRequests: [reqItem, ...prev.openRequests] };
        });
      } else if (event.type === 'table_request:resolved') {
        const resolved = event.payload.request;
        setData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            openRequests: prev.openRequests.filter((r) => r.id !== resolved.id),
          };
        });
      } else if (event.type === 'table_access:approved') {
        if (event.payload.tableId !== data.table.id) return;
        setVerifyError(null);
        void loadMenu();
      } else if (event.type === 'table_access:denied') {
        const deniedReq = event.payload.request;
        if (
          deniedReq.tableId !== data.table.id ||
          deniedReq.guestDeviceId !== guestDeviceId
        ) {
          return;
        }
        setData((prev) =>
          prev
            ? {
                ...prev,
                tableSession: {
                  ...prev.tableSession,
                  latestRequest: deniedReq,
                },
              }
            : prev,
        );
      } else if (event.type === 'table_session:closed') {
        if (event.payload.tableId !== data.table.id) return;
        setCodeInput('');
        setVerifyError(null);
        setFeedbackMsg('Bill settled — table session closed. Ask your waiter to start a new session.');
        void loadMenu();
      } else if (event.type === 'menu:updated' || event.type === 'restaurant:updated') {
        loadMenu();
      }
    },
    [data, loadMenu, guestDeviceId],
  );

  useRestaurantSocket({ mode: 'guest', restaurantSlug: slug }, handleWsEvent);

  const openItemModal = (item: MenuItem) => {
    if (item.soldOut) return;
    const defaults: Record<string, string> = {};
    for (const group of item.optionGroups) {
      if (group.required && group.choices.length > 0) {
        defaults[group.id] = group.choices[0].id;
      }
    }
    setChosenChoices(defaults);
    setItemQty(1);
    setItemNotes('');
    setCustomizingItem(item);
  };

  const handleAddToCart = () => {
    if (!customizingItem) return;
    const selectedOptions: SelectedOption[] = [];
    for (const group of customizingItem.optionGroups) {
      const choiceId = chosenChoices[group.id];
      const choice = group.choices.find((c) => c.id === choiceId);
      if (choice) {
        selectedOptions.push({
          groupId: group.id,
          groupName: group.name,
          choiceId: choice.id,
          choiceLabel: choice.label,
          priceDelta: choice.priceDelta,
        });
      }
    }
    const unitPrice = calculateItemUnitPrice(customizingItem.price, selectedOptions);
    const lineTotal = calculateLineTotal(unitPrice, itemQty);
    const optionSig = selectedOptions
      .map((o) => o.choiceId)
      .sort()
      .join(',');
    const trimmedNote = itemNotes.trim();
    const cartKey = `${customizingItem.id}::${optionSig}::${trimmedNote}`;

    setCart((prev) => {
      const existingIdx = prev.findIndex((c) => c.cartKey === cartKey);
      if (existingIdx >= 0) {
        const updated = [...prev];
        const nextQty = updated[existingIdx].quantity + itemQty;
        updated[existingIdx] = {
          ...updated[existingIdx],
          quantity: nextQty,
          lineTotal: calculateLineTotal(unitPrice, nextQty),
        };
        return updated;
      }
      return [
        ...prev,
        {
          cartKey,
          menuItem: customizingItem,
          quantity: itemQty,
          selectedOptions,
          notes: trimmedNote,
          unitPrice,
          lineTotal,
        },
      ];
    });
    setCustomizingItem(null);
  };

  const updateCartQty = (cartKey: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((entry) => {
          if (entry.cartKey !== cartKey) return entry;
          const nextQty = entry.quantity + delta;
          if (nextQty <= 0) return null;
          return {
            ...entry,
            quantity: nextQty,
            lineTotal: calculateLineTotal(entry.unitPrice, nextQty),
          };
        })
        .filter((e): e is CartEntry => e !== null),
    );
  };

  const cartCount = useMemo(() => calculateCartCount(cart), [cart]);
  const cartSubtotal = useMemo(() => calculateOrderSubtotal(cart), [cart]);

  const handleAskToOrder = async () => {
    if (!data || verifyBusy) return;
    setVerifyBusy(true);
    setVerifyError(null);
    try {
      const res = await apiRequest<{
        tableSession: PublicTableSessionState;
        hasActiveSession?: boolean;
      }>('/api/public/table-access/request', {
        method: 'POST',
        body: {
          slug: data.restaurant.slug,
          tableCode: data.table.qrCodeToken ?? tableCode,
          guestDeviceId,
        },
      });
      setData((prev) =>
        prev ? { ...prev, tableSession: res.tableSession } : prev,
      );
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Could not send request.');
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleVerifyCode = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!data || verifyBusy) return;
    setVerifyBusy(true);
    setVerifyError(null);
    try {
      const res = await apiRequest<{
        verified: boolean;
        tableSession: PublicTableSessionState;
      }>('/api/public/table-access/verify', {
        method: 'POST',
        body: {
          slug: data.restaurant.slug,
          tableCode: data.table.qrCodeToken ?? tableCode,
          guestDeviceId,
          code: codeInput,
        },
      });
      setData((prev) =>
        prev ? { ...prev, tableSession: res.tableSession } : prev,
      );
      setCodeInput('');
      setFeedbackMsg(`Table ${data.table.number} unlocked! You can now send orders to the kitchen.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Verification failed.';
      setVerifyError(msg);
      void loadMenu();
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleSubmitOrder = async () => {
    if (!data || cart.length === 0 || submittingOrder) return;
    if (!data.tableSession.verified || !data.tableSession.tableAccessToken) {
      setFeedbackMsg('Please verify your table with your waiter or enter the 4-digit table code first.');
      return;
    }
    setSubmittingOrder(true);
    setFeedbackMsg(null);
    try {
      const res = await apiRequest<{ order: Order; deduplicated: boolean }>(
        '/api/public/orders',
        {
          method: 'POST',
          body: {
            slug: data.restaurant.slug,
            tableCode: data.table.qrCodeToken ?? tableCode,
            tableAccessToken: data.tableSession.tableAccessToken,
            idempotencyKey: checkoutKey,
            customerNotes: orderNotes,
            items: cart.map((entry) => ({
              menuItemId: entry.menuItem.id,
              quantity: entry.quantity,
              selectedOptionChoiceIds: entry.selectedOptions.map((o) => o.choiceId),
              notes: entry.notes,
            })),
          },
        },
      );

      setData((prev) => {
        if (!prev) return prev;
        if (prev.orders.some((o) => o.id === res.order.id)) return prev;
        return { ...prev, orders: [res.order, ...prev.orders] };
      });
      setCart([]);
      setOrderNotes('');
      setCartOpen(false);
      setActiveTab('orders');
      setCheckoutKey(generateIdempotencyKey());
      setFeedbackMsg(
        `${t.orderPrefix} ${res.order.orderNumber} ${t.statuses.received}`,
      );
    } catch (err) {
      setFeedbackMsg(err instanceof Error ? err.message : 'Order failed.');
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleTableRequest = async (type: TableRequestType) => {
    if (!data || actionBusy) return;
    setActionBusy(type);
    setFeedbackMsg(null);
    try {
      const res = await apiRequest<{ request: TableRequest }>(
        '/api/public/table-requests',
        {
          method: 'POST',
          body: {
            slug: data.restaurant.slug,
            tableCode: data.table.qrCodeToken ?? tableCode,
            type,
          },
        },
      );
      setData((prev) => {
        if (!prev) return prev;
        if (prev.openRequests.some((r) => r.id === res.request.id)) return prev;
        return { ...prev, openRequests: [res.request, ...prev.openRequests] };
      });
      const roomMode =
        normalizeLocationType(data.table.locationType, data.table.number) === 'room';
      setFeedbackMsg(
        type === 'call_waiter'
          ? roomMode
            ? t.attendantCalled
            : t.waiterCalled
          : roomMode
            ? t.roomBillRequested
            : t.billRequested,
      );
    } catch (err) {
      setFeedbackMsg(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setActionBusy(null);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 p-6 max-w-5xl mx-auto">
        <div className="h-14 bg-white border border-slate-200 rounded-xl animate-pulse mb-6" />
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-56 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 text-center">
          <h1 className="text-lg font-bold text-slate-950 mb-2">
            Table / Room QR Unavailable
          </h1>
          <p className="text-sm text-slate-600 mb-5">{error ?? 'Menu could not be loaded.'}</p>
          <button
            type="button"
            onClick={onExit}
            className="px-4 py-2.5 bg-slate-950 text-white text-sm font-medium rounded-lg cursor-pointer"
          >
            Back to Portal
          </button>
        </div>
      </div>
    );
  }

  const isRoom = normalizeLocationType(data.table.locationType, data.table.number) === 'room';
  const locationText = `${isRoom ? t.roomLabel : t.tableLabel} ${data.table.number}`;
  const callStaffIdleLabel = isRoom ? t.callAttendant : t.callWaiter;
  const callStaffBusyLabel = isRoom ? t.attendantCalled : t.waiterCalled;
  const requestBillIdleLabel = isRoom ? t.requestRoomBill : t.requestBill;
  const requestBillBusyLabel = isRoom ? t.roomBillRequested : t.billRequested;
  const liveOrdersLabel = isRoom ? t.liveRoomOrders : t.liveOrders;
  const noOrdersLabel = isRoom ? t.noRoomOrdersYet : t.noOrdersYet;
  const cartHeadingLabel = isRoom ? t.yourRoomCart : t.yourCart;

  const visibleItems =
    selectedCategoryId === 'all'
      ? data.menuItems
      : data.menuItems.filter((item) => item.categoryId === selectedCategoryId);

  const activeOrderCount = data.orders.filter(
    (o) => o.status !== 'served' && o.status !== 'cancelled',
  ).length;

  const waiterRequested = data.openRequests.some((r) => r.type === 'call_waiter');
  const billRequested = data.openRequests.some((r) => r.type === 'request_bill');

  return (
    <div className="min-h-screen bg-[#F2F2F7] text-black pb-28">
      {/* Compact Sticky iOS Glass Navigation Bar */}
      <header className="sticky top-0 z-30 ios-glass ios-chrome safe-top border-b-[0.5px] border-[#C6C6C8]">
        <div className="max-w-6xl mx-auto px-4 h-[44px] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onExit}
              aria-label="Back to portal"
              className="w-10 h-10 -ml-2 rounded-lg flex items-center justify-center text-slate-600 hover:text-slate-950 hover:bg-slate-100 shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-950 truncate">
                {pickLocalizedText(data.restaurant.name, data.restaurant.nameSi, lang)}
              </div>
              <div className="text-xs text-slate-500 flex items-center gap-1.5 truncate">
                <span className="font-semibold text-blue-600 tabular-nums">
                  {locationText}
                </span>
                <span aria-hidden="true">·</span>
                <span>{data.restaurant.isOpen ? t.openStatus : t.closedStatus}</span>
              </div>
            </div>
          </div>

          {/* Bilingual EN / සිංහල iOS Segmented Control */}
          <div
            role="group"
            aria-label="Language switcher"
            className="flex items-center p-0.5 bg-[#767680]/12 rounded-[9px] shrink-0 h-8"
          >
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-2.5 h-7 text-xs font-semibold rounded-[7px] transition-colors cursor-pointer whitespace-nowrap ${
                lang === 'en'
                  ? 'bg-white text-black shadow-xs'
                  : 'text-[#3C3C43]/70 hover:text-black'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLang('si')}
              className={`px-2.5 h-7 text-xs font-semibold rounded-[7px] transition-colors cursor-pointer whitespace-nowrap ${
                lang === 'si'
                  ? 'bg-white text-black shadow-xs'
                  : 'text-[#3C3C43]/70 hover:text-black'
              }`}
            >
              සිංහල
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 pt-5">
        {/* Distinct Dining vs Room Service Zone Banner */}
        <div
          className={`mb-4 px-4 py-3 rounded-xl border flex items-center justify-between gap-3 ${
            isRoom
              ? 'bg-sky-50 border-sky-200 text-sky-950'
              : 'bg-white border-slate-200 text-slate-950'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                isRoom ? 'bg-sky-600 text-white' : 'bg-blue-600 text-white'
              }`}
            >
              {isRoom ? (
                <BedDouble className="w-4 h-4" />
              ) : (
                <UtensilsCrossed className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-bold truncate">
                {isRoom ? t.roomZoneLabel : t.diningZoneLabel} ·{' '}
                <span className="tabular-nums">{locationText}</span>
              </div>
              <div className="text-[11px] sm:text-xs text-slate-600 truncate">
                {isRoom ? t.roomZoneHint : t.diningZoneHint}
                {data.table.label ? ` · ${data.table.label}` : ''}
              </div>
            </div>
          </div>
        </div>

        {!data.restaurant.isOpen && (
          <div className="mb-4 p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900 font-medium">
            {t.closedBanner}
          </div>
        )}

        {/* Waiter-Verified Table Session & One-Time Code Card */}
        {data.tableSession.verified ? (
          <div className="mb-4 px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-bold text-emerald-950">
                  {locationText} Verified · Ready to Order
                </div>
                <div className="text-[11px] sm:text-xs text-emerald-800">
                  Share this one-time code with friends at your {isRoom ? 'room' : 'table'} so they can order too.
                </div>
              </div>
            </div>
            {data.tableSession.code && (
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
                  Table Code
                </span>
                <span className="px-3 py-1.5 rounded-lg bg-white border border-emerald-300 font-mono text-base font-extrabold tracking-widest text-emerald-950 tabular-nums">
                  {data.tableSession.code}
                </span>
              </div>
            )}
          </div>
        ) : data.tableSession.lockedOut ? (
          <div className="mb-4 px-4 py-3.5 rounded-xl bg-red-50 border border-red-200 flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-red-600 text-white flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-red-950">
                Locked Out (3/3 Wrong Attempts)
              </div>
              <p className="text-xs text-red-800 mt-0.5">
                Too many incorrect code guesses for this {isRoom ? 'room' : 'table'} session. Please speak with your waiter directly.
              </p>
            </div>
          </div>
        ) : data.tableSession.hasActiveSession ? (
          <div className="mb-4 p-4 rounded-xl bg-blue-50 border border-blue-200 space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
                <KeyRound className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-slate-950">
                  {locationText} is Active · Enter One-Time Code
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  Ask your tablemate for the 4-digit table code to join and send orders straight to the kitchen.
                  {data.tableSession.attemptsRemaining < 3 && (
                    <span className="ml-1.5 font-semibold text-amber-700">
                      ({data.tableSession.attemptsRemaining}{' '}
                      {data.tableSession.attemptsRemaining === 1 ? 'try' : 'tries'} left)
                    </span>
                  )}
                </p>
              </div>
            </div>
            <form onSubmit={handleVerifyCode} className="flex items-center gap-2">
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={4}
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.replace(/\D+/g, '').slice(0, 4))}
                placeholder="4-digit code"
                aria-label="4-digit table code"
                className="w-36 h-11 px-3 rounded-lg border border-slate-300 bg-white font-mono text-base font-bold tracking-widest text-center text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                disabled={verifyBusy || codeInput.length !== 4}
                className="h-11 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-xs sm:text-sm font-bold transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                {verifyBusy ? 'Checking...' : 'Unlock Table'}
              </button>
            </form>
            {verifyError && (
              <p className="text-xs font-semibold text-red-700">{verifyError}</p>
            )}
          </div>
        ) : data.tableSession.latestRequest?.status === 'pending' ? (
          <div className="mb-4 px-4 py-3.5 rounded-xl bg-amber-50 border border-amber-200 flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-amber-950">
                Waiting for Waiter to Accept {locationText}...
              </div>
              <p className="text-xs text-amber-800 mt-0.5">
                Your waiter is glancing over to verify you&apos;re at the table. Your one-time code will appear here automatically.
              </p>
            </div>
          </div>
        ) : data.tableSession.latestRequest?.status === 'denied' ? (
          <div className="mb-4 p-4 rounded-xl bg-red-50 border border-red-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <div className="w-9 h-9 rounded-lg bg-red-600 text-white flex items-center justify-center shrink-0">
                <ShieldAlert className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-red-950">
                  Request Denied · No Code, No Order
                </div>
                <p className="text-xs text-red-800 mt-0.5">
                  Staff did not see anyone at {locationText}. Only seated guests can unlock ordering.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={verifyBusy}
              onClick={handleAskToOrder}
              className="h-10 px-4 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-xs font-bold shrink-0 cursor-pointer disabled:opacity-60"
            >
              {verifyBusy ? 'Sending...' : 'Ask Again'}
            </button>
          </div>
        ) : (
          <div className="mb-4 p-4 rounded-xl bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <div className="w-9 h-9 rounded-lg bg-slate-950 text-white flex items-center justify-center shrink-0">
                <KeyRound className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-950">
                  Ask to Order at {locationText}
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  Your waiter glances over, taps Accept, and your table gets a one-time code.
                </p>
                {verifyError && (
                  <p className="text-xs font-semibold text-red-700 mt-1">{verifyError}</p>
                )}
              </div>
            </div>
            <button
              type="button"
              disabled={verifyBusy}
              onClick={handleAskToOrder}
              className="h-11 px-5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold shrink-0 cursor-pointer disabled:opacity-60"
            >
              {verifyBusy ? 'Requesting...' : 'Ask to Order'}
            </button>
          </div>
        )}

        {feedbackMsg && (
          <div
            role="status"
            className="mb-4 px-4 py-3 rounded-xl bg-blue-50 border border-blue-200 text-sm text-blue-900 flex items-center justify-between gap-3"
          >
            <span className="font-medium">{feedbackMsg}</span>
            <button
              type="button"
              onClick={() => setFeedbackMsg(null)}
              aria-label="Dismiss notification"
              className="p-1 text-blue-700 hover:text-blue-950 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Table Action Strip: Call Waiter, Request Bill, Menu vs Live Orders View */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start">
            <button
              type="button"
              onClick={() => setActiveTab('menu')}
              className={`min-h-[40px] px-4 text-sm font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'menu'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              {t.browseMenu}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('orders')}
              className={`min-h-[40px] px-4 text-sm font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                activeTab === 'orders'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              {liveOrdersLabel} ({activeOrderCount > 0 ? activeOrderCount : data.orders.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={actionBusy !== null}
              onClick={() => handleTableRequest('call_waiter')}
              className={`min-h-[44px] px-3 sm:px-4 rounded-lg text-xs sm:text-sm font-semibold border inline-flex items-center gap-1.5 sm:gap-2 transition-colors cursor-pointer ${
                waiterRequested
                  ? 'bg-amber-50 border-amber-300 text-amber-900'
                  : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
              }`}
            >
              <Bell className="w-4 h-4 shrink-0" />
              <span>{waiterRequested ? callStaffBusyLabel : callStaffIdleLabel}</span>
            </button>

            <button
              type="button"
              disabled={actionBusy !== null}
              onClick={() => handleTableRequest('request_bill')}
              className={`min-h-[44px] px-3 sm:px-4 rounded-lg text-xs sm:text-sm font-semibold border inline-flex items-center gap-1.5 sm:gap-2 transition-colors cursor-pointer ${
                billRequested
                  ? 'bg-blue-50 border-blue-300 text-blue-900'
                  : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
              }`}
            >
              <Receipt className="w-4 h-4 shrink-0" />
              <span>{billRequested ? requestBillBusyLabel : requestBillIdleLabel}</span>
            </button>
          </div>
        </div>

        {activeTab === 'menu' ? (
          <>
            {/* Category Filter Tabs */}
            <div className="flex items-center gap-2 overflow-x-auto pb-2 mb-5">
              <button
                type="button"
                onClick={() => setSelectedCategoryId('all')}
                className={`min-h-[40px] px-3.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedCategoryId === 'all'
                    ? 'bg-slate-950 text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {t.allCategories}
              </button>
              {data.categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategoryId(cat.id)}
                  className={`min-h-[40px] px-3.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedCategoryId === cat.id
                      ? 'bg-slate-950 text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {pickLocalizedText(cat.name, cat.nameSi, lang)}
                </button>
              ))}
            </div>

            {/* Responsive Menu Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {visibleItems.map((item) => {
                const displayTitle = pickLocalizedText(item.name, item.nameSi, lang);
                const displayDesc = pickLocalizedText(
                  item.description,
                  item.descriptionSi,
                  lang,
                );
                return (
                  <article
                    key={item.id}
                    className={`bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between transition-colors ${
                      item.soldOut ? 'opacity-65' : 'hover:border-slate-300'
                    }`}
                  >
                    <div>
                      <div className="aspect-[4/3] bg-slate-100 relative overflow-hidden">
                        <DishVisual
                          imageUrl={item.imageUrl}
                          visualKey={item.visualKey}
                          name={displayTitle}
                        />
                        {item.soldOut && (
                          <div className="absolute inset-0 bg-slate-950/60 flex items-center justify-center">
                            <span className="px-3 py-1.5 rounded-md bg-white text-slate-950 text-xs font-bold">
                              {t.soldOut}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="p-4">
                        <div className="flex items-start justify-between gap-3">
                          <h3 className="text-base font-bold text-slate-950 leading-snug">
                            {displayTitle}
                          </h3>
                          <span className="font-mono text-sm font-bold text-slate-950 tabular-nums shrink-0">
                            {formatLkr(item.price)}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 mt-1.5 leading-relaxed line-clamp-2">
                          {displayDesc}
                        </p>
                      </div>
                    </div>

                    <div className="px-4 pb-4 pt-2 flex items-center justify-between gap-3">
                      <span className="text-xs text-slate-500 inline-flex items-center gap-1 tabular-nums">
                        <Clock className="w-3.5 h-3.5" />
                        {item.prepMinutes} {t.prepTime}
                      </span>
                      <button
                        type="button"
                        disabled={item.soldOut || !data.restaurant.isOpen}
                        onClick={() => openItemModal(item)}
                        aria-label={`${t.add} ${displayTitle}`}
                        className="min-h-[40px] px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                      >
                        <Plus className="w-4 h-4" />
                        {item.soldOut ? t.soldOut : t.add}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        ) : (
          /* Live Table Orders Status View */
          <section className="space-y-4">
            {data.orders.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
                <p className="text-sm text-slate-600 mb-4">{noOrdersLabel}</p>
                <button
                  type="button"
                  onClick={() => setActiveTab('menu')}
                  className="px-4 py-2.5 rounded-lg bg-slate-950 text-white text-sm font-semibold cursor-pointer"
                >
                  {t.browseMenu}
                </button>
              </div>
            ) : (
              <div className="grid md:grid-cols-2 gap-4">
                {data.orders.map((order) => {
                  const currentStepIdx = ORDER_STATUS_FLOW.indexOf(order.status);
                  return (
                    <div
                      key={order.id}
                      className="bg-white border border-slate-200 rounded-xl p-5"
                    >
                      <div className="flex items-center justify-between gap-3 mb-3">
                        <div>
                          <span className="font-mono text-sm font-bold text-slate-950 tabular-nums">
                            {order.orderNumber}
                          </span>
                          <span className="text-xs text-slate-500 ml-2 tabular-nums">
                            {new Date(order.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <span
                          className={`text-xs font-bold px-2.5 py-1 rounded-md ${
                            order.status === 'ready'
                              ? 'bg-emerald-100 text-emerald-800'
                              : order.status === 'preparing'
                                ? 'bg-amber-100 text-amber-900'
                                : order.status === 'served'
                                  ? 'bg-slate-100 text-slate-700'
                                  : 'bg-blue-100 text-blue-800'
                          }`}
                        >
                          {t.statuses[order.status]}
                        </span>
                      </div>

                      <p className="text-xs text-slate-600 mb-4">
                        {order.status === 'served' && isRoom
                          ? t.roomServedDescription
                          : t.statusDescriptions[order.status]}
                      </p>

                      {/* 4-Step Progress Bar */}
                      <div className="grid grid-cols-4 gap-2 mb-4">
                        {ORDER_STATUS_FLOW.map((step, idx) => {
                          const completed = idx <= currentStepIdx;
                          return (
                            <div key={step} className="space-y-1">
                              <div
                                className={`h-1.5 rounded-full transition-colors ${
                                  completed ? 'bg-blue-600' : 'bg-slate-200'
                                }`}
                              />
                              <span
                                className={`block text-[11px] font-medium truncate ${
                                  completed ? 'text-slate-950' : 'text-slate-400'
                                }`}
                              >
                                {t.statuses[step]}
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      <div className="border-t border-slate-100 pt-3 space-y-1.5">
                        {order.items.map((oi) => (
                          <div
                            key={oi.id}
                            className="flex items-start justify-between gap-3 text-xs"
                          >
                            <div className="text-slate-800">
                              <span className="font-semibold tabular-nums">
                                {oi.quantity}×
                              </span>{' '}
                              {pickLocalizedText(oi.name, oi.nameSi, lang)}
                              {oi.selectedOptions.length > 0 && (
                                <span className="text-slate-500 ml-1">
                                  ({oi.selectedOptions.map((o) => o.choiceLabel).join(', ')})
                                </span>
                              )}
                            </div>
                            <span className="font-mono text-slate-700 tabular-nums shrink-0">
                              {formatLkr(oi.lineTotal)}
                            </span>
                          </div>
                        ))}
                        <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-sm font-bold text-slate-950">
                          <span>{t.subtotal}</span>
                          <span className="font-mono tabular-nums">
                            {formatLkr(order.subtotal)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Sticky Bottom Cart Trigger (iOS Glass + Safe Area) */}
      {cartCount > 0 && (
        <div className="fixed bottom-0 left-0 right-0 z-30 px-4 pt-2.5 pb-3 ios-glass ios-chrome safe-bottom border-t-[0.5px] border-[#C6C6C8]">
          <div className="max-w-6xl mx-auto">
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="w-full h-[50px] px-5 rounded-[14px] bg-[#007AFF] hover:bg-[#0066D6] text-white text-[17px] font-semibold flex items-center justify-between transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2.5 tabular-nums">
                <ShoppingBag className="w-4 h-4" />
                {t.viewOrder} · {cartCount}{' '}
                {lang === 'en' && cartCount === 1 ? 'item' : t.itemsCount}
              </span>
              <span className="font-mono tabular-nums">{formatLkr(cartSubtotal)}</span>
            </button>
          </div>
        </div>
      )}

      {/* Item Customization Modal */}
      {customizingItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={pickLocalizedText(customizingItem.name, customizingItem.nameSi, lang)}
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="bg-white w-full sm:max-w-lg rounded-t-[20px] sm:rounded-[18px] overflow-hidden max-h-[90vh] flex flex-col relative">
            <div className="sm:hidden absolute top-1.5 left-1/2 -translate-x-1/2 z-10 w-9 h-[5px] rounded-full bg-white/80 shadow-xs" />
            <div className="aspect-[16/9] bg-slate-100 relative shrink-0">
              <DishVisual
                imageUrl={customizingItem.imageUrl}
                visualKey={customizingItem.visualKey}
                name={customizingItem.name}
              />
              <button
                type="button"
                onClick={() => setCustomizingItem(null)}
                aria-label="Close item details"
                className="absolute top-3 right-3 w-10 h-10 rounded-full bg-white/95 text-slate-900 flex items-center justify-center shadow-sm cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-lg font-bold text-slate-950">
                    {pickLocalizedText(customizingItem.name, customizingItem.nameSi, lang)}
                  </h2>
                  <span className="font-mono text-base font-bold text-slate-950 tabular-nums shrink-0">
                    {formatLkr(customizingItem.price)}
                  </span>
                </div>
                <p className="text-sm text-slate-600 mt-1">
                  {pickLocalizedText(
                    customizingItem.description,
                    customizingItem.descriptionSi,
                    lang,
                  )}
                </p>
              </div>

              {customizingItem.optionGroups.map((group) => (
                <div key={group.id} className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-800">
                    <span>{pickLocalizedText(group.name, group.nameSi, lang)}</span>
                    <span className="text-slate-500">
                      {group.required ? t.requiredOption : t.optionalOption}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {group.choices.map((choice) => {
                      const selected = chosenChoices[group.id] === choice.id;
                      return (
                        <button
                          key={choice.id}
                          type="button"
                          onClick={() =>
                            setChosenChoices((prev) => ({
                              ...prev,
                              [group.id]:
                                !group.required && prev[group.id] === choice.id
                                  ? ''
                                  : choice.id,
                            }))
                          }
                          className={`w-full min-h-[44px] px-3.5 rounded-lg border text-sm flex items-center justify-between transition-colors cursor-pointer ${
                            selected
                              ? 'border-blue-600 bg-blue-50 text-slate-950 font-semibold'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2">
                            <span
                              className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                                selected
                                  ? 'border-blue-600 bg-blue-600 text-white'
                                  : 'border-slate-300'
                              }`}
                            >
                              {selected && <Check className="w-3 h-3" />}
                            </span>
                            {pickLocalizedText(choice.label, choice.labelSi, lang)}
                          </span>
                          <span className="font-mono text-xs text-slate-600 tabular-nums">
                            {choice.priceDelta > 0
                              ? `+${formatLkr(choice.priceDelta)}`
                              : 'Included'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              <div>
                <label
                  htmlFor="item-special-notes"
                  className="block text-xs font-semibold text-slate-800 mb-1.5"
                >
                  {t.specialInstructions}
                </label>
                <input
                  id="item-special-notes"
                  type="text"
                  maxLength={180}
                  value={itemNotes}
                  onChange={(e) => setItemNotes(e.target.value)}
                  placeholder={t.specialInstructionsPlaceholder}
                  className="w-full h-11 px-3 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center gap-3">
              <div className="flex items-center border border-slate-300 bg-white rounded-lg h-11">
                <button
                  type="button"
                  aria-label="Decrease quantity"
                  onClick={() => setItemQty((q) => Math.max(1, q - 1))}
                  className="w-10 h-full flex items-center justify-center text-slate-700 cursor-pointer"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="w-8 text-center text-sm font-bold tabular-nums">
                  {itemQty}
                </span>
                <button
                  type="button"
                  aria-label="Increase quantity"
                  onClick={() => setItemQty((q) => Math.min(20, q + 1))}
                  className="w-10 h-full flex items-center justify-center text-slate-700 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleAddToCart}
                className="flex-1 h-11 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold flex items-center justify-between cursor-pointer"
              >
                <span>{t.addToOrder}</span>
                <span className="font-mono tabular-nums">
                  {formatLkr(
                    calculateLineTotal(
                      calculateItemUnitPrice(
                        customizingItem.price,
                        customizingItem.optionGroups
                          .map((g) => g.choices.find((c) => c.id === chosenChoices[g.id]))
                          .filter((c): c is NonNullable<typeof c> => Boolean(c))
                          .map((c) => ({
                            groupId: '',
                            groupName: '',
                            choiceId: c.id,
                            choiceLabel: c.label,
                            priceDelta: c.priceDelta,
                          })),
                      ),
                      itemQty,
                    ),
                  )}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Table / Room Cart Drawer */}
      {cartOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={cartHeadingLabel}
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div className="bg-white w-full sm:max-w-lg rounded-t-[20px] sm:rounded-[18px] max-h-[90vh] flex flex-col overflow-hidden safe-bottom">
            <div className="sm:hidden flex justify-center pt-1.5 pb-0.5 shrink-0">
              <div className="w-9 h-[5px] rounded-full bg-[#C6C6C8]" />
            </div>
            <div className="px-5 py-3.5 border-b-[0.5px] border-[#C6C6C8] flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-950">{cartHeadingLabel}</h2>
                <p className="text-xs text-slate-500">
                  {locationText} · {data.restaurant.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                aria-label="Close cart"
                className="w-10 h-10 rounded-lg flex items-center justify-center text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              {cart.length === 0 ? (
                <p className="text-sm text-slate-600 py-6 text-center">{t.emptyCart}</p>
              ) : (
                <>
                  <div className="divide-y divide-slate-100">
                    {cart.map((entry) => (
                      <div key={entry.cartKey} className="py-3 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-950">
                            {pickLocalizedText(
                              entry.menuItem.name,
                              entry.menuItem.nameSi,
                              lang,
                            )}
                          </div>
                          {entry.selectedOptions.length > 0 && (
                            <div className="text-xs text-slate-500 mt-0.5">
                              {entry.selectedOptions.map((o) => o.choiceLabel).join(' · ')}
                            </div>
                          )}
                          {entry.notes && (
                            <div className="text-xs text-blue-700 mt-0.5">
                              Note: {entry.notes}
                            </div>
                          )}
                          <div className="font-mono text-xs font-semibold text-slate-800 mt-1 tabular-nums">
                            {formatLkr(entry.lineTotal)}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            aria-label={`Remove one ${entry.menuItem.name}`}
                            onClick={() => updateCartQty(entry.cartKey, -1)}
                            className="w-9 h-9 rounded-lg border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            {entry.quantity === 1 ? (
                              <Trash2 className="w-4 h-4 text-red-600" />
                            ) : (
                              <Minus className="w-4 h-4" />
                            )}
                          </button>
                          <span className="w-6 text-center text-sm font-bold tabular-nums">
                            {entry.quantity}
                          </span>
                          <button
                            type="button"
                            aria-label={`Add one ${entry.menuItem.name}`}
                            onClick={() => updateCartQty(entry.cartKey, 1)}
                            className="w-9 h-9 rounded-lg border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div>
                    <label
                      htmlFor="cart-kitchen-notes"
                      className="block text-xs font-semibold text-slate-800 mb-1.5"
                    >
                      {t.orderNotes}
                    </label>
                    <input
                      id="cart-kitchen-notes"
                      type="text"
                      maxLength={240}
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      placeholder={t.orderNotesPlaceholder}
                      className="w-full h-11 px-3 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </>
              )}
            </div>

            {cart.length > 0 && (
              <div className="p-4 border-t border-slate-200 bg-slate-50 space-y-3">
                <div className="flex items-center justify-between text-base font-bold text-slate-950">
                  <span>{t.subtotal}</span>
                  <span className="font-mono tabular-nums">{formatLkr(cartSubtotal)}</span>
                </div>
                {data.tableSession.verified ? (
                  <button
                    type="button"
                    disabled={submittingOrder || !data.restaurant.isOpen}
                    onClick={handleSubmitOrder}
                    className="w-full h-12 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-sm font-bold transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    {submittingOrder ? t.placingOrder : t.placeOrder}
                  </button>
                ) : data.tableSession.lockedOut ? (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-800 text-center">
                    Locked out after 3 wrong code tries. Please ask your waiter for help.
                  </div>
                ) : data.tableSession.hasActiveSession ? (
                  <form onSubmit={handleVerifyCode} className="space-y-2">
                    <div className="text-xs font-semibold text-slate-700">
                      Enter your table&apos;s 4-digit code to send this order:
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={4}
                        value={codeInput}
                        onChange={(e) =>
                          setCodeInput(e.target.value.replace(/\D+/g, '').slice(0, 4))
                        }
                        placeholder="4-digit code"
                        aria-label="4-digit table code in cart"
                        className="flex-1 h-11 px-3 rounded-lg border border-slate-300 bg-white font-mono text-base font-bold tracking-widest text-center text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                      <button
                        type="submit"
                        disabled={verifyBusy || codeInput.length !== 4}
                        className="h-11 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-xs font-bold cursor-pointer disabled:cursor-not-allowed"
                      >
                        {verifyBusy ? 'Checking...' : 'Unlock'}
                      </button>
                    </div>
                    {verifyError && (
                      <p className="text-xs font-semibold text-red-700">{verifyError}</p>
                    )}
                  </form>
                ) : data.tableSession.latestRequest?.status === 'pending' ? (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900 text-center">
                    Waiting for your waiter to accept {locationText}...
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={verifyBusy}
                    onClick={handleAskToOrder}
                    className="w-full h-12 px-5 rounded-xl bg-slate-950 hover:bg-slate-800 text-white text-sm font-bold transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {verifyBusy ? 'Asking Waiter...' : `Ask Waiter to Unlock ${locationText}`}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
