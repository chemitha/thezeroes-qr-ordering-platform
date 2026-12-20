import { useEffect, useState } from 'react';
import { BedDouble, Check, CheckCircle2, Clock, Copy, MapPin, ShieldCheck, XCircle } from 'lucide-react';
import { formatLkr } from '../shared/orderLogic';
import type { ReservationStatus } from '../shared/types';
import { apiRequest } from '../utils/api';

interface PublicReservationPass {
  valid?: boolean;
  message?: string;
  hotelName?: string;
  hotelAddress?: string;
  roomNumber?: string;
  guestName?: string;
  checkInAt?: string;
  checkOutAt?: string;
  advancePaidLkr?: number;
  status: ReservationStatus;
  passCode?: string;
  passUsedAt?: string | null;
  qrDataUrl?: string | null;
}

export function ReservationPassView({ token }: { token: string }) {
  const [data, setData] = useState<PublicReservationPass | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const handleCopyCode = async () => {
    if (!data?.passCode) return;
    try {
      await navigator.clipboard.writeText(data.passCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        setError('');
        const res = await apiRequest<PublicReservationPass>(
          `/api/public/reservation-pass/${encodeURIComponent(token)}`,
        );
        if (active) setData(res);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Reservation pass not found.');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [token]);

  const fmtDate = (iso: string) =>
    new Date(iso).toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });

  return (
    <div className="min-h-screen bg-[#F2F2F7] dark:bg-black flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#1C1C1E] border border-slate-200 dark:border-white/10 shadow-xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            Loading check-in pass…
          </div>
        ) : error || !data ? (
          <div className="p-8 text-center space-y-3">
            <XCircle className="w-10 h-10 mx-auto text-red-500" />
            <h1 className="text-base font-bold text-slate-950 dark:text-white">
              Pass Unavailable
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {error || 'This check-in link may have expired.'}
            </p>
          </div>
        ) : data.valid === false ? (
          <div className="p-10 text-center space-y-3">
            <XCircle className="w-10 h-10 mx-auto text-slate-400 dark:text-slate-500" />
            <h1 className="text-base font-bold text-slate-950 dark:text-white">
              This pass is no longer valid.
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Please contact reception if you need assistance.
            </p>
          </div>
        ) : (
          <>
            <div className="bg-slate-950 text-white px-6 py-5 space-y-1">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                <ShieldCheck className="w-3.5 h-3.5" />
                Digital Check-In Pass
              </div>
              <h1 className="text-lg font-bold">{data.hotelName}</h1>
              {data.hotelAddress && (
                <div className="flex items-center gap-1 text-xs text-slate-300">
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{data.hotelAddress}</span>
                </div>
              )}
            </div>

            <div className="p-6 space-y-5 text-center">
              <div className="flex items-center justify-center gap-2">
                {data.status === 'reserved' && (
                  <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                    <Clock className="w-3.5 h-3.5" />
                    Ready for Check-In
                  </span>
                )}
                {data.status === 'checked_in' && (
                  <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Checked In
                  </span>
                )}
                {(data.status === 'checked_out' || data.status === 'cancelled') && (
                  <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-300">
                    {data.status === 'cancelled' ? 'Cancelled' : 'Checked Out'}
                  </span>
                )}
              </div>

              <div className="rounded-2xl bg-slate-50 dark:bg-[#2C2C2E] border border-slate-200 dark:border-white/10 p-4 text-left space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Guest</span>
                  <span className="font-bold text-slate-950 dark:text-white">{data.guestName}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                    <BedDouble className="w-3.5 h-3.5" /> Room
                  </span>
                  <span className="font-bold text-slate-950 dark:text-white">Room {data.roomNumber}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Check-In</span>
                  <span className="font-semibold text-slate-900 dark:text-white">{data.checkInAt ? fmtDate(data.checkInAt) : '-'}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Check-Out</span>
                  <span className="font-semibold text-slate-900 dark:text-white">{data.checkOutAt ? fmtDate(data.checkOutAt) : '-'}</span>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-white/10">
                  <span className="text-slate-500 dark:text-slate-400">Advance Paid</span>
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">
                    {formatLkr(data.advancePaidLkr ?? 0)}
                  </span>
                </div>
              </div>

              {data.qrDataUrl && data.status === 'reserved' && (
                <div className="mx-auto w-fit rounded-2xl bg-white p-3 border border-slate-200">
                  <img src={data.qrDataUrl} alt="One-time check-in QR" className="w-48 h-48" />
                </div>
              )}

              <div className="rounded-xl bg-slate-50 dark:bg-[#2C2C2E] border border-slate-200 dark:border-white/10 p-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Backup Check-In Code
                </div>
                <div className="mt-1 flex items-center justify-center gap-2">
                  <span className="font-mono text-2xl font-bold tracking-[0.22em] text-slate-950 dark:text-white">
                    {data.passCode}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    aria-label={copied ? 'Copied' : 'Copy backup check-in code'}
                    title={copied ? 'Copied' : 'Copy backup check-in code'}
                    className="w-8 h-8 rounded-lg bg-white dark:bg-[#1C1C1E] border border-slate-200 dark:border-white/15 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 inline-flex items-center justify-center cursor-pointer transition"
                  >
                    {copied ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Present this one-time pass with your NIC / Passport at reception. Your room ordering PIN is issued only after check-in.
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
