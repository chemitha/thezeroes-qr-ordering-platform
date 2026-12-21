import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  Gamepad2,
  PenLine,
  QrCode,
  Receipt,
  Star,
  Wifi,
  X,
} from 'lucide-react';
import type { FinalBillBreakdown } from '../shared/orderLogic';
import { formatLkr } from '../shared/orderLogic';
import { apiRequest } from '../utils/api';
import { IosSheet } from './IosSheet';
import { ButtonSpinner } from './ui/ButtonSpinner';

export interface SettledReceiptSnapshot {
  restaurantName: string;
  address: string;
  locationLabel: string;
  bill: FinalBillBreakdown;
  items: Array<{ name: string; quantity: number; lineTotal: number }>;
  settledAt: string;
}

export function downloadGuestBillHtml(snap: SettledReceiptSnapshot): void {
  const rows = snap.items
    .map(
      (i) =>
        `<tr><td style="padding:6px 0;border-bottom:1px solid #eee">${i.quantity}× ${i.name.replace(/</g, '&lt;')}</td><td style="padding:6px 0;border-bottom:1px solid #eee;text-align:right;font-variant-numeric:tabular-nums">${formatLkr(i.lineTotal)}</td></tr>`,
    )
    .join('');
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Receipt - ${snap.restaurantName}</title>
  <style>body{font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;max-width:420px;margin:24px auto;padding:20px;color:#111}
  h1{font-size:18px;margin:0}p{margin:4px 0;color:#555;font-size:12px}table{width:100%;border-collapse:collapse;margin:16px 0;font-size:13px}
  .tot{font-weight:700;font-size:16px;border-top:2px solid #111;padding-top:8px;display:flex;justify-content:space-between}
  .sub{display:flex;justify-content:space-between;font-size:12px;color:#555;margin:3px 0}</style></head>
  <body><h1>${snap.restaurantName.replace(/</g, '&lt;')}</h1>
  <p>${snap.address.replace(/</g, '&lt;')}</p>
  <p>${snap.locationLabel.replace(/</g, '&lt;')} · ${new Date(snap.settledAt).toLocaleString()}</p>
  <table>${rows}</table>
  <div class="sub"><span>Food &amp; Beverage</span><span>${formatLkr(snap.bill.foodSubtotal)}</span></div>
  ${snap.bill.roomCharge > 0 ? `<div class="sub"><span>Room Stay</span><span>${formatLkr(snap.bill.roomCharge)}</span></div>` : ''}
  ${snap.bill.serviceCharge > 0 ? `<div class="sub"><span>Service Charge (${snap.bill.serviceChargePercent}%)</span><span>${formatLkr(snap.bill.serviceCharge)}</span></div>` : ''}
  ${snap.bill.vat > 0 ? `<div class="sub"><span>VAT (${snap.bill.vatPercent}%)</span><span>${formatLkr(snap.bill.vat)}</span></div>` : ''}
  <div class="tot" style="margin-top:10px"><span>Grand Total</span><span>${formatLkr(snap.bill.grandTotal)}</span></div>
  <p style="margin-top:20px;text-align:center">Thank you for visiting ${snap.restaurantName.replace(/</g, '&lt;')}!</p>
  </body></html>`;
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `bill-${snap.locationLabel.toLowerCase().replace(/\s+/g, '-')}.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface BillOptionsSheetProps {
  open: boolean;
  onClose: () => void;
  locationLabel: string;
  bill: FinalBillBreakdown;
  canPayOnline: boolean;
  payOnlineBusy: boolean;
  onPayOnline: () => void;
  billRequested: boolean;
  requestBillBusy: boolean;
  onRequestBill: () => void;
  onDownloadBill: () => void;
}

export function BillOptionsSheet({
  open,
  onClose,
  locationLabel,
  bill,
  canPayOnline,
  payOnlineBusy,
  onPayOnline,
  billRequested,
  requestBillBusy,
  onRequestBill,
  onDownloadBill,
}: BillOptionsSheetProps) {
  return (
    <IosSheet
      open={open}
      onClose={onClose}
      ariaLabel={`${locationLabel} Bill & Payment Options`}
      maxWidthClass="max-w-md"
    >
      <div className="p-5 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-black">{locationLabel} Final Bill</h2>
            <p className="text-xs text-[#3C3C43]/70">Choose how you would like to settle</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close bill options"
            className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-2xl bg-[#F2F2F7] p-4 space-y-1.5 text-xs">
          <div className="flex justify-between text-[#3C3C43]">
            <span>Food &amp; Beverage</span>
            <span className="font-semibold text-black tabular-nums">{formatLkr(bill.foodSubtotal)}</span>
          </div>
          {bill.roomCharge > 0 && (
            <div className="flex justify-between text-[#3C3C43]">
              <span>Room Stay</span>
              <span className="font-semibold text-black tabular-nums">{formatLkr(bill.roomCharge)}</span>
            </div>
          )}
          {bill.serviceCharge > 0 && (
            <div className="flex justify-between text-[#3C3C43]">
              <span>Service Charge ({bill.serviceChargePercent}%)</span>
              <span className="font-semibold text-black tabular-nums">{formatLkr(bill.serviceCharge)}</span>
            </div>
          )}
          {bill.vat > 0 && (
            <div className="flex justify-between text-[#3C3C43]">
              <span>VAT ({bill.vatPercent}%)</span>
              <span className="font-semibold text-black tabular-nums">{formatLkr(bill.vat)}</span>
            </div>
          )}
          <div className="flex justify-between items-center pt-2 mt-1 border-t border-black/10 text-sm font-extrabold text-black">
            <span>Total Due</span>
            <span className="text-base tabular-nums">{formatLkr(bill.grandTotal)}</span>
          </div>
        </div>

        <div className="space-y-2.5">
          {canPayOnline && (
            <div className="space-y-1.5">
              <button
                type="button"
                disabled={payOnlineBusy}
                onClick={onPayOnline}
                className="w-full h-11 rounded-full bg-[#34C759] hover:bg-[#2EB850] text-black text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 ios-press"
              >
                {payOnlineBusy ? (
                  <>
                    <ButtonSpinner />
                    <span>Opening PayHere... Please don&apos;t tap twice</span>
                  </>
                ) : (
                  <>
                    <CreditCard className="w-4 h-4" />
                    <span>Pay Online (Card / QR)</span>
                  </>
                )}
              </button>
              <p className="text-[11px] text-center text-[#3C3C43]/70 dark:text-white/60">
                One-time payment of {formatLkr(bill.grandTotal)} · No auto-renewal · You&apos;ll
                return here for your receipt.
              </p>
            </div>
          )}

          <button
            type="button"
            disabled={requestBillBusy || billRequested}
            onClick={() => {
              onRequestBill();
              onClose();
            }}
            className={`w-full h-11 rounded-full text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-75 ios-press ${
              billRequested
                ? 'bg-[#34C759]/15 text-[#15803D]'
                : 'bg-[#007AFF] hover:bg-[#0066D6] text-white'
            }`}
          >
            {requestBillBusy ? (
              <>
                <ButtonSpinner />
                <span>Requesting...</span>
              </>
            ) : (
              <>
                <Receipt className="w-4 h-4" />
                <span>
                  {billRequested ? 'Bill Requested · Waiter Notified ✓' : 'Request Bill (Pay Waiter / Counter)'}
                </span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onDownloadBill}
            className="w-full h-10 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-black text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ios-press"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Bill Copy</span>
          </button>
        </div>
      </div>
    </IosSheet>
  );
}

interface PostPaymentExperienceProps {
  stage: 'thank_you' | 'farewell_hub';
  onSetStage: (stage: 'thank_you' | 'farewell_hub' | null) => void;
  restaurant: {
    slug: string;
    name: string;
    tagline: string;
    address: string;
    logoUrl?: string;
    logoColor: string;
    logoInitials: string;
    bannerUrl?: string;
    wifiSsid?: string;
    wifiPassword?: string;
    googleReviewUrl?: string;
    gamesEnabled?: boolean;
  };
  heroFallbackUrl?: string;
  tableCode: string;
  receiptSnapshot: SettledReceiptSnapshot | null;
  onOpenGames: () => void;
  onScanNewQr: () => void;
}

export function PostPaymentExperience({
  stage,
  onSetStage,
  restaurant,
  heroFallbackUrl,
  tableCode,
  receiptSnapshot,
  onOpenGames,
  onScanNewQr,
}: PostPaymentExperienceProps) {
  const [rating, setRating] = useState<number>(0);
  const [reviewText, setReviewText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedRating, setSubmittedRating] = useState<number | null>(null);
  const [reviewErr, setReviewErr] = useState<string | null>(null);
  const [copiedWifi, setCopiedWifi] = useState(false);
  const [reviewSheetOpen, setReviewSheetOpen] = useState(false);

  const handleSubmitReview = async () => {
    if (submitting) return;
    if (rating < 1 && reviewText.trim().length < 3) {
      setReviewErr('Tap a star rating or write a quick review first.');
      return;
    }
    setReviewErr(null);
    setSubmitting(true);
    try {
      await apiRequest('/api/public/feedback', {
        method: 'POST',
        body: {
          slug: restaurant.slug,
          tableCode,
          rating: rating >= 1 ? rating : undefined,
          message: reviewText.trim(),
          kind: 'review',
        },
      });
      setSubmittedRating(rating || 5);
      setReviewSheetOpen(false);
    } catch (err) {
      setReviewErr(err instanceof Error ? err.message : 'Could not send review.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyWifi = async () => {
    if (!restaurant.wifiPassword && !restaurant.wifiSsid) return;
    try {
      await navigator.clipboard.writeText(restaurant.wifiPassword || restaurant.wifiSsid || '');
      setCopiedWifi(true);
      setTimeout(() => setCopiedWifi(false), 2000);
    } catch {
      // ignore clipboard error
    }
  };

  const bannerSrc = restaurant.bannerUrl || heroFallbackUrl;

  if (stage === 'thank_you') {
    const confettiPieces = [
      { left: '6%', delay: '0s', dur: '3.6s', color: '#34C759', rot: '18deg', w: '7px', h: '12px' },
      { left: '14%', delay: '0.5s', dur: '4.1s', color: '#007AFF', rot: '-24deg', w: '6px', h: '10px' },
      { left: '22%', delay: '1.1s', dur: '3.8s', color: '#FF9500', rot: '35deg', w: '8px', h: '8px' },
      { left: '30%', delay: '0.2s', dur: '4.4s', color: '#AF52DE', rot: '-12deg', w: '6px', h: '11px' },
      { left: '39%', delay: '0.8s', dur: '3.5s', color: '#FF2D55', rot: '42deg', w: '7px', h: '9px' },
      { left: '48%', delay: '1.4s', dur: '4.2s', color: '#34C759', rot: '-30deg', w: '6px', h: '12px' },
      { left: '56%', delay: '0.3s', dur: '3.9s', color: '#FFCC00', rot: '22deg', w: '8px', h: '8px' },
      { left: '64%', delay: '0.9s', dur: '4.5s', color: '#007AFF', rot: '-18deg', w: '6px', h: '11px' },
      { left: '72%', delay: '0.1s', dur: '3.7s', color: '#FF9500', rot: '28deg', w: '7px', h: '10px' },
      { left: '80%', delay: '1.2s', dur: '4.0s', color: '#AF52DE', rot: '-36deg', w: '6px', h: '12px' },
      { left: '88%', delay: '0.6s', dur: '3.6s', color: '#34C759', rot: '15deg', w: '8px', h: '8px' },
      { left: '94%', delay: '1.0s', dur: '4.3s', color: '#FF2D55', rot: '-20deg', w: '6px', h: '11px' },
    ];
    return (
      <>
        {/* Subtle low-opacity background confetti */}
        <div
          aria-hidden="true"
          className="fixed inset-0 z-[49] pointer-events-none overflow-hidden opacity-40"
        >
          {confettiPieces.map((c, idx) => (
            <span
              key={idx}
              style={{
                left: c.left,
                width: c.w,
                height: c.h,
                backgroundColor: c.color,
                animationDelay: c.delay,
                animationDuration: c.dur,
                transform: `rotate(${c.rot})`,
              }}
              className="absolute -top-6 rounded-[2px] tz-confetti-piece"
            />
          ))}
        </div>

        <IosSheet
          open
          onClose={() => onSetStage('farewell_hub')}
          ariaLabel="Thank you for visiting"
          maxWidthClass="sm:max-w-md"
        >
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain safe-bottom">
            <div className="p-6 text-center space-y-3 border-b border-black/6 dark:border-white/10">
              <div className="w-14 h-14 rounded-full bg-[#34C759]/15 text-[#15803D] dark:text-[#34C759] flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div>
                <h1 className="text-xl font-extrabold tracking-tight text-black dark:text-white">
                  Thank you for visiting!
                </h1>
                <p className="text-xs text-[#3C3C43]/75 dark:text-slate-400 mt-1">
                  Your bill at <strong>{restaurant.name}</strong> is settled. We hope to see you again soon!
                </p>
              </div>
              {receiptSnapshot && (
                <button
                  type="button"
                  onClick={() => downloadGuestBillHtml(receiptSnapshot)}
                  className="h-9 px-4 rounded-full bg-[#F2F2F7] dark:bg-white/10 hover:bg-[#E5E5EA] dark:hover:bg-white/15 text-black dark:text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ios-press"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Bill ({formatLkr(receiptSnapshot.bill.grandTotal)})</span>
                </button>
              )}
            </div>

            {/* 5-Star Rating & Review Box */}
            <div className="p-6 space-y-3.5">
            {submittedRating ? (
              <div className="rounded-2xl bg-[#34C759]/12 border border-[#34C759]/25 p-4 text-center space-y-1">
                <div className="text-sm font-bold text-[#15803D]">
                  Thank you for your {submittedRating}★ review!
                </div>
                <p className="text-xs text-[#3C3C43]/75">
                  Your feedback helps {restaurant.name} serve you even better.
                </p>
              </div>
            ) : (
              <div className="rounded-2xl bg-[#F2F2F7]/80 p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-black">
                  <PenLine className="w-4 h-4 text-[#007AFF]" />
                  <span>Rate &amp; Review Your Visit</span>
                </div>
                <div className="flex items-center justify-center gap-2 py-1">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <button
                      key={s}
                      type="button"
                      aria-label={`Rate ${s} out of 5 stars`}
                      onClick={() => {
                        setRating(s);
                        if (reviewErr) setReviewErr(null);
                      }}
                      className="p-1 cursor-pointer transition-transform hover:scale-110 active:scale-95"
                    >
                      <Star
                        className={`w-7 h-7 ${
                          s <= rating
                            ? 'text-[#FF9500] fill-[#FF9500]'
                            : 'text-black/20'
                        }`}
                      />
                    </button>
                  ))}
                </div>
                <textarea
                  rows={2}
                  value={reviewText}
                  onChange={(e) => {
                    setReviewText(e.target.value);
                    if (reviewErr) setReviewErr(null);
                  }}
                  placeholder="Share how your food & service were (optional)..."
                  className="w-full rounded-xl bg-white border border-black/10 p-3 text-xs text-black placeholder:text-[#3C3C43]/50 focus:outline-none focus:ring-2 focus:ring-[#007AFF]"
                />
                {reviewErr && (
                  <p className="text-[11px] font-semibold text-[#FF3B30]">{reviewErr}</p>
                )}
                <button
                  type="button"
                  disabled={submitting || (rating < 1 && reviewText.trim().length < 3)}
                  onClick={() => void handleSubmitReview()}
                  className="w-full h-10 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 ios-press"
                >
                  {submitting ? (
                    <>
                      <ButtonSpinner />
                      <span>Sending Review...</span>
                    </>
                  ) : (
                    <span>Submit Review</span>
                  )}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => onSetStage('farewell_hub')}
              className="w-full h-11 rounded-full bg-black dark:bg-white hover:opacity-90 text-white dark:text-slate-950 text-sm font-bold cursor-pointer ios-press"
            >
              See You Soon
            </button>
            </div>
          </div>
        </IosSheet>
      </>
    );
  }

  // Stage 2: Post-Visit Store Hub (Candour / Barlow & Fields style, no Call Waiter / Request Bill)
  return (
    <div className="fixed inset-0 z-40 bg-[#F2F2F7] text-black overflow-y-auto">
      <div className="max-w-md mx-auto min-h-screen bg-white shadow-sm flex flex-col">
        {/* Hero Cover Banner */}
        <div className="relative h-48 w-full bg-[#1C1C1E] overflow-hidden">
          {bannerSrc ? (
            <img
              src={bannerSrc}
              alt={restaurant.name}
              className="w-full h-full object-cover"
            />
          ) : (
            <div
              className="w-full h-full"
              style={{
                background: `linear-gradient(135deg, ${restaurant.logoColor || '#007AFF'}, #1C1C1E)`,
              }}
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-black/20" />
          <button
            type="button"
            onClick={onScanNewQr}
            className="absolute top-4 right-4 h-9 px-4 rounded-full bg-white/90 hover:bg-white text-black text-xs font-bold shadow cursor-pointer ios-press"
          >
            Done
          </button>
        </div>

        {/* Store Header (stacked cleanly below hero banner) */}
        <div className="px-5 -mt-9 relative z-10 space-y-2.5 pb-4">
          {restaurant.logoUrl ? (
            <img
              src={restaurant.logoUrl}
              alt={restaurant.name}
              className="w-18 h-18 rounded-full object-cover border-4 border-white shadow-md bg-white shrink-0"
            />
          ) : (
            <div
              style={{ backgroundColor: restaurant.logoColor || '#007AFF' }}
              className="w-18 h-18 rounded-full border-4 border-white shadow-md text-white text-xl font-extrabold flex items-center justify-center shrink-0"
            >
              {restaurant.logoInitials || 'TZ'}
            </div>
          )}
          <div className="min-w-0">
            <h1 className="text-lg font-extrabold text-black truncate">{restaurant.name}</h1>
            {restaurant.tagline && (
              <p className="text-xs text-[#3C3C43]/75 truncate">{restaurant.tagline}</p>
            )}
          </div>
        </div>

        {/* Action Cards (No Call Waiter / Request Bill) */}
        <div className="px-5 pb-8 space-y-2.5 flex-1">
          <button
            type="button"
            onClick={onScanNewQr}
            className="w-full p-4 rounded-2xl bg-black hover:bg-black/88 text-white flex items-center gap-3.5 cursor-pointer ios-press"
          >
            <span className="w-10 h-10 rounded-full bg-white/15 flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5" />
            </span>
            <div className="text-left min-w-0 flex-1">
              <div className="text-sm font-bold">Scan New QR to Order Again</div>
              <div className="text-[11px] text-white/70">Start a fresh table or room order</div>
            </div>
          </button>

          {restaurant.googleReviewUrl && (
            <a
              href={restaurant.googleReviewUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full p-4 rounded-2xl bg-[#F2F2F7] hover:bg-[#E5E5EA] flex items-center gap-3.5 transition-colors"
            >
              <span className="w-10 h-10 rounded-full bg-[#FF9500]/15 text-[#FF9500] flex items-center justify-center shrink-0">
                <Star className="w-5 h-5 fill-[#FF9500]" />
              </span>
              <div className="text-left min-w-0 flex-1">
                <div className="text-sm font-bold text-black">Leave a Google Review</div>
                <div className="text-[11px] text-[#3C3C43]/70">Loved your visit? Rate us on Google Maps</div>
              </div>
            </a>
          )}

          {!submittedRating && (
            <button
              type="button"
              onClick={() => setReviewSheetOpen(true)}
              className="w-full p-4 rounded-2xl bg-[#F2F2F7] hover:bg-[#E5E5EA] flex items-center gap-3.5 cursor-pointer transition-colors"
            >
              <span className="w-10 h-10 rounded-full bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center shrink-0">
                <PenLine className="w-5 h-5" />
              </span>
              <div className="text-left min-w-0 flex-1">
                <div className="text-sm font-bold text-black">Rate &amp; Review Your Visit</div>
                <div className="text-[11px] text-[#3C3C43]/70">Share a 5-star rating with the team</div>
              </div>
            </button>
          )}

          {restaurant.wifiSsid && (
            <button
              type="button"
              onClick={() => void handleCopyWifi()}
              className="w-full p-4 rounded-2xl bg-[#F2F2F7] hover:bg-[#E5E5EA] flex items-center gap-3.5 cursor-pointer transition-colors"
            >
              <span className="w-10 h-10 rounded-full bg-[#34C759]/15 text-[#15803D] flex items-center justify-center shrink-0">
                <Wifi className="w-5 h-5" />
              </span>
              <div className="text-left min-w-0 flex-1">
                <div className="text-sm font-bold text-black">Connect to Wi-Fi</div>
                <div className="text-[11px] text-[#3C3C43]/70 truncate">
                  {restaurant.wifiSsid} &middot;{' '}
                  {copiedWifi ? 'Password copied ✓' : 'Tap to copy password'}
                </div>
              </div>
              {copiedWifi ? (
                <Check className="w-4 h-4 text-[#34C759] shrink-0" />
              ) : (
                <Copy className="w-4 h-4 text-[#3C3C43]/50 shrink-0" />
              )}
            </button>
          )}

          {receiptSnapshot && (
            <button
              type="button"
              onClick={() => downloadGuestBillHtml(receiptSnapshot)}
              className="w-full p-4 rounded-2xl bg-[#F2F2F7] hover:bg-[#E5E5EA] flex items-center gap-3.5 cursor-pointer transition-colors"
            >
              <span className="w-10 h-10 rounded-full bg-black/8 text-black flex items-center justify-center shrink-0">
                <Download className="w-5 h-5" />
              </span>
              <div className="text-left min-w-0 flex-1">
                <div className="text-sm font-bold text-black">Download Bill Copy</div>
                <div className="text-[11px] text-[#3C3C43]/70">
                  {formatLkr(receiptSnapshot.bill.grandTotal)} settled receipt
                </div>
              </div>
            </button>
          )}

          {restaurant.gamesEnabled !== false && (
            <button
              type="button"
              onClick={onOpenGames}
              className="w-full p-4 rounded-2xl bg-[#F2F2F7] hover:bg-[#E5E5EA] flex items-center gap-3.5 cursor-pointer transition-colors"
            >
              <span className="w-10 h-10 rounded-full bg-[#9333EA]/12 text-[#9333EA] flex items-center justify-center shrink-0">
                <Gamepad2 className="w-5 h-5" />
              </span>
              <div className="text-left min-w-0 flex-1">
                <div className="text-sm font-bold text-black">Play Table Games</div>
                <div className="text-[11px] text-[#3C3C43]/70">Tic-Tac-Toe, Memory Match &amp; Reflex</div>
              </div>
            </button>
          )}
        </div>
      </div>

      {/* Review Sheet when triggered from Post-Visit Hub */}
      <IosSheet
        open={reviewSheetOpen}
        onClose={() => setReviewSheetOpen(false)}
        ariaLabel="Rate and Review Your Visit"
        maxWidthClass="max-w-md"
      >
        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-black flex items-center gap-2">
              <PenLine className="w-4 h-4 text-[#007AFF]" />
              <span>Rate &amp; Review Your Visit</span>
            </h2>
            <button
              type="button"
              onClick={() => setReviewSheetOpen(false)}
              aria-label="Close review sheet"
              className="w-8 h-8 rounded-full bg-[#F2F2F7] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center justify-center gap-2 py-1">
            {[1, 2, 3, 4, 5].map((s) => (
              <button
                key={s}
                type="button"
                aria-label={`Rate ${s} out of 5 stars`}
                onClick={() => setRating(s)}
                className="p-1 cursor-pointer"
              >
                <Star
                  className={`w-8 h-8 ${
                    s <= rating ? 'text-[#FF9500] fill-[#FF9500]' : 'text-black/20'
                  }`}
                />
              </button>
            ))}
          </div>
          <textarea
            rows={3}
            value={reviewText}
            onChange={(e) => setReviewText(e.target.value)}
            placeholder="Share your experience..."
            className="w-full rounded-xl bg-[#F2F2F7] border border-black/10 p-3 text-xs text-black"
          />
          {reviewErr && <p className="text-xs font-semibold text-[#FF3B30]">{reviewErr}</p>}
          <button
            type="button"
            disabled={submitting || (rating < 1 && reviewText.trim().length < 3)}
            onClick={() => void handleSubmitReview()}
            className="w-full h-11 rounded-full bg-[#007AFF] text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
          >
            {submitting ? (
              <>
                <ButtonSpinner />
                <span>Submitting...</span>
              </>
            ) : (
              <span>Submit Review</span>
            )}
          </button>
        </div>
      </IosSheet>
    </div>
  );
}
