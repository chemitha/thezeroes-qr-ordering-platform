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
  RotateCw,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { formatLkr } from '../shared/orderLogic';
import type { ReservationFieldConfig, RoomReservation } from '../shared/types';
import { apiRequest } from '../utils/api';
import { IosSheet } from './IosSheet';

interface RoomOption {
  id: string;
  tableNumber: string;
  label: string;
  seats?: number;
  needsCleaning?: boolean;
  activeSessionId?: string | null;
  activeDeviceCount?: number;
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

  // Create form modal (non-sensitive draft survives tab switches; NIC is never persisted)
  const RESERVATION_DRAFT_KEY = 'tz_reservation_draft_v1';
  const readDraft = () => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.sessionStorage.getItem(RESERVATION_DRAFT_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as {
        roomId?: string;
        name?: string;
        phone?: string;
        checkIn?: string;
        checkOut?: string;
        advance?: string;
        notes?: string;
        custom?: Record<string, string>;
      };
    } catch {
      return null;
    }
  };
  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formRoomId, setFormRoomId] = useState(() => readDraft()?.roomId ?? '');
  const [formName, setFormName] = useState(() => readDraft()?.name ?? '');
  const [formPhone, setFormPhone] = useState(() => readDraft()?.phone ?? '');
  const [formIdRef, setFormIdRef] = useState('');
  const [formCheckIn, setFormCheckIn] = useState(() => readDraft()?.checkIn || toDateInputValue());
  const [formCheckOut, setFormCheckOut] = useState(
    () => readDraft()?.checkOut || toDateInputValue(new Date(Date.now() + 86_400_000).toISOString()),
  );
  const [formAdvance, setFormAdvance] = useState(() => readDraft()?.advance ?? '0');
  const [formNotes, setFormNotes] = useState(() => readDraft()?.notes ?? '');
  const [formCustom, setFormCustom] = useState<Record<string, string>>(() => readDraft()?.custom ?? {});
  const [pdpaAccepted, setPdpaAccepted] = useState(false);

  const clearReservationDraft = () => {
    try {
      window.sessionStorage.removeItem(RESERVATION_DRAFT_KEY);
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const hasContent =
      Boolean(formName.trim()) ||
      Boolean(formPhone.trim()) ||
      Boolean(formNotes.trim()) ||
      (Number(formAdvance) || 0) > 0 ||
      Object.values(formCustom).some((v) => v.trim().length > 0);
    if (!hasContent) {
      clearReservationDraft();
      return;
    }
    try {
      window.sessionStorage.setItem(
        RESERVATION_DRAFT_KEY,
        JSON.stringify({
          roomId: formRoomId,
          name: formName,
          phone: formPhone,
          checkIn: formCheckIn,
          checkOut: formCheckOut,
          advance: formAdvance,
          notes: formNotes,
          custom: formCustom,
        }),
      );
    } catch {
      // ignore storage errors
    }
  }, [formRoomId, formName, formPhone, formCheckIn, formCheckOut, formAdvance, formNotes, formCustom]);

  // Pass modal
  const [createdPass, setCreatedPass] = useState<CreatedPassModalState | null>(null);

  // Check-in modal
  const [checkInTarget, setCheckInTarget] = useState<RoomReservation | null>(null);
  const [verifyInput, setVerifyInput] = useState('');
  const [verifiedIdManually, setVerifiedIdManually] = useState(false);
  const [checkInBusy, setCheckInBusy] = useState(false);
  const [checkInSuccess, setCheckInSuccess] = useState<CheckInSuccessState | null>(null);
  const [revealedCodes, setRevealedCodes] = useState<Record<string, boolean>>({});

  // Detail Drawer / Slider
  const [drawerReservation, setDrawerReservation] = useState<RoomReservation | null>(null);
  const [drawerQrLoading, setDrawerQrLoading] = useState(false);
  const [drawerQr, setDrawerQr] = useState<{
    mode: 'checkin_pass' | 'room_access' | 'none';
    qrDataUrl?: string;
    passUrl?: string;
    roomAccessUrl?: string;
    passCode?: string;
    pinCode?: string | null;
    inviteExpiresInSeconds?: number;
  } | null>(null);

  // Accidental-close Discard prompt (for Create & Check-In modals)
  const [discardPrompt, setDiscardPrompt] = useState<'create' | 'checkin' | null>(null);

  // Caution action confirmation prompt (Cancel / Check Out / Delete / Reset PIN)
  const [cautionPrompt, setCautionPrompt] = useState<{
    action: 'cancel' | 'checkout' | 'delete' | 'reset_pin';
    reservation: RoomReservation;
    sessionId?: string;
    deviceCount?: number;
  } | null>(null);
  const [cautionBusy, setCautionBusy] = useState(false);

  const maskValue = (val?: string) => {
    if (!val) return '';
    if (val.length <= 4) return '••••';
    return `••••${val.slice(-4)}`;
  };

  const handleMarkRoomClean = async (roomId: string, roomNumber: string) => {
    try {
      setError('');
      await apiRequest(`/api/tenant/tables/${roomId}/cleaning`, {
        method: 'PATCH',
        token: authToken,
        body: { needsCleaning: false },
      });
      setToast(`Room ${roomNumber} marked as clean.`);
      await loadReservations();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update room cleaning status.');
    }
  };

  const runCautionAction = async () => {
    if (!cautionPrompt) return;
    const { action, reservation, sessionId } = cautionPrompt;
    try {
      setCautionBusy(true);
      if (action === 'cancel') await handleCancel(reservation);
      else if (action === 'checkout') await handleCheckout(reservation);
      else if (action === 'delete') await handleDelete(reservation);
      else if (action === 'reset_pin' && sessionId) {
        const res = await apiRequest<{
          pinCode: string;
          kickedCount: number;
          roomAccessUrl?: string;
          roomAccessQrDataUrl?: string;
          inviteExpiresInSeconds?: number;
        }>(`/api/tenant/table-sessions/${sessionId}/reset-pin`, {
          method: 'POST',
          token: authToken,
        });
        setToast(`Room ${reservation.roomNumber} PIN reset (${res.kickedCount} device(s) signed out).`);
        setCheckInSuccess({
          reservation,
          pinCode: res.pinCode,
          roomAccessUrl: res.roomAccessUrl,
          roomAccessQrDataUrl: res.roomAccessQrDataUrl,
          inviteExpiresInSeconds: res.inviteExpiresInSeconds,
        });
        await loadReservations();
        onChanged?.();
      }
      if (drawerReservation?.id === reservation.id) {
        setDrawerReservation(null);
      }
      setCautionPrompt(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setCautionBusy(false);
    }
  };

  const isCreateDirty =
    formName.trim().length > 0 ||
    formPhone.trim().length > 0 ||
    formIdRef.trim().length > 0 ||
    formNotes.trim().length > 0 ||
    (formAdvance !== '0' && formAdvance.trim() !== '') ||
    Object.values(formCustom).some((v) => v.trim().length > 0) ||
    pdpaAccepted;

  const isCheckInDirty = verifyInput.trim().length > 0 || verifiedIdManually;

  const requestCloseCreate = () => {
    if (isCreateDirty) {
      setDiscardPrompt('create');
    } else {
      setCreateOpen(false);
    }
  };

  const requestCloseCheckIn = () => {
    if (isCheckInDirty) {
      setDiscardPrompt('checkin');
    } else {
      setCheckInTarget(null);
    }
  };

  const confirmDiscard = () => {
    if (discardPrompt === 'create') {
      setCreateOpen(false);
      setFormName('');
      setFormPhone('');
      setFormIdRef('');
      setFormAdvance('0');
      setFormNotes('');
      setFormCustom({});
      setPdpaAccepted(false);
      clearReservationDraft();
    } else if (discardPrompt === 'checkin') {
      setCheckInTarget(null);
      setVerifyInput('');
      setVerifiedIdManually(false);
    }
    setDiscardPrompt(null);
  };

  const openReservationDrawer = async (r: RoomReservation) => {
    setDrawerReservation(r);
    setDrawerQr(null);
    if (r.status === 'reserved' || r.status === 'checked_in') {
      setDrawerQrLoading(true);
      try {
        const res = await apiRequest<{
          mode: 'checkin_pass' | 'room_access' | 'none';
          qrDataUrl?: string;
          passUrl?: string;
          roomAccessUrl?: string;
          passCode?: string;
          pinCode?: string | null;
          inviteExpiresInSeconds?: number;
        }>(`/api/tenant/reservations/${r.id}/pass-qr`, {
          method: 'POST',
          token: authToken,
        });
        setDrawerQr(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load reservation QR.');
      } finally {
        setDrawerQrLoading(false);
      }
    }
  };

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
          guestPhone: formPhone.trim().replace(/\s+/g, ' '),
          guestIdRef: formIdRef.trim().replace(/[\s-]+/g, ''),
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
      clearReservationDraft();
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
      const res = await apiRequest<{ imported: number; skippedConflicts?: number; totalEvents: number }>(
        '/api/tenant/reservations/sync-ical',
        {
          method: 'POST',
          token: authToken,
          body: { tableId: formRoomId || rooms[0]?.id },
        },
      );
      setToast(
        `Synced Booking.com iCal: ${res.imported} new${res.skippedConflicts ? `, ${res.skippedConflicts} skipped (date conflict)` : ''} (${res.totalEvents} total).`,
      );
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
    const excelText = (val: string) =>
      val ? `="${val.replace(/"/g, '""')}"` : '';
    const rows = filteredReservations.map((r) => [
      r.roomNumber,
      r.source,
      r.guestName,
      excelText(r.guestPhone ?? ''),
      excelText(r.guestIdRef ?? ''),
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
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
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
      setToast(`Copy failed · please copy manually.`);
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
                  <tr
                    key={r.id}
                    onClick={() => void openReservationDrawer(r)}
                    className="hover:bg-slate-50 dark:hover:bg-white/[0.06] cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4 font-bold text-slate-950 dark:text-white whitespace-nowrap">
                      <div>Room {r.roomNumber}</div>
                      {r.source === 'booking_ical' && (
                        <div className="text-[10px] font-semibold text-blue-600 dark:text-blue-400">
                          Booking.com
                        </div>
                      )}
                      {rooms.find((rm) => rm.id === r.tableId)?.needsCleaning && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleMarkRoomClean(r.tableId, r.roomNumber);
                          }}
                          className="mt-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 text-[10px] font-semibold cursor-pointer hover:opacity-85"
                          title="Click to mark room clean"
                        >
                          Needs Cleaning · Mark Clean
                        </button>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900 dark:text-white">{r.guestName}</div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {revealedCodes[r.id]
                          ? [r.guestPhone, r.guestIdRef].filter(Boolean).join(' · ') || 'No contact info'
                          : [maskValue(r.guestPhone), maskValue(r.guestIdRef)].filter(Boolean).join(' · ') || 'No contact info'}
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
                          onClick={(e) => {
                            e.stopPropagation();
                            setRevealedCodes((prev) => ({
                              ...prev,
                              [r.id]: !prev[r.id],
                            }));
                          }}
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
                    <td
                      className="py-3 px-4 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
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
                              onClick={() => setCautionPrompt({ action: 'cancel', reservation: r })}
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
                            onClick={() => setCautionPrompt({ action: 'checkout', reservation: r })}
                            className="h-7 px-2.5 rounded-full bg-slate-800 dark:bg-white text-white dark:text-slate-950 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <LogOut className="w-3 h-3" />
                            Check Out
                          </button>
                        )}
                        {(r.status === 'checked_out' || r.status === 'cancelled') && (
                          <button
                            type="button"
                            onClick={() => setCautionPrompt({ action: 'delete', reservation: r })}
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

      {/* Create Reservation Sheet */}
      <IosSheet
        open={createOpen}
        onClose={requestCloseCreate}
        ariaLabel="New Room Reservation"
        maxWidthClass="sm:max-w-lg"
      >
        <form
          onSubmit={handleCreate}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 safe-bottom space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-950 dark:text-white">
              New Room Reservation
            </h3>
            <button
              type="button"
              onClick={requestCloseCreate}
              aria-label="Close"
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

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={requestCloseCreate}
                className="h-10 rounded-full bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !pdpaAccepted}
                className="h-10 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-semibold cursor-pointer disabled:opacity-40"
              >
                {submitting ? 'Creating…' : 'Create & Generate Pass'}
              </button>
            </div>
            {!pdpaAccepted && (
              <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
                Tick the privacy notice box above to continue.
              </p>
            )}
        </form>
      </IosSheet>

      {/* One-Time Pass Created Sheet */}
      <IosSheet
        open={Boolean(createdPass)}
        onClose={() => setCreatedPass(null)}
        ariaLabel="One-Time Check-In Pass"
        maxWidthClass="sm:max-w-sm"
      >
        {createdPass && (
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 safe-bottom text-center space-y-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                <QrCode className="w-4 h-4" />
                One-Time Check-In Pass
              </span>
              <button
                type="button"
                onClick={() => setCreatedPass(null)}
                aria-label="Close"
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
        )}
      </IosSheet>

      {/* Verify & Check-In Sheet */}
      <IosSheet
        open={Boolean(checkInTarget)}
        onClose={requestCloseCheckIn}
        ariaLabel="Verify and Check In"
        maxWidthClass="sm:max-w-md"
      >
        {checkInTarget && (
          <form
            onSubmit={handleCheckIn}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 safe-bottom space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-950 dark:text-white">
                Verify &amp; Check In · Room {checkInTarget.roomNumber}
              </h3>
              <button
                type="button"
                onClick={requestCloseCheckIn}
                aria-label="Close"
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4 text-slate-700 dark:text-slate-200" />
              </button>
            </div>

            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <div><strong>Guest:</strong> {checkInTarget.guestName}</div>
              <div><strong>NIC / Passport Ref:</strong> {checkInTarget.guestIdRef || '-'}</div>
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

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={requestCloseCheckIn}
                className="h-10 rounded-full bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={checkInBusy || !verifiedIdManually || !verifyInput.trim()}
                className="h-10 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {checkInBusy ? 'Activating…' : 'Activate Room'}
              </button>
            </div>
            {(!verifiedIdManually || !verifyInput.trim()) && (
              <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
                Enter the pass code and tick ID verified to activate.
              </p>
            )}
          </form>
        )}
      </IosSheet>

      {/* Check-In Success Sheet */}
      <IosSheet
        open={Boolean(checkInSuccess)}
        onClose={() => setCheckInSuccess(null)}
        ariaLabel="Room Activated"
        maxWidthClass="sm:max-w-sm"
      >
        {checkInSuccess && (
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-6 safe-bottom text-center space-y-4">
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
        )}
      </IosSheet>

      {/* Reservation Detail Slide-Over Drawer */}
      {drawerReservation && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px] flex justify-end"
          onClick={() => setDrawerReservation(null)}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            aria-label="Reservation details"
            className="w-full max-w-md h-full bg-white dark:bg-[#1C1C1E] border-l border-slate-200 dark:border-white/10 shadow-2xl flex flex-col animate-in slide-in-from-right duration-200"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-slate-950 dark:text-white truncate">
                    Room {drawerReservation.roomNumber}
                  </h3>
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${STATUS_BADGE[drawerReservation.status]}`}>
                    {STATUS_LABEL[drawerReservation.status]}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {drawerReservation.guestName} · {formatDateRange(drawerReservation.checkInAt, drawerReservation.checkOutAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerReservation(null)}
                aria-label="Close drawer"
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-white/10 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* QR Section */}
              {(drawerReservation.status === 'reserved' || drawerReservation.status === 'checked_in') && (
                <div className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-[#2C2C2E]/60 p-4 text-center space-y-3">
                  {drawerQrLoading ? (
                    <div className="py-12 text-xs text-slate-500 dark:text-slate-400">
                      Generating QR code…
                    </div>
                  ) : drawerQr?.qrDataUrl ? (
                    <>
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {drawerQr.mode === 'checkin_pass'
                          ? 'One-Time Check-In Pass QR'
                          : 'Quick Room Access QR'}
                      </div>
                      <div className="mx-auto w-fit rounded-2xl bg-white p-3 border border-slate-200">
                        <img src={drawerQr.qrDataUrl} alt="Reservation QR" className="w-48 h-48" />
                      </div>
                      {drawerQr.mode === 'checkin_pass' && (
                        <>
                          <div className="flex items-center justify-center gap-2">
                            <span className="font-mono text-xl font-bold tracking-[0.2em] text-slate-950 dark:text-white">
                              {drawerReservation.passCode}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopy(drawerReservation.passCode, 'Backup code')}
                              aria-label="Copy backup code"
                              title="Copy backup code"
                              className="w-8 h-8 rounded-lg bg-white dark:bg-[#1C1C1E] border border-slate-200 dark:border-white/15 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          {drawerQr.passUrl && (
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => handleCopy(drawerQr.passUrl!, 'Pass link')}
                                className="h-9 rounded-full bg-white dark:bg-[#1C1C1E] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <Copy className="w-3.5 h-3.5" />
                                Copy Link
                              </button>
                              <a
                                href={`https://wa.me/${(drawerReservation.guestPhone ?? '').replace(/\D/g, '')}?text=${encodeURIComponent(
                                  `Your Room ${drawerReservation.roomNumber} check-in pass:\n${drawerQr.passUrl}\nBackup code: ${drawerReservation.passCode}`,
                                )}`}
                                target="_blank"
                                rel="noreferrer"
                                className="h-9 rounded-full bg-emerald-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                              >
                                WhatsApp
                              </a>
                            </div>
                          )}
                        </>
                      )}
                      {drawerQr.mode === 'room_access' && (() => {
                        const roomMeta = rooms.find((rm) => rm.id === drawerReservation.tableId);
                        const devCount = roomMeta?.activeDeviceCount ?? 0;
                        const activeSessId = roomMeta?.activeSessionId;
                        return (
                          <>
                            {drawerQr.pinCode && (
                              <div className="rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 py-2.5 px-3 space-y-1">
                                <div className="flex items-center justify-center gap-2">
                                  <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700/80 dark:text-emerald-300/80">
                                    Room Service PIN
                                  </span>
                                  <span className="px-2 py-0.5 rounded-full bg-white/80 dark:bg-black/30 text-[10px] font-semibold text-emerald-800 dark:text-emerald-200 tabular-nums">
                                    {devCount} {devCount === 1 ? 'device' : 'devices'}
                                  </span>
                                </div>
                                <div className="font-mono text-2xl font-bold tracking-[0.22em] text-emerald-700 dark:text-emerald-300">
                                  {drawerQr.pinCode}
                                </div>
                              </div>
                            )}
                            <div className="grid grid-cols-2 gap-2">
                              {drawerQr.roomAccessUrl && (
                                <button
                                  type="button"
                                  onClick={() => handleCopy(drawerQr.roomAccessUrl!, 'Quick room link')}
                                  className="h-9 rounded-full bg-white dark:bg-[#1C1C1E] border border-slate-200 dark:border-white/15 text-slate-900 dark:text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                  Copy Link ({Math.round((drawerQr.inviteExpiresInSeconds ?? 600) / 60)}m)
                                </button>
                              )}
                              {activeSessId && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCautionPrompt({
                                      action: 'reset_pin',
                                      reservation: drawerReservation,
                                      sessionId: activeSessId,
                                      deviceCount: devCount,
                                    })
                                  }
                                  className="h-9 rounded-full bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                                >
                                  <RotateCw className="w-3.5 h-3.5" />
                                  Reset PIN
                                </button>
                              )}
                            </div>
                          </>
                        );
                      })()}
                    </>
                  ) : (
                    <div className="py-6 text-xs text-slate-500 dark:text-slate-400">
                      No active QR code for this room session.
                    </div>
                  )}
                </div>
              )}

              {/* Guest Details */}
              <div className="rounded-2xl border border-slate-200 dark:border-white/10 divide-y divide-slate-100 dark:divide-white/10 text-xs">
                <div className="px-4 py-2.5 flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Guest Name</span>
                  <span className="font-semibold text-slate-900 dark:text-white text-right">{drawerReservation.guestName}</span>
                </div>
                <div className="px-4 py-2.5 flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Phone</span>
                  {drawerReservation.guestPhone ? (
                    <a
                      href={`tel:${drawerReservation.guestPhone.replace(/(?!^\+)[^\d]/g, '')}`}
                      className="font-medium text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      {drawerReservation.guestPhone}
                    </a>
                  ) : (
                    <span className="font-medium text-slate-900 dark:text-white">-</span>
                  )}
                </div>
                <div className="px-4 py-2.5 flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">NIC / Passport</span>
                  <span className="font-medium text-slate-900 dark:text-white">{drawerReservation.guestIdRef || '-'}</span>
                </div>
                <div className="px-4 py-2.5 flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Advance Paid</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">{formatLkr(drawerReservation.advancePaidLkr)}</span>
                </div>
                <div className="px-4 py-2.5 flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Source</span>
                  <span className="font-medium text-slate-900 dark:text-white capitalize">{drawerReservation.source.replace('_', ' ')}</span>
                </div>
                {drawerReservation.notes && (
                  <div className="px-4 py-2.5 space-y-1">
                    <span className="text-slate-500 dark:text-slate-400 block">Notes</span>
                    <span className="text-slate-800 dark:text-slate-200">{drawerReservation.notes}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 border-t border-slate-200 dark:border-white/10 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setDrawerReservation(null)}
                className="h-10 rounded-full bg-slate-100 dark:bg-white/10 text-slate-800 dark:text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
              {drawerReservation.status === 'reserved' ? (
                <button
                  type="button"
                  onClick={() => {
                    const target = drawerReservation;
                    setDrawerReservation(null);
                    setCheckInTarget(target);
                    setVerifyInput('');
                    setVerifiedIdManually(false);
                  }}
                  className="h-10 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Check In
                </button>
              ) : drawerReservation.status === 'checked_in' ? (
                <button
                  type="button"
                  onClick={() =>
                    setCautionPrompt({ action: 'checkout', reservation: drawerReservation })
                  }
                  className="h-10 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Check Out
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setDrawerReservation(null)}
                  className="h-10 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-semibold cursor-pointer"
                >
                  Done
                </button>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Discard / Cancel Confirmation Sheet (Equal Buttons) */}
      <IosSheet
        open={Boolean(discardPrompt)}
        onClose={() => setDiscardPrompt(null)}
        ariaLabel="Discard unsaved changes"
        maxWidthClass="sm:max-w-xs"
      >
        <div className="p-5 safe-bottom text-center space-y-4">
          <div>
            <h4 className="text-sm font-bold text-slate-950 dark:text-white">
              Discard unsaved changes?
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Everything you entered will be lost if you close now.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setDiscardPrompt(null)}
              className="h-10 rounded-xl bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/15 text-slate-900 dark:text-white text-xs font-semibold cursor-pointer"
            >
              Keep Editing
            </button>
            <button
              type="button"
              onClick={confirmDiscard}
              className="h-10 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
            >
              Discard
            </button>
          </div>
        </div>
      </IosSheet>

      {/* Caution Action Confirmation Sheet (Cancel / Check Out / Delete) */}
      <IosSheet
        open={Boolean(cautionPrompt)}
        onClose={() => !cautionBusy && setCautionPrompt(null)}
        ariaLabel="Confirm action"
        maxWidthClass="sm:max-w-xs"
      >
        {cautionPrompt && (
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 safe-bottom text-center space-y-4">
            <div>
              <h4 className="text-sm font-bold text-slate-950 dark:text-white">
                {cautionPrompt.action === 'cancel'
                  ? `Cancel Room ${cautionPrompt.reservation.roomNumber} reservation?`
                  : cautionPrompt.action === 'checkout'
                    ? `Check out Room ${cautionPrompt.reservation.roomNumber}?`
                    : cautionPrompt.action === 'reset_pin'
                      ? `Reset Room ${cautionPrompt.reservation.roomNumber} PIN?`
                      : `Remove archived record?`}
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {cautionPrompt.action === 'cancel'
                  ? `${cautionPrompt.reservation.guestName}'s check-in QR and active room session will be invalidated immediately.`
                  : cautionPrompt.action === 'checkout'
                    ? `${cautionPrompt.reservation.guestName}'s room session closes, PIN expires, and Room ${cautionPrompt.reservation.roomNumber} is marked Needs Cleaning.`
                    : cautionPrompt.action === 'reset_pin'
                      ? `This signs out ${cautionPrompt.deviceCount ?? 0} connected device(s) and invalidates the old PIN and invite QR. Share the new PIN with the guest.`
                      : `This removes ${cautionPrompt.reservation.guestName}'s reservation record from the register.`}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={cautionBusy}
                onClick={() => setCautionPrompt(null)}
                className="h-10 rounded-xl bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/15 text-slate-900 dark:text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {cautionPrompt.action === 'reset_pin' ? 'Keep Current' : 'Keep'}
              </button>
              <button
                type="button"
                disabled={cautionBusy}
                onClick={() => void runCautionAction()}
                className={`h-10 rounded-xl text-white text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                  cautionPrompt.action === 'checkout'
                    ? 'bg-slate-900 dark:bg-white dark:text-slate-950 hover:opacity-90'
                    : cautionPrompt.action === 'reset_pin'
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {cautionBusy
                  ? 'Working…'
                  : cautionPrompt.action === 'cancel'
                    ? 'Cancel Booking'
                    : cautionPrompt.action === 'checkout'
                      ? 'Check Out'
                      : cautionPrompt.action === 'reset_pin'
                        ? 'Reset PIN'
                        : 'Remove'}
              </button>
            </div>
          </div>
        )}
      </IosSheet>
    </div>
  );
}
