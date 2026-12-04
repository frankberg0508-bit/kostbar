import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb, MIGRATIONS, hasProductFts } from '../src/db.js';

const spalten = (db, t) => db.prepare(`PRAGMA table_info(${t})`).all();
const fts = (db, q) => db.prepare('SELECT p.barcode FROM products_fts f JOIN products p ON p.id = f.rowid WHERE products_fts MATCH ? ORDER BY p.barcode').all(q).map(r => r.barcode);

test('Migration 4: products mit OFF-Spalten, Packung optional, Barcode eindeutig, FTS5-Suche', () => {
  const db = openDb(':memory:');
  assert.ok(MIGRATIONS.length >= 4);
  const s = spalten(db, 'products');
  for (const n of ['id', 'barcode', 'image_url_remote', 'nutriscore', 'categories', 'salt', 'last_modified', 'store'])
    assert.ok(s.some(c => c.name === n), 'products.' + n);
  assert.equal(s.find(c => c.name === 'pack_amount').notnull, 0);
  assert.equal(s.find(c => c.name === 'pack_unit').notnull, 0);
  assert.equal(hasProductFts(db), true);
  db.exec(`INSERT INTO products(barcode, name, brand, kcal, source) VALUES ('4000000000009', 'Bio Vollmilch', 'Käserei Süd', 64, 'off-export')`);
  assert.throws(() => db.exec(`INSERT INTO products(barcode, name) VALUES ('4000000000009', 'Doppelt')`), /UNIQUE/);
  // Trigramm: Teilwort, ohne Groß/Klein, ohne Umlaute
  assert.deepEqual(fts(db, '"milch"'), ['4000000000009']);
  assert.deepEqual(fts(db, '"kaserei"'), ['4000000000009']);
  db.exec(`UPDATE products SET name = 'Hafer Drink' WHERE barcode = '4000000000009'`);
  assert.deepEqual(fts(db, '"milch"'), []);
  assert.deepEqual(fts(db, '"drink"'), ['4000000000009']);
  db.exec(`DELETE FROM products WHERE barcode = '4000000000009'`);
  assert.deepEqual(fts(db, '"drink"'), []);
  db.close();
});

test('Migration 3 → 4: handverlesene Produkte bleiben vollständig erhalten und sind durchsuchbar', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mahlzeit-m4-'));
  const offen = [];
  try {
    const file = join(dir, 'v3.db');
    const alt = new DatabaseSync(file);
    alt.exec(MIGRATIONS[0]); alt.exec(MIGRATIONS[1]); alt.exec(MIGRATIONS[2]); alt.exec('PRAGMA user_version = 3');
    alt.exec(`INSERT INTO products(barcode,name,brand,store,ingredient_key,pack_amount,pack_unit,kcal,carbs,sugar,protein,fat,fiber,image,image_source,license,source,as_of)
      VALUES ('4311501317600','Edeka Bio Speise-Quark Magerstufe','EDEKA Bio','Edeka','magerquark',250,'g',68,4.1,4.1,12,0.2,0,'bilder/produkte/4311501317600.jpg','https://x','ODbL','off:4311501317600','2026-11-18')`);
    alt.close();
    const neu = openDb(file); offen.push(neu);
    assert.equal(neu.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
    const p = { ...neu.prepare('SELECT * FROM products').get() };
    assert.deepEqual([p.barcode, p.name, p.brand, p.store, p.ingredient_key, p.pack_amount, p.pack_unit, p.kcal, p.carbs, p.sugar, p.protein, p.fat, p.fiber, p.image, p.source, p.as_of],
      ['4311501317600', 'Edeka Bio Speise-Quark Magerstufe', 'EDEKA Bio', 'Edeka', 'magerquark', 250, 'g', 68, 4.1, 4.1, 12, 0.2, 0, 'bilder/produkte/4311501317600.jpg', 'off:4311501317600', '2026-11-18']);
    assert.deepEqual(fts(neu, '"quark"'), ['4311501317600']);
    neu.close(); offen.pop();
    const nochmal = openDb(file); offen.push(nochmal);
    assert.equal(nochmal.prepare('SELECT COUNT(*) c FROM products').get().c, 1);
  } finally {
    for (const d of offen) d.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
