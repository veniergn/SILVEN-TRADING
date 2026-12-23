import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const backupFile = process.argv[2] ? path.resolve(process.argv[2]) : '';
if (!backupFile || !fs.existsSync(backupFile)) {
  console.error('Uso: node scripts/restore-db.mjs <ruta-al-backup.db>');
  process.exit(1);
}

const targetDbPath = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.resolve(process.cwd(), 'data', 'silven.db');

// 1. Validate backup integrity before touching target DB
const checkDb = new DatabaseSync(backupFile, { readOnly: true });
try {
  const res = checkDb.prepare('PRAGMA integrity_check;').get();
  if (!res || res.integrity_check !== 'ok') {
    throw new Error(`El archivo de backup está dañado: ${JSON.stringify(res)}`);
  }
} finally {
  checkDb.close();
}

// 2. Take safety copy of current DB if it exists
fs.mkdirSync(path.dirname(targetDbPath), { recursive: true });
if (fs.existsSync(targetDbPath)) {
  const safetyPath = `${targetDbPath}.pre-restore-${Date.now()}.bak`;
  fs.copyFileSync(targetDbPath, safetyPath);
  console.log(`Copia preventiva creada en: ${safetyPath}`);
}

// 3. Remove stale WAL/SHM sidecars and copy verified backup
for (const suffix of ['-wal', '-shm']) {
  const sidecar = `${targetDbPath}${suffix}`;
  if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
}

fs.copyFileSync(backupFile, targetDbPath);

// 4. Verify restored DB
const verifyRestored = new DatabaseSync(targetDbPath, { readOnly: true });
try {
  const res = verifyRestored.prepare('PRAGMA integrity_check;').get();
  if (!res || res.integrity_check !== 'ok') {
    throw new Error(`Falló la verificación tras restaurar: ${JSON.stringify(res)}`);
  }
  const count = verifyRestored.prepare('SELECT COUNT(*) as c FROM investors').get();
  console.log(`Base restaurada y verificada en: ${targetDbPath} (inversores: ${count?.c ?? 0})`);
} finally {
  verifyRestored.close();
}
