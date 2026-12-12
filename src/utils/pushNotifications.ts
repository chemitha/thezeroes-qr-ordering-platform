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

  const syncSubscriptionWithServer = useCallback(
    async (sub: PushSubscription) => {
      if (!mode) return;
      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return;

      if (mode.kind === 'guest') {
        await apiRequest('/api/public/push/subscribe', {
          method: 'POST',
          body: {
            slug: mode.slug,
            tableCode: mode.tableCode,
            guestDeviceId: mode.guestDeviceId,
            subscription: {
              endpoint: json.endpoint,
              keys: {
                p256dh: json.keys.p256dh,
                auth: json.keys.auth,
              },
            },
          },
        });
      } else {
        await apiRequest('/api/tenant/push/subscribe', {
          method: 'POST',
          token: mode.token,
          body: {
            role: mode.staffRole,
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
    [mode],
  );

  useEffect(() => {
    if (!supported || !mode) return;
    let active = true;

    (async () => {
      try {
        const reg = await getSwRegistration();
        const existing = await reg.pushManager.getSubscription();
        if (!active) return;
        setPermission(Notification.permission);
        if (existing && Notification.permission === 'granted') {
          setSubscribed(true);
          await syncSubscriptionWithServer(existing);
        } else {
          setSubscribed(false);
        }
      } catch {
        // Ignore silent background sync errors
      }
    })();

    return () => {
      active = false;
    };
  }, [supported, mode, syncSubscriptionWithServer]);

  const enablePush = useCallback(async (): Promise<boolean> => {
    if (!supported || !mode) return false;
    setBusy(true);
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result !== 'granted') {
        setSubscribed(false);
        return false;
      }

      // Register SW & sync Web Push subscription in the background so the UI never hangs
      void (async () => {
        try {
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
              new Promise((resolve) => window.setTimeout(() => resolve(null), 3000)),
            ]);
          }
          if (sub) {
            await syncSubscriptionWithServer(sub);
            setSubscribed(true);
          }
        } catch {
          // Browser granted Notification permission even if PushManager service is disabled
        }
      })();

      return true;
    } catch {
      return Notification.permission === 'granted';
    } finally {
      setBusy(false);
    }
  }, [supported, mode, syncSubscriptionWithServer]);

  const disablePush = useCallback(async () => {
    if (!supported || !mode) return;
    setBusy(true);
    try {
      const reg = await getSwRegistration();
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe();
        await apiRequest(
          mode.kind === 'guest'
            ? '/api/public/push/unsubscribe'
            : '/api/tenant/push/unsubscribe',
          {
            method: 'POST',
            token: mode.kind === 'staff' ? mode.token : undefined,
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
  }, [supported, mode]);

  return {
    supported,
    permission,
    subscribed,
    busy,
    enablePush,
    disablePush,
  };
}
