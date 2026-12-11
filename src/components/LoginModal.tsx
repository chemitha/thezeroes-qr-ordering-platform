import { useState, type FormEvent } from 'react';
import { ArrowLeft, Lock } from 'lucide-react';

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

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onLogin(email, password);
    } catch (err) {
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
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center px-6 py-12">
      <div className="max-w-4xl w-full mx-auto">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-950 mb-6 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Portal
        </button>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden grid md:grid-cols-12">
          <div className="md:col-span-7 p-8">
            <div className="flex items-center gap-2.5 mb-2">
              <Lock className="w-4 h-4 text-blue-600" />
              <span className="text-xs font-semibold text-blue-600">
                Role-Based Staff Sign In
              </span>
            </div>
            <h1 className="text-2xl font-bold text-slate-950 tracking-tight mb-2">
              Sign in to TheZeroes
            </h1>
            <p className="text-sm text-slate-600 mb-6">
              Access your isolated restaurant dashboard, kitchen tablet, waiter screen, or platform super admin console.
            </p>

            {error && (
              <div
                role="alert"
                className="mb-5 px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700"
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
                <input
                  id="login-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  placeholder="Enter password"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 px-4 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
              >
                {submitting ? 'Verifying Credentials...' : 'Sign In'}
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
