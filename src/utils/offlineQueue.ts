import { ApiError, apiRequest } from './api';
import type { Restaurant } from '../shared/types';

export interface OfflineLanProfile {
  restaurantName: string;
  enabled: boolean;
  localHubUrl: string;
  showWifiOnOfflinePage: boolean;
  wifiSsid?: string;
  wifiPassword?: string;
}

const OFFLINE_LAN_PROFILE_KEY = 'tz_offline_lan_profile';

export function saveOfflineLanProfile(
  restaurant: Pick<Restaurant, 'name' | 'wifiSsid' | 'wifiPassword' | 'localLanConfig'> | null | undefined,
): void {
  if (!restaurant || typeof localStorage === 'undefined') return;
  const lc = restaurant.localLanConfig;
  const profile: OfflineLanProfile = {
    restaurantName: restaurant.name,
    enabled: Boolean(lc?.enabled && lc?.localHubUrl),
    localHubUrl: lc?.localHubUrl ?? '',
    showWifiOnOfflinePage: Boolean(lc?.showWifiOnOfflinePage),
    ...(lc?.showWifiOnOfflinePage
      ? {
          wifiSsid: lc.wifiSsid || restaurant.wifiSsid || '',
          wifiPassword: lc.wifiPassword || restaurant.wifiPassword || '',
        }
      : {}),
  };
  try {
    localStorage.setItem(OFFLINE_LAN_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage errors
  }
}

export function loadOfflineLanProfile(): OfflineLanProfile | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(OFFLINE_LAN_PROFILE_KEY);
    return raw ? (JSON.parse(raw) as OfflineLanProfile) : null;
  } catch {
    return null;
  }
}

const DB_NAME = 'thezeroes_offline_db';
const DB_VERSION = 1;
const STORE_SNAPSHOTS = 'snapshots';
const STORE_MUTATIONS = 'mutations';

export interface QueuedOfflineMutation {
  id: string;
  method: string;
  path: string;
  body?: unknown;
  token: string;
  label: string;
  createdAt: string;
  retries: number;
}

type QueueListener = (state: {
  online: boolean;
  pendingCount: number;
  syncing: boolean;
  lastConflict: string | null;
}) => void;

const listeners = new Set<QueueListener>();
let isSyncing = false;
let lastConflictMsg: string | null = null;
let cachedPendingCount = 0;

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
        db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_MUTATIONS)) {
        db.createObjectStore(STORE_MUTATIONS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

function emitState() {
  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  const payload = {
    online,
    pendingCount: cachedPendingCount,
    syncing: isSyncing,
    lastConflict: lastConflictMsg,
  };
  for (const fn of listeners) fn(payload);
}

export function subscribeOfflineQueue(listener: QueueListener): () => void {
  listeners.add(listener);
  void refreshPendingCount();
  return () => {
    listeners.delete(listener);
  };
}

export async function saveOfflineSnapshot<T>(key: string, data: T): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
      tx.objectStore(STORE_SNAPSHOTS).put({ key, data, savedAt: new Date().toISOString() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore storage quota errors
  }
}

export async function loadOfflineSnapshot<T>(key: string): Promise<T | null> {
  try {
    const db = await openOfflineDb();
    return await new Promise<T | null>((resolve) => {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
      const req = tx.objectStore(STORE_SNAPSHOTS).get(key);
      req.onsuccess = () => resolve((req.result?.data as T) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function listQueuedMutations(): Promise<QueuedOfflineMutation[]> {
  try {
    const db = await openOfflineDb();
    return await new Promise<QueuedOfflineMutation[]>((resolve) => {
      const tx = db.transaction(STORE_MUTATIONS, 'readonly');
      const req = tx.objectStore(STORE_MUTATIONS).getAll();
      req.onsuccess = () => {
        const items = (req.result as QueuedOfflineMutation[]) ?? [];
        items.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
        resolve(items);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

async function refreshPendingCount(): Promise<number> {
  const list = await listQueuedMutations();
  cachedPendingCount = list.length;
  emitState();
  return list.length;
}

export async function enqueueOfflineMutation(
  mutation: Omit<QueuedOfflineMutation, 'id' | 'createdAt' | 'retries'>,
): Promise<string> {
  const id = `mut-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const record: QueuedOfflineMutation = {
    ...mutation,
    id,
    createdAt: new Date().toISOString(),
    retries: 0,
  };
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_MUTATIONS, 'readwrite');
    tx.objectStore(STORE_MUTATIONS).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  await refreshPendingCount();
  return id;
}

async function deleteQueuedMutation(id: string): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_MUTATIONS, 'readwrite');
    tx.objectStore(STORE_MUTATIONS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function isNetworkFailure(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (err instanceof ApiError) return false;
  if (err instanceof TypeError) return true;
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return msg.includes('failed to fetch') || msg.includes('network') || msg.includes('offline');
}

export async function offlineAwareRequest<T>(
  path: string,
  options: {
    method: string;
    body?: unknown;
    token: string;
    label: string;
  },
): Promise<{ data?: T; queued: boolean; mutationId?: string }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const mutationId = await enqueueOfflineMutation({
      method: options.method,
      path,
      body: options.body,
      token: options.token,
      label: options.label,
    });
    return { queued: true, mutationId };
  }
  try {
    const data = await apiRequest<T>(path, {
      method: options.method,
      body: options.body,
      token: options.token,
    });
    return { data, queued: false };
  } catch (err) {
    if (isNetworkFailure(err)) {
      const mutationId = await enqueueOfflineMutation({
        method: options.method,
        path,
        body: options.body,
        token: options.token,
        label: options.label,
      });
      return { queued: true, mutationId };
    }
    throw err;
  }
}

export async function flushOfflineQueue(): Promise<{ synced: number; remaining: number }> {
  if (isSyncing) return { synced: 0, remaining: cachedPendingCount };
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    emitState();
    return { synced: 0, remaining: cachedPendingCount };
  }

  const pending = await listQueuedMutations();
  if (pending.length === 0) {
    cachedPendingCount = 0;
    emitState();
    return { synced: 0, remaining: 0 };
  }

  isSyncing = true;
  lastConflictMsg = null;
  emitState();

  let synced = 0;
  try {
    for (const item of pending) {
      try {
        await apiRequest(item.path, {
          method: item.method,
          body: item.body,
          token: item.token,
        });
        await deleteQueuedMutation(item.id);
        synced += 1;
      } catch (err) {
        if (isNetworkFailure(err)) {
          // Stop flushing until network returns
          break;
        }
        if (err instanceof ApiError && (err.status === 404 || err.status === 409 || err.status === 400)) {
          // Already settled/closed or stale transition — drop cleanly to avoid infinite retry loop
          await deleteQueuedMutation(item.id);
          lastConflictMsg = `Skipped stale offline action "${item.label}": ${err.message}`;
        } else {
          // Auth or 5xx error — keep in queue for retry
          break;
        }
      }
    }
  } finally {
    isSyncing = false;
    const remaining = await refreshPendingCount();
    if (synced > 0 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('thezeroes:offline-synced', { detail: { synced } }));
    }
    return { synced, remaining };
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    emitState();
    void flushOfflineQueue();
  });
  window.addEventListener('offline', () => {
    emitState();
  });
  window.setInterval(() => {
    if (navigator.onLine && cachedPendingCount > 0) {
      void flushOfflineQueue();
    }
  }, 15000);
}
