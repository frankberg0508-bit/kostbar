import { existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { openDb } from './db.js';
import { KONTEN_DB, oeffneKontenDb } from './konten.js';
import { USER_ROOT } from './users.js';
import { processQueue } from './off-share.js';

// Eigene kurzlebige Verbindungen verwenden. Der API-Cache und seine offenen DBs bleiben beim Handler.
export async function processAccountQueues(standardDb, {
  katalogDb, userRoot = USER_ROOT, kontenPfad = KONTEN_DB, onError = () => {}, ...ctx
} = {}) {
  if (!ctx.offClient?.hasCredentials) return [];
  const out = [];
  try { out.push(...await processQueue(standardDb, ctx)); }
  catch (error) { onError(error, 'standard'); }
  if (!existsSync(kontenPfad)) return out;
  const kontenDb = oeffneKontenDb(kontenPfad);
  let accounts;
  try { accounts = kontenDb.prepare('SELECT slug FROM konten WHERE gesperrt=0 ORDER BY id').all(); }
  finally { kontenDb.close(); }
  const standardPath = standardDb.prepare('PRAGMA database_list').all().find(row => row.name === 'main')?.file;
  const processed = new Set(standardPath && existsSync(standardPath) ? [realpathSync(standardPath)] : []);
  for (const account of accounts) {
    const slug = String(account.slug ?? '');
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) continue;
    const path = join(userRoot, slug, 'daten.db');
    if (!existsSync(path)) continue;
    let db;
    try {
      const canonical = realpathSync(path);
      if (processed.has(canonical)) continue;
      processed.add(canonical);
      db = openDb(path, { katalog: katalogDb, existingOnly: true });
      out.push(...await processQueue(db, ctx));
    } catch (error) {
      onError(error, slug);
    } finally {
      db?.close();
    }
  }
  return out;
}
