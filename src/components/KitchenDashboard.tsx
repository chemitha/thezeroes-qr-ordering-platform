import { useCallback, useEffect, useState } from 'react';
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
  WsEvent,
} from '../shared/types';
import { apiRequest, useRestaurantSocket } from '../utils/api';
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
}

export function KitchenDashboard({
  session,
  onNavigate,
  onLogout,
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
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  const updateOrderStatus = async (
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

  const receivedOrders = scopedOrders.filter((o) => o.status === 'received');
  const preparingOrders = scopedOrders.filter((o) => o.status === 'preparing');
  const readyOrders = scopedOrders.filter((o) => o.status === 'ready');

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
    const mins = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60000));
    return `${mins}m`;
  };

  const stationTitle =
    effectiveScope === 'tables'
      ? `${restaurant?.name ?? 'Kitchen'} · Dining Floor KDS`
      : effectiveScope === 'rooms'
        ? `${restaurant?.name ?? 'Kitchen'} · Room Service KDS`
        : `${restaurant?.name ?? 'Kitchen'} · KDS`;

  return (
    <div className="min-h-screen bg-[#000000] text-white flex flex-col">
      {/* Top KDS Control Header (Dark Liquid Glass) */}
      <header className="border-b-[0.5px] border-white/12 bg-[#1C1C1E]/85 backdrop-blur-xl px-5 h-16 flex items-center justify-between gap-4 sticky top-0 z-20 ios-chrome">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            aria-label="Exit kitchen display"
            className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center text-white shrink-0 cursor-pointer ios-press"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2.5 min-w-0">
            <ChefHat className="w-5 h-5 text-[#0A84FF] shrink-0" />
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-white truncate">
                {stationTitle}
              </h1>
              <p className="text-xs text-slate-400 truncate">
                {receivedOrders.length} incoming · {preparingOrders.length} preparing ·{' '}
                {readyOrders.length} ready
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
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
              Blue border = Dining Table · Sky border = Hotel Room Tray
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
      <main className="flex-1 p-5 grid lg:grid-cols-3 gap-5 items-start">
        {/* Column 1: Incoming Orders */}
        <section className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-800">
            <h2 className="text-sm font-bold text-white">Incoming Queue</h2>
            <span className="font-mono text-xs font-bold text-blue-400 tabular-nums">
              {receivedOrders.length} {receivedOrders.length === 1 ? 'order' : 'orders'}
            </span>
          </div>

          {loading ? (
            <div className="h-40 bg-slate-800 rounded-lg animate-pulse" />
          ) : receivedOrders.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              No incoming orders waiting acceptance.
            </p>
          ) : (
            <div className="space-y-3">
              {receivedOrders.map((order) => {
                const isRoom =
                  normalizeLocationType(order.locationType, order.tableNumber) === 'room';
                return (
                  <article
                    key={order.id}
                    className={`bg-slate-950 rounded-xl p-4 border ${
                      isRoom ? 'border-sky-400/60' : 'border-blue-500/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-lg font-extrabold text-white tabular-nums">
                            {formatLocationTitle(order.locationType, order.tableNumber)}
                          </span>
                          <span className="font-mono text-xs text-slate-400 tabular-nums">
                            {order.orderNumber}
                          </span>
                        </div>
                        <div
                          className={`text-[11px] font-semibold mt-0.5 ${
                            isRoom ? 'text-sky-400' : 'text-slate-400'
                          }`}
                        >
                          {isRoom ? 'Room Service Tray' : 'Dining Table'}
                        </div>
                      </div>
                      <span className="font-mono text-xs font-semibold text-blue-400 tabular-nums shrink-0">
                        {formatElapsed(order.createdAt)} ago
                      </span>
                    </div>

                  <ul className="space-y-2 mb-3">
                    {order.items.map((item) => (
                      <li key={item.id} className="text-sm text-slate-100">
                        <div className="font-semibold">
                          <span className="font-mono text-blue-400 tabular-nums mr-1.5">
                            {item.quantity}×
                          </span>
                          {item.name}
                        </div>
                        {item.selectedOptions.length > 0 && (
                          <div className="text-xs text-slate-400 pl-5">
                            {item.selectedOptions.map((o) => o.choiceLabel).join(', ')}
                          </div>
                        )}
                        {item.notes && (
                          <div className="text-xs text-amber-300 pl-5 mt-0.5">
                            Note: {item.notes}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>

                  {order.customerNotes && (
                    <div className="mb-3 p-2.5 rounded-lg bg-amber-950/60 border border-amber-700/50 text-xs text-amber-200">
                      Customer note: {order.customerNotes}
                    </div>
                  )}

                  <div className="flex items-center gap-2 pt-3 border-t-[0.5px] border-white/10">
                    <button
                      type="button"
                      disabled={busyOrderId === order.id}
                      onClick={() => updateOrderStatus(order.id, 'preparing')}
                      className="flex-1 min-h-[44px] px-4 rounded-full bg-[#0A84FF] hover:bg-[#3399FF] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 ios-press"
                    >
                      <Check className="w-4 h-4" />
                      Accept &amp; Cook
                    </button>
                    <button
                      type="button"
                      disabled={busyOrderId === order.id}
                      onClick={() => {
                        setRejectTarget(order);
                        setRejectReason('');
                      }}
                      className="min-h-[44px] px-4 rounded-full bg-[#FF453A]/15 hover:bg-[#FF453A]/25 text-xs font-semibold text-[#FF453A] cursor-pointer ios-press"
                    >
                      Reject
                    </button>
                  </div>
                </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Column 2: Preparing */}
        <section className="bg-[#1C1C1E] border border-white/8 rounded-[22px] p-4">
          <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-800">
            <h2 className="text-sm font-bold text-white">Preparing Now</h2>
            <span className="font-mono text-xs font-bold text-amber-400 tabular-nums">
              {preparingOrders.length} active
            </span>
          </div>

          {preparingOrders.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              No dishes currently cooking.
            </p>
          ) : (
            <div className="space-y-3">
              {preparingOrders.map((order) => {
                const isRoom =
                  normalizeLocationType(order.locationType, order.tableNumber) === 'room';
                return (
                  <article
                    key={order.id}
                    className="bg-slate-950 border border-amber-500/40 rounded-xl p-4"
                  >
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-lg font-extrabold text-white tabular-nums">
                            {formatLocationTitle(order.locationType, order.tableNumber)}
                          </span>
                          <span className="font-mono text-xs text-slate-400 tabular-nums">
                            {order.orderNumber}
                          </span>
                        </div>
                        <div
                          className={`text-[11px] font-semibold mt-0.5 ${
                            isRoom ? 'text-sky-400' : 'text-slate-400'
                          }`}
                        >
                          {isRoom ? 'Room Service Tray' : 'Dining Table'}
                        </div>
                      </div>
                      <span className="font-mono text-xs font-semibold text-amber-400 tabular-nums shrink-0">
                        {formatElapsed(order.createdAt)}
                      </span>
                    </div>

                  <ul className="space-y-2 mb-3">
                    {order.items.map((item) => (
                      <li key={item.id} className="text-sm text-slate-100">
                        <div className="font-semibold">
                          <span className="font-mono text-amber-400 tabular-nums mr-1.5">
                            {item.quantity}×
                          </span>
                          {item.name}
                        </div>
                        {item.selectedOptions.length > 0 && (
                          <div className="text-xs text-slate-400 pl-5">
                            {item.selectedOptions.map((o) => o.choiceLabel).join(', ')}
                          </div>
                        )}
                        {item.notes && (
                          <div className="text-xs text-amber-300 pl-5 mt-0.5">
                            Note: {item.notes}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>

                  {order.customerNotes && (
                    <div className="mb-3 p-2.5 rounded-lg bg-amber-950/60 border border-amber-700/50 text-xs text-amber-200">
                      Customer note: {order.customerNotes}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={busyOrderId === order.id}
                    onClick={() => updateOrderStatus(order.id, 'ready')}
                    className="w-full min-h-[44px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    Mark Ready · Alert Waiter
                  </button>
                </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Column 3: Ready for Pickup */}
        <section className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-800">
            <h2 className="text-sm font-bold text-white">Ready for Waiter</h2>
            <span className="font-mono text-xs font-bold text-emerald-400 tabular-nums">
              {readyOrders.length} waiting
            </span>
          </div>

          {readyOrders.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              No completed orders waiting pickup.
            </p>
          ) : (
            <div className="space-y-3">
              {readyOrders.map((order) => {
                const isRoom =
                  normalizeLocationType(order.locationType, order.tableNumber) === 'room';
                return (
                  <article
                    key={order.id}
                    className="bg-slate-950 border border-emerald-500/40 rounded-xl p-4"
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-lg font-extrabold text-white tabular-nums">
                            {formatLocationTitle(order.locationType, order.tableNumber)}
                          </span>
                          <span className="font-mono text-xs text-slate-400 tabular-nums">
                            {order.orderNumber}
                          </span>
                        </div>
                        <div
                          className={`text-[11px] font-semibold mt-0.5 ${
                            isRoom ? 'text-sky-400' : 'text-slate-400'
                          }`}
                        >
                          {isRoom ? 'Room Service Delivery' : 'Dining Table'}
                        </div>
                      </div>
                      <span className="font-mono text-xs font-semibold text-emerald-400 tabular-nums shrink-0">
                        {formatLkr(order.subtotal)}
                      </span>
                    </div>

                    <p className="text-xs text-slate-300 mb-3">
                      {order.items.map((i) => `${i.quantity}× ${i.name}`).join(' · ')}
                    </p>

                    <button
                      type="button"
                      disabled={busyOrderId === order.id}
                      onClick={() => updateOrderStatus(order.id, 'served')}
                      className="w-full min-h-[44px] px-4 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {isRoom ? 'Mark Delivered to Room' : 'Mark Served'}
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>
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
    </div>
  );
}
