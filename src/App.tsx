/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AdminSandboxPreview } from './components/AdminSandboxPreview';
import { CashierView } from './components/CashierView';
import { SecuredZReportPage } from './components/ReportPreview';
import { GuestMenuView } from './components/GuestMenuView';
import { KitchenDashboard } from './components/KitchenDashboard';
import { LoginModal } from './components/LoginModal';
import { PortalLanding } from './components/PortalLanding';
import { RestaurantAdmin } from './components/RestaurantAdmin';
import { ReservationPassView } from './components/ReservationPassView';
import { SuperAdminConsole } from './components/SuperAdminConsole';
import { TelegramQrScanner } from './components/TelegramQrScanner';
import { WaiterScreen } from './components/WaiterScreen';
import type { AuthSession, PlatformConfig, ThemePreference } from './shared/types';
import { apiRequest } from './utils/api';
import {
  applyThemeClass,
  getContainerTheme,
  getSurfaceScopeKey,
  getThemeSurface,
  setContainerTheme,
} from './utils/theme';
import { ThemeSwitch } from './components/ui/ThemeSwitch';
import { PasswordInput } from './components/ui/PasswordInput';
import { LegalPages, type LegalPageSlug } from './components/LegalPages';
import { CookieNoticeBanner } from './components/CookieNoticeBanner';
import { AppUpdateBanner } from './components/AppUpdateBanner';

const SESSION_STORAGE_KEY = 'tz_staff_session';

function loadStoredSession(): AuthSession | null {
  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    if (parsed && typeof parsed.token === 'string' && parsed.user?.id && parsed.user?.role) {
      return parsed;
    }
  } catch {
    // ignore corrupt storage
  }
  return null;
}

function resolveInitialPath(): string {
  return window.location.pathname || '/';
}

