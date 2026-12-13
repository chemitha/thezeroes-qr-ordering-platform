import { useState, type FormEvent } from 'react';
import { ArrowLeft, CheckCircle2, Download, FileText, ShieldCheck } from 'lucide-react';
import type { AuthSession, PlatformConfig, PrivacyRequestType } from '../shared/types';
import { apiRequest } from '../utils/api';

export type LegalPageSlug = 'privacy' | 'terms' | 'cookies' | 'refunds' | 'data-request';

interface LegalPagesProps {
  page: LegalPageSlug;
  business: Omit<PlatformConfig, 'demoMode' | 'demoEndedAt'>;
  session: AuthSession | null;
  onNavigate: (path: string) => void;
}

export function LegalPages({ page, business: rawBusiness, session, onNavigate }: LegalPagesProps) {
  const business = {
    businessName: rawBusiness?.businessName || 'TheZeroes Hospitality Systems',
    registrationNo: rawBusiness?.registrationNo || '',
    businessAddress: rawBusiness?.businessAddress || 'Colombo, Sri Lanka',
    supportEmail: rawBusiness?.supportEmail || 'support@thezeroes.lk',
    supportPhone: rawBusiness?.supportPhone || '',
    dpoContact: rawBusiness?.dpoContact || rawBusiness?.supportEmail || 'privacy@thezeroes.lk',
  };
  const [reqType, setReqType] = useState<PrivacyRequestType>('export');
  const [reqName, setReqName] = useState(session?.user.name ?? '');
  const [reqEmail, setReqEmail] = useState(session?.user.email ?? '');
  const [reqDetails, setReqDetails] = useState('');
  const [reqConsent, setReqConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitMsg, setSubmitMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [exporting, setExporting] = useState(false);

  const handleSubmitRequest = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setSubmitMsg(null);
    try {
      await apiRequest('/api/public/privacy-request', {
        method: 'POST',
        body: {
          type: reqType,
          requesterName: reqName,
          requesterEmail: reqEmail,
          details: reqDetails,
          consent: reqConsent,
        },
      });
      setSubmitMsg({
        ok: true,
        text: `Your ${reqType} request has been logged. We will respond via ${business.supportEmail}.`,
      });
      setReqDetails('');
    } catch (err) {
      setSubmitMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to submit request.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadMyData = async () => {
    if (!session?.token) return;
    setExporting(true);
    try {
      const payload = await apiRequest<Record<string, unknown>>('/api/auth/export-my-data', {
        token: session.token,
      });
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `thezeroes-my-data-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setSubmitMsg({ ok: false, text: 'Could not export account data right now.' });
    } finally {
      setExporting(false);
    }
  };

  const tabs: Array<{ id: LegalPageSlug; label: string }> = [
    { id: 'privacy', label: 'Privacy Policy' },
    { id: 'terms', label: 'Terms of Service' },
    { id: 'cookies', label: 'Cookie Policy' },
    { id: 'refunds', label: 'Pricing & Refunds' },
    { id: 'data-request', label: 'Data & Grievance Request' },
  ];

  return (
    <div className="min-h-screen bg-[#F2F2F7] text-black flex flex-col">
      <header className="sticky top-0 z-30 bg-white/85 backdrop-blur-xl border-b border-black/8 px-4 sm:px-6 h-16 flex items-center justify-between gap-4 ios-chrome">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => (window.history.length > 1 ? window.history.back() : onNavigate('/'))}
            aria-label="Go back"
            className="w-9 h-9 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] flex items-center justify-center text-black cursor-pointer ios-press shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-full bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h1 className="text-sm font-bold text-black truncate">{business.businessName}</h1>
              <p className="text-[11px] text-[#3C3C43]/70 truncate">
                Legal, Privacy &amp; Sri Lanka Compliance (2027)
              </p>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="h-9 px-3.5 rounded-full bg-[#F2F2F7] hover:bg-[#E5E5EA] text-xs font-semibold text-black cursor-pointer ios-press shrink-0"
        >
          Home
        </button>
      </header>

      <main className="max-w-4xl mx-auto w-full p-4 sm:p-6 space-y-6 flex-1">
        <nav aria-label="Legal sections" className="flex flex-wrap gap-2">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onNavigate(`/${t.id}`)}
              className={`h-8 px-3.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ios-press ${
                page === t.id
                  ? 'bg-black text-white'
                  : 'bg-white text-[#3C3C43] border border-black/8 hover:bg-black/5'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>

        <article className="bg-white border border-black/8 rounded-[22px] p-6 sm:p-8 space-y-5 text-sm leading-relaxed text-[#3C3C43]">
          {page === 'privacy' && (
            <>
              <div className="space-y-1">
                <h2 className="text-xl font-bold text-black flex items-center gap-2">
                  <FileText className="w-5 h-5 text-[#007AFF]" />
                  Privacy Policy (Sri Lanka PDPA Aligned)
                </h2>
                <p className="text-xs text-[#3C3C43]/70">
                  Aligned with Sri Lanka Personal Data Protection Act No. 9 of 2022, Amendment Act No. 22 of 2025, and Gazette No. 2498/16 (effective Jan 1, 2027).
                </p>
              </div>
              <section className="space-y-2">
                <h3 className="text-sm font-bold text-black">1. Data Controller &amp; Business Details</h3>
                <p>
                  <strong>{business.businessName}</strong> ({business.businessAddress})
                  {business.registrationNo ? ` · Reg: ${business.registrationNo}` : ''}.
                  Contact: <span className="font-mono">{business.supportEmail}</span>
                  {business.supportPhone ? ` · ${business.supportPhone}` : ''} · Data Protection contact:{' '}
                  <span className="font-mono">{business.dpoContact || business.supportEmail}</span>.
                </p>
              </section>
              <section className="space-y-2">
                <h3 className="text-sm font-bold text-black">2. Data Minimization &amp; What We Collect</h3>
                <ul className="list-disc pl-5 space-y-1">
                  <li><strong>Guests:</strong> Guests do not create accounts. We only process your table/room order items, optional feedback/suggestions you submit, and temporary device/session identifiers needed to prevent QR abuse.</li>
                  <li><strong>Venue Staff &amp; Admins:</strong> Name, work email, role/channel scope, scrypt-hashed password (never stored in plain text), and verification timestamps.</li>
                </ul>
              </section>
              <section className="space-y-2">
                <h3 className="text-sm font-bold text-black">3. Lawful Basis &amp; Third-Party Processors</h3>
                <p>
                  We process personal data solely for fulfilling venue orders, staff authentication, and operational security. Our audited sub-processors are: <strong>Neon</strong> (PostgreSQL database), <strong>Resend</strong> (transactional verification &amp; password reset emails), <strong>Google Identity Services</strong> (optional staff sign-in), and <strong>Google Gemini</strong> (in-app menu assistant, without selling guest profiles).
                </p>
              </section>
              <section className="space-y-2">
                <h3 className="text-sm font-bold text-black">4. Minors &amp; Your Rights</h3>
                <p>
                  This platform is intended for users aged 16+ (or under parent/guardian supervision). You may request access, export, correction, or deletion of your data anytime via{' '}
                  <button type="button" onClick={() => onNavigate('/data-request')} className="text-[#007AFF] font-semibold underline cursor-pointer">
                    Data &amp; Grievance Request
                  </button>.
                </p>
              </section>
            </>
          )}

          {page === 'terms' && (
            <>
              <div className="space-y-1">
                <h2 className="text-xl font-bold text-black">Terms of Service</h2>
                <p className="text-xs text-[#3C3C43]/70">
                  Governed by the laws of the Democratic Socialist Republic of Sri Lanka, including the Electronic Transactions Act No. 19 of 2006 (as amended in 2017).
                </p>
              </div>
              <section className="space-y-2">
                <h3 className="text-sm font-bold text-black">1. Electronic Contracts &amp; Order Attribution</h3>
                <p>
                  By placing an order via a verified table or room QR session or signing into a staff workspace, you enter an electronic record recognized under Sri Lanka&apos;s Electronic Transactions Act. Orders submitted from a verified table/room code are attributed to that active session.
                </p>
              </section>
              <section className="space-y-2">
                <h3 className="text-sm font-bold text-black">2. Tenant &amp; Staff Responsibilities</h3>
                <p>
                  Participating hotels and restaurants are responsible for menu accuracy, LKR pricing, allergen disclosures, food preparation, and staff account hygiene. Staff credentials must not be shared across unauthorized users.
                </p>
              </section>
              <section className="space-y-2">
                <h3 className="text-sm font-bold text-black">3. Service Availability</h3>
                <p>
                  {business.businessName} provides the QR ordering and KDS/Waiter software platform on an &ldquo;as-available&rdquo; basis and reserves the right to suspend compromised or unauthorized accounts.
                </p>
              </section>
            </>
          )}

          {page === 'cookies' && (
            <>
              <div className="space-y-1">
                <h2 className="text-xl font-bold text-black">Cookie &amp; Local Storage Policy</h2>
                <p className="text-xs text-[#3C3C43]/70">
                  We do not use third-party advertising cookies or cross-site tracking pixels.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-black/10 text-[#3C3C43]/70">
                      <th className="py-2 pr-4 font-semibold">Storage Key</th>
                      <th className="py-2 pr-4 font-semibold">Purpose</th>
                      <th className="py-2 font-semibold">Category</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/6">
                    <tr>
                      <td className="py-2.5 pr-4 font-mono">tz_theme_*</td>
                      <td className="py-2.5 pr-4">Remembers light/dark theme per workspace container</td>
                      <td className="py-2.5">Strictly Necessary</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 pr-4 font-mono">tz_guest_device_* / cart</td>
                      <td className="py-2.5 pr-4">Maintains active table PIN verification &amp; cart items</td>
                      <td className="py-2.5">Strictly Necessary</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 pr-4 font-mono">tz_session</td>
                      <td className="py-2.5 pr-4">Keeps authenticated staff/admin JWT session</td>
                      <td className="py-2.5">Strictly Necessary</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 pr-4 font-mono">tz_cookie_notice_ack</td>
                      <td className="py-2.5 pr-4">Remembers that you dismissed the storage notice</td>
                      <td className="py-2.5">Functional</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </>
          )}

          {page === 'refunds' && (
            <>
              <div className="space-y-1">
                <h2 className="text-xl font-bold text-black">Pricing, Trials &amp; Refund Policy</h2>
                <p className="text-xs text-[#3C3C43]/70">
                  Aligned with Sri Lanka Consumer Affairs Authority (CAA) E-Commerce Regulations (Gazette No. 2332/15).
                </p>
              </div>
              <section className="space-y-2">
                <h3 className="text-sm font-bold text-black">1. Transparent Pricing &amp; No Hidden Fees</h3>
                <p>
                  All menu prices displayed to guests are in Sri Lankan Rupees (LKR) as configured by the venue. An itemized order summary and total are shown before confirmation. TheZeroes charges <strong>zero hidden platform fees</strong> to guests.
                </p>
              </section>
              <section className="space-y-2">
                <h3 className="text-sm font-bold text-black">2. Guest Order Cancellations &amp; Refunds</h3>
                <p>
                  Guest bills are settled directly at the venue counter or added to the hotel room folio. Orders not yet prepared can be cancelled by venue staff with a recorded reason. Any billing disputes or refunds are handled directly by the serving venue, or escalated through{' '}
                  <button type="button" onClick={() => onNavigate('/data-request')} className="text-[#007AFF] font-semibold underline cursor-pointer">
                    our Grievance form
                  </button>.
                </p>
              </section>
              <section className="space-y-2">
                <h3 className="text-sm font-bold text-black">3. Venue SaaS Trials</h3>
                <p>
                  New properties receive a clearly stated free trial period (default 14 days). No automatic online card charges occur without explicit billing agreement.
                </p>
              </section>
            </>
          )}

          {page === 'data-request' && (
            <>
              <div className="space-y-1">
                <h2 className="text-xl font-bold text-black">Data Delivery, Release &amp; Grievance Request</h2>
                <p className="text-xs text-[#3C3C43]/70">
                  Exercise your rights under Sri Lanka&apos;s PDPA (access/export, correction, deletion) or submit a CAA consumer grievance.
                </p>
              </div>

              {session && (
                <div className="rounded-2xl bg-[#F2F2F7] border border-black/8 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-black">Signed in as {session.user.email}</div>
                    <div className="text-[11px] text-[#3C3C43]/75">
                      Download an immediate JSON copy of your account profile and property association.
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={handleDownloadMyData}
                    className="h-9 px-4 rounded-full bg-black text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ios-press shrink-0 disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {exporting ? 'Exporting...' : 'Download My Data (JSON)'}
                  </button>
                </div>
              )}

              <form onSubmit={handleSubmitRequest} className="space-y-3 pt-2">
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-black mb-1">Request Type</label>
                    <select
                      value={reqType}
                      onChange={(e) => setReqType(e.target.value as PrivacyRequestType)}
                      className="w-full h-10 px-3 rounded-xl bg-[#F2F2F7] border border-black/8 text-sm text-black"
                    >
                      <option value="export">Data Delivery / Access Export</option>
                      <option value="delete">Data Release / Account Deletion</option>
                      <option value="correction">Data Correction</option>
                      <option value="grievance">Consumer / Order Grievance</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-black mb-1">Your Name</label>
                    <input
                      type="text"
                      required
                      value={reqName}
                      onChange={(e) => setReqName(e.target.value)}
                      placeholder="Full name"
                      className="w-full h-10 px-3 rounded-xl bg-[#F2F2F7] border border-black/8 text-sm text-black"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-black mb-1">Email Address</label>
                  <input
                    type="email"
                    required
                    value={reqEmail}
                    onChange={(e) => setReqEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="w-full h-10 px-3 rounded-xl bg-[#F2F2F7] border border-black/8 text-sm text-black"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-black mb-1">Details</label>
                  <textarea
                    required
                    rows={3}
                    value={reqDetails}
                    onChange={(e) => setReqDetails(e.target.value)}
                    placeholder="Describe the data you want exported/deleted or the order/service issue..."
                    className="w-full p-3 rounded-xl bg-[#F2F2F7] border border-black/8 text-sm text-black"
                  />
                </div>
                <label className="flex items-start gap-2 text-xs text-[#3C3C43] cursor-pointer">
                  <input
                    type="checkbox"
                    required
                    checked={reqConsent}
                    onChange={(e) => setReqConsent(e.target.checked)}
                    className="mt-0.5 rounded"
                  />
                  <span>
                    I confirm this request is accurate and consent to {business.businessName} processing it to respond to my privacy or consumer inquiry.
                  </span>
                </label>
                {submitMsg && (
                  <p className={`text-xs rounded-xl px-3.5 py-2.5 flex items-center gap-2 ${submitMsg.ok ? 'bg-[#34C759]/12 text-[#15803D]' : 'bg-[#FF3B30]/12 text-[#FF3B30]'}`}>
                    {submitMsg.ok && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                    {submitMsg.text}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-10 px-5 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-xs font-semibold cursor-pointer ios-press disabled:opacity-50"
                >
                  {submitting ? 'Submitting...' : 'Submit Request'}
                </button>
              </form>
            </>
          )}
        </article>
      </main>
    </div>
  );
}
