export function isNativeAppShell(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    thezeroesDesktop?: { isDesktop?: boolean };
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  const uaElectron =
    typeof navigator !== 'undefined' && /\bElectron\/\d+/i.test(navigator.userAgent);
  return Boolean(w.thezeroesDesktop?.isDesktop || w.Capacitor?.isNativePlatform?.() || uaElectron);
}
