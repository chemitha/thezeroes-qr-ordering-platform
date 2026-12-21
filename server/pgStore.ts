import { neon } from '@neondatabase/serverless';
import type { DatabaseState } from './store.js';

type SqlClient = ReturnType<typeof neon>;

let sqlClient: SqlClient | null = null;
let schemaReady = false;
let pendingWrite: Promise<void> = Promise.resolve();
let lastWriteAt: string | null = null;
let lastWriteError: string | null = null;
let lastWriteFailed = false;

export function getPgStatus(): {
  mode: 'postgres' | 'local-json';
  schemaReady: boolean;
  lastWriteAt: string | null;
  lastError: string | null;
} {
  return {
    mode: isPgConfigured() ? 'postgres' : 'local-json',
    schemaReady,
    lastWriteAt,
    lastError: lastWriteError,
  };
}

function getSql(): SqlClient | null {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) return null;
  if (!sqlClient) {
    sqlClient = neon(url);
  }
  return sqlClient;
}

export function isPgConfigured(): boolean {
  const isLocalHub =
    process.argv.includes('--local-hub') || process.env.LOCAL_HUB_MODE === 'true';
  if (isLocalHub) return false;
  return Boolean(process.env.DATABASE_URL?.trim());
}

async function ensurePgSchema(sql: SqlClient): Promise<void> {
  if (schemaReady) return;

  await sql`
    CREATE TABLE IF NOT EXISTS app_state (
      id TEXT PRIMARY KEY,
      state JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS restaurants (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      service_mode TEXT NOT NULL,
      is_open BOOLEAN NOT NULL DEFAULT TRUE,
      subscription_status TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS menu_items (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL,
      category_id TEXT NOT NULL,
      name TEXT NOT NULL,
      price_lkr INTEGER NOT NULL,
      available BOOLEAN NOT NULL DEFAULT TRUE
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS cafe_tables (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL,
      number TEXT NOT NULL,
      location_type TEXT NOT NULL,
      qr_code_token TEXT NOT NULL,
      active BOOLEAN NOT NULL DEFAULT TRUE
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL,
      order_number TEXT NOT NULL,
      table_id TEXT NOT NULL,
      table_number TEXT NOT NULL,
      location_type TEXT NOT NULL,
      status TEXT NOT NULL,
      subtotal INTEGER NOT NULL,
      cancel_reason TEXT,
      created_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS table_requests (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL,
      table_id TEXT NOT NULL,
      table_number TEXT NOT NULL,
      type TEXT NOT NULL,
      status TEXT NOT NULL,
      note TEXT,
      created_at TIMESTAMPTZ NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS table_sessions (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL,
      table_id TEXT NOT NULL,
      table_number TEXT NOT NULL,
      code TEXT NOT NULL,
      status TEXT NOT NULL,
      opened_at TIMESTAMPTZ NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS table_access_requests (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL,
      table_id TEXT NOT NULL,
      guest_device_id TEXT NOT NULL,
      status TEXT NOT NULL,
      requested_at TIMESTAMPTZ NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS feedbacks (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL,
      table_number TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'new',
      created_at TIMESTAMPTZ NOT NULL
    )
  `;

  await sql`
    ALTER TABLE feedbacks ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'new'
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS staff_users (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      role TEXT NOT NULL,
      service_scope TEXT NOT NULL
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS error_logs (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL
    )
  `;

  schemaReady = true;
}

async function syncNormalizedTables(sql: SqlClient, state: DatabaseState): Promise<void> {
  // Replace normalized mirror rows cleanly inside sequential statements so Neon Table Editor stays 100% in sync
  await sql`TRUNCATE TABLE restaurants, categories, menu_items, cafe_tables, orders, table_requests, table_sessions, table_access_requests, feedbacks, staff_users, error_logs`;

  for (const r of state.restaurants) {
    await sql`
      INSERT INTO restaurants (id, slug, name, service_mode, is_open, subscription_status, created_at)
      VALUES (${r.id}, ${r.slug}, ${r.name}, ${r.activeServiceMode ?? r.provisionedServiceMode ?? 'tables_rooms'}, ${r.isOpen}, ${r.isActive ? 'active' : 'inactive'}, ${r.createdAt})
    `;
  }

  for (const c of state.categories) {
    await sql`
      INSERT INTO categories (id, restaurant_id, name, sort_order)
      VALUES (${c.id}, ${c.restaurantId}, ${c.name}, ${c.sortOrder})
    `;
  }

  for (const m of state.menuItems) {
    await sql`
      INSERT INTO menu_items (id, restaurant_id, category_id, name, price_lkr, available)
      VALUES (${m.id}, ${m.restaurantId}, ${m.categoryId}, ${m.name}, ${m.price}, ${!m.soldOut})
    `;
  }

  for (const t of state.tables) {
    await sql`
      INSERT INTO cafe_tables (id, restaurant_id, number, location_type, qr_code_token, active)
      VALUES (${t.id}, ${t.restaurantId}, ${t.number}, ${t.locationType ?? 'table'}, ${t.qrCodeToken}, ${t.active})
    `;
  }

  for (const o of state.orders) {
    await sql`
      INSERT INTO orders (id, restaurant_id, order_number, table_id, table_number, location_type, status, subtotal, cancel_reason, created_at, updated_at)
      VALUES (${o.id}, ${o.restaurantId}, ${o.orderNumber}, ${o.tableId}, ${o.tableNumber}, ${o.locationType ?? 'table'}, ${o.status}, ${o.subtotal}, ${o.cancelReason ?? null}, ${o.createdAt}, ${o.updatedAt})
    `;
  }

  for (const req of state.tableRequests) {
    await sql`
      INSERT INTO table_requests (id, restaurant_id, table_id, table_number, type, status, note, created_at)
      VALUES (${req.id}, ${req.restaurantId}, ${req.tableId}, ${req.tableNumber}, ${req.type}, ${req.status}, ${req.note ?? null}, ${req.createdAt})
    `;
  }

  for (const s of state.tableSessions) {
    await sql`
      INSERT INTO table_sessions (id, restaurant_id, table_id, table_number, code, status, opened_at)
      VALUES (${s.id}, ${s.restaurantId}, ${s.tableId}, ${s.tableNumber}, ${s.code}, ${s.status}, ${s.createdAt})
    `;
  }

  for (const ar of state.tableAccessRequests) {
    await sql`
      INSERT INTO table_access_requests (id, restaurant_id, table_id, guest_device_id, status, requested_at)
      VALUES (${ar.id}, ${ar.restaurantId}, ${ar.tableId}, ${ar.guestDeviceId}, ${ar.status}, ${ar.createdAt})
    `;
  }

  for (const fb of state.feedbacks) {
    await sql`
      INSERT INTO feedbacks (id, restaurant_id, table_number, message, status, created_at)
      VALUES (${fb.id}, ${fb.restaurantId}, ${fb.tableNumber}, ${fb.message}, ${fb.status ?? 'new'}, ${fb.createdAt})
    `;
  }

  for (const u of state.users) {
    await sql`
      INSERT INTO staff_users (id, restaurant_id, name, email, role, service_scope)
      VALUES (${u.id}, ${u.restaurantId}, ${u.name}, ${u.email}, ${u.role}, ${u.serviceScope ?? 'both'})
    `;
  }

  for (const err of state.errorLogs) {
    await sql`
      INSERT INTO error_logs (id, source, message, created_at)
      VALUES (${err.id}, ${err.route}, ${err.message}, ${err.timestamp})
    `;
  }
}

