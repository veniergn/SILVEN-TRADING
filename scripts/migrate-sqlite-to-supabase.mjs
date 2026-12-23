import 'dotenv/config';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const DB_PATH = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.resolve(process.cwd(), 'data', 'silven.db');

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Faltan SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en el entorno.');
  process.exit(1);
}
if (!fs.existsSync(DB_PATH)) {
  console.error(`No se encontró la base local SQLite en: ${DB_PATH}`);
  process.exit(1);
}

// Step 1: Mandatory verified backup before migration
console.log('1/4 Creando copia de seguridad verificada antes de migrar...');
execFileSync(process.execPath, ['scripts/backup-db.mjs'], {
  cwd: process.cwd(),
  env: process.env,
  stdio: 'inherit',
});

const sqlite = new DatabaseSync(DB_PATH, { readOnly: true });
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function upsertTable(table, rows, onConflict) {
  if (!rows || rows.length === 0) {
    console.log(`  - ${table}: 0 registros`);
    return;
  }
  const { error } = await supabase.from(table).upsert(rows, { onConflict });
  if (error) {
    throw new Error(`Error migrando ${table}: ${error.message}`);
  }
  console.log(`  - ${table}: ${rows.length} registros sincronizados sin duplicados`);
}

async function main() {
  console.log('2/4 Leyendo registros de SQLite local...');
  const settings = sqlite.prepare('SELECT key, value FROM app_settings').all();
  const investors = sqlite.prepare('SELECT * FROM investors ORDER BY created_at ASC').all();
  const commissionHistory = sqlite.prepare('SELECT * FROM commission_history').all();
  const periodResults = sqlite.prepare('SELECT * FROM period_results').all();
  const periodAllocations = sqlite.prepare('SELECT * FROM period_allocations').all();
  const lockedPeriods = sqlite.prepare('SELECT * FROM locked_periods').all();
  const movements = sqlite.prepare('SELECT * FROM movements').all();
  const snapshots = sqlite.prepare('SELECT * FROM valuation_snapshots').all();
  const silvenLedger = sqlite.prepare('SELECT * FROM silven_ledger').all();
  const operations = sqlite.prepare('SELECT * FROM operations').all();
  const notifications = sqlite.prepare('SELECT * FROM notifications').all();
  const auditLog = sqlite.prepare('SELECT * FROM audit_log').all();

  const publicSettingKeys = new Set([
    'exchange_rate',
    'base_exchange_rate',
    'hyperliquid_currency',
    'last_updated_at',
  ]);
  const pinHashRow = settings.find((s) => s.key === 'admin_pin_hash');

  // Step 3: Optionally link existing Supabase Auth users (or create when --create-auth-users is passed)
  const createAuthUsers = process.argv.includes('--create-auth-users');
  const tempPassword = (process.env.MIGRATION_TEMP_PASSWORD || '').trim();
  if (createAuthUsers && tempPassword.length < 8) {
    throw new Error(
      'Al usar --create-auth-users debés definir MIGRATION_TEMP_PASSWORD (>= 8 caracteres) en el entorno.'
    );
  }

  console.log('3/4 Vinculando cuentas de Supabase Auth...');
  const { data: existingAuthList } = await supabase.auth.admin.listUsers({ perPage: 1000 });
  const authByEmail = new Map(
    (existingAuthList?.users || []).map((u) => [String(u.email || '').toLowerCase(), u.id])
  );

  const investorRows = [];
  for (const inv of investors) {
    const emailLower = String(inv.email).trim().toLowerCase();
    let authUserId = authByEmail.get(emailLower) || null;
    if (!authUserId && createAuthUsers) {
      const { data: created, error: createErr } = await supabase.auth.admin.createUser({
        email: emailLower,
        password: tempPassword,
        email_confirm: true,
        user_metadata: { name: inv.name, role: inv.role },
      });
      if (createErr) throw new Error(`Error creando Auth user para ${emailLower}: ${createErr.message}`);
      authUserId = created.user?.id || null;
      console.log(`  - Auth user creado para ${emailLower}`);
    }
    investorRows.push({
      id: inv.id,
      auth_user_id: authUserId,
      name: inv.name,
      first_name: inv.first_name,
      email: emailLower,
      role: inv.role,
      category: inv.category,
      commission_rate: inv.commission_rate,
      initial_capital_ars: inv.initial_capital_ars,
      total_contributions_ars: inv.total_contributions_ars,
      total_withdrawals_ars: inv.total_withdrawals_ars,
      finalized_balance_ars: inv.finalized_balance_ars,
      finalized_gross_gain_ars: inv.finalized_gross_gain_ars,
      finalized_fees_paid_ars: inv.finalized_fees_paid_ars,
      finalized_net_gain_ars: inv.finalized_net_gain_ars,
      high_water_mark_ars: inv.high_water_mark_ars,
      units: inv.units,
      push_enabled: inv.push_enabled === 1,
      created_at: inv.created_at,
    });
  }

  console.log('4/4 Migrando tablas a Supabase PostgreSQL en orden referencial...');
  await upsertTable(
    'app_settings',
    settings
      .filter((s) => !['admin_pin_hash', 'pin_failed_attempts', 'pin_lockout_until'].includes(s.key))
      .map((s) => ({ key: s.key, value: s.value, is_public: publicSettingKeys.has(s.key) })),
    'key'
  );

  if (pinHashRow?.value) {
    await upsertTable(
      'admin_security_state',
      [{ singleton_id: 1, admin_pin_hash: pinHashRow.value, pin_failed_attempts: 0, pin_lockout_until: null }],
      'singleton_id'
    );
  }

  await upsertTable('investors', investorRows, 'id');
  await upsertTable('commission_history', commissionHistory, 'id');
  await upsertTable('period_results', periodResults, 'id');
  await upsertTable('period_allocations', periodAllocations, 'id');
  await upsertTable('locked_periods', lockedPeriods, 'month_key');
  await upsertTable('movements', movements, 'id');
  await upsertTable(
    'valuation_snapshots',
    snapshots.map((s) => ({
      ...s,
      shares_json: typeof s.shares_json === 'string' ? JSON.parse(s.shares_json || '[]') : s.shares_json,
    })),
    'id'
  );
  await upsertTable('silven_ledger', silvenLedger, 'id');
  await upsertTable('operations', operations, 'id');
  await upsertTable(
    'notifications',
    notifications.map((n) => ({ ...n, unread: n.unread === 1 })),
    'id'
  );
  await upsertTable('audit_log', auditLog, 'id');

  console.log('\nMigración a Supabase completada exitosamente sin duplicados ni pérdida de datos.');
}

main()
  .catch((err) => {
    console.error('Error en migración:', err);
    process.exit(1);
  })
  .finally(() => {
    sqlite.close();
  });
