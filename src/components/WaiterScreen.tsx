import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  CheckCircle2,
  KeyRound,
  Printer,
  Receipt,
  RotateCw,
  ShieldCheck,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import { LocalHubTopBanner } from './LocalHubTopBanner';
import { LocalSyncGuardModal } from './LocalSyncGuardModal';
import { LocalSyncStatusBadge } from './LocalSyncStatusBadge';
import { ButtonSpinner } from './ui/ButtonSpinner';
import {
  calculateFinalBill,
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
  CafeTable,
  LocalSyncGuardState,
  Order,
  Restaurant,
  ServiceLocationType,
  StaffUser,
  TableAccessRequest,
  TableRequest,
  TableSession,
  ThemePreference,
  WsEvent,
} from '../shared/types';
import { apiRequest, useRestaurantSocket } from '../utils/api';
import { useOwnerActionGuard } from './OwnerActionGuard';
import { playWaiterChime } from '../utils/sound';
import { IosSheet } from './IosSheet';
import { PushToggleButton } from './PushToggleButton';
import { ThemeSwitch } from './ui/ThemeSwitch';
import { CountBubble } from './ui/CountBubble';
import { OfflineSyncPill } from './ui/OfflineSyncPill';
import { offlineAwareRequest } from '../utils/offlineQueue';
import { WaiterBoardSkeleton } from './ui/RoleSkeletons';
import { UniversalProfileMenu } from './ui/UniversalProfileMenu';
import { printThermalDocument } from '../utils/thermalPrinter';

interface WorkspaceResponse {
  restaurant: Restaurant;
  currentUser?: StaffUser | null;
  tables?: CafeTable[];
  orders: Order[];
  tableRequests: TableRequest[];
  tableSessions?: TableSession[];
  tableAccessRequests?: TableAccessRequest[];
  localSyncGuard?: LocalSyncGuardState | null;
}

interface WaiterScreenProps {
  session: AuthSession;
  onNavigate: (path: string) => void;
  onLogout: () => void;
  theme?: ThemePreference;
  onToggleTheme?: (next: ThemePreference) => void;
  embeddedInSandbox?: boolean;
  previewStaff?: StaffUser | null;
}