export async function getPgStateUpdatedAt(): Promise<string | null> {
  const sql = getSql();
  if (!sql) return null;
  const rows = (await sql`SELECT updated_at FROM app_state WHERE id = 'main' LIMIT 1`) as Array<{
    updated_at?: string | Date;
  }>;
  if (!rows[0]?.updated_at) return null;
  const val = rows[0].updated_at;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

export async function loadOrSeedPgState(seedFactory: () => DatabaseState): Promise<DatabaseState | null> {
  const sql = getSql();
  if (!sql) return null;

  await ensurePgSchema(sql);
  const rows = (await sql`SELECT state, updated_at FROM app_state WHERE id = 'main' LIMIT 1`) as Array<{
    state: DatabaseState;
    updated_at?: string | Date;
  }>;

  if (rows.length > 0 && rows[0]?.state) {
    lastKnownPgUpdatedAt =
      rows[0].updated_at instanceof Date
        ? rows[0].updated_at.toISOString()
        : rows[0].updated_at
          ? new Date(rows[0].updated_at).toISOString()
          : null;
    return rows[0].state;
  }

  const seeded = seedFactory();
  await writePgState(seeded);
  return seeded;
}

let lastKnownPgUpdatedAt: string | null = null;
export function getLastKnownPgUpdatedAt(): string | null {
  return lastKnownPgUpdatedAt;
}

export async function writePgState(
  state: DatabaseState,
  opts?: { syncTables?: boolean; serialized?: string },
): Promise<void> {
  const sql = getSql();
  if (!sql) return;

  await ensurePgSchema(sql);
  const payload = opts?.serialized ?? JSON.stringify(state);
  const attemptWrite = async () =>
    (await sql`
      INSERT INTO app_state (id, state, updated_at)
      VALUES ('main', ${payload}::jsonb, NOW())
      ON CONFLICT (id)
      DO UPDATE SET state = EXCLUDED.state, updated_at = NOW()
      RETURNING updated_at
    `) as Array<{ updated_at?: string | Date }>;

  let rows: Array<{ updated_at?: string | Date }>;
  try {
    rows = await attemptWrite();
  } catch (firstErr) {
    // One automatic retry on transient Neon hiccup/timeout
    await new Promise((resolve) => setTimeout(resolve, 180));
    rows = await attemptWrite();
    if (!rows) throw firstErr;
  }

  lastWriteAt = new Date().toISOString();
  if (rows[0]?.updated_at) {
    lastKnownPgUpdatedAt =
      rows[0].updated_at instanceof Date
        ? rows[0].updated_at.toISOString()
        : new Date(rows[0].updated_at).toISOString();
  }
  lastWriteError = null;
  if (opts?.syncTables) {
    await syncNormalizedTables(sql, state);
  } else if (process.env.VERCEL !== '1') {
    void syncNormalizedTables(sql, state).catch(() => {});
  }
}

export function enqueuePgWrite(state: DatabaseState): Promise<void> {
  if (!isPgConfigured()) return Promise.resolve();
  // Capture immutable JSON snapshot immediately at enqueue time so subsequent
  // mutations or stale reads can never corrupt what gets written to Neon.
  const serialized = JSON.stringify(state);
  pendingWrite = pendingWrite
    .then(async () => {
      await writePgState(state, { serialized });
      lastWriteFailed = false;
    })
    .catch((err) => {
      lastWriteFailed = true;
      lastWriteError = err instanceof Error ? err.message : String(err);
      console.error('Neon Postgres write failed:', err);
    });
  return pendingWrite;
}

export async function flushPgWrites(): Promise<void> {
  await pendingWrite;
  if (lastWriteFailed) {
    throw new Error(lastWriteError || 'Postgres write failed.');
  }
}
