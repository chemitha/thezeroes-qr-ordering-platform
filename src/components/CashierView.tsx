import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Banknote,
  CreditCard,
  Download,
  FileText,
  Printer,
  Receipt,
  Wallet,
  X,
} from 'lucide-react';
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
  DailyZReport,
  Order,
  PaymentMethod,
  Restaurant,
  TableSession,
  ThemePreference,
} from '../shared/types';
import { apiRequest, useRestaurantSocket } from '../utils/api';
import { printThermalDocument } from '../utils/thermalPrinter';
import { IosSheet } from './IosSheet';
import { StatusBanner } from './ui/StatusBanner';
import { ThemeSwitch } from './ui/ThemeSwitch';
import { UniversalProfileMenu } from './ui/UniversalProfileMenu';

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
  const [orders, setOrders] = useState<Order[]>([]);
  const [tables, setTables] = useState<CafeTable[]>([]);
  const [tableSessions, setTableSessions] = useState<TableSession[]>([]);
  const [openShift, setOpenShift] = useState<CashShiftRecord | null>(null);
  const [liveSummary, setLiveSummary] = useState<{
    cashSalesLkr: number;
    cardSalesLkr: number;
    cashInLkr: number;
    cashOutLkr: number;
    expectedCashLkr: number;
  } | null>(null);
  const [zReport, setZReport] = useState<DailyZReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Settle Bill modal
  const [selectedSession, setSelectedSession] = useState<TableSession | null>(null);
  const [settleMethod, setSettleMethod] = useState<PaymentMethod>('cash');
  const [settleCashInput, setSettleCashInput] = useState('');
  const [settleBusy, setSettleBusy] = useState(false);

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

  const loadAll = useCallback(async () => {
    try {
      const [wsRes, shiftRes, zRes] = await Promise.all([
        apiRequest<{
          restaurant: Restaurant;
          orders: Order[];
          tables: CafeTable[];
          tableSessions?: TableSession[];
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
      ]);
      setRestaurant(wsRes.restaurant);
      setOrders(wsRes.orders);
      setTables(wsRes.tables);
      setTableSessions((wsRes.tableSessions ?? []).filter((s) => s.status === 'active'));
      setOpenShift(shiftRes.openShift);
      setLiveSummary(shiftRes.liveSummary);
      setZReport(zRes.report);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load cashier workspace.');
    } finally {
      setLoading(false);
    }
  }, [session.token]);

  useEffect(() => {
    void loadAll();
    const timer = window.setInterval(() => void loadAll(), 15000);
    return () => window.clearInterval(timer);
  }, [loadAll]);

  useRestaurantSocket({ mode: 'staff', token: session.token }, (event) => {
    if (
      event.type === 'order:created' ||
      event.type === 'order:updated' ||
      event.type === 'table_session:closed' ||
      event.type === 'table_session:updated'
    ) {
      void loadAll();
    }
  });

  const computeSessionBill = (ts: TableSession) => {
    const tbl = tables.find((t) => t.id === ts.tableId);
    const isRoom = normalizeLocationType(ts.locationType, ts.tableNumber) === 'room';
    const sessionOrders = orders.filter(
      (o) =>
        o.tableId === ts.tableId &&
        o.status !== 'cancelled' &&
        Date.parse(o.createdAt) >= Date.parse(ts.createdAt) - 5 * 60 * 1000,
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

  const handleSettleSelected = async () => {
    if (!selectedSession) return;
    const { bill } = computeSessionBill(selectedSession);
    const total = bill.grandTotal;
    const cashPart =
      settleMethod === 'card'
        ? 0
        : settleMethod === 'split'
          ? Math.max(0, Math.min(total, Math.round(Number(settleCashInput) || 0)))
          : total;
    const cardPart = Math.max(0, total - cashPart);
    setSettleBusy(true);
    setErrorMsg(null);
    try {
      await apiRequest(`/api/tenant/table-sessions/${encodeURIComponent(selectedSession.id)}/close`, {
        method: 'POST',
        token: session.token,
        body: {
          paymentMethod: settleMethod,
          cashAmountLkr: cashPart,
          cardAmountLkr: cardPart,
          totalAmountLkr: total,
        },
      });
      setBanner(
        `Settled ${formatLocationTitle(selectedSession.locationType, selectedSession.tableNumber)} (${formatLkr(total)} · ${settleMethod.toUpperCase()}).`,
      );
      setSelectedSession(null);
      setSettleMethod('cash');
      setSettleCashInput('');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to settle bill.');
    } finally {
      setSettleBusy(false);
    }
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

  return (
    <div className="min-h-screen bg-[#F2F2F7] text-black flex flex-col">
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

        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Left: Open Table & Room Bills */}
          <div className="lg:col-span-7 bg-white border border-black/8 rounded-[22px] p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-black flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-[#007AFF]" />
                  Open Table &amp; Room Bills ({tableSessions.length})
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
                        <div className="text-xl font-extrabold text-black tabular-nums pt-1">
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
                            setSettleMethod('cash');
                            setSettleCashInput('');
                          }}
                          className="flex-1 h-9 px-3 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold cursor-pointer ios-press"
                        >
                          Settle Bill
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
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
                      <div className="text-[11px] font-semibold text-[#3C3C43]/65">
                        Shift Cash Movements ({openShift.movements.length})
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
                          <span
                            className={`font-bold tabular-nums shrink-0 ${
                              m.direction === 'out' ? 'text-[#FF3B30]' : 'text-[#15803D]'
                            }`}
                          >
                            {m.direction === 'out' ? '-' : '+'}
                            {formatLkr(m.amountLkr)}
                          </span>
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
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-black flex items-center gap-2">
                    <FileText className="w-4 h-4 text-[#007AFF]" />
                    Today&apos;s Z-Report ({zReport.date})
                  </h2>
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
                <div className="flex items-center gap-2">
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
                    className="flex-1 h-9 px-3 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print Z-Report
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const blob = new Blob([JSON.stringify(zReport, null, 2)], {
                        type: 'application/json',
                      });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `z-report-${zReport.date}.json`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="h-9 px-3.5 rounded-full bg-white border border-black/10 hover:bg-[#F2F2F7] text-black text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    JSON
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Settle Bill Modal */}
      <IosSheet
        open={Boolean(selectedSession)}
        onClose={() => setSelectedSession(null)}
        ariaLabel="Settle Bill"
        maxWidthClass="sm:max-w-md"
      >
        {selectedSession && (() => {
          const { hasUnserved, bill } = computeSessionBill(selectedSession);
          const title = formatLocationTitle(selectedSession.locationType, selectedSession.tableNumber);
          const cashPart = Math.max(
            0,
            Math.min(bill.grandTotal, Math.round(Number(settleCashInput) || 0)),
          );
          const cardPart = Math.max(0, bill.grandTotal - cashPart);
          return (
            <div className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-black">Settle {title}</h2>
                  <p className="text-xs text-[#3C3C43]/70">
                    Total due: <strong className="text-black">{formatLkr(bill.grandTotal)}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedSession(null)}
                  className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {hasUnserved && (
                <div className="rounded-xl bg-[#FF9500]/12 border border-[#FF9500]/25 px-3.5 py-2 text-xs font-medium text-[#C96A00]">
                  Note: Some orders on this table are not marked Served yet.
                </div>
              )}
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
                    className={`h-10 rounded-xl text-xs font-semibold cursor-pointer ${
                      settleMethod === opt.id
                        ? 'bg-black text-white'
                        : 'bg-[#F2F2F7] text-[#3C3C43]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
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
                disabled={settleBusy}
                onClick={() => void handleSettleSelected()}
                className="w-full h-11 rounded-full bg-black hover:bg-black/85 text-white text-sm font-bold cursor-pointer disabled:opacity-50 ios-press"
              >
                {settleBusy ? 'Settling...' : `Mark Paid (${formatLkr(bill.grandTotal)}) · Close`}
              </button>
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
              className="w-full h-11 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 ios-press"
            >
              {shiftBusy ? 'Saving...' : 'Save Cash Movement'}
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
                className="w-full h-11 rounded-full bg-black hover:bg-black/85 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 ios-press"
              >
                {shiftBusy ? 'Closing Shift...' : 'Confirm & Close Shift'}
              </button>
            </form>
          );
        })()}
      </IosSheet>
    </div>
  );
}
