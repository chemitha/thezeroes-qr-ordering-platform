import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Check,
  ChefHat,
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  canStaffAccessLocation,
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
import { playKitchenChime } from '../utils/sound';

interface WorkspaceResponse {
  restaurant: Restaurant;
  currentUser?: StaffUser | null;
  orders: Order[];
}

interface KitchenDashboardProps {
  session: AuthSession;
  onNavigate: (path: string) => void;
  onLogout: () => void;
  theme?: ThemePreference;
  onToggleTheme?: (next: ThemePreference) => void;
}

export function KitchenDashboard({
  session,
  onNavigate,
  onLogout,
  theme = 'dark',
  onToggleTheme,
}: KitchenDashboardProps) {
  const [restaurant, setRestaurant] = useState<Restaurant | null>(session.restaurant);
  const [currentUser, setCurrentUser] = useState<StaffUser>(session.user);
  const [orders, setOrders] = useState<Order[]>([]);
  const [channelTab, setChannelTab] = useState<'all' | ServiceLocationType>('all');
  const [loading, setLoading] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<Order | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const { guardAction, ownerGuardModal } = useOwnerActionGuard({
    scope: 'kds',
    isOwner: session.user.role === 'restaurant_owner',
    theme: 'dark',
  });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [incomingPulse, setIncomingPulse] = useState(0);
  const [incomingRipple, setIncomingRipple] = useState(false);
  const [newOrderId, setNewOrderId] = useState<string | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 10_000);
    return () => window.clearInterval(id);
  }, []);

  const loadWorkspace = useCallback(async () => {
    try {
      const res = await apiRequest<WorkspaceResponse>('/api/tenant/workspace', {
        token: session.token,
      });
      setRestaurant(res.restaurant);
      if (res.currentUser) {
        setCurrentUser(res.currentUser);
      }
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

  const activeMode = resolveEffectiveServiceMode(
    restaurant?.provisionedServiceMode,
    restaurant?.activeServiceMode,
  );
  const effectiveScope =
    currentUser.role === 'restaurant_owner'
      ? activeMode === 'tables'
        ? 'tables'
        : activeMode === 'rooms'
          ? 'rooms'
          : 'both'
      : getEffectiveStaffScope(currentUser.serviceScope, activeMode);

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

  useRestaurantSocket({ mode: 'staff', token: session.token }, handleWsEvent);

  const executeOrderStatus = async (
    orderId: string,
    status: OrderStatus,
    cancelReason?: string,
  ) => {
    setBusyOrderId(orderId);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ order: Order }>(
        `/api/tenant/orders/${encodeURIComponent(orderId)}/status`,
        {
          method: 'PATCH',
          token: session.token,
          body: { status, cancelReason },
        },
      );
      setOrders((prev) => prev.map((o) => (o.id === res.order.id ? res.order : o)));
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
        currentUser.role,
        currentUser.serviceScope,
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

  const formatElapsed = (iso: string) => {
    const mins = Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 60000));
    return `${mins}m`;
  };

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

  return (
    <div className="min-h-screen bg-[#000000] text-white flex flex-col">
      {/* Top KDS Control Header (Dark Liquid Glass) */}
      <header className="border-b-[0.5px] border-white/12 bg-[#1C1C1E]/85 backdrop-blur-xl px-5 h-16 flex items-center justify-between gap-4 sticky top-0 z-20 ios-chrome">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() =>
              window.history.length > 1 ? window.history.back() : onNavigate('/')
            }
            aria-label="Exit kitchen display"
            className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center text-white shrink-0 cursor-pointer ios-press"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2.5 min-w-0">
            <ChefHat className="w-5 h-5 text-[#0A84FF] shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-bold text-white truncate">
                  {stationTitle}
                </h1>
                {!canControlKitchen && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[10px] font-bold uppercase tracking-wide shrink-0">
                    View Only
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 truncate">
                {receivedOrders.length} incoming · {preparingOrders.length} preparing ·{' '}
                {readyOrders.length} ready
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onToggleTheme && (
            <ThemeSwitch
              compact
              theme={theme}
              onToggle={onToggleTheme}
              className="!bg-slate-800 hover:!bg-slate-700 !text-white border border-slate-700"
            />
          )}
          <PushToggleButton
            mode={{ kind: 'staff', token: session.token, staffRole: 'kitchen' }}
            dark
            compact
          />

          <button
            type="button"
            onClick={() => {
              const next = !soundEnabled;
              setSoundEnabled(next);
              if (next) playKitchenChime();
            }}
            className={`h-10 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              soundEnabled
                ? 'bg-slate-800 border-slate-700 text-white'
                : 'bg-slate-950 border-slate-800 text-slate-400'
            }`}
          >
            {soundEnabled ? (
              <Volume2 className="w-4 h-4 text-blue-400" />
            ) : (
              <VolumeX className="w-4 h-4" />
            )}
            <span className="hidden sm:inline">
              {soundEnabled ? 'Sound On' : 'Muted'}
            </span>
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="Toggle tablet fullscreen"
            className="h-10 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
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

          <button
            type="button"
            onClick={() => onNavigate('/waiter')}
            className="h-10 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 cursor-pointer whitespace-nowrap"
          >
            Waiter View
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="h-10 px-3 rounded-lg border border-slate-700 hover:bg-slate-800 text-xs font-medium text-slate-300 cursor-pointer whitespace-nowrap"
          >
            Sign Out
          </button>
        </div>
      </header>

      {/* Station Scope & Channel Separation Bar */}
      <div className="border-b-[0.5px] border-white/10 bg-[#1C1C1E]/60 px-5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        {effectiveScope === 'both' ? (
          <>
            <div
              role="group"
              aria-label="Kitchen station channel filter"
              className="inline-flex items-center p-1 bg-white/8 rounded-full"
            >
              {(
                [
                  { id: 'all', label: `All Stations (${tableLiveCount + roomLiveCount})` },
                  { id: 'table', label: `Dining Tables (${tableLiveCount})` },
                  { id: 'room', label: `Hotel Rooms (${roomLiveCount})` },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setChannelTab(opt.id)}
                  className={`h-8 px-3.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    channelTab === opt.id
                      ? opt.id === 'room'
                        ? 'bg-[#64D2FF] text-black'
                        : 'bg-[#0A84FF] text-white'
                      : 'text-[#EBEBF5]/60 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <span className="text-xs text-slate-400">
              Blue = Dining Table · Purple = Hotel Room Tray
            </span>
          </>
        ) : effectiveScope === 'none' ? (
          <div className="text-xs font-semibold text-amber-300">
            Your login is assigned to {formatStaffScopeLabel(currentUser.serviceScope)}, which is inactive under {formatServiceModeLabel(activeMode)}.
          </div>
        ) : (
          <div className="flex items-center justify-between w-full text-xs">
            <span className="font-semibold text-sky-300">
              Dedicated Station: {effectiveScope === 'rooms' ? 'Hotel Rooms Only (Dining table tickets excluded)' : 'Dining Tables Only (Hotel room tickets excluded)'}
            </span>
            <span className="text-slate-400">
              Signed in as {currentUser.name}
            </span>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="mx-5 mt-4 px-4 py-3 rounded-lg bg-red-950 border border-red-800 text-sm text-red-200">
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
              countClass: 'bg-[#0A84FF]/20 text-[#409CFF] border border-[#0A84FF]/40',
            },
            {
              key: 'preparing',
              title: 'Preparing Now',
              countLabel: `${preparingOrders.length} active`,
              emptyText: 'No dishes currently cooking.',
              orders: preparingOrders,
              countClass: 'bg-[#FF9F0A]/20 text-[#FFB340] border border-[#FF9F0A]/40',
            },
            {
              key: 'ready',
              title: 'Ready for Waiter',
              countLabel: `${readyOrders.length} waiting`,
              emptyText: 'No completed orders waiting pickup.',
              orders: readyOrders,
              countClass: 'bg-[#30D158]/20 text-[#32D74B] border border-[#30D158]/40',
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
                  : 'border-white/12';

          const dynamicCountClass = isHighRush
            ? 'bg-[#FF453A] text-white border border-[#FF6961] shadow-[0_0_16px_rgba(255,69,58,0.5)]'
            : isWarmRush
              ? 'bg-[#FF9F0A] text-black border border-[#FFB340]'
              : col.countClass;

          return (
          <section
            key={col.key}
            className={`relative overflow-hidden bg-[#161618] border-2 ${sectionUrgencyClass} rounded-[22px] p-4 flex flex-col transition-all duration-300`}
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

            <div className="flex items-center justify-between pb-3 mb-4 border-b border-white/12">
              <div className="flex items-center gap-2">
                <h2 className="text-[17px] font-extrabold text-white tracking-[-0.01em]">
                  {col.title}
                </h2>
                {isHighRush && (
                  <span className="px-2 py-0.5 rounded-full bg-[#FF453A]/20 text-[#FF6961] text-[10px] font-black uppercase tracking-wider">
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

            {loading && col.key === 'received' ? (
              <div className="h-44 bg-white/6 rounded-[18px] animate-pulse" />
            ) : col.orders.length === 0 ? (
              <div className="flex-1 flex items-center justify-center py-12">
                <p className="text-[14px] font-medium text-[#8E8E93] text-center">
                  {col.emptyText}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {col.orders.map((order) => {
                  const isRoom =
                    normalizeLocationType(order.locationType, order.tableNumber) === 'room';
                  const elapsedMins = Math.max(
                    0,
                    Math.floor((nowMs - Date.parse(order.createdAt)) / 60000),
                  );
                  const isUrgent = col.key !== 'ready' && elapsedMins >= 10;

                  const stageTheme =
                    col.key === 'received'
                      ? {
                          border: isRoom ? 'border-[#A855F7]' : 'border-[#0A84FF]',
                          headerBg: isRoom ? 'bg-[#9333EA] text-white' : 'bg-[#0A84FF] text-white',
                          subText: 'text-white/85',
                          qtyBadge: isRoom ? 'bg-[#9333EA] text-white' : 'bg-[#0A84FF] text-white',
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

                  return (
                    <article
                      key={order.id}
                      className={`bg-[#0B0B0E] border-2 ${stageTheme.border} rounded-[18px] overflow-hidden flex flex-col justify-between shadow-[0_10px_28px_rgba(0,0,0,0.55)] transition-all duration-300 ${
                        order.id === newOrderId
                          ? 'ring-4 ring-[#64D2FF] shadow-[0_0_28px_rgba(10,132,255,0.6)]'
                          : ''
                      }`}
                    >
                      {/* High-Contrast Ticket Header */}
                      <div
                        className={`px-4 py-3 flex items-center justify-between gap-3 ${stageTheme.headerBg}`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xl sm:text-2xl font-black tracking-[-0.02em] tabular-nums leading-none">
                              {formatLocationTitle(order.locationType, order.tableNumber)}
                            </span>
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
                          </div>
                          <div className={`text-[12px] font-bold mt-1 ${stageTheme.subText}`}>
                            {isRoom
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
                            <li key={item.id} className="text-white">
                              <div className="flex items-start gap-2.5">
                                <span
                                  className={`inline-flex items-center justify-center min-w-[34px] h-7 px-2 rounded-lg text-[15px] font-black tabular-nums shrink-0 mt-0.5 ${stageTheme.qtyBadge}`}
                                >
                                  {item.quantity}×
                                </span>
                                <span className="text-[17px] sm:text-[18px] font-bold leading-snug text-white">
                                  {item.name}
                                </span>
                              </div>
                              {item.selectedOptions.length > 0 && (
                                <div className="text-[14px] font-medium text-[#D1D1D6] pl-[44px] mt-1">
                                  {item.selectedOptions.map((o) => o.choiceLabel).join(', ')}
                                </div>
                              )}
                              {item.notes && (
                                <div className="mt-1.5 ml-[44px] px-2.5 py-1.5 rounded-lg bg-[#FF9F0A]/20 border-l-4 border-[#FF9F0A] text-[13px] font-bold text-[#FFD60A]">
                                  Note: {item.notes}
                                </div>
                              )}
                            </li>
                          ))}
                        </ul>

                        {order.customerNotes && (
                          <div className="mt-3 p-3 rounded-xl bg-[#FF9F0A]/20 border-2 border-[#FF9F0A]/70 text-[14px] font-bold text-[#FFD60A]">
                            Customer note: {order.customerNotes}
                          </div>
                        )}
                      </div>

                      {/* Uniform Aligned Action Footer */}
                      <div className="px-4 pb-4 pt-3 border-t border-white/10 mt-auto">
                        {col.key === 'received' &&
                          (canControlKitchen ? (
                            <div className="flex items-center gap-2.5">
                              <button
                                type="button"
                                disabled={busyOrderId === order.id}
                                onClick={() => updateOrderStatus(order.id, 'preparing')}
                                className="flex-1 h-12 px-4 rounded-full bg-[#0A84FF] hover:bg-[#3399FF] text-white text-[14px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 ios-press"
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
                                className="h-12 px-5 rounded-full bg-[#FF453A]/20 hover:bg-[#FF453A]/30 border border-[#FF453A]/50 text-[14px] font-bold text-[#FF6961] inline-flex items-center justify-center cursor-pointer disabled:opacity-60 ios-press"
                              >
                                Reject
                              </button>
                            </div>
                          ) : (
                            <div className="w-full h-12 px-4 rounded-full bg-white/8 border border-white/12 text-[#8E8E93] text-[13px] font-semibold inline-flex items-center justify-center">
                              Kitchen Control Only
                            </div>
                          ))}

                        {col.key === 'preparing' &&
                          (canControlKitchen ? (
                            <button
                              type="button"
                              disabled={busyOrderId === order.id}
                              onClick={() => updateOrderStatus(order.id, 'ready')}
                              className="w-full h-12 px-4 rounded-full bg-[#30D158] hover:bg-[#4CD964] text-black text-[14px] font-extrabold inline-flex items-center justify-center cursor-pointer disabled:opacity-60 ios-press"
                            >
                              Mark Ready · Alert Waiter
                            </button>
                          ) : (
                            <div className="w-full h-12 px-4 rounded-full bg-white/8 border border-white/12 text-[#8E8E93] text-[13px] font-semibold inline-flex items-center justify-center">
                              Kitchen Control Only
                            </div>
                          ))}

                        {col.key === 'ready' &&
                          (canMarkServed ? (
                            <button
                              type="button"
                              disabled={busyOrderId === order.id}
                              onClick={() => updateOrderStatus(order.id, 'served')}
                              className="w-full h-12 px-4 rounded-full bg-white hover:bg-[#E5E5EA] text-black text-[14px] font-extrabold inline-flex items-center justify-center cursor-pointer disabled:opacity-60 ios-press"
                            >
                              {isRoom ? 'Mark Delivered to Room' : 'Mark Served'}
                            </button>
                          ) : (
                            <div className="w-full h-12 px-4 rounded-full bg-white/8 border border-white/12 text-[#8E8E93] text-[13px] font-semibold inline-flex items-center justify-center">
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
          <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-bold text-white">
                Reject {rejectTarget.orderNumber} (
                {formatLocationTitle(rejectTarget.locationType, rejectTarget.tableNumber)})
              </h2>
              <button
                type="button"
                aria-label="Close reject dialog"
                onClick={() => setRejectTarget(null)}
                className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <label
              htmlFor="reject-reason-input"
              className="block text-xs font-medium text-slate-300 mb-1.5"
            >
              Reason shown in order history
            </label>
            <input
              id="reject-reason-input"
              type="text"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Ingredient out of stock"
              className="w-full h-11 px-3 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white mb-4 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-300 hover:bg-slate-800 cursor-pointer"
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
