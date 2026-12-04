// Nach Änderungen an src/product-categories.js die vorhandene Produktzuordnung neu berechnen.
// DB: $DATA_DIR/kostbar-alt.db (Standard ./data). Die OFF-Rohdaten in products.categories bleiben unverändert.
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { openDb } from '../src/db.js';
import { rebuildProductCategories } from '../src/product-categories.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.DATA_DIR ?? join(root, 'data');
const db = openDb(join(dataDir, 'kostbar-alt.db'));
try {
  db.exec('BEGIN');
  const n = rebuildProductCategories(db);
  db.exec('COMMIT');
  console.log(`Produktkategorien neu berechnet: ${n.toLocaleString('de-DE')} Produkte`);
} catch (e) {
  try { db.exec('ROLLBACK'); } catch {}
  throw e;
} finally {
  db.close();
}
