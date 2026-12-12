import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from './api';

export type PushHookMode =
  | {
      kind: 'guest';
      slug: string;
      tableCode: string;
      guestDeviceId: string;
    }
  | {
      kind: 'staff';
      token: string;
      staffRole?: 'kitchen' | 'waiter' | 'restaurant_owner';
    };

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

async function getSwRegistration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration('/sw.js');
  if (!existing) {
    await navigator.serviceWorker.register('/sw.js');
  }
  const ready = await Promise.race<ServiceWorkerRegistration | null>([
    navigator.serviceWorker.ready,
    new Promise((resolve) => window.setTimeout(() => resolve(null), 2500)),
  ]);
  if (ready) return ready;
  const fallback = await navigator.serviceWorker.getRegistration('/sw.js');
  if (!fallback) throw new Error('Service worker unavailable');
  return fallback;
}

export function usePushNotifications(mode: PushHookMode | null) {
  const [supported] = useState<boolean>(isPushSupported);
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'default',
  );
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);

  const kind = mode?.kind ?? null;
  const slug = mode?.kind === 'guest' ? mode.slug : '';
  const tableCode = mode?.kind === 'guest' ? mode.tableCode : '';
  const guestDeviceId = mode?.kind === 'guest' ? mode.guestDeviceId : '';
  const token = mode?.kind === 'staff' ? mode.token : '';
  const staffRole = mode?.kind === 'staff' ? mode.staffRole : undefined;

  const syncSubscriptionWithServer = useCallback(
    async (sub: PushSubscription) => {
      if (!kind) return;
      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return;

      if (kind === 'guest') {
        await apiRequest('/api/public/push/subscribe', {
          method: 'POST',
          body: {
            slug,
            tableCode,
            guestDeviceId,
            subscription: {
              endpoint: json.endpoint,
              keys: {
                p256dh: json.keys.p256dh,
                auth: json.keys.auth,
              },
            },
          },
        });
      } else if (token) {
        await apiRequest('/api/tenant/push/subscribe', {
          method: 'POST',
          token,
          body: {
            role: staffRole,
            subscription: {
              endpoint: json.endpoint,
              keys: {
                p256dh: json.keys.p256dh,
                auth: json.keys.auth,
              },
            },
          },
        });
      }
    },
    [kind, slug, tableCode, guestDeviceId, token, staffRole],
  );

  const subscribeAndSync = useCallback(async (): Promise<boolean> => {
    const reg = await getSwRegistration();
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const { publicKey } = await apiRequest<{ publicKey: string }>(
        '/api/push/vapid-public-key',
      );
      sub = await Promise.race<PushSubscription | null>([
        reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        }),
        new Promise((resolve) => window.setTimeout(() => resolve(null), 3500)),
      ]);
    }
    if (sub) {
      await syncSubscriptionWithServer(sub);
      setSubscribed(true);
      return true;
    }
    return false;
  }, [syncSubscriptionWithServer]);

  useEffect(() => {
    if (!supported || !kind) return;
    let active = true;

    (async () => {
      try {
        setPermission(Notification.permission);
        if (Notification.permission === 'granted') {
          const ok = await subscribeAndSync();
          if (!active) return;
          setSubscribed(ok);
        } else {
          if (!active) return;
          setSubscribed(false);
        }
      } catch {
        // Ignore silent background sync errors
      }
    })();

    return () => {
      active = false;
    };
  }, [supported, kind, subscribeAndSync]);

  const enablePush = useCallback(async (): Promise<boolean> => {
    if (!supported || !kind) return false;
    setBusy(true);
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result !== 'granted') {
        setSubscribed(false);
        return false;
      }

      if (kind === 'staff') {
        try {
          await subscribeAndSync();
        } catch {
          // Permission is granted even if PushManager is blocked (e.g. Chrome Guest mode)
        }
        return true;
      }

      // Guest: return immediately after permission grant so checkout never hangs
      void subscribeAndSync().catch(() => {});
      return true;
    } catch {
      return Notification.permission === 'granted';
    } finally {
      setBusy(false);
    }
  }, [supported, kind, subscribeAndSync]);

  const disablePush = useCallback(async () => {
    if (!supported || !kind) return;
    setBusy(true);
    try {
      const reg = await getSwRegistration();
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe();
        await apiRequest(
          kind === 'guest'
            ? '/api/public/push/unsubscribe'
            : '/api/tenant/push/unsubscribe',
          {
            method: 'POST',
            token: kind === 'staff' ? token : undefined,
            body: { endpoint },
          },
        );
      }
      setSubscribed(false);
    } catch {
      // ignore
    } finally {
      setBusy(false);
    }
  }, [supported, kind, token]);

  return {
    supported,
    permission,
    subscribed,
    busy,
    enablePush,
    disablePush,
  };
}
