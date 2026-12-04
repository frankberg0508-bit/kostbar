// Seed-Rezepte (src/seed-data.js) gelten als eigene Rezepte: source_name 'eigen' — beim Seeden neuer DBs und per Migration 6
// für bestehende DBs (Seeds ohne Quelle und ohne Slug).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb, MIGRATIONS } from '../src/db.js';
import { seedRecipes } from '../src/seed.js';
import { SEED } from '../src/seed-data.js';

test('Seeden einer neuen DB: alle Startrezepte bekommen source_name „eigen"', () => {
  const db = openDb(':memory:');
  try {
    seedRecipes(db);
    const rows = db.prepare('SELECT title, source_name FROM recipes').all();
    assert.equal(rows.length, SEED.length);
    assert.deepEqual(rows.filter(r => r.source_name !== 'eigen').map(r => r.title), []);
  } finally { db.close(); }
});

test('Migration 6: bestehende Seeds (ohne Quelle, ohne Slug) werden „eigen", Katalog-/Externe Rezepte bleiben', () => {
  assert.ok(MIGRATIONS.length >= 6);
  const dir = mkdtempSync(join(tmpdir(), 'mahlzeit-seedq-'));
  try {
    const file = join(dir, 'v5.db');
    const alt = new DatabaseSync(file);
    for (let i = 0; i < 5; i++) { const m = MIGRATIONS[i]; if (typeof m === 'function') m(alt); else alt.exec(m); }
    alt.exec('PRAGMA user_version = 5');
    const ins = alt.prepare(`INSERT INTO recipes(title,category,role,prep_min,servings,kcal,carbs,protein,fat,nutrition_source,slug,source_name)
      VALUES (?,'Quark','snack',5,1,200,10,20,5,'eigen',?,?)`);
    ins.run('Seed ohne Quelle', null, null);
    ins.run('Wikibooks-Rezept', 'wb-x', 'wikibooks');
    ins.run('Katalog-Rezept', 'quark-x', 'eigen');
    alt.close();
    const db = openDb(file);
    try {
      assert.equal(db.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
      const q = t => db.prepare('SELECT source_name FROM recipes WHERE title=?').get(t).source_name;
      assert.deepEqual([q('Seed ohne Quelle'), q('Wikibooks-Rezept'), q('Katalog-Rezept')], ['eigen', 'wikibooks', 'eigen']);
    } finally { db.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
