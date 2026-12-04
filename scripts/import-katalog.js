// Katalog importieren: node scripts/import-katalog.js [pfad-zum-katalog]   (Standard: ./katalog)
// Datenbank: $DATA_DIR/kostbar-alt.db (Standard ./data). Idempotent: zweimal laufen = gleiche Zahlen.
import '../src/env.js';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { openDb } from '../src/db.js';
import { importKatalog, formatReport } from '../src/katalog.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const katalog = resolve(process.argv[2] ?? join(root, 'katalog'));
const dataDir = process.env.DATA_DIR ?? join(root, 'data');

let db;
try {
  mkdirSync(dataDir, { recursive: true });
  db = openDb(join(dataDir, 'kostbar-alt.db'));
  console.log(formatReport(importKatalog(db, katalog)));
} catch (e) {
  console.error('Import abgebrochen: ' + e.message);
  process.exitCode = 1;
} finally {
  db?.close();
}