export function WaiterScreen({
  session,
  onNavigate,
  onLogout,
  theme = 'light',
  onToggleTheme,
  embeddedInSandbox = false,
  previewStaff = null,
}: WaiterScreenProps) {
  const [restaurant, setRestaurant] = useState<Restaurant | null>(session.restaurant);
  const [currentUser, setCurrentUser] = useState<StaffUser>(session.user);
  const [orders, setOrders] = useState<Order[]>([]);
  const [tables, setTables] = useState<CafeTable[]>([]);
  const [requests, setRequests] = useState<TableRequest[]>([]);
  const [tableSessions, setTableSessions] = useState<TableSession[]>([]);
  const [accessRequests, setAccessRequests] = useState<TableAccessRequest[]>([]);
  const [pinInputs, setPinInputs] = useState<Record<string, string>>({});
  const [selectedSession, setSelectedSession] = useState<TableSession | null>(null);
  const [resetPinTarget, setResetPinTarget] = useState<TableSession | null>(null);
  const [resetPinBusy, setResetPinBusy] = useState(false);
  const [resetPinResult, setResetPinResult] = useState<{
    tableLabel: string;
    pinCode: string;
    kickedCount: number;
  } | null>(null);

  const handleConfirmResetPin = async () => {
    if (!resetPinTarget) return;
    try {
      setResetPinBusy(true);
      const res = await apiRequest<{
        session: TableSession;
        pinCode: string;
        kickedCount: number;
      }>(`/api/tenant/table-sessions/${resetPinTarget.id}/reset-pin`, {
        method: 'POST',
        token: session.token,
      });
      setTableSessions((prev) =>
        prev.map((s) => (s.id === res.session.id ? res.session : s)),
      );
      setResetPinResult({
        tableLabel: formatLocationTitle(resetPinTarget.locationType, resetPinTarget.tableNumber),
        pinCode: res.pinCode,
        kickedCount: res.kickedCount,
      });
      setResetPinTarget(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not reset PIN.');
    } finally {
      setResetPinBusy(false);
    }
  };
  const [settleMethod, setSettleMethod] = useState<'cash' | 'card' | 'split' | null>(null);
  const [settleCashInput, setSettleCashInput] = useState('');

  useEffect(() => {
    setSettleMethod(null);
    setSettleCashInput('');
  }, [selectedSession?.id]);
  const [cancelReqOrder, setCancelReqOrder] = useState<Order | null>(null);
  const [cancelReqReason, setCancelReqReason] = useState('Guest changed mind');
  const [cancelReqCustom, setCancelReqCustom] = useState('');
  const [cancelReqBusy, setCancelReqBusy] = useState(false);
  const [channelTab, setChannelTab] = useState<'all' | ServiceLocationType>(() => {
    try {
      const saved = sessionStorage.getItem('tz_tab_waiter');
      if (saved === 'all' || saved === 'table' || saved === 'room') return saved;
    } catch {
      // ignore storage errors
    }
    return 'all';
  });

  useEffect(() => {
    try {
      sessionStorage.setItem('tz_tab_waiter', channelTab);
    } catch {
      // ignore storage errors
    }
  }, [channelTab]);
  const [loading, setLoading] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const soundEnabledRef = useRef(true);
  soundEnabledRef.current = soundEnabled;
  const seenWaiterAlertKeysRef = useRef<Set<string> | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [localSyncGuard, setLocalSyncGuard] = useState<LocalSyncGuardState | null>(null);
  const mutationSeqRef = useRef(0);
  const lastMutationAtRef = useRef(0);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);
  const { guardAction, ownerGuardModal } = useOwnerActionGuard({
    scope: 'waiter',
    isOwner: session.user.role === 'restaurant_owner' && !embeddedInSandbox,
    theme: 'light',
  });

  const loadData = useCallback(async () => {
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
      const alertKeys = new Set<string>();
      for (const o of res.orders) {
        if (o.status === 'ready') alertKeys.add(`ready:${o.id}`);
      }
      for (const rq of res.tableRequests) {
        if (rq.status === 'open') alertKeys.add(`call:${rq.id}`);
      }
      for (const ar of res.tableAccessRequests ?? []) {
        if (ar.status === 'pending') alertKeys.add(`pin:${ar.id}`);
      }
      if (seenWaiterAlertKeysRef.current !== null && soundEnabledRef.current) {
        let hasNew = false;
        for (const key of alertKeys) {
          if (!seenWaiterAlertKeysRef.current.has(key)) {
            hasNew = true;
            break;
          }
        }
        if (hasNew) playWaiterChime();
      }
      seenWaiterAlertKeysRef.current = alertKeys;
      setOrders(res.orders);
      setTables(res.tables ?? []);
      setRequests(res.tableRequests);
      setTableSessions(res.tableSessions ?? []);
      setAccessRequests(res.tableAccessRequests ?? []);
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load waiter queue.');
    } finally {
      setLoading(false);
    }
  }, [session.token]);

  useEffect(() => {
    loadData();
  }, [loadData]);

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
        setOrders((prev) =>
          prev.some((o) => o.id === order.id) ? prev : [order, ...prev],
        );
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
        if (updated.status === 'ready' && soundEnabled) {
          playWaiterChime();
        }
      } else if (event.type === 'table_request:created') {
        const req = event.payload.request;
        if (
          !canStaffAccessLocation(
            currentUser.role,
            currentUser.serviceScope,
            req.locationType,
            activeMode,
            req.tableNumber,
          )
        ) {
          return;
        }
        setRequests((prev) =>
          prev.some((r) => r.id === req.id) ? prev : [req, ...prev],
        );
        if (soundEnabled) playWaiterChime();
      } else if (event.type === 'table_request:resolved') {
        const resolved = event.payload.request;
        setRequests((prev) =>
          prev.map((r) => (r.id === resolved.id ? resolved : r)),
        );
      } else if (event.type === 'table_access:requested') {
        const accessReq = event.payload.request;
        if (
          !canStaffAccessLocation(
            currentUser.role,
            currentUser.serviceScope,
            accessReq.locationType,
            activeMode,
            accessReq.tableNumber,
          )
        ) {
          return;
        }
        setAccessRequests((prev) =>
          prev.some((r) => r.id === accessReq.id) ? prev : [accessReq, ...prev],
        );
        if (soundEnabled) playWaiterChime();
      } else if (
        event.type === 'table_access:approved' ||
        event.type === 'table_access:denied'
      ) {
        const resolved = event.payload.request;
        setAccessRequests((prev) =>
          prev.map((r) => (r.id === resolved.id ? resolved : r)),
        );
      } else if (event.type === 'table_session:updated') {
        const sess = event.payload.session;
        if (
          !canStaffAccessLocation(
            currentUser.role,
            currentUser.serviceScope,
            sess.locationType,
            activeMode,
            sess.tableNumber,
          )
        ) {
          return;
        }
        setTableSessions((prev) => {
          const exists = prev.some((s) => s.id === sess.id);
          if (sess.status !== 'active') {
            return prev.filter((s) => s.id !== sess.id);
          }
          return exists
            ? prev.map((s) => (s.id === sess.id ? sess : s))
            : [sess, ...prev];
        });
      } else if (event.type === 'table_session:closed') {
        const { sessionId } = event.payload;
        setTableSessions((prev) => prev.filter((s) => s.id !== sessionId));
      } else if (event.type === 'restaurant:updated') {
        setRestaurant(event.payload.restaurant);
        void loadData();
      }
    },
    [soundEnabled, currentUser.role, currentUser.serviceScope, activeMode, loadData],
  );

  useRestaurantSocket({ mode: 'staff', token: session.token }, handleWsEvent, () => {
    if (Date.now() - lastMutationAtRef.current < 2500) return;
    void loadData();
  });

  const markServed = async (orderId: string) => {
    mutationSeqRef.current += 1;
    lastMutationAtRef.current = Date.now();
    setBusyId(orderId);
    setErrorMsg(null);
    try {
      const result = await offlineAwareRequest<{ order: Order }>(
        `/api/tenant/orders/${encodeURIComponent(orderId)}/status`,
        {
          method: 'PATCH',
          token: session.token,
          body: { status: 'served' },
          label: 'Mark order served',
        },
      );
      mutationSeqRef.current += 1;
      lastMutationAtRef.current = Date.now();
      if (result.queued) {
        setOrders((prev) =>
          prev.map((o) =>
            o.id === orderId ? { ...o, status: 'served', updatedAt: new Date().toISOString() } : o,
          ),
        );
      } else if (result.data?.order) {
        const updated = result.data.order;
        setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to mark served.');
      void loadData();
    } finally {
      setBusyId(null);
    }
  };

  const acknowledgeRequest = async (id: string) => {
    mutationSeqRef.current += 1;
    lastMutationAtRef.current = Date.now();
    setBusyId(id);
    try {
      const result = await offlineAwareRequest<{ request: TableRequest }>(
        `/api/tenant/table-requests/${encodeURIComponent(id)}/acknowledge`,
        { method: 'PATCH', token: session.token, label: 'Acknowledge guest call' },
      );
      if (result.queued) {
        setRequests((prev) =>
          prev.map((r) => (r.id === id ? { ...r, status: 'acknowledged' } : r)),
        );
      } else if (result.data?.request) {
        const updated = result.data.request;
        setRequests((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to acknowledge request.');
    } finally {
      setBusyId(null);
    }
  };

  const approveAccessRequest = async (requestId: string) => {
    const pinCode = (pinInputs[requestId] ?? '').replace(/\D+/g, '').slice(0, 4);
    if (pinCode.length !== 4) {
      setErrorMsg('Enter the guest\'s 4-digit PIN to activate this table.');
      return;
    }
    mutationSeqRef.current += 1;
    lastMutationAtRef.current = Date.now();
    setBusyId(requestId);
    try {
      const res = await apiRequest<{
        request: TableAccessRequest;
        session: TableSession;
      }>(`/api/tenant/table-access/${encodeURIComponent(requestId)}/approve`, {
        method: 'POST',
        token: session.token,
        body: { pinCode },
      });
      mutationSeqRef.current += 1;
      lastMutationAtRef.current = Date.now();
      setAccessRequests((prev) =>
        prev.map((r) => (r.id === res.request.id ? res.request : r)),
      );
      setTableSessions((prev) =>
        prev.some((s) => s.id === res.session.id)
          ? prev.map((s) => (s.id === res.session.id ? res.session : s))
          : [res.session, ...prev],
      );
      setPinInputs((prev) => {
        const next = { ...prev };
        delete next[requestId];
        return next;
      });
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to activate table.');
    } finally {
      setBusyId(null);
    }
  };

  const denyAccessRequest = async (requestId: string) => {
    mutationSeqRef.current += 1;
    lastMutationAtRef.current = Date.now();
    setBusyId(requestId);
    try {
      const res = await apiRequest<{ request: TableAccessRequest }>(
        `/api/tenant/table-access/${encodeURIComponent(requestId)}/deny`,
        { method: 'POST', token: session.token },
      );
      mutationSeqRef.current += 1;
      lastMutationAtRef.current = Date.now();
      setAccessRequests((prev) =>
        prev.map((r) => (r.id === res.request.id ? res.request : r)),
      );
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to deny table request.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitCancelRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelReqOrder) return;
    const finalReason =
      cancelReqReason === 'Other' ? cancelReqCustom.trim() : cancelReqReason;
    if (finalReason.length < 2) {
      setErrorMsg('Please enter a reason for cancelling.');
      return;
    }
    setCancelReqBusy(true);
    try {
      await apiRequest(`/api/tenant/orders/${encodeURIComponent(cancelReqOrder.id)}/request-cancel`, {
        method: 'POST',
        token: session.token,
        body: { reason: finalReason },
      });
      setCancelReqOrder(null);
      setCancelReqReason('Guest changed mind');
      setCancelReqCustom('');
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send cancel request.');
    } finally {
      setCancelReqBusy(false);
    }
  };

  const closeTableSession = async (
    sessionId: string,
    settlement?: {
      paymentMethod: 'cash' | 'card' | 'split';
      cashAmountLkr: number;
      cardAmountLkr: number;
      totalAmountLkr: number;
    },
  ) => {
    mutationSeqRef.current += 1;
    lastMutationAtRef.current = Date.now();
    setBusyId(sessionId);
    try {
      await offlineAwareRequest<{ session: TableSession }>(
        `/api/tenant/table-sessions/${encodeURIComponent(sessionId)}/close`,
        {
          method: 'POST',
          token: session.token,
          ...(settlement ? { body: settlement } : {}),
          label: 'Settle & close bill',
        },
      );
      mutationSeqRef.current += 1;
      lastMutationAtRef.current = Date.now();
      setTableSessions((prev) => prev.filter((s) => s.id !== sessionId));
      setSettleMethod(null);
      setSettleCashInput('');
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to close table session.');
    } finally {
      setBusyId(null);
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

  const scopedRequests = requests.filter((r) => {
    if (
      !canStaffAccessLocation(
        effectiveActor.role,
        effectiveActor.serviceScope,
        r.locationType,
        activeMode,
        r.tableNumber,
      )
    ) {
      return false;
    }
    if (effectiveScope === 'both' && channelTab !== 'all') {
      return normalizeLocationType(r.locationType, r.tableNumber) === channelTab;
    }
    return true;
  });

  const readyOrders = scopedOrders
    .filter((o) => o.status === 'ready')
    .sort(
      (a, b) =>
        Date.parse(a.updatedAt || a.createdAt) - Date.parse(b.updatedAt || b.createdAt),
    );
  const openRequests = scopedRequests.filter((r) => r.status === 'open');
  const preparingOrders = scopedOrders
    .filter((o) => o.status === 'received' || o.status === 'preparing')
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

  const pendingAccessRequests = accessRequests.filter((r) => {
    if (r.status !== 'pending') return false;
    if (
      !canStaffAccessLocation(
        effectiveActor.role,
        effectiveActor.serviceScope,
        r.locationType,
        activeMode,
        r.tableNumber,
      )
    ) {
      return false;
    }
    if (effectiveScope === 'both' && channelTab !== 'all') {
      return normalizeLocationType(r.locationType, r.tableNumber) === channelTab;
    }
    return true;
  });

  const scopedSessions = tableSessions.filter((s) => {
    if (s.status !== 'active') return false;
    if (
      !canStaffAccessLocation(
        effectiveActor.role,
        effectiveActor.serviceScope,
        s.locationType,
        activeMode,
        s.tableNumber,
      )
    ) {
      return false;
    }
    if (effectiveScope === 'both' && channelTab !== 'all') {
      return normalizeLocationType(s.locationType, s.tableNumber) === channelTab;
    }
    return true;
  });

  const activeViewScope: 'all' | 'table' | 'room' =
    effectiveScope === 'both'
      ? channelTab === 'table' || channelTab === 'room'
        ? channelTab
        : 'all'
      : effectiveScope === 'rooms'
        ? 'room'
        : 'table';
  const verifyHeading =
    activeViewScope === 'table'
      ? 'Verify Table Guests'
      : activeViewScope === 'room'
        ? 'Verify Room Guests'
        : 'Verify Guests';
  const verifyEmptyText =
    activeViewScope === 'table'
      ? 'No guests waiting for table verification.'
      : activeViewScope === 'room'
        ? 'No guests waiting for room verification.'
        : 'No guests waiting for verification.';
  const activeCodesHeading =
    activeViewScope === 'table'
      ? 'Active Table Codes'
      : activeViewScope === 'room'
        ? 'Active Room Codes'
        : 'Active Codes';
  const activeCodesEmptyText =
    activeViewScope === 'table'
      ? 'No active table codes yet. Accept a guest request to issue a code.'
      : activeViewScope === 'room'
        ? 'No active room codes yet. Accept a guest request to issue a code.'
        : 'No active codes yet. Accept a guest request to issue a code.';
  const callsHeading =
    activeViewScope === 'table'
      ? 'Guest Table Calls'
      : activeViewScope === 'room'
        ? 'Guest Room Calls'
        : 'Guest Table & Room Calls';

  const tableAlertsCount =
    orders.filter(
      (o) =>
        o.status === 'ready' &&
        normalizeLocationType(o.locationType, o.tableNumber) === 'table',
    ).length +
    requests.filter(
      (r) =>
        r.status === 'open' &&
        normalizeLocationType(r.locationType, r.tableNumber) === 'table',
    ).length;
  const roomAlertsCount =
    orders.filter(
      (o) =>
        o.status === 'ready' &&
        normalizeLocationType(o.locationType, o.tableNumber) === 'room',
    ).length +
    requests.filter(
      (r) =>
        r.status === 'open' &&
        normalizeLocationType(r.locationType, r.tableNumber) === 'room',
    ).length;

  const roleHeaderTitle =
    effectiveScope === 'tables'
      ? `${restaurant?.name ?? 'Service'} · Dining Floor Waiter`
      : effectiveScope === 'rooms'
        ? `${restaurant?.name ?? 'Service'} · Hotel Room Runner`
        : `${restaurant?.name ?? 'Service'} · Waiter & Room Runner`;

  const canControlFloor =
    currentUser.role === 'waiter' || currentUser.role === 'restaurant_owner';

  if (!embeddedInSandbox && localSyncGuard?.isLocalHub && localSyncGuard.isFreshLocalSeed) {
    return (
      <LocalSyncGuardModal
        guard={localSyncGuard}
        token={session.token}
        role={session.user.role}
        onSynced={loadData}
      />
    );
  }

  return (
    <div className={`${embeddedInSandbox ? 'min-h-full' : 'min-h-screen'} bg-[#F2F2F7] text-black flex flex-col overflow-x-hidden`}>
      {!embeddedInSandbox && (
        <LocalHubTopBanner
          restaurantName={restaurant?.name}
          localLanConfig={restaurant?.localLanConfig}
        />
      )}
      <header className="ios-glass ios-chrome safe-top border-b-[0.5px] border-[#C6C6C8] px-4 sm:px-5 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-4 sticky top-0 z-30">
        <div className="flex items-center gap-2.5 min-w-0">
          {!embeddedInSandbox && (
            <button
              type="button"
              onClick={() =>
                window.history.length > 1 ? window.history.back() : onNavigate('/')
              }
              aria-label="Back to portal"
              className="w-9 h-9 rounded-full bg-[#767680]/12 hover:bg-[#767680]/20 flex items-center justify-center text-black shrink-0 cursor-pointer ios-press"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm sm:text-base font-bold text-slate-950 truncate">
                {roleHeaderTitle}
              </h1>
              {!canControlFloor && (
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold uppercase tracking-wide shrink-0">
                  View Only
                </span>
              )}
            </div>
            <p className="text-[11px] sm:text-xs text-slate-500 truncate">
              {readyOrders.length} ready · {openRequests.length}{' '}
              {effectiveScope === 'rooms'
                ? 'room calls'
                : effectiveScope === 'tables'
                  ? 'table calls'
                  : 'calls'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <LocalSyncStatusBadge
            guard={localSyncGuard}
            token={session.token}
            onSynced={loadData}
          />
          <OfflineSyncPill />
          {onToggleTheme && (
            <ThemeSwitch compact theme={theme} onToggle={onToggleTheme} />
          )}
          <PushToggleButton
            mode={{ kind: 'staff', token: session.token, staffRole: 'waiter' }}
            compact
          />

          <button
            type="button"
            onClick={() => {
              const next = !soundEnabled;
              setSoundEnabled(next);
              if (next) playWaiterChime();
            }}
            aria-label={soundEnabled ? 'Mute alerts' : 'Enable alerts'}
            className="h-9 px-2.5 sm:px-3 rounded-full border border-[#C6C6C8] bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer ios-press"
          >
            {soundEnabled ? (
              <Volume2 className="w-4 h-4 text-[#007AFF]" />
            ) : (
              <VolumeX className="w-4 h-4 text-slate-400" />
            )}
            <span className="hidden sm:inline">
              {soundEnabled ? 'Alerts On' : 'Muted'}
            </span>
          </button>

          {!embeddedInSandbox && (
            <UniversalProfileMenu
              mode="staff"
              session={session}
              currentPath="/waiter"
              onNavigate={onNavigate}
              onLogout={onLogout}
              theme={theme}
            />
          )}
        </div>
      </header>

      {/* Runner Channel Isolation / Switcher Strip */}
      <div className="border-b-[0.5px] border-[#C6C6C8] bg-white px-4 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        {effectiveScope === 'both' ? (
          <>
            <div
              role="group"
              aria-label="Waiter and room runner channel filter"
              className="w-full sm:w-auto overflow-x-auto no-scrollbar"
            >
              <div className="inline-flex items-center p-0.5 bg-[#767680]/12 rounded-full h-9 min-w-max">
                {(
                  [
                    { id: 'all', label: 'All', full: 'All Active', count: tableAlertsCount + roomAlertsCount },
                    { id: 'table', label: 'Tables', full: 'Dining Waiter · Tables', count: tableAlertsCount },
                    { id: 'room', label: 'Rooms', full: 'Room Runner · Rooms', count: roomAlertsCount },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setChannelTab(opt.id)}
                    className={`h-8 px-3.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer ${
                      channelTab === opt.id
                        ? 'bg-white text-black shadow-xs'
                        : 'text-[#3C3C43]/70 hover:text-black'
                    }`}
                  >
                    <span className="sm:hidden">{opt.label}</span>
                    <span className="hidden sm:inline">{opt.full}</span>
                    <CountBubble count={opt.count} />
                  </button>
                ))}
              </div>
            </div>
            <span className="hidden sm:inline text-xs text-slate-500">
              Switch between Dining Floor and Hotel Rooms or view both
            </span>
          </>
        ) : effectiveScope === 'none' ? (
          <div className="text-xs font-semibold text-amber-800">
            Your login is scoped to {formatStaffScopeLabel(currentUser.serviceScope)}, currently disabled under {formatServiceModeLabel(activeMode)}.
          </div>
        ) : (
          <div className="flex items-center justify-between w-full text-xs">
            <span className="font-semibold text-blue-700">
              Dedicated Channel: {effectiveScope === 'rooms' ? 'Hotel Rooms Only (Dining table alerts excluded)' : 'Dining Tables Only (Hotel room alerts excluded)'}
            </span>
            <span className="text-slate-500">
              Signed in as {currentUser.name}
            </span>
          </div>
        )}
      </div>

      {restaurant && !restaurant.isOpen && (
        <div className="max-w-7xl mx-auto w-full px-5 pt-4">
          <div className="px-4 py-2.5 rounded-2xl bg-[#FF9500]/12 border border-[#FF9500]/30 text-xs font-semibold text-[#7C3A00] dark:text-[#FFD60A]">
            Store is currently Closed: no new guest orders are incoming. Serve ready dishes and close open table bills.
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="max-w-7xl mx-auto w-full px-5 pt-4">
          <div className="px-4 py-3 rounded-2xl bg-[#FF3B30]/10 dark:bg-[#FF453A]/15 border border-[#FF3B30]/25 dark:border-[#FF453A]/35 text-sm text-[#C62828] dark:text-[#FF9F9A] flex items-center justify-between gap-3">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-xs font-semibold opacity-75 hover:opacity-100 cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <main className="max-w-7xl mx-auto w-full p-5 grid lg:grid-cols-12 gap-6 items-start">
        {/* Ready for Pickup (Primary Focus) */}
        <section className="lg:col-span-7 space-y-4 min-w-0">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-950">Ready to Serve</h2>
            <span className="font-mono text-xs font-semibold text-emerald-700 tabular-nums">
              {readyOrders.length} {readyOrders.length === 1 ? 'order' : 'orders'} ready
            </span>
          </div>

          {loading ? (
            <WaiterBoardSkeleton />
          ) : readyOrders.length === 0 ? (
            <div className="bg-white rounded-[22px] ios-shadow-card p-8 text-center text-sm text-[#3C3C43]/70">
              All ready orders have been served. Waiting for kitchen alerts.
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 gap-4">
              {readyOrders.map((order) => {
                const isRoom =
                  normalizeLocationType(order.locationType, order.tableNumber) === 'room';
                const locationTitle = formatLocationTitle(order.locationType, order.tableNumber);
                const readyMins = Math.max(
                  0,
                  Math.floor(
                    (nowMs - Date.parse(order.updatedAt || order.createdAt)) / 60000,
                  ),
                );
                const isDelayed = readyMins >= 5;
                return (
                  <article
                    key={order.id}
                    className={`bg-white border-2 ${
                      isDelayed ? 'border-[#FF3B30]' : 'border-[#34C759]'
                    } rounded-[22px] ios-shadow-card p-5 flex flex-col justify-between`}
                  >
                    <div>
                      <div className="space-y-1 mb-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xl sm:text-2xl font-extrabold text-slate-950 tabular-nums min-w-0 truncate">
                            {locationTitle}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0 max-w-full">
                            {order.isSandbox && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-[#007AFF] text-white">
                                TEST
                              </span>
                            )}
                            <span
                              className={`font-mono text-xs font-bold px-2.5 py-1 rounded-md tabular-nums whitespace-nowrap ${
                                isDelayed
                                  ? 'text-[#FF3B30] bg-[#FF3B30]/10'
                                  : 'text-emerald-700 bg-emerald-50'
                              }`}
                            >
                              READY · {order.orderNumber}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <div
                            className={`text-xs font-semibold whitespace-nowrap ${
                              isRoom ? 'text-blue-700' : 'text-slate-500'
                            }`}
                          >
                            {isRoom ? 'Room Service Delivery' : 'Dining Table Service'}
                          </div>
                          {isDelayed && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-[#FF3B30] text-white tabular-nums whitespace-nowrap shrink-0">
                              Delayed · {readyMins}m
                            </span>
                          )}
                        </div>
                      </div>

                      <ul className="space-y-1.5 mb-4 text-sm text-slate-800">
                        {order.items.map((item) => (
                          <li key={item.id}>
                            <span className="font-mono font-bold tabular-nums mr-1.5">
                              {item.quantity}×
                            </span>
                            {item.name}
                          </li>
                        ))}
                      </ul>
                    </div>

                    {canControlFloor ? (
                      <div className="space-y-1.5">
                        <button
                          type="button"
                          disabled={busyId === order.id}
                          onClick={() => markServed(order.id)}
                          className="w-full min-h-[44px] px-4 rounded-full bg-[#34C759] hover:bg-[#2DB84E] text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 ios-press"
                        >
                          {busyId === order.id ? (
                            <>
                              <ButtonSpinner className="w-4 h-4" />
                              <span>Updating...</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-4 h-4" />
                              {isRoom
                                ? `Mark Delivered to ${locationTitle}`
                                : `Mark Served to ${locationTitle}`}
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCancelReqOrder(order);
                            setCancelReqReason('Guest changed mind');
                            setCancelReqCustom('');
                          }}
                          className="w-full text-center text-[11px] font-semibold text-[#FF3B30] hover:underline py-0.5 cursor-pointer"
                        >
                          Request Admin Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="w-full min-h-[40px] px-4 rounded-full bg-slate-100 text-slate-500 text-xs font-semibold inline-flex items-center justify-center">
                        Waiter Control Only
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {/* In-Progress Kitchen Watch */}
          <div className="pt-4">
            <h3 className="text-sm font-bold text-slate-700 mb-3 flex items-center gap-1.5">
              In Kitchen Pipeline
              <CountBubble count={preparingOrders.length} />
            </h3>
            {preparingOrders.length === 0 ? (
              <p className="text-xs text-slate-500">No active orders in kitchen.</p>
            ) : (
              <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
                {preparingOrders.map((order) => (
                  <div
                    key={order.id}
                    className="px-4 py-3 flex items-center justify-between gap-3 text-sm"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-950 tabular-nums">
                          {formatLocationTitle(order.locationType, order.tableNumber)}
                        </span>
                        <span className="font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                          {order.orderNumber}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 truncate">
                        {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                      </p>
                    </div>
                    <span className="text-xs font-semibold text-amber-700 shrink-0 capitalize">
                      {order.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Guest Table & Room Alerts (Verify Guests, Active Codes, Call Waiter, Request Bill) */}
        <section className="lg:col-span-5 space-y-5 min-w-0">
          {/* Pending "Ask to Order" Verification Requests */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-950">
                {verifyHeading}
              </h2>
              <span className="font-mono text-xs font-semibold text-amber-700 tabular-nums">
                {pendingAccessRequests.length} waiting
              </span>
            </div>

            {pendingAccessRequests.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-5 text-center text-xs text-slate-500">
                {verifyEmptyText}
              </div>
            ) : (
              <div className="space-y-3">
                {pendingAccessRequests.map((reqItem) => {
                  const locationTitle = formatLocationTitle(
                    reqItem.locationType,
                    reqItem.tableNumber,
                  );
                  return (
                    <article
                      key={reqItem.id}
                      className="bg-white border-2 border-[#FF9500] rounded-[22px] ios-shadow-card p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                            <KeyRound className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-base font-extrabold text-slate-950 tabular-nums flex items-center gap-2 flex-wrap">
                              <span>{locationTitle} · Enter Guest PIN</span>
                              {reqItem.isSandbox && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-[#007AFF] text-white">
                                  PREVIEW
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-600">
                              Ask the guest at {locationTitle} for their 4-digit code ·{' '}
                              <span className="font-mono tabular-nums">
                                {new Date(reqItem.createdAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      {canControlFloor ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (
                              busyId !== reqItem.id &&
                              (pinInputs[reqItem.id] ?? '').length === 4
                            ) {
                              void approveAccessRequest(reqItem.id);
                            }
                          }}
                          className="flex flex-wrap items-center gap-2"
                        >
                          <input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            maxLength={4}
                            value={pinInputs[reqItem.id] ?? ''}
                            onChange={(e) =>
                              setPinInputs((prev) => ({
                                ...prev,
                                [reqItem.id]: e.target.value.replace(/\D+/g, '').slice(0, 4),
                              }))
                            }
                            placeholder="PIN"
                            aria-label={`Guest PIN for ${locationTitle}`}
                            className="w-32 h-[44px] px-3 rounded-[12px] border border-[#C6C6C8] bg-[#F2F2F7] text-base font-bold tracking-widest text-center text-black focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                          />
                          <button
                            type="submit"
                            disabled={
                              busyId === reqItem.id ||
                              (pinInputs[reqItem.id] ?? '').length !== 4
                            }
                            className="flex-1 min-h-[44px] px-3 rounded-[12px] bg-[#34C759] hover:bg-[#2DB84E] disabled:bg-[#767680]/25 disabled:text-black/40 dark:disabled:text-white/40 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed ios-press"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            Activate
                          </button>
                          <button
                            type="button"
                            disabled={busyId === reqItem.id}
                            onClick={() => denyAccessRequest(reqItem.id)}
                            className="min-h-[44px] px-3 rounded-[12px] bg-[#FF3B30]/12 hover:bg-[#FF3B30]/20 text-[#FF3B30] text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-60 ios-press"
                          >
                            <XCircle className="w-4 h-4" />
                            Deny
                          </button>
                        </form>
                      ) : (
                        <div className="text-xs font-semibold text-slate-400">
                          Waiter verification pending
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* Active Table Sessions & One-Time Codes (Bill Paid -> Close Table) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-950">
                {activeCodesHeading}
              </h2>
              <span className="font-mono text-xs font-semibold text-emerald-700 tabular-nums">
                {scopedSessions.length} active
              </span>
            </div>

            {scopedSessions.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-5 text-center text-xs text-slate-500">
                {activeCodesEmptyText}
              </div>
            ) : (
              <div className="space-y-2.5">
                {scopedSessions.map((sess) => {
                  const locationTitle = formatLocationTitle(
                    sess.locationType,
                    sess.tableNumber,
                  );
                  const sessionStartMs = Date.parse(sess.createdAt) || 0;
                  const sessionOrders = orders.filter(
                    (o) =>
                      o.tableId === sess.tableId &&
                      o.status !== 'cancelled' &&
                      (Date.parse(o.createdAt) || 0) >= sessionStartMs,
                  );
                  const sessionGrandTotal = sessionOrders.reduce((s, o) => s + o.subtotal, 0);
                  return (
                    <article
                      key={sess.id}
                      onClick={() => setSelectedSession(sess)}
                      className="bg-white rounded-[18px] ios-shadow-card p-3.5 flex flex-wrap items-center justify-between gap-3 cursor-pointer hover:bg-[#FAFAFC] transition-colors ios-press"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-[#34C759]/15 text-[#248A3D] flex items-center justify-center shrink-0">
                          <ShieldCheck className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-extrabold text-black tabular-nums flex items-center gap-2 flex-wrap">
                            <span>{locationTitle}</span>
                            <span className="px-2 py-0.5 rounded-full bg-[#F2F2F7] text-xs font-bold tracking-widest text-black">
                              {sess.code}
                            </span>
                          </div>
                          <div className="text-[12px] text-[#3C3C43]/75 tabular-nums">
                            {sessionOrders.length} order(s) ·{' '}
                            <span className="font-bold text-[#007AFF]">
                              {formatLkr(sessionGrandTotal)}
                            </span>
                          </div>
                        </div>
                      </div>

                      {canControlFloor && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={busyId === sess.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              setResetPinTarget(sess);
                            }}
                            aria-label="Reset PIN and kick devices"
                            title="Reset PIN & kick devices"
                            className="w-9 h-9 rounded-full bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-500/25 flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50 ios-press"
                          >
                            <RotateCw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={busyId === sess.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedSession(sess);
                            }}
                            className="h-9 px-3.5 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-60 ios-press"
                          >
                            Bill Paid · Close
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between pt-1">
              <h2 className="text-base font-bold text-black">
                {callsHeading}
              </h2>
              <span className="font-mono text-xs font-semibold text-[#007AFF] tabular-nums">
                {openRequests.length} open
              </span>
            </div>

            {openRequests.length === 0 ? (
              <div className="bg-white rounded-[18px] ios-shadow-card p-5 text-center text-xs text-[#3C3C43]/70">
                No pending attendant calls or bill requests.
              </div>
            ) : (
              <div className="space-y-2.5">
                {openRequests.map((reqItem) => {
                  const isBill = reqItem.type === 'request_bill';
                  const isRoom =
                    normalizeLocationType(reqItem.locationType, reqItem.tableNumber) === 'room';
                  const locationTitle = formatLocationTitle(
                    reqItem.locationType,
                    reqItem.tableNumber,
                  );
                  const isRejectionAssist = Boolean(reqItem.note);
                  return (
                    <article
                      key={reqItem.id}
                      className={`bg-white rounded-[18px] ios-shadow-card p-3.5 flex flex-wrap items-center justify-between gap-3 ${
                        isRejectionAssist ? 'ring-1 ring-[#FF3B30]/35' : ''
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                            isRejectionAssist
                              ? 'bg-[#FF3B30]/15 text-[#FF3B30]'
                              : isBill
                                ? 'bg-[#007AFF]/15 text-[#007AFF]'
                                : 'bg-[#FF9500]/15 text-[#FF9500]'
                          }`}
                        >
                          {isBill ? (
                            <Receipt className="w-4 h-4" />
                          ) : (
                            <Bell className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-extrabold text-black tabular-nums flex items-center gap-2 flex-wrap">
                            <span>{locationTitle}</span>
                            {isRejectionAssist && (
                              <span className="px-2 py-0.5 rounded-full bg-[#FF3B30] text-white text-[10px] font-bold uppercase tracking-wide">
                                Kitchen Rejected · Assist
                              </span>
                            )}
                          </div>
                          <div className="text-[12px] text-[#3C3C43]/75 tabular-nums">
                            {isBill
                              ? isRoom
                                ? 'Requested Room Bill'
                                : 'Requested the Bill'
                              : isRoom
                                ? 'Called Room Attendant'
                                : 'Called Waiter'}{' '}
                            ·{' '}
                            <span className="font-mono tabular-nums">
                              {new Date(reqItem.createdAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          {reqItem.note && (
                            <p className="mt-1.5 text-xs font-semibold text-[#FF3B30] bg-[#FF3B30]/10 border border-[#FF3B30]/20 rounded-xl px-2.5 py-1.5">
                              {reqItem.note}
                            </p>
                          )}
                        </div>
                      </div>

                      {canControlFloor && (
                        <button
                          type="button"
                          disabled={busyId === reqItem.id}
                          onClick={() =>
                            guardAction('Acknowledge Request', () => void acknowledgeRequest(reqItem.id))
                          }
                          className="h-9 px-3.5 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-60 ios-press"
                        >
                          Acknowledge
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* Quick table & room spend summary for bill requests */}
          {openRequests.some((r) => r.type === 'request_bill') && (
            <div className="bg-white rounded-[18px] ios-shadow-card p-3.5 space-y-2">
              <h3 className="text-xs font-bold text-black">
                Active Table &amp; Room Totals (Reference)
              </h3>
              <div className="divide-y divide-black/6">
                {openRequests
                  .filter((r) => r.type === 'request_bill')
                  .map((r) => {
                    const tableTotal = orders
                      .filter(
                        (o) =>
                          o.tableId === r.tableId && o.status !== 'cancelled',
                      )
                      .reduce((sum, o) => sum + o.subtotal, 0);
                    return (
                      <div
                        key={r.id}
                        className="py-1.5 first:pt-0 last:pb-0 flex items-center justify-between text-xs"
                      >
                        <span className="font-semibold text-[#3C3C43]/80">
                          {formatLocationTitle(r.locationType, r.tableNumber)}
                        </span>
                        <span className="font-mono font-bold text-[#007AFF] tabular-nums">
                          {formatLkr(tableTotal)}
                        </span>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}
        </section>
      </main>

      {/* Active Table Grand Total & Bill Breakdown Sheet */}
      <IosSheet
        open={Boolean(selectedSession)}
        onClose={() => setSelectedSession(null)}
        ariaLabel="Active Table Grand Total"
        maxWidthClass="sm:max-w-md"
      >
        {selectedSession && (() => {
          const locationTitle = formatLocationTitle(
            selectedSession.locationType,
            selectedSession.tableNumber,
          );
          const selectedSessionStartMs = Date.parse(selectedSession.createdAt) || 0;
          const sessionOrders = orders.filter(
            (o) =>
              o.tableId === selectedSession.tableId &&
              o.status !== 'cancelled' &&
              (Date.parse(o.createdAt) || 0) >= selectedSessionStartMs,
          );
          const grandTotal = sessionOrders.reduce((sum, o) => sum + o.subtotal, 0);
          return (
            <>
              <div className="px-5 py-3.5 border-b-[0.5px] border-[#E5E5EA] flex items-center justify-between">
                <div>
                  <h2 className="text-[17px] font-bold text-black flex items-center gap-2">
                    <span>{locationTitle}</span>
                    <span className="px-2.5 py-0.5 rounded-full bg-[#F2F2F7] text-xs font-bold tracking-widest text-black">
                      {selectedSession.code}
                    </span>
                  </h2>
                  <p className="text-xs text-[#6B6B6B]">
                    {sessionOrders.length} active order(s) ·{' '}
                    {selectedSession.verifiedDeviceIds?.length ?? 1} connected device(s)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedSession(null)}
                  aria-label="Close table summary"
                  className="w-8 h-8 rounded-full bg-[#767680]/12 flex items-center justify-center text-black cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-3 max-h-[55vh]">
                {sessionOrders.length === 0 ? (
                  <p className="text-sm text-[#6B6B6B] text-center py-6">
                    No orders placed for {locationTitle} yet.
                  </p>
                ) : (
                  sessionOrders.map((ord) => {
                    const isUnserved =
                      ord.status === 'received' ||
                      ord.status === 'preparing' ||
                      ord.status === 'ready';
                    return (
                      <div
                        key={ord.id}
                        className={`rounded-[16px] p-3.5 space-y-2 border ${
                          ord.status === 'ready'
                            ? 'bg-[#FF3B30]/8 border-[#FF3B30]/40'
                            : isUnserved
                              ? 'bg-[#FF9500]/8 border-[#FF9500]/35'
                              : 'bg-[#F2F2F7] border-transparent'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs font-bold text-black">
                          <span>{ord.orderNumber}</span>
                          <span
                            className={`capitalize ${
                              ord.status === 'ready'
                                ? 'text-[#FF3B30]'
                                : isUnserved
                                  ? 'text-[#C96A00]'
                                  : 'text-[#007AFF]'
                            }`}
                          >
                            {ord.status === 'ready' ? 'Ready · Not Served Yet' : ord.status}
                          </span>
                        </div>
                        <div className="space-y-1">
                          {ord.items.map((item) => (
                            <div
                              key={item.id}
                              className="flex items-center justify-between text-xs text-[#3C3C43]"
                            >
                              <span>
                                <strong className="text-black tabular-nums">{item.quantity}×</strong>{' '}
                                {item.name}
                              </span>
                              <span className="font-semibold text-black tabular-nums">
                                {formatLkr(item.lineTotal)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {(() => {
                const unservedOrders = sessionOrders.filter(
                  (ord) =>
                    ord.status === 'received' ||
                    ord.status === 'preparing' ||
                    ord.status === 'ready',
                );
                const hasUnserved = unservedOrders.length > 0;
                const roomTable = tables.find((t) => t.id === selectedSession.tableId);
                const isRoomSess =
                  normalizeLocationType(selectedSession.locationType, selectedSession.tableNumber) === 'room';
                const bill = calculateFinalBill({
                  foodSubtotal: grandTotal,
                  isRoom: isRoomSess,
                  roomRateLkr: roomTable?.roomRateLkr,
                  roomRateUnit: roomTable?.roomRateUnit,
                  nights: selectedSession.nights ?? 1,
                  serviceChargePercent: restaurant?.billingConfig?.serviceChargePercent ?? 0,
                  vatPercent: restaurant?.billingConfig?.vatPercent ?? 0,
                  applyServiceChargeToRooms:
                    restaurant?.billingConfig?.applyServiceChargeToRooms !== false,
                  waiveServiceCharge: Boolean(selectedSession.waiveServiceCharge),
                });
                const scConfigured = (restaurant?.billingConfig?.serviceChargePercent ?? 0) > 0;
                const updateSessionMeta = async (patch: {
                  nights?: number;
                  waiveServiceCharge?: boolean;
                }) => {
                  try {
                    const res = await apiRequest<{ session: TableSession }>(
                      `/api/tenant/table-sessions/${encodeURIComponent(selectedSession.id)}`,
                      {
                        method: 'PATCH',
                        token: session.token,
                        body: patch,
                      },
                    );
                    setSelectedSession(res.session);
                    setTableSessions((prev) =>
                      prev.map((s) => (s.id === res.session.id ? res.session : s)),
                    );
                  } catch (err) {
                    setErrorMsg(err instanceof Error ? err.message : 'Could not update bill options.');
                  }
                };
                return (
                  <div className="p-4 border-t-[0.5px] border-[#E5E5EA] bg-white safe-bottom space-y-3">
                    {hasUnserved && (
                      <div className="rounded-2xl bg-[#FF3B30]/10 border border-[#FF3B30]/25 px-3.5 py-2.5 text-xs text-[#C81E1E] font-medium">
                        {unservedOrders.length} order{unservedOrders.length > 1 ? 's' : ''} still
                        unserved ({unservedOrders.map((o) => o.orderNumber).join(', ')}). Mark{' '}
                        {unservedOrders.length > 1 ? 'them' : 'it'} served before closing.
                      </div>
                    )}

                    {/* Itemized Final Bill Breakdown */}
                    {(bill.roomCharge > 0 || scConfigured || bill.vat > 0) && (
                      <div className="space-y-1.5 text-xs text-[#3C3C43] pb-2 border-b border-black/6">
                        <div className="flex items-center justify-between">
                          <span>Food &amp; Beverages</span>
                          <span className="font-semibold text-black tabular-nums">
                            {formatLkr(bill.foodSubtotal)}
                          </span>
                        </div>
                        {bill.roomCharge > 0 && (
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span>
                                Room Stay
                                {roomTable?.roomRateUnit === 'fixed_stay'
                                  ? ' (Fixed)'
                                  : ` (${bill.nights} night${bill.nights > 1 ? 's' : ''})`}
                              </span>
                              {roomTable?.roomRateUnit !== 'fixed_stay' && (
                                <span className="inline-flex items-center gap-1 bg-[#F2F2F7] rounded-full px-1.5 py-0.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void updateSessionMeta({
                                        nights: Math.max(1, (selectedSession.nights ?? 1) - 1),
                                      })
                                    }
                                    className="w-4 h-4 rounded-full bg-white text-black font-bold leading-none cursor-pointer"
                                  >
                                    −
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void updateSessionMeta({
                                        nights: Math.min(90, (selectedSession.nights ?? 1) + 1),
                                      })
                                    }
                                    className="w-4 h-4 rounded-full bg-white text-black font-bold leading-none cursor-pointer"
                                  >
                                    +
                                  </button>
                                </span>
                              )}
                            </div>
                            <span className="font-semibold text-black tabular-nums">
                              {formatLkr(bill.roomCharge)}
                            </span>
                          </div>
                        )}
                        {scConfigured && (
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span>
                                Service Charge ({bill.serviceChargePercent}%)
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  void updateSessionMeta({
                                    waiveServiceCharge: !selectedSession.waiveServiceCharge,
                                  })
                                }
                                className="text-[10px] font-bold text-[#007AFF] hover:underline cursor-pointer"
                              >
                                {selectedSession.waiveServiceCharge ? 'Restore' : 'Waive'}
                              </button>
                            </div>
                            <span className="font-semibold text-black tabular-nums">
                              {formatLkr(bill.serviceCharge)}
                            </span>
                          </div>
                        )}
                        {bill.vat > 0 && (
                          <div className="flex items-center justify-between">
                            <span>VAT ({bill.vatPercent}%)</span>
                            <span className="font-semibold text-black tabular-nums">
                              {formatLkr(bill.vat)}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-[#6B6B6B]">Final Bill</span>
                      <span className="text-[22px] font-bold text-black tabular-nums">
                        {formatLkr(bill.grandTotal)}
                      </span>
                    </div>

                    {/* 1-Tap Payment Method Selector & Bill Settle Action */}
                    {effectiveActor.role === 'restaurant_owner' ||
                    restaurant?.billingConfig?.allowWaiterBillSettle !== false ? (
                      <>
                        <div className="space-y-2 pb-1">
                          <div className="text-[11px] font-semibold text-[#3C3C43]/75">
                            Select Payment Method <span className="text-[#FF3B30]">*</span>
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            {(
                              [
                                { id: 'cash', label: 'Cash' },
                                { id: 'card', label: 'Card' },
                                { id: 'split', label: 'Split' },
                              ] as const
                            ).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                  setSettleMethod(opt.id);
                                  if (opt.id === 'split' && !settleCashInput) {
                                    setSettleCashInput(String(Math.round(bill.grandTotal / 2)));
                                  }
                                }}
                                className={`h-9 rounded-xl text-xs font-semibold cursor-pointer transition ${
                                  settleMethod === opt.id
                                    ? 'bg-black text-white'
                                    : 'bg-[#F2F2F7] text-[#3C3C43] hover:bg-[#E5E5EA]'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                          {settleMethod === 'split' && (() => {
                            const cashPart = Math.max(
                              0,
                              Math.min(bill.grandTotal, Math.round(Number(settleCashInput) || 0)),
                            );
                            const cardPart = Math.max(0, bill.grandTotal - cashPart);
                            return (
                              <div className="grid grid-cols-2 gap-2 text-xs pt-0.5">
                                <div>
                                  <label className="block text-[10px] font-semibold text-[#3C3C43]/70 mb-0.5">
                                    Cash Paid (LKR)
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    max={bill.grandTotal}
                                    value={settleCashInput}
                                    onChange={(e) => setSettleCashInput(e.target.value)}
                                    className="w-full h-9 px-3 rounded-xl bg-[#F2F2F7] border border-black/8 text-xs font-semibold tabular-nums"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] font-semibold text-[#3C3C43]/70 mb-0.5">
                                    Card Remainder
                                  </label>
                                  <div className="h-9 px-3 rounded-xl bg-[#F2F2F7]/70 border border-black/6 flex items-center text-xs font-bold tabular-nums text-black">
                                    {formatLkr(cardPart)}
                                  </div>
                                </div>
                              </div>
                            );
                          })()}
                        </div>

                        <div className="flex items-center gap-2">
                          {restaurant?.printerConfig?.enabled && (
                            <button
                              type="button"
                              onClick={() =>
                                void printThermalDocument(restaurant.printerConfig, {
                                  kind: 'bill',
                                  restaurant,
                                  locationTitle,
                                  sessionCode: selectedSession.code,
                                  orders: sessionOrders,
                                  bill,
                                  roomRateUnit: roomTable?.roomRateUnit,
                                }).catch((err) =>
                                  setErrorMsg(
                                    err instanceof Error ? err.message : 'Thermal print failed.',
                                  ),
                                )
                              }
                              className="h-12 px-4 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer ios-press"
                            >
                              <Printer className="w-4 h-4" />
                              <span>Print</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId === selectedSession.id || hasUnserved || !settleMethod}
                            onClick={() => {
                              if (!settleMethod) return;
                              const id = selectedSession.id;
                              const total = bill.grandTotal;
                              const cashPart =
                                settleMethod === 'card'
                                  ? 0
                                  : settleMethod === 'split'
                                    ? Math.max(0, Math.min(total, Math.round(Number(settleCashInput) || 0)))
                                    : total;
                              const cardPart = Math.max(0, total - cashPart);
                              setSelectedSession(null);
                              void closeTableSession(id, {
                                paymentMethod: settleMethod,
                                cashAmountLkr: cashPart,
                                cardAmountLkr: cardPart,
                                totalAmountLkr: total,
                              });
                            }}
                            className="flex-1 h-12 rounded-full bg-black hover:bg-black/85 text-white text-sm font-bold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ios-press"
                          >
                            {hasUnserved
                              ? 'Serve Pending Orders First'
                              : !settleMethod
                                ? 'Select Payment Method'
                                : `Bill Paid (${settleMethod.toUpperCase()}) · Close ${locationTitle}`}
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="space-y-2.5">
                        <div className="rounded-xl bg-[#FF9500]/12 border border-[#FF9500]/25 px-3.5 py-2.5 text-xs font-medium text-[#C96A00]">
                          Bill settlement is restricted to the Cashier Counter POS / Owner in Admin Settings.
                        </div>
                        {restaurant?.printerConfig?.enabled && (
                          <button
                            type="button"
                            onClick={() =>
                              void printThermalDocument(restaurant.printerConfig, {
                                kind: 'bill',
                                restaurant,
                                locationTitle,
                                sessionCode: selectedSession.code,
                                orders: sessionOrders,
                                bill,
                                roomRateUnit: roomTable?.roomRateUnit,
                              }).catch((err) =>
                                setErrorMsg(
                                  err instanceof Error ? err.message : 'Thermal print failed.',
                                ),
                              )
                            }
                            className="w-full h-11 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ios-press"
                          >
                            <Printer className="w-4 h-4" />
                            <span>Print Bill Receipt</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}
            </>
          );
        })()}
      </IosSheet>
      <IosSheet
        open={Boolean(cancelReqOrder)}
        onClose={() => setCancelReqOrder(null)}
        ariaLabel="Request Admin Cancel"
        maxWidthClass="sm:max-w-md"
      >
        {cancelReqOrder && (
          <form onSubmit={handleSubmitCancelRequest} className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-black">
                  Request Admin Cancel · {cancelReqOrder.orderNumber}
                </h2>
                <p className="text-xs text-[#3C3C43]/70">
                  {formatLocationTitle(cancelReqOrder.locationType, cancelReqOrder.tableNumber)} · Notify Property Admin to approve cancellation.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCancelReqOrder(null)}
                className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {['Guest changed mind', 'Wrong item ordered', 'Spilled / Kitchen issue', 'Other'].map(
                (preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setCancelReqReason(preset)}
                    className={`h-8 px-3 rounded-full text-xs font-semibold cursor-pointer ${
                      cancelReqReason === preset
                        ? 'bg-black text-white'
                        : 'bg-[#F2F2F7] text-[#3C3C43]'
                    }`}
                  >
                    {preset}
                  </button>
                ),
              )}
            </div>
            {cancelReqReason === 'Other' && (
              <input
                type="text"
                required
                value={cancelReqCustom}
                onChange={(e) => setCancelReqCustom(e.target.value)}
                placeholder="Type reason for Admin..."
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/8 text-sm"
              />
            )}
            <button
              type="submit"
              disabled={cancelReqBusy}
              className="w-full h-11 rounded-full bg-[#FF3B30] hover:bg-[#E0352B] text-white text-xs font-semibold cursor-pointer disabled:opacity-50 ios-press"
            >
              {cancelReqBusy ? 'Sending to Admin...' : 'Send Cancel Request to Admin'}
            </button>
          </form>
        )}
      </IosSheet>

      {/* Reset PIN & Kick Devices Confirm Sheet */}
      <IosSheet
        open={Boolean(resetPinTarget)}
        onClose={() => !resetPinBusy && setResetPinTarget(null)}
        ariaLabel="Reset PIN confirmation"
        maxWidthClass="sm:max-w-xs"
      >
        {resetPinTarget && (
          <div className="p-5 safe-bottom text-center space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                Reset {formatLocationTitle(resetPinTarget.locationType, resetPinTarget.tableNumber)} PIN?
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                This signs out {resetPinTarget.verifiedDeviceIds?.length ?? 0} connected device(s) and invalidates the old PIN and invite QR.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={resetPinBusy}
                onClick={() => setResetPinTarget(null)}
                className="h-10 rounded-xl bg-slate-100 dark:bg-white/10 text-slate-900 dark:text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Keep Current
              </button>
              <button
                type="button"
                disabled={resetPinBusy}
                onClick={() => void handleConfirmResetPin()}
                className="h-10 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {resetPinBusy ? 'Resetting…' : 'Reset PIN'}
              </button>
            </div>
          </div>
        )}
      </IosSheet>

      {/* New PIN Issued Sheet */}
      <IosSheet
        open={Boolean(resetPinResult)}
        onClose={() => setResetPinResult(null)}
        ariaLabel="New PIN issued"
        maxWidthClass="sm:max-w-xs"
      >
        {resetPinResult && (
          <div className="p-5 safe-bottom text-center space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                {resetPinResult.tableLabel} · New PIN
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Signed out {resetPinResult.kickedCount} device(s). Share this new PIN with the guest.
              </p>
            </div>
            <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 py-3.5">
              <div className="font-mono text-3xl font-bold tracking-[0.25em] text-emerald-700 dark:text-emerald-300">
                {resetPinResult.pinCode}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setResetPinResult(null)}
              className="w-full h-10 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-semibold cursor-pointer"
            >
              Done
            </button>
          </div>
        )}
      </IosSheet>

      {ownerGuardModal}
    </div>
  );
}
