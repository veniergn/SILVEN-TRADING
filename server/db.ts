import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashSecret } from './security.ts';

const DEFAULT_DATA_DIR = path.resolve(process.cwd(), 'data');

export const BASE_EXCHANGE_RATE =
  Number(process.env.INITIAL_EXCHANGE_RATE) > 0
    ? Number(process.env.INITIAL_EXCHANGE_RATE)
    : 2500000 / 1400; // 1785.7142857142858 ARS/USDT

let dbInstance: DatabaseSync | null = null;

export function getDbPath(): string {
  return process.env.DB_PATH
    ? path.resolve(process.env.DB_PATH)
    : path.join(DEFAULT_DATA_DIR, 'silven.db');
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  const dbPath = getDbPath();
  const dbDir = path.dirname(dbPath);
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  bootstrapEmptyDatabase(db);
  dbInstance = db;
  return db;
}

export function runInTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback error
    }
    throw err;
  }
}

export function getSetting(db: DatabaseSync, key: string, fallback = ''): string {
  const row = db
    .prepare('SELECT value FROM app_settings WHERE key = ?')
    .get(key) as { value: string } | undefined;
  return row ? row.value : fallback;
}

export function setSetting(db: DatabaseSync, key: string, value: string): void {
  db.prepare(
    'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, value);
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS investors (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      first_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'investor')),
      category TEXT NOT NULL CHECK (category IN ('founder', 'external')),
      commission_rate REAL NOT NULL DEFAULT 60,
      initial_capital_ars REAL NOT NULL,
      total_contributions_ars REAL NOT NULL,
      total_withdrawals_ars REAL NOT NULL DEFAULT 0,
      finalized_balance_ars REAL NOT NULL,
      finalized_gross_gain_ars REAL NOT NULL DEFAULT 0,
      finalized_fees_paid_ars REAL NOT NULL DEFAULT 0,
      finalized_net_gain_ars REAL NOT NULL DEFAULT 0,
      high_water_mark_ars REAL NOT NULL,
      units REAL NOT NULL,
      push_enabled INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      investor_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'investor')),
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      admin_unlocked_at INTEGER,
      admin_last_activity_at INTEGER,
      FOREIGN KEY (investor_id) REFERENCES investors(id)
    );

    CREATE TABLE IF NOT EXISTS idempotency_keys (
      key TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      response_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS commission_history (
      id TEXT PRIMARY KEY,
      investor_id TEXT NOT NULL,
      old_rate REAL NOT NULL,
      new_rate REAL NOT NULL,
      note TEXT NOT NULL,
      changed_at TEXT NOT NULL,
      FOREIGN KEY (investor_id) REFERENCES investors(id)
    );

    CREATE TABLE IF NOT EXISTS period_results (
      id TEXT PRIMARY KEY,
      month_key TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('balance_diff', 'direct_net')),
      currency TEXT NOT NULL CHECK (currency IN ('USDT', 'USDC')),
      previous_balance_crypto REAL NOT NULL,
      current_balance_crypto REAL NOT NULL,
      contributions_ars REAL NOT NULL DEFAULT 0,
      withdrawals_ars REAL NOT NULL DEFAULT 0,
      exchange_rate REAL NOT NULL,
      net_result_crypto REAL NOT NULL,
      net_result_ars REAL NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('provisional', 'closed')),
      notes TEXT NOT NULL DEFAULT '',
      proof_image TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS period_allocations (
      id TEXT PRIMARY KEY,
      period_id TEXT NOT NULL,
      investor_id TEXT NOT NULL,
      share_pct REAL NOT NULL,
      gross_gain_ars REAL NOT NULL,
      estimated_fee_ars REAL NOT NULL,
      net_gain_ars REAL NOT NULL,
      FOREIGN KEY (period_id) REFERENCES period_results(id),
      FOREIGN KEY (investor_id) REFERENCES investors(id)
    );

    CREATE TABLE IF NOT EXISTS locked_periods (
      month_key TEXT PRIMARY KEY,
      closed_at TEXT NOT NULL,
      total_net_result_ars REAL NOT NULL,
      total_commissions_ars REAL NOT NULL,
      investors_equity_ars REAL NOT NULL,
      hyperliquid_balance_ars REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS movements (
      id TEXT PRIMARY KEY,
      investor_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      icon TEXT NOT NULL,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL,
      amount_ars REAL NOT NULL,
      resulting_balance_ars REAL NOT NULL,
      movement_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'final',
      valuation_before_ars REAL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (investor_id) REFERENCES investors(id)
    );

    CREATE TABLE IF NOT EXISTS valuation_snapshots (
      id TEXT PRIMARY KEY,
      snapshot_date TEXT NOT NULL,
      event_type TEXT NOT NULL,
      description TEXT NOT NULL,
      investors_equity_ars REAL NOT NULL,
      hyperliquid_balance_ars REAL NOT NULL,
      nav_per_unit REAL NOT NULL,
      shares_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS silven_ledger (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('generated', 'liquidated', 'withdrawn', 'reinvested')),
      title TEXT NOT NULL,
      month_key TEXT,
      amount_ars REAL NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS operations (
      id TEXT PRIMARY KEY,
      asset TEXT NOT NULL,
      icon TEXT NOT NULL,
      date_label TEXT NOT NULL,
      time_label TEXT NOT NULL,
      type_label TEXT NOT NULL,
      status TEXT NOT NULL,
      capital_ars REAL NOT NULL,
      result_ars REAL NOT NULL,
      result_pct REAL NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      investor_id TEXT NOT NULL,
      icon TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      time_label TEXT NOT NULL,
      unread INTEGER NOT NULL DEFAULT 1,
      tone TEXT NOT NULL DEFAULT 'positive',
      created_at TEXT NOT NULL,
      FOREIGN KEY (investor_id) REFERENCES investors(id)
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id TEXT PRIMARY KEY,
      action TEXT NOT NULL,
      title TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      date_label TEXT NOT NULL,
      author TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
}

/**
 * Initializes settings and optional initial admin account strictly from environment variables
 * when starting against an empty database. Never embeds fixed passwords, PINs, or private
 * investor data in source code, and preserves existing database records untouched.
 */
function bootstrapEmptyDatabase(db: DatabaseSync): void {
  const existingPin = getSetting(db, 'admin_pin_hash');
  if (!existingPin) {
    const envPin = (process.env.ADMIN_CONTROL_PIN || '').trim();
    if (/^\d{4}$/.test(envPin)) {
      setSetting(db, 'admin_pin_hash', hashSecret(envPin));
      setSetting(db, 'pin_failed_attempts', '0');
      setSetting(db, 'pin_lockout_until', '0');
    } else {
      console.warn(
        '[SILVEN SECURITY] ADMIN_CONTROL_PIN no está configurado (4 dígitos). El panel de Administración permanecerá bloqueado hasta configurarlo.'
      );
    }
  }

  const existingRate = getSetting(db, 'exchange_rate');
  if (!existingRate) {
    const nowIso = new Date().toISOString();
    setSetting(db, 'exchange_rate', String(BASE_EXCHANGE_RATE));
    setSetting(db, 'base_exchange_rate', String(BASE_EXCHANGE_RATE));
    setSetting(db, 'hyperliquid_currency', 'USDT');
    setSetting(db, 'last_updated_at', nowIso);
    setSetting(db, 'silven_pending_commissions_ars', '0');
    setSetting(db, 'silven_liquidated_commissions_ars', '0');
    setSetting(db, 'silven_withdrawn_commissions_ars', '0');
    setSetting(db, 'silven_reinvested_commissions_ars', '0');
  }

  const countRow = db.prepare('SELECT COUNT(*) as c FROM investors').get() as { c: number };
  if (countRow.c > 0) return;

  const adminEmail = (process.env.INITIAL_ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = (process.env.INITIAL_ADMIN_PASSWORD || '').trim();
  const adminName = (process.env.INITIAL_ADMIN_NAME || 'Administrador').trim();
  const adminCapital = Number(process.env.INITIAL_ADMIN_CAPITAL_ARS) || 0;

  if (!adminEmail || adminPassword.length < 8) {
    console.warn(
      '[SILVEN SECURITY] Base de datos sin usuarios. Configurá INITIAL_ADMIN_EMAIL e INITIAL_ADMIN_PASSWORD (>= 8 caracteres) en las variables de entorno para inicializar el administrador.'
    );
    return;
  }

  runInTransaction(db, () => {
    const nowIso = new Date().toISOString();
    const firstName = adminName.split(' ')[0] || 'Administrador';
    const passwordHash = hashSecret(adminPassword);

    db.prepare(`
      INSERT INTO investors (
        id, name, first_name, email, password_hash, role, category, commission_rate,
        initial_capital_ars, total_contributions_ars, total_withdrawals_ars,
        finalized_balance_ars, finalized_gross_gain_ars, finalized_fees_paid_ars, finalized_net_gain_ars,
        high_water_mark_ars, units, push_enabled, created_at
      ) VALUES (?, ?, ?, ?, ?, 'admin', 'founder', 0, ?, ?, 0, ?, 0, 0, 0, ?, ?, 1, ?)
    `).run(
      'admin-primary',
      adminName,
      firstName,
      adminEmail,
      passwordHash,
      adminCapital,
      adminCapital,
      adminCapital,
      adminCapital,
      adminCapital,
      nowIso
    );

    db.prepare(`
      INSERT INTO audit_log (id, action, title, details, date_label, author, created_at)
      VALUES (?, 'FONDO', 'Inicialización segura de plataforma', 'Cuenta administradora inicializada desde variables de entorno.', ?, 'Sistema', ?)
    `).run(`aud-init-${Date.now()}`, nowIso.slice(0, 10), nowIso);
  });
}
