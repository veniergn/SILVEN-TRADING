import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const BACKUP_DIR = process.env.BACKUP_DIR
  ? path.resolve(process.env.BACKUP_DIR)
  : path.resolve(process.cwd(), 'backups');

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Faltan SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}

const TABLES = [
  'app_settings',
  'investors',
  'commission_history',
  'period_results',
  'period_allocations',
  'locked_periods',
  'movements',
  'valuation_snapshots',
  'silven_ledger',
  'operations',
  'notifications',
  'audit_log',
];

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function main() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const data = {};
  for (const table of TABLES) {
    const { data: rows, error } = await supabase.from(table).select('*');
    if (error) throw new Error(`Error exportando ${table}: ${error.message}`);
    data[table] = rows || [];
  }

  const serialized = JSON.stringify(data);
  const sha256 = crypto.createHash('sha256').update(serialized).digest('hex');
  const envelope = {
    version: 1,
    exportedAtUTC: new Date().toISOString(),
    sha256,
    tables: data,
  };

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
  const outPath = path.join(BACKUP_DIR, `supabase-backup-${stamp}.json`);
  fs.writeFileSync(outPath, JSON.stringify(envelope, null, 2), 'utf-8');
  console.log(`Backup de Supabase guardado en: ${outPath} (SHA-256: ${sha256.slice(0, 16)}...)`);
}

main().catch((err) => {
  console.error('Error en backup Supabase:', err);
  process.exit(1);
});
