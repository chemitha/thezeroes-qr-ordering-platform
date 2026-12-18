import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeft, CheckCircle2, Lock, Mail } from 'lucide-react';
import { ApiError, apiRequest } from '../utils/api';
import { isNativeAppShell } from '../utils/appShell';
import type { AuthSession } from '../shared/types';
import { PasswordInput } from './ui/PasswordInput';
import { WebAuthnPasskeyPrompt } from './ui/WebAuthnPasskeyPrompt';

interface LoginModalProps {
  onLogin: (email: string, password: string, unlockToken?: string, passkey?: string) => Promise<void>;
  onGoogleSuccess?: (session: AuthSession) => void;
  onBack: () => void;
  onNavigate?: (path: string) => void;
  currentSession?: AuthSession | null;
  onSignOut?: () => void;
  demoMode?: boolean;
  requirePasskey?: boolean;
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
    label: 'Ceylon Roast Cashier',
    role: 'Counter POS & Drawer',
    email: 'cashier@ceylonroast.lk',
    pass: 'demo-cashier',
  },
  {
    label: 'Kandy Spice Owner',
    role: 'Tenant 2 Admin',
    email: 'owner@kandyspice.lk',
    pass: 'demo-kandy',
  },
];

export function LoginModal({
  onLogin,
  onGoogleSuccess,
  onBack,
  onNavigate,
  currentSession,
  onSignOut,
  demoMode = true,
  requirePasskey = false,
}: LoginModalProps) {
  const unlockTokenParam =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('unlockToken')?.trim() || ''
      : '';
  const [email, setEmail] = useState(
    unlockTokenParam || requirePasskey ? '' : demoMode ? 'owner@ceylonroast.lk' : '',
  );
  const [password, setPassword] = useState(
    unlockTokenParam || requirePasskey ? '' : demoMode ? 'demo-owner' : '',
  );
  const [passkey, setPasskey] = useState('');
  const [honeypotWebsite, setHoneypotWebsite] = useState('');
  const [passkeyPromptActive, setPasskeyPromptActive] = useState(requirePasskey);
  const [hasWebauthnPasskey, setHasWebauthnPasskey] = useState(false);
  const [showRecoveryPasskey, setShowRecoveryPasskey] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const [resendUnlockBusy, setResendUnlockBusy] = useState(false);
  const [resendCooldownUntil, setResendCooldownUntil] = useState<number | null>(null);
  const [resendNotice, setResendNotice] = useState<string | null>(null);
  const [unlockStatus, setUnlockStatus] = useState<'none' | 'checking' | 'valid' | 'invalid'>(
    unlockTokenParam ? 'checking' : 'none',
  );
  const [unlockRestaurantName, setUnlockRestaurantName] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failedCount, setFailedCount] = useState(0);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const [, setTick] = useState(0);
  const [forgotMode, setForgotMode] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSending, setForgotSending] = useState(false);
  const [forgotNotice, setForgotNotice] = useState<string | null>(null);
  const googleBtnRef = useRef<HTMLDivElement | null>(null);
  const googleClientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() || '';

  useEffect(() => {
    if (!unlockTokenParam) return;
    let active = true;
    apiRequest<{ ok: boolean; email: string; restaurantName?: string | null }>(
      `/api/auth/unlock-info?token=${encodeURIComponent(unlockTokenParam)}`,
    )
      .then((res) => {
        if (!active) return;
        setEmail(res.email);
        setPassword('');
        setUnlockRestaurantName(res.restaurantName ?? null);
        setUnlockStatus('valid');
      })
      .catch(() => {
        if (!active) return;
        setUnlockStatus('invalid');
      });
    return () => {
      active = false;
    };
  }, [unlockTokenParam]);

  useEffect(() => {
    if (!googleClientId || !onGoogleSuccess || forgotMode || unlockTokenParam) return;
    let cancelled = false;
    const initGsi = () => {
      const g = (window as unknown as {
        google?: {
          accounts?: {
            id?: {
              initialize: (cfg: {
                client_id: string;
                callback: (resp: { credential?: string }) => void;
              }) => void;
              renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
            };
          };
        };
      }).google;
      if (cancelled || !g?.accounts?.id || !googleBtnRef.current) return false;
      g.accounts.id.initialize({
        client_id: googleClientId,
        callback: async (resp) => {
          if (!resp.credential) return;
          setError(null);
          setSubmitting(true);
          try {
            const session = await apiRequest<AuthSession>('/api/auth/google', {
              method: 'POST',
              body: { credential: resp.credential },
            });
            onGoogleSuccess(session);
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Google sign-in failed.');
          } finally {
            setSubmitting(false);
          }
        },
      });
      const renderGsiButton = () => {
        if (!googleBtnRef.current || !g?.accounts?.id) return;
        const isDark = document.documentElement.classList.contains('dark');
        const targetWidth = Math.min(
          400,
          Math.max(240, Math.floor(googleBtnRef.current.clientWidth || 340)),
        );
        googleBtnRef.current.innerHTML = '';
        g.accounts.id.renderButton(googleBtnRef.current, {
          theme: isDark ? 'filled_black' : 'outline',
          shape: 'pill',
          size: 'large',
          width: targetWidth,
          text: 'continue_with',
          logo_alignment: 'left',
        });
      };

      renderGsiButton();
      const observer = new MutationObserver(renderGsiButton);
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class'],
      });
      return true;
    };

    if (!initGsi()) {
      const existingScript = document.getElementById('google-gsi-script') as HTMLScriptElement | null;
      if (existingScript) {
        existingScript.addEventListener('load', initGsi, { once: true });
      } else {
        const script = document.createElement('script');
        script.id = 'google-gsi-script';
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        script.onload = () => {
          initGsi();
        };
        document.head.appendChild(script);
      }
      const pollId = window.setInterval(() => {
        if (initGsi()) window.clearInterval(pollId);
      }, 250);
      return () => {
        cancelled = true;
        window.clearInterval(pollId);
      };
    }
    return () => {
      cancelled = true;
    };
  }, [googleClientId, onGoogleSuccess, forgotMode, unlockTokenParam]);

  const handleForgotSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setForgotNotice(null);
    setForgotSending(true);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: { email: forgotEmail.trim() || email.trim() },
      });
      setForgotNotice(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send password reset email.');
    } finally {
      setForgotSending(false);
    }
  };

  const isLockedOut = Boolean(lockedUntil && lockedUntil > Date.now());

  useEffect(() => {
    if (!lockedUntil && !resendCooldownUntil) return;
    const id = window.setInterval(() => {
      if (lockedUntil && Date.now() >= lockedUntil) {
        setLockedUntil(null);
        setFailedCount(0);
        setError(null);
      }
      if (resendCooldownUntil && Date.now() >= resendCooldownUntil) {
        setResendCooldownUntil(null);
      }
      setTick((t) => t + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [lockedUntil, resendCooldownUntil]);

  const handleResendSaUnlock = async () => {
    if (resendUnlockBusy || (resendCooldownUntil && resendCooldownUntil > Date.now())) return;
    setResendUnlockBusy(true);
    setResendNotice(null);
    setError(null);
    try {
      const res = await apiRequest<{ ok: boolean; cooldownSeconds?: number }>(
        '/api/auth/sa-resend-unlock',
        {
          method: 'POST',
          body: { email: email.trim() },
        },
      );
      const secs = res.cooldownSeconds ?? 120;
      setResendCooldownUntil(Date.now() + secs * 1000);
      setResendNotice('Unlock email resent to the developer inbox.');
    } catch (err) {
      if (err instanceof ApiError && typeof err.data?.retryAfterSeconds === 'number') {
        setResendCooldownUntil(Date.now() + err.data.retryAfterSeconds * 1000);
      }
      setError(err instanceof Error ? err.message : 'Could not resend unlock email.');
    } finally {
      setResendUnlockBusy(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isLockedOut || isBlocked) return;
    if (honeypotWebsite.trim().length > 0) {
      void apiRequest('/api/auth/login', {
        method: 'POST',
        body: { email, password, companyWebsite: honeypotWebsite },
      }).catch(() => {});
      setError('Invalid email or password.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onLogin(
        email,
        password,
        unlockTokenParam || undefined,
        passkey.trim() || undefined,
      );
      setFailedCount(0);
      setLockedUntil(null);
      setIsBlocked(false);
    } catch (err) {
      const nextFailed = failedCount + 1;
      setFailedCount(nextFailed);
      if (err instanceof ApiError) {
        if (err.data?.requiresPasskey) {
          setPasskeyPromptActive(true);
          if (typeof err.data?.hasWebauthnPasskey === 'boolean') {
            setHasWebauthnPasskey(err.data.hasWebauthnPasskey);
          }
        }
        if (err.status === 423 || err.data?.blocked) {
          setIsBlocked(true);
          setLockedUntil(null);
        } else if (err.status === 429) {
          const until =
            typeof err.data?.lockedUntil === 'number'
              ? err.data.lockedUntil
              : Date.now() + 5 * 60 * 1000;
          setLockedUntil(until);
        } else if (nextFailed >= 10) {
          setLockedUntil(Date.now() + 15 * 60 * 1000);
        }
      } else if (nextFailed >= 10) {
        setLockedUntil(Date.now() + 15 * 60 * 1000);
      }
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
      setPassword('');
      setPasskey('');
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
      setPassword('');
      setPasskey('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F2F2F7] flex flex-col justify-center px-5 sm:px-6 py-12">
      <div className="max-w-4xl w-full mx-auto">
        {!isNativeAppShell() && (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 h-9 px-3.5 rounded-full bg-white ios-shadow-card text-xs font-semibold text-black hover:bg-white/80 mb-6 cursor-pointer ios-press"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Portal
          </button>
        )}

        <div className={`bg-white rounded-[24px] ios-shadow-card overflow-hidden grid ${demoMode ? 'md:grid-cols-12' : 'max-w-lg mx-auto'}`}>
          <div className={`${demoMode ? 'md:col-span-7' : ''} p-8`}>
            <div className="flex items-center gap-2 mb-2">
              <div className="w-7 h-7 rounded-full bg-[#007AFF]/12 text-[#007AFF] flex items-center justify-center">
                <Lock className="w-3.5 h-3.5" />
              </div>
              <span className="text-xs font-semibold text-[#007AFF]">
                Role-Based Staff Sign In
              </span>
            </div>
            <h1 className="text-[28px] font-bold text-black tracking-[-0.025em] leading-[1.15] mb-2">
              {currentSession ? 'Switch Account' : 'Sign in to TheZeroes'}
            </h1>
            {currentSession && (
              <div className="mb-4 rounded-2xl bg-[#007AFF]/8 border border-[#007AFF]/20 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="min-w-0 text-xs">
                  <div className="font-semibold text-black truncate">
                    Signed in as {currentSession.user.name}
                  </div>
                  <div className="font-mono text-[11px] text-[#3C3C43]/75 truncate">
                    {currentSession.user.email}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => {
                        const role = currentSession.user.role;
                        onNavigate(
                          role === 'super_admin'
                            ? '/superadmin'
                            : role === 'restaurant_owner'
                              ? '/admin'
                              : role === 'kitchen'
                                ? '/kitchen'
                                : role === 'cashier'
                                  ? '/cashier'
                                  : '/waiter',
                        );
                      }}
                      className="h-8 px-3 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Open Workspace
                    </button>
                  )}
                  {onSignOut && (
                    <button
                      type="button"
                      onClick={onSignOut}
                      className="h-8 px-3 rounded-full bg-white border border-black/10 hover:bg-black/5 text-black text-[11px] font-semibold cursor-pointer"
                    >
                      Sign Out
                    </button>
                  )}
                </div>
              </div>
            )}
            <p className="text-[14px] text-[#3C3C43]/75 mb-6">
              Access your isolated restaurant dashboard, kitchen tablet, waiter screen, or platform super admin console.
            </p>

            {unlockStatus === 'checking' && (
              <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-slate-100 text-xs text-slate-600">
                Verifying property unlock link...
              </div>
            )}

            {unlockStatus === 'valid' && (
              <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-800">
                {unlockRestaurantName ? (
                  <>Unlocking <strong>{unlockRestaurantName}</strong>: sign in with the temporary password provided by your Super Admin to continue.</>
                ) : (
                  <>Sign in with the temporary password provided by your Super Admin to set your own password and unlock your property.</>
                )}
              </div>
            )}

            {unlockStatus === 'invalid' && (
              <div className="mb-4 p-4 rounded-xl bg-red-50 border border-red-200 space-y-2">
                <div className="text-xs font-bold text-red-700">404 · Invalid or Expired Unlock Link</div>
                <p className="text-xs text-red-600">
                  This property unlock link is invalid or has expired. Ask your Super Admin to resend the unlock email.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    window.history.replaceState({}, '', '/login');
                    setUnlockStatus('none');
                  }}
                  className="text-xs font-semibold text-red-700 underline cursor-pointer"
                >
                  Continue to standard Sign In
                </button>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="mb-5 px-4 py-3 rounded-[14px] bg-[#FF3B30]/10 border border-[#FF3B30]/25 text-sm text-[#FF3B30] font-medium"
              >
                {error}
              </div>
            )}

            <form
              onSubmit={handleSubmit}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                const target = e.target as HTMLElement | null;
                if (!target || target.tagName !== 'INPUT') return;
                const form = e.currentTarget;
                const requiredInputs = Array.from(
                  form.querySelectorAll<HTMLInputElement>('input[required]:not(:disabled)'),
                );
                const idx = requiredInputs.indexOf(target as HTMLInputElement);
                const nextEmpty =
                  requiredInputs.slice(idx + 1).find((el) => !el.value.trim()) ??
                  requiredInputs.find((el) => el !== target && !el.value.trim());
                if (nextEmpty) {
                  e.preventDefault();
                  nextEmpty.focus();
                }
              }}
              className="space-y-4"
            >
              {/* Invisible Bot Honeypot Field (humans never see or fill this) */}
              <div className="sr-only" aria-hidden="true">
                <label htmlFor="login-company-website">Company Website</label>
                <input
                  id="login-company-website"
                  name="companyWebsite"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypotWebsite}
                  onChange={(e) => setHoneypotWebsite(e.target.value)}
                />
              </div>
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
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setForgotNotice(null);
                      setForgotEmail(email);
                      setForgotMode(true);
                    }}
                    className="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <PasswordInput
                  id="login-password"
                  required
                  disabled={isLockedOut || isBlocked}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 disabled:bg-slate-100 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-600"
                  placeholder={isLockedOut ? 'Locked after too many failed attempts' : 'Enter password'}
                />
              </div>

              {(passkeyPromptActive || requirePasskey) && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="login-passkey"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Super Admin Passkey
                    </label>
                    <span className="text-[11px] text-slate-500">
                      Re-verified every 15 mins
                    </span>
                  </div>

                  {!isLockedOut && !isBlocked && email.trim() && (
                    <WebAuthnPasskeyPrompt
                      email={email}
                      label="Verify with Google / Device Passkey"
                      onVerified={(authRes) => onGoogleSuccess?.(authRes)}
                      onError={(msg) => setError(msg)}
                    />
                  )}

                  {(!hasWebauthnPasskey || showRecoveryPasskey) ? (
                    <>
                      <PasswordInput
                        id="login-passkey"
                        required={!hasWebauthnPasskey || showRecoveryPasskey}
                        disabled={isLockedOut || isBlocked}
                        value={passkey}
                        onChange={(e) => setPasskey(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 disabled:bg-slate-100 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-600"
                        placeholder="Enter recovery Super Admin passkey"
                      />
                      {hasWebauthnPasskey && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowRecoveryPasskey(false);
                            setPasskey('');
                          }}
                          className="text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                        >
                          Hide recovery passkey
                        </button>
                      )}
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowRecoveryPasskey(true)}
                      className="w-full text-center text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      Use recovery passkey instead
                    </button>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || isLockedOut || isBlocked}
                className="w-full h-11 px-4 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {isBlocked
                  ? 'Blocked · Check Developer Alert Email'
                  : isLockedOut
                    ? `Locked (${Math.max(1, Math.ceil(((lockedUntil ?? Date.now()) - Date.now()) / 60000))}m left)`
                    : submitting
                      ? 'Verifying Credentials...'
                      : 'Sign In'}
              </button>

              {isBlocked && (
                <div className="space-y-1.5 text-center">
                  <button
                    type="button"
                    disabled={
                      resendUnlockBusy ||
                      Boolean(resendCooldownUntil && resendCooldownUntil > Date.now())
                    }
                    onClick={() => void handleResendSaUnlock()}
                    className="w-full h-10 px-4 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {resendUnlockBusy
                      ? 'Sending Unlock Email...'
                      : resendCooldownUntil && resendCooldownUntil > Date.now()
                        ? `Resend Unlock Email (${Math.ceil((resendCooldownUntil - Date.now()) / 1000)}s)`
                        : 'Resend Unlock Email'}
                  </button>
                  {resendNotice && (
                    <p className="text-[11px] font-medium text-emerald-700">{resendNotice}</p>
                  )}
                </div>
              )}
            </form>

            {forgotMode && (
              <form
                onSubmit={handleForgotSubmit}
                className="mt-4 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-blue-600" />
                    Reset your password
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotMode(false);
                      setForgotNotice(null);
                    }}
                    className="text-xs text-slate-500 hover:text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
                <input
                  type="email"
                  required
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="Enter your staff or admin email"
                  className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                {forgotNotice && (
                  <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    {forgotNotice}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={forgotSending}
                  className="w-full h-9 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {forgotSending ? 'Sending Reset Link...' : 'Send Reset Link'}
                </button>
              </form>
            )}

            {!unlockTokenParam && googleClientId && (
              <div className="mt-5 pt-4 border-t border-slate-200">
                <div ref={googleBtnRef} className="w-full flex justify-center" />
              </div>
            )}

            {onNavigate && (
              <p className="mt-4 text-[11px] text-slate-500 text-center leading-relaxed">
                By signing in, you agree to our{' '}
                <button type="button" onClick={() => onNavigate('/terms')} className="text-blue-600 hover:underline cursor-pointer">
                  Terms of Service
                </button>{' '}
                and{' '}
                <button type="button" onClick={() => onNavigate('/privacy')} className="text-blue-600 hover:underline cursor-pointer">
                  Privacy Policy
                </button>.
              </p>
            )}
          </div>

          {demoMode && (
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
          )}
        </div>
      </div>
    </div>
  );
}
