import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BedDouble,
  CalendarPlus,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Printer,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { formatLkr } from '../shared/orderLogic';
import type { ReservationFieldConfig, RoomReservation } from '../shared/types';
import { apiRequest } from '../utils/api';

interface RoomOption {
  id: string;
  tableNumber: string;
  label: string;
}

interface ReservationsResponse {
  reservations: RoomReservation[];
  rooms: RoomOption[];
  reservationsEnabled: boolean;
  reservationConfig: ReservationFieldConfig;
  bookingIcalUrl: string;
}

interface CreatedPassModalState {
  reservation: RoomReservation;
  passUrl: string;
  qrDataUrl: string;
}

interface CheckInSuccessState {
  reservation: RoomReservation;
  pinCode: string;
  roomAccessUrl?: string;
  roomAccessQrDataUrl?: string;
  inviteExpiresInSeconds?: number;
}

const STATUS_BADGE: Record<RoomReservation['status'], string> = {
  reserved: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
  checked_in: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
  checked_out: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-white/10 dark:text-slate-300 dark:border-white/15',
  cancelled: 'bg-red-100 text-red-800 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30',
};

const STATUS_LABEL: Record<RoomReservation['status'], string> = {
  reserved: 'Reserved',
  checked_in: 'Checked In',
  checked_out: 'Checked Out',
  cancelled: 'Cancelled',
};

