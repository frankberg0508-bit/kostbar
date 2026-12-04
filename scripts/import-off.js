// Open Food Facts (Deutschland) importieren — streamend, ohne die Exportdatei zu speichern:
//   node scripts/import-off.js                         (Standard: aktueller OFF-CSV-Export von static.openfoodfacts.org)
//   node scripts/import-off.js --datei export.csv.gz   (lokale Datei, .csv.gz oder .csv)
//   node scripts/import-off.js --url URL --limit 300000 [--neu-schreiben]
// Datenbank: $DATA_DIR/kostbar-alt.db (Standard ./data). Idempotent; handverlesene Produkte werden nie überschrieben.
// --limit N: nach N Datenzeilen aufhören (Probelauf). --neu-schreiben: auch unveränderte Produkte neu schreiben.
import '../src/env.js';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { openDb } from '../src/db.js';
import { importOff, openOffSource, formatOffReport, OFF_URL } from '../src/off-import.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.DATA_DIR ?? join(root, 'data');

function args(argv) {
  const o = { url: OFF_URL, limit: Infinity, force: false, datei: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--datei') o.datei = resolve(argv[++i] ?? '');
    else if (a === '--url') o.url = argv[++i];
    else if (a === '--limit') { o.limit = Number(argv[++i]); if (!Number.isInteger(o.limit) || o.limit < 1) throw new Error('--limit braucht eine ganze Zahl ≥ 1'); }
    else if (a === '--neu-schreiben') o.force = true;
    else throw new Error(`Unbekannte Option: ${a}`);
  }
  return o;
}

const de = (n) => n.toLocaleString('de-DE');
let db, quelle;
try {
  const o = args(process.argv.slice(2));
  mkdirSync(dataDir, { recursive: true });
  db = openDb(join(dataDir, 'kostbar-alt.db'));
  quelle = await openOffSource({ datei: o.datei, url: o.url });
  console.log(`Lese ${quelle.quelle} → ${join(dataDir, 'kostbar-alt.db')}`);
  const bericht = await importOff(db, quelle.stream, {
    limit: o.limit, force: o.force, quelle: quelle.quelle,
    onProgress: (b) => console.log(`… ${de(b.gelesen)} Zeilen gelesen, ${de(b.deutsch)} deutsch, ${de(b.aufgenommen)} aufgenommen`),
  });
  console.log(formatOffReport(bericht));
  const n = db.prepare(`SELECT COUNT(*) c, SUM(source IS 'off-export') o FROM products`).get();
  console.log(`Produkte in der Datenbank: ${de(n.c)} (davon Open Food Facts: ${de(n.o ?? 0)}, handverlesen: ${de(n.c - (n.o ?? 0))})`);
} catch (e) {
  console.error('Import abgebrochen: ' + e.message);
  process.exitCode = 1;
} finally {
  quelle?.close();
  db?.close();
}
