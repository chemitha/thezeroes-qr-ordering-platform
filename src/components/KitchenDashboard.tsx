import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Check,
  ChefHat,
  Maximize2,
  Minimize2,
  Pencil,
  Printer,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { LocalHubTopBanner } from './LocalHubTopBanner';
import { LocalSyncGuardModal } from './LocalSyncGuardModal';
import { LocalSyncStatusBadge } from './LocalSyncStatusBadge';
import {
  canStaffAccessLocation,
  formatElapsedDuration,
  formatLocationTitle,
  formatLkr,
  formatServiceModeLabel,
  formatStaffScopeLabel,
  getEffectiveStaffScope,
  normalizeLocationType,
  resolveEffectiveServiceMode,
} from '../shared/orderLogic';
import type {
  AuthSession,
  LocalSyncGuardState,
  Order,
  OrderStatus,
  Restaurant,
  ServiceLocationType,
  StaffUser,
  ThemePreference,
  WsEvent,
} from '../shared/types';
import { apiRequest, useRestaurantSocket } from '../utils/api';
import { useOwnerActionGuard } from './OwnerActionGuard';
import { PushToggleButton } from './PushToggleButton';
import { ThemeSwitch } from './ui/ThemeSwitch';
import { CountBubble } from './ui/CountBubble';
import { OfflineSyncPill } from './ui/OfflineSyncPill';
import { offlineAwareRequest } from '../utils/offlineQueue';
import { UniversalProfileMenu } from './ui/UniversalProfileMenu';
import { playKitchenChime } from '../utils/sound';
import { printThermalDocument } from '../utils/thermalPrinter';

interface WorkspaceResponse {
  restaurant: Restaurant;
  currentUser?: StaffUser | null;
  orders: Order[];
  localSyncGuard?: LocalSyncGuardState | null;
}

const KDS_COLOR_PRESETS = [
  { id: 'blue', label: 'Blue', hex: '#0A84FF' },
  { id: 'purple', label: 'Purple', hex: '#9333EA' },
  { id: 'teal', label: 'Teal', hex: '#0D9488' },
  { id: 'orange', label: 'Orange', hex: '#EA580C' },
  { id: 'pink', label: 'Magenta', hex: '#DB2777' },
  { id: 'indigo', label: 'Indigo', hex: '#4F46E5' },
] as const;

type KdsColorPreset = (typeof KDS_COLOR_PRESETS)[number];

interface KitchenDashboardProps {
  session: AuthSession;
  onNavigate: (path: string) => void;
  onLogout: () => void;
  theme?: ThemePreference;
  onToggleTheme?: (next: ThemePreference) => void;
  embeddedInSandbox?: boolean;
  previewStaff?: StaffUser | null;
  onSandboxOrderReady?: () => void;
}

