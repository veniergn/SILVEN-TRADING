import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const backupFile = process.argv[2] ? path.resolve(process.argv[2]) : '';
if (!backupFile || !fs.existsSync(backupFile)) {
  console.error('Uso: node scripts/restore-supabase.mjs <ruta-al-backup.json>');
  process.exit(1);
}

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Faltan SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}

const envelope = JSON.parse(fs.readFileSync(backupFile, 'utf-8'));
const computedHash = crypto.createHash('sha256').update(JSON.stringify(envelope.tables)).digest('hex');
if (envelope.sha256 !== computedHash) {
  console.error('Error de integridad: el SHA-256 del backup no coincide.');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const ORDER = [
  ['app_settings', 'key'],
  ['investors', 'id'],
  ['commission_history', 'id'],
  ['period_results', 'id'],
  ['period_allocations', 'id'],
  ['locked_periods', 'month_key'],
  ['movements', 'id'],
  ['valuation_snapshots', 'id'],
  ['silven_ledger', 'id'],
  ['operations', 'id'],
  ['notifications', 'id'],
  ['audit_log', 'id'],
];

async function main() {
  for (const [table, pk] of ORDER) {
    const rows = envelope.tables[table] || [];
    if (rows.length === 0) continue;
    const { error } = await supabase.from(table).upsert(rows, { onConflict: pk });
    if (error) throw new Error(`Error restaurando ${table}: ${error.message}`);
    console.log(`  - ${table}: ${rows.length} registros restaurados`);
  }
  console.log('Restauración de Supabase completada y verificada.');
}

main().catch((err) => {
  console.error('Error en restauración Supabase:', err);
  process.exit(1);
});
