import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Download,
  ExternalLink,
  FileText,
  Printer,
  Receipt,
  ShieldAlert,
  X,
} from 'lucide-react';
import { formatLkr } from '../shared/orderLogic';
import type { AuthSession, DailyZReport, RestaurantPrinterConfig, ZReportSnapshot } from '../shared/types';
import { ApiError, apiRequest } from '../utils/api';
import { formatThermalPreviewText, printThermalDocument } from '../utils/thermalPrinter';
import { IosSheet } from './IosSheet';
import { CountBubble } from './ui/CountBubble';

export function downloadZReportFile(
  report: DailyZReport,
  format: 'json' | 'csv',
  slug = 'property',
) {
  if (format === 'json') {
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `z-report-${slug}-${report.date}.json`;
    a.click();
    URL.revokeObjectURL(url);
    return;
  }
  const rows = [
    ['Metric', 'Value'],
    ['Date', report.date],
    ['Property', report.restaurantName],
    ['Total Orders', String(report.totalOrders)],
    ['Cancelled Orders', String(report.cancelledOrders)],
    ['Cancelled Value (LKR)', String(report.cancelledValueLkr)],
    ['Settled Bills', String(report.settledBillsCount)],
    ['Food & Beverage (LKR)', String(report.grossFoodLkr)],
    ['Room Charges (LKR)', String(report.roomChargesLkr)],
    ['Service Charge (LKR)', String(report.serviceChargeLkr)],
    ['VAT (LKR)', String(report.vatLkr)],
    ['Grand Total (LKR)', String(report.grandTotalLkr)],
    ['Cash Collected (LKR)', String(report.cashCollectedLkr)],
    ['Card Collected (LKR)', String(report.cardCollectedLkr)],
    ['Open / Unsettled Bills (LKR)', String(report.unsettledOpenLkr)],
  ];
  const csv = rows
    .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
    .join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `z-report-${slug}-${report.date}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

interface ZReportDocumentViewProps {
  report: DailyZReport;
  mode: 'a4' | 'thermal';
  paperWidth?: '80mm' | '58mm';
  savedMeta?: { savedAt: string; trigger: ZReportSnapshot['trigger'] };
}

export function ZReportDocumentView({
  report,
  mode,
  paperWidth = '80mm',
  savedMeta,
}: ZReportDocumentViewProps) {
  if (mode === 'thermal') {
    const text = formatThermalPreviewText({ kind: 'z_report', report }, paperWidth);
    return (
      <div className="flex justify-center py-2">
        <div
          className={`bg-white text-black border border-black/15 shadow-sm rounded-xl p-4 overflow-x-auto ${
            paperWidth === '58mm' ? 'w-[280px]' : 'w-[380px]'
          }`}
        >
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#3C3C43]/60 text-center pb-2 mb-2 border-b border-dashed border-black/15">
            Thermal Preview ({paperWidth})
          </div>
          <pre
            style={{ fontFamily: "'Courier New', Courier, ui-monospace, monospace" }}
            className="text-[11px] leading-[1.45] whitespace-pre text-black"
          >
            {text}
          </pre>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white text-black rounded-2xl border border-black/10 p-5 sm:p-7 space-y-5 shadow-xs">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-black/10 pb-4">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-widest text-[#007AFF]">
            End-of-Day Z-Report · Official Accounting Summary
          </div>
          <h2 className="text-xl font-extrabold text-black mt-0.5">{report.restaurantName}</h2>
          <p className="text-xs text-[#3C3C43]/75 mt-0.5">
            Business Date: <strong className="text-black tabular-nums">{report.date}</strong> (Asia/Colombo)
            {savedMeta && (
              <>
                {' · '}Archived {new Date(savedMeta.savedAt).toLocaleString()} (
                {savedMeta.trigger === 'shift_close'
                  ? 'Shift Close'
                  : savedMeta.trigger === 'auto_daily'
                    ? 'Auto Daily'
                    : 'Manual'}
                )
              </>
            )}
          </p>
        </div>
        <div className="text-right">
          <div className="text-[10px] font-semibold uppercase text-[#3C3C43]/60">Grand Total Sales</div>
          <div className="text-2xl font-black text-black tabular-nums">
            {formatLkr(report.grandTotalLkr)}
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
        <div className="rounded-xl bg-[#34C759]/10 p-3">
          <div className="text-[10px] font-semibold text-[#15803D]">Cash Collected</div>
          <div className="text-base font-extrabold text-[#15803D] tabular-nums mt-0.5">
            {formatLkr(report.cashCollectedLkr)}
          </div>
        </div>
        <div className="rounded-xl bg-[#007AFF]/10 p-3">
          <div className="text-[10px] font-semibold text-[#007AFF]">Card Collected</div>
          <div className="text-base font-extrabold text-[#007AFF] tabular-nums mt-0.5">
            {formatLkr(report.cardCollectedLkr)}
          </div>
        </div>
        <div className="rounded-xl bg-[#F2F2F7] p-3">
          <div className="text-[10px] font-semibold text-[#3C3C43]/70">Settled Bills</div>
          <div className="text-base font-extrabold text-black tabular-nums mt-0.5">
            {report.settledBillsCount}
          </div>
        </div>
        <div className="rounded-xl bg-[#F2F2F7] p-3">
          <div className="text-[10px] font-semibold text-[#3C3C43]/70">Orders / Voided</div>
          <div className="text-base font-extrabold text-black tabular-nums mt-0.5">
            {report.totalOrders} / {report.cancelledOrders}
          </div>
        </div>
      </div>

      {/* Revenue Breakdown */}
      <div className="space-y-1.5">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[#3C3C43]/70">
          Revenue &amp; Tax Breakdown
        </h3>
        <div className="rounded-xl border border-black/8 divide-y divide-black/6 text-xs">
          <div className="px-3.5 py-2.5 flex justify-between">
            <span className="text-[#3C3C43]/80">Food &amp; Beverage Subtotal</span>
            <span className="font-semibold tabular-nums">{formatLkr(report.grossFoodLkr)}</span>
          </div>
          {report.roomChargesLkr > 0 && (
            <div className="px-3.5 py-2.5 flex justify-between">
              <span className="text-[#3C3C43]/80">Hotel Room Stay Charges</span>
              <span className="font-semibold tabular-nums">{formatLkr(report.roomChargesLkr)}</span>
            </div>
          )}
          <div className="px-3.5 py-2.5 flex justify-between">
            <span className="text-[#3C3C43]/80">Service Charge Collected</span>
            <span className="font-semibold tabular-nums">{formatLkr(report.serviceChargeLkr)}</span>
          </div>
          <div className="px-3.5 py-2.5 flex justify-between">
            <span className="text-[#3C3C43]/80">VAT / Tax Collected</span>
            <span className="font-semibold tabular-nums">{formatLkr(report.vatLkr)}</span>
          </div>
          {report.cancelledOrders > 0 && (
            <div className="px-3.5 py-2.5 flex justify-between text-[#FF3B30]">
              <span>Cancelled / Voided Orders ({report.cancelledOrders})</span>
              <span className="font-semibold tabular-nums">{formatLkr(report.cancelledValueLkr)}</span>
            </div>
          )}
          {report.unsettledOpenLkr > 0 && (
            <div className="px-3.5 py-2.5 flex justify-between text-[#C96A00]">
              <span>Still Open / Unsettled Bills</span>
              <span className="font-bold tabular-nums">{formatLkr(report.unsettledOpenLkr)}</span>
            </div>
          )}
          <div className="px-3.5 py-3 flex justify-between bg-[#F2F2F7]/70 font-extrabold text-sm">
            <span>Grand Total</span>
            <span className="tabular-nums">{formatLkr(report.grandTotalLkr)}</span>
          </div>
        </div>
      </div>

      {/* Cash Drawer Shifts */}
      <div className="space-y-1.5">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[#3C3C43]/70 flex items-center gap-1.5">
          Cash Drawer Shifts
          <CountBubble count={report.shifts.length} />
        </h3>
        {report.shifts.length === 0 ? (
          <div className="rounded-xl bg-[#F2F2F7]/70 px-3.5 py-3 text-xs text-[#3C3C43]/65">
            No cash drawer shifts recorded for {report.date}.
          </div>
        ) : (
          <div className="space-y-2">
            {report.shifts.map((sh) => (
              <div key={sh.id} className="rounded-xl border border-black/8 p-3 text-xs space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-black">
                    {sh.openedByName} · {new Date(sh.openedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    {sh.closedAt
                      ? ` – ${new Date(sh.closedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                      : ' (Open)'}
                  </span>
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#F2F2F7] text-[#3C3C43]">
                    {sh.status}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-[#F2F2F7]/70 rounded-lg p-2.5 text-[11px]">
                  <div>
                    <div className="text-[#3C3C43]/65">Opening Float</div>
                    <div className="font-bold tabular-nums">{formatLkr(sh.openingFloatLkr)}</div>
                  </div>
                  <div>
                    <div className="text-[#3C3C43]/65">Expected Cash</div>
                    <div className="font-bold tabular-nums">
                      {sh.expectedCashLkr !== undefined ? formatLkr(sh.expectedCashLkr) : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#3C3C43]/65">Counted Cash</div>
                    <div className="font-bold tabular-nums">
                      {sh.countedCashLkr !== undefined ? formatLkr(sh.countedCashLkr) : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#3C3C43]/65">Variance</div>
                    <div
                      className={`font-bold tabular-nums ${
                        (sh.varianceLkr ?? 0) === 0 ? 'text-[#15803D]' : 'text-[#C96A00]'
                      }`}
                    >
                      {sh.varianceLkr !== undefined
                        ? `${sh.varianceLkr >= 0 ? '+' : ''}${formatLkr(sh.varianceLkr)}`
                        : '—'}
                    </div>
                  </div>
                </div>
                {sh.movements.length > 0 && (
                  <div className="space-y-1 pt-1">
                    <div className="text-[10px] font-semibold text-[#3C3C43]/65 flex items-center gap-1.5">
                      Cash Movements
                      <CountBubble count={sh.movements.length} />
                    </div>
                    {sh.movements.map((m) => (
                      <div key={m.id} className="flex justify-between text-[11px] text-[#3C3C43]/80">
                        <span>
                          {m.category}
                          {m.note ? ` — ${m.note}` : ''} ({m.recordedByName})
                        </span>
                        <span
                          className={`font-bold tabular-nums ${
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
                {sh.closingNote && (
                  <div className="text-[11px] text-[#3C3C43]/80">
                    <strong>Cashier Note:</strong> {sh.closingNote}
                  </div>
                )}
                {sh.reconciliationNote && (
                  <div className="text-[11px] text-[#15803D]">
                    <strong>Reconciled by {sh.reconciledByName}:</strong> {sh.reconciliationNote}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Top Selling Items */}
      {report.topItems.length > 0 && (
        <div className="space-y-1.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#3C3C43]/70 flex items-center gap-1.5">
            Top Selling Dishes
            <CountBubble count={report.topItems.length} />
          </h3>
          <div className="rounded-xl border border-black/8 divide-y divide-black/6 text-xs">
            {report.topItems.map((it, i) => (
              <div key={`${it.name}-${i}`} className="px-3.5 py-2 flex items-center justify-between">
                <span className="font-medium text-black">
                  <span className="font-bold text-[#007AFF] mr-1.5">{it.quantity}×</span>
                  {it.name}
                </span>
                <span className="font-semibold tabular-nums">{formatLkr(it.revenueLkr)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="pt-2 border-t border-black/8 flex items-center justify-between text-[10px] text-[#3C3C43]/60">
        <span>Generated by TheZeroes POS</span>
        <span>Printed / Viewed {new Date().toLocaleString()}</span>
      </div>
    </div>
  );
}

interface ZReportPreviewModalProps {
  open: boolean;
  onClose: () => void;
  report: DailyZReport | null;
  savedMeta?: { savedAt: string; trigger: ZReportSnapshot['trigger'] };
  printerConfig?: RestaurantPrinterConfig;
  restaurantSlug?: string;
  onError?: (msg: string) => void;
}

export function ZReportPreviewModal({
  open,
  onClose,
  report,
  savedMeta,
  printerConfig,
  restaurantSlug = 'property',
  onError,
}: ZReportPreviewModalProps) {
  const [mode, setMode] = useState<'a4' | 'thermal'>('a4');

  if (!report) return null;

  const newTabUrl = `/reports/z-report?date=${encodeURIComponent(report.date)}`;

  return (
    <IosSheet open={open} onClose={onClose} ariaLabel="Z-Report Preview" maxWidthClass="sm:max-w-3xl">
      <div className="p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-full bg-[#F2F2F7] p-1">
              <button
                type="button"
                onClick={() => setMode('a4')}
                className={`h-7 px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition ${
                  mode === 'a4' ? 'bg-black text-white' : 'text-[#3C3C43]'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                Accounting View
              </button>
              <button
                type="button"
                onClick={() => setMode('thermal')}
                className={`h-7 px-3 rounded-full text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition ${
                  mode === 'thermal' ? 'bg-black text-white' : 'text-[#3C3C43]'
                }`}
              >
                <Receipt className="w-3.5 h-3.5" />
                Thermal ({printerConfig?.paperWidth ?? '80mm'})
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <a
              href={newTabUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="h-8 px-3 rounded-full bg-[#007AFF]/12 hover:bg-[#007AFF]/20 text-[#007AFF] text-xs font-semibold inline-flex items-center gap-1"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              New Tab
            </a>
            <button
              type="button"
              onClick={() =>
                void printThermalDocument(printerConfig, {
                  kind: 'z_report',
                  report,
                }).catch((err) => onError?.(err instanceof Error ? err.message : 'Print failed.'))
              }
              className="h-8 px-3 rounded-full bg-black text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
            <button
              type="button"
              onClick={() => downloadZReportFile(report, 'csv', restaurantSlug)}
              className="h-8 px-2.5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3 h-3" />
              CSV
            </button>
            <button
              type="button"
              onClick={() => downloadZReportFile(report, 'json', restaurantSlug)}
              className="h-8 px-2.5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3 h-3" />
              JSON
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="max-h-[72vh] overflow-y-auto pr-1">
          <ZReportDocumentView
            report={report}
            mode={mode}
            paperWidth={printerConfig?.paperWidth ?? '80mm'}
            savedMeta={savedMeta}
          />
        </div>
      </div>
    </IosSheet>
  );
}

interface SecuredZReportPageProps {
  session: AuthSession | null;
  onNavigate: (path: string) => void;
  onLogout: () => void;
}

export function SecuredZReportPage({ session, onNavigate, onLogout }: SecuredZReportPageProps) {
  const params = new URLSearchParams(window.location.search);
  const initialDate =
    params.get('date') || new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
  const [date, setDate] = useState(initialDate);
  const [mode, setMode] = useState<'a4' | 'thermal'>(
    params.get('mode') === 'thermal' ? 'thermal' : 'a4',
  );
  const [report, setReport] = useState<DailyZReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<{ status: number; message: string } | null>(null);

  useEffect(() => {
    if (
      !session ||
      (session.user.role !== 'restaurant_owner' && session.user.role !== 'cashier')
    ) {
      setAuthError({
        status: session ? 403 : 401,
        message: session
          ? '403 Forbidden — You do not have permission to view this report.'
          : '401 Unauthorized — Please sign in to continue.',
      });
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setAuthError(null);
    void apiRequest<{ report: DailyZReport }>(
      `/api/tenant/z-report?date=${encodeURIComponent(date)}`,
      { token: session.token },
    )
      .then((res) => {
        if (!cancelled) setReport(res.report);
      })
      .catch((err) => {
        if (cancelled) return;
        const status = err instanceof ApiError ? err.status : 500;
        const message =
          err instanceof Error ? err.message : 'Server rejected access to this report.';
        setAuthError({ status, message });
        if (status === 401 || status === 403) {
          // Kick unauthenticated / expired session back out
          window.setTimeout(() => {
            if (status === 401) onLogout();
            onNavigate('/login');
          }, 2200);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [session, date, onLogout, onNavigate]);

  if (authError) {
    return (
      <div className="min-h-screen bg-[#F2F2F7] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-[24px] border border-[#FF3B30]/25 p-6 text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-full bg-[#FF3B30]/12 text-[#FF3B30] flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-[#FF3B30]">
              Server Error {authError.status}
            </div>
            <h1 className="text-lg font-extrabold text-black mt-1">Secured Report Access Denied</h1>
            <p className="text-xs text-[#3C3C43]/80 mt-1.5">{authError.message}</p>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('/login')}
              className="h-10 px-5 rounded-full bg-black text-white text-xs font-semibold cursor-pointer"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="h-10 px-4 rounded-full bg-[#F2F2F7] text-black text-xs font-semibold cursor-pointer"
            >
              Back to Portal
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F2F2F7] text-black">
      <header className="print:hidden sticky top-0 z-20 bg-white/90 backdrop-blur-md border-b border-black/8 px-4 sm:px-6 py-3">
        <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() =>
                onNavigate(session?.user.role === 'cashier' ? '/cashier' : '/admin')
              }
              className="w-9 h-9 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] flex items-center justify-center cursor-pointer"
              aria-label="Back"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <div className="text-sm font-bold text-black">Secured Z-Report Preview</div>
              <div className="text-[11px] text-[#3C3C43]/70">
                Authenticated as {session?.user.name} ({session?.user.role})
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                window.history.replaceState(
                  {},
                  '',
                  `/reports/z-report?date=${encodeURIComponent(e.target.value)}`,
                );
              }}
              className="h-8 px-2.5 rounded-xl bg-[#F2F2F7] border border-black/8 text-xs font-semibold"
            />
            <div className="inline-flex rounded-full bg-[#F2F2F7] p-0.5">
              <button
                type="button"
                onClick={() => setMode('a4')}
                className={`h-7 px-3 rounded-full text-xs font-semibold cursor-pointer ${
                  mode === 'a4' ? 'bg-black text-white' : 'text-[#3C3C43]'
                }`}
              >
                Accounting
              </button>
              <button
                type="button"
                onClick={() => setMode('thermal')}
                className={`h-7 px-3 rounded-full text-xs font-semibold cursor-pointer ${
                  mode === 'thermal' ? 'bg-black text-white' : 'text-[#3C3C43]'
                }`}
              >
                Thermal
              </button>
            </div>
            {report && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (mode === 'a4') {
                      window.print();
                    } else {
                      void printThermalDocument(session?.restaurant?.printerConfig, {
                        kind: 'z_report',
                        report,
                      });
                    }
                  }}
                  className="h-8 px-3.5 rounded-full bg-black text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadZReportFile(report, 'csv', session?.restaurant?.slug ?? 'property')
                  }
                  className="h-8 px-3 rounded-full bg-white border border-black/10 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  CSV
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadZReportFile(report, 'json', session?.restaurant?.slug ?? 'property')
                  }
                  className="h-8 px-3 rounded-full bg-white border border-black/10 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  JSON
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto p-4 sm:p-6">
        {loading || !report ? (
          <div className="bg-white rounded-2xl border border-black/8 p-12 text-center text-xs text-[#3C3C43]/70">
            Verifying session &amp; loading Z-Report for {date}...
          </div>
        ) : (
          <ZReportDocumentView
            report={report}
            mode={mode}
            paperWidth={session?.restaurant?.printerConfig?.paperWidth ?? '80mm'}
          />
        )}
      </main>
    </div>
  );
}
