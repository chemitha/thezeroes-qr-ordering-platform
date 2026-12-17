/**
 * Returns true only when running on localhost / 127.0.0.1.
 * Used to hide/disable features (such as PayHere Online Payment) on hosted
 * Vercel preview URLs until a verified custom domain is configured.
 */
export function isLocalhostBrowser(): boolean {
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname.toLowerCase();
  return h === 'localhost' || h === '127.0.0.1';
}
