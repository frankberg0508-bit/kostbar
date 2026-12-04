import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { KATALOG_TABELLEN, MIGRATIONS, openDb } from '../src/db.js';
import { benutzerAnlegen } from '../src/users.js';

const TABELLEN = [
  'ai_memory', 'android_import', 'chat_nutzung', 'custom_foods', 'day_extras', 'eigene_rezept_schritte',
  'eigene_rezept_zutaten', 'eigene_rezepte', 'glucose_adjustments', 'glucose_readings',
  'ingredients', 'nutrition_entries', 'off_uploads', 'pantry_items', 'plan_items', 'plans',
  'product_categories', 'product_categories_local', 'product_variants', 'products', 'products_local',
  'recipe_ingredients', 'recipe_ratings', 'recipe_steps', 'recipes', 'settings', 'shopping_checks',
  'shopping_items', 'user_profiles', 'users', 'value_categories', 'value_entries', 'water_entries',
  'weight_entries',
];

function tabellen(db) {
  return db.prepare(`SELECT name FROM pragma_table_list
    WHERE schema = 'main' AND type = 'table' AND name NOT GLOB 'sqlite_*' ORDER BY name`)
    .all().map(({ name }) => name);
}

test('openDb legt alle regulären Tabellen ohne Katalog an', () => {
  const db = openDb();
  try {
    assert.deepEqual(tabellen(db), TABELLEN);
  } finally { db.close(); }
});

test('openDb ergänzt fehlende persönliche Tabellen auch bei aktueller Schemaversion', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'kostbar-db-schema-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, '.template'));
  const { datenbank } = benutzerAnlegen('Testkonto', { root });

  const alt = new DatabaseSync(datenbank);
  try {
    assert.equal(alt.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
    alt.exec(`DROP TABLE IF EXISTS products_local;
      DROP TABLE IF EXISTS product_categories_local;
      DROP TABLE IF EXISTS eigene_rezepte;
      DROP TABLE IF EXISTS eigene_rezept_zutaten;
      DROP TABLE IF EXISTS eigene_rezept_schritte;`);
  } finally { alt.close(); }

  const erwartet = TABELLEN.filter((name) => !KATALOG_TABELLEN.includes(name));
  const repariert = openDb(datenbank);
  try {
    assert.deepEqual(tabellen(repariert), erwartet);
    const profil = repariert.prepare('SELECT data_json FROM user_profiles WHERE user_id = 1').get();
    assert.equal(JSON.parse(profil.data_json).name, 'Testkonto');
    repariert.prepare('INSERT INTO products_local (barcode, name) VALUES (?, ?)').run('123', 'Testprodukt');
  } finally { repariert.close(); }

  const erneut = openDb(datenbank);
  try {
    assert.deepEqual(tabellen(erneut), erwartet);
    const produkt = erneut.prepare('SELECT name FROM products_local WHERE barcode = ?').get('123');
    assert.equal(produkt.name, 'Testprodukt');
  } finally { erneut.close(); }
});
