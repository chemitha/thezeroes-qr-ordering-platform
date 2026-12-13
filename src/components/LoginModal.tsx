import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, Lock } from 'lucide-react';
import { ApiError } from '../utils/api';
import { PasswordInput } from './ui/PasswordInput';

interface LoginModalProps {
  onLogin: (email: string, password: string) => Promise<void>;
  onBack: () => void;
}

const DEMO_ACCOUNTS = [
  {
    label: 'Ceylon Roast Owner',
    role: 'Property Admin',
    email: 'owner@ceylonroast.lk',
    pass: 'demo-owner',
  },
  {
    label: 'Ceylon Roast Kitchen',
    role: 'All Stations KDS',
    email: 'kitchen@ceylonroast.lk',
    pass: 'demo-kitchen',
  },
  {
    label: 'Room Service Chef',
    role: 'Rooms Only KDS',
    email: 'room.chef@ceylonroast.lk',
    pass: 'demo-kitchen',
  },
  {
    label: 'Ceylon Roast Waiter',
    role: 'All Channels Runner',
    email: 'waiter@ceylonroast.lk',
    pass: 'demo-waiter',
  },
  {
    label: 'Hotel Room Runner',
    role: 'Rooms Only Runner',
    email: 'room.runner@ceylonroast.lk',
    pass: 'demo-waiter',
  },
  {
    label: 'Kandy Spice Owner',
    role: 'Tenant 2 Admin',
    email: 'owner@kandyspice.lk',
    pass: 'demo-kandy',
  },
  {
    label: 'TheZeroes Super Admin',
    role: 'Platform Owner',
    email: 'admin@thezeroes.lk',
    pass: 'demo-super',
  },
];

export function LoginModal({ onLogin, onBack }: LoginModalProps) {
  const [email, setEmail] = useState('owner@ceylonroast.lk');
  const [password, setPassword] = useState('demo-owner');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedCount, setFailedCount] = useState(0);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [, setTick] = useState(0);

  const isLockedOut = Boolean(lockedUntil && lockedUntil > Date.now());

  useEffect(() => {
    if (!lockedUntil) return;
    const id = window.setInterval(() => {
      if (Date.now() >= lockedUntil) {
        setLockedUntil(null);
        setFailedCount(0);
        setError(null);
      } else {
        setTick((t) => t + 1);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [lockedUntil]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isLockedOut) return;
    setError(null);
    setSubmitting(true);
    try {
      await onLogin(email, password);
      setFailedCount(0);
      setLockedUntil(null);
    } catch (err) {
      const nextFailed = failedCount + 1;
      setFailedCount(nextFailed);
      if ((err instanceof ApiError && err.status === 429) || nextFailed >= 10) {
        setLockedUntil(Date.now() + 15 * 60 * 1000);
      }
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemoPick = async (demoEmail: string, demoPass: string) => {
    setEmail(demoEmail);
    setPassword(demoPass);
    setError(null);
    setSubmitting(true);
    try {
      await onLogin(demoEmail, demoPass);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F2F2F7] flex flex-col justify-center px-5 sm:px-6 py-12">
      <div className="max-w-4xl w-full mx-auto">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 h-9 px-3.5 rounded-full bg-white ios-shadow-card text-xs font-semibold text-black hover:bg-white/80 mb-6 cursor-pointer ios-press"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Portal
        </button>

        <div className="bg-white rounded-[24px] ios-shadow-card overflow-hidden grid md:grid-cols-12">
          <div className="md:col-span-7 p-8">
            <div className="flex items-center gap-2 mb-2">
              <div className="w-7 h-7 rounded-full bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center">
                <Lock className="w-3.5 h-3.5" />
              </div>
              <span className="text-xs font-semibold text-[#007AFF]">
                Role-Based Staff Sign In
              </span>
            </div>
            <h1 className="text-[28px] font-bold text-black tracking-[-0.025em] leading-[1.15] mb-2">
              Sign in to TheZeroes
            </h1>
            <p className="text-[14px] text-[#3C3C43]/75 mb-6">
              Access your isolated restaurant dashboard, kitchen tablet, waiter screen, or platform super admin console.
            </p>

            {error && (
              <div
                role="alert"
                className="mb-5 px-4 py-3 rounded-[14px] bg-[#FF3B30]/10 border border-[#FF3B30]/25 text-sm text-[#FF3B30] font-medium"
              >
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="login-email"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Work Email
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  placeholder="owner@ceylonroast.lk"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Password
                </label>
                <PasswordInput
                  id="login-password"
                  required
                  disabled={isLockedOut}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 disabled:bg-slate-100 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-600"
                  placeholder={isLockedOut ? 'Locked after too many failed attempts' : 'Enter password'}
                />
              </div>

              <button
                type="submit"
                disabled={submitting || isLockedOut}
                className="w-full h-11 px-4 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {isLockedOut
                  ? `Locked (${Math.max(1, Math.ceil(((lockedUntil ?? Date.now()) - Date.now()) / 60000))}m left)`
                  : submitting
                    ? 'Verifying Credentials...'
                    : 'Sign In'}
              </button>
            </form>
          </div>

          <div className="md:col-span-5 bg-slate-950 text-white p-8 flex flex-col justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-200 mb-1">
                Quick Demo Accounts
              </h2>
              <p className="text-xs text-slate-400 mb-5">
                Authenticate via server scrypt verification as any pilot role.
              </p>

              <div className="space-y-2.5">
                {DEMO_ACCOUNTS.map((acc) => (
                  <button
                    key={acc.email}
                    type="button"
                    disabled={submitting}
                    onClick={() => handleDemoPick(acc.email, acc.pass)}
                    className="w-full text-left px-3.5 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white">
                        {acc.label}
                      </span>
                      <span className="text-[11px] text-blue-400 font-medium">
                        {acc.role}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                      {acc.email}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <p className="text-[11px] text-slate-500 mt-6">
              Sessions are verified server-side and scoped strictly to each tenant.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
