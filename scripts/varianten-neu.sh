#!/bin/bash
# Bestimmt die Produktfamilien neu (gleiche Ware, mehrere Etiketten). Auf dem Host ausführen.
# Läuft in einer Transaktion, damit ein Container-Neustart keine halb gefüllte Tabelle hinterlässt.
set -euo pipefail
docker exec -w /app Kostbar node --input-type=module -e "
import { openDb } from './src/db.js';
import { rebuildProductVariants } from './src/product-variants.js';
const db = openDb('/app/data/kostbar-alt.db');
db.exec('PRAGMA busy_timeout = 60000');
db.exec('PRAGMA synchronous = NORMAL');
const t = Date.now();
const r = rebuildProductVariants(db);
console.log('familien:', r.familien, '| etiketten:', r.produkte, 'in', ((Date.now() - t) / 1000).toFixed(1) + ' s');
const gross = db.prepare(\`select family_key, count(*) c from product_variants group by 1 order by c desc limit 5\`).all();
for (const g of gross) console.log(' ', g.c, g.family_key.slice(0, 70));
"
