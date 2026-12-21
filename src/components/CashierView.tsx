import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ButtonSpinner } from './ui/ButtonSpinner';
import { LocalSyncGuardModal } from './LocalSyncGuardModal';
import { LocalSyncStatusBadge } from './LocalSyncStatusBadge';
import {
  Archive,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Banknote,
  BedDouble,
  CheckCircle2,
  CreditCard,
  Download,
  Eye,
  FileText,
  KeyRound,
  Printer,
  Receipt,
  Save,
  ShoppingBag,
  Trash2,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { LocalHubTopBanner } from './LocalHubTopBanner';
import { ReservationsPanel } from './ReservationsPanel';
import {
  calculateFinalBill,
  formatLkr,
  formatLocationTitle,
  normalizeLocationType,
} from '../shared/orderLogic';
import type {
  AuthSession,
  CafeTable,
  CashMovementDirection,
  CashShiftRecord,
  Category,
  DailyZReport,
  LocalSyncGuardState,
  MenuItem,
  Order,
  PaymentMethod,
  Restaurant,
  TableAccessRequest,
  TableSession,
  ThemePreference,
  ZReportSnapshot,
} from '../shared/types';
import { apiRequest, useRestaurantSocket } from '../utils/api';
import { printThermalDocument } from '../utils/thermalPrinter';
import { IosSheet } from './IosSheet';
import { CounterQuickOrder } from './CounterQuickOrder';
import { ZReportPreviewModal } from './ReportPreview';
import { StatusBanner } from './ui/StatusBanner';
import { CountBubble } from './ui/CountBubble';
import { CashierBoardSkeleton } from './ui/RoleSkeletons';
import { ThemeSwitch } from './ui/ThemeSwitch';
import { OfflineSyncPill } from './ui/OfflineSyncPill';
import { UniversalProfileMenu } from './ui/UniversalProfileMenu';
import {
  loadOfflineSnapshot,
  offlineAwareRequest,
  saveOfflineLanProfile,
  saveOfflineSnapshot,
} from '../utils/offlineQueue';

interface CashierViewProps {
  session: AuthSession;
  onNavigate: (path: string) => void;
  onLogout: () => void;
  theme?: ThemePreference;
  onToggleTheme?: (next: ThemePreference) => void;
}

const CASH_OUT_PRESETS = [
  'Owner Withdrawal',
  'Supplier / Market',
  'Ice / Gas / Milk',
  'Staff Advance',
  'Bank Drop',
  'Other',
];

const CASH_IN_PRESETS = [
  'Owner Float Top-up',
  'Extra Change Added',
  'Walk-in / External Cash',
  'Other',
];

export function CashierView({
  session,
  onNavigate,
  onLogout,
  theme = 'light',
  onToggleTheme,
}: CashierViewProps) {
  const [restaurant, setRestaurant] = useState<Restaurant | null>(session.restaurant);
  const [categories, setCategories] = useState<Category[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [tables, setTables] = useState<CafeTable[]>([]);
  const [tableSessions, setTableSessions] = useState<TableSession[]>([]);
  const [counterRequests, setCounterRequests] = useState<TableAccessRequest[]>([]);
  const [counterPins, setCounterPins] = useState<Record<string, string>>({});
  const [pinBusyId, setPinBusyId] = useState<string | null>(null);
  const [cashierTab, setCashierTab] = useState<'bills' | 'walkin' | 'reservations'>(() => {
    try {
      const saved = sessionStorage.getItem('tz_tab_cashier');
      return saved === 'walkin' || saved === 'reservations' ? saved : 'bills';
    } catch {
      return 'bills';
    }
  });
  const didMountCashierTabSyncRef = useRef(false);
  const [pickupBusyId, setPickupBusyId] = useState<string | null>(null);
  const [openShift, setOpenShift] = useState<CashShiftRecord | null>(null);
  const [liveSummary, setLiveSummary] = useState<{
    cashSalesLkr: number;
    cardSalesLkr: number;
    cashInLkr: number;
    cashOutLkr: number;
    expectedCashLkr: number;
  } | null>(null);
  const [zReport, setZReport] = useState<DailyZReport | null>(null);
  const [zSnapshots, setZSnapshots] = useState<ZReportSnapshot[]>([]);
  const [previewZReport, setPreviewZReport] = useState<{
    report: DailyZReport;
    savedMeta?: { savedAt: string; trigger: ZReportSnapshot['trigger'] };
  } | null>(null);
  const [snapshotBusy, setSnapshotBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Settle Bill modal
  const [selectedSession, setSelectedSession] = useState<TableSession | null>(null);
  const [settleMethod, setSettleMethod] = useState<PaymentMethod | null>(null);
  const [settleCashInput, setSettleCashInput] = useState('');
  const [settleBusy, setSettleBusy] = useState(false);

  const canCashierSettle =
    session.user.role === 'restaurant_owner' ||
    restaurant?.billingConfig?.allowCashierBillSettle !== false;

  // Shift controls
  const [openingFloatInput, setOpeningFloatInput] = useState('10000');
  const [shiftBusy, setShiftBusy] = useState(false);
  const [moveOpen, setMoveOpen] = useState<CashMovementDirection | null>(null);
  const [moveCategory, setMoveCategory] = useState('');
  const [moveAmount, setMoveAmount] = useState('');
  const [moveNote, setMoveNote] = useState('');
  const [closeShiftOpen, setCloseShiftOpen] = useState(false);
  const [countedCashInput, setCountedCashInput] = useState('');
  const [closingNote, setClosingNote] = useState('');
  const [localSyncGuard, setLocalSyncGuard] = useState<LocalSyncGuardState | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [wsRes, shiftRes, zRes, archiveRes] = await Promise.all([
        apiRequest<{
          restaurant: Restaurant;
          categories?: Category[];
          menuItems?: MenuItem[];
          orders: Order[];
          tables: CafeTable[];
          tableSessions?: TableSession[];
          tableAccessRequests?: TableAccessRequest[];
          localSyncGuard?: LocalSyncGuardState | null;
        }>('/api/tenant/workspace', { token: session.token }),
        apiRequest<{
          openShift: CashShiftRecord | null;
          liveSummary: {
            cashSalesLkr: number;
            cardSalesLkr: number;
            cashInLkr: number;
            cashOutLkr: number;
            expectedCashLkr: number;
          } | null;
        }>('/api/tenant/cash-shifts', { token: session.token }),
        apiRequest<{ report: DailyZReport }>('/api/tenant/z-report', {
          token: session.token,
        }),
        apiRequest<{ snapshots: ZReportSnapshot[] }>('/api/tenant/z-reports', {
          token: session.token,
        }).catch(() => ({ snapshots: [] as ZReportSnapshot[] })),
      ]);
      setRestaurant(wsRes.restaurant);
      setLocalSyncGuard(wsRes.localSyncGuard ?? null);
      saveOfflineLanProfile(wsRes.restaurant);
      setCategories(wsRes.categories ?? []);
      setMenuItems(wsRes.menuItems ?? []);
      setOrders(wsRes.orders);
      setTables(wsRes.tables);
      setTableSessions((wsRes.tableSessions ?? []).filter((s) => s.status === 'active'));
      setCounterRequests(
        (wsRes.tableAccessRequests ?? []).filter(
          (r) =>
            r.status === 'pending' &&
            normalizeLocationType(r.locationType, r.tableNumber) === 'counter',
        ),
      );
      setOpenShift(shiftRes.openShift);
      setLiveSummary(shiftRes.liveSummary);
      setZReport(zRes.report);
      setZSnapshots(archiveRes.snapshots ?? []);
      void saveOfflineSnapshot(`cashier_${wsRes.restaurant.id}`, {
        restaurant: wsRes.restaurant,
        categories: wsRes.categories ?? [],
        menuItems: wsRes.menuItems ?? [],
        orders: wsRes.orders,
        tables: wsRes.tables,
        tableSessions: (wsRes.tableSessions ?? []).filter((s) => s.status === 'active'),
        openShift: shiftRes.openShift,
        liveSummary: shiftRes.liveSummary,
        zReport: zRes.report,
      });
    } catch (err) {
      const cached = session.restaurant?.id
        ? await loadOfflineSnapshot<{
            restaurant: Restaurant;
            categories: Category[];
            menuItems: MenuItem[];
            orders: Order[];
            tables: CafeTable[];
            tableSessions: TableSession[];
            openShift: CashShiftRecord | null;
            liveSummary: typeof liveSummary;
            zReport: DailyZReport | null;
          }>(`cashier_${session.restaurant.id}`)
        : null;
      if (cached) {
        setRestaurant(cached.restaurant);
        setCategories(cached.categories ?? []);
        setMenuItems(cached.menuItems ?? []);
        setOrders(cached.orders ?? []);
        setTables(cached.tables ?? []);
        setTableSessions(cached.tableSessions ?? []);
        setOpenShift(cached.openShift);
        setLiveSummary(cached.liveSummary);
        setZReport(cached.zReport);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load cashier workspace.');
      }
    } finally {
      setLoading(false);
    }
  }, [session.token, session.restaurant?.id]);

  useEffect(() => {
    const onSynced = () => void loadAll();
    window.addEventListener('thezeroes:offline-synced', onSynced);
    return () => window.removeEventListener('thezeroes:offline-synced', onSynced);
  }, [loadAll]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!didMountCashierTabSyncRef.current) {
      didMountCashierTabSyncRef.current = true;
      return;
    }
    void loadAll();
  }, [cashierTab, loadAll]);

  useRestaurantSocket(
    { mode: 'staff', token: session.token },
    (event) => {
      if (event.type === 'restaurant:updated') {
        setRestaurant(event.payload.restaurant);
        void loadAll();
      } else if (
        event.type === 'order:created' ||
        event.type === 'order:updated' ||
        event.type === 'table_session:closed' ||
        event.type === 'table_session:updated' ||
        event.type === 'table_access:requested' ||
        event.type === 'table_access:approved' ||
        event.type === 'table_access:denied'
      ) {
        void loadAll();
      }
    },
    () => {
      void loadAll();
    },
  );

  const computeSessionBill = (ts: TableSession) => {
    const tbl = tables.find((t) => t.id === ts.tableId);
    const isRoom = normalizeLocationType(ts.locationType, ts.tableNumber) === 'room';
    const sessionOrders = orders.filter(
      (o) =>
        o.tableId === ts.tableId &&
        o.status !== 'cancelled' &&
        Date.parse(o.createdAt) >= Date.parse(ts.createdAt),
    );
    const foodSubtotal = sessionOrders.reduce((s, o) => s + o.subtotal, 0);
    const hasUnserved = sessionOrders.some((o) => o.status !== 'served');
    const bill = calculateFinalBill({
      foodSubtotal,
      isRoom,
      roomRateLkr: tbl?.roomRateLkr ?? 0,
      roomRateUnit: tbl?.roomRateUnit ?? 'per_night',
      nights: ts.nights ?? 1,
      serviceChargePercent: ts.waiveServiceCharge
        ? 0
        : (restaurant?.billingConfig?.serviceChargePercent ?? 0),
      vatPercent: restaurant?.billingConfig?.vatPercent ?? 0,
      applyServiceChargeToRooms: Boolean(restaurant?.billingConfig?.applyServiceChargeToRooms),
    });
    return { tbl, isRoom, sessionOrders, hasUnserved, bill };
  };

  const settleInFlightRef = useRef(false);
  const handleSettleSelected = async () => {
    if (settleInFlightRef.current || !selectedSession || !settleMethod) return;
    settleInFlightRef.current = true;
    const closingSession = selectedSession;
    const chosenMethod = settleMethod;
    const { bill } = computeSessionBill(closingSession);
    const total = bill.grandTotal;
    const cashPart =
      chosenMethod === 'card'
        ? 0
        : chosenMethod === 'split'
          ? Math.max(0, Math.min(total, Math.round(Number(settleCashInput) || 0)))
          : total;
    const cardPart = Math.max(0, total - cashPart);
    setSettleBusy(true);
    setErrorMsg(null);
    try {
      const result = await offlineAwareRequest(
        `/api/tenant/table-sessions/${encodeURIComponent(closingSession.id)}/close`,
        {
          method: 'POST',
          token: session.token,
          label: `Settle ${formatLocationTitle(closingSession.locationType, closingSession.tableNumber)}`,
          body: {
            paymentMethod: chosenMethod,
            cashAmountLkr: cashPart,
            cardAmountLkr: cardPart,
            totalAmountLkr: total,
          },
        },
      );
      // Immediately update UI and close modal so it never hangs on background reloads
      setTableSessions((prev) => prev.filter((s) => s.id !== closingSession.id));
      setBanner(
        result.queued
          ? `Offline: Queued settlement for ${formatLocationTitle(closingSession.locationType, closingSession.tableNumber)} (${formatLkr(total)} · ${chosenMethod.toUpperCase()}). Will sync automatically.`
          : `Settled ${formatLocationTitle(closingSession.locationType, closingSession.tableNumber)} (${formatLkr(total)} · ${chosenMethod.toUpperCase()}).`,
      );
      setSelectedSession(null);
      setSettleMethod(null);
      setSettleCashInput('');
      setSettleBusy(false);
      settleInFlightRef.current = false;
      void loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to settle bill.');
      setSettleBusy(false);
      settleInFlightRef.current = false;
    }
  };

  const handleDeleteMovement = async (movementId: string) => {
    if (!openShift) return;
    setShiftBusy(true);
    setErrorMsg(null);
    try {
      await apiRequest(
        `/api/tenant/cash-shifts/${encodeURIComponent(openShift.id)}/movements/${encodeURIComponent(movementId)}`,
        {
          method: 'DELETE',
          token: session.token,
        },
      );
      setBanner('Cash movement removed from current shift.');
      void loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not remove cash movement.');
    } finally {
      setShiftBusy(false);
    }
  };

  const handleSaveSnapshotNow = async () => {
    setSnapshotBusy(true);
    setErrorMsg(null);
    try {
      await apiRequest('/api/tenant/z-reports/snapshot', {
        method: 'POST',
        token: session.token,
        body: { date: zReport?.date },
      });
      setBanner(`Saved Z-Report snapshot for ${zReport?.date ?? 'today'} to archive.`);
      void loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save Z-Report snapshot.');
    } finally {
      setSnapshotBusy(false);
    }
  };

  const downloadZReportJson = (report: DailyZReport) => {
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `z-report-${report.date}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadZReportCsv = (report: DailyZReport) => {
    const rows = [
      ['Metric', 'Value (LKR / Count)'],
      ['Date', report.date],
      ['Property', report.restaurantName],
      ['Total Orders', String(report.totalOrders)],
      ['Cancelled Orders', String(report.cancelledOrders)],
      ['Cancelled Value (LKR)', String(report.cancelledValueLkr)],
      ['Settled Bills', String(report.settledBillsCount)],
      ['Food & Beverage Sales (LKR)', String(report.grossFoodLkr)],
      ['Room Charges (LKR)', String(report.roomChargesLkr)],
      ['Service Charge (LKR)', String(report.serviceChargeLkr)],
      ['VAT (LKR)', String(report.vatLkr)],
      ['Grand Total Sales (LKR)', String(report.grandTotalLkr)],
      ['Cash Collected (LKR)', String(report.cashCollectedLkr)],
      ['Card Collected (LKR)', String(report.cardCollectedLkr)],
      ['Open / Unsettled Bills (LKR)', String(report.unsettledOpenLkr)],
    ];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `z-report-${report.date}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleOpenShift = async (e: FormEvent) => {
    e.preventDefault();
    setShiftBusy(true);
    setErrorMsg(null);
    try {
      await apiRequest('/api/tenant/cash-shifts/open', {
        method: 'POST',
        token: session.token,
        body: { openingFloatLkr: Math.max(0, Math.round(Number(openingFloatInput) || 0)) },
      });
      setBanner('Cash drawer shift opened.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not open shift.');
    } finally {
      setShiftBusy(false);
    }
  };

  const handleRecordMovement = async (e: FormEvent) => {
    e.preventDefault();
    if (!openShift || !moveOpen) return;
    setShiftBusy(true);
    setErrorMsg(null);
    try {
      await apiRequest(`/api/tenant/cash-shifts/${encodeURIComponent(openShift.id)}/movements`, {
        method: 'POST',
        token: session.token,
        body: {
          direction: moveOpen,
          amountLkr: Math.round(Number(moveAmount) || 0),
          category: moveCategory || 'Other',
          note: moveNote.trim() || undefined,
        },
      });
      setBanner(
        `Recorded ${moveOpen === 'out' ? 'Cash Out' : 'Cash In'}: ${moveCategory} (${formatLkr(Math.round(Number(moveAmount) || 0))}).`,
      );
      setMoveOpen(null);
      setMoveAmount('');
      setMoveNote('');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not record cash movement.');
    } finally {
      setShiftBusy(false);
    }
  };

  const handleCloseShift = async (e: FormEvent) => {
    e.preventDefault();
    if (!openShift) return;
    setShiftBusy(true);
    setErrorMsg(null);
    try {
      await apiRequest(`/api/tenant/cash-shifts/${encodeURIComponent(openShift.id)}/close`, {
        method: 'POST',
        token: session.token,
        body: {
          countedCashLkr: Math.max(0, Math.round(Number(countedCashInput) || 0)),
          closingNote: closingNote.trim() || undefined,
        },
      });
      setBanner('Cash drawer shift closed and saved to today’s Z-Report.');
      setCloseShiftOpen(false);
      setCountedCashInput('');
      setClosingNote('');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not close shift.');
    } finally {
      setShiftBusy(false);
    }
  };

  if (localSyncGuard?.isLocalHub && localSyncGuard.isFreshLocalSeed) {
    return (
      <LocalSyncGuardModal
        guard={localSyncGuard}
        token={session.token}
        role={session.user.role}
        onSynced={loadAll}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F2F2F7] text-black flex flex-col">
      <LocalHubTopBanner
        restaurantName={restaurant?.name}
        localLanConfig={restaurant?.localLanConfig}
      />
      <header className="bg-white/85 backdrop-blur-md border-b border-black/8 px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sticky top-0 z-30 ios-chrome">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onNavigate(session.user.role === 'restaurant_owner' ? '/admin' : '/')}
            aria-label="Back"
            className="w-9 h-9 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] flex items-center justify-center text-black cursor-pointer ios-press shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-full bg-[#34C759]/15 text-[#15803D] flex items-center justify-center shrink-0">
              <Wallet className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-[15px] font-bold tracking-[-0.01em] text-black truncate">
                {restaurant?.name ?? 'Cashier'} · Counter POS
              </div>
              <div className="text-[11px] text-[#3C3C43]/70 hidden sm:block">
                Open Bills, Receipt Printing &amp; Cash Drawer Reconciliation
              </div>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <LocalSyncStatusBadge
            guard={localSyncGuard}
            token={session.token}
            onSynced={loadAll}
          />
          <OfflineSyncPill />
          {onToggleTheme && <ThemeSwitch compact theme={theme} onToggle={onToggleTheme} />}
          <UniversalProfileMenu
            mode="staff"
            session={session}
            currentPath="/cashier"
            onNavigate={onNavigate}
            onLogout={onLogout}
            theme={theme}
          />
        </div>
      </header>

      <main className="max-w-7xl mx-auto w-full p-4 sm:p-6 space-y-5">
        {banner && <StatusBanner message={banner} tone="info" onDismiss={() => setBanner(null)} />}
        {errorMsg && (
          <StatusBanner message={errorMsg} tone="error" onDismiss={() => setErrorMsg(null)} />
        )}

        {/* Cashier Mode Switcher */}
        <div className="w-full overflow-x-auto no-scrollbar scroll-fade-x px-1">
          <div className="inline-flex items-center gap-0.5 flex-nowrap rounded-full bg-white dark:bg-[#1C1C1E] border border-black/8 dark:border-white/10 p-1 shadow-2xs">
            <button
              type="button"
              onClick={() => {
                setCashierTab('bills');
                try {
                  sessionStorage.setItem('tz_tab_cashier', 'bills');
                } catch {}
              }}
              className={`h-9 px-3.5 sm:px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition ${
                cashierTab === 'bills'
                  ? 'bg-black dark:bg-white text-white dark:text-slate-950'
                  : 'text-[#3C3C43] dark:text-slate-300'
              }`}
            >
              <Receipt className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">Bills</span>
              <span className="hidden sm:inline">Open Bills &amp; Drawer</span>
              <CountBubble count={tableSessions.length} tone={cashierTab === 'bills' ? 'inverted' : 'neutral'} />
            </button>
            <button
              type="button"
              onClick={() => {
                setCashierTab('walkin');
                try {
                  sessionStorage.setItem('tz_tab_cashier', 'walkin');
                } catch {}
              }}
              className={`h-9 px-3.5 sm:px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition ${
                cashierTab === 'walkin'
                  ? 'bg-[#34C759] text-white'
                  : 'text-[#3C3C43] dark:text-slate-300'
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">Walk-In</span>
              <span className="hidden sm:inline">Walk-In / Takeaway Order</span>
            </button>
            {restaurant?.reservationsEnabled && restaurant.activeServiceMode !== 'tables' && (
              <button
                type="button"
                onClick={() => {
                  setCashierTab('reservations');
                  try {
                    sessionStorage.setItem('tz_tab_cashier', 'reservations');
                  } catch {}
                }}
                className={`h-9 px-3.5 sm:px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition ${
                  cashierTab === 'reservations'
                    ? 'bg-purple-600 text-white'
                    : 'text-[#3C3C43] dark:text-slate-300'
                }`}
              >
                <BedDouble className="w-3.5 h-3.5 shrink-0" />
                <span>Reservations</span>
              </button>
            )}
          </div>
        </div>

        {/* Ready for Counter Pickup Strip */}
        {(() => {
          const readyPickups = orders.filter(
            (o) =>
              (o.orderChannel === 'counter_takeaway' || o.orderChannel === 'counter_dine_in') &&
              o.status === 'ready',
          );
          if (readyPickups.length === 0) return null;
          return (
            <div className="bg-[#34C759]/10 border border-[#34C759]/35 rounded-[22px] p-4 space-y-2.5">
              <div className="text-xs font-extrabold text-[#15803D] flex items-center gap-1.5">
                <ShoppingBag className="w-4 h-4" />
                Ready for Counter Pickup
                <CountBubble count={readyPickups.length} tone="green" />
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {readyPickups.map((ord) => (
                  <div
                    key={ord.id}
                    className="rounded-2xl bg-white border border-black/8 p-3 flex items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-black truncate">
                        {ord.orderNumber}
                        {ord.customerName ? ` · ${ord.customerName}` : ''}
                      </div>
                      <div className="text-[11px] text-[#3C3C43]/75 truncate">
                        {ord.items.map((it) => `${it.quantity}× ${it.name}`).join(', ')}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={pickupBusyId === ord.id}
                      onClick={() => {
                        setPickupBusyId(ord.id);
                        void apiRequest(`/api/tenant/orders/${encodeURIComponent(ord.id)}/status`, {
                          method: 'PATCH',
                          token: session.token,
                          body: { status: 'served' },
                        })
                          .then(() => {
                            setOrders((prev) =>
                              prev.map((x) => (x.id === ord.id ? { ...x, status: 'served' } : x)),
                            );
                            setBanner(`${ord.orderNumber} handed over & marked Collected.`);
                          })
                          .catch((err) =>
                            setErrorMsg(
                              err instanceof Error ? err.message : 'Could not update pickup status.',
                            ),
                          )
                          .finally(() => setPickupBusyId(null));
                      }}
                      className="h-8 px-3 rounded-full bg-[#34C759] hover:bg-[#2DB34E] text-white text-[11px] font-bold shrink-0 cursor-pointer disabled:opacity-50 ios-press"
                    >
                      {pickupBusyId === ord.id ? 'Updating...' : 'Mark Collected'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {loading ? (
          <CashierBoardSkeleton />
        ) : cashierTab === 'reservations' &&
          restaurant?.reservationsEnabled &&
          restaurant.activeServiceMode !== 'tables' ? (
          <ReservationsPanel authToken={session.token} onChanged={() => void loadAll()} />
        ) : cashierTab === 'walkin' ? (
          <CounterQuickOrder
            restaurant={restaurant}
            categories={categories}
            menuItems={menuItems}
            token={session.token}
            canSettle={canCashierSettle}
            openShift={openShift}
            onOrderPlaced={(_order, msg) => {
              setBanner(msg);
              void loadAll();
            }}
            onError={(msg) => setErrorMsg(msg)}
          />
        ) : (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Left: Counter QR PIN Approvals + Open Table & Room Bills */}
          <div className="lg:col-span-7 space-y-5">
            {counterRequests.length > 0 && (
              <div className="bg-white border border-[#FF9500]/30 rounded-[22px] p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-black flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-[#FF9500]" />
                    Counter QR Guest Approvals
                    <CountBubble count={counterRequests.length} tone="amber" />
                  </h2>
                  <span className="text-[11px] text-[#3C3C43]/65">
                    Enter guest&apos;s 4-digit PIN
                  </span>
                </div>
                <div className="space-y-2.5">
                  {counterRequests.map((reqItem) => {
                    const pinVal = counterPins[reqItem.id] ?? '';
                    const busy = pinBusyId === reqItem.id;
                    return (
                      <div
                        key={reqItem.id}
                        className="rounded-2xl bg-[#FFF9F0] border border-[#FF9500]/20 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-black">
                            {formatLocationTitle(reqItem.locationType, reqItem.tableNumber)}
                          </div>
                          <div className="text-[11px] text-[#3C3C43]/70">
                            Walk-in guest waiting to unlock ordering
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={4}
                            value={pinVal}
                            onChange={(e) =>
                              setCounterPins((p) => ({
                                ...p,
                                [reqItem.id]: e.target.value.replace(/\D+/g, '').slice(0, 4),
                              }))
                            }
                            placeholder="PIN"
                            aria-label="Guest 4-digit Counter PIN"
                            className="w-20 h-9 px-2.5 rounded-xl bg-white border border-black/15 text-center text-sm font-bold tracking-widest tabular-nums"
                          />
                          <button
                            type="button"
                            disabled={busy || pinVal.length !== 4}
                            onClick={async () => {
                              setPinBusyId(reqItem.id);
                              setErrorMsg(null);
                              try {
                                await apiRequest(
                                  `/api/tenant/table-access/${encodeURIComponent(reqItem.id)}/approve`,
                                  {
                                    method: 'POST',
                                    token: session.token,
                                    body: { pinCode: pinVal },
                                  },
                                );
                                setCounterRequests((p) => p.filter((x) => x.id !== reqItem.id));
                                setBanner('Counter guest unlocked for ordering.');
                                void loadAll();
                              } catch (err) {
                                setErrorMsg(err instanceof Error ? err.message : 'Invalid PIN.');
                              } finally {
                                setPinBusyId(null);
                              }
                            }}
                            className="h-9 px-3 rounded-full bg-[#34C759] hover:bg-[#2DB34E] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              setPinBusyId(reqItem.id);
                              try {
                                await apiRequest(
                                  `/api/tenant/table-access/${encodeURIComponent(reqItem.id)}/deny`,
                                  {
                                    method: 'POST',
                                    token: session.token,
                                  },
                                );
                                setCounterRequests((p) => p.filter((x) => x.id !== reqItem.id));
                              } finally {
                                setPinBusyId(null);
                              }
                            }}
                            aria-label="Deny counter request"
                            className="w-9 h-9 rounded-full bg-[#FF3B30]/12 hover:bg-[#FF3B30]/20 text-[#FF3B30] flex items-center justify-center cursor-pointer"
                          >
                            <XCircle className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

          <div className="bg-white border border-black/8 rounded-[22px] p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-black flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-[#007AFF]" />
                  Open Table &amp; Room Bills
                  <CountBubble count={tableSessions.length} tone="blue" />
                </h2>
                <p className="text-xs text-[#3C3C43]/70 mt-0.5">
                  Print thermal receipts or settle bills with Cash, Card, or Split payment.
                </p>
              </div>
            </div>

            {loading ? (
              <div className="py-10 text-center text-xs text-[#3C3C43]/60">Loading open bills...</div>
            ) : tableSessions.length === 0 ? (
              <div className="rounded-2xl bg-[#F2F2F7] p-8 text-center text-xs text-[#3C3C43]/70">
                No active table or room bills right now.
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 gap-3">
                {tableSessions.map((ts) => {
                  const { tbl, sessionOrders, hasUnserved, bill } = computeSessionBill(ts);
                  const title = formatLocationTitle(ts.locationType, ts.tableNumber);
                  return (
                    <div
                      key={ts.id}
                      className="rounded-2xl border border-black/8 bg-[#F2F2F7]/50 p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-sm text-black">{title}</span>
                          <span className="font-mono text-[11px] px-2 py-0.5 rounded-full bg-white border border-black/8 text-[#3C3C43]">
                            PIN {ts.code}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#3C3C43]/70">
                          {sessionOrders.length} {sessionOrders.length === 1 ? 'order' : 'orders'}
                          {hasUnserved ? ' · Pending items in kitchen' : ' · Ready to settle'}
                        </div>
                        {sessionOrders.length > 0 && (
                          <div className="text-[11px] text-[#3C3C43]/80 line-clamp-2 leading-snug">
                            {sessionOrders
                              .flatMap((o) => o.items.map((it) => `${it.quantity}× ${it.name}`))
                              .slice(0, 4)
                              .join(', ')}
                            {sessionOrders.flatMap((o) => o.items).length > 4 ? ' …' : ''}
                          </div>
                        )}
                        <div className="text-xl font-extrabold text-black tabular-nums pt-0.5">
                          {formatLkr(bill.grandTotal)}
                        </div>
                        {(bill.roomCharge > 0 || bill.serviceCharge > 0 || bill.vat > 0) && (
                          <div className="text-[10px] text-[#3C3C43]/65">
                            Food {formatLkr(bill.foodSubtotal)}
                            {bill.roomCharge > 0 ? ` · Room ${formatLkr(bill.roomCharge)}` : ''}
                            {bill.serviceCharge > 0 ? ` · SC ${formatLkr(bill.serviceCharge)}` : ''}
                            {bill.vat > 0 ? ` · VAT ${formatLkr(bill.vat)}` : ''}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {restaurant && (
                          <button
                            type="button"
                            onClick={() =>
                              void printThermalDocument(restaurant.printerConfig, {
                                kind: 'bill',
                                restaurant,
                                locationTitle: title,
                                sessionCode: ts.code,
                                orders: sessionOrders,
                                bill,
                                roomRateUnit: tbl?.roomRateUnit,
                              }).catch((err) =>
                                setErrorMsg(
                                  err instanceof Error ? err.message : 'Receipt print failed.',
                                ),
                              )
                            }
                            className="h-9 px-3 rounded-full bg-white border border-black/10 hover:bg-[#E5E5EA] text-black text-xs font-semibold inline-flex items-center gap-1 cursor-pointer ios-press"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            Print
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSession(ts);
                            setSettleMethod(null);
                            setSettleCashInput('');
                          }}
                          className="flex-1 h-9 px-3 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold cursor-pointer ios-press"
                        >
                          {canCashierSettle ? 'View & Settle' : 'View Bill'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          </div>

          {/* Right: Cash Drawer Shift & Today's Z-Report */}
          <div className="lg:col-span-5 space-y-5">
            <div className="bg-white border border-black/8 rounded-[22px] p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-black flex items-center gap-2">
                  <Banknote className="w-4 h-4 text-[#15803D]" />
                  Cash Drawer Shift
                </h2>
                {openShift && (
                  <span className="px-2.5 py-0.5 rounded-full bg-[#34C759]/15 text-[#15803D] text-[10px] font-bold">
                    SHIFT OPEN
                  </span>
                )}
              </div>

              {!openShift ? (
                <form onSubmit={handleOpenShift} className="space-y-3">
                  <p className="text-xs text-[#3C3C43]/75">
                    Enter your starting drawer change (Opening Float) to begin tracking Cash sales, Owner/Supplier cash-outs, and End-of-Shift count.
                  </p>
                  <div>
                    <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                      Opening Float (LKR)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={100}
                      required
                      value={openingFloatInput}
                      onChange={(e) => setOpeningFloatInput(e.target.value)}
                      className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm font-semibold tabular-nums"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={shiftBusy}
                    className="w-full h-10 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold cursor-pointer disabled:opacity-50 ios-press"
                  >
                    {shiftBusy ? 'Opening Shift...' : 'Start Cash Drawer Shift'}
                  </button>
                </form>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-2xl bg-[#F2F2F7] p-4 space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-[#3C3C43]/75">Opening Float</span>
                      <span className="font-semibold tabular-nums">
                        {formatLkr(openShift.openingFloatLkr)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#3C3C43]/75">Cash Sales (This Shift)</span>
                      <span className="font-semibold text-[#15803D] tabular-nums">
                        +{formatLkr(liveSummary?.cashSalesLkr ?? 0)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#3C3C43]/75">Business Cash In</span>
                      <span className="font-semibold text-[#15803D] tabular-nums">
                        +{formatLkr(liveSummary?.cashInLkr ?? 0)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#3C3C43]/75">Business Cash Out</span>
                      <span className="font-semibold text-[#FF3B30] tabular-nums">
                        -{formatLkr(liveSummary?.cashOutLkr ?? 0)}
                      </span>
                    </div>
                    <div className="pt-2 border-t border-black/8 flex justify-between text-sm font-extrabold text-black">
                      <span>Expected Cash in Drawer</span>
                      <span className="tabular-nums">
                        {formatLkr(liveSummary?.expectedCashLkr ?? openShift.openingFloatLkr)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[11px] text-[#3C3C43]/70 pt-0.5">
                      <span className="inline-flex items-center gap-1">
                        <CreditCard className="w-3 h-3" /> Card Sales (Bank)
                      </span>
                      <span className="font-semibold tabular-nums">
                        {formatLkr(liveSummary?.cardSalesLkr ?? 0)}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMoveOpen('out');
                        setMoveCategory(CASH_OUT_PRESETS[0]);
                        setMoveAmount('');
                        setMoveNote('');
                      }}
                      className="h-10 px-3 rounded-full bg-[#FF3B30]/10 hover:bg-[#FF3B30]/18 text-[#FF3B30] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ios-press"
                    >
                      <ArrowUpRight className="w-4 h-4" />
                      Cash Out
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMoveOpen('in');
                        setMoveCategory(CASH_IN_PRESETS[0]);
                        setMoveAmount('');
                        setMoveNote('');
                      }}
                      className="h-10 px-3 rounded-full bg-[#34C759]/12 hover:bg-[#34C759]/20 text-[#15803D] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ios-press"
                    >
                      <ArrowDownLeft className="w-4 h-4" />
                      Cash In
                    </button>
                  </div>

                  {openShift.movements.length > 0 && (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                      <div className="text-[11px] font-semibold text-[#3C3C43]/65 flex items-center gap-1.5">
                        Shift Cash Movements
                        <CountBubble count={openShift.movements.length} />
                      </div>
                      {openShift.movements.map((m) => (
                        <div
                          key={m.id}
                          className="rounded-xl bg-[#F2F2F7]/70 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-black truncate">{m.category}</div>
                            <div className="text-[10px] text-[#3C3C43]/65 truncate">
                              {m.note ? `${m.note} · ` : ''}
                              {m.recordedByName}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`font-bold tabular-nums ${
                                m.direction === 'out' ? 'text-[#FF3B30]' : 'text-[#15803D]'
                              }`}
                            >
                              {m.direction === 'out' ? '-' : '+'}
                              {formatLkr(m.amountLkr)}
                            </span>
                            <button
                              type="button"
                              disabled={shiftBusy}
                              onClick={() => void handleDeleteMovement(m.id)}
                              title="Undo movement"
                              aria-label="Undo movement"
                              className="w-6 h-6 rounded-full hover:bg-black/8 text-[#3C3C43]/60 hover:text-[#FF3B30] flex items-center justify-center cursor-pointer disabled:opacity-40"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setCountedCashInput(
                        String(liveSummary?.expectedCashLkr ?? openShift.openingFloatLkr),
                      );
                      setClosingNote('');
                      setCloseShiftOpen(true);
                    }}
                    className="w-full h-10 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold cursor-pointer ios-press"
                  >
                    Close Shift &amp; Count Drawer
                  </button>
                </div>
              )}
            </div>

            {/* Today's Z-Report Quick Card */}
            {zReport && (
              <div className="bg-white border border-black/8 rounded-[22px] p-5 sm:p-6 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-black flex items-center gap-2">
                    <FileText className="w-4 h-4 text-[#007AFF]" />
                    Today&apos;s Z-Report ({zReport.date})
                  </h2>
                  <button
                    type="button"
                    disabled={snapshotBusy}
                    onClick={() => void handleSaveSnapshotNow()}
                    className="h-7 px-2.5 rounded-full bg-[#007AFF]/10 hover:bg-[#007AFF]/18 text-[#007AFF] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3 h-3" />
                    {snapshotBusy ? 'Saving...' : 'Save Snapshot'}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl bg-[#F2F2F7] p-3">
                    <div className="text-[10px] text-[#3C3C43]/65 font-semibold">Cash Collected</div>
                    <div className="text-sm font-extrabold text-[#15803D] tabular-nums mt-0.5">
                      {formatLkr(zReport.cashCollectedLkr)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#F2F2F7] p-3">
                    <div className="text-[10px] text-[#3C3C43]/65 font-semibold">Card Collected</div>
                    <div className="text-sm font-extrabold text-[#007AFF] tabular-nums mt-0.5">
                      {formatLkr(zReport.cardCollectedLkr)}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPreviewZReport({ report: zReport })}
                    className="flex-1 h-9 px-3 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ios-press"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Preview Report
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void printThermalDocument(restaurant?.printerConfig, {
                        kind: 'z_report',
                        report: zReport,
                      }).catch((err) =>
                        setErrorMsg(err instanceof Error ? err.message : 'Z-Report print failed.'),
                      )
                    }
                    className="h-9 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadZReportCsv(zReport)}
                    className="h-9 px-3 rounded-full bg-white border border-black/10 hover:bg-[#F2F2F7] text-black text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadZReportJson(zReport)}
                    className="h-9 px-3 rounded-full bg-white border border-black/10 hover:bg-[#F2F2F7] text-black text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    JSON
                  </button>
                </div>

                {/* Saved Daily Z-Reports Archive */}
                <div className="pt-3 border-t border-black/8 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-black inline-flex items-center gap-1.5">
                      <Archive className="w-3.5 h-3.5 text-[#3C3C43]/70" />
                      Saved Daily Z-Reports
                      <CountBubble count={zSnapshots.length} />
                    </span>
                    <span className="text-[10px] text-[#3C3C43]/60">Auto-saved daily &amp; on shift close</span>
                  </div>
                  {zSnapshots.length === 0 ? (
                    <div className="rounded-xl bg-[#F2F2F7]/70 px-3 py-2.5 text-[11px] text-[#3C3C43]/65">
                      No archived snapshots yet. Snapshots save automatically when you close a shift or at day end.
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                      {zSnapshots.map((snap) => (
                        <div
                          key={snap.id}
                          className="rounded-xl bg-[#F2F2F7]/70 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-black tabular-nums">{snap.date}</span>
                              <span className="text-[9px] font-semibold uppercase px-1.5 py-0.5 rounded-full bg-white border border-black/8 text-[#3C3C43]/75">
                                {snap.trigger === 'shift_close'
                                  ? 'Shift Close'
                                  : snap.trigger === 'auto_daily'
                                    ? 'Auto Daily'
                                    : 'Manual'}
                              </span>
                            </div>
                            <div className="text-[10px] text-[#3C3C43]/70 tabular-nums mt-0.5">
                              Total {formatLkr(snap.report.grandTotalLkr)} · Cash {formatLkr(snap.report.cashCollectedLkr)} · Card {formatLkr(snap.report.cardCollectedLkr)}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewZReport({
                                  report: snap.report,
                                  savedMeta: { savedAt: snap.savedAt, trigger: snap.trigger },
                                })
                              }
                              title="Preview Z-Report"
                              className="w-7 h-7 rounded-full bg-black text-white hover:bg-black/85 flex items-center justify-center cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void printThermalDocument(restaurant?.printerConfig, {
                                  kind: 'z_report',
                                  report: snap.report,
                                }).catch((err) =>
                                  setErrorMsg(err instanceof Error ? err.message : 'Print failed.'),
                                )
                              }
                              title="Print Z-Report"
                              className="w-7 h-7 rounded-full bg-white border border-black/10 hover:bg-[#E5E5EA] flex items-center justify-center cursor-pointer"
                            >
                              <Printer className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadZReportCsv(snap.report)}
                              title="Download CSV"
                              className="h-7 px-2 rounded-full bg-white border border-black/10 hover:bg-[#E5E5EA] text-[10px] font-semibold cursor-pointer"
                            >
                              CSV
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadZReportJson(snap.report)}
                              title="Download JSON"
                              className="h-7 px-2 rounded-full bg-white border border-black/10 hover:bg-[#E5E5EA] text-[10px] font-semibold cursor-pointer"
                            >
                              JSON
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
        )}
      </main>

      {/* Settle Bill Modal */}
      <IosSheet
        open={Boolean(selectedSession)}
        onClose={() => {
          setSelectedSession(null);
          setSettleMethod(null);
          setSettleCashInput('');
        }}
        ariaLabel="Settle Bill"
        maxWidthClass="sm:max-w-lg"
      >
        {selectedSession && (() => {
          const { tbl, isRoom, sessionOrders, hasUnserved, bill } = computeSessionBill(selectedSession);
          const title = formatLocationTitle(selectedSession.locationType, selectedSession.tableNumber);
          const cashPart = Math.max(
            0,
            Math.min(bill.grandTotal, Math.round(Number(settleCashInput) || 0)),
          );
          const cardPart = Math.max(0, bill.grandTotal - cashPart);
          return (
            <div className="p-6 space-y-4 max-h-[85vh] overflow-y-auto">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-black">Settle {title}</h2>
                  <p className="text-xs text-[#3C3C43]/70">
                    PIN <span className="font-mono font-semibold">{selectedSession.code}</span> · {sessionOrders.length}{' '}
                    {sessionOrders.length === 1 ? 'order' : 'orders'}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {restaurant && (
                    <button
                      type="button"
                      onClick={() =>
                        void printThermalDocument(restaurant.printerConfig, {
                          kind: 'bill',
                          restaurant,
                          locationTitle: title,
                          sessionCode: selectedSession.code,
                          orders: sessionOrders,
                          bill,
                          roomRateUnit: tbl?.roomRateUnit,
                        }).catch((err) =>
                          setErrorMsg(err instanceof Error ? err.message : 'Receipt print failed.'),
                        )
                      }
                      className="h-8 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Print Bill
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSession(null);
                      setSettleMethod(null);
                      setSettleCashInput('');
                    }}
                    className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {hasUnserved && (
                <div className="rounded-xl bg-[#FF9500]/12 border border-[#FF9500]/25 px-3.5 py-2 text-xs font-medium text-[#C96A00]">
                  Note: Some orders on this table are not marked Served yet.
                </div>
              )}

              {/* Full Itemized Orders Breakdown */}
              <div className="rounded-2xl border border-black/8 bg-[#F2F2F7]/50 p-3.5 space-y-2.5">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#3C3C43]/65">
                  Itemized Bill Breakdown
                </div>
                {sessionOrders.length === 0 ? (
                  <div className="text-xs text-[#3C3C43]/70">No food/beverage orders on this bill.</div>
                ) : (
                  <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                    {sessionOrders.map((ord) => (
                      <div key={ord.id} className="rounded-xl bg-white border border-black/6 p-2.5 space-y-1">
                        <div className="flex items-center justify-between text-[10px] text-[#3C3C43]/65">
                          <span className="font-mono font-bold text-black">{ord.orderNumber}</span>
                          <span className="uppercase font-semibold">{ord.status}</span>
                        </div>
                        {ord.items.map((item, idx) => (
                          <div key={`${ord.id}-${idx}`} className="flex items-start justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              <span className="font-semibold text-black">
                                {item.quantity}× {item.name}
                              </span>
                              {item.selectedOptions && item.selectedOptions.length > 0 && (
                                <div className="text-[10px] text-[#3C3C43]/65">
                                  + {item.selectedOptions.map((m) => m.choiceLabel).join(', ')}
                                </div>
                              )}
                            </div>
                            <span className="font-semibold tabular-nums shrink-0 text-black">
                              {formatLkr(item.lineTotal)}
                            </span>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}

                {/* Subtotal / Room / Service Charge / VAT / Grand Total */}
                <div className="pt-2 border-t border-black/8 space-y-1 text-xs">
                  <div className="flex justify-between text-[#3C3C43]/80">
                    <span>Food &amp; Beverage Subtotal</span>
                    <span className="font-semibold tabular-nums">{formatLkr(bill.foodSubtotal)}</span>
                  </div>
                  {isRoom && bill.roomCharge > 0 && (
                    <div className="flex justify-between text-[#3C3C43]/80">
                      <span>
                        Room Stay ({tbl?.roomRateUnit === 'fixed_stay' ? 'Fixed stay' : `${selectedSession.nights ?? 1} night${(selectedSession.nights ?? 1) === 1 ? '' : 's'} × ${formatLkr(tbl?.roomRateLkr ?? 0)}`})
                      </span>
                      <span className="font-semibold tabular-nums">{formatLkr(bill.roomCharge)}</span>
                    </div>
                  )}
                  {bill.serviceCharge > 0 && (
                    <div className="flex justify-between text-[#3C3C43]/80">
                      <span>Service Charge ({bill.serviceChargePercent}%)</span>
                      <span className="font-semibold tabular-nums">{formatLkr(bill.serviceCharge)}</span>
                    </div>
                  )}
                  {bill.vat > 0 && (
                    <div className="flex justify-between text-[#3C3C43]/80">
                      <span>VAT ({bill.vatPercent}%)</span>
                      <span className="font-semibold tabular-nums">{formatLkr(bill.vat)}</span>
                    </div>
                  )}
                  <div className="pt-1.5 border-t border-black/8 flex justify-between text-sm font-extrabold text-black">
                    <span>Grand Total Due</span>
                    <span className="tabular-nums">{formatLkr(bill.grandTotal)}</span>
                  </div>
                </div>
              </div>

              {canCashierSettle ? (
                <>
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-[#3C3C43]">
                      Select Payment Method <span className="text-[#FF3B30]">*</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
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
                          className={`h-10 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                            settleMethod === opt.id
                              ? 'bg-black text-white'
                              : 'bg-[#F2F2F7] text-[#3C3C43] hover:bg-[#E5E5EA]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {(settleMethod === 'cash' || settleMethod === 'split') && !openShift && (
                    <div className="rounded-xl bg-[#FF9500]/12 border border-[#FF9500]/25 px-3.5 py-2 text-[11px] font-medium text-[#C96A00]">
                      Tip: No Cash Drawer Shift is open. Start a shift on the right to track this cash in your drawer count.
                    </div>
                  )}

                  {settleMethod === 'split' && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-[#3C3C43] mb-1">
                          Cash Paid (LKR)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={bill.grandTotal}
                          value={settleCashInput}
                          onChange={(e) => setSettleCashInput(e.target.value)}
                          className="w-full h-10 px-3 rounded-xl bg-[#F2F2F7] border border-black/8 text-sm font-semibold tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#3C3C43] mb-1">
                          Card Remainder
                        </label>
                        <div className="h-10 px-3 rounded-xl bg-[#F2F2F7]/70 flex items-center text-sm font-bold tabular-nums">
                          {formatLkr(cardPart)}
                        </div>
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={settleBusy || !settleMethod}
                    onClick={() => void handleSettleSelected()}
                    className="w-full h-11 rounded-full bg-black hover:bg-black/85 text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ios-press"
                  >
                    {settleBusy ? (
                      <>
                        <ButtonSpinner className="w-4 h-4" />
                        <span>Settling...</span>
                      </>
                    ) : !settleMethod ? (
                      'Select Payment Method to Settle'
                    ) : (
                      `Mark Paid (${formatLkr(bill.grandTotal)} · ${settleMethod.toUpperCase()}) · Close`
                    )}
                  </button>
                </>
              ) : (
                <div className="rounded-xl bg-[#FF9500]/12 border border-[#FF9500]/25 px-3.5 py-2.5 text-xs font-medium text-[#C96A00]">
                  Cashier bill settlement is disabled in Admin Settings. You can still inspect bills and print receipts.
                </div>
              )}
            </div>
          );
        })()}
      </IosSheet>

      {/* Cash In / Cash Out Modal */}
      <IosSheet
        open={Boolean(moveOpen)}
        onClose={() => setMoveOpen(null)}
        ariaLabel={moveOpen === 'out' ? 'Record Business Cash Out' : 'Record Business Cash In'}
        maxWidthClass="sm:max-w-md"
      >
        {moveOpen && (
          <form onSubmit={handleRecordMovement} className="p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-black">
                {moveOpen === 'out' ? 'Record Cash Out (Paid Out)' : 'Record Cash In (Added)'}
              </h2>
              <button
                type="button"
                onClick={() => setMoveOpen(null)}
                className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(moveOpen === 'out' ? CASH_OUT_PRESETS : CASH_IN_PRESETS).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setMoveCategory(preset)}
                  className={`h-8 px-3 rounded-full text-xs font-semibold cursor-pointer ${
                    moveCategory === preset
                      ? 'bg-black text-white'
                      : 'bg-[#F2F2F7] text-[#3C3C43] hover:bg-[#E5E5EA]'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Amount (LKR) *
              </label>
              <input
                type="number"
                required
                min={1}
                value={moveAmount}
                onChange={(e) => setMoveAmount(e.target.value)}
                placeholder="e.g. 2000"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm font-semibold tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                Reason / Note {moveCategory === 'Other' ? '*' : '(Optional)'}
              </label>
              <input
                type="text"
                required={moveCategory === 'Other'}
                value={moveNote}
                onChange={(e) => setMoveNote(e.target.value)}
                placeholder="e.g. Owner took LKR 2,000 for milk & ice"
                className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={shiftBusy}
              className="w-full h-11 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 ios-press"
            >
              {shiftBusy ? (
                <>
                  <ButtonSpinner />
                  <span>Saving...</span>
                </>
              ) : (
                'Save Cash Movement'
              )}
            </button>
          </form>
        )}
      </IosSheet>

      {/* Close Shift & Transparent Count Modal */}
      <IosSheet
        open={closeShiftOpen}
        onClose={() => setCloseShiftOpen(false)}
        ariaLabel="Close Cash Drawer Shift"
        maxWidthClass="sm:max-w-md"
      >
        {openShift && (() => {
          const expected = liveSummary?.expectedCashLkr ?? openShift.openingFloatLkr;
          const counted = Math.max(0, Math.round(Number(countedCashInput) || 0));
          const variance = counted - expected;
          return (
            <form onSubmit={handleCloseShift} className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-black">Close Shift &amp; Count Drawer</h2>
                <button
                  type="button"
                  onClick={() => setCloseShiftOpen(false)}
                  className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="rounded-2xl bg-[#F2F2F7] p-3.5 text-xs flex justify-between items-center">
                <span className="text-[#3C3C43]/75 font-medium">Expected Cash in Drawer</span>
                <span className="text-base font-extrabold text-black tabular-nums">
                  {formatLkr(expected)}
                </span>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Actual Counted Cash (LKR) *
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  value={countedCashInput}
                  onChange={(e) => setCountedCashInput(e.target.value)}
                  className="w-full h-10 px-3.5 rounded-xl bg-white border border-black/15 text-sm font-bold tabular-nums"
                />
              </div>
              <div
                className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold flex justify-between ${
                  variance === 0
                    ? 'bg-[#34C759]/12 text-[#15803D]'
                    : 'bg-[#FF9500]/12 text-[#C96A00]'
                }`}
              >
                <span>{variance === 0 ? 'Exact Match' : 'Variance Noted (Owner can reconcile)'}</span>
                <span className="tabular-nums">
                  {variance >= 0 ? '+' : ''}
                  {formatLkr(variance)}
                </span>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#3C3C43] mb-1">
                  Closing Note {variance !== 0 ? '(Helpful for Owner review)' : '(Optional)'}
                </label>
                <input
                  type="text"
                  value={closingNote}
                  onChange={(e) => setClosingNote(e.target.value)}
                  placeholder="e.g. Owner took LKR 2,000 earlier or forgot supplier receipt"
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F2F2F7] border border-black/6 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={shiftBusy}
                className="w-full h-11 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 ios-press"
              >
                {shiftBusy ? (
                  <>
                    <ButtonSpinner />
                    <span>Closing Shift...</span>
                  </>
                ) : (
                  'Confirm & Close Shift'
                )}
              </button>
            </form>
          );
        })()}
      </IosSheet>

      <ZReportPreviewModal
        open={Boolean(previewZReport)}
        onClose={() => setPreviewZReport(null)}
        report={previewZReport?.report ?? null}
        savedMeta={previewZReport?.savedMeta}
        printerConfig={restaurant?.printerConfig}
        restaurantSlug={restaurant?.slug}
        onError={(msg) => setErrorMsg(msg)}
      />
    </div>
  );
}
