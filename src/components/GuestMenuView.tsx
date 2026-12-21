import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  BedDouble,
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Gamepad2,
  KeyRound,
  LayoutGrid,
  Lock,
  MessageSquare,
  Minus,
  Plus,
  Receipt,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Trash2,
  UtensilsCrossed,
  Wifi,
  X,
} from 'lucide-react';
import { GUEST_COPY } from '../shared/i18n';
import { LocalHubTopBanner } from './LocalHubTopBanner';
import { isLocalhostBrowser } from '../utils/localHostGate';
import { ButtonSpinner } from './ui/ButtonSpinner';
import {
  BillOptionsSheet,
  downloadGuestBillHtml,
  PostPaymentExperience,
  type SettledReceiptSnapshot,
} from './GuestPostPaymentFlow';
import {
  calculateCartCount,
  calculateFinalBill,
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
  ThemePreference,
  WsEvent,
} from '../shared/types';
import { apiRequest, useRestaurantSocket } from '../utils/api';
import { saveOfflineLanProfile } from '../utils/offlineQueue';
import { usePushNotifications } from '../utils/pushNotifications';
import { useTabBackNavigation } from '../hooks/useTabBackNavigation';
import { DishVisual } from './DishVisual';
import { IosSheet } from './IosSheet';
import { MenuAiChat } from './MenuAiChat';
import { TableGamesTab } from './TableGamesTab';
import { FloatingTopBar } from './ui/FloatingTopBar';
import { IosSwitch } from './ui/IosSwitch';
import { MobileBottomBar } from './ui/MobileBottomBar';
import { SegmentedTabs } from './ui/SegmentedTabs';
import { ThemeSwitch } from './ui/ThemeSwitch';
import { GuestMenuSkeleton } from './ui/RoleSkeletons';
import { UniversalProfileMenu } from './ui/UniversalProfileMenu';
import { applyThemeClass, syncGuestSessionTheme } from '../utils/theme';

function ServiceBellIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <line x1="10" y1="5" x2="14" y2="5" />
      <line x1="12" y1="5" x2="12" y2="8" />
      <path d="M5 16.5a7 7 0 0 1 14 0" />
      <rect x="3" y="16.5" width="18" height="2.6" rx="1.3" />
    </svg>
  );
}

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
    logoUrl?: string;
    bannerUrl?: string;
    isOpen: boolean;
    wifiSsid?: string;
    wifiPassword?: string;
    googleReviewUrl?: string;
    gamesEnabled?: boolean;
    billingConfig?: {
      serviceChargePercent: number;
      vatPercent: number;
      applyServiceChargeToRooms?: boolean;
    };
    localLanConfig?: import('../shared/types').RestaurantLocalLanConfig;
    onlinePaymentConfig?: { enabled: boolean; sandbox?: boolean };
  };
  table: {
    id: string;
    locationType?: ServiceLocationType;
    number: string;
    label: string;
    seats: number;
    roomRateLkr?: number;
    roomRateUnit?: 'per_night' | 'fixed_stay';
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
  onNavigate?: (path: string) => void;
  demoMode?: boolean;
  theme: ThemePreference;
  onToggleTheme: (next: ThemePreference) => void;
  onSyncTheme?: (next: ThemePreference) => void;
  sandboxAuthToken?: string;
  sandboxPreviewToken?: string;
  sandboxLocationType?: ServiceLocationType;
  embeddedInSandbox?: boolean;
  onSandboxEvent?: (event: 'pin_requested' | 'order_placed' | 'waiter_called') => void;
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

export function GuestMenuView({
  slug,
  tableCode,
  onExit,
  onNavigate,
  demoMode = true,
  theme,
  onToggleTheme,
  onSyncTheme,
  sandboxAuthToken,
  sandboxPreviewToken,
  sandboxLocationType,
  embeddedInSandbox = false,
  onSandboxEvent,
}: GuestMenuViewProps) {
  const isSandboxPreview = tableCode.toLowerCase() === 'preview';
  const [guestDeviceId] = useState<string>(getOrCreateGuestDeviceId);
  const [lang, setLang] = useState<Language>('en');
  const [data, setData] = useState<PublicMenuResponse | null>(null);

  useEffect(() => {
    if (!data) return;
    const resetTo = syncGuestSessionTheme(
      `${slug}:${tableCode}`,
      data.tableSession.sessionId ?? null,
    );
    if (resetTo) {
      applyThemeClass(resetTo);
      onSyncTheme?.(resetTo);
    }
  }, [data?.tableSession.sessionId, slug, tableCode, onSyncTheme, data]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const { activeTab, selectTab, setActiveTab } = useTabBackNavigation<
    'menu' | 'orders' | 'service'
  >('menu', '__guestTab');

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(`tz_tab_guest:${slug}:${tableCode}`);
      if (saved === 'menu' || saved === 'orders' || saved === 'service') {
        setActiveTab(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, [slug, tableCode, setActiveTab]);

  useEffect(() => {
    try {
      sessionStorage.setItem(`tz_tab_guest:${slug}:${tableCode}`, activeTab);
    } catch {
      // ignore storage errors
    }
  }, [slug, tableCode, activeTab]);
  const [gamesSheetOpen, setGamesSheetOpen] = useState(false);
  const [toastChip, setToastChip] = useState<string | null>(null);
  const payherePendingKey = `tz_payhere_pending_${slug}_${tableCode}`;
  const joinPinStorageKey = `tz_join_pin_${slug}_${tableCode}`;
  const [payhereBanner, setPayhereBanner] = useState<'paid' | 'cancelled' | 'interrupted' | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    if (params.get('paid') === '1') return 'paid';
    if (params.get('cancelled') === '1') return 'cancelled';
    try {
      const pendingAt = Number(window.sessionStorage.getItem(`tz_payhere_pending_${slug}_${tableCode}`) || 0);
      if (pendingAt > 0 && Date.now() - pendingAt < 30 * 60 * 1000) {
        return 'interrupted';
      }
    } catch {
      // ignore storage errors
    }
    return null;
  });
  const [payhereCompleting, setPayhereCompleting] = useState(false);
  const [billOptionsOpen, setBillOptionsOpen] = useState(false);
  const [postPaymentStage, setPostPaymentStage] = useState<'thank_you' | 'farewell_hub' | null>(null);
  const [settledReceipt, setSettledReceipt] = useState<SettledReceiptSnapshot | null>(null);
  const prevVerifiedSessionRef = useRef<{
    sessionId: string;
    restaurant: PublicMenuResponse['restaurant'];
    table: PublicMenuResponse['table'];
    orders: Order[];
  } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !payhereBanner) return;
    if (payhereBanner === 'paid' || payhereBanner === 'cancelled') {
      try {
        window.sessionStorage.removeItem(payherePendingKey);
      } catch {
        // ignore storage errors
      }
    }
    setActiveTab('orders');
    const url = new URL(window.location.href);
    url.searchParams.delete('paid');
    url.searchParams.delete('cancelled');
    window.history.replaceState({}, '', url.toString());
  }, [payhereBanner, payherePendingKey, setActiveTab]);
  const [feedbackSheetOpen, setFeedbackSheetOpen] = useState(false);
  const [feedbackText, setFeedbackText] = useState('');
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [aiChatOpen, setAiChatOpen] = useState(false);
  const [serviceSheetOpen, setServiceSheetOpen] = useState(false);
  const [tableCodeSheetOpen, setTableCodeSheetOpen] = useState(false);
  const [notificationGateOpen, setNotificationGateOpen] = useState(false);
  const [gateConfirmed, setGateConfirmed] = useState(false);
  const [rejectedOrderAlert, setRejectedOrderAlert] = useState<Order | null>(null);
  const [flyBall, setFlyBall] = useState<{
    id: number;
    startX: number;
    startY: number;
    endX: number;
    endY: number;
  } | null>(null);
  const [cartBump, setCartBump] = useState(false);

  const addBtnRef = useRef<HTMLButtonElement | null>(null);
  const mobileCartBtnRef = useRef<HTMLButtonElement | null>(null);
  const desktopCartBtnRef = useRef<HTMLButtonElement | null>(null);

  // Table verification state (PIN draft survives tab switches / 2FA copy flows)
  const [codeInput, setCodeInput] = useState(() => {
    if (typeof window === 'undefined') return '';
    try {
      return (window.sessionStorage.getItem(`tz_join_pin_${slug}_${tableCode}`) ?? '')
        .replace(/\D+/g, '')
        .slice(0, 4);
    } catch {
      return '';
    }
  });
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (codeInput) {
        window.sessionStorage.setItem(joinPinStorageKey, codeInput);
      } else {
        window.sessionStorage.removeItem(joinPinStorageKey);
      }
    } catch {
      // ignore storage errors
    }
  }, [codeInput, joinPinStorageKey]);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const joinHandledRef = useRef(false);

  // Item customization modal state
  const [customizingItem, setCustomizingItem] = useState<MenuItem | null>(null);
  const [chosenChoices, setChosenChoices] = useState<Record<string, string>>({});
  const [itemQty, setItemQty] = useState(1);
  const [itemNotes, setItemNotes] = useState('');

  const cartStorageKey = `tz_cart_${slug}_${tableCode}`;
  // Cart & checkout state (persisted locally so page reloads never wipe items)
  const [cart, setCart] = useState<CartEntry[]>(() => {
    try {
      const raw = window.localStorage.getItem(`tz_cart_${slug}_${tableCode}`);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as { items?: CartEntry[]; updatedAt?: number };
      if (!Array.isArray(parsed.items)) return [];
      if (parsed.updatedAt && Date.now() - parsed.updatedAt > 6 * 60 * 60 * 1000) return [];
      return parsed.items;
    } catch {
      return [];
    }
  });
  const [cartOpen, setCartOpen] = useState(false);
  const [orderNotes, setOrderNotes] = useState(() => {
    try {
      const raw = window.localStorage.getItem(`tz_cart_${slug}_${tableCode}`);
      if (!raw) return '';
      const parsed = JSON.parse(raw) as { notes?: string; updatedAt?: number };
      if (parsed.updatedAt && Date.now() - parsed.updatedAt > 6 * 60 * 60 * 1000) return '';
      return typeof parsed.notes === 'string' ? parsed.notes : '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    try {
      if (cart.length === 0 && !orderNotes) {
        window.localStorage.removeItem(cartStorageKey);
        return;
      }
      window.localStorage.setItem(
        cartStorageKey,
        JSON.stringify({
          sessionId: data?.tableSession.sessionId ?? null,
          items: cart,
          notes: orderNotes,
          updatedAt: Date.now(),
        }),
      );
    } catch {
      // ignore storage quota errors
    }
  }, [cart, orderNotes, cartStorageKey, data?.tableSession.sessionId]);

  // Clear stale cart if the table/room moved to a brand-new session
  useEffect(() => {
    const activeSid = data?.tableSession.sessionId;
    if (!activeSid) return;
    try {
      const raw = window.localStorage.getItem(cartStorageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { sessionId?: string | null };
      if (parsed.sessionId && parsed.sessionId !== activeSid) {
        setCart([]);
        setOrderNotes('');
        window.localStorage.removeItem(cartStorageKey);
      }
    } catch {
      // ignore
    }
  }, [data?.tableSession.sessionId, cartStorageKey]);
  const [checkoutKey, setCheckoutKey] = useState<string>(generateIdempotencyKey);
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<TableRequestType | null>(null);

  useEffect(() => {
    if (!data || joinHandledRef.current || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const joinToken = (params.get('j') ?? params.get('join'))?.trim();
    if (!joinToken) return;

    joinHandledRef.current = true;
    // Immediately remove the invite token from the browser address bar
    params.delete('j');
    params.delete('join');
    const cleanSearch = params.toString();
    const cleanUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', cleanUrl);

    if (data.tableSession.verified) return;

    void (async () => {
      setVerifyBusy(true);
      try {
        const res = await apiRequest<{
          verified: boolean;
          tableSession: PublicTableSessionState;
        }>('/api/public/table-access/verify-invite', {
          method: 'POST',
          body: {
            slug: data.restaurant.slug,
            tableCode: data.table.qrCodeToken ?? tableCode,
            guestDeviceId,
            inviteToken: joinToken,
          },
        });
        setData((prev) =>
          prev ? { ...prev, tableSession: res.tableSession } : prev,
        );
        setToastChip(`Joined ${data.table.number} · ready to order`);
        window.setTimeout(() => setToastChip(null), 3000);
      } catch (err) {
        setVerifyError(
          err instanceof Error ? err.message : 'Shared link expired or invalid.',
        );
      } finally {
        setVerifyBusy(false);
      }
    })();
  }, [data, guestDeviceId, tableCode]);

  const t = GUEST_COPY[lang];

  const pushMode = useMemo(
    () =>
      data
        ? ({
            kind: 'guest',
            slug,
            tableCode: data.table.qrCodeToken ?? tableCode,
            guestDeviceId,
          } as const)
        : null,
    [data, slug, tableCode, guestDeviceId],
  );
  const push = usePushNotifications(pushMode);

  const loadMenu = useCallback(async () => {
    try {
      const params = new URLSearchParams({ deviceId: guestDeviceId });
      if (isSandboxPreview && sandboxPreviewToken) {
        params.set('previewToken', sandboxPreviewToken);
      }
      if (isSandboxPreview && sandboxLocationType) {
        params.set('locationType', sandboxLocationType);
      }
      const res = await apiRequest<PublicMenuResponse>(
        `/api/public/menu/${encodeURIComponent(slug)}/${encodeURIComponent(tableCode)}?${params.toString()}`,
        isSandboxPreview && sandboxAuthToken ? { token: sandboxAuthToken } : undefined,
      );
      if (res.tableSession.verified && res.tableSession.sessionId) {
        const nonCancelled = res.orders.filter((o) => o.status !== 'cancelled');
        if (nonCancelled.length > 0) {
          prevVerifiedSessionRef.current = {
            sessionId: res.tableSession.sessionId,
            restaurant: res.restaurant,
            table: res.table,
            orders: nonCancelled,
          };
        }
      } else if (
        !res.tableSession.hasActiveSession &&
        prevVerifiedSessionRef.current &&
        !embeddedInSandbox
      ) {
        const prev = prevVerifiedSessionRef.current;
        prevVerifiedSessionRef.current = null;
        const isRm = normalizeLocationType(prev.table.locationType, prev.table.number) === 'room';
        const foodSub = prev.orders.reduce((s, o) => s + o.subtotal, 0);
        const snapBill = calculateFinalBill({
          foodSubtotal: foodSub,
          isRoom: isRm,
          roomRateLkr: prev.table.roomRateLkr ?? 0,
          roomRateUnit: prev.table.roomRateUnit ?? 'per_night',
          nights: 1,
          serviceChargePercent: prev.restaurant.billingConfig?.serviceChargePercent ?? 0,
          vatPercent: prev.restaurant.billingConfig?.vatPercent ?? 0,
          applyServiceChargeToRooms:
            prev.restaurant.billingConfig?.applyServiceChargeToRooms !== false,
        });
        setSettledReceipt({
          restaurantName: prev.restaurant.name,
          address: prev.restaurant.address,
          locationLabel: isRm ? `Room ${prev.table.number}` : `Table ${prev.table.number}`,
          bill: snapBill,
          items: prev.orders.flatMap((o) =>
            o.items.map((it) => ({
              name: it.name,
              quantity: it.quantity,
              lineTotal: it.lineTotal,
            })),
          ),
          settledAt: new Date().toISOString(),
        });
        setBillOptionsOpen(false);
        setPostPaymentStage('thank_you');
      }
      setData(res);
      saveOfflineLanProfile(res.restaurant);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load table menu.');
    } finally {
      setLoading(false);
    }
  }, [slug, tableCode, guestDeviceId, isSandboxPreview, sandboxAuthToken, sandboxPreviewToken, sandboxLocationType]);

  useEffect(() => {
    setLoading(true);
    loadMenu();
  }, [loadMenu]);

  const didMountGuestTabSyncRef = useRef(false);
  useEffect(() => {
    if (!didMountGuestTabSyncRef.current) {
      didMountGuestTabSyncRef.current = true;
      return;
    }
    if (activeTab === 'orders' || activeTab === 'service') {
      void loadMenu();
    }
  }, [activeTab, loadMenu]);

  // One-tap room unlock from signed ?invite= check-in QR (strips token from URL immediately)
  useEffect(() => {
    if (isSandboxPreview) return;
    const params = new URLSearchParams(window.location.search);
    const inviteToken = params.get('invite');
    if (!inviteToken) return;
    params.delete('invite');
    const qs = params.toString();
    const cleanUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', cleanUrl);
    let cancelled = false;
    (async () => {
      try {
        await apiRequest('/api/public/verify-room-invite', {
          method: 'POST',
          body: { slug, tableCode, guestDeviceId, inviteToken },
        });
        if (!cancelled) {
          await loadMenu();
        }
      } catch {
        // Invalid or expired invite falls back cleanly to normal PIN prompt
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [slug, tableCode, guestDeviceId, isSandboxPreview, loadMenu]);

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
          const exists = prev.orders.some((o) => o.id === updated.id);
          return {
            ...prev,
            orders: exists
              ? prev.orders.map((o) => (o.id === updated.id ? updated : o))
              : [updated, ...prev.orders],
          };
        });
        const isKitchenRejected =
          updated.status === 'cancelled' &&
          (updated.cancelledByRole
            ? updated.cancelledByRole === 'kitchen'
            : updated.cancelReason !== 'Cancelled by guest before preparation' &&
              !/^guest request$/i.test(updated.cancelReason ?? ''));
        if (isKitchenRejected) {
          setRejectedOrderAlert(updated);
          setToastChip(`Order ${updated.orderNumber} rejected · waiter notified`);
          window.setTimeout(() => setToastChip(null), 4000);
        }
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
        const activeOrds = data.orders.filter((o) => o.status !== 'cancelled');
        if (activeOrds.length > 0 && !embeddedInSandbox) {
          const isRm = normalizeLocationType(data.table.locationType, data.table.number) === 'room';
          const foodSub = activeOrds.reduce((s, o) => s + o.subtotal, 0);
          const snapBill = calculateFinalBill({
            foodSubtotal: foodSub,
            isRoom: isRm,
            roomRateLkr: data.table.roomRateLkr ?? 0,
            roomRateUnit: data.table.roomRateUnit ?? 'per_night',
            nights: 1,
            serviceChargePercent: data.restaurant.billingConfig?.serviceChargePercent ?? 0,
            vatPercent: data.restaurant.billingConfig?.vatPercent ?? 0,
            applyServiceChargeToRooms: data.restaurant.billingConfig?.applyServiceChargeToRooms !== false,
          });
          setSettledReceipt({
            restaurantName: data.restaurant.name,
            address: data.restaurant.address,
            locationLabel: isRm ? `Room ${data.table.number}` : `Table ${data.table.number}`,
            bill: snapBill,
            items: activeOrds.flatMap((o) =>
              o.items.map((it) => ({
                name: it.name,
                quantity: it.quantity,
                lineTotal: it.lineTotal,
              })),
            ),
            settledAt: new Date().toISOString(),
          });
          setBillOptionsOpen(false);
          setPostPaymentStage('thank_you');
        }
        setCodeInput('');
        setVerifyError(null);
        setFeedbackMsg('Bill settled · thank you for visiting!');
        void loadMenu();
      } else if (event.type === 'menu:updated' || event.type === 'restaurant:updated') {
        loadMenu();
      }
    },
    [data, loadMenu, guestDeviceId],
  );

  useRestaurantSocket(
    { mode: 'guest', restaurantSlug: slug, isSandbox: isSandboxPreview },
    handleWsEvent,
    () => {
      void loadMenu();
    },
  );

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
      const maxStock =
        typeof customizingItem.stockCount === 'number' ? customizingItem.stockCount : null;
      const alreadyInCart = prev
        .filter((c) => c.menuItem.id === customizingItem.id)
        .reduce((s, c) => s + c.quantity, 0);
      const allowedAdd =
        maxStock !== null ? Math.max(0, maxStock - alreadyInCart) : itemQty;
      const addQty = Math.min(itemQty, allowedAdd);
      if (addQty <= 0) return prev;

      const existingIdx = prev.findIndex((c) => c.cartKey === cartKey);
      if (existingIdx >= 0) {
        const updated = [...prev];
        const nextQty = updated[existingIdx].quantity + addQty;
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
          quantity: addQty,
          selectedOptions,
          notes: trimmedNote,
          unitPrice,
          lineTotal: calculateLineTotal(unitPrice, addQty),
        },
      ];
    });
    const addRect = addBtnRef.current?.getBoundingClientRect();
    const targetBtn =
      mobileCartBtnRef.current && mobileCartBtnRef.current.offsetParent !== null
        ? mobileCartBtnRef.current
        : desktopCartBtnRef.current;
    const cartRect = targetBtn?.getBoundingClientRect();

    if (addRect && cartRect && cartRect.width > 0) {
      setFlyBall({
        id: Date.now(),
        startX: addRect.left + addRect.width / 2,
        startY: addRect.top + addRect.height / 2,
        endX: cartRect.left + cartRect.width / 2,
        endY: cartRect.top + cartRect.height / 2,
      });
    }

    setCustomizingItem(null);
    setToastChip(`Added ${customizingItem.name}`);
  };

  useEffect(() => {
    if (!toastChip) return;
    const timer = window.setTimeout(() => setToastChip(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toastChip]);

  const handleSendFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data || feedbackBusy || feedbackText.trim().length < 3) return;
    setFeedbackBusy(true);
    try {
      await apiRequest('/api/public/feedback', {
        method: 'POST',
        body: {
          slug: data.restaurant.slug,
          tableCode: data.table.qrCodeToken ?? tableCode,
          message: feedbackText.trim(),
        },
      });
      setFeedbackText('');
      setFeedbackSheetOpen(false);
      setToastChip('Feedback sent anonymously');
    } catch (err) {
      setFeedbackMsg(err instanceof Error ? err.message : 'Could not send feedback.');
    } finally {
      setFeedbackBusy(false);
    }
  };

  const handleCopyWifi = async () => {
    const pw = data?.restaurant.wifiPassword;
    if (!pw) return;
    try {
      await navigator.clipboard.writeText(pw);
      setToastChip('Wi-Fi password copied');
    } catch {
      setFeedbackMsg(`Wi-Fi Password: ${pw}`);
    }
  };

  const updateCartQty = (cartKey: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((entry) => {
          if (entry.cartKey !== cartKey) return entry;
          let nextQty = entry.quantity + delta;
          if (nextQty <= 0) return null;
          if (delta > 0 && typeof entry.menuItem.stockCount === 'number') {
            const otherQty = prev
              .filter((c) => c.menuItem.id === entry.menuItem.id && c.cartKey !== cartKey)
              .reduce((s, c) => s + c.quantity, 0);
            const maxForLine = Math.max(0, entry.menuItem.stockCount - otherQty);
            if (nextQty > maxForLine) nextQty = maxForLine;
          }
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
        token: isSandboxPreview ? sandboxAuthToken : undefined,
        body: {
          slug: data.restaurant.slug,
          tableCode: isSandboxPreview ? 'preview' : (data.table.qrCodeToken ?? tableCode),
          guestDeviceId,
          ...(isSandboxPreview && sandboxPreviewToken ? { previewToken: sandboxPreviewToken } : {}),
          ...(isSandboxPreview && sandboxLocationType ? { locationType: sandboxLocationType } : {}),
        },
      });
      setData((prev) =>
        prev ? { ...prev, tableSession: res.tableSession } : prev,
      );
      if (isSandboxPreview) {
        onSandboxEvent?.('pin_requested');
      }
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Could not send request.');
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleSkipSandboxPin = async () => {
    if (!data || !isSandboxPreview || verifyBusy) return;
    setVerifyBusy(true);
    setVerifyError(null);
    try {
      const res = await apiRequest<{
        verified: boolean;
        tableSession: PublicTableSessionState;
      }>('/api/tenant/sandbox/skip-pin', {
        method: 'POST',
        token: sandboxAuthToken,
        body: {
          slug: data.restaurant.slug,
          guestDeviceId,
          ...(sandboxPreviewToken ? { previewToken: sandboxPreviewToken } : {}),
          ...(sandboxLocationType ? { locationType: sandboxLocationType } : {}),
        },
      });
      setData((prev) =>
        prev ? { ...prev, tableSession: res.tableSession } : prev,
      );
      setFeedbackMsg('Preview PIN skipped · you can now place test orders.');
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Could not skip preview PIN.');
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
        token: isSandboxPreview ? sandboxAuthToken : undefined,
        body: {
          slug: data.restaurant.slug,
          tableCode: isSandboxPreview ? 'preview' : (data.table.qrCodeToken ?? tableCode),
          guestDeviceId,
          code: codeInput,
          ...(isSandboxPreview && sandboxPreviewToken ? { previewToken: sandboxPreviewToken } : {}),
          ...(isSandboxPreview && sandboxLocationType ? { locationType: sandboxLocationType } : {}),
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

  const submitOrderConfirmed = async () => {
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
          token: isSandboxPreview ? sandboxAuthToken : undefined,
          body: {
            slug: data.restaurant.slug,
            tableCode: isSandboxPreview ? 'preview' : (data.table.qrCodeToken ?? tableCode),
            tableAccessToken: data.tableSession.tableAccessToken,
            idempotencyKey: checkoutKey,
            customerNotes: orderNotes,
            ...(isSandboxPreview && sandboxPreviewToken ? { previewToken: sandboxPreviewToken } : {}),
            ...(isSandboxPreview && sandboxLocationType ? { locationType: sandboxLocationType } : {}),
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
      try {
        window.localStorage.removeItem(cartStorageKey);
      } catch {}
      setCartOpen(false);
      setActiveTab('orders');
      setCheckoutKey(generateIdempotencyKey());
      setFeedbackMsg(
        `${t.orderPrefix} ${res.order.orderNumber} ${t.statuses.received}`,
      );
      if (isSandboxPreview) {
        onSandboxEvent?.('order_placed');
      }
    } catch (err) {
      setFeedbackMsg(err instanceof Error ? err.message : 'Order failed.');
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleSubmitOrder = async () => {
    if (!data || cart.length === 0 || submittingOrder) return;
    if (!data.tableSession.verified || !data.tableSession.tableAccessToken) {
      setFeedbackMsg('Please verify your table with your waiter or enter the 4-digit table code first.');
      return;
    }
    const livePermission =
      typeof Notification !== 'undefined' ? Notification.permission : push.permission;
    if (!isSandboxPreview && push.supported && livePermission !== 'granted') {
      setNotificationGateOpen(true);
      return;
    }
    await submitOrderConfirmed();
  };

  const [cancelTargetOrder, setCancelTargetOrder] = useState<Order | null>(null);
  const [cancelOrderBusy, setCancelOrderBusy] = useState(false);
  const [cancelOrderError, setCancelOrderError] = useState<string | null>(null);

  const handleConfirmGuestCancelOrder = async () => {
    if (!data || !cancelTargetOrder || cancelOrderBusy) return;
    setCancelOrderBusy(true);
    setCancelOrderError(null);
    try {
      const res = await apiRequest<{ order: Order }>(
        `/api/public/orders/${encodeURIComponent(cancelTargetOrder.id)}/cancel`,
        {
          method: 'POST',
          token: isSandboxPreview ? sandboxAuthToken : undefined,
          body: {
            slug: data.restaurant.slug,
            tableCode: isSandboxPreview ? 'preview' : (data.table.qrCodeToken ?? tableCode),
            tableAccessToken: data.tableSession.tableAccessToken,
            ...(isSandboxPreview && sandboxPreviewToken ? { previewToken: sandboxPreviewToken } : {}),
            ...(isSandboxPreview && sandboxLocationType ? { locationType: sandboxLocationType } : {}),
          },
        },
      );
      setData((prev) =>
        prev
          ? {
              ...prev,
              orders: prev.orders.map((o) => (o.id === res.order.id ? res.order : o)),
            }
          : prev,
      );
      setToastChip(`Order ${res.order.orderNumber} cancelled`);
      window.setTimeout(() => setToastChip(null), 3500);
      setCancelTargetOrder(null);
    } catch (err) {
      setCancelOrderError(
        err instanceof Error ? err.message : 'Unable to cancel this order.',
      );
    } finally {
      setCancelOrderBusy(false);
    }
  };

  const handleTableRequest = async (type: TableRequestType) => {
    if (!data || actionBusy) return;
    if (!data.tableSession.verified) {
      setFeedbackMsg('Verify your table PIN with the waiter first to unlock table service.');
      return;
    }
    if (type === 'request_bill' && tableGrandTotal <= 0) {
      setFeedbackMsg('Place an order before requesting the bill.');
      return;
    }
    setActionBusy(type);
    setFeedbackMsg(null);
    try {
      const res = await apiRequest<{ request: TableRequest }>(
        '/api/public/table-requests',
        {
          method: 'POST',
          token: isSandboxPreview ? sandboxAuthToken : undefined,
          body: {
            slug: data.restaurant.slug,
            tableCode: isSandboxPreview ? 'preview' : (data.table.qrCodeToken ?? tableCode),
            type,
            guestDeviceId,
            ...(isSandboxPreview && sandboxPreviewToken ? { previewToken: sandboxPreviewToken } : {}),
            ...(isSandboxPreview && sandboxLocationType ? { locationType: sandboxLocationType } : {}),
          },
        },
      );
      setData((prev) => {
        if (!prev) return prev;
        if (prev.openRequests.some((r) => r.id === res.request.id)) return prev;
        return { ...prev, openRequests: [res.request, ...prev.openRequests] };
      });
      if (isSandboxPreview) {
        onSandboxEvent?.('waiter_called');
      }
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
    return <GuestMenuSkeleton isDark={theme === 'dark'} />;
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 text-center">
          <h1 className="text-lg font-bold text-slate-950 mb-2">
            Table / Room QR Unavailable
          </h1>
          <p className="text-sm text-slate-600 mb-5">{error ?? 'Menu could not be loaded.'}</p>
          {isSandboxPreview ? (
            <button
              type="button"
              onClick={onExit}
              className="px-4 py-2.5 bg-slate-950 text-white text-sm font-medium rounded-lg cursor-pointer"
            >
              Back to Admin
            </button>
          ) : demoMode ? (
            <button
              type="button"
              onClick={onExit}
              className="px-4 py-2.5 bg-slate-950 text-white text-sm font-medium rounded-lg cursor-pointer"
            >
              Back to Portal
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                void loadMenu();
              }}
              className="px-4 py-2.5 bg-slate-950 text-white text-sm font-medium rounded-lg cursor-pointer"
            >
              Try Again
            </button>
          )}
        </div>
      </div>
    );
  }

  const locType = normalizeLocationType(data.table.locationType, data.table.number);
  const isRoom = locType === 'room';
  const isCounter = locType === 'counter';
  const locationText = isCounter
    ? data.table.number.trim().toUpperCase() === 'COUNTER'
      ? 'Counter / Takeaway'
      : `Counter ${data.table.number}`
    : `${isRoom ? t.roomLabel : t.tableLabel} ${data.table.number}`;
  const callStaffIdleLabel = isRoom ? t.callAttendant : t.callWaiter;
  const callStaffBusyLabel = isRoom ? t.attendantCalled : t.waiterCalled;
  const requestBillIdleLabel = isRoom ? t.requestRoomBill : t.requestBill;
  const requestBillBusyLabel = isRoom ? t.roomBillRequested : t.billRequested;
  const liveOrdersLabel = isRoom ? t.liveRoomOrders : t.liveOrders;
  const noOrdersLabel = isRoom ? t.noRoomOrdersYet : t.noOrdersYet;
  const cartHeadingLabel = isRoom ? t.yourRoomCart : t.yourCart;

  const byCategory =
    selectedCategoryId === 'all'
      ? data.menuItems
      : data.menuItems.filter((item) => item.categoryId === selectedCategoryId);
  const q = searchQuery.trim().toLowerCase();
  const visibleItems = !q
    ? byCategory
    : byCategory.filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          item.nameSi.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q),
      );

  const activeOrderCount = data.orders.filter(
    (o) => o.status !== 'served' && o.status !== 'cancelled',
  ).length;
  const tableGrandTotal = data.orders
    .filter((o) => o.status !== 'cancelled')
    .reduce((sum, o) => sum + o.subtotal, 0);

  const waiterRequested = data.openRequests.some((r) => r.type === 'call_waiter');
  const billRequested = data.openRequests.some((r) => r.type === 'request_bill');
  const heroPhotoUrl =
    data.restaurant.bannerUrl ||
    data.menuItems.find((m) => m.featured && m.imageUrl)?.imageUrl ||
    data.menuItems.find((m) => m.imageUrl)?.imageUrl;

  return (
    <div className={`${embeddedInSandbox ? 'min-h-full' : 'min-h-screen'} bg-white text-black`}>
      {/* Sliding Micro-Interaction Confirmation Chip */}
      <AnimatePresence>
        {toastChip && (
          <motion.div
            key={toastChip}
            role="status"
            initial={{ opacity: 0, y: -18, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -14, scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30 }}
            className="fixed top-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-black/90 text-white text-xs font-semibold ios-shadow-float flex items-center gap-2 pointer-events-none"
          >
            <Check className="w-3.5 h-3.5 text-[#34C759]" />
            <span>{toastChip}</span>
          </motion.div>
        )}
      </AnimatePresence>

      <div className={`${embeddedInSandbox ? 'min-h-full' : 'min-h-screen'} pb-32`}>
        {!embeddedInSandbox && (
          <LocalHubTopBanner
            restaurantName={data.restaurant.name}
            localLanConfig={data.restaurant.localLanConfig}
          />
        )}
        {/* Pinned Global FloatingTopBar with GradualBlur */}
        <FloatingTopBar
          left={
            !embeddedInSandbox && (demoMode || isSandboxPreview) ? (
              <button
                type="button"
                onClick={onExit}
                aria-label={isSandboxPreview ? 'Back to Admin' : 'Back to portal'}
                className="w-10 h-10 rounded-full bg-black/55 backdrop-blur-md text-white flex items-center justify-center hover:bg-black/75 transition-colors cursor-pointer ios-press"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            ) : undefined
          }
          right={
            <>
              <motion.button
                ref={desktopCartBtnRef}
                type="button"
                animate={cartBump ? { scale: [1, 1.18, 0.94, 1] } : { scale: 1 }}
                transition={{ duration: 0.32 }}
                onClick={() => setCartOpen(true)}
                className={`hidden sm:inline-flex h-9 px-3.5 rounded-full backdrop-blur-md text-xs font-semibold items-center gap-1.5 cursor-pointer ios-press tabular-nums ${
                  cartCount > 0
                    ? 'bg-[#007AFF] text-white ios-tactile-btn'
                    : 'bg-black/55 text-white'
                }`}
              >
                <ShoppingBag className="w-3.5 h-3.5" />
                <span>{cartCount > 0 ? cartCount : 'Cart'}</span>
                {cartCount > 0 && (
                  <>
                    <span>·</span>
                    <span>{formatLkr(cartSubtotal)}</span>
                  </>
                )}
              </motion.button>

              <button
                type="button"
                onClick={() => setServiceSheetOpen(true)}
                aria-label={isRoom ? 'Room Service & Bill' : 'Call Waiter & Request Bill'}
                className="hidden sm:inline-flex relative h-9 px-3 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-md text-white text-xs font-semibold items-center gap-1.5 cursor-pointer transition-colors ios-press"
              >
                <ServiceBellIcon className="w-4 h-4" />
                <span>{isRoom ? 'Attendant' : 'Waiter / Bill'}</span>
                {(waiterRequested || billRequested) && (
                  <span className="w-2 h-2 rounded-full bg-[#34C759]" />
                )}
              </button>

              <div
                role="group"
                aria-label="Language switcher"
                className="flex items-center p-0.5 bg-black/55 backdrop-blur-md rounded-full h-9"
              >
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`px-3 h-8 text-xs font-semibold rounded-full transition-colors cursor-pointer whitespace-nowrap ${
                    lang === 'en' ? 'bg-white text-black' : 'text-white/85 hover:text-white'
                  }`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => setLang('si')}
                  className={`px-3 h-8 text-xs font-semibold rounded-full transition-colors cursor-pointer whitespace-nowrap ${
                    lang === 'si' ? 'bg-white text-black' : 'text-white/85 hover:text-white'
                  }`}
                >
                  සිං
                </button>
              </div>

              <ThemeSwitch
                compact
                theme={theme}
                onToggle={onToggleTheme}
                className="!bg-black/55 hover:!bg-black/75 backdrop-blur-md !text-white"
              />

              <UniversalProfileMenu
                mode="guest"
                locationType={isRoom ? 'room' : 'table'}
                locationLabel={locationText}
                zoneLabel={data.table.label || (isRoom ? t.roomZoneLabel : t.diningZoneLabel)}
                tableNumber={data.table.number}
                verified={data.tableSession.verified}
                hasActiveSession={data.tableSession.hasActiveSession}
                pendingPin={data.tableSession.latestRequest?.status === 'pending'}
                pinCode={data.tableSession.code}
                isSandbox={isSandboxPreview}
                onGetPin={() => {
                  const scroller = embeddedInSandbox
                    ? document.querySelector('[data-sandbox-scroller="true"]')
                    : null;
                  if (scroller) {
                    scroller.scrollTo({ top: 0, behavior: 'smooth' });
                  } else {
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }
                }}
                onOpenShareCode={() => setTableCodeSheetOpen(true)}
                onOpenWaiterBill={() => setServiceSheetOpen(true)}
                onNavigatePrivacy={() => (onNavigate ? onNavigate('/privacy') : onExit())}
                theme={theme}
              />
            </>
          }
        />

        {/* Full-Bleed Uber Eats / Candour Hero Cover Banner */}
        <div className="relative h-[176px] sm:h-[220px] w-full bg-[#1C1C1E] overflow-hidden">
          {heroPhotoUrl ? (
            <img
              src={heroPhotoUrl}
              alt={data.restaurant.name}
              className="w-full h-full object-cover"
            />
          ) : (
            <div
              className="w-full h-full"
              style={{
                background: `linear-gradient(135deg, ${data.restaurant.logoColor}, #0F172A)`,
              }}
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/15 to-black/30 pointer-events-none" />
        </div>

        {/* Overlapping Circular Restaurant Logo + Centered Uber Eats Header */}
        <div className="max-w-3xl mx-auto px-4">
          <div className="flex flex-col items-center text-center -mt-9 relative z-10 mb-4">
            <div
              className="w-[72px] h-[72px] rounded-full border-[4px] border-white shadow-md flex items-center justify-center text-white text-xl font-extrabold tracking-tight"
              style={{ backgroundColor: data.restaurant.logoColor || '#007AFF' }}
            >
              {data.restaurant.logoInitials}
            </div>
            <h1 className="mt-2.5 text-[24px] sm:text-[28px] font-bold tracking-[-0.025em] leading-[1.15] text-black">
              {pickLocalizedText(data.restaurant.name, data.restaurant.nameSi, lang)}
            </h1>
            <p className="mt-1 text-[13px] text-[#545454] flex items-center justify-center flex-wrap gap-1.5">
              <span className="font-semibold text-black">{locationText}</span>
              <span>·</span>
              <span
                className={
                  data.restaurant.isOpen
                    ? 'text-[#0E8345] font-semibold'
                    : 'text-[#E11900] font-semibold'
                }
              >
                {data.restaurant.isOpen ? t.openStatus : t.closedStatus}
              </span>
              {data.restaurant.address && (
                <>
                  <span>·</span>
                  <span>{data.restaurant.address}</span>
                </>
              )}
            </p>
          </div>

          {/* Uber Eats 2-Column Info Strip */}
          <div className="mb-4 rounded-[14px] border border-[#E8E8E8] bg-white grid grid-cols-2 divide-x divide-[#E8E8E8] py-2.5 text-center">
            <div className="px-3">
              <div className="text-[13px] font-bold text-black inline-flex items-center gap-1">
                {isRoom ? (
                  <BedDouble className="w-3.5 h-3.5 text-[#0E8345]" />
                ) : (
                  <UtensilsCrossed className="w-3.5 h-3.5 text-[#0E8345]" />
                )}
                {locationText}
              </div>
              <div className="text-[11px] text-[#6B6B6B]">
                {isRoom ? t.roomZoneLabel : t.diningZoneLabel}
              </div>
            </div>
            <div className="px-3">
              <div className="text-[13px] font-bold text-black">5–15 min</div>
              <div className="text-[11px] text-[#6B6B6B]">Fresh to kitchen</div>
            </div>
          </div>
        </div>

        <main className="max-w-3xl mx-auto px-4">
        {isSandboxPreview && (!embeddedInSandbox || !data.restaurant.isOpen) && (
          <div className="mb-4 px-3.5 py-2 rounded-full bg-[#007AFF]/12 border border-[#007AFF]/25 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="px-2 py-0.5 rounded-full bg-[#007AFF] text-white text-[10px] font-bold uppercase tracking-wider shrink-0">
                Sandbox
              </span>
              <span className="text-xs font-medium text-black truncate">
                {!data.restaurant.isOpen
                  ? 'Store Closed to real guests · Preview active'
                  : 'Test mode · Hidden from real staff & sales'}
              </span>
            </div>
            {!embeddedInSandbox && (
              <button
                type="button"
                onClick={onExit}
                className="h-7 px-3 rounded-full bg-black text-white text-[11px] font-semibold cursor-pointer shrink-0"
              >
                Admin
              </button>
            )}
          </div>
        )}
        {!data.restaurant.isOpen && !isSandboxPreview && (
          <div className="mb-4 p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900 font-medium">
            {t.closedBanner}
          </div>
        )}

        {/* Waiter-Verified Table Session & One-Time Code Card */}
        {data.tableSession.verified ? (
          <button
            type="button"
            onClick={() => data.tableSession.code && setTableCodeSheetOpen(true)}
            aria-label="Open table code details"
            className="w-full mb-4 px-3.5 py-2.5 rounded-2xl bg-emerald-50 hover:bg-emerald-100/75 border border-emerald-200/90 flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer ios-press"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <Check className="w-4 h-4 stroke-[2.75]" />
              </div>
              <div className="min-w-0">
                <div className="text-[13px] sm:text-sm font-bold text-emerald-950 truncate">
                  {locationText} · Ready to Order
                </div>
                <div className="text-[11px] text-emerald-800/85 truncate">
                  Tap to share with {isRoom ? 'room' : 'table'}mates
                </div>
              </div>
            </div>
            {data.tableSession.code && (
              <div className="flex items-center gap-1 shrink-0">
                {data.tableSession.code.split('').map((digit, idx) => (
                  <span
                    key={idx}
                    className="w-7 h-8 rounded-lg bg-emerald-600 text-white text-[15px] font-extrabold flex items-center justify-center tabular-nums shadow-2xs"
                  >
                    {digit}
                  </span>
                ))}
              </div>
            )}
          </button>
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
          <div className="mb-4 p-3.5 rounded-2xl bg-[#007AFF]/8 border border-[#007AFF]/20 space-y-3">
            <div className="flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-full bg-[#007AFF] text-white flex items-center justify-center shrink-0">
                  <KeyRound className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[14px] font-bold text-black truncate">
                    Join {locationText}
                  </div>
                  <p className="text-[12px] text-[#3C3C43]/80 truncate">
                    Enter the 4-digit code from your {isRoom ? 'room' : 'table'}mate
                  </p>
                </div>
              </div>
              {data.tableSession.attemptsRemaining < 3 && (
                <span className="px-2.5 py-1 rounded-full bg-[#FF9500]/15 text-[#FF9500] text-[11px] font-bold shrink-0 tabular-nums">
                  {data.tableSession.attemptsRemaining}{' '}
                  {data.tableSession.attemptsRemaining === 1 ? 'try' : 'tries'} left
                </span>
              )}
            </div>
            <form
              onSubmit={handleVerifyCode}
              className={`flex items-center gap-2 ${verifyError ? 'tz-shake' : ''}`}
            >
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={4}
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.replace(/\D+/g, '').slice(0, 4))}
                placeholder="• • • •"
                aria-label="4-digit table code"
                className="flex-1 min-w-0 h-11 px-3 rounded-xl border border-[#007AFF]/25 bg-white text-[18px] font-extrabold tracking-[0.35em] text-center text-black placeholder:text-[#3C3C43]/30 placeholder:tracking-[0.25em] focus:outline-none focus:ring-2 focus:ring-[#007AFF] tabular-nums"
              />
              <button
                type="submit"
                disabled={verifyBusy || codeInput.length !== 4}
                className="h-11 px-5 rounded-full bg-[#007AFF] hover:bg-[#0066D6] disabled:bg-[#767680]/20 disabled:text-black/40 dark:disabled:text-white/40 text-white text-[13px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed shrink-0 ios-press"
              >
                {verifyBusy ? (
                  <>
                    <ButtonSpinner />
                    <span>Checking...</span>
                  </>
                ) : (
                  'Join Table'
                )}
              </button>
            </form>
            {verifyError && (
              <p className="text-xs font-semibold text-[#FF3B30]">{verifyError}</p>
            )}
          </div>
        ) : data.tableSession.latestRequest?.status === 'pending' ? (
          <div className="mb-5 p-4 rounded-[22px] bg-white ios-shadow-card border border-[#007AFF]/25 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center shrink-0">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-[15px] font-bold text-black">
                    Share this PIN with your waiter
                  </div>
                  <p className="text-[13px] text-[#3C3C43]/75 mt-0.5">
                    Tell your waiter these 4 digits to activate {locationText}.
                  </p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-[#FF9500]/15 text-[#FF9500] text-[11px] font-bold shrink-0">
                Waiting
              </span>
            </div>
            {data.tableSession.latestRequest.pinCode && (
              <div className="flex items-center justify-center gap-2.5 py-2">
                {data.tableSession.latestRequest.pinCode.split('').map((digit, i) => (
                  <span
                    key={i}
                    className="w-12 h-14 rounded-[14px] bg-[#F2F2F7] border border-[#C6C6C8]/60 flex items-center justify-center font-mono text-[26px] font-extrabold text-black tabular-nums"
                  >
                    {digit}
                  </span>
                ))}
              </div>
            )}
            {isSandboxPreview && (
              <div className="pt-1 flex justify-end">
                <button
                  type="button"
                  disabled={verifyBusy}
                  onClick={handleSkipSandboxPin}
                  className="h-8 px-3.5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[#3C3C43] text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  Skip PIN (Preview Only)
                </button>
              </div>
            )}
          </div>
        ) : data.tableSession.latestRequest?.status === 'denied' ? (
          <div className="mb-4 p-4 rounded-2xl bg-red-50 dark:bg-[#FF453A]/15 border border-red-200 dark:border-[#FF453A]/35 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <div className="w-9 h-9 rounded-lg bg-red-600 dark:bg-[#FF453A] text-white flex items-center justify-center shrink-0">
                <ShieldAlert className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-red-950 dark:text-white">
                  Request Denied · No Code, No Order
                </div>
                <p className="text-xs text-red-800 dark:text-[#FF9F9A] mt-0.5">
                  Staff did not see anyone at {locationText}. Only seated guests can unlock ordering.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={verifyBusy}
              onClick={handleAskToOrder}
              className="h-10 px-4 rounded-xl bg-slate-950 hover:bg-slate-800 dark:bg-white dark:hover:bg-white/90 text-white dark:text-black text-xs font-bold shrink-0 cursor-pointer disabled:opacity-60"
            >
              {verifyBusy ? 'Sending...' : 'Ask Again'}
            </button>
          </div>
        ) : (
          <div className="mb-5 p-4 rounded-[22px] bg-white ios-shadow-card flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <div className="w-10 h-10 rounded-full bg-black text-white flex items-center justify-center shrink-0">
                <KeyRound className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[15px] font-bold text-black">
                  Get your 4-digit PIN for {locationText}
                </div>
                <p className="text-[13px] text-[#3C3C43]/75 mt-0.5">
                  Browse freely · verify PIN when ordering.
                </p>
                {verifyError && (
                  <p className="text-xs font-semibold text-[#FF3B30] mt-1">{verifyError}</p>
                )}
              </div>
            </div>
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
              {isSandboxPreview && (
                <button
                  type="button"
                  disabled={verifyBusy}
                  onClick={handleSkipSandboxPin}
                  className="h-9 sm:h-10 px-4 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[#3C3C43] text-[12px] font-semibold cursor-pointer disabled:opacity-60"
                >
                  Skip PIN
                </button>
              )}
              <button
                type="button"
                disabled={verifyBusy}
                onClick={handleAskToOrder}
                className="h-10 px-5 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-[13px] font-semibold shrink-0 cursor-pointer disabled:opacity-60 ios-press ios-tactile-btn"
              >
                {verifyBusy ? 'Generating...' : isCounter ? 'Get Counter PIN' : isRoom ? 'Get Room PIN' : 'Get Table PIN'}
              </button>
            </div>
          </div>
        )}

        {feedbackMsg && (
          <div
            role="status"
            className="mb-5 px-4 py-3 rounded-[16px] bg-white ios-shadow-card border-[0.5px] border-[#C6C6C8]/60 text-[14px] text-black flex items-center justify-between gap-3"
          >
            <span className="font-medium">{feedbackMsg}</span>
            <button
              type="button"
              onClick={() => setFeedbackMsg(null)}
              aria-label="Dismiss notification"
              className="w-7 h-7 rounded-full bg-[#767680]/12 flex items-center justify-center text-[#3C3C43] hover:text-black cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

          {/* Desktop Tab Switcher */}
          <div className="hidden sm:flex items-center justify-center mb-5">
            <SegmentedTabs
              activeTab={activeTab}
              onSelect={selectTab}
              tabs={[
                { id: 'menu', label: t.browseMenu },
                {
                  id: 'orders',
                  label: liveOrdersLabel,
                  count: activeOrderCount > 0 ? activeOrderCount : data.orders.length,
                  hideZero: true,
                },
                { id: 'service', label: isCounter ? 'Counter Hub' : isRoom ? 'Room Hub' : 'Table Hub' },
              ]}
            />
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            >
        {activeTab === 'menu' ? (
          <>
            {/* PickMe Foods Sticky Category Dropdown Pill + Compact Search */}
            <div className="mb-5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <button
                type="button"
                onClick={() => setCategorySheetOpen(true)}
                className="h-11 px-4 rounded-full bg-[#2C2C2E] hover:bg-black text-white text-[13px] font-bold tracking-wide uppercase inline-flex items-center justify-between gap-3 cursor-pointer ios-press shrink-0 sm:min-w-[210px]"
              >
                <span className="inline-flex items-center gap-2 truncate">
                  <UtensilsCrossed className="w-4 h-4 text-white/80 shrink-0" />
                  <span className="truncate">
                    {selectedCategoryId === 'all'
                      ? t.allCategories
                      : pickLocalizedText(
                          data.categories.find((c) => c.id === selectedCategoryId)?.name ?? t.allCategories,
                          data.categories.find((c) => c.id === selectedCategoryId)?.nameSi ?? t.allCategories,
                          lang,
                        )}
                  </span>
                </span>
                <ChevronDown className="w-4 h-4 text-white/80 shrink-0" />
              </button>

              <div className="flex items-center gap-2 flex-1">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[#3C3C43]/60 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search dishes, coffee, desserts..."
                    aria-label="Search menu"
                    className="w-full h-11 pl-10 pr-10 rounded-full bg-[#767680]/12 text-[16px] text-black placeholder:text-[#3C3C43]/55 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="w-6 h-6 rounded-full bg-[#3C3C43]/25 text-white flex items-center justify-center absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setAiChatOpen(true)}
                  aria-label="Ask AI Menu Assistant"
                  className="h-11 px-4 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-[13px] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer ios-press ios-tactile-btn"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Ask AI</span>
                </button>
              </div>
            </div>

            {/* Uber Eats "Featured / Most Liked" Horizontal Swipeable Row */}
            {!searchQuery &&
              selectedCategoryId === 'all' &&
              data.menuItems.some((m) => m.featured && !m.soldOut) && (
                <section className="mb-6">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="text-[20px] font-bold tracking-[-0.02em] text-black">
                      Featured Items
                    </h2>
                    <span className="text-xs font-medium text-[#3C3C43]/65">
                      Most liked at {locationText}
                    </span>
                  </div>
                  <div className="flex gap-3.5 overflow-x-auto pb-2 -mx-4 px-4 sm:mx-0 sm:px-0">
                    {data.menuItems
                      .filter((m) => m.featured && !m.soldOut)
                      .map((item, idx) => {
                        const displayTitle = pickLocalizedText(item.name, item.nameSi, lang);
                        return (
                          <article
                            key={item.id}
                            onClick={() => openItemModal(item)}
                            className="w-[172px] sm:w-[196px] shrink-0 bg-white rounded-[20px] ios-shadow-card overflow-hidden cursor-pointer ios-press flex flex-col"
                          >
                            <div className="aspect-[4/3] bg-[#F2F2F7] relative overflow-hidden">
                              <DishVisual
                                imageUrl={item.imageUrl}
                                visualKey={item.visualKey}
                                name={displayTitle}
                              />
                              <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-[#2E7D32] text-white text-[10px] font-bold shadow-xs">
                                #{idx + 1} most liked
                              </span>
                              <button
                                type="button"
                                disabled={!data.restaurant.isOpen}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openItemModal(item);
                                }}
                                aria-label={`${t.add} ${displayTitle}`}
                                className="absolute bottom-2 right-2 w-8 h-8 rounded-full bg-white text-black shadow-md flex items-center justify-center hover:bg-black hover:text-white transition-colors cursor-pointer"
                              >
                                <Plus className="w-4 h-4" />
                              </button>
                            </div>
                            <div className="p-3">
                              <div className="text-[14px] font-bold text-black leading-snug line-clamp-2">
                                {displayTitle}
                              </div>
                              <div className="mt-1 flex items-center gap-1.5 text-[12px] text-[#3C3C43]/75 tabular-nums">
                                <span className="font-semibold text-black">
                                  {formatLkr(item.price)}
                                </span>
                                <span>·</span>
                                <span>{item.prepMinutes} {t.prepTime}</span>
                              </div>
                            </div>
                          </article>
                        );
                      })}
                  </div>
                </section>
              )}

            {/* Intentional Search Empty State */}
            {visibleItems.length === 0 ? (
              <div className="bg-white rounded-[22px] ios-shadow-card p-10 text-center max-w-md mx-auto my-6">
                <div className="w-12 h-12 rounded-2xl bg-[#767680]/10 text-[#3C3C43]/60 flex items-center justify-center mx-auto mb-3">
                  <Search className="w-6 h-6" />
                </div>
                <h3 className="text-[18px] font-bold tracking-[-0.02em] text-black">
                  Oops, nothing found
                </h3>
                <p className="text-[14px] text-[#3C3C43]/70 mt-1 mb-5">
                  No menu items matched &ldquo;{searchQuery}&rdquo;. Try another keyword or browse all items.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedCategoryId('all');
                  }}
                  className="h-10 px-5 rounded-full bg-[#007AFF] text-white text-xs font-semibold cursor-pointer ios-press ios-tactile-btn"
                >
                  Show All Items
                </button>
              </div>
            ) : (
              /* Pure White Uber Eats & PickMe Foods Vertical Category List */
              <div>
                {data.categories
                  .filter(
                    (cat) =>
                      selectedCategoryId === 'all' || cat.id === selectedCategoryId,
                  )
                  .map((cat, catIdx) => {
                    const catItems = visibleItems.filter((i) => i.categoryId === cat.id);
                    if (catItems.length === 0) return null;
                    return (
                      <section key={cat.id}>
                        {catIdx > 0 && (
                          <div className="h-2 bg-[#F3F4F6] -mx-4 my-2" />
                        )}
                        <h2 className="text-[19px] font-bold tracking-[-0.02em] text-black pt-4 pb-1">
                          {pickLocalizedText(cat.name, cat.nameSi, lang)}
                        </h2>
                        <div className="divide-y divide-[#EFEFEF]">
                          {catItems.map((item) => {
                            const displayTitle = pickLocalizedText(item.name, item.nameSi, lang);
                            const displayDesc = pickLocalizedText(
                              item.description,
                              item.descriptionSi,
                              lang,
                            );
                            const hasTags = item.dietaryTags && item.dietaryTags.length > 0;
                            return (
                              <article
                                key={item.id}
                                onClick={() => openItemModal(item)}
                                className={`py-4 flex items-center justify-between gap-4 transition-colors ${
                                  item.soldOut
                                    ? 'opacity-55 cursor-not-allowed'
                                    : 'cursor-pointer active:bg-[#F7F7F7]'
                                }`}
                              >
                                <div className="min-w-0 flex-1 space-y-1">
                                  <h3 className="text-[16px] font-semibold tracking-[-0.01em] text-black leading-[1.3]">
                                    {displayTitle}
                                  </h3>
                                  <div className="flex items-center flex-wrap gap-1.5 text-[14px]">
                                    <span className="font-medium text-black tabular-nums">
                                      {formatLkr(item.price)}
                                    </span>
                                    <span className="text-[#8E8E93] text-xs">·</span>
                                    <span className="text-[12px] text-[#6B6B6B] tabular-nums">
                                      {item.prepMinutes} {t.prepTime}
                                    </span>
                                    {hasTags && (
                                      <span className="px-2 py-0.5 rounded-full bg-[#0E8345]/10 text-[#0E8345] text-[11px] font-semibold">
                                        {item.dietaryTags![0]}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[13px] text-[#6B6B6B] leading-[1.4] line-clamp-2">
                                    {displayDesc}
                                  </p>
                                </div>

                                <div className="relative w-[112px] h-[112px] rounded-[14px] bg-[#F5F5F7] overflow-hidden shrink-0">
                                  <DishVisual
                                    imageUrl={item.imageUrl}
                                    visualKey={item.visualKey}
                                    name={displayTitle}
                                  />
                                  {item.soldOut ? (
                                    <div className="absolute inset-0 bg-black/55 flex items-center justify-center">
                                      <span className="px-2.5 py-0.5 rounded-full bg-white text-black text-[11px] font-bold">
                                        {t.soldOut}
                                      </span>
                                    </div>
                                  ) : (
                                    <>
                                      {typeof item.stockCount === 'number' &&
                                        item.stockCount > 0 &&
                                        item.stockCount <= (item.lowStockThreshold ?? 5) && (
                                          <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded-full bg-[#FF9500] text-white text-[10px] font-bold shadow-xs">
                                            Only {item.stockCount} left
                                          </span>
                                        )}
                                      <button
                                        type="button"
                                        disabled={!data.restaurant.isOpen}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          openItemModal(item);
                                        }}
                                        aria-label={`${t.add} ${displayTitle}`}
                                        className="absolute bottom-2 right-2 w-9 h-9 rounded-full bg-white text-black shadow-[0_2px_8px_rgba(0,0,0,0.18)] flex items-center justify-center hover:bg-black hover:text-white transition-colors cursor-pointer ios-press"
                                      >
                                        <Plus className="w-5 h-5" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })}
              </div>
            )}
          </>
        ) : activeTab === 'service' ? (
          /* Candour-Style Table Hub Tab (Call Waiter, Bill, Wi-Fi, Anonymous Feedback) */
          <section className="max-w-xl mx-auto space-y-4">
            <div className="bg-white rounded-[22px] ios-shadow-card overflow-hidden divide-y divide-[#C6C6C8]/50">
              <button
                type="button"
                disabled={actionBusy !== null || !data.tableSession.verified}
                onClick={() => handleTableRequest('call_waiter')}
                className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-[#F2F2F7]/60 transition-colors cursor-pointer ios-press disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-[#FF9500]/15 text-[#FF9500] flex items-center justify-center shrink-0">
                    <Bell className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-[16px] font-semibold text-black">
                      {waiterRequested ? callStaffBusyLabel : callStaffIdleLabel}
                    </div>
                    <div className="text-[13px] text-[#3C3C43]/70">
                      {data.tableSession.verified
                        ? `Notify your floor waiter to come to ${locationText}`
                        : 'Verify your table PIN first to call staff'}
                    </div>
                  </div>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-semibold shrink-0 ${
                    !data.tableSession.verified
                      ? 'bg-[#767680]/12 text-[#3C3C43]/70'
                      : waiterRequested
                        ? 'bg-[#FF9500]/15 text-[#FF9500]'
                        : 'bg-[#767680]/12 text-[#3C3C43]'
                  }`}
                >
                  {!data.tableSession.verified ? 'PIN Required' : waiterRequested ? 'Sent' : 'Notify'}
                </span>
              </button>

              <button
                type="button"
                disabled={actionBusy !== null || !data.tableSession.verified || tableGrandTotal <= 0}
                onClick={() => handleTableRequest('request_bill')}
                className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-[#F2F2F7]/60 transition-colors cursor-pointer ios-press disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-[#007AFF]/15 text-[#007AFF] flex items-center justify-center shrink-0">
                    <Receipt className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-[16px] font-semibold text-black">
                      {billRequested ? requestBillBusyLabel : requestBillIdleLabel}
                    </div>
                    <div className="text-[13px] text-[#3C3C43]/70">
                      {!data.tableSession.verified
                        ? 'Verify your table PIN & place an order first'
                        : tableGrandTotal > 0
                          ? `Current table bill: ${formatLkr(tableGrandTotal)}`
                          : 'Place an order first to request your bill'}
                    </div>
                  </div>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-semibold shrink-0 ${
                    !data.tableSession.verified || tableGrandTotal <= 0
                      ? 'bg-[#767680]/12 text-[#3C3C43]/70'
                      : billRequested
                        ? 'bg-[#007AFF]/15 text-[#007AFF]'
                        : 'bg-[#767680]/12 text-[#3C3C43]'
                  }`}
                >
                  {!data.tableSession.verified
                    ? 'PIN Required'
                    : tableGrandTotal <= 0
                      ? 'No Orders'
                      : billRequested
                        ? 'Requested'
                        : 'Request'}
                </span>
              </button>

              <a
                href={
                  data.restaurant.googleReviewUrl?.trim() ||
                  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                    `${data.restaurant.name} ${data.restaurant.address}`,
                  )}`
                }
                target="_blank"
                rel="noopener noreferrer"
                className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-[#F2F2F7]/60 transition-colors cursor-pointer ios-press"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-[#FF9500]/15 text-[#FF9500] flex items-center justify-center shrink-0">
                    <Star className="w-5 h-5 fill-current" />
                  </div>
                  <div>
                    <div className="text-[16px] font-semibold text-black">
                      Leave a Google Review
                    </div>
                    <div className="text-[13px] text-[#3C3C43]/70">
                      Loved your meal? Rate us on Google Maps
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#3C3C43]/50 shrink-0" />
              </a>

              {data.restaurant.wifiSsid?.trim() && (
                <button
                  type="button"
                  onClick={handleCopyWifi}
                  className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-[#F2F2F7]/60 transition-colors cursor-pointer ios-press"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-[#34C759]/15 text-[#34C759] flex items-center justify-center shrink-0">
                      <Wifi className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[16px] font-semibold text-black">
                        Connect to Wi-Fi
                      </div>
                      <div className="text-[13px] text-[#3C3C43]/70 truncate">
                        {data.restaurant.wifiSsid}
                        {data.restaurant.wifiPassword ? ` · Tap to copy password` : ''}
                      </div>
                    </div>
                  </div>
                  <Copy className="w-4 h-4 text-[#3C3C43]/60 shrink-0" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setFeedbackSheetOpen(true)}
                className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-[#F2F2F7]/60 transition-colors cursor-pointer ios-press"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-[#AF52DE]/15 text-[#AF52DE] flex items-center justify-center shrink-0">
                    <MessageSquare className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-[16px] font-semibold text-black">
                      Suggestion Box
                    </div>
                    <div className="text-[13px] text-[#3C3C43]/70">
                      Send honest, anonymous feedback to the café team
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#3C3C43]/50 shrink-0" />
              </button>

              {data.restaurant.gamesEnabled !== false && (
                <button
                  type="button"
                  onClick={() => setGamesSheetOpen(true)}
                  className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-[#F2F2F7]/60 transition-colors cursor-pointer ios-press"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center shrink-0">
                      <Gamepad2 className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-[16px] font-semibold text-black">
                        Table Games &amp; Scoreboard
                      </div>
                      <div className="text-[13px] text-[#3C3C43]/70">
                        Play Tic-Tac-Toe, Memory Match &amp; Quick Reflex while you wait
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#3C3C43]/50 shrink-0" />
                </button>
              )}
            </div>

            {push.supported && (
              <div className="space-y-1.5">
                <div className="px-4 text-[13px] font-medium uppercase tracking-wide text-[#3C3C43]/65">
                  Settings
                </div>
                <div className="bg-white rounded-[22px] ios-shadow-card px-5 py-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center shrink-0">
                      <Bell className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[16px] font-semibold text-black">
                        Order &amp; Table Alerts
                      </div>
                      <div className="text-[13px] text-[#3C3C43]/70">
                        {push.permission === 'denied'
                          ? 'Blocked in browser settings'
                          : push.subscribed
                            ? 'Live kitchen & waiter push notifications on'
                            : 'Get notified when dishes are ready or updated'}
                      </div>
                    </div>
                  </div>
                  <IosSwitch
                    checked={push.subscribed}
                    disabled={push.busy || push.permission === 'denied'}
                    ariaLabel="Toggle order push notifications"
                    onToggle={() => {
                      if (push.subscribed) {
                        void push.disablePush();
                      } else {
                        void push.enablePush();
                      }
                    }}
                  />
                </div>
                <div className="bg-white rounded-[22px] ios-shadow-card px-5 py-4 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-[16px] font-semibold text-black">
                      Appearance
                    </div>
                    <div className="text-[13px] text-[#3C3C43]/70">
                      Switch between Light and Dark theme
                    </div>
                  </div>
                  <ThemeSwitch theme={theme} onToggle={onToggleTheme} />
                </div>
              </div>
            )}
          </section>
        ) : (
          /* Live Table Orders Status View */
          <section className="space-y-4">
            {data.orders.length === 0 ? (
              <div className="bg-white rounded-[22px] ios-shadow-card p-10 text-center max-w-md mx-auto">
                <div className="w-12 h-12 rounded-2xl bg-[#007AFF]/10 text-[#007AFF] flex items-center justify-center mx-auto mb-3">
                  <UtensilsCrossed className="w-6 h-6" />
                </div>
                <h3 className="text-[18px] font-bold tracking-[-0.02em] text-black mb-1">
                  No active orders yet
                </h3>
                <p className="text-[14px] text-[#3C3C43]/70 mb-5">{noOrdersLabel}</p>
                <button
                  type="button"
                  onClick={() => setActiveTab('menu')}
                  className="h-11 px-6 rounded-full bg-[#007AFF] text-white text-sm font-semibold cursor-pointer ios-press ios-tactile-btn"
                >
                  {t.browseMenu}
                </button>
              </div>
            ) : (
              <>
                {/* Customer Running Grand Total Card */}
                {(() => {
                  const guestBill = calculateFinalBill({
                    foodSubtotal: tableGrandTotal,
                    isRoom,
                    roomRateLkr: data.table.roomRateLkr,
                    roomRateUnit: data.table.roomRateUnit,
                    nights: 1,
                    serviceChargePercent: data.restaurant.billingConfig?.serviceChargePercent ?? 0,
                    vatPercent: data.restaurant.billingConfig?.vatPercent ?? 0,
                    applyServiceChargeToRooms:
                      data.restaurant.billingConfig?.applyServiceChargeToRooms !== false,
                  });
                  const hasExtras =
                    guestBill.roomCharge > 0 || guestBill.serviceCharge > 0 || guestBill.vat > 0;
                  return (
                    <>
                      {(payhereBanner === 'cancelled' || payhereBanner === 'interrupted') && (
                        <div className="rounded-2xl bg-amber-500/12 border border-amber-500/30 p-3.5 flex items-center justify-between gap-3 text-xs text-black dark:text-amber-100">
                          <span>
                            {payhereBanner === 'cancelled' ? (
                              <>
                                <strong>Payment Cancelled:</strong> No charge was made, and your
                                bill is still open. Retry <strong>Pay Online</strong> or tap{' '}
                                <strong>Request Bill</strong>.
                              </>
                            ) : (
                              <>
                                <strong>Payment Not Completed:</strong> Your checkout was
                                interrupted. No charge was taken here, and your bill is still open.
                                You can retry <strong>Pay Online</strong> or ask the waiter.
                              </>
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              try {
                                window.sessionStorage.removeItem(payherePendingKey);
                              } catch {
                                // ignore storage errors
                              }
                              setPayhereBanner(null);
                            }}
                            aria-label="Dismiss payment notice"
                            className="w-7 h-7 rounded-full bg-black/8 dark:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                      {payhereBanner === 'paid' && (
                        <div className="rounded-2xl bg-[#34C759]/15 border border-[#34C759]/35 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-black">
                          <div>
                            <div className="font-bold text-[#15803D]">
                              Returned from PayHere Sandbox
                            </div>
                            <p className="text-[#3C3C43]/80 mt-0.5">
                              {data.tableSession?.hasActiveSession && isLocalhostBrowser()
                                ? 'Since localhost cannot receive PayHere cloud IPN webhooks, tap Complete Settlement to close this sandbox table session.'
                                : 'Thank you! Your payment has been recorded.'}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {data.tableSession?.hasActiveSession && isLocalhostBrowser() && (
                              <button
                                type="button"
                                disabled={payhereCompleting}
                                onClick={async () => {
                                  if (!data?.table) return;
                                  setPayhereCompleting(true);
                                  try {
                                    await apiRequest('/api/public/payhere/sandbox-complete', {
                                      method: 'POST',
                                      body: {
                                        slug: data.restaurant.slug,
                                        tableToken: data.table.qrCodeToken ?? tableCode,
                                        guestDeviceId,
                                      },
                                    });
                                    setPayhereBanner(null);
                                    const activeOrds = data.orders.filter((o) => o.status !== 'cancelled');
                                    setSettledReceipt({
                                      restaurantName: data.restaurant.name,
                                      address: data.restaurant.address,
                                      locationLabel: locationText,
                                      bill: guestBill,
                                      items: activeOrds.flatMap((o) =>
                                        o.items.map((it) => ({
                                          name: it.name,
                                          quantity: it.quantity,
                                          lineTotal: it.lineTotal,
                                        })),
                                      ),
                                      settledAt: new Date().toISOString(),
                                    });
                                    setPostPaymentStage('thank_you');
                                    void loadMenu();
                                  } catch (err) {
                                    setError(
                                      "We couldn't confirm this settlement yet. Please show your screen to the waiter so they can mark it paid.",
                                    );
                                  } finally {
                                    setPayhereCompleting(false);
                                  }
                                }}
                                className="h-9 px-4 rounded-full bg-[#34C759] hover:bg-[#2EB850] text-black text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                              >
                                {payhereCompleting ? (
                                  <>
                                    <ButtonSpinner />
                                    <span>Settling...</span>
                                  </>
                                ) : (
                                  'Complete Settlement'
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setPayhereBanner(null)}
                              aria-label="Dismiss payment notice"
                              className="w-7 h-7 rounded-full bg-black/8 flex items-center justify-center shrink-0 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                      <div className="rounded-[20px] bg-black text-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3.5 sm:gap-4 ios-shadow-card">
                      <div>
                        <div className="text-xs font-semibold uppercase tracking-wider text-white/65">
                          {locationText} Final Bill
                        </div>
                        <div className="text-[13px] text-white/80 mt-0.5 tabular-nums">
                          {data.orders.filter((o) => o.status !== 'cancelled').length}{' '}
                          {data.orders.filter((o) => o.status !== 'cancelled').length === 1
                            ? 'order'
                            : 'orders'}{' '}
                          sent to kitchen
                        </div>
                        {hasExtras && (
                          <div className="text-[11px] text-white/65 mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5 tabular-nums">
                            <span>Food {formatLkr(guestBill.foodSubtotal)}</span>
                            {guestBill.roomCharge > 0 && (
                              <span>· Room {formatLkr(guestBill.roomCharge)}</span>
                            )}
                            {guestBill.serviceCharge > 0 && (
                              <span>
                                · Service ({guestBill.serviceChargePercent}%){' '}
                                {formatLkr(guestBill.serviceCharge)}
                              </span>
                            )}
                            {guestBill.vat > 0 && (
                              <span>
                                · VAT ({guestBill.vatPercent}%) {formatLkr(guestBill.vat)}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center justify-between sm:justify-end gap-3 pt-3 border-t border-white/15 sm:border-0 sm:pt-0">
                        <div className="text-[24px] sm:text-[26px] font-bold tracking-tight tabular-nums leading-none">
                          {formatLkr(guestBill.grandTotal)}
                        </div>
                        <button
                          type="button"
                          onClick={() => setBillOptionsOpen(true)}
                          className={`h-10 px-4 rounded-full text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0 ios-press ${
                            billRequested
                              ? 'bg-[#34C759] text-black'
                              : 'bg-[#0A84FF] hover:bg-[#3399FF] text-white'
                          }`}
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          <span>{billRequested ? 'Bill Requested ✓' : 'Bill'}</span>
                        </button>
                      </div>
                    </div>

                    <BillOptionsSheet
                      open={billOptionsOpen}
                      onClose={() => setBillOptionsOpen(false)}
                      locationLabel={locationText}
                      bill={guestBill}
                      canPayOnline={Boolean(
                        isLocalhostBrowser() &&
                          data.restaurant.onlinePaymentConfig?.enabled &&
                          guestBill.grandTotal > 0,
                      )}
                      payOnlineBusy={payhereCompleting}
                      onPayOnline={async () => {
                        if (!data?.table || payhereCompleting) return;
                        setPayhereCompleting(true);
                        try {
                          const res = await apiRequest<{
                            actionUrl: string;
                            fields: Record<string, string>;
                          }>('/api/public/payhere/checkout', {
                            method: 'POST',
                            body: {
                              slug: data.restaurant.slug,
                              tableToken: data.table.qrCodeToken ?? tableCode,
                              guestDeviceId,
                            },
                          });
                          const form = document.createElement('form');
                          form.method = 'POST';
                          form.action = res.actionUrl;
                          for (const [k, v] of Object.entries(res.fields)) {
                            const input = document.createElement('input');
                            input.type = 'hidden';
                            input.name = k;
                            input.value = v;
                            form.appendChild(input);
                          }
                          try {
                            window.sessionStorage.setItem(payherePendingKey, String(Date.now()));
                          } catch {
                            // ignore storage errors
                          }
                          document.body.appendChild(form);
                          form.submit();
                        } catch (err) {
                          try {
                            window.sessionStorage.removeItem(payherePendingKey);
                          } catch {
                            // ignore storage errors
                          }
                          setError(
                            "We couldn't open checkout right now. No payment was taken. Please try again or tap Request Bill.",
                          );
                          setPayhereCompleting(false);
                        }
                      }}
                      billRequested={billRequested}
                      requestBillBusy={actionBusy === 'request_bill'}
                      onRequestBill={() => void handleTableRequest('request_bill')}
                      onDownloadBill={() => {
                        const activeOrds = data.orders.filter((o) => o.status !== 'cancelled');
                        downloadGuestBillHtml({
                          restaurantName: data.restaurant.name,
                          address: data.restaurant.address,
                          locationLabel: locationText,
                          bill: guestBill,
                          items: activeOrds.flatMap((o) =>
                            o.items.map((it) => ({
                              name: it.name,
                              quantity: it.quantity,
                              lineTotal: it.lineTotal,
                            })),
                          ),
                          settledAt: new Date().toISOString(),
                        });
                      }}
                    />
                    </>
                  );
                })()}

                <div className="grid md:grid-cols-2 gap-4">
                  {data.orders.map((order) => {
                  if (order.status === 'cancelled') {
                    const isGuestCancelled =
                      order.cancelledByRole === 'guest' ||
                      order.cancelReason === 'Cancelled by guest before preparation';
                    const isAdminCancelled =
                      !isGuestCancelled &&
                      (order.cancelledByRole === 'restaurant_owner' ||
                        order.cancelledByRole === 'waiter' ||
                        /^guest request$/i.test(order.cancelReason ?? ''));
                    return (
                      <div
                        key={order.id}
                        className={`bg-white border-2 ${
                          isGuestCancelled || isAdminCancelled
                            ? 'border-slate-200'
                            : 'border-[#FF3B30]/40'
                        } rounded-xl p-5 space-y-3`}
                      >
                        <div className="flex items-center justify-between gap-3">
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
                              isGuestCancelled || isAdminCancelled
                                ? 'bg-slate-100 text-slate-700'
                                : 'bg-[#FF3B30]/12 text-[#FF3B30]'
                            }`}
                          >
                            {isGuestCancelled
                              ? 'Cancelled by You'
                              : isAdminCancelled
                                ? 'Order Cancelled'
                                : 'Rejected by Kitchen'}
                          </span>
                        </div>

                        {!isGuestCancelled && !isAdminCancelled ? (
                          <>
                            <div className="p-3 rounded-xl bg-[#FF3B30]/8 border border-[#FF3B30]/20 text-[13px] text-[#B42318] font-medium">
                              {order.cancelReason
                                ? `Reason: ${order.cancelReason}`
                                : 'The kitchen could not prepare this order right now.'}
                            </div>

                            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-[#007AFF]/8 border border-[#007AFF]/20 text-[12px] text-[#0051A8] font-medium">
                              <Bell className="w-4 h-4 text-[#007AFF] shrink-0 mt-0.5" />
                              <span>
                                A {isRoom ? 'room attendant' : 'waiter'} has been alerted and is heading to {locationText} to help you choose another option.
                              </span>
                            </div>
                          </>
                        ) : (
                          <div className="p-3 rounded-xl bg-[#F2F2F7] text-[12px] text-slate-600 font-medium">
                            {isGuestCancelled
                              ? 'Cancelled before kitchen preparation. No charges applied.'
                              : order.cancelReason
                                ? `Cancelled (${order.cancelReason}). No charges applied.`
                                : 'Order cancelled by the restaurant. No charges applied.'}
                          </div>
                        )}

                        <div className="border-t border-slate-100 pt-2.5 space-y-1 text-xs text-slate-500">
                          {order.items.map((oi) => (
                            <div key={oi.id} className="line-through">
                              {oi.quantity}× {oi.name}
                            </div>
                          ))}
                        </div>

                        <button
                          type="button"
                          onClick={() => setActiveTab('menu')}
                          className="w-full h-11 rounded-[12px] bg-[#007AFF] hover:bg-[#0066D6] text-white text-[14px] font-semibold cursor-pointer ios-press"
                        >
                          Choose Something Else
                        </button>
                      </div>
                    );
                  }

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

                        {order.status === 'received' && (
                          <div className="pt-2">
                            <button
                              type="button"
                              onClick={() => {
                                setCancelOrderError(null);
                                setCancelTargetOrder(order);
                              }}
                              className="w-full h-10 rounded-xl bg-[#FF3B30]/10 hover:bg-[#FF3B30]/18 text-[#FF3B30] text-xs font-semibold transition-colors cursor-pointer ios-press"
                            >
                              Cancel Order
                            </button>
                          </div>
                        )}

                        {order.status === 'preparing' && (
                          <div className="pt-2 flex items-center justify-between gap-2 text-[11px] text-amber-800 bg-amber-50 border border-amber-200/70 rounded-xl px-3 py-2">
                            <span>
                              <strong>Cancel?</strong> Kitchen is preparing this order.
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleTableRequest('call_waiter')}
                              className="font-bold text-[#007AFF] hover:underline shrink-0 cursor-pointer"
                            >
                              Call Waiter
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              </>
            )}
          </section>
        )}
            </motion.div>
          </AnimatePresence>
      </main>
      </div>

      {/* Reusable Mobile Floating Liquid Glass Bottom Bar + Detached Service Bell & Cart */}
      <MobileBottomBar
        ariaLabel="Guest navigation"
        layoutId="guest-nav-pill"
        activeId={activeTab}
        onSelect={selectTab}
        items={[
          { id: 'menu', label: t.browseMenu, icon: <UtensilsCrossed className="w-4 h-4" /> },
          {
            id: 'orders',
            label: 'Orders',
            icon: <Receipt className="w-4 h-4" />,
            badge: activeOrderCount,
          },
          { id: 'service', label: 'Hub', icon: <LayoutGrid className="w-4 h-4" /> },
        ]}
        trailingActions={
          <>
            <button
              type="button"
              onClick={() => setServiceSheetOpen(true)}
              aria-label={isRoom ? 'Room Service & Bill' : 'Call Waiter & Request Bill'}
              className={`pointer-events-auto relative w-[52px] h-[52px] rounded-full flex items-center justify-center cursor-pointer ios-press transition-colors shrink-0 ${
                waiterRequested || billRequested
                  ? 'bg-[#FF9500] text-white ios-shadow-card'
                  : 'ios-glass-pill text-black'
              }`}
            >
              <ServiceBellIcon className="w-[22px] h-[22px]" />
              {(waiterRequested || billRequested) && (
                <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#34C759] border-2 border-white" />
              )}
            </button>

            <motion.button
              ref={mobileCartBtnRef}
              type="button"
              animate={cartBump ? { scale: [1, 1.24, 0.92, 1] } : { scale: 1 }}
              transition={{ duration: 0.34 }}
              onClick={() => setCartOpen(true)}
              aria-label="Open cart"
              className={`pointer-events-auto relative w-[52px] h-[52px] rounded-full flex items-center justify-center cursor-pointer ios-press transition-colors ${
                cartCount > 0
                  ? 'bg-[#007AFF] text-white ios-tactile-btn'
                  : 'ios-glass-pill text-black'
              }`}
            >
              <ShoppingBag className="w-5 h-5" />
              {cartCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1.5 rounded-full bg-[#FF3B30] text-white text-[11px] font-bold flex items-center justify-center tabular-nums shadow-sm">
                  {cartCount}
                </span>
              )}
            </motion.button>
          </>
        }
      />

      {/* Item Customization Modal (iOS Grab-to-Close Sheet) */}
      <IosSheet
        open={Boolean(customizingItem)}
        onClose={() => setCustomizingItem(null)}
        ariaLabel={
          customizingItem
            ? pickLocalizedText(customizingItem.name, customizingItem.nameSi, lang)
            : 'Customize item'
        }
        overlayGrabber
      >
        {customizingItem && (
          <>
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

                {/* Optional Meal-Kit Glanceable Pills & Key Ingredients */}
                <div className="flex flex-wrap items-center gap-1.5 mt-3">
                  <span className="px-2.5 py-1 rounded-full bg-[#F2F2F7] text-[#3C3C43] text-[12px] font-semibold inline-flex items-center gap-1 tabular-nums">
                    <Clock className="w-3.5 h-3.5 text-[#007AFF]" />
                    {customizingItem.prepMinutes} {t.prepTime}
                  </span>
                  {customizingItem.dietaryTags?.map((tag) => (
                    <span
                      key={tag}
                      className="px-2.5 py-1 rounded-full bg-[#34C759]/12 text-[#248A3D] text-[12px] font-semibold"
                    >
                      {tag}
                    </span>
                  ))}
                </div>

                {customizingItem.ingredients && customizingItem.ingredients.length > 0 && (
                  <div className="mt-3.5 pt-3 border-t border-[#EFEFEF]">
                    <div className="text-[12px] font-semibold text-[#6B6B6B] mb-2">
                      Ingredients
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {customizingItem.ingredients.map((ing) => (
                        <span
                          key={ing}
                          className="px-3 py-1 rounded-full bg-[#F4F4F6] text-[#1C1C1E] text-[12px] font-medium"
                        >
                          {ing}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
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

            <div className="p-4 border-t-[0.5px] border-[#E5E5EA] bg-white safe-bottom flex items-center gap-3">
              <div className="flex items-center bg-[#F2F2F7] rounded-full h-12 px-1">
                <button
                  type="button"
                  aria-label="Decrease quantity"
                  onClick={() => setItemQty((q) => Math.max(1, q - 1))}
                  className="w-10 h-10 rounded-full hover:bg-black/5 flex items-center justify-center text-black cursor-pointer ios-press"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="w-7 text-center text-[15px] font-bold text-black tabular-nums">
                  {itemQty}
                </span>
                <button
                  type="button"
                  aria-label="Increase quantity"
                  onClick={() => setItemQty((q) => Math.min(20, q + 1))}
                  className="w-10 h-10 rounded-full hover:bg-black/5 flex items-center justify-center text-black cursor-pointer ios-press"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <button
                ref={addBtnRef}
                type="button"
                onClick={handleAddToCart}
                className="flex-1 h-12 px-5 rounded-full bg-black hover:bg-black/85 text-white text-[15px] font-semibold flex items-center justify-between cursor-pointer ios-press"
              >
                <span>{t.addToOrder}</span>
                <span className="font-semibold tabular-nums">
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
          </>
        )}
      </IosSheet>

      {/* Table / Room Cart Drawer (iOS Grab-to-Close Sheet) */}
      <IosSheet
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        ariaLabel={cartHeadingLabel}
      >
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
              <div className="p-4 border-t border-slate-200 bg-slate-50 safe-bottom space-y-3">
                <div className="flex items-center justify-between text-base font-bold text-slate-950">
                  <span>{t.subtotal}</span>
                  <span className="font-mono tabular-nums">{formatLkr(cartSubtotal)}</span>
                </div>
                {data.tableSession.verified ? (
                  <button
                    type="button"
                    disabled={submittingOrder || (!data.restaurant.isOpen && !isSandboxPreview)}
                    onClick={handleSubmitOrder}
                    className="w-full h-12 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-sm font-bold transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    {submittingOrder
                      ? t.placingOrder
                      : isSandboxPreview
                        ? `${t.placeOrder} (Test)`
                        : t.placeOrder}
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
                        {verifyBusy ? (
                          <span className="inline-flex items-center gap-1.5">
                            <ButtonSpinner />
                            <span>Checking...</span>
                          </span>
                        ) : (
                          'Unlock'
                        )}
                      </button>
                    </div>
                    {verifyError && (
                      <p className="text-xs font-semibold text-red-700">{verifyError}</p>
                    )}
                  </form>
                ) : data.tableSession.latestRequest?.status === 'pending' ? (
                  <div className="p-3.5 rounded-[16px] bg-[#007AFF]/8 border border-[#007AFF]/20 text-center space-y-1.5">
                    <div className="text-xs font-semibold text-[#007AFF]">
                      Tell your waiter this 4-digit PIN to activate {locationText}:
                    </div>
                    {data.tableSession.latestRequest.pinCode && (
                      <div className="font-mono text-2xl font-extrabold tracking-[0.25em] text-black tabular-nums">
                        {data.tableSession.latestRequest.pinCode}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={verifyBusy}
                      onClick={handleAskToOrder}
                      className="w-full h-12 px-5 rounded-full bg-black hover:bg-black/85 text-white text-sm font-bold transition-colors cursor-pointer disabled:opacity-60 ios-press"
                    >
                      {verifyBusy ? 'Generating PIN...' : `Get 4-Digit PIN for ${locationText}`}
                    </button>
                    {isSandboxPreview && (
                      <button
                        type="button"
                        disabled={verifyBusy}
                        onClick={handleSkipSandboxPin}
                        className="w-full h-10 px-4 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-[#3C3C43] text-xs font-semibold cursor-pointer disabled:opacity-60"
                      >
                        Skip PIN (Preview Only)
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
      </IosSheet>

      {/* PickMe Foods Category Jump Sheet (iOS Grab-to-Close Sheet) */}
      <IosSheet
        open={categorySheetOpen}
        onClose={() => setCategorySheetOpen(false)}
        ariaLabel="Choose menu category"
        maxWidthClass="sm:max-w-md"
      >
        <div className="px-5 py-3.5 border-b-[0.5px] border-[#C6C6C8] flex items-center justify-between">
              <h2 className="text-[17px] font-bold text-black">Browse Categories</h2>
              <button
                type="button"
                onClick={() => setCategorySheetOpen(false)}
                aria-label="Close categories"
                className="w-8 h-8 rounded-full bg-[#767680]/12 flex items-center justify-center text-black cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto divide-y divide-[#C6C6C8]/45 safe-bottom">
              <button
                type="button"
                onClick={() => {
                  setSelectedCategoryId('all');
                  setCategorySheetOpen(false);
                }}
                className={`w-full px-5 py-4 flex items-center justify-between text-left text-[15px] font-bold cursor-pointer ${
                  selectedCategoryId === 'all'
                    ? 'bg-[#F2F2F7] text-[#007AFF]'
                    : 'text-black hover:bg-[#F2F2F7]/60'
                }`}
              >
                <span>{t.allCategories}</span>
                <ChevronRight className="w-4 h-4 opacity-50" />
              </button>
              {data.categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setSelectedCategoryId(cat.id);
                    setCategorySheetOpen(false);
                  }}
                  className={`w-full px-5 py-4 flex items-center justify-between text-left text-[15px] font-semibold cursor-pointer ${
                    selectedCategoryId === cat.id
                      ? 'bg-[#F2F2F7] text-[#007AFF]'
                      : 'text-black hover:bg-[#F2F2F7]/60'
                  }`}
                >
                  <span>{pickLocalizedText(cat.name, cat.nameSi, lang)}</span>
                  <ChevronRight className="w-4 h-4 opacity-50" />
                </button>
              ))}
            </div>
      </IosSheet>

      {/* Candour-Style Anonymous Feedback Sheet (iOS Grab-to-Close Sheet) */}
      <IosSheet
        open={feedbackSheetOpen}
        onClose={() => setFeedbackSheetOpen(false)}
        ariaLabel="Honest Feedback"
        maxWidthClass="sm:max-w-md"
      >
        <div className="p-5 safe-bottom space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[20px] font-bold tracking-[-0.02em] text-black">
                  Honest Feedback
                </h2>
                <p className="text-[13px] text-[#3C3C43]/70 mt-0.5">
                  Speak freely: your feedback is completely anonymous.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFeedbackSheetOpen(false)}
                aria-label="Close feedback"
                className="w-8 h-8 rounded-full bg-[#767680]/12 flex items-center justify-center text-black cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSendFeedback} className="space-y-3">
              <textarea
                rows={4}
                maxLength={500}
                value={feedbackText}
                onChange={(e) => setFeedbackText(e.target.value)}
                placeholder="Tell us what you loved, or what we could do better..."
                className="w-full p-3.5 rounded-[14px] bg-[#F2F2F7] text-[16px] text-black placeholder:text-[#3C3C43]/50 focus:outline-none focus:ring-2 focus:ring-[#007AFF] resize-none"
              />
              <button
                type="submit"
                disabled={feedbackBusy || feedbackText.trim().length < 3}
                className="w-full h-12 rounded-full bg-black hover:bg-black/85 disabled:bg-[#767680]/30 text-white text-[15px] font-semibold cursor-pointer ios-press disabled:cursor-not-allowed"
              >
                {feedbackBusy ? 'Sending...' : 'Send Feedback'}
              </button>
              <p className="text-[11px] text-[#3C3C43]/65 text-center leading-relaxed">
                By submitting, your feedback is shared with the venue under our{' '}
                <a href="/privacy" className="text-[#007AFF] underline">Privacy Policy</a> and{' '}
                <a href="/terms" className="text-[#007AFF] underline">Terms</a>.
              </p>
            </form>
        </div>
      </IosSheet>

      {/* AI Menu Assistant (shadcn-chatbot-kit) */}
      <MenuAiChat
        open={aiChatOpen}
        onClose={() => setAiChatOpen(false)}
        slug={data.restaurant.slug}
        tableCode={data.table.qrCodeToken ?? tableCode}
        restaurantName={pickLocalizedText(data.restaurant.name, data.restaurant.nameSi, lang)}
        lang={lang}
        menuItems={data.menuItems}
        categories={data.categories}
        onSelectItem={openItemModal}
        onSelectCategory={(catId) => setSelectedCategoryId(catId)}
      />

      {/* Quick Service Sheet: 1-Tap Call Waiter & Request Bill */}
      <IosSheet
        open={serviceSheetOpen}
        onClose={() => setServiceSheetOpen(false)}
        ariaLabel={isRoom ? 'Room Attendant and Bill' : 'Call Waiter and Request Bill'}
        maxWidthClass="sm:max-w-md"
      >
        <div className="px-5 pt-4 pb-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[18px] font-bold text-black">
                {locationText} · Quick Service
              </h2>
              <p className="text-[13px] text-[#3C3C43]/75 mt-0.5">
                Tap below to alert your {isRoom ? 'room attendant' : 'waiter'} right away.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setServiceSheetOpen(false)}
              aria-label="Close"
              className="w-8 h-8 rounded-full bg-[#767680]/12 flex items-center justify-center text-[#3C3C43] cursor-pointer ios-press"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="bg-[#F2F2F7] rounded-[18px] overflow-hidden divide-y divide-[#C6C6C8]/60">
            <button
              type="button"
              disabled={actionBusy !== null}
              onClick={() => handleTableRequest('call_waiter')}
              className="w-full px-4 py-4 flex items-center justify-between gap-3 text-left hover:bg-black/5 transition-colors cursor-pointer ios-press"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#FF9500]/15 text-[#FF9500] flex items-center justify-center shrink-0">
                  <Bell className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-[15px] font-semibold text-black">
                    {isRoom ? t.callAttendant : t.callWaiter}
                  </div>
                  <div className="text-[12px] text-[#3C3C43]/75">
                    {waiterRequested
                      ? 'Alert sent · staff is on the way'
                      : 'Need water, cutlery, or menu help'}
                  </div>
                </div>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-[12px] font-bold shrink-0 ${
                  waiterRequested
                    ? 'bg-[#34C759]/18 text-[#1B8A3B]'
                    : 'bg-white text-black shadow-2xs'
                }`}
              >
                {waiterRequested ? 'Called ✓' : 'Call'}
              </span>
            </button>

            <button
              type="button"
              disabled={actionBusy !== null}
              onClick={() => handleTableRequest('request_bill')}
              className="w-full px-4 py-4 flex items-center justify-between gap-3 text-left hover:bg-black/5 transition-colors cursor-pointer ios-press"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#007AFF]/15 text-[#007AFF] flex items-center justify-center shrink-0">
                  <Receipt className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-[15px] font-semibold text-black">
                    {t.requestBill}
                  </div>
                  <div className="text-[12px] text-[#3C3C43]/75 tabular-nums">
                    {tableGrandTotal > 0
                      ? `Current total: ${formatLkr(tableGrandTotal)}`
                      : 'Ask waiter to settle your table'}
                  </div>
                </div>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-[12px] font-bold shrink-0 ${
                  billRequested
                    ? 'bg-[#34C759]/18 text-[#1B8A3B]'
                    : 'bg-[#007AFF] text-white'
                }`}
              >
                {billRequested ? 'Sent ✓' : 'Request'}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setServiceSheetOpen(false);
              setActiveTab('service');
            }}
            className="w-full h-10 rounded-[12px] bg-black/5 hover:bg-black/8 text-[13px] font-semibold text-[#3C3C43] cursor-pointer ios-press"
          >
            View Wi-Fi Password &amp; Table Feedback
          </button>
        </div>
      </IosSheet>

      {/* Uber-Style Table Code Huge Numbers + Purpose Sheet */}
      <IosSheet
        open={tableCodeSheetOpen && Boolean(data.tableSession.code)}
        onClose={() => setTableCodeSheetOpen(false)}
        ariaLabel="Table one-time code"
        overlayGrabber
        maxWidthClass="sm:max-w-md"
      >
        {data.tableSession.code && (
          <div className="overflow-hidden">
            <div className="bg-emerald-600 text-white px-5 pt-7 pb-6 text-center relative">
              <button
                type="button"
                onClick={() => setTableCodeSheetOpen(false)}
                aria-label="Close"
                className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-white absolute top-4 right-4 cursor-pointer ios-press"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="text-[13px] font-semibold text-white/90">
                Your {locationText} Code
              </div>
              <div className="mt-2.5 flex justify-center">
                <div className="grid grid-cols-3 gap-1 opacity-85" aria-hidden="true">
                  <span className="w-1 h-1 rounded-full bg-white keep-white" />
                  <span className="w-1 h-1 rounded-full bg-white keep-white" />
                  <span className="w-1 h-1 rounded-full bg-white keep-white" />
                  <span className="w-1 h-1 rounded-full bg-white keep-white" />
                  <span className="w-1 h-1 rounded-full bg-white keep-white" />
                  <span className="w-1 h-1 rounded-full bg-white keep-white" />
                  <span className="w-1 h-1 rounded-full bg-white keep-white" />
                  <span className="w-1 h-1 rounded-full bg-white keep-white" />
                  <span className="w-1 h-1 rounded-full bg-white keep-white" />
                </div>
              </div>
              <div className="mt-2 text-[52px] sm:text-[58px] font-extrabold tracking-[0.22em] pl-[0.22em] leading-none tabular-nums">
                {data.tableSession.code}
              </div>
              <button
                type="button"
                onClick={async () => {
                  let token = data.tableSession.inviteToken;
                  if (!token) {
                    try {
                      const fresh = await apiRequest<PublicMenuResponse>(
                        `/api/public/menu/${encodeURIComponent(slug)}/${encodeURIComponent(tableCode)}?deviceId=${encodeURIComponent(guestDeviceId)}`,
                      );
                      token = fresh.tableSession.inviteToken;
                      if (token) {
                        setData(fresh);
                      }
                    } catch {
                      // ignore
                    }
                  }
                  const baseUrl = `${window.location.origin}/menu/${encodeURIComponent(data.restaurant.slug)}/${encodeURIComponent(data.table.qrCodeToken ?? tableCode)}`;
                  const shareUrl = token
                    ? `${baseUrl}?j=${encodeURIComponent(token)}`
                    : baseUrl;
                  if (typeof navigator.share === 'function') {
                    try {
                      await navigator.share({
                        title: `${data.restaurant.name} · ${locationText}`,
                        text: `Tap to join ${locationText} and order together:`,
                        url: shareUrl,
                      });
                      return;
                    } catch {
                      // User cancelled or share unsupported; fall back to clipboard
                    }
                  }
                  if (navigator.clipboard) {
                    await navigator.clipboard.writeText(shareUrl);
                    setToastChip('Invite link copied');
                    window.setTimeout(() => setToastChip(null), 2400);
                  }
                }}
                className="mt-4 h-9 px-4 rounded-full bg-white/18 hover:bg-white/25 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ios-press"
              >
                <Share2 className="w-3.5 h-3.5" />
                Share Invite Link
              </button>
            </div>

            <div className="p-5 space-y-4 bg-white">
              <div>
                <h3 className="text-[16px] font-bold text-black">
                  What’s a {isRoom ? 'Room' : 'Table'} Code?
                </h3>
                <p className="text-[13px] text-[#3C3C43]/80 mt-1 leading-relaxed">
                  A one-time 4-digit PIN for your active {locationText} session. It expires automatically once the bill is paid.
                </p>
              </div>
              <div>
                <h3 className="text-[16px] font-bold text-black">
                  Why do I need a code?
                </h3>
                <p className="text-[13px] text-[#3C3C43]/80 mt-1 leading-relaxed">
                  It prevents anyone outside the {isRoom ? 'hotel' : 'restaurant'} from sending fake orders to your {isRoom ? 'room' : 'table'}.
                </p>
              </div>
              <div>
                <h3 className="text-[16px] font-bold text-black">
                  How do I use it?
                </h3>
                <p className="text-[13px] text-[#3C3C43]/80 mt-1 leading-relaxed">
                  Share this code <strong className="font-bold text-[#3C3C43] underline underline-offset-2">only with friends at {locationText}</strong>: anyone with it can order <strong className="font-bold text-[#3C3C43] underline underline-offset-2">onto the same bill</strong>.
                </p>
              </div>
            </div>
          </div>
        )}
      </IosSheet>

      {/* Order Notification Gate Sheet (Required to receive kitchen status & rejection alerts) */}
      <IosSheet
        open={notificationGateOpen}
        onClose={() => setNotificationGateOpen(false)}
        ariaLabel="Enable order notifications"
        maxWidthClass="sm:max-w-md"
      >
        <div className="px-5 pt-4 pb-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                  push.permission === 'denied'
                    ? 'bg-[#FF3B30]/12 text-[#FF3B30]'
                    : 'bg-[#007AFF]/12 text-[#007AFF]'
                }`}
              >
                <Bell className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-[18px] font-bold text-black leading-tight">
                  {push.permission === 'denied'
                    ? 'Notifications Blocked'
                    : 'Turn On Order Alerts'}
                </h2>
                <p className="text-[13px] text-[#3C3C43]/75 mt-0.5">
                  {push.permission === 'denied'
                    ? 'Required to send your order'
                    : 'Get live prep & ready alerts'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setNotificationGateOpen(false)}
              aria-label="Close"
              className="w-8 h-8 rounded-full bg-[#767680]/12 flex items-center justify-center text-[#3C3C43] cursor-pointer ios-press"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {push.permission === 'denied' ? (
            <>
              <div className="p-3.5 rounded-[14px] bg-[#FF3B30]/8 border border-[#FF3B30]/20 text-[13px] font-semibold text-[#8E1C16]">
                Allow notifications in browser site settings to continue.
              </div>
              <button
                type="button"
                disabled={push.busy || gateConfirmed}
                onClick={async () => {
                  const ok = await push.enablePush();
                  if (ok) {
                    setGateConfirmed(true);
                    window.setTimeout(async () => {
                      setNotificationGateOpen(false);
                      setGateConfirmed(false);
                      await submitOrderConfirmed();
                    }, 480);
                  }
                }}
                className={`w-full h-12 rounded-full text-white text-[15px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-80 transition-colors ios-press ${
                  gateConfirmed ? 'bg-[#34C759]' : 'bg-black'
                }`}
              >
                {gateConfirmed ? (
                  <>
                    <Check className="w-4 h-4 stroke-[2.5]" />
                    Alerts Enabled
                  </>
                ) : (
                  'Check Again & Send'
                )}
              </button>
            </>
          ) : (
            <>
              <p className="text-[14px] text-[#3C3C43] leading-snug">
                Know the moment {locationText}’s order starts cooking, is ready, or needs a swap.
              </p>
              <button
                type="button"
                disabled={push.busy || gateConfirmed}
                onClick={async () => {
                  const ok = await push.enablePush();
                  if (ok) {
                    setGateConfirmed(true);
                    window.setTimeout(async () => {
                      setNotificationGateOpen(false);
                      setGateConfirmed(false);
                      await submitOrderConfirmed();
                    }, 480);
                  }
                }}
                className={`w-full h-12 rounded-full text-white text-[15px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-80 transition-colors ios-press ${
                  gateConfirmed ? 'bg-[#34C759]' : 'bg-[#007AFF] hover:bg-[#0066D6]'
                }`}
              >
                {gateConfirmed ? (
                  <>
                    <Check className="w-4 h-4 stroke-[2.5]" />
                    Alerts Enabled
                  </>
                ) : (
                  <>
                    <Bell className="w-4 h-4" />
                    {push.busy ? 'Enabling...' : 'Allow & Send Order'}
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </IosSheet>

      {/* Real-time Kitchen Order Rejection Alert */}
      <IosSheet
        open={Boolean(rejectedOrderAlert)}
        onClose={() => setRejectedOrderAlert(null)}
        ariaLabel="Order could not be prepared"
        maxWidthClass="sm:max-w-md"
      >
        {rejectedOrderAlert && (
          <div className="px-5 pt-4 pb-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-[#FF3B30]/12 text-[#FF3B30] flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-[18px] font-bold text-black leading-tight">
                    Order Could Not Be Prepared
                  </h2>
                  <p className="text-[13px] text-[#3C3C43]/75 mt-0.5">
                    {rejectedOrderAlert.orderNumber} · {locationText}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRejectedOrderAlert(null)}
                aria-label="Close"
                className="w-8 h-8 rounded-full bg-[#767680]/12 flex items-center justify-center text-[#3C3C43] cursor-pointer ios-press"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 rounded-[14px] bg-[#FF3B30]/8 border border-[#FF3B30]/20 space-y-1.5">
              <div className="text-[12px] font-bold uppercase tracking-wider text-[#FF3B30]">
                Kitchen Note
              </div>
              <p className="text-[14px] font-semibold text-[#8E1C16]">
                {rejectedOrderAlert.cancelReason ||
                  'One or more items in this order are currently unavailable.'}
              </p>
              <div className="text-[12px] text-[#3C3C43]/80 pt-1 border-t border-[#FF3B30]/15">
                {rejectedOrderAlert.items
                  .map((i) => `${i.quantity}× ${i.name}`)
                  .join(' · ')}
              </div>
            </div>

            <div className="flex items-start gap-3 p-3.5 rounded-[14px] bg-[#007AFF]/10 border border-[#007AFF]/20">
              <Bell className="w-5 h-5 text-[#007AFF] shrink-0 mt-0.5" />
              <p className="text-[13px] text-[#004999] font-medium leading-snug">
                A {isRoom ? 'room attendant' : 'waiter'} has been alerted automatically and is on the way to {locationText} to help and guide you.
              </p>
            </div>

            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setRejectedOrderAlert(null);
                  setActiveTab('menu');
                }}
                className="w-full h-12 rounded-[14px] bg-[#007AFF] hover:bg-[#0066D6] text-white text-[15px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer ios-press"
              >
                <UtensilsCrossed className="w-4 h-4" />
                Choose Something Else
              </button>
              <button
                type="button"
                onClick={() => {
                  setRejectedOrderAlert(null);
                  setAiChatOpen(true);
                }}
                className="w-full h-11 rounded-[14px] bg-[#767680]/12 hover:bg-[#767680]/20 text-black text-[14px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer ios-press"
              >
                <Sparkles className="w-4 h-4 text-[#007AFF]" />
                Ask Menu Assistant for Alternatives
              </button>
            </div>
          </div>
        )}
      </IosSheet>

      {/* Table Games & Leaderboard Sheet */}
      <IosSheet
        open={gamesSheetOpen}
        onClose={() => setGamesSheetOpen(false)}
        ariaLabel="Table Games & Leaderboard"
        maxWidthClass="sm:max-w-lg"
      >
        <div className="px-4 pt-3 pb-6 space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-[18px] font-bold text-black">Table Games</h2>
            <button
              type="button"
              onClick={() => setGamesSheetOpen(false)}
              aria-label="Close Table Games"
              className="w-8 h-8 rounded-full bg-[#F2F2F7] text-[#3C3C43] hover:text-black flex items-center justify-center cursor-pointer ios-press"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <TableGamesTab
            slug={data.restaurant.slug}
            tableCode={isSandboxPreview ? 'preview' : (data.table.qrCodeToken ?? tableCode)}
            tableNumber={data.table.number}
            locationType={normalizeLocationType(data.table.locationType, data.table.number)}
            sandboxAuthToken={sandboxAuthToken}
            sandboxPreviewToken={sandboxPreviewToken}
          />
        </div>
      </IosSheet>

      {/* Guest Self-Cancel Confirmation Sheet */}
      <IosSheet
        open={Boolean(cancelTargetOrder)}
        onClose={() => {
          if (!cancelOrderBusy) {
            setCancelTargetOrder(null);
            setCancelOrderError(null);
          }
        }}
        ariaLabel="Cancel Order Confirmation"
        maxWidthClass="sm:max-w-sm"
      >
        {cancelTargetOrder && (
          <div className="px-6 pt-3 pb-6 sm:p-6 space-y-4">
            <div className="text-center space-y-1">
              <h3 className="text-lg font-bold text-black">
                Cancel {cancelTargetOrder.orderNumber}?
              </h3>
              <p className="text-xs text-[#3C3C43]/75 leading-relaxed">
                The kitchen has not started preparing this order yet. You can cancel it now with no charge.
              </p>
            </div>
            {cancelOrderError && (
              <div className="rounded-xl bg-[#FF3B30]/10 border border-[#FF3B30]/20 px-3 py-2 text-xs text-[#FF3B30] font-medium text-center">
                {cancelOrderError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                disabled={cancelOrderBusy}
                onClick={() => {
                  setCancelTargetOrder(null);
                  setCancelOrderError(null);
                }}
                className="h-11 rounded-full bg-[#767680]/12 hover:bg-[#767680]/20 text-black text-sm font-semibold cursor-pointer ios-press"
              >
                Keep Order
              </button>
              <button
                type="button"
                disabled={cancelOrderBusy}
                onClick={() => void handleConfirmGuestCancelOrder()}
                className="h-11 rounded-full bg-[#FF3B30] hover:bg-[#E0352B] text-white text-sm font-semibold cursor-pointer disabled:opacity-60 ios-press"
              >
                {cancelOrderBusy ? 'Cancelling...' : 'Yes, Cancel'}
              </button>
            </div>
          </div>
        )}
      </IosSheet>

      {/* Fly-to-Cart Ball Animation */}
      <AnimatePresence>
        {flyBall && (
          <motion.div
            key={flyBall.id}
            initial={{
              x: flyBall.startX - 16,
              y: flyBall.startY - 16,
              scale: 1,
              opacity: 1,
            }}
            animate={{
              x: [flyBall.startX - 16, (flyBall.startX + flyBall.endX) / 2 - 16, flyBall.endX - 16],
              y: [flyBall.startY - 16, Math.min(flyBall.startY, flyBall.endY) - 85, flyBall.endY - 16],
              scale: [1, 1.15, 0.45],
              opacity: [1, 1, 0.85],
            }}
            exit={{ opacity: 0, scale: 0.2 }}
            transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
            onAnimationComplete={() => {
              setFlyBall(null);
              setCartBump(true);
              window.setTimeout(() => setCartBump(false), 360);
            }}
            className="fixed top-0 left-0 z-[60] w-8 h-8 rounded-full bg-[#007AFF] text-white shadow-lg flex items-center justify-center pointer-events-none"
          >
            <ShoppingBag className="w-4 h-4" />
          </motion.div>
        )}
      </AnimatePresence>

      {postPaymentStage && (
        <PostPaymentExperience
          stage={postPaymentStage}
          onSetStage={setPostPaymentStage}
          restaurant={data.restaurant}
          heroFallbackUrl={heroPhotoUrl}
          tableCode={tableCode}
          receiptSnapshot={settledReceipt}
          onOpenGames={() => {
            setGamesSheetOpen(true);
          }}
          onScanNewQr={() => {
            setPostPaymentStage(null);
            if (onNavigate) {
              onNavigate('/scan');
            } else {
              window.location.href = '/scan';
            }
          }}
        />
      )}
    </div>
  );
}
