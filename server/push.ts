import crypto from 'node:crypto';
import { canStaffAccessLocation } from '../src/shared/orderLogic.js';
import type {
  PushRole,
  PushSubscriptionRecord,
  ServiceLocationType,
  ServiceMode,
  StaffServiceScope,
} from '../src/shared/types.js';
import { saveDb, type DatabaseState } from './store.js';

type WebPushModule = typeof import('web-push');

async function getWebPush(): Promise<WebPushModule> {
  const mod = await import('web-push');
  return ((mod as unknown as { default?: WebPushModule }).default ?? mod) as WebPushModule;
}

export interface PushNotificationPayload {
  title: string;
  body: string;
  url: string;
  tag?: string;
  urgent?: boolean;
}

export interface PushTargetFilter {
  restaurantId: string;
  roles: PushRole[];
  tableId?: string;
  guestDeviceId?: string;
  locationType?: ServiceLocationType;
  tableNumber?: string;
  activeServiceMode?: ServiceMode;
}

async function getOrCreateVapidKeys(db: DatabaseState): Promise<{ publicKey: string; privateKey: string }> {
  const envPublic = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim();
  if (envPublic && envPrivate) {
    return { publicKey: envPublic, privateKey: envPrivate };
  }
  if (db.vapidKeys?.publicKey && db.vapidKeys?.privateKey) {
    return db.vapidKeys;
  }
  const webpush = await getWebPush();
  const generated = webpush.generateVAPIDKeys();
  db.vapidKeys = {
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
  };
  saveDb(db);
  return db.vapidKeys;
}

export async function getVapidPublicKey(db: DatabaseState): Promise<string> {
  const keys = await getOrCreateVapidKeys(db);
  return keys.publicKey;
}

export function upsertPushSubscription(
  db: DatabaseState,
  input: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    restaurantId: string;
    role: PushRole;
    tableId?: string;
    guestDeviceId?: string;
    serviceScope?: StaffServiceScope;
  },
): PushSubscriptionRecord {
  const now = new Date().toISOString();
  const existing = db.pushSubscriptions.find(
    (s) =>
      s.endpoint === input.endpoint &&
      s.role === input.role &&
      (s.tableId ?? '') === (input.tableId ?? ''),
  );
  if (existing) {
    existing.keys = input.keys;
    existing.restaurantId = input.restaurantId;
    existing.role = input.role;
    existing.tableId = input.tableId;
    existing.guestDeviceId = input.guestDeviceId;
    existing.serviceScope = input.serviceScope;
    existing.updatedAt = now;
    saveDb(db);
    return existing;
  }

  const created: PushSubscriptionRecord = {
    id: `push-${crypto.randomBytes(6).toString('hex')}`,
    endpoint: input.endpoint,
    keys: input.keys,
    restaurantId: input.restaurantId,
    role: input.role,
    tableId: input.tableId,
    guestDeviceId: input.guestDeviceId,
    serviceScope: input.serviceScope,
    createdAt: now,
    updatedAt: now,
  };
  db.pushSubscriptions.push(created);
  saveDb(db);
  return created;
}

export function removePushSubscription(db: DatabaseState, endpoint: string): boolean {
  const before = db.pushSubscriptions.length;
  db.pushSubscriptions = db.pushSubscriptions.filter((s) => s.endpoint !== endpoint);
  if (db.pushSubscriptions.length !== before) {
    saveDb(db);
    return true;
  }
  return false;
}

export async function dispatchPushNotifications(
  db: DatabaseState,
  filter: PushTargetFilter,
  payload: PushNotificationPayload,
): Promise<void> {
  if (!db.pushSubscriptions.length) return;

  const matching = db.pushSubscriptions.filter((sub) => {
    if (sub.restaurantId !== filter.restaurantId) return false;
    if (!filter.roles.includes(sub.role)) return false;

    if (sub.role === 'guest') {
      if (filter.tableId && sub.tableId !== filter.tableId) return false;
      if (filter.guestDeviceId && sub.guestDeviceId !== filter.guestDeviceId) return false;
      return true;
    }

    if (
      (sub.role === 'kitchen' || sub.role === 'waiter') &&
      filter.tableNumber &&
      filter.activeServiceMode
    ) {
      return canStaffAccessLocation(
        sub.role,
        sub.serviceScope ?? 'both',
        filter.locationType,
        filter.activeServiceMode,
        filter.tableNumber,
      );
    }

    return true;
  });

  if (matching.length === 0) return;

  const webpush = await getWebPush();
  const { publicKey, privateKey } = await getOrCreateVapidKeys(db);
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:support@thezeroes.lk';
  webpush.setVapidDetails(subject, publicKey, privateKey);

  const encoded = JSON.stringify(payload);
  const expiredEndpoints: string[] = [];

  await Promise.race([
    Promise.allSettled(
      matching.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: sub.keys,
            },
            encoded,
            { TTL: 120, timeout: 2500 },
          );
        } catch (err: unknown) {
          const statusCode =
            typeof err === 'object' && err !== null && 'statusCode' in err
              ? Number((err as { statusCode?: number }).statusCode)
              : 0;
          if (statusCode === 404 || statusCode === 410) {
            expiredEndpoints.push(sub.endpoint);
          }
        }
      }),
    ),
    new Promise<void>((resolve) => setTimeout(resolve, 3000)),
  ]);

  if (expiredEndpoints.length > 0) {
    const expiredSet = new Set(expiredEndpoints);
    db.pushSubscriptions = db.pushSubscriptions.filter((s) => !expiredSet.has(s.endpoint));
    saveDb(db);
  }
}
