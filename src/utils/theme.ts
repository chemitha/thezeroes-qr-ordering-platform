import type { ThemePreference } from '../shared/types';

export type ThemeSurface =
  | 'portal'
  | 'guest'
  | 'kitchen'
  | 'waiter'
  | 'admin'
  | 'superadmin'
  | 'login';

const PREFIX = 'tz_theme:';
const GUEST_SID_PREFIX = 'tz_theme_guest_sid:';

export function getThemeSurface(pathname: string): ThemeSurface {
  if (/^\/menu\/[^/]+\/[^/]+\/?$/.test(pathname)) return 'guest';
  if (pathname === '/kitchen') return 'kitchen';
  if (pathname === '/waiter') return 'waiter';
  if (pathname === '/admin') return 'admin';
  if (pathname === '/superadmin') return 'superadmin';
  if (pathname === '/login') return 'login';
  return 'portal';
}

export function getSurfaceScopeKey(
  surface: ThemeSurface,
  pathname: string,
  userId?: string | null,
): string {
  if (surface === 'guest') {
    const m = pathname.match(/^\/menu\/([^/]+)\/([^/]+)\/?$/);
    if (m) return `${decodeURIComponent(m[1])}:${decodeURIComponent(m[2])}`;
    return 'default';
  }
  if (surface === 'portal' || surface === 'login') return 'default';
  return userId ?? 'anon';
}

export function getContainerTheme(
  surface: ThemeSurface,
  scopeKey: string,
  fallbackUserTheme?: ThemePreference,
): ThemePreference {
  if (surface === 'login') return 'light';
  const isStaffSurface =
    surface === 'kitchen' ||
    surface === 'waiter' ||
    surface === 'admin' ||
    surface === 'superadmin';
  if (isStaffSurface && scopeKey === 'anon') return 'light';

  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(`${PREFIX}${surface}:${scopeKey}`);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // Ignore storage errors
    }
  }
  if (isStaffSurface && (fallbackUserTheme === 'dark' || fallbackUserTheme === 'light')) {
    return fallbackUserTheme;
  }
  return 'light';
}

export function setContainerTheme(
  surface: ThemeSurface,
  scopeKey: string,
  theme: ThemePreference,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${PREFIX}${surface}:${scopeKey}`, theme);
  } catch {
    // Ignore storage errors
  }
}

export function syncGuestSessionTheme(
  scopeKey: string,
  sessionId: string | null,
): ThemePreference | null {
  if (typeof window === 'undefined') return null;
  try {
    const sidKey = `${GUEST_SID_PREFIX}${scopeKey}`;
    const prevSid = window.localStorage.getItem(sidKey);
    if (sessionId && prevSid !== sessionId) {
      window.localStorage.setItem(sidKey, sessionId);
      window.localStorage.setItem(`${PREFIX}guest:${scopeKey}`, 'light');
      return 'light';
    }
    if (!sessionId && prevSid) {
      window.localStorage.removeItem(sidKey);
      window.localStorage.setItem(`${PREFIX}guest:${scopeKey}`, 'light');
      return 'light';
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

export function applyThemeClass(theme: ThemePreference): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}
