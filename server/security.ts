import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

export const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const ADMIN_INACTIVITY_MS = 5 * 60 * 1000; // 5 minutes
export const PIN_MAX_ATTEMPTS = 5;
export const PIN_LOCKOUT_MS = 5 * 60 * 1000; // 5 minutes temporary lockout
export const LOGIN_MAX_ATTEMPTS = 5;
export const LOGIN_LOCKOUT_MS = 5 * 60 * 1000; // 5 minutes temporary lockout

export interface SessionRecord {
  token: string;
  investorId: string;
  role: 'admin' | 'investor';
  createdAt: number;
  expiresAt: number;
  adminUnlockedAt: number | null;
  adminLastActivityAt: number | null;
}

interface LoginAttemptState {
  attempts: number;
  lockoutUntil: number;
}

const loginAttempts = new Map<string, LoginAttemptState>();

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

export function checkLoginRateLimit(key: string): { blocked: boolean; remainingSeconds: number } {
  const state = loginAttempts.get(key);
  if (!state) return { blocked: false, remainingSeconds: 0 };
  const now = Date.now();
  if (state.lockoutUntil > now) {
    return { blocked: true, remainingSeconds: Math.ceil((state.lockoutUntil - now) / 1000) };
  }
  if (state.lockoutUntil > 0 && state.lockoutUntil <= now) {
    loginAttempts.delete(key);
  }
  return { blocked: false, remainingSeconds: 0 };
}

export function recordLoginFailure(key: string): { locked: boolean; remainingAttempts: number; remainingSeconds: number } {
  const now = Date.now();
  const prev = loginAttempts.get(key) || { attempts: 0, lockoutUntil: 0 };
  const attempts = prev.attempts + 1;
  if (attempts >= LOGIN_MAX_ATTEMPTS) {
    loginAttempts.set(key, { attempts: 0, lockoutUntil: now + LOGIN_LOCKOUT_MS });
    return {
      locked: true,
      remainingAttempts: 0,
      remainingSeconds: Math.ceil(LOGIN_LOCKOUT_MS / 1000),
    };
  }
  loginAttempts.set(key, { attempts, lockoutUntil: 0 });
  return {
    locked: false,
    remainingAttempts: LOGIN_MAX_ATTEMPTS - attempts,
    remainingSeconds: 0,
  };
}

export function clearLoginFailures(key: string): void {
  loginAttempts.delete(key);
}

export function createSession(
  db: DatabaseSync,
  investorId: string,
  role: 'admin' | 'investor'
): SessionRecord {
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  const nonce = crypto.randomBytes(24).toString('hex');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`${investorId}:${nonce}`)
    .digest('hex');
  const token = `${nonce}.${sig}`;

  // Prune expired sessions opportunistically
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
  db.prepare(
    `INSERT INTO sessions (token, investor_id, role, created_at, expires_at, admin_unlocked_at, admin_last_activity_at)
     VALUES (?, ?, ?, ?, ?, NULL, NULL)`
  ).run(token, investorId, role, now, expiresAt);

  return {
    token,
    investorId,
    role,
    createdAt: now,
    expiresAt,
    adminUnlockedAt: null,
    adminLastActivityAt: null,
  };
}

export function getSession(db: DatabaseSync, token: string | undefined): SessionRecord | null {
  if (!token) return null;
  const now = Date.now();
  const row = db
    .prepare(
      `SELECT token, investor_id, role, created_at, expires_at, admin_unlocked_at, admin_last_activity_at
       FROM sessions WHERE token = ?`
    )
    .get(token) as
    | {
        token: string;
        investor_id: string;
        role: 'admin' | 'investor';
        created_at: number;
        expires_at: number;
        admin_unlocked_at: number | null;
        admin_last_activity_at: number | null;
      }
    | undefined;

  if (!row) return null;
  if (row.expires_at <= now) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }

  const rec: SessionRecord = {
    token: row.token,
    investorId: row.investor_id,
    role: row.role,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    adminUnlockedAt: row.admin_unlocked_at,
    adminLastActivityAt: row.admin_last_activity_at,
  };

  // Enforce automatic 5-minute administrative inactivity expiration
  if (rec.adminUnlockedAt && rec.adminLastActivityAt) {
    if (now - rec.adminLastActivityAt > ADMIN_INACTIVITY_MS) {
      rec.adminUnlockedAt = null;
      rec.adminLastActivityAt = null;
      db.prepare(
        'UPDATE sessions SET admin_unlocked_at = NULL, admin_last_activity_at = NULL WHERE token = ?'
      ).run(token);
    }
  }
  return rec;
}

export function touchAdminSession(db: DatabaseSync, rec: SessionRecord): boolean {
  if (rec.role !== 'admin' || !rec.adminUnlockedAt || !rec.adminLastActivityAt) {
    return false;
  }
  const now = Date.now();
  if (now - rec.adminLastActivityAt > ADMIN_INACTIVITY_MS) {
    rec.adminUnlockedAt = null;
    rec.adminLastActivityAt = null;
    db.prepare(
      'UPDATE sessions SET admin_unlocked_at = NULL, admin_last_activity_at = NULL WHERE token = ?'
    ).run(rec.token);
    return false;
  }
  rec.adminLastActivityAt = now;
  db.prepare('UPDATE sessions SET admin_last_activity_at = ? WHERE token = ?').run(now, rec.token);
  return true;
}

export function unlockAdminSession(db: DatabaseSync, rec: SessionRecord): void {
  const now = Date.now();
  rec.adminUnlockedAt = now;
  rec.adminLastActivityAt = now;
  db.prepare(
    'UPDATE sessions SET admin_unlocked_at = ?, admin_last_activity_at = ? WHERE token = ?'
  ).run(now, now, rec.token);
}

export function lockAdminSession(db: DatabaseSync, rec: SessionRecord): void {
  rec.adminUnlockedAt = null;
  rec.adminLastActivityAt = null;
  db.prepare(
    'UPDATE sessions SET admin_unlocked_at = NULL, admin_last_activity_at = NULL WHERE token = ?'
  ).run(rec.token);
}

export function revokeSession(db: DatabaseSync, token: string): void {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function getAdminRemainingSeconds(rec: SessionRecord | null): number {
  if (!rec || !rec.adminUnlockedAt || !rec.adminLastActivityAt) return 0;
  const remaining = ADMIN_INACTIVITY_MS - (Date.now() - rec.adminLastActivityAt);
  return remaining > 0 ? Math.ceil(remaining / 1000) : 0;
}