export function KitchenDashboard({
  session,
  onNavigate,
  onLogout,
  theme = 'dark',
  onToggleTheme,
  embeddedInSandbox = false,
  previewStaff = null,
  onSandboxOrderReady,
}: KitchenDashboardProps) {
  const [restaurant, setRestaurant] = useState<Restaurant | null>(session.restaurant);
  const [currentUser, setCurrentUser] = useState<StaffUser>(session.user);
  const [orders, setOrders] = useState<Order[]>([]);
  const [channelTab, setChannelTab] = useState<'all' | ServiceLocationType>(() => {
    try {
      const saved = sessionStorage.getItem('tz_tab_kds');
      if (saved === 'all' || saved === 'table' || saved === 'room') return saved;
    } catch {
      // ignore storage errors
    }
    return 'all';
  });

  useEffect(() => {
    try {
      sessionStorage.setItem('tz_tab_kds', channelTab);
    } catch {
      // ignore storage errors
    }
  }, [channelTab]);
  const [loading, setLoading] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const soundEnabledRef = useRef(true);
  soundEnabledRef.current = soundEnabled;
  const seenIncomingOrderIdsRef = useRef<Set<string> | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<Order | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const isLight = theme === 'light';
  const { guardAction, ownerGuardModal } = useOwnerActionGuard({
    scope: 'kds',
    isOwner: session.user.role === 'restaurant_owner' && !embeddedInSandbox,
    theme,
  });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [incomingPulse, setIncomingPulse] = useState(0);
  const [incomingRipple, setIncomingRipple] = useState(false);
  const [newOrderId, setNewOrderId] = useState<string | null>(null);
  const [colorPickerOpen, setColorPickerOpen] = useState(false);
  const [channelColors, setChannelColors] = useState<{ table: string; room: string }>(() => {
    try {
      const raw = window.localStorage.getItem(`tz_kds_colors:${session.user.id}`);
      if (raw) {
        const parsed = JSON.parse(raw) as { table?: string; room?: string };
        if (parsed.table && parsed.room) return { table: parsed.table, room: parsed.room };
      }
    } catch {
      // Ignore storage errors
    }
    return { table: 'blue', room: 'purple' };
  });

  const colorPickerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!colorPickerOpen) return;
    const close = () => setColorPickerOpen(false);
    const onPointerDown = (e: PointerEvent) => {
      if (colorPickerRef.current && !colorPickerRef.current.contains(e.target as Node)) {
        close();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', close);
    window.addEventListener('scroll', close, { passive: true, capture: true });
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [colorPickerOpen]);

  const tableColorPreset: KdsColorPreset =
    KDS_COLOR_PRESETS.find((c) => c.id === channelColors.table) ?? KDS_COLOR_PRESETS[0];
  const roomColorPreset: KdsColorPreset =
    KDS_COLOR_PRESETS.find((c) => c.id === channelColors.room) ?? KDS_COLOR_PRESETS[1];

  const updateChannelColor = (target: 'table' | 'room', colorId: string) => {
    setChannelColors((prev) => {
      const next = { ...prev, [target]: colorId };
      try {
        window.localStorage.setItem(`tz_kds_colors:${session.user.id}`, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 10_000);
    return () => window.clearInterval(id);
  }, []);

  const mutationSeqRef = useRef(0);
  const lastMutationAtRef = useRef(0);
  const [localSyncGuard, setLocalSyncGuard] = useState<LocalSyncGuardState | null>(null);

  const loadWorkspace = useCallback(async () => {
    const seqAtStart = mutationSeqRef.current;
    try {
      const res = await apiRequest<WorkspaceResponse>('/api/tenant/workspace', {
        token: session.token,
      });
      if (seqAtStart !== mutationSeqRef.current) return;
      setRestaurant(res.restaurant);
      setLocalSyncGuard(res.localSyncGuard ?? null);
      if (res.currentUser) {
        setCurrentUser(res.currentUser);
      }
      const incomingIds = new Set(
        res.orders.filter((o) => o.status === 'received').map((o) => o.id),
      );
      if (seenIncomingOrderIdsRef.current !== null && soundEnabledRef.current) {
        let hasNew = false;
        for (const id of incomingIds) {
          if (!seenIncomingOrderIdsRef.current.has(id)) {
            hasNew = true;
            break;
          }
        }
        if (hasNew) playKitchenChime();
      }
      seenIncomingOrderIdsRef.current = incomingIds;
      setOrders(res.orders);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load kitchen queue.');
    } finally {
      setLoading(false);
    }
  }, [session.token]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const effectiveActor = previewStaff ?? currentUser;
  const activeMode = resolveEffectiveServiceMode(
    restaurant?.provisionedServiceMode,
    restaurant?.activeServiceMode,
  );
  const effectiveScope =
    effectiveActor.role === 'restaurant_owner'
      ? activeMode === 'tables'
        ? 'tables'
        : activeMode === 'rooms'
          ? 'rooms'
          : 'both'
      : getEffectiveStaffScope(effectiveActor.serviceScope, activeMode);

  const handleWsEvent = useCallback(
    (event: WsEvent) => {
      if (event.type === 'order:created') {
        const order = event.payload.order;
        if (
          !canStaffAccessLocation(
            currentUser.role,
            currentUser.serviceScope,
            order.locationType,
            activeMode,
            order.tableNumber,
          )
        ) {
          return;
        }
        setOrders((prev) => {
          if (prev.some((o) => o.id === order.id)) return prev;
          return [order, ...prev];
        });
        setIncomingPulse((n) => n + 1);
        setIncomingRipple(true);
        setNewOrderId(order.id);
        window.setTimeout(() => setIncomingRipple(false), 1800);
        window.setTimeout(() => setNewOrderId((cur) => (cur === order.id ? null : cur)), 2800);
        if (soundEnabled) playKitchenChime();
      } else if (event.type === 'order:updated') {
        const updated = event.payload.order;
        if (
          !canStaffAccessLocation(
            currentUser.role,
            currentUser.serviceScope,
            updated.locationType,
            activeMode,
            updated.tableNumber,
          )
        ) {
          return;
        }
        setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      } else if (event.type === 'restaurant:updated') {
        setRestaurant(event.payload.restaurant);
        void loadWorkspace();
      }
    },
    [soundEnabled, currentUser.role, currentUser.serviceScope, activeMode, loadWorkspace],
  );

  useRestaurantSocket({ mode: 'staff', token: session.token }, handleWsEvent, () => {
    if (Date.now() - lastMutationAtRef.current < 2500) return;
    void loadWorkspace();
  });

  const executeOrderStatus = async (
    orderId: string,
    status: OrderStatus,
    cancelReason?: string,
  ) => {
    mutationSeqRef.current += 1;
    lastMutationAtRef.current = Date.now();
    setBusyOrderId(orderId);
    setErrorMsg(null);
    try {
      const result = await offlineAwareRequest<{ order: Order }>(
        `/api/tenant/orders/${encodeURIComponent(orderId)}/status`,
        {
          method: 'PATCH',
          token: session.token,
          body: { status, cancelReason },
          label: `KDS ${status}`,
        },
      );
      mutationSeqRef.current += 1;
      lastMutationAtRef.current = Date.now();
      if (result.queued) {
        setOrders((prev) =>
          prev.map((o) =>
            o.id === orderId ? { ...o, status, updatedAt: new Date().toISOString() } : o,
          ),
        );
      } else if (result.data?.order) {
        const updated = result.data.order;
        setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
        if (updated.isSandbox && status === 'ready') {
          onSandboxOrderReady?.();
        }
      }
      setRejectTarget(null);
      setRejectReason('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Status update failed.');
    } finally {
      setBusyOrderId(null);
    }
  };

  const updateOrderStatus = (
    orderId: string,
    status: OrderStatus,
    cancelReason?: string,
  ) => {
    const label =
      status === 'preparing'
        ? 'Accept & Cook'
        : status === 'ready'
          ? 'Mark Ready'
          : status === 'cancelled'
            ? 'Reject Order'
            : 'Update Order';
    guardAction(label, () => void executeOrderStatus(orderId, status, cancelReason));
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // ignore fullscreen denial in headless/sandbox environments
    }
  };

  const scopedOrders = orders.filter((o) => {
    if (
      !canStaffAccessLocation(
        effectiveActor.role,
        effectiveActor.serviceScope,
        o.locationType,
        activeMode,
        o.tableNumber,
      )
    ) {
      return false;
    }
    if (effectiveScope === 'both' && channelTab !== 'all') {
      return normalizeLocationType(o.locationType, o.tableNumber) === channelTab;
    }
    return true;
  });

  const byOldestFirst = (a: Order, b: Order) =>
    Date.parse(a.createdAt) - Date.parse(b.createdAt);

  const receivedOrders = scopedOrders
    .filter((o) => o.status === 'received')
    .sort(byOldestFirst);
  const preparingOrders = scopedOrders
    .filter((o) => o.status === 'preparing')
    .sort(byOldestFirst);
  const readyOrders = scopedOrders
    .filter((o) => o.status === 'ready')
    .sort(byOldestFirst);

  const tableLiveCount = orders.filter(
    (o) =>
      o.status !== 'served' &&
      o.status !== 'cancelled' &&
      normalizeLocationType(o.locationType, o.tableNumber) === 'table',
  ).length;
  const roomLiveCount = orders.filter(
    (o) =>
      o.status !== 'served' &&
      o.status !== 'cancelled' &&
      normalizeLocationType(o.locationType, o.tableNumber) === 'room',
  ).length;

  const formatElapsed = (iso: string) => formatElapsedDuration(iso, nowMs);

  const stationTitle =
    effectiveScope === 'tables'
      ? `${restaurant?.name ?? 'Kitchen'} · Dining Floor KDS`
      : effectiveScope === 'rooms'
        ? `${restaurant?.name ?? 'Kitchen'} · Room Service KDS`
        : `${restaurant?.name ?? 'Kitchen'} · KDS`;

  const canControlKitchen =
    currentUser.role === 'kitchen' || currentUser.role === 'restaurant_owner';
  const canMarkServed =
    currentUser.role === 'waiter' || currentUser.role === 'restaurant_owner';

  if (!embeddedInSandbox && localSyncGuard?.isLocalHub && localSyncGuard.isFreshLocalSeed) {
    return (
      <LocalSyncGuardModal
        guard={localSyncGuard}
        token={session.token}
        role={session.user.role}
        onSynced={loadWorkspace}
      />
    );
  }

  return (
    <div
      className={`${embeddedInSandbox ? 'min-h-full' : 'min-h-screen'} flex flex-col transition-colors ${
        isLight ? 'bg-[#F2F2F7] text-slate-950' : 'bg-[#000000] text-white'
      }`}
    >
      {!embeddedInSandbox && (
        <LocalHubTopBanner
          restaurantName={restaurant?.name}
          localLanConfig={restaurant?.localLanConfig}
        />
      )}
      {/* Top KDS Control Header */}
      <header
        className={`border-b-[0.5px] backdrop-blur-xl px-3 sm:px-5 h-16 flex items-center justify-between gap-2 sm:gap-4 sticky top-0 z-30 ios-chrome ${
          isLight
            ? 'border-black/10 bg-white/90 text-slate-950'
            : 'border-white/12 bg-[#1C1C1E]/85 text-white'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          {!embeddedInSandbox && (
            <button
              type="button"
              onClick={() =>
                window.history.length > 1 ? window.history.back() : onNavigate('/')
              }
              aria-label="Exit kitchen display"
              className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer ios-press ${
                isLight
                  ? 'bg-[#F2F2F7] hover:bg-[#E5E5EA] text-slate-900'
                  : 'bg-white/10 hover:bg-white/15 text-white'
              }`}
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="flex items-center gap-2.5 min-w-0">
            <ChefHat className={`w-5 h-5 shrink-0 ${isLight ? 'text-[#007AFF]' : 'text-[#0A84FF]'}`} />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className={`text-sm sm:text-base font-bold truncate ${isLight ? 'text-slate-950' : 'text-white'}`}>
                  {stationTitle}
                </h1>
                {!canControlKitchen && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide shrink-0 ${
                      isLight
                        ? 'bg-amber-100 border border-amber-300 text-amber-900'
                        : 'bg-amber-500/20 border border-amber-400/40 text-amber-300'
                    }`}
                  >
                    View Only
                  </span>
                )}
              </div>
              <p className={`text-xs truncate ${isLight ? 'text-slate-600' : 'text-slate-400'}`}>
                {receivedOrders.length} incoming · {preparingOrders.length} preparing ·{' '}
                {readyOrders.length} ready
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <LocalSyncStatusBadge
            guard={localSyncGuard}
            token={session.token}
            onSynced={loadWorkspace}
          />
          <OfflineSyncPill />
          {onToggleTheme && (
            <ThemeSwitch
              compact
              theme={theme}
              onToggle={onToggleTheme}
              className={
                isLight
                  ? ''
                  : '!bg-slate-800 hover:!bg-slate-700 !text-white border border-slate-700'
              }
            />
          )}
          <PushToggleButton
            mode={{ kind: 'staff', token: session.token, staffRole: 'kitchen' }}
            dark={!isLight}
            compact
          />

          <button
            type="button"
            onClick={() => {
              const next = !soundEnabled;
              setSoundEnabled(next);
              if (next) playKitchenChime();
            }}
            className={`h-9 px-3 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ios-press transition-colors ${
              isLight
                ? soundEnabled
                  ? 'bg-[#F2F2F7] border-black/10 text-slate-900 hover:bg-[#E5E5EA]'
                  : 'bg-white border-black/12 text-slate-500 hover:bg-[#F2F2F7]'
                : soundEnabled
                  ? 'bg-white/10 border-white/15 text-white hover:bg-white/15'
                  : 'bg-white/5 border-white/10 text-slate-400 hover:bg-white/10'
            }`}
          >
            {soundEnabled ? (
              <Volume2 className="w-4 h-4 text-blue-400" />
            ) : (
              <VolumeX className="w-4 h-4" />
            )}
            <span className="hidden lg:inline">
              {soundEnabled ? 'Sound On' : 'Muted'}
            </span>
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="Toggle tablet fullscreen"
            className={`h-9 px-3 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ios-press transition-colors ${
              isLight
                ? 'bg-[#F2F2F7] hover:bg-[#E5E5EA] border-black/10 text-slate-900'
                : 'bg-white/10 hover:bg-white/15 border-white/15 text-white'
            }`}
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4" />
            ) : (
              <Maximize2 className="w-4 h-4" />
            )}
            <span className="hidden sm:inline">
              {isFullscreen ? 'Exit Fullscreen' : 'Tablet Mode'}
            </span>
          </button>

          {!embeddedInSandbox && (
            <UniversalProfileMenu
              mode="staff"
              session={session}
              currentPath="/kitchen"
              onNavigate={onNavigate}
              onLogout={onLogout}
              theme={theme}
              avatarVariant={isLight ? 'default' : 'darkSurface'}
            />
          )}
        </div>
      </header>

      {/* Station Scope & Channel Separation Bar */}
      <div
        className={`border-b-[0.5px] px-5 py-2.5 flex flex-wrap items-center justify-between gap-3 ${
          isLight
            ? 'border-black/10 bg-white text-slate-700'
            : 'border-white/10 bg-[#1C1C1E]/60'
        }`}
      >
        {effectiveScope === 'both' ? (
          <>
            <div
              role="group"
              aria-label="Kitchen station channel filter"
              className={`inline-flex items-center p-1 rounded-full ${
                isLight ? 'bg-[#F2F2F7]' : 'bg-white/8'
              }`}
            >
              {(
                [
                  { id: 'all', label: 'All Stations', count: tableLiveCount + roomLiveCount },
                  { id: 'table', label: 'Dining Tables', count: tableLiveCount },
                  { id: 'room', label: 'Hotel Rooms', count: roomLiveCount },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setChannelTab(opt.id)}
                  className={`h-8 px-3.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer ${
                    channelTab === opt.id
                      ? opt.id === 'room'
                        ? isLight
                          ? 'bg-[#9333EA] text-white'
                          : 'bg-[#64D2FF] text-black'
                        : 'bg-[#0A84FF] text-white'
                      : isLight
                        ? 'text-slate-600 hover:text-slate-950'
                        : 'text-[#EBEBF5]/60 hover:text-white'
                  }`}
                >
                  <span>{opt.label}</span>
                  <CountBubble
                    count={opt.count}
                    tone={
                      channelTab === opt.id
                        ? opt.id === 'room' && !isLight
                          ? 'neutral'
                          : 'inverted'
                        : 'neutral'
                    }
                  />
                </button>
              ))}
            </div>
            <div ref={colorPickerRef} className="relative flex items-center gap-2 flex-wrap">
              <span className={`text-xs font-medium inline-flex items-center gap-1.5 ${isLight ? 'text-slate-700' : 'text-slate-300'}`}>
                <span
                  className="w-2.5 h-2.5 rounded-full inline-block shrink-0"
                  style={{ backgroundColor: tableColorPreset.hex }}
                />
                {tableColorPreset.label} = Dining Table
                <span className="mx-0.5 opacity-50">·</span>
                <span
                  className="w-2.5 h-2.5 rounded-full inline-block shrink-0"
                  style={{ backgroundColor: roomColorPreset.hex }}
                />
                {roomColorPreset.label} = Hotel Room Tray
              </span>
              <button
                type="button"
                onClick={() => setColorPickerOpen((v) => !v)}
                aria-label="Customize table and room colors"
                className={`h-7 px-2.5 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ios-press ${
                  isLight
                    ? 'bg-[#F2F2F7] hover:bg-[#E5E5EA] border-black/10 text-slate-900'
                    : 'bg-white/10 hover:bg-white/15 border-white/15 text-white'
                }`}
              >
                <Pencil className="w-3 h-3" />
                Edit Colors
              </button>

              {colorPickerOpen && (
                <div
                  className={`absolute right-0 top-9 z-30 w-72 rounded-2xl border p-3.5 shadow-xl space-y-3 ${
                    isLight
                      ? '!bg-white border-black/10 text-slate-950'
                      : '!bg-[#1C1C1E] border-white/15 text-white'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold">Channel Colors</span>
                    <button
                      type="button"
                      onClick={() => setColorPickerOpen(false)}
                      className="text-xs opacity-60 hover:opacity-100 cursor-pointer"
                    >
                      Done
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold opacity-75">Dining Tables</div>
                    <div className="flex flex-wrap gap-1.5">
                      {KDS_COLOR_PRESETS.map((c) => (
                        <button
                          key={`t-${c.id}`}
                          type="button"
                          onClick={() => updateChannelColor('table', c.id)}
                          className={`h-7 px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 border cursor-pointer ${
                            channelColors.table === c.id
                              ? isLight
                                ? 'border-black bg-black/5'
                                : 'border-white bg-white/15'
                              : isLight
                                ? 'border-black/10'
                                : 'border-white/10'
                          }`}
                        >
                          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: c.hex }} />
                          {c.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold opacity-75">Hotel Room Trays</div>
                    <div className="flex flex-wrap gap-1.5">
                      {KDS_COLOR_PRESETS.map((c) => (
                        <button
                          key={`r-${c.id}`}
                          type="button"
                          onClick={() => updateChannelColor('room', c.id)}
                          className={`h-7 px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 border cursor-pointer ${
                            channelColors.room === c.id
                              ? isLight
                                ? 'border-black bg-black/5'
                                : 'border-white bg-white/15'
                              : isLight
                                ? 'border-black/10'
                                : 'border-white/10'
                          }`}
                        >
                          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: c.hex }} />
                          {c.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </>
        ) : effectiveScope === 'none' ? (
          <div className={`text-xs font-semibold ${isLight ? 'text-amber-700' : 'text-amber-300'}`}>
            Your login is assigned to {formatStaffScopeLabel(currentUser.serviceScope)}, which is inactive under {formatServiceModeLabel(activeMode)}.
          </div>
        ) : (
          <div className="flex items-center justify-between w-full text-xs">
            <span className={`font-semibold ${isLight ? 'text-[#007AFF]' : 'text-sky-300'}`}>
              Dedicated Station: {effectiveScope === 'rooms' ? 'Hotel Rooms Only (Dining table tickets excluded)' : 'Dining Tables Only (Hotel room tickets excluded)'}
            </span>
            <span className={isLight ? 'text-slate-500' : 'text-slate-400'}>
              Signed in as {currentUser.name}
            </span>
          </div>
        )}
      </div>

      {restaurant && !restaurant.isOpen && (
        <div
          className={`mx-4 sm:mx-5 mt-4 px-4 py-2.5 rounded-2xl border text-xs font-semibold flex items-center justify-between gap-3 ${
            isLight
              ? 'bg-[#FF9500]/12 border-[#FF9500]/30 text-[#7C3A00]'
              : 'bg-[#FF9F0A]/15 border-[#FF9F0A]/35 text-[#FFD60A]'
          }`}
        >
          <span>
            Store is currently Closed: no new guest orders are incoming. Finish active tickets in the queue.
          </span>
        </div>
      )}

      {errorMsg && (
        <div
          className={`mx-5 mt-4 px-4 py-3 rounded-lg border text-sm ${
            isLight
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-red-950 border-red-800 text-red-200'
          }`}
        >
          {errorMsg}
        </div>
      )}

      {/* 3-Column Kitchen Ticket Board */}
      <main className="flex-1 p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5 items-stretch">
        {(
          [
            {
              key: 'received',
              title: 'Incoming Queue',
              countLabel: `${receivedOrders.length} ${receivedOrders.length === 1 ? 'order' : 'orders'}`,
              emptyText: 'No incoming orders waiting acceptance.',
              orders: receivedOrders,
              countClass: isLight
                ? 'bg-[#007AFF]/12 text-[#005BBF] border border-[#007AFF]/30'
                : 'bg-[#0A84FF]/20 text-[#409CFF] border border-[#0A84FF]/40',
            },
            {
              key: 'preparing',
              title: 'Preparing Now',
              countLabel: `${preparingOrders.length} active`,
              emptyText: 'No dishes currently cooking.',
              orders: preparingOrders,
              countClass: isLight
                ? 'bg-[#FF9500]/15 text-[#9A4D00] border border-[#FF9500]/35'
                : 'bg-[#FF9F0A]/20 text-[#FFB340] border border-[#FF9F0A]/40',
            },
            {
              key: 'ready',
              title: 'Ready for Waiter',
              countLabel: `${readyOrders.length} waiting`,
              emptyText: 'No completed orders waiting pickup.',
              orders: readyOrders,
              countClass: isLight
                ? 'bg-[#34C759]/15 text-[#146C2E] border border-[#34C759]/35'
                : 'bg-[#30D158]/20 text-[#32D74B] border border-[#30D158]/40',
            },
          ] as const
        ).map((col) => {
          const oldestMins =
            col.orders.length > 0
              ? Math.max(0, Math.floor((nowMs - Date.parse(col.orders[0].createdAt)) / 60000))
              : 0;
          const isHighRush =
            col.key !== 'ready' && (col.orders.length >= 5 || oldestMins >= 10);
          const isWarmRush =
            col.key !== 'ready' && !isHighRush && (col.orders.length >= 3 || oldestMins >= 5);

          const sectionUrgencyClass =
            col.key === 'received' && incomingRipple
              ? 'border-[#0A84FF] ring-4 ring-[#0A84FF]/45 shadow-[0_0_32px_rgba(10,132,255,0.35)]'
              : isHighRush
                ? 'border-[#FF453A]/75 shadow-[0_0_24px_rgba(255,69,58,0.2)]'
                : isWarmRush
                  ? 'border-[#FF9F0A]/55'
                  : isLight
                    ? 'border-black/10'
                    : 'border-white/12';

          const dynamicCountClass = isHighRush
            ? 'bg-[#FF453A] text-white border border-[#FF6961] shadow-[0_0_16px_rgba(255,69,58,0.4)]'
            : isWarmRush
              ? 'bg-[#FF9F0A] text-black border border-[#FFB340]'
              : col.countClass;

          return (
          <section
            key={col.key}
            className={`relative overflow-hidden border-2 ${sectionUrgencyClass} rounded-[22px] p-4 flex flex-col transition-all duration-300 ${
              isLight ? 'bg-[#E5E5EA]/70' : 'bg-[#161618]'
            }`}
          >
            <AnimatePresence>
              {col.key === 'received' && incomingRipple && (
                <motion.div
                  key={`ripple-${incomingPulse}`}
                  initial={{ opacity: 0.45, scale: 0.92 }}
                  animate={{ opacity: 0, scale: 1.04 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }}
                  className="pointer-events-none absolute inset-0 rounded-[22px] bg-[#0A84FF]/25 border-4 border-[#64D2FF] z-10"
                />
              )}
            </AnimatePresence>

            <div className={`flex items-center justify-between pb-3 mb-4 border-b ${isLight ? 'border-black/10' : 'border-white/12'}`}>
              <div className="flex items-center gap-2">
                <h2 className={`text-[17px] font-extrabold tracking-[-0.01em] ${isLight ? 'text-slate-950' : 'text-white'}`}>
                  {col.title}
                </h2>
                {isHighRush && (
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                    isLight ? 'bg-[#FF3B30]/15 text-[#C81E1E]' : 'bg-[#FF453A]/20 text-[#FF6961]'
                  }`}>
                    Rush
                  </span>
                )}
              </div>
              <motion.span
                key={col.key === 'received' ? `cnt-${incomingPulse}` : col.key}
                initial={col.key === 'received' && incomingPulse > 0 ? { scale: 1.38 } : false}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 450, damping: 20 }}
                className={`px-3.5 py-1.5 rounded-full text-[14px] font-black tabular-nums ${dynamicCountClass}`}
              >
                {col.countLabel}
              </motion.span>
            </div>

            {loading ? (
              <div className="space-y-3 animate-pulse">
                {[0, 1].map((idx) => (
                  <div
                    key={idx}
                    className={`rounded-[18px] p-4 space-y-3 ${isLight ? 'bg-black/6' : 'bg-white/6'}`}
                  >
                    <div className="flex items-center justify-between">
                      <div className={`h-5 w-24 rounded-full ${isLight ? 'bg-black/10' : 'bg-white/12'}`} />
                      <div className={`h-4 w-12 rounded-full ${isLight ? 'bg-black/10' : 'bg-white/12'}`} />
                    </div>
                    <div className={`h-3.5 w-4/5 rounded-full ${isLight ? 'bg-black/8' : 'bg-white/10'}`} />
                    <div className={`h-3.5 w-3/5 rounded-full ${isLight ? 'bg-black/8' : 'bg-white/10'}`} />
                    <div className={`h-10 w-full rounded-full ${isLight ? 'bg-black/10' : 'bg-white/12'}`} />
                  </div>
                ))}
              </div>
            ) : col.orders.length === 0 ? (
              <div className="flex-1 flex items-center justify-center py-12">
                <p className={`text-[14px] font-medium text-center ${isLight ? 'text-slate-500' : 'text-[#8E8E93]'}`}>
                  {col.emptyText}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {col.orders.map((order) => {
                  const locType = normalizeLocationType(order.locationType, order.tableNumber);
                  const isRoom = locType === 'room';
                  const isCounter = locType === 'counter';
                  const elapsedMins = Math.max(
                    0,
                    Math.floor((nowMs - Date.parse(order.createdAt)) / 60000),
                  );
                  const isUrgent = col.key !== 'ready' && elapsedMins >= 10;

                  const stageTheme =
                    col.key === 'received'
                      ? {
                          border: isCounter
                            ? 'border-[#FF9500]'
                            : isRoom
                              ? 'border-[#A855F7]'
                              : 'border-[#0A84FF]',
                          headerBg: isCounter
                            ? 'bg-[#D97706] text-white'
                            : isRoom
                              ? 'bg-[#9333EA] text-white'
                              : 'bg-[#0A84FF] text-white',
                          subText: 'text-white/85',
                          qtyBadge: isCounter
                            ? 'bg-[#D97706] text-white'
                            : isRoom
                              ? 'bg-[#9333EA] text-white'
                              : 'bg-[#0A84FF] text-white',
                        }
                      : col.key === 'preparing'
                        ? {
                            border: isUrgent ? 'border-[#FF453A]' : 'border-[#FF9F0A]',
                            headerBg: isUrgent ? 'bg-[#FF453A] text-white' : 'bg-[#FF9F0A] text-black',
                            subText: isUrgent ? 'text-white/90' : 'text-black/75',
                            qtyBadge: 'bg-[#FF9F0A] text-black',
                          }
                        : {
                            border: 'border-[#30D158]',
                            headerBg: 'bg-[#30D158] text-black',
                            subText: 'text-black/75',
                            qtyBadge: 'bg-[#30D158] text-black',
                          };

                  const customAccentHex =
                    col.key === 'received'
                      ? isRoom
                        ? roomColorPreset.hex
                        : tableColorPreset.hex
                      : undefined;

                  return (
                    <article
                      key={order.id}
                      style={customAccentHex ? { borderColor: customAccentHex } : undefined}
                      className={`border-2 ${stageTheme.border} rounded-[18px] overflow-hidden flex flex-col justify-between transition-all duration-300 ${
                        isLight
                          ? 'bg-white shadow-[0_6px_20px_rgba(0,0,0,0.08)]'
                          : 'bg-[#0B0B0E] shadow-[0_10px_28px_rgba(0,0,0,0.55)]'
                      } ${
                        order.id === newOrderId
                          ? 'ring-4 ring-[#64D2FF] shadow-[0_0_28px_rgba(10,132,255,0.6)]'
                          : ''
                      }`}
                    >
                      {/* High-Contrast Ticket Header */}
                      <div
                        style={customAccentHex ? { backgroundColor: customAccentHex } : undefined}
                        className={`px-4 py-3 flex items-center justify-between gap-3 ${stageTheme.headerBg}`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xl sm:text-2xl font-black tracking-[-0.02em] tabular-nums leading-none">
                              {order.orderChannel === 'counter_takeaway'
                                ? order.customerName
                                  ? `Takeaway · ${order.customerName}`
                                  : 'Takeaway'
                                : order.orderChannel === 'counter_dine_in'
                                  ? order.customerName
                                    ? `Counter · ${order.customerName}`
                                    : 'Counter'
                                  : formatLocationTitle(order.locationType, order.tableNumber)}
                            </span>
                            {(order.orderChannel === 'counter_takeaway' ||
                              order.orderChannel === 'counter_dine_in') && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-[#AF52DE] text-white">
                                {order.orderChannel === 'counter_takeaway' ? 'TAKEAWAY' : 'COUNTER'}
                              </span>
                            )}
                            <span
                              className={`px-2 py-0.5 rounded-md text-[12px] font-bold tabular-nums bg-black/20 ${
                                col.key === 'preparing' && !isUrgent
                                  ? 'text-black bg-black/10'
                                  : col.key === 'ready'
                                    ? 'text-black bg-black/10'
                                    : 'text-white'
                              }`}
                            >
                              {order.orderNumber}
                            </span>
                            {order.isSandbox && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-[#007AFF] text-white">
                                TEST · Preview
                              </span>
                            )}
                          </div>
                          <div className={`text-[12px] font-bold mt-1 ${stageTheme.subText}`}>
                            {order.orderChannel === 'counter_takeaway'
                              ? 'Pack for Counter Pickup · Paid'
                              : order.orderChannel === 'counter_dine_in'
                                ? 'Counter Walk-In · Paid'
                                : isRoom
                                  ? col.key === 'ready'
                                    ? 'Room Service Delivery'
                                    : 'Room Service Tray'
                                  : 'Dining Table'}
                          </div>
                        </div>

                        {col.key === 'ready' ? (
                          <span className="px-2.5 py-1 rounded-full bg-black/15 text-black text-[13px] font-extrabold tabular-nums shrink-0">
                            {formatLkr(order.subtotal)}
                          </span>
                        ) : (
                          <span
                            className={`px-2.5 py-1 rounded-full text-[13px] font-extrabold tabular-nums shrink-0 ${
                              isUrgent
                                ? 'bg-black text-[#FF453A]'
                                : col.key === 'preparing'
                                  ? 'bg-black/15 text-black'
                                  : 'bg-black/25 text-white'
                            }`}
                          >
                            {formatElapsed(order.createdAt)}
                            {col.key === 'received' ? ' ago' : ''}
                          </span>
                        )}
                      </div>

                      {/* Distance-Readable Ticket Items */}
                      <div className="p-4 flex-1">
                        <ul className="space-y-3">
                          {order.items.map((item) => (
                            <li key={item.id} className={isLight ? 'text-slate-950' : 'text-white'}>
                              <div className="flex items-start gap-2.5">
                                <span
                                  style={customAccentHex ? { backgroundColor: customAccentHex } : undefined}
                                  className={`inline-flex items-center justify-center min-w-[34px] h-7 px-2 rounded-lg text-[15px] font-black tabular-nums shrink-0 mt-0.5 ${stageTheme.qtyBadge}`}
                                >
                                  {item.quantity}×
                                </span>
                                <span
                                  className={`text-[17px] sm:text-[18px] font-bold leading-snug ${
                                    isLight ? 'text-slate-950' : 'text-white'
                                  }`}
                                >
                                  {item.name}
                                </span>
                              </div>
                              {item.selectedOptions.length > 0 && (
                                <div
                                  className={`text-[14px] font-medium pl-[44px] mt-1 ${
                                    isLight ? 'text-slate-600' : 'text-[#D1D1D6]'
                                  }`}
                                >
                                  {item.selectedOptions.map((o) => o.choiceLabel).join(', ')}
                                </div>
                              )}
                              {item.notes && (
                                <div
                                  className={`mt-1.5 ml-[44px] px-2.5 py-1.5 rounded-lg border-l-4 border-[#FF9F0A] text-[13px] font-bold ${
                                    isLight
                                      ? 'bg-[#FF9500]/12 text-[#7C3A00]'
                                      : 'bg-[#FF9F0A]/20 text-[#FFD60A]'
                                  }`}
                                >
                                  Note: {item.notes}
                                </div>
                              )}
                            </li>
                          ))}
                        </ul>

                        {order.customerNotes && (
                          <div
                            className={`mt-3 p-3 rounded-xl border-2 border-[#FF9F0A]/70 text-[14px] font-bold ${
                              isLight
                                ? 'bg-[#FF9500]/12 text-[#7C3A00]'
                                : 'bg-[#FF9F0A]/20 text-[#FFD60A]'
                            }`}
                          >
                            Customer note: {order.customerNotes}
                          </div>
                        )}
                      </div>

                      {/* Uniform Aligned Action Footer */}
                      <div className={`px-4 pb-4 pt-3 border-t mt-auto space-y-2 ${isLight ? 'border-black/8' : 'border-white/10'}`}>
                        {restaurant?.printerConfig?.enabled && (
                          <button
                            type="button"
                            onClick={() =>
                              void printThermalDocument(restaurant.printerConfig, {
                                kind: 'kot',
                                restaurantName: restaurant.name,
                                order,
                              }).catch((err) =>
                                setErrorMsg(
                                  err instanceof Error ? err.message : 'KOT thermal print failed.',
                                ),
                              )
                            }
                            className={`w-full h-9 px-3 rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ios-press ${
                              isLight
                                ? 'bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black'
                                : 'bg-white/10 hover:bg-white/16 text-white'
                            }`}
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Print KOT ({restaurant.printerConfig.paperWidth})</span>
                          </button>
                        )}
                        {col.key === 'received' &&
                          (canControlKitchen ? (
                            <div className="flex items-center gap-2.5">
                              <button
                                type="button"
                                disabled={busyOrderId === order.id}
                                onClick={() => updateOrderStatus(order.id, 'preparing')}
                                className="flex-1 h-12 px-4 rounded-full bg-[#0A84FF] hover:bg-[#0066D6] text-white text-[14px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 ios-press"
                              >
                                <Check className="w-4 h-4 stroke-[2.5]" />
                                Accept &amp; Cook
                              </button>
                              <button
                                type="button"
                                disabled={busyOrderId === order.id}
                                onClick={() => {
                                  setRejectTarget(order);
                                  setRejectReason('');
                                }}
                                className={`h-12 px-5 rounded-full border text-[14px] font-bold inline-flex items-center justify-center cursor-pointer disabled:opacity-60 ios-press ${
                                  isLight
                                    ? 'bg-[#FF3B30]/12 hover:bg-[#FF3B30]/20 border-[#FF3B30]/35 text-[#C81E1E]'
                                    : 'bg-[#FF453A]/20 hover:bg-[#FF453A]/30 border-[#FF453A]/50 text-[#FF6961]'
                                }`}
                              >
                                Reject
                              </button>
                            </div>
                          ) : (
                            <div
                              className={`w-full h-12 px-4 rounded-full border text-[13px] font-semibold inline-flex items-center justify-center ${
                                isLight
                                  ? 'bg-[#F2F2F7] border-black/10 text-slate-600'
                                  : 'bg-white/8 border-white/12 text-[#8E8E93]'
                              }`}
                            >
                              Kitchen Control Only
                            </div>
                          ))}

                        {col.key === 'preparing' &&
                          (canControlKitchen ? (
                            <div className="flex items-center gap-2.5">
                              <button
                                type="button"
                                disabled={busyOrderId === order.id}
                                onClick={() => updateOrderStatus(order.id, 'ready')}
                                className={`flex-1 h-12 px-4 rounded-full text-[14px] font-extrabold inline-flex items-center justify-center cursor-pointer disabled:opacity-60 ios-press ${
                                  isLight
                                    ? 'bg-[#16A34A] hover:bg-[#15803D] text-white'
                                    : 'bg-[#30D158] hover:bg-[#4CD964] text-black'
                                }`}
                              >
                                Mark Ready · Alert Waiter
                              </button>
                              <button
                                type="button"
                                disabled={busyOrderId === order.id}
                                onClick={() => {
                                  setRejectTarget(order);
                                  setRejectReason('');
                                }}
                                className={`h-12 px-5 rounded-full border text-[14px] font-bold inline-flex items-center justify-center cursor-pointer disabled:opacity-60 ios-press ${
                                  isLight
                                    ? 'bg-[#FF3B30]/12 hover:bg-[#FF3B30]/20 border-[#FF3B30]/35 text-[#C81E1E]'
                                    : 'bg-[#FF453A]/20 hover:bg-[#FF453A]/30 border-[#FF453A]/50 text-[#FF6961]'
                                }`}
                              >
                                Reject
                              </button>
                            </div>
                          ) : (
                            <div
                              className={`w-full h-12 px-4 rounded-full border text-[13px] font-semibold inline-flex items-center justify-center ${
                                isLight
                                  ? 'bg-[#F2F2F7] border-black/10 text-slate-600'
                                  : 'bg-white/8 border-white/12 text-[#8E8E93]'
                              }`}
                            >
                              Kitchen Control Only
                            </div>
                          ))}

                        {col.key === 'ready' &&
                          (canMarkServed ? (
                            <button
                              type="button"
                              disabled={busyOrderId === order.id}
                              onClick={() => updateOrderStatus(order.id, 'served')}
                              className={`w-full h-12 px-4 rounded-full text-[14px] font-extrabold inline-flex items-center justify-center cursor-pointer disabled:opacity-60 ios-press ${
                                isLight
                                  ? '!bg-black hover:!bg-black/85 !text-white'
                                  : '!bg-white hover:!bg-[#E5E5EA] !text-black'
                              }`}
                            >
                              {isRoom ? 'Mark Delivered to Room' : 'Mark Served'}
                            </button>
                          ) : (
                            <div
                              className={`w-full h-12 px-4 rounded-full border text-[13px] font-semibold inline-flex items-center justify-center ${
                                isLight
                                  ? 'bg-[#F2F2F7] border-black/10 text-slate-600'
                                  : 'bg-white/8 border-white/12 text-[#8E8E93]'
                              }`}
                            >
                              Waiting for Waiter Pickup
                            </div>
                          ))}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
          );
        })}
      </main>

      {/* Reject Order Modal */}
      {rejectTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Reject order"
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
        >
          <div
            className={`border rounded-xl max-w-md w-full p-6 ${
              isLight ? 'bg-white border-black/10 text-slate-950' : 'bg-slate-900 border-slate-800 text-white'
            }`}
          >
            <div className="flex items-center justify-between mb-3">
              <h2 className={`text-base font-bold ${isLight ? 'text-slate-950' : 'text-white'}`}>
                Reject {rejectTarget.orderNumber} (
                {formatLocationTitle(rejectTarget.locationType, rejectTarget.tableNumber)})
              </h2>
              <button
                type="button"
                aria-label="Close reject dialog"
                onClick={() => setRejectTarget(null)}
                className={`p-1.5 cursor-pointer ${isLight ? 'text-slate-500 hover:text-slate-950' : 'text-slate-400 hover:text-white'}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <label
              htmlFor="reject-reason-input"
              className={`block text-xs font-medium mb-1.5 ${isLight ? 'text-slate-600' : 'text-slate-300'}`}
            >
              Reason shown in order history
            </label>
            <input
              id="reject-reason-input"
              type="text"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Ingredient out of stock"
              className={`w-full h-11 px-3 rounded-lg border text-sm mb-4 focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                isLight
                  ? 'bg-[#F2F2F7] border-black/10 text-slate-950'
                  : 'bg-slate-950 border-slate-700 text-white'
              }`}
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className={`px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                  isLight ? 'text-slate-700 hover:bg-[#F2F2F7]' : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={rejectReason.trim().length < 3 || busyOrderId === rejectTarget.id}
                onClick={() =>
                  updateOrderStatus(rejectTarget.id, 'cancelled', rejectReason)
                }
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
              >
                Confirm Rejection
              </button>
            </div>
          </div>
        </div>
      )}
      {ownerGuardModal}
    </div>
  );
}
