import crypto from 'node:crypto';

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

export const ADMIN_INACTIVITY_MS = 5 * 60 * 1000; // 5 minutes
export const PIN_MAX_ATTEMPTS = 5;
export const PIN_LOCKOUT_MS = 5 * 60 * 1000; // 5 minutes temporary lockout

export interface SessionRecord {
  token: string;
  investorId: string;
  role: 'admin' | 'investor';
  createdAt: number;
  adminUnlockedAt: number | null;
  adminLastActivityAt: number | null;
}

const activeSessions = new Map<string, SessionRecord>();

export function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(secret: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const expected = Buffer.from(keyHex, 'hex');
    const actual = crypto.scryptSync(secret, salt, 64);
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function createSession(investorId: string, role: 'admin' | 'investor'): SessionRecord {
  const nonce = crypto.randomBytes(24).toString('hex');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`${investorId}:${nonce}`)
    .digest('hex');
  const token = `${nonce}.${sig}`;
  const record: SessionRecord = {
    token,
    investorId,
    role,
    createdAt: Date.now(),
    adminUnlockedAt: null,
    adminLastActivityAt: null,
  };
  activeSessions.set(token, record);
  return record;
}

export function getSession(token: string | undefined): SessionRecord | null {
  if (!token) return null;
  const rec = activeSessions.get(token);
  if (!rec) return null;

  // Enforce automatic 5-minute administrative inactivity expiration
  if (rec.adminUnlockedAt && rec.adminLastActivityAt) {
    if (Date.now() - rec.adminLastActivityAt > ADMIN_INACTIVITY_MS) {
      rec.adminUnlockedAt = null;
      rec.adminLastActivityAt = null;
    }
  }
  return rec;
}

export function touchAdminSession(rec: SessionRecord): boolean {
  if (rec.role !== 'admin' || !rec.adminUnlockedAt || !rec.adminLastActivityAt) {
    return false;
  }
  if (Date.now() - rec.adminLastActivityAt > ADMIN_INACTIVITY_MS) {
    rec.adminUnlockedAt = null;
    rec.adminLastActivityAt = null;
    return false;
  }
  rec.adminLastActivityAt = Date.now();
  return true;
}

export function unlockAdminSession(rec: SessionRecord): void {
  const now = Date.now();
  rec.adminUnlockedAt = now;
  rec.adminLastActivityAt = now;
}

export function lockAdminSession(rec: SessionRecord): void {
  rec.adminUnlockedAt = null;
  rec.adminLastActivityAt = null;
}

export function revokeSession(token: string): void {
  activeSessions.delete(token);
}

export function getAdminRemainingSeconds(rec: SessionRecord | null): number {
  if (!rec || !rec.adminUnlockedAt || !rec.adminLastActivityAt) return 0;
  const remaining = ADMIN_INACTIVITY_MS - (Date.now() - rec.adminLastActivityAt);
  return remaining > 0 ? Math.ceil(remaining / 1000) : 0;
}