export default function App() {
  const [pathname, setPathname] = useState<string>(resolveInitialPath);
  const [session, setSession] = useState<AuthSession | null>(loadStoredSession);
  const surface = getThemeSurface(pathname);
  const scopeKey = getSurfaceScopeKey(surface, pathname, session?.user.id);
  const [theme, setTheme] = useState<ThemePreference>(() =>
    getContainerTheme(
      getThemeSurface(resolveInitialPath()),
      getSurfaceScopeKey(getThemeSurface(resolveInitialPath()), resolveInitialPath(), null),
      undefined,
    ),
  );

  useEffect(() => {
    const resolved = getContainerTheme(surface, scopeKey, session?.user.theme);
    setTheme(resolved);
    applyThemeClass(resolved);
  }, [surface, scopeKey, session?.user.theme]);

  const handleToggleTheme = useCallback(
    (next: ThemePreference) => {
      setTheme(next);
      applyThemeClass(next);
      setContainerTheme(surface, scopeKey, next);
      if (
        session?.token &&
        (surface === 'kitchen' ||
          surface === 'waiter' ||
          surface === 'admin' ||
          surface === 'superadmin')
      ) {
        setSession((prev) =>
          prev ? { ...prev, user: { ...prev.user, theme: next } } : prev,
        );
        void apiRequest('/api/auth/theme', {
          method: 'PATCH',
          token: session.token,
          body: { theme: next },
        }).catch(() => {});
      }
    },
    [session?.token, surface, scopeKey],
  );

  useEffect(() => {
    try {
      if (session) {
        window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
      } else {
        window.localStorage.removeItem(SESSION_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }, [session]);

  // Verify restored session against server on mount and sync logout across tabs
  useEffect(() => {
    const stored = loadStoredSession();
    if (stored?.token) {
      void apiRequest<{ user: AuthSession['user']; restaurant: AuthSession['restaurant'] }>(
        '/api/auth/me',
        { token: stored.token },
      )
        .then((res) => {
          setSession((prev) =>
            prev && prev.token === stored.token
              ? { ...prev, user: res.user, restaurant: res.restaurant }
              : prev,
          );
        })
        .catch((err) => {
          const status = (err as { status?: number })?.status;
          if (status === 401 || status === 403 || status === 404) {
            setSession(null);
          }
        });
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === SESSION_STORAGE_KEY) {
        setSession(loadStoredSession());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setPathname(window.location.pathname || '/');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPathname(nextPath);
    window.scrollTo({ top: 0 });
  }, []);

  const [verifyNotice, setVerifyNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [emailChangeToken, setEmailChangeToken] = useState<string | null>(null);
  const [emailChangePassword, setEmailChangePassword] = useState('');
  const [emailChangeBusy, setEmailChangeBusy] = useState(false);
  const [emailChangeMsg, setEmailChangeMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [ownershipToken, setOwnershipToken] = useState<string | null>(null);
  const [ownershipName, setOwnershipName] = useState('');
  const [ownershipPassword, setOwnershipPassword] = useState('');
  const [ownershipBusy, setOwnershipBusy] = useState(false);
  const [ownershipMsg, setOwnershipMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [resetMessage, setResetMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [initialPwVal, setInitialPwVal] = useState('');
  const [initialPwConfirm, setInitialPwConfirm] = useState('');
  const [initialPwBusy, setInitialPwBusy] = useState(false);
  const [initialPwError, setInitialPwError] = useState<string | null>(null);

  const handleInitialPasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!session?.token) return;
    if (initialPwVal.length < 6) {
      setInitialPwError('Password must be at least 6 characters.');
      return;
    }
    if (initialPwVal !== initialPwConfirm) {
      setInitialPwError('Passwords do not match.');
      return;
    }
    setInitialPwBusy(true);
    setInitialPwError(null);
    try {
      const res = await apiRequest<{ user: AuthSession['user'] }>(
        '/api/auth/change-initial-password',
        {
          method: 'POST',
          token: session.token,
          body: { newPassword: initialPwVal },
        },
      );
      setSession((prev) => (prev ? { ...prev, user: res.user } : prev));
      setInitialPwVal('');
      setInitialPwConfirm('');
    } catch (err) {
      setInitialPwError(err instanceof Error ? err.message : 'Failed to update password.');
    } finally {
      setInitialPwBusy(false);
    }
  };
  const [platformStatus, setPlatformStatus] = useState<{
    demoMode: boolean;
    business: Omit<PlatformConfig, 'demoMode' | 'demoEndedAt'>;
  }>({
    demoMode: false,
    business: {
      businessName: 'TheZeroes Hospitality Systems',
      registrationNo: '',
      businessAddress: 'Colombo, Sri Lanka',
      supportEmail: 'support@thezeroes.lk',
      supportPhone: '',
      dpoContact: 'privacy@thezeroes.lk',
    },
  });

  useEffect(() => {
    let active = true;
    apiRequest<{
      demoMode?: boolean;
      business?: Omit<PlatformConfig, 'demoMode' | 'demoEndedAt'>;
    }>('/api/public/platform-status')
      .then((res) => {
        if (active && res && res.business && typeof res.business.businessName === 'string') {
          setPlatformStatus((prev) => ({
            demoMode: typeof res.demoMode === 'boolean' ? res.demoMode : prev.demoMode,
            business: { ...prev.business, ...res.business },
          }));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pathname]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const verifyTok = params.get('verifyEmail');
    const resetTok = params.get('resetPassword');
    const emailChangeTok = params.get('confirmEmailChange');
    const acceptOwnTok = params.get('acceptOwnership');
    if (verifyTok) {
      window.history.replaceState({}, '', window.location.pathname || '/');
      apiRequest<{ ok: boolean; user?: { name?: string; email?: string } }>('/api/auth/verify-email', {
        method: 'POST',
        body: { token: verifyTok },
      })
        .then((res) => {
          setVerifyNotice({
            ok: true,
            text: `Email confirmed${res.user?.email ? ` for ${res.user.email}` : ''}. You can now sign in.`,
          });
        })
        .catch((err) => {
          setVerifyNotice({
            ok: false,
            text: err instanceof Error ? err.message : 'Email verification failed or expired.',
          });
        });
    } else if (resetTok) {
      window.history.replaceState({}, '', window.location.pathname || '/');
      setResetToken(resetTok);
    } else if (emailChangeTok) {
      window.history.replaceState({}, '', window.location.pathname || '/');
      setEmailChangeToken(emailChangeTok);
    } else if (acceptOwnTok) {
      window.history.replaceState({}, '', window.location.pathname || '/');
      setOwnershipToken(acceptOwnTok);
    }
  }, []);

  const handleResetPasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetToken) return;
    setResetSubmitting(true);
    setResetMessage(null);
    try {
      await apiRequest('/api/auth/reset-password', {
        method: 'POST',
        body: { token: resetToken, newPassword: resetPasswordVal },
      });
      setResetMessage({ ok: true, text: 'Password updated. You can now sign in with your new password.' });
      setResetPasswordVal('');
    } catch (err) {
      setResetMessage({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to reset password.',
      });
    } finally {
      setResetSubmitting(false);
    }
  };

  const handleConfirmEmailChangeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!emailChangeToken) return;
    setEmailChangeBusy(true);
    setEmailChangeMsg(null);
    try {
      const authRes = await apiRequest<AuthSession>('/api/auth/confirm-email-change', {
        method: 'POST',
        body: {
          token: emailChangeToken,
          ...(emailChangePassword.trim().length >= 6
            ? { newPassword: emailChangePassword.trim() }
            : {}),
        },
      });
      setSession(authRes);
      setEmailChangeToken(null);
      setEmailChangePassword('');
      navigate('/admin');
    } catch (err) {
      setEmailChangeMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Could not confirm email change.',
      });
    } finally {
      setEmailChangeBusy(false);
    }
  };

  const handleAcceptOwnershipSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ownershipToken) return;
    setOwnershipBusy(true);
    setOwnershipMsg(null);
    try {
      const authRes = await apiRequest<AuthSession>('/api/auth/accept-ownership', {
        method: 'POST',
        body: {
          token: ownershipToken,
          ...(ownershipName.trim() ? { name: ownershipName.trim() } : {}),
          ...(ownershipPassword.trim().length >= 6
            ? { newPassword: ownershipPassword.trim() }
            : {}),
        },
      });
      setSession(authRes);
      setOwnershipToken(null);
      setOwnershipName('');
      setOwnershipPassword('');
      navigate('/admin');
    } catch (err) {
      setOwnershipMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Could not accept ownership.',
      });
    } finally {
      setOwnershipBusy(false);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') !== '1' || window.location.pathname !== '/') {
      return;
    }
    let active = true;
    apiRequest<{
      restaurants: Array<{
        slug: string;
        tables: Array<{ number: string; qrCodeToken: string }>;
      }>;
    }>('/api/public/restaurants')
      .then((res) => {
        if (!active || res.restaurants.length === 0) return;
        const first = res.restaurants[0];
        const target =
          first.tables.find((t) => t.number === 'T04') ?? first.tables[0];
        if (target?.qrCodeToken) {
          navigate(`/menu/${first.slug}/${target.qrCodeToken}`);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [navigate]);

  const redirectByRole = useCallback(
    (authRes: AuthSession, redirectPath?: string) => {
      if (redirectPath) {
        navigate(redirectPath);
        return;
      }
      if (authRes.user.role === 'super_admin') {
        navigate('/superadmin');
      } else if (authRes.user.role === 'kitchen') {
        navigate('/kitchen');
      } else if (authRes.user.role === 'waiter') {
        navigate('/waiter');
      } else if (authRes.user.role === 'cashier') {
        navigate('/cashier');
      } else {
        navigate('/admin');
      }
    },
    [navigate],
  );

  const performLogin = useCallback(
    async (
      email: string,
      password: string,
      redirectPath?: string,
      unlockToken?: string,
      passkey?: string,
    ) => {
      const authRes = await apiRequest<AuthSession>('/api/auth/login', {
        method: 'POST',
        body: {
          email,
          password,
          ...(unlockToken ? { unlockToken } : {}),
          ...(passkey ? { passkey } : {}),
        },
      });
      setSession(authRes);
      redirectByRole(authRes, redirectPath);
    },
    [redirectByRole],
  );

  const refreshSession = useCallback(
    async (
      email: string,
      password: string,
      requiredRole?: AuthSession['user']['role'],
    ): Promise<AuthSession> => {
      const authRes = await apiRequest<AuthSession>('/api/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      if (requiredRole && authRes.user.role !== requiredRole) {
        throw new Error(
          `This dashboard requires a ${requiredRole.replace('_', ' ')} account.`,
        );
      }
      setSession(authRes);
      return authRes;
    },
    [],
  );

  const handleLogout = useCallback(() => {
    setSession(null);
    navigate('/');
  }, [navigate]);

  // Guest QR Route: /menu/:slug/:tableCode
  const menuMatch = pathname.match(/^\/menu\/([^/]+)\/([^/]+)\/?$/);
  // Public Room Reservation Pass Route: /reservation/:token
  const reservationPassMatch = pathname.match(/^\/reservation\/([^/]+)\/?$/);

  const renderPage = () => {
    if (reservationPassMatch) {
      return <ReservationPassView token={decodeURIComponent(reservationPassMatch[1])} />;
    }
    if (pathname === '/scan' || pathname === '/menu' || pathname === '/menu/') {
      return (
        <TelegramQrScanner
          onDetected={(targetPath) => navigate(targetPath)}
          onBack={() => navigate('/')}
        />
      );
    }

    if (menuMatch) {
      const slug = decodeURIComponent(menuMatch[1]);
      const tableCode = decodeURIComponent(menuMatch[2]);
      const qs = new URLSearchParams(window.location.search);
      const previewTokenParam = qs.get('previewToken') ?? undefined;
      const locParam = qs.get('locationType');
      const sandboxLocationType =
        locParam === 'room' || locParam === 'table' ? locParam : undefined;
      return (
        <GuestMenuView
          slug={slug}
          tableCode={tableCode}
          demoMode={platformStatus.demoMode}
          sandboxAuthToken={session?.token}
          sandboxPreviewToken={previewTokenParam}
          sandboxLocationType={sandboxLocationType}
          onNavigate={navigate}
          onExit={() =>
            navigate(tableCode.toLowerCase() === 'preview' ? '/admin' : '/')
          }
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onSyncTheme={setTheme}
        />
      );
    }

    if (pathname === '/preview') {
      if (!session || session.user.role !== 'restaurant_owner') {
        return (
          <LoginModal
            demoMode={platformStatus.demoMode}
            currentSession={session}
            onSignOut={handleLogout}
            onLogin={(email, password, unlockToken) =>
              performLogin(email, password, '/preview', unlockToken)
            }
            onGoogleSuccess={(authRes) => {
              setSession(authRes);
              redirectByRole(authRes, '/preview');
            }}
            onNavigate={navigate}
            onBack={() => navigate('/')}
          />
        );
      }
      return (
        <AdminSandboxPreview
          session={session}
          onNavigate={navigate}
          onLogout={handleLogout}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onSyncTheme={setTheme}
        />
      );
    }

    const legalSlugs: LegalPageSlug[] = ['privacy', 'terms', 'cookies', 'refunds', 'data-request'];
    const cleanSlug = pathname.replace(/^\//, '').replace(/\/$/, '') as LegalPageSlug;
    if (legalSlugs.includes(cleanSlug)) {
      return (
        <LegalPages
          page={cleanSlug}
          business={platformStatus.business}
          session={session}
          onNavigate={navigate}
        />
      );
    }

    if (pathname === '/login') {
      return (
        <LoginModal
          demoMode={platformStatus.demoMode}
          currentSession={session}
          onSignOut={handleLogout}
          onLogin={(email, password, unlockToken, passkey) =>
            performLogin(email, password, undefined, unlockToken, passkey)
          }
          onGoogleSuccess={(authRes) => {
            setSession(authRes);
            redirectByRole(authRes);
          }}
          onNavigate={navigate}
          onBack={() => navigate('/')}
        />
      );
    }

    if (pathname === '/kitchen') {
      if (!session || session.user.role === 'super_admin') {
        return (
          <LoginModal
            demoMode={platformStatus.demoMode}
            currentSession={session}
            onSignOut={handleLogout}
            onLogin={(email, password, unlockToken) => performLogin(email, password, '/kitchen', unlockToken)}
            onGoogleSuccess={(authRes) => {
              setSession(authRes);
              redirectByRole(authRes, '/kitchen');
            }}
            onNavigate={navigate}
            onBack={() => navigate('/')}
          />
        );
      }
      return (
        <KitchenDashboard
          session={session}
          onNavigate={navigate}
          onLogout={handleLogout}
          theme={theme}
          onToggleTheme={handleToggleTheme}
        />
      );
    }

    if (pathname === '/waiter') {
      if (!session || session.user.role === 'super_admin') {
        return (
          <LoginModal
            demoMode={platformStatus.demoMode}
            currentSession={session}
            onSignOut={handleLogout}
            onLogin={(email, password, unlockToken) => performLogin(email, password, '/waiter', unlockToken)}
            onGoogleSuccess={(authRes) => {
              setSession(authRes);
              redirectByRole(authRes, '/waiter');
            }}
            onNavigate={navigate}
            onBack={() => navigate('/')}
          />
        );
      }
      return (
        <WaiterScreen
          session={session}
          onNavigate={navigate}
          onLogout={handleLogout}
          theme={theme}
          onToggleTheme={handleToggleTheme}
        />
      );
    }

    if (pathname === '/reports/z-report') {
      return (
        <SecuredZReportPage
          session={session}
          onNavigate={navigate}
          onLogout={handleLogout}
        />
      );
    }

    if (pathname === '/cashier') {
      if (!session || (session.user.role !== 'restaurant_owner' && session.user.role !== 'cashier')) {
        return (
          <LoginModal
            demoMode={platformStatus.demoMode}
            currentSession={session}
            onSignOut={handleLogout}
            onLogin={(email, password, unlockToken) =>
              performLogin(email, password, '/cashier', unlockToken)
            }
            onGoogleSuccess={(authRes) => {
              setSession(authRes);
              redirectByRole(authRes, '/cashier');
            }}
            onNavigate={navigate}
            onBack={() => navigate('/')}
          />
        );
      }
      return (
        <CashierView
          session={session}
          onNavigate={navigate}
          onLogout={handleLogout}
          theme={theme}
          onToggleTheme={handleToggleTheme}
        />
      );
    }

    if (pathname === '/admin') {
      if (!session || session.user.role !== 'restaurant_owner') {
        return (
          <LoginModal
            demoMode={platformStatus.demoMode}
            currentSession={session}
            onSignOut={handleLogout}
            onLogin={(email, password, unlockToken) => performLogin(email, password, '/admin', unlockToken)}
            onGoogleSuccess={(authRes) => {
              setSession(authRes);
              redirectByRole(authRes, '/admin');
            }}
            onNavigate={navigate}
            onBack={() => navigate('/')}
          />
        );
      }
      return (
        <RestaurantAdmin
          session={session}
          onNavigate={navigate}
          onLogout={handleLogout}
          onRefreshSession={(email, password) =>
            refreshSession(email, password, 'restaurant_owner')
          }
          onSwitchSession={(nextSess) => setSession(nextSess)}
          theme={theme}
          onToggleTheme={handleToggleTheme}
        />
      );
    }

    if (pathname === '/superadmin' || pathname === '/super-admin') {
      if (!session || session.user.role !== 'super_admin') {
        return (
          <LoginModal
            demoMode={platformStatus.demoMode}
            currentSession={session}
            onSignOut={handleLogout}
            requirePasskey
            onLogin={(email, password, unlockToken, passkey) =>
              performLogin(email, password, '/superadmin', unlockToken, passkey)
            }
            onGoogleSuccess={(authRes) => {
              setSession(authRes);
              redirectByRole(authRes, '/superadmin');
            }}
            onNavigate={navigate}
            onBack={() => navigate('/')}
          />
        );
      }
      return (
        <SuperAdminConsole
          session={session}
          onUpdateSession={(next) => setSession(next)}
          onNavigate={navigate}
          onLogout={handleLogout}
          theme={theme}
          onToggleTheme={handleToggleTheme}
        />
      );
    }

    return (
      <PortalLanding
        session={session}
        demoMode={platformStatus.demoMode}
        business={platformStatus.business}
        onNavigate={navigate}
        onLogout={handleLogout}
        onQuickDemoLogin={(email, password, targetPath) =>
          performLogin(email, password, targetPath)
        }
      />
    );
  };

  return (
    <>
      {verifyNotice && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-6 shadow-xl space-y-4">
            <h2 className="text-lg font-bold text-slate-900 dark:text-zinc-100">
              {verifyNotice.ok ? 'Email Confirmed' : 'Verification Notice'}
            </h2>
            <p className={`text-sm ${verifyNotice.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
              {verifyNotice.text}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVerifyNotice(null)}
                className="h-9 px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold text-slate-700 dark:text-zinc-300 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  setVerifyNotice(null);
                  navigate('/login');
                }}
                className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                Go to Sign In
              </button>
            </div>
          </div>
        </div>
      )}

      {emailChangeToken && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmEmailChangeSubmit}
            className="max-w-md w-full rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-6 shadow-xl space-y-4"
          >
            <h2 className="text-lg font-bold text-slate-900 dark:text-zinc-100">
              Confirm New Admin Email
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Confirm your new login email below. You can keep your existing password, or optionally enter a new password (6+ chars) if you don&apos;t have the previous one.
            </p>
            <PasswordInput
              minLength={6}
              value={emailChangePassword}
              onChange={(e) => setEmailChangePassword(e.target.value)}
              placeholder="Optional: set a new password (6+ chars)"
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm text-slate-900 dark:text-zinc-100"
            />
            {emailChangeMsg && (
              <p className="text-xs rounded-lg px-3 py-2 bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-300">
                {emailChangeMsg.text}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEmailChangeToken(null)}
                className="h-9 px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold text-slate-700 dark:text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={emailChangeBusy}
                className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {emailChangeBusy ? 'Confirming...' : 'Confirm & Sign In'}
              </button>
            </div>
          </form>
        </div>
      )}

      {ownershipToken && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleAcceptOwnershipSubmit}
            className="max-w-md w-full rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-6 shadow-xl space-y-4"
          >
            <h2 className="text-lg font-bold text-slate-900 dark:text-zinc-100">
              Accept Store Ownership
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Enter your name and set a password (6+ chars) to take over Admin access for this property.
            </p>
            <input
              type="text"
              value={ownershipName}
              onChange={(e) => setOwnershipName(e.target.value)}
              placeholder="Your full name"
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm text-slate-900 dark:text-zinc-100"
            />
            <PasswordInput
              required
              minLength={6}
              value={ownershipPassword}
              onChange={(e) => setOwnershipPassword(e.target.value)}
              placeholder="Set your password (6+ characters)"
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm text-slate-900 dark:text-zinc-100"
            />
            {ownershipMsg && (
              <p className="text-xs rounded-lg px-3 py-2 bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-300">
                {ownershipMsg.text}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOwnershipToken(null)}
                className="h-9 px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold text-slate-700 dark:text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={ownershipBusy}
                className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {ownershipBusy ? 'Activating...' : 'Accept Ownership'}
              </button>
            </div>
          </form>
        </div>
      )}

      {resetToken && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleResetPasswordSubmit}
            className="max-w-md w-full rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-6 shadow-xl space-y-4"
          >
            <h2 className="text-lg font-bold text-slate-900 dark:text-zinc-100">
              Set New Password
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Choose a new 6+ character password for your TheZeroes account.
            </p>
            <PasswordInput
              required
              minLength={6}
              value={resetPasswordVal}
              onChange={(e) => setResetPasswordVal(e.target.value)}
              placeholder="New password (6+ characters)"
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm text-slate-900 dark:text-zinc-100"
            />
            {resetMessage && (
              <p className={`text-xs rounded-lg px-3 py-2 ${resetMessage.ok ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-300'}`}>
                {resetMessage.text}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setResetToken(null);
                  setResetMessage(null);
                }}
                className="h-9 px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold text-slate-700 dark:text-zinc-300 cursor-pointer"
              >
                Close
              </button>
              {resetMessage?.ok ? (
                <button
                  type="button"
                  onClick={() => {
                    setResetToken(null);
                    setResetMessage(null);
                    navigate('/login');
                  }}
                  className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Go to Sign In
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={resetSubmitting}
                  className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {resetSubmitting ? 'Updating...' : 'Update Password'}
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {session?.user.mustChangePassword ? (
        <div className="min-h-screen bg-[#F2F2F7] dark:bg-zinc-950 flex items-center justify-center p-4">
          <form
            onSubmit={handleInitialPasswordSubmit}
            className="max-w-md w-full rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-6 shadow-2xl space-y-4"
          >
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-zinc-100">
                Set Your Private Password
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
                Replace the temporary password from your Super Admin before proceeding to your dashboard.
              </p>
            </div>
            <PasswordInput
              required
              minLength={6}
              value={initialPwVal}
              onChange={(e) => setInitialPwVal(e.target.value)}
              placeholder="New password (6+ characters)"
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm text-slate-900 dark:text-zinc-100"
            />
            <PasswordInput
              required
              minLength={6}
              value={initialPwConfirm}
              onChange={(e) => setInitialPwConfirm(e.target.value)}
              placeholder="Confirm new password"
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-sm text-slate-900 dark:text-zinc-100"
            />
            {initialPwError && (
              <p className="text-xs text-red-600 dark:text-red-400">{initialPwError}</p>
            )}
            <button
              type="submit"
              disabled={initialPwBusy}
              className="w-full h-11 rounded-full bg-black dark:bg-white text-white dark:text-black text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {initialPwBusy ? 'Saving Password...' : 'Save Password & Proceed to Dashboard'}
            </button>
          </form>
        </div>
      ) : (
        <AnimatePresence mode="wait">
          <motion.div
            key={pathname}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            {renderPage()}
          </motion.div>
        </AnimatePresence>
      )}
      <CookieNoticeBanner onNavigate={navigate} />
      <AppUpdateBanner />
    </>
  );
}
