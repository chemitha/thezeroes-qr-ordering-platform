import { useState, type FormEvent } from 'react';
import { CheckCircle2, Mail, MapPin, Phone, Store, User, X } from 'lucide-react';
import type { ServiceMode } from '../../shared/types';
import { apiRequest } from '../../utils/api';
import { IosSheet } from '../IosSheet';

interface ShopRequestSheetProps {
  open: boolean;
  isDark: boolean;
  lang: 'en' | 'si';
  onClose: () => void;
}

export function ShopRequestSheet({ open, isDark, lang, onClose }: ShopRequestSheetProps) {
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [shopName, setShopName] = useState('');
  const [address, setAddress] = useState('');
  const [serviceMode, setServiceMode] = useState<ServiceMode>('tables_rooms');
  const [diningTableCount, setDiningTableCount] = useState('');
  const [hotelRoomCount, setHotelRoomCount] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedId, setSubmittedId] = useState<string | null>(null);

  const si = lang === 'si';
  const inputClass = isDark
    ? 'tz-input-dark bg-[#050508] border-white/12 text-white placeholder:text-zinc-500 focus:ring-indigo-500'
    : 'tz-input-light bg-[#f5f5fa] border-black/12 text-[#0f1117] placeholder:text-zinc-400 focus:ring-indigo-500';
  const labelClass = isDark ? 'text-zinc-300' : 'text-[#374151]';
  const iconClass = isDark ? 'text-zinc-500' : 'text-zinc-400';

  const resetAndClose = () => {
    setError(null);
    onClose();
  };

  const handleResetNew = () => {
    setOwnerName('');
    setOwnerEmail('');
    setPhone('');
    setShopName('');
    setAddress('');
    setServiceMode('tables_rooms');
    setDiningTableCount('');
    setHotelRoomCount('');
    setNotes('');
    setError(null);
    setSubmittedId(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const countParts: string[] = [];
    if ((serviceMode === 'tables' || serviceMode === 'tables_rooms') && diningTableCount.trim()) {
      countParts.push(`${diningTableCount.trim()} tables`);
    }
    if ((serviceMode === 'rooms' || serviceMode === 'tables_rooms') && hotelRoomCount.trim()) {
      countParts.push(`${hotelRoomCount.trim()} rooms`);
    }
    const combinedCount = countParts.join(', ');

    try {
      const res = await apiRequest<{ ok: boolean; request: { id: string } }>(
        '/api/public/shop-request',
        {
          method: 'POST',
          body: {
            ownerName: ownerName.trim(),
            ownerEmail: ownerEmail.trim(),
            phone: phone.trim(),
            shopName: shopName.trim(),
            address: address.trim() || undefined,
            serviceMode,
            tableCount: combinedCount || undefined,
            notes: notes.trim() || undefined,
          },
        },
      );
      setSubmittedId(res.request.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not send request. Please try again.';
      setError(
        msg.includes('404')
          ? 'Shop request endpoint unavailable (404). Please restart the server (npm run dev) and try again.'
          : msg,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <IosSheet
      open={open}
      onClose={resetAndClose}
      ariaLabel={submittedId ? 'Request Received' : 'Request Your Shop'}
      dark={isDark}
      maxWidthClass="sm:max-w-lg"
    >
      {/* Header */}
      <div
        className={`px-5 pt-4 pb-3 border-b flex items-start justify-between gap-3 shrink-0 ${
          isDark ? 'border-white/[0.08]' : 'border-black/[0.08]'
        }`}
      >
        <div>
          <p className={`text-[10px] font-mono uppercase tracking-[0.14em] ${isDark ? 'text-indigo-300' : 'text-indigo-600'}`}>
            {si ? 'ආයතන ලියාපදිංචිය' : 'Venue Onboarding'}
          </p>
          <h2 className={`text-lg font-semibold mt-0.5 ${isDark ? 'text-white' : 'text-[#0f1117]'}`}>
            {submittedId
              ? si ? 'ඉල්ලීම ලැබුණා' : 'Request Received'
              : si ? 'ඔබේ කඩය ඉල්ලන්න' : 'Request Your Shop'}
          </h2>
          <p className={`text-xs mt-0.5 ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
            {submittedId
              ? si ? 'අපගේ කණ්ඩායම ඉක්මනින් ඔබට කතා කරයි.' : 'Our Colombo team will call or email you shortly.'
              : si ? 'ඔබේ කැෆේ, අවන්හල හෝ හෝටලය ගැන විස්තර දෙන්න.' : 'Tell us about your café, restaurant, or hotel to get set up.'}
          </p>
        </div>
        <button
          type="button"
          aria-label="Close request drawer"
          onClick={resetAndClose}
          className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
            isDark
              ? 'bg-white/[0.08] hover:bg-white/[0.14] text-zinc-300 hover:text-white'
              : 'bg-black/[0.06] hover:bg-black/[0.12] text-zinc-600 hover:text-black'
          }`}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {submittedId ? (
        <div className="p-6 space-y-5 text-center overflow-y-auto flex-1 safe-bottom">
          <div className={`w-12 h-12 rounded-2xl border flex items-center justify-center mx-auto ${
            isDark ? 'bg-indigo-500/20 border-indigo-400/35 text-indigo-300' : 'bg-indigo-50 border-indigo-200 text-indigo-600'
          }`}>
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <p className={`text-base font-semibold ${isDark ? 'text-white' : 'text-[#0f1117]'}`}>
              {si ? 'ඉල්ලීම සාර්ථකව යැවුණා:' : 'We got your request for'}{' '}
              <span className={isDark ? 'text-indigo-300' : 'text-indigo-600'}>{shopName}</span>
            </p>
            <p className={`text-xs leading-relaxed max-w-sm mx-auto ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
              Reference <span className={`font-mono ${isDark ? 'text-zinc-200' : 'text-zinc-800'}`}>{submittedId}</span>. We’ll reach out to{' '}
              <span className={isDark ? 'text-zinc-200' : 'text-zinc-800'}>{phone}</span> or{' '}
              <span className={isDark ? 'text-zinc-200' : 'text-zinc-800'}>{ownerEmail}</span>.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
            <button
              type="button"
              onClick={handleResetNew}
              className={`flex-1 h-11 px-4 rounded-xl border text-sm font-semibold cursor-pointer transition-colors ${
                isDark
                  ? 'bg-white/[0.08] hover:bg-white/[0.14] border-white/10 text-white'
                  : 'bg-[#f5f5fa] hover:bg-[#e7e7f2] border-black/10 text-[#0f1117]'
              }`}
            >
              {si ? 'තවත් එකක් යවන්න' : 'Send Another'}
            </button>
            <button
              type="button"
              onClick={resetAndClose}
              className="flex-1 h-11 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-sm font-semibold text-white cursor-pointer transition-colors"
            >
              {si ? 'හරි' : 'Done'}
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Scrollable form body */}
          <form
            id="tz-shop-request-form"
            onSubmit={handleSubmit}
            className="p-5 space-y-3.5 overflow-y-auto flex-1"
          >
            {error && (
              <div
                role="alert"
                className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                  isDark
                    ? 'bg-red-500/12 border-red-400/30 text-red-200'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {error}
              </div>
            )}

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className={`block text-[11px] font-semibold mb-1 ${labelClass}`}>
                  {si ? 'ඔබේ නම *' : 'Your Full Name *'}
                </label>
                <div className="relative">
                  <User className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${iconClass}`} />
                  <input
                    type="text"
                    required
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="Kamal Perera"
                    className={`w-full h-11 pl-9 pr-3 rounded-xl border text-sm focus:outline-none focus:ring-2 ${inputClass}`}
                  />
                </div>
              </div>

              <div>
                <label className={`block text-[11px] font-semibold mb-1 ${labelClass}`}>
                  {si ? 'දුරකථන / WhatsApp *' : 'Phone / WhatsApp *'}
                </label>
                <div className="relative">
                  <Phone className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${iconClass}`} />
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+94 77 123 4567"
                    className={`w-full h-11 pl-9 pr-3 rounded-xl border text-sm focus:outline-none focus:ring-2 ${inputClass}`}
                  />
                </div>
              </div>
            </div>

            <div>
              <label className={`block text-[11px] font-semibold mb-1 ${labelClass}`}>
                {si ? 'ඊමේල් ලිපිනය *' : 'Email Address *'}
              </label>
              <div className="relative">
                <Mail className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${iconClass}`} />
                <input
                  type="email"
                  required
                  value={ownerEmail}
                  onChange={(e) => setOwnerEmail(e.target.value)}
                  placeholder="owner@mycafe.lk"
                  className={`w-full h-11 pl-9 pr-3 rounded-xl border text-sm focus:outline-none focus:ring-2 ${inputClass}`}
                />
              </div>
            </div>

            <div>
              <label className={`block text-[11px] font-semibold mb-1 ${labelClass}`}>
                {si ? 'කඩයේ / හෝටලයේ නම *' : 'Shop / Hotel Name *'}
              </label>
              <div className="relative">
                <Store className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${iconClass}`} />
                <input
                  type="text"
                  required
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  placeholder="Galle Fort Espresso"
                  className={`w-full h-11 pl-9 pr-3 rounded-xl border text-sm focus:outline-none focus:ring-2 ${inputClass}`}
                />
              </div>
            </div>

            <div>
              <span className={`block text-[11px] font-semibold mb-1.5 ${labelClass}`}>
                {si ? 'සේවා වර්ගය' : 'Service Setup'}
              </span>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'tables' as const, label: si ? 'මේස' : 'Tables' },
                  { id: 'rooms' as const, label: si ? 'කාමර' : 'Rooms' },
                  { id: 'tables_rooms' as const, label: si ? 'දෙකම' : 'Both' },
                ].map((opt) => {
                  const active = serviceMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setServiceMode(opt.id)}
                      className={`h-10 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                        active
                          ? 'bg-indigo-600 border-indigo-400 text-white'
                          : isDark
                            ? 'bg-[#050508] border-white/12 text-zinc-300 hover:border-white/25'
                            : 'bg-[#f5f5fa] border-black/10 text-zinc-700 hover:border-black/25'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className={`grid gap-3 ${serviceMode === 'tables_rooms' ? 'sm:grid-cols-2' : 'grid-cols-1'}`}>
              {(serviceMode === 'tables' || serviceMode === 'tables_rooms') && (
                <div>
                  <label className={`block text-[11px] font-semibold mb-1 ${labelClass}`}>
                    {si ? 'කෑම මේස ගණන (විකල්ප)' : 'Dining Tables (approx.)'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    inputMode="numeric"
                    value={diningTableCount}
                    onChange={(e) => setDiningTableCount(e.target.value)}
                    placeholder="e.g. 12"
                    className={`w-full h-11 px-3 rounded-xl border text-sm focus:outline-none focus:ring-2 ${inputClass}`}
                  />
                </div>
              )}
              {(serviceMode === 'rooms' || serviceMode === 'tables_rooms') && (
                <div>
                  <label className={`block text-[11px] font-semibold mb-1 ${labelClass}`}>
                    {si ? 'හෝටල් කාමර ගණන (විකල්ප)' : 'Hotel Rooms (approx.)'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    inputMode="numeric"
                    value={hotelRoomCount}
                    onChange={(e) => setHotelRoomCount(e.target.value)}
                    placeholder="e.g. 8"
                    className={`w-full h-11 px-3 rounded-xl border text-sm focus:outline-none focus:ring-2 ${inputClass}`}
                  />
                </div>
              )}
            </div>

            <div>
              <label className={`block text-[11px] font-semibold mb-1 ${labelClass}`}>
                {si ? 'නගරය / ලිපිනය' : 'City / Address'}
              </label>
              <div className="relative">
                <MapPin className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${iconClass}`} />
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="No. 24, Galle Road, Colombo 03"
                  className={`w-full h-11 pl-9 pr-3 rounded-xl border text-sm focus:outline-none focus:ring-2 ${inputClass}`}
                />
              </div>
            </div>

            <div>
              <label className={`block text-[11px] font-semibold mb-1 ${labelClass}`}>
                {si ? 'වෙනත් විස්තර' : 'Notes (printers, branches, questions)'}
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={si ? 'කුස්සියේ ප්‍රින්ටරය හෝ විවෘත කරන දිනය...' : 'Optional details about your kitchen printer or opening date...'}
                className={`w-full px-3 py-2.5 rounded-xl border text-sm focus:outline-none focus:ring-2 resize-none ${inputClass}`}
              />
            </div>
          </form>

          {/* Sticky Footer Submit Bar (always visible on mobile) */}
          <div
            className={`px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t shrink-0 ${
              isDark
                ? 'bg-[#0b0d14] border-white/[0.08]'
                : 'bg-white border-black/[0.08]'
            }`}
          >
            <button
              type="submit"
              form="tz-shop-request-form"
              disabled={busy}
              className="w-full h-11 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer ios-press"
            >
              {busy
                ? si ? 'යවමින් පවතී...' : 'Sending Request...'
                : si ? 'කඩය ඉල්ලන්න' : 'Send Shop Request'}
            </button>
            <p className={`text-[11px] text-center mt-2 ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>
              {si ? 'දැන් ගෙවීම් අවශ්‍ය නැත. සක්‍රීය කිරීමට පෙර අපි තහවුරු කරන්නෙමු.' : 'No payment required now. Our team verifies your venue before activation.'}
            </p>
          </div>
        </>
      )}
    </IosSheet>
  );
}
