export function isNativeAppShell(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    thezeroesDesktop?: { isDesktop?: boolean };
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  return Boolean(w.thezeroesDesktop?.isDesktop || w.Capacitor?.isNativePlatform?.());
}
