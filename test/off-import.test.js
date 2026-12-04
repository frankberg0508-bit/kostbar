import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createReadStream, mkdtempSync, rmSync } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { openDb } from '../src/db.js';
import { importKatalog } from '../src/katalog.js';
import { importOff, formatOffReport } from '../src/off-import.js';

const here = dirname(fileURLToPath(import.meta.url));
const FIX = join(here, 'fixtures', 'off-sample.csv.gz');
const KAT = join(here, 'fixtures', 'katalog');
const stream = () => createReadStream(FIX).pipe(createGunzip());
const heute = '2026-11-18';
const prod = (db, code) => { const r = db.prepare('SELECT * FROM products WHERE barcode=?').get(code); return r && { ...r }; };
const count = (db, w = '1') => db.prepare(`SELECT COUNT(*) c FROM products WHERE ${w}`).get().c;

function frischeDb() {
  const db = openDb(':memory:');
  importKatalog(db, KAT); // 2 handverlesene Produkte, u. a. 4000000000001
  return db;
}

test('OFF-Import: Bericht zählt gelesen, deutsch, aufgenommen und verworfen je Grund', async () => {
  const db = frischeDb();
  const b = await importOff(db, stream(), { today: heute });
  assert.equal(b.gelesen, 29);
  assert.equal(b.deutsch, 26);
  assert.equal(b.aufgenommen, 18);
  assert.equal(b.neu, 18);
  assert.equal(b.geschuetzt, 1);
  assert.deepEqual(b.verworfen, { barcode: 1, name: 1, naehrwerte_fehlen: 2, unplausibel_bereich: 1, unplausibel_summe: 1, unplausibel_energie: 1, kaputte_zeile: 1 });
  assert.equal(b.kcal_nur_kj, 1);
  assert.equal(b.ohne_packung, 3);
  assert.equal(b.limit_erreicht, false);
  assert.equal(count(db, `source = 'off-export'`), 18);
  assert.equal(count(db), 20);
  const t = formatOffReport(b);
  assert.match(t, /gelesen: 29/); assert.match(t, /deutsch: 26/); assert.match(t, /aufgenommen: 18/); assert.match(t, /unplausibel_energie: 1/);
});

test('OFF-Import: Felder je 100 g, deutscher Name bevorzugt, erste Marke, Packung, Nutri-Score, Remote-Bild', async () => {
  const db = frischeDb();
  await importOff(db, stream(), { today: heute });
  const h = prod(db, '4000000000101');
  assert.deepEqual([h.name, h.brand, h.store, h.pack_amount, h.pack_unit, h.kcal, h.carbs, h.sugar, h.protein, h.fat, h.fiber, h.salt, h.nutriscore],
    ['Kernige Haferflocken', 'Kölln', 'Edeka, Rewe', 500, 'g', 372, 58.7, 0.7, 13.5, 7, 10, 0.01, 'a']);
  assert.equal(h.image_url_remote, 'https://images.openfoodfacts.org/images/products/4000000000101/front_de.3.200.jpg');
  assert.equal(h.image, null); // nichts heruntergeladen
  assert.equal(h.source, 'off-export');
  assert.equal(h.as_of, heute);
  assert.equal(h.last_modified, 1790000000);
  assert.equal(h.image_source, 'https://world.openfoodfacts.org/product/4000000000101');
  assert.match(h.license, /ODbL/); assert.match(h.license, /CC BY-SA 3\.0/);
  // Eltern- und Blattebenen: erste 3 plus letzte 5, also höchstens 8; die spezifischsten bleiben erhalten.
  assert.ok(h.categories.split(',').length <= 8);
  assert.match(h.categories, /en:oat-flakes/);
  assert.equal(h.ingredient_key, null);
  // Mengen
  const pk = (c) => { const p = prod(db, c); return [p.pack_amount, p.pack_unit]; };
  assert.deepEqual(pk('4000000000102'), [1000, 'ml']);
  assert.deepEqual(pk('4000000000103'), [9000, 'ml']);
  assert.deepEqual(pk('4000000000104'), [10, 'stk']);
  assert.deepEqual(pk('4000000000105'), [null, null]); // „ca. 500 g" — nicht raten
  assert.deepEqual(pk('4000000000123'), [null, null]); // „1.000 g" — mehrdeutig
  assert.deepEqual(pk('4000000000119'), [330, 'ml']);
  assert.deepEqual(pk('4000000000122'), [500, 'g']);
  // Österreich + Deutschland zählt; Frankreich und „en:germany-fake" nicht
  assert.ok(prod(db, '9000000000107'));
  assert.equal(prod(db, '3000000000106'), undefined);
  assert.equal(prod(db, '4000000000126'), undefined);
  // fremde Bild-URL verworfen, Nutri-Score nur a–e, unplausibles Salz → null, Leerzeichen bereinigt, CRLF-Zeile gelesen
  const f = prod(db, '4000000000117');
  assert.equal(f.image_url_remote, null);
  assert.equal(f.nutriscore, null);
  assert.equal(prod(db, '4000000000125').salt, null);
  assert.equal(prod(db, '4000000000125').name, 'Skyr Natur');
  assert.equal(prod(db, '4000000000130').name, 'Haferdrink');
  assert.equal(prod(db, '40000127').name, 'Butter'); // EAN-8
});

