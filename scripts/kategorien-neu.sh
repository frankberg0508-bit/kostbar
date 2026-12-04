#!/bin/bash
# Rechnet die Produktkategorien für den ganzen Katalog neu. Auf dem Host ausführen.
# Wichtig: der Rebuild läuft in EINER Transaktion. Ohne Transaktion committed node:sqlite
# jede Zeile einzeln; auf dem shfs-Share bedeutet das einen fsync pro Produkt (Stunden)
# und ein Container-Neustart hinterlässt eine halb gefüllte Tabelle.
set -euo pipefail
docker exec -w /app Kostbar node --input-type=module -e "
import { openDb } from './src/db.js';
import { rebuildProductCategories } from './src/product-categories.js';
const db = openDb('/app/data/kostbar-alt.db');
db.exec('PRAGMA busy_timeout = 60000');
db.exec('PRAGMA synchronous = NORMAL');
const t = Date.now();
let n;
db.exec('BEGIN IMMEDIATE');
try {
  n = rebuildProductCategories(db);
  db.exec('COMMIT');
} catch (e) {
  try { db.exec('ROLLBACK'); } catch {}
  throw e;
}
const secs = ((Date.now() - t) / 1000).toFixed(1);
console.log('neu berechnet:', n, 'in', secs + ' s');
for (const r of db.prepare('select group_key, count(*) c from product_categories group by 1 order by c desc').all()) console.log(' ', r.group_key, r.c);
const p = db.prepare(\"select group_key, sub_key from product_categories where barcode='4026539940071'\").get();
console.log('stichprobe 4026539940071:', p ? p.group_key + '|' + p.sub_key : 'FEHLT');
"
