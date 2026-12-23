import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashSecret } from './security.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'silven.db');

export const BASE_EXCHANGE_RATE = 2500000 / 1400; // 1785.7142857142858 ARS/USDT

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  seedInitialDataIfEmpty(db);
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

function seedInitialDataIfEmpty(db: DatabaseSync): void {
  const existingPin = getSetting(db, 'admin_pin_hash');
  if (!existingPin) {
    const initialPin = (process.env.ADMIN_CONTROL_PIN || '2600').trim();
    setSetting(db, 'admin_pin_hash', hashSecret(initialPin));
    setSetting(db, 'pin_failed_attempts', '0');
    setSetting(db, 'pin_lockout_until', '0');
  }

  const countRow = db.prepare('SELECT COUNT(*) as c FROM investors').get() as { c: number };
  if (countRow.c > 0) return;

  runInTransaction(db, () => {
    const nowIso = '2026-12-23T12:00:00.000Z';
    setSetting(db, 'exchange_rate', String(BASE_EXCHANGE_RATE));
    setSetting(db, 'base_exchange_rate', String(BASE_EXCHANGE_RATE));
    setSetting(db, 'hyperliquid_currency', 'USDT');
    setSetting(db, 'last_updated_at', nowIso);
    setSetting(db, 'silven_pending_commissions_ars', '0');
    setSetting(db, 'silven_liquidated_commissions_ars', '0');
    setSetting(db, 'silven_withdrawn_commissions_ars', '0');
    setSetting(db, 'silven_reinvested_commissions_ars', '0');

    const defaultPasswordHash = hashSecret('Silven2026*');

    const insertInv = db.prepare(`
      INSERT INTO investors (
        id, name, first_name, email, password_hash, role, category, commission_rate,
        initial_capital_ars, total_contributions_ars, total_withdrawals_ars,
        finalized_balance_ars, finalized_gross_gain_ars, finalized_fees_paid_ars, finalized_net_gain_ars,
        high_water_mark_ars, units, push_enabled, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    // Silvina: $1.000.000 ARS (40%), Socio fundador, 0% fee
    insertInv.run(
      'silvina',
      'Silvina Gómez',
      'Silvina',
      'silvina@silventrading.com',
      defaultPasswordHash,
      'investor',
      'founder',
      0,
      1000000,
      1000000,
      0,
      1000000,
      0,
      0,
      0,
      1000000,
      1000000,
      1,
      '2026-12-01T10:00:00.000Z'
    );

    // Gastón: $1.500.000 ARS (60%), Socio fundador, 0% fee, autorizado como administrador
    insertInv.run(
      'gaston',
      'Gastón',
      'Gastón',
      'admin@silventrading.com',
      defaultPasswordHash,
      'admin',
      'founder',
      0,
      1500000,
      1500000,
      0,
      1500000,
      0,
      0,
      0,
      1500000,
      1500000,
      1,
      '2026-12-01T10:00:00.000Z'
    );

    // Initial provisional weekly result (+120 USDT = +$214.285,71 ARS -> Silvina +$85.714,29 / Gastón +$128.571,43)
    const initialGainARS = 120 * BASE_EXCHANGE_RATE;
    db.prepare(`
      INSERT INTO period_results (
        id, month_key, start_date, end_date, mode, currency,
        previous_balance_crypto, current_balance_crypto, contributions_ars, withdrawals_ars,
        exchange_rate, net_result_crypto, net_result_ars, status, notes, proof_image, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'per-init-1',
      '2026-12',
      '2026-12-01',
      '2026-12-22',
      'balance_diff',
      'USDT',
      1400,
      1520,
      0,
      0,
      BASE_EXCHANGE_RATE,
      120,
      Math.round(initialGainARS * 100) / 100,
      'provisional',
      'Resultado acumulado semanal cuenta común Hyperliquid',
      null,
      '2026-12-22T18:00:00.000Z'
    );

    const insertAlloc = db.prepare(`
      INSERT INTO period_allocations (id, period_id, investor_id, share_pct, gross_gain_ars, estimated_fee_ars, net_gain_ars)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insertAlloc.run('alloc-init-s', 'per-init-1', 'silvina', 40, 85714.29, 0, 85714.29);
    insertAlloc.run('alloc-init-g', 'per-init-1', 'gaston', 60, 128571.43, 0, 128571.43);

    // Initial valuation snapshot
    db.prepare(`
      INSERT INTO valuation_snapshots (
        id, snapshot_date, event_type, description, investors_equity_ars, hyperliquid_balance_ars,
        nav_per_unit, shares_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'snap-init-1',
      '2026-12-01',
      'inicio',
      'Constitución del capital común inicial en Hyperliquid (1.400 USDT)',
      2500000,
      2500000,
      1,
      JSON.stringify([
        { investorId: 'silvina', name: 'Silvina Gómez', sharePct: 40, balanceARS: 1000000 },
        { investorId: 'gaston', name: 'Gastón', sharePct: 60, balanceARS: 1500000 },
      ]),
      '2026-12-01T10:00:00.000Z'
    );

    // Preserve initial movements for Silvina and Gastón
    const insertMov = db.prepare(`
      INSERT INTO movements (
        id, investor_id, kind, icon, title, subtitle, amount_ars, resulting_balance_ars,
        movement_date, status, valuation_before_ars, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertMov.run(
      'mov-s-1',
      'silvina',
      'ganancia',
      'trending_up',
      'Resultado semanal provisional',
      '22 Dic 2026 · +48 USDT (cuota 40% · Provisional)',
      85714.29,
      1085714.29,
      '2026-12-22',
      'provisional',
      2500000,
      '2026-12-22T18:00:00.000Z'
    );
    insertMov.run(
      'mov-s-2',
      'silvina',
      'aporte',
      'account_balance_wallet',
      'Aporte inicial de capital',
      '01 Dic 2026 · Participación 40% (Socio fundador)',
      1000000,
      1000000,
      '2026-12-01',
      'final',
      0,
      '2026-12-01T10:00:00.000Z'
    );
    insertMov.run(
      'mov-g-1',
      'gaston',
      'ganancia',
      'trending_up',
      'Resultado semanal provisional',
      '22 Dic 2026 · +72 USDT (cuota 60% · Provisional)',
      128571.43,
      1628571.43,
      '2026-12-22',
      'provisional',
      2500000,
      '2026-12-22T18:00:00.000Z'
    );
    insertMov.run(
      'mov-g-2',
      'gaston',
      'aporte',
      'account_balance_wallet',
      'Aporte inicial de capital',
      '01 Dic 2026 · Participación 60% (Socio fundador)',
      1500000,
      1500000,
      '2026-12-01',
      'final',
      0,
      '2026-12-01T10:00:00.000Z'
    );

    // Preserve existing 8 operations
    const insertOp = db.prepare(`
      INSERT INTO operations (id, asset, icon, date_label, time_label, type_label, status, capital_ars, result_ars, result_pct, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const ops: [string, string, string, string, string, string, string, number, number, number, string][] = [
      ['op-1', 'Bitcoin — BTC', 'currency_bitcoin', '22 Dic 2026', '14:35', 'Compra Spot', 'Cerrada', 450000, 28800, 6.4, '2026-12-22T14:35:00Z'],
      ['op-2', 'S&P 500', 'monitoring', '20 Dic 2026', '11:20', 'Compra Índice', 'Cerrada', 380000, 16340, 4.3, '2026-12-20T11:20:00Z'],
      ['op-3', 'Nasdaq 100', 'candlestick_chart', '18 Dic 2026', '16:05', 'Compra Futuros', 'Cerrada', 320000, 18560, 5.8, '2026-12-18T16:05:00Z'],
      ['op-4', 'Petróleo — WTI', 'oil_barrel', '16 Dic 2026', '10:15', 'Venta Corta', 'Cerrada', 210000, -3885, -1.85, '2026-12-16T10:15:00Z'],
      ['op-5', 'Oro', 'diamond', '14 Dic 2026', '13:40', 'Compra XAU', 'Cerrada', 290000, 11020, 3.8, '2026-12-14T13:40:00Z'],
      ['op-6', 'Acciones estadounidenses', 'apartment', '11 Dic 2026', '15:10', 'Compra NVDA', 'Cerrada', 260000, 10920, 4.2, '2026-12-11T15:10:00Z'],
      ['op-7', 'HYPE', 'bolt', '23 Dic 2026', '09:05', 'Compra Spot', 'Abierta', 180000, 2520, 1.4, '2026-12-23T09:05:00Z'],
      ['op-8', 'Otros activos', 'token', '09 Dic 2026', '17:45', 'Compra ETH/USDT', 'Cerrada', 150000, 1439.29, 0.96, '2026-12-09T17:45:00Z'],
    ];
    for (const op of ops) {
      insertOp.run(...op);
    }

    // Notifications (scoped strictly per investor!)
    const insertNotif = db.prepare(`
      INSERT INTO notifications (id, investor_id, icon, title, message, time_label, unread, tone, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertNotif.run(
      'notif-s-1',
      'silvina',
      'account_balance_wallet',
      'Se actualizó el saldo de tu inversión',
      'Tu saldo provisional actual es de $1.085.714,29 ARS (+8,57%).',
      'Hace 15 minutos',
      1,
      'positive',
      '2026-12-22T18:05:00Z'
    );
    insertNotif.run(
      'notif-s-2',
      'silvina',
      'description',
      'Cuenta común Hyperliquid actualizada',
      'Se registró el resultado semanal provisional de Diciembre 2026.',
      '22 Dic 2026',
      1,
      'positive',
      '2026-12-22T18:00:00Z'
    );
    insertNotif.run(
      'notif-s-3',
      'silvina',
      'add_card',
      'Se registró tu aporte inicial',
      'Aporte inicial acreditado por $1.000.000,00 ARS (participación 40%).',
      '01 Dic 2026',
      0,
      'neutral',
      '2026-12-01T10:05:00Z'
    );
    insertNotif.run(
      'notif-g-1',
      'gaston',
      'account_balance_wallet',
      'Se actualizó el saldo de tu inversión',
      'Tu saldo provisional actual es de $1.628.571,43 ARS (+8,57%).',
      'Hace 15 minutos',
      1,
      'positive',
      '2026-12-22T18:05:00Z'
    );
    insertNotif.run(
      'notif-g-2',
      'gaston',
      'add_card',
      'Se registró tu aporte inicial',
      'Aporte inicial acreditado por $1.500.000,00 ARS (participación 60%).',
      '01 Dic 2026',
      0,
      'neutral',
      '2026-12-01T10:05:00Z'
    );

    // Audit Log (NO administrator personal name!)
    const insertAudit = db.prepare(`
      INSERT INTO audit_log (id, action, title, details, date_label, author, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insertAudit.run(
      'aud-1',
      'RESULTADO',
      'Resultado semanal +120 USDT distribuido (Provisional)',
      'Saldo Hyperliquid: 1.400 -> 1.520 USDT. Participaciones 40% / 60%.',
      '22 Dic 2026',
      'Administrador',
      '2026-12-22T18:00:00Z'
    );
    insertAudit.run(
      'aud-2',
      'TIPO_CAMBIO',
      'TC inicial registrado en $1.785,71 ARS/USDT',
      'Capital común inicial: $2.500.000 ARS = 1.400 USDT.',
      '01 Dic 2026',
      'Administrador',
      '2026-12-01T10:01:00Z'
    );
    insertAudit.run(
      'aud-3',
      'FONDO',
      'Apertura cuenta común Hyperliquid ($2.500.000 ARS)',
      'Dos socios fundadores registrados con 0% comisión de gestión.',
      '01 Dic 2026',
      'Administrador',
      '2026-12-01T10:00:00Z'
    );
  });
}
