import { useEffect, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { Lock, X } from 'lucide-react';
import type { UserRole } from '../shared/types';
import { ApiError } from '../utils/api';
import { PasswordInput } from './ui/PasswordInput';

interface InPlaceAuthModalProps {
  open: boolean;
  defaultEmail: string;
  requiredRole?: UserRole;
  sessionExpired?: boolean;
  onAuthenticate: (email: string, password: string) => Promise<void>;
  onClose: () => void;
}

const PILOT_OWNER_ACCOUNTS = [
  {
    label: 'Ceylon Roast Owner',
    email: 'owner@ceylonroast.lk',
    pass: 'demo-owner',
  },
  {
    label: 'Kandy Spice Owner',
    email: 'owner@kandyspice.lk',
    pass: 'demo-kandy',
  },
];

export function InPlaceAuthModal({
  open,
  defaultEmail,
  requiredRole,
  sessionExpired = false,
  onAuthenticate,
  onClose,
}: InPlaceAuthModalProps) {
  const [email, setEmail] = useState(defaultEmail);
  const [password, setPassword] = useState('');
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

  useEffect(() => {
    if (!open) return;
    setEmail(defaultEmail);
    setPassword('');
    setError(null);
  }, [open, defaultEmail]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, submitting, onClose]);

  if (!open) return null;

  const submitCredentials = async (targetEmail: string, targetPassword: string) => {
    if (isLockedOut) return;
    setError(null);
    setSubmitting(true);
    try {
      await onAuthenticate(targetEmail.trim(), targetPassword);
      setFailedCount(0);
      setLockedUntil(null);
      onClose();
    } catch (err) {
      const nextFailed = failedCount + 1;
      setFailedCount(nextFailed);
      if ((err instanceof ApiError && err.status === 429) || nextFailed >= 10) {
        setLockedUntil(Date.now() + 15 * 60 * 1000);
      }
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await submitCredentials(email, password);
  };

  return (
    <motion.div
      role="dialog"
      aria-modal="true"
      aria-labelledby="inplace-auth-title"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.18 }}
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex items-center justify-center p-4 no-print"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 400, damping: 32 }}
        className="bg-white rounded-[24px] max-w-md w-full p-6 ios-shadow-float"
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 shrink-0">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="inplace-auth-title"
                className="text-base font-bold text-slate-950"
              >
                {sessionExpired ? 'Session Expired — Sign In' : 'Authenticate Session'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Refresh credentials in place without leaving or clearing your open edits.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close auth popup"
            disabled={submitting}
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 px-3.5 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label
              htmlFor="inplace-auth-email"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Work Email
            </label>
            <input
              id="inplace-auth-email"
              type="email"
              required
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="owner@ceylonroast.lk"
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label
              htmlFor="inplace-auth-password"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Password
            </label>
            <PasswordInput
              id="inplace-auth-password"
              required
              disabled={isLockedOut}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={isLockedOut ? 'Locked after too many failed attempts' : 'Enter password'}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm text-slate-900 disabled:bg-slate-100 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="pt-1 flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="h-9 px-3.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || isLockedOut}
              className="h-9 px-4 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isLockedOut
                ? `Locked (${Math.max(1, Math.ceil(((lockedUntil ?? Date.now()) - Date.now()) / 60000))}m)`
                : submitting
                  ? 'Verifying...'
                  : 'Sign In & Keep Edits'}
            </button>
          </div>
        </form>

        {(!requiredRole || requiredRole === 'restaurant_owner') && (
          <div className="mt-5 pt-4 border-t border-slate-200">
            <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-2">
              Pilot Owner Quick Re-Auth
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PILOT_OWNER_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword(acc.pass);
                    void submitCredentials(acc.email, acc.pass);
                  }}
                  className="text-left px-3 py-2 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <div className="text-xs font-semibold text-slate-900">
                    {acc.label}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 truncate">
                    {acc.email}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}
