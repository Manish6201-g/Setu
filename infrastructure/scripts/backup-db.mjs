#!/usr/bin/env node
/**
 * SHASTRA 2027 — Automated Database Backup Utility
 * - SQLite mode: safe online snapshot via `VACUUM INTO` (no locking corruption!)
 * - PostgreSQL (Supabase) mode: prints/runs verified `pg_dump` snapshot command
 *
 * Usage:
 *   node infrastructure/scripts/backup-db.mjs
 *
 * Restore (SQLite):
 *   cp ./backups/shastra-<timestamp>.sqlite ./data/shasthra.sqlite
 *
 * Restore (Supabase PostgreSQL):
 *   psql "$DATABASE_URL" < ./backups/shastra-<timestamp>.sql
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { CONFIG, ROOT_DIR } from '../../apps/api/src/config.mjs';

const BACKUP_DIR = path.join(ROOT_DIR, 'backups');
const KEEP_LAST = 14;

fs.mkdirSync(BACKUP_DIR, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');

function pruneOldBackups(ext) {
  const files = fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => f.startsWith('shastra-') && f.endsWith(ext))
    .sort()
    .reverse();
  for (const old of files.slice(KEEP_LAST)) {
    fs.unlinkSync(path.join(BACKUP_DIR, old));
  }
}

if (/^postgres(ql)?:\/\//i.test(CONFIG.databaseUrl)) {
  const outFile = path.join(BACKUP_DIR, `shastra-${stamp}.sql`);
  console.log(`[backup] Running pg_dump → ${outFile}`);
  const res = spawnSync('pg_dump', ['--no-owner', '--no-acl', CONFIG.databaseUrl], {
    encoding: 'buffer',
    maxBuffer: 256 * 1024 * 1024,
  });
  if (res.error || res.status !== 0) {
    console.error('[backup] pg_dump failed. Install PostgreSQL client tools (`brew install libpq`) or download CSVs from Reports & Exports.');
    if (res.stderr) console.error(res.stderr.toString('utf8'));
    process.exit(1);
  }
  fs.writeFileSync(outFile, res.stdout);
  pruneOldBackups('.sql');
  console.log(`[backup] OK (${Math.round(res.stdout.length / 1024)} KB)`);
} else {
  const { DatabaseSync } = await import('node:sqlite');
  if (!fs.existsSync(CONFIG.dbPath)) {
    console.error(`[backup] SQLite DB not found at ${CONFIG.dbPath}`);
    process.exit(1);
  }
  const outFile = path.join(BACKUP_DIR, `shastra-${stamp}.sqlite`);
  const escaped = outFile.replace(/'/g, "''");
  const sqlite = new DatabaseSync(CONFIG.dbPath, { readOnly: true });
  sqlite.exec(`VACUUM INTO '${escaped}';`);
  sqlite.close();
  const sizeKb = Math.round(fs.statSync(outFile).size / 1024);
  pruneOldBackups('.sqlite');
  console.log(`[backup] OK SQLite snapshot → ${outFile} (${sizeKb} KB)`);
}