function toDateInputValue(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

function formatDateRange(checkInAt: string, checkOutAt: string): string {
  const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' };
  const a = new Date(checkInAt).toLocaleDateString('en-US', opts);
  const b = new Date(checkOutAt).toLocaleDateString('en-US', opts);
  return `${a} → ${b}`;
}

export function ReservationsPanel({
  authToken,
  onChanged,
}: {
  authToken: string;
  onChanged?: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [reservations, setReservations] = useState<RoomReservation[]>([]);
  const [rooms, setRooms] = useState<RoomOption[]>([]);
  const [config, setConfig] = useState<ReservationFieldConfig>({
    requirePhone: true,
    requireIdRef: true,
    customFields: [],
  });
  const [bookingIcalUrl, setBookingIcalUrl] = useState('');
  const [monthFilter, setMonthFilter] = useState<string>(() => new Date().toISOString().slice(0, 7));
  const [syncingIcal, setSyncingIcal] = useState(false);

  // Create form modal
  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formRoomId, setFormRoomId] = useState('');
  const [formName, setFormName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formIdRef, setFormIdRef] = useState('');
  const [formCheckIn, setFormCheckIn] = useState(() => toDateInputValue());
  const [formCheckOut, setFormCheckOut] = useState(() =>
    toDateInputValue(new Date(Date.now() + 86_400_000).toISOString()),
  );
  const [formAdvance, setFormAdvance] = useState('0');
  const [formNotes, setFormNotes] = useState('');
  const [formCustom, setFormCustom] = useState<Record<string, string>>({});
  const [pdpaAccepted, setPdpaAccepted] = useState(false);

  // Pass modal
  const [createdPass, setCreatedPass] = useState<CreatedPassModalState | null>(null);

  // Check-in modal
  const [checkInTarget, setCheckInTarget] = useState<RoomReservation | null>(null);
  const [verifyInput, setVerifyInput] = useState('');
  const [verifiedIdManually, setVerifiedIdManually] = useState(false);
  const [checkInBusy, setCheckInBusy] = useState(false);
  const [checkInSuccess, setCheckInSuccess] = useState<CheckInSuccessState | null>(null);
  const [revealedCodes, setRevealedCodes] = useState<Record<string, boolean>>({});

  const loadReservations = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const res = await apiRequest<ReservationsResponse>('/api/tenant/reservations', {
        token: authToken,
      });
      setReservations(res.reservations ?? []);
      setRooms(res.rooms ?? []);
      setConfig(res.reservationConfig ?? { requirePhone: true, requireIdRef: true, customFields: [] });
      setBookingIcalUrl(res.bookingIcalUrl ?? '');
      if (!formRoomId && res.rooms.length > 0) {
        setFormRoomId(res.rooms[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load reservations.');
    } finally {
      setLoading(false);
    }
  }, [authToken, formRoomId]);

  useEffect(() => {
    void loadReservations();
  }, [loadReservations]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const filteredReservations = useMemo(() => {
    if (!monthFilter) return reservations;
    return reservations.filter((r) => r.checkInAt.startsWith(monthFilter));
  }, [reservations, monthFilter]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pdpaAccepted) {
      setError('Please confirm guest consent under the PDPA 2027 notice.');
      return;
    }
    try {
      setSubmitting(true);
      setError('');
      const res = await apiRequest<{
        reservation: RoomReservation;
        passUrl: string;
        qrDataUrl: string;
      }>('/api/tenant/reservations', {
        method: 'POST',
        token: authToken,
        body: {
          tableId: formRoomId,
          guestName: formName,
          guestPhone: formPhone,
          guestIdRef: formIdRef,
          customValues: formCustom,
          checkInAt: `${formCheckIn}T14:00:00.000Z`,
          checkOutAt: `${formCheckOut}T11:00:00.000Z`,
          advancePaidLkr: Number(formAdvance) || 0,
          notes: formNotes,
          pdpaAccepted: true,
        },
      });
      setCreateOpen(false);
      setFormName('');
      setFormPhone('');
      setFormIdRef('');
      setFormAdvance('0');
      setFormNotes('');
      setFormCustom({});
      setPdpaAccepted(false);
      setCreatedPass({
        reservation: res.reservation,
        passUrl: res.passUrl,
        qrDataUrl: res.qrDataUrl,
      });
      await loadReservations();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create reservation.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkInTarget) return;
    try {
      setCheckInBusy(true);
      setError('');
      const res = await apiRequest<{
        reservation: RoomReservation;
        pinCode: string;
        roomAccessUrl?: string;
        roomAccessQrDataUrl?: string;
        inviteExpiresInSeconds?: number;
      }>(
        `/api/tenant/reservations/${checkInTarget.id}/checkin`,
        {
          method: 'POST',
          token: authToken,
          body: {
            passTokenOrCode: verifyInput,
            verifiedIdManually,
          },
        },
      );
      setCheckInTarget(null);
      setVerifyInput('');
      setVerifiedIdManually(false);
      setCheckInSuccess({
        reservation: res.reservation,
        pinCode: res.pinCode,
        roomAccessUrl: res.roomAccessUrl,
        roomAccessQrDataUrl: res.roomAccessQrDataUrl,
        inviteExpiresInSeconds: res.inviteExpiresInSeconds,
      });
      await loadReservations();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Check-in verification failed.');
    } finally {
      setCheckInBusy(false);
    }
  };

  const handleCheckout = async (r: RoomReservation) => {
    try {
      setError('');
      await apiRequest(`/api/tenant/reservations/${r.id}/checkout`, {
        method: 'POST',
        token: authToken,
      });
      setToast(`Room ${r.roomNumber} checked out.`);
      await loadReservations();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Check-out failed.');
    }
  };

  const handleCancel = async (r: RoomReservation) => {
    try {
      setError('');
      await apiRequest(`/api/tenant/reservations/${r.id}`, {
        method: 'PATCH',
        token: authToken,
        body: { status: 'cancelled' },
      });
      setToast(`Reservation for ${r.guestName} cancelled.`);
      await loadReservations();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel failed.');
    }
  };

  const handleDelete = async (r: RoomReservation) => {
    try {
      setError('');
      await apiRequest(`/api/tenant/reservations/${r.id}`, {
        method: 'DELETE',
        token: authToken,
      });
      setToast('Archived reservation record removed.');
      await loadReservations();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleSyncIcal = async () => {
    try {
      setSyncingIcal(true);
      setError('');
      const res = await apiRequest<{ imported: number; totalEvents: number }>(
        '/api/tenant/reservations/sync-ical',
        {
          method: 'POST',
          token: authToken,
          body: { tableId: formRoomId || rooms[0]?.id },
        },
      );
      setToast(`Synced Booking.com iCal: ${res.imported} new (${res.totalEvents} total events).`);
      await loadReservations();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'iCal sync failed.');
    } finally {
      setSyncingIcal(false);
    }
  };

  const handleExportCsv = () => {
    const header = [
      'Room',
      'Source',
      'Guest Name',
      'Phone',
      'NIC/Passport Ref',
      'Check-In',
      'Check-Out',
      'Advance Paid (LKR)',
      'Status',
      'Backup Code',
      'Verified ID',
      'Notes',
    ];
    const rows = filteredReservations.map((r) => [
      r.roomNumber,
      r.source,
      r.guestName,
      r.guestPhone ?? '',
      r.guestIdRef ?? '',
      r.checkInAt.slice(0, 10),
      r.checkOutAt.slice(0, 10),
      r.advancePaidLkr,
      r.status,
      r.passCode,
      r.verifiedIdManually ? 'Yes' : 'No',
      r.notes ?? '',
    ]);
    const csv = [header, ...rows]
      .map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `guest-register-${monthFilter || 'all'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setToast(`${label} copied.`);
    } catch {
      setToast(`Copy failed — please copy manually.`);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white dark:bg-[#1C1C1E] border border-slate-200 dark:border-white/10 rounded-2xl p-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-purple-100 dark:bg-purple-500/15 text-purple-700 dark:text-purple-300 flex items-center justify-center shrink-0">
            <BedDouble className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-950 dark:text-white">
              Room Reservations &amp; Check-In
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              One-time QR check-in passes, manual ID verification, PDPA 2027 guest register &amp; Booking.com iCal sync
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="h-9 px-3 rounded-full bg-slate-100 dark:bg-[#2C2C2E] border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-900 dark:text-white"
          />
          {bookingIcalUrl && (
            <button
              type="button"
              onClick={handleSyncIcal}
              disabled={syncingIcal}
              className="h-9 px-3.5 rounded-full bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/30 text-blue-700 dark:text-blue-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingIcal ? 'animate-spin' : ''}`} />
              Sync Booking.com
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredReservations.length === 0}
            className="h-9 px-3.5 rounded-full bg-slate-100 dark:bg-[#2C2C2E] border border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="h-9 px-3.5 rounded-full bg-slate-100 dark:bg-[#2C2C2E] border border-slate-200 dark:border-white/10 text-slate-800 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            disabled={rooms.length === 0}
            className="h-9 px-4 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ios-press"
          >
            <CalendarPlus className="w-3.5 h-3.5" />
            New Reservation
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 px-4 py-2.5 text-xs font-medium text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {toast && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-4 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          {toast}
        </div>
      )}

      {/* List */}
      <div className="bg-white dark:bg-[#1C1C1E] border border-slate-200 dark:border-white/10 rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            Loading reservations…
          </div>
        ) : rooms.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            Add at least one hotel room under <strong>Tables &amp; Rooms</strong> to start taking reservations.
          </div>
        ) : filteredReservations.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <BedDouble className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
            <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              No reservations for {monthFilter || 'this view'}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Create a manual reservation to generate a unique one-time check-in QR pass.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-[#2C2C2E] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-white/10">
                <tr>
                  <th className="py-3 px-4 font-semibold">Room</th>
                  <th className="py-3 px-4 font-semibold">Guest</th>
                  <th className="py-3 px-4 font-semibold">Stay Dates</th>
                  <th className="py-3 px-4 font-semibold">Advance</th>
                  <th className="py-3 px-4 font-semibold">Backup Code</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/10">
                {filteredReservations.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-white/5">
                    <td className="py-3 px-4 font-bold text-slate-950 dark:text-white whitespace-nowrap">
                      Room {r.roomNumber}
                      {r.source === 'booking_ical' && (
                        <div className="text-[10px] font-semibold text-blue-600 dark:text-blue-400">
                          Booking.com
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900 dark:text-white">{r.guestName}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {[r.guestPhone, r.guestIdRef].filter(Boolean).join(' · ') || 'No contact info'}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {formatDateRange(r.checkInAt, r.checkOutAt)}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                      {formatLkr(r.advancePaidLkr)}
                    </td>
                    <td className="py-3 px-4 font-mono font-bold tracking-wider text-slate-800 dark:text-slate-200 whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <span>
                          {revealedCodes[r.id]
                            ? r.passCode
                            : `•••${r.passCode.slice(-3)}`}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedCodes((prev) => ({
                              ...prev,
                              [r.id]: !prev[r.id],
                            }))
                          }
                          aria-label={revealedCodes[r.id] ? 'Hide backup code' : 'Reveal backup code'}
                          className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                        >
                          {revealedCodes[r.id] ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${STATUS_BADGE[r.status]}`}>
                        {STATUS_LABEL[r.status]}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {r.status === 'reserved' && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setCheckInTarget(r);
                                setVerifyInput('');
                                setVerifiedIdManually(false);
                              }}
                              className="h-7 px-2.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <ShieldCheck className="w-3 h-3" />
                              Check In
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCancel(r)}
                              className="h-7 px-2 rounded-full bg-red-50 dark:bg-red-500/15 text-red-600 dark:text-red-300 hover:bg-red-100 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              title="Cancel reservation"
                            >
                              <XCircle className="w-3 h-3" />
                            </button>
                          </>
                        )}
                        {r.status === 'checked_in' && (
                          <button
                            type="button"
                            onClick={() => handleCheckout(r)}
                            className="h-7 px-2.5 rounded-full bg-slate-800 dark:bg-white text-white dark:text-slate-950 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <LogOut className="w-3 h-3" />
                            Check Out
                          </button>
                        )}
                        {(r.status === 'checked_out' || r.status === 'cancelled') && (
                          <button
                            type="button"
                            onClick={() => handleDelete(r)}
                            className="h-7 px-2 rounded-full bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300 hover:text-red-600 cursor-pointer"
                            title="Archive / remove"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Reservation Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#1C1C1E] border border-slate-200 dark:border-white/10 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-950 dark:text-white">
                New Room Reservation
              </h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-white/10 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Room *</span>
                <select
                  required
                  value={formRoomId}
                  onChange={(e) => setFormRoomId(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#2C2C2E] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white"
                >
                  {rooms.map((rm) => (
                    <option key={rm.id} value={rm.id}>
                      Room {rm.tableNumber} {rm.label ? `· ${rm.label}` : ''}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Advance Paid (LKR)</span>
                <input
                  type="number"
                  min={0}
                  value={formAdvance}
                  onChange={(e) => setFormAdvance(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#2C2C2E] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white"
                />
              </label>

              <label className="space-y-1 sm:col-span-2">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Guest Full Name *</span>
                <input
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Nimal Perera"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#2C2C2E] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white"
                />
              </label>

              <label className="space-y-1">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  Phone {config.requirePhone ? '*' : '(optional)'}
                </span>
                <input
                  required={config.requirePhone}
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  placeholder="+94 77 123 4567"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#2C2C2E] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white"
                />
              </label>

              <label className="space-y-1">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  NIC / Passport Ref {config.requireIdRef ? '*' : '(optional)'}
                </span>
                <input
                  required={config.requireIdRef}
                  value={formIdRef}
                  onChange={(e) => setFormIdRef(e.target.value)}
                  placeholder="e.g. 199512345678"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#2C2C2E] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white"
                />
              </label>

              <label className="space-y-1">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Check-In Date *</span>
                <input
                  type="date"
                  required
                  value={formCheckIn}
                  onChange={(e) => setFormCheckIn(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#2C2C2E] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white"
                />
              </label>

              <label className="space-y-1">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Check-Out Date *</span>
                <input
                  type="date"
                  required
                  min={formCheckIn}
                  value={formCheckOut}
                  onChange={(e) => setFormCheckOut(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#2C2C2E] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white"
                />
              </label>

              {config.customFields.map((field) => (
                <label key={field} className="space-y-1 sm:col-span-2">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">{field}</span>
                  <input
                    value={formCustom[field] ?? ''}
                    onChange={(e) =>
                      setFormCustom((prev) => ({ ...prev, [field]: e.target.value }))
                    }
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#2C2C2E] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white"
                  />
                </label>
              ))}

              <label className="space-y-1 sm:col-span-2">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Notes</span>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Special requests, arrival time, etc."
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#2C2C2E] border border-slate-200 dark:border-white/10 text-slate-900 dark:text-white"
                />
              </label>
            </div>

            <label className="flex items-start gap-2.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-3 text-[11px] text-amber-900 dark:text-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={pdpaAccepted}
                onChange={(e) => setPdpaAccepted(e.target.checked)}
                className="mt-0.5 accent-amber-600"
              />
              <span>
                <strong>PDPA 2027 Notice:</strong> Guest consented to storing text-only check-in details (no NIC/Passport photos are saved). Data is retained for hotel register compliance and can be exported/archived monthly.
              </span>
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="h-10 px-4 rounded-full bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !pdpaAccepted}
                className="h-10 px-5 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-semibold cursor-pointer disabled:opacity-40"
              >
                {submitting ? 'Creating…' : 'Create & Generate Pass'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* One-Time Pass Created Modal */}
      {createdPass && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#1C1C1E] border border-slate-200 dark:border-white/10 p-5 text-center space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                <QrCode className="w-4 h-4" />
                One-Time Check-In Pass
              </span>
              <button
                type="button"
                onClick={() => setCreatedPass(null)}
                className="w-7 h-7 rounded-full bg-slate-100 dark:bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4 text-slate-700 dark:text-slate-200" />
              </button>
            </div>

            <div>
              <div className="text-base font-bold text-slate-950 dark:text-white">
                {createdPass.reservation.guestName} · Room {createdPass.reservation.roomNumber}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {formatDateRange(createdPass.reservation.checkInAt, createdPass.reservation.checkOutAt)}
              </div>
            </div>

            <div className="mx-auto w-fit rounded-2xl bg-white p-3 border border-slate-200">
              <img src={createdPass.qrDataUrl} alt="Check-in QR pass" className="w-48 h-48" />
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-[#2C2C2E] border border-slate-200 dark:border-white/10 p-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                6-Character Backup Code
              </div>
              <div className="mt-1 flex items-center justify-center gap-2">
                <span className="font-mono text-xl font-bold tracking-[0.2em] text-slate-950 dark:text-white">
                  {createdPass.reservation.passCode}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(createdPass.reservation.passCode, 'Backup code')}
                  aria-label="Copy backup code"
                  title="Copy backup code"
                  className="w-8 h-8 rounded-lg bg-white dark:bg-[#1C1C1E] border border-slate-200 dark:border-white/15 text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white inline-flex items-center justify-center cursor-pointer transition-colors"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleCopy(createdPass.passUrl, 'Pass link')}
                className="h-9 rounded-full bg-slate-100 dark:bg-[#2C2C2E] text-slate-900 dark:text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy Link
              </button>
              <a
                href={`https://wa.me/${(createdPass.reservation.guestPhone ?? '').replace(/\D/g, '')}?text=${encodeURIComponent(
                  `Your Room ${createdPass.reservation.roomNumber} check-in pass:\n${createdPass.passUrl}\nBackup code: ${createdPass.reservation.passCode}`,
                )}`}
                target="_blank"
                rel="noreferrer"
                className="h-9 rounded-full bg-emerald-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                WhatsApp Share
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Verify & Check-In Modal */}
      {checkInTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleCheckIn}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#1C1C1E] border border-slate-200 dark:border-white/10 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-950 dark:text-white">
                Verify &amp; Check In · Room {checkInTarget.roomNumber}
              </h3>
              <button
                type="button"
                onClick={() => setCheckInTarget(null)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4 text-slate-700 dark:text-slate-200" />
              </button>
            </div>

            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <div><strong>Guest:</strong> {checkInTarget.guestName}</div>
              <div><strong>NIC / Passport Ref:</strong> {checkInTarget.guestIdRef || '—'}</div>
              <div><strong>Stay:</strong> {formatDateRange(checkInTarget.checkInAt, checkInTarget.checkOutAt)}</div>
            </div>

            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                Scan Pass QR URL or Enter 6-Character Code *
              </span>
              <input
                required
                value={verifyInput}
                onChange={(e) => setVerifyInput(e.target.value)}
                placeholder="e.g. A7K9M2 or /reservation/..."
                className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#2C2C2E] border border-slate-200 dark:border-white/10 font-mono text-slate-900 dark:text-white"
              />
            </label>

            <label className="flex items-center gap-2.5 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={verifiedIdManually}
                onChange={(e) => setVerifiedIdManually(e.target.checked)}
                className="accent-emerald-600"
              />
              <span>I have verified the guest&apos;s physical NIC / Passport</span>
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCheckInTarget(null)}
                className="h-10 px-4 rounded-full bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={checkInBusy || !verifiedIdManually || !verifyInput.trim()}
                className="h-10 px-5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {checkInBusy ? 'Activating…' : 'Activate Room & Issue PIN'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Check-In Success Modal */}
      {checkInSuccess && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#1C1C1E] border border-slate-200 dark:border-white/10 p-6 text-center space-y-4 shadow-2xl">
            <CheckCircle2 className="w-10 h-10 mx-auto text-emerald-500" />
            <div>
              <h3 className="text-base font-bold text-slate-950 dark:text-white">
                Room {checkInSuccess.reservation.roomNumber} Activated
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {checkInSuccess.roomAccessQrDataUrl
                  ? 'Have the guest scan once for instant access (no PIN typing) or share the 4-digit PIN below.'
                  : `Share this 4-digit Room Service PIN with ${checkInSuccess.reservation.guestName}`}
              </p>
            </div>
            {checkInSuccess.roomAccessQrDataUrl && (
              <div className="space-y-2">
                <div className="mx-auto w-fit rounded-2xl bg-white p-3 border border-slate-200 shadow-xs">
                  <img
                    src={checkInSuccess.roomAccessQrDataUrl}
                    alt="Quick room access QR"
                    className="w-44 h-44"
                  />
                </div>
                <div className="flex items-center justify-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Signed one-tap link · expires in {Math.round((checkInSuccess.inviteExpiresInSeconds ?? 900) / 60)} min</span>
                  {checkInSuccess.roomAccessUrl && (
                    <button
                      type="button"
                      onClick={() => handleCopy(checkInSuccess.roomAccessUrl!, 'Quick room link')}
                      className="text-blue-600 dark:text-blue-400 font-semibold hover:underline cursor-pointer inline-flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" />
                      Copy
                    </button>
                  )}
                </div>
              </div>
            )}
            <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 py-3.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700/80 dark:text-emerald-300/80 mb-0.5">
                Fallback Room Service PIN
              </div>
              <div className="font-mono text-3xl font-bold tracking-[0.25em] text-emerald-700 dark:text-emerald-300">
                {checkInSuccess.pinCode}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCheckInSuccess(null)}
              className="w-full h-10 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-semibold cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
