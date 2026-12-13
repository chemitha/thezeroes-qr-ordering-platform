/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { GuestMenuView } from './components/GuestMenuView';
import { KitchenDashboard } from './components/KitchenDashboard';
import { LoginModal } from './components/LoginModal';
import { PortalLanding } from './components/PortalLanding';
import { RestaurantAdmin } from './components/RestaurantAdmin';
import { SuperAdminConsole } from './components/SuperAdminConsole';
import { WaiterScreen } from './components/WaiterScreen';
import type { AuthSession, ThemePreference } from './shared/types';
import { apiRequest } from './utils/api';
import {
  applyThemeClass,
  getContainerTheme,
  getSurfaceScopeKey,
  getThemeSurface,
  setContainerTheme,
} from './utils/theme';
import { ThemeSwitch } from './components/ui/ThemeSwitch';

function resolveInitialPath(): string {
  return window.location.pathname || '/';
}

export default function App() {
  const [pathname, setPathname] = useState<string>(resolveInitialPath);
  const [session, setSession] = useState<AuthSession | null>(null);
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

  const performLogin = useCallback(
    async (email: string, password: string, redirectPath?: string) => {
      const authRes = await apiRequest<AuthSession>('/api/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      setSession(authRes);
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
      } else {
        navigate('/admin');
      }
    },
    [navigate],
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

  const renderPage = () => {
    if (menuMatch) {
      const slug = decodeURIComponent(menuMatch[1]);
      const tableCode = decodeURIComponent(menuMatch[2]);
      return (
        <GuestMenuView
          slug={slug}
          tableCode={tableCode}
          onExit={() => navigate('/')}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onSyncTheme={setTheme}
        />
      );
    }

    if (pathname === '/login') {
      return (
        <LoginModal
          onLogin={(email, password) => performLogin(email, password)}
          onBack={() => navigate('/')}
        />
      );
    }

    if (pathname === '/kitchen') {
      if (!session || session.user.role === 'super_admin') {
        return (
          <LoginModal
            onLogin={(email, password) => performLogin(email, password, '/kitchen')}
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
            onLogin={(email, password) => performLogin(email, password, '/waiter')}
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

    if (pathname === '/admin') {
      if (!session || session.user.role !== 'restaurant_owner') {
        return (
          <LoginModal
            onLogin={(email, password) => performLogin(email, password, '/admin')}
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
          theme={theme}
          onToggleTheme={handleToggleTheme}
        />
      );
    }

    if (pathname === '/superadmin') {
      if (!session || session.user.role !== 'super_admin') {
        return (
          <LoginModal
            onLogin={(email, password) => performLogin(email, password, '/superadmin')}
            onBack={() => navigate('/')}
          />
        );
      }
      return (
        <SuperAdminConsole
          session={session}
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
        onNavigate={navigate}
        onQuickDemoLogin={(email, password, targetPath) =>
          performLogin(email, password, targetPath)
        }
      />
    );
  };

  return (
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
  );
}