test('OFF-Import: handverlesenes Produkt mit gleichem Barcode wird nie überschrieben', async () => {
  const db = frischeDb();
  const vorher = prod(db, '4000000000001');
  await importOff(db, stream(), { today: heute });
  await importOff(db, stream(), { today: heute, force: true });
  assert.deepEqual(prod(db, '4000000000001'), vorher);
  assert.equal(vorher.name, 'Magerquark');
});

test('OFF-Import ist idempotent: zweiter Lauf = gleiche Zeilen, nichts neu; geänderte Produkte werden aktualisiert', async () => {
  const db = frischeDb();
  await importOff(db, stream(), { today: heute });
  const ids = db.prepare('SELECT id, barcode FROM products ORDER BY id').all().map(r => ({ ...r }));
  const b2 = await importOff(db, stream(), { today: heute });
  assert.equal(b2.neu, 0);
  assert.equal(b2.unveraendert, 18);
  assert.equal(b2.aufgenommen, 18);
  assert.deepEqual(db.prepare('SELECT id, barcode FROM products ORDER BY id').all().map(r => ({ ...r })), ids);
  // Änderung in OFF (neuer Zeitstempel) → aktualisiert
  db.exec(`UPDATE products SET name = 'alt', last_modified = 1 WHERE barcode = '4000000000102'`);
  const b3 = await importOff(db, stream(), { today: heute });
  assert.equal(b3.aktualisiert, 1);
  assert.equal(prod(db, '4000000000102').name, 'Bio Vollmilch 3,8 %');
  // Suche findet den aktualisierten Namen (FTS-Trigger)
  assert.equal(db.prepare(`SELECT COUNT(*) c FROM products_fts WHERE products_fts MATCH '"vollmilch"'`).get().c, 1);
});

test('OFF-Import: --limit bricht nach N Zeilen ab, kleine Batches committen', async () => {
  const db = frischeDb();
  const fortschritt = [];
  const b = await importOff(db, stream(), { today: heute, limit: 5, batchSize: 2, progressEvery: 2, onProgress: (r) => fortschritt.push(r.gelesen) });
  assert.equal(b.gelesen, 5);
  assert.equal(b.limit_erreicht, true);
  assert.equal(b.aufgenommen, 5); // Zeilen 1–5 = 4000000000101 … 105, alle deutsch und gültig
  assert.equal(count(db, `source = 'off-export'`), 5);
  assert.deepEqual(fortschritt, [2, 4]);
});

test('OFF-Import: fehlende Pflichtspalte im Kopf → Fehler statt stiller Fehlimport', async () => {
  const db = openDb(':memory:');
  await assert.rejects(importOff(db, ['code\tproduct_name\tcountries_tags\n1\tx\ten:germany\n'], {}), /Spalte fehlt: energy-kcal_100g/);
});

test('scripts/import-off.js --datei: DB aus DATA_DIR, Bericht, zweimal laufen = gleiche Zahlen', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mahlzeit-off-'));
  try {
    const run = () => execFileSync(process.execPath, [join(here, '..', 'scripts', 'import-off.js'), '--datei', FIX],
      { env: { ...process.env, DATA_DIR: dir }, encoding: 'utf8' });
    const a = run();
    // ohne Katalog in dieser DB wird auch 4000000000001 aufgenommen → 19
    assert.match(a, /aufgenommen: 19/); assert.match(a, /neu: 19/);
    const b = run();
    assert.match(b, /aufgenommen: 19/); assert.match(b, /neu: 0/); assert.match(b, /unverändert: 19/);
    const db = openDb(join(dir, 'kostbar-alt.db'));
    try { assert.equal(count(db), 19); } finally { db.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('OFF-Import: HTML-Entities im Export (&quot; &amp; &#39;) werden in Name, Marke und Laden dekodiert', async () => {
  const db = openDb(':memory:');
  const kopf = ['code', 'product_name', 'brands', 'stores', 'countries_tags', 'energy-kcal_100g', 'carbohydrates_100g', 'proteins_100g', 'fat_100g'].join('\t');
  const zeile = ['4000000000201', '&quot;Metzgerfrisch&quot; Salami &amp; Co', 'M&amp;M&#39;s', 'Edeka &amp; Rewe', 'en:germany', '309', '1', '22', '24'].join('\t');
  const b = await importOff(db, [kopf + '\n' + zeile + '\n'], { today: heute });
  assert.equal(b.aufgenommen, 1);
  const p = prod(db, '4000000000201');
  assert.deepEqual([p.name, p.brand, p.store], ['"Metzgerfrisch" Salami & Co', "M&M's", 'Edeka & Rewe']);
});
