import { useEffect, useRef } from 'react';
import type { WsEvent } from '../shared/types';

export class ApiError extends Error {
  status: number;
  data?: Record<string, unknown>;
  constructor(message: string, status: number, data?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

const DEFAULT_NATIVE_API_BASE = 'https://thezeroes-qr-ordering-platform.vercel.app';

export function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

export function resolveApiBaseUrl(): string {
  if (!isCapacitorNative()) return '';
  const envUrl = (import.meta.env?.VITE_API_BASE_URL as string | undefined)?.trim();
  return (envUrl || DEFAULT_NATIVE_API_BASE).replace(/\/+$/, '');
}

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const base = resolveApiBaseUrl();
  if (!base) return path;
  return `${base}${path.startsWith('/') ? '' : '/'}${path}`;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    token?: string | null;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  const response = await fetch(resolveApiUrl(path), {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await response.text();
  const isHtmlResponse = /^\s*<!doctype\s+html|^\s*<html/i.test(text);
  let data: Record<string, unknown> = {};
  if (text && !isHtmlResponse) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = { error: text };
    }
  }

  if (!response.ok) {
    const friendlyHtmlError = text.includes('Vercel Security Checkpoint')
      ? 'Security verification required. Please refresh the page and try again.'
      : `Server returned an unexpected response (${response.status}). Please refresh and try again.`;
    throw new ApiError(
      isHtmlResponse
        ? friendlyHtmlError
        : typeof data.error === 'string'
          ? data.error
          : `Request failed (${response.status})`,
      response.status,
      isHtmlResponse ? undefined : data,
    );
  }

  return data as T;
}

export function useRestaurantSocket(
  subscription:
    | { mode: 'guest'; restaurantSlug: string; isSandbox?: boolean }
    | { mode: 'staff'; token: string }
    | null,
  onEvent: (event: WsEvent) => void,
  onFallbackSync?: () => void,
  pollIntervalMs = 8000,
): void {
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;
  const onFallbackSyncRef = useRef(onFallbackSync);
  onFallbackSyncRef.current = onFallbackSync;

  const modeKey =
    subscription?.mode === 'guest'
      ? `guest:${subscription.restaurantSlug}:${subscription.isSandbox ? 'sandbox' : 'live'}`
      : subscription?.mode === 'staff'
        ? `staff:${subscription.token}`
        : '';

  useEffect(() => {
    if (!subscription || !modeKey) return;

    let closed = false;
    let ws: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let attempt = 0;
    let everOpened = false;
    let wsOpen = false;

    const triggerFallbackSync = () => {
      if (closed || wsOpen) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      onFallbackSyncRef.current?.();
    };

    const apiBase = resolveApiBaseUrl();
    const isServerlessHost =
      (typeof window !== 'undefined' && /\.vercel\.app$/i.test(window.location.hostname)) ||
      (Boolean(apiBase) && /\.vercel\.app/i.test(apiBase));

    const connect = () => {
      if (closed || isServerlessHost) return;
      const wsBase = apiBase
        ? apiBase.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:')
        : `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}`;
      const url = `${wsBase}/ws`;
      ws = new WebSocket(url);

      ws.onopen = () => {
        everOpened = true;
        wsOpen = true;
        attempt = 0;
        if (!ws || ws.readyState !== WebSocket.OPEN) return;
        if (subscription.mode === 'guest') {
          ws.send(
            JSON.stringify({
              type: 'subscribe_guest',
              restaurantSlug: subscription.restaurantSlug,
              ...(subscription.isSandbox ? { isSandbox: true } : {}),
            }),
          );
        } else {
          ws.send(
            JSON.stringify({
              type: 'subscribe_staff',
              token: subscription.token,
            }),
          );
        }
      };

      ws.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(String(msg.data)) as WsEvent;
          onEventRef.current(parsed);
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        wsOpen = false;
        if (closed) return;
        // On serverless hosts (e.g. Vercel) /ws is unavailable; stop retrying after 2 failed handshakes
        if (!everOpened && attempt >= 2) {
          return;
        }
        const delay = Math.min(8000, 1000 * Math.pow(1.6, attempt));
        attempt += 1;
        retryTimer = setTimeout(connect, delay);
      };
    };

    connect();

    if (onFallbackSyncRef.current) {
      pollTimer = setInterval(triggerFallbackSync, Math.max(2000, pollIntervalMs));
    }

    const handleVisibilityOrOnline = () => {
      if (closed) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (!wsOpen) {
        onFallbackSyncRef.current?.();
      }
    };

    const handleSwMessage = (ev: MessageEvent) => {
      if (closed) return;
      if (ev.data && ev.data.type === 'tz:push-sync') {
        onFallbackSyncRef.current?.();
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityOrOnline);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleVisibilityOrOnline);
    }
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }

    return () => {
      closed = true;
      wsOpen = false;
      if (retryTimer) clearTimeout(retryTimer);
      if (pollTimer) clearInterval(pollTimer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleVisibilityOrOnline);
      }
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
      if (ws) ws.close();
    };
  }, [modeKey, pollIntervalMs]);
}
