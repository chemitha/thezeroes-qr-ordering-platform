import crypto from 'node:crypto';
import type { UserRole } from '../src/shared/types.js';

const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');
let warnedMissingSessionSecret = false;

export function isSessionSecretExplicitlyConfigured(): boolean {
  const configured = process.env.SESSION_SECRET?.trim();
  return Boolean(configured && configured.length >= 16);
}

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) return configured;
  if (!warnedMissingSessionSecret && (process.env.NODE_ENV === 'production' || process.env.VERCEL === '1')) {
    warnedMissingSessionSecret = true;
    console.warn(
      '[security] SESSION_SECRET is not set (or <16 chars). Set SESSION_SECRET in production instead of relying on fallback derivation.'
    );
  }
  const dbSeed = process.env.DATABASE_URL?.trim();
  if (dbSeed) {
    return crypto.createHash('sha256').update(`thezeroes-session:${dbSeed}`).digest('hex');
  }
  return EPHEMERAL_FALLBACK_SECRET;
}

export function hashPassword(password: string): string {
  if (!password || password.length < 4) {
    throw new Error('Password must be at least 4 characters long.');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const original = Buffer.from(originalHex, 'hex');
    if (derived.length !== original.length) return false;
    return crypto.timingSafeEqual(derived, original);
  } catch {
    return false;
  }
}

export interface TokenPayload {
  userId: string;
  restaurantId: string | null;
  role: UserRole;
  saPasskeyVerifiedAt?: number;
  exp: number;
}

export function signToken(
  payload: Omit<TokenPayload, 'exp'>,
  ttlSeconds = 60 * 60 * 24,
): string {
  const fullPayload: TokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyToken(token: string): TokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  try {
    const expectedSig = crypto
      .createHmac('sha256', getSessionSecret())
      .update(encoded)
      .digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as TokenPayload;
    if (!parsed.userId || !parsed.role || typeof parsed.exp !== 'number') {
      return null;
    }
    if (parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface TableAccessTokenPayload {
  kind: 'table_access';
  sessionId: string;
  restaurantId: string;
  tableId: string;
  guestDeviceId: string;
  exp: number;
}

export function signTableAccessToken(
  payload: Omit<TableAccessTokenPayload, 'kind' | 'exp'>,
  ttlSeconds = 60 * 60 * 12,
): string {
  const fullPayload: TableAccessTokenPayload = {
    kind: 'table_access',
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyTableAccessToken(token: string): TableAccessTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  try {
    const expectedSig = crypto
      .createHmac('sha256', getSessionSecret())
      .update(encoded)
      .digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as TableAccessTokenPayload;
    if (
      parsed.kind !== 'table_access' ||
      !parsed.sessionId ||
      !parsed.restaurantId ||
      !parsed.tableId ||
      !parsed.guestDeviceId ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function signTableInviteToken(payload: {
  sessionId: string;
  restaurantId: string;
  tableId: string;
  code: string;
}): string {
  const input = `${payload.sessionId}:${payload.restaurantId}:${payload.tableId}:${payload.code}`;
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(input)
    .digest('base64url')
    .slice(0, 16);
}

export function verifyCompactTableInviteToken(
  token: string,
  expected: {
    sessionId: string;
    restaurantId: string;
    tableId: string;
    code: string;
  },
): boolean {
  if (!token || typeof token !== 'string' || token.length !== 16) return false;
  try {
    const expectedTag = signTableInviteToken(expected);
    const a = Buffer.from(token, 'utf8');
    const b = Buffer.from(expectedTag, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export interface AdminPreviewTokenPayload {
  kind: 'admin_preview';
  restaurantId: string;
  userId: string;
  exp: number;
}

export function signAdminPreviewToken(
  payload: Omit<AdminPreviewTokenPayload, 'kind' | 'exp'>,
  ttlSeconds = 60 * 60 * 2,
): string {
  const fullPayload: AdminPreviewTokenPayload = {
    kind: 'admin_preview',
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyAdminPreviewToken(token: string): AdminPreviewTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  try {
    const expectedSig = crypto
      .createHmac('sha256', getSessionSecret())
      .update(encoded)
      .digest('base64url');
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as AdminPreviewTokenPayload;
    if (
      parsed.kind !== 'admin_preview' ||
      !parsed.restaurantId ||
      !parsed.userId ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
