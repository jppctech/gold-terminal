import { DatabaseSync, backup } from 'node:sqlite';
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

for (const file of ['.env.local', '.env']) {
  if (existsSync(file)) process.loadEnvFile(file);
}

const dir = process.env.DATA_DIR || './data';
const srcPath = join(dir, 'market.sqlite');
if (!existsSync(srcPath)) throw Error('No database to back up');

const backupDir = join(dir, 'backups');
mkdirSync(backupDir, { recursive: true });

// Open read-write when possible so SQLite can recover any uncheckpointed WAL after an unclean stop.
let db;
try {
  db = new DatabaseSync(srcPath);
  db.exec('PRAGMA busy_timeout=5000;');
} catch {
  db = new DatabaseSync(srcPath, { readOnly: true });
}

const out = join(backupDir, `${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`);
try {
  await backup(db, out);
} finally {
  db.close();
}

const verify = new DatabaseSync(out, { readOnly: true });
try {
  const check = verify.prepare('PRAGMA quick_check').get();
  if (check?.quick_check !== 'ok') {
    throw Error(`Backup verification failed: ${JSON.stringify(check)}`);
  }
} finally {
  verify.close();
}

const keep = Math.max(0, Number(process.env.BACKUP_KEEP ?? 20));
if (Number.isFinite(keep) && keep > 0) {
  const files = readdirSync(backupDir)
    .filter((name) => name.endsWith('.sqlite'))
    .map((name) => ({ name, mtime: statSync(join(backupDir, name)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  for (const stale of files.slice(keep)) {
    unlinkSync(join(backupDir, stale.name));
  }
}

console.log(out);
