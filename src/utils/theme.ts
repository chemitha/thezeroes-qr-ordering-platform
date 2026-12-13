import type { ThemePreference } from '../shared/types';

const COOKIE_NAME = 'tz_theme';

export function getCookieTheme(): ThemePreference | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([^;]+)`));
  const val = match?.[1];
  return val === 'dark' || val === 'light' ? val : null;
}

export function setCookieTheme(theme: ThemePreference): void {
  if (typeof document === 'undefined') return;
  document.cookie = `${COOKIE_NAME}=${theme}; max-age=31536000; path=/; SameSite=Lax`;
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
