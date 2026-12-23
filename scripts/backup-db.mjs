import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dbPath = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.resolve(process.cwd(), 'data', 'silven.db');

const backupsDir = process.env.BACKUP_DIR
  ? path.resolve(process.env.BACKUP_DIR)
  : path.resolve(process.cwd(), 'backups');

if (!fs.existsSync(dbPath)) {
  console.error(`No se encontró la base de datos en: ${dbPath}`);
  process.exit(1);
}

fs.mkdirSync(backupsDir, { recursive: true });

const stamp = new Date()
  .toISOString()
  .replace(/[:.]/g, '-')
  .replace('T', '_')
  .slice(0, 19);
const backupFile = path.join(backupsDir, `silven-backup-${stamp}.db`);

const db = new DatabaseSync(dbPath);
try {
  const escapedTarget = backupFile.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escapedTarget}';`);
} finally {
  db.close();
}

const verifyDb = new DatabaseSync(backupFile, { readOnly: true });
try {
  const check = verifyDb.prepare('PRAGMA integrity_check;').get();
  if (!check || check.integrity_check !== 'ok') {
    throw new Error(`Falló integrity_check en el backup: ${JSON.stringify(check)}`);
  }
} finally {
  verifyDb.close();
}

const stats = fs.statSync(backupFile);
console.log(`Backup verificado creado en: ${backupFile} (${stats.size} bytes)`);
