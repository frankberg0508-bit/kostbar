import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { legacyRecords } from '../src/android/legacy-import.js';
import { importAndroidRecord } from '../src/android-import.js';
import { MIGRATIONS, openDb } from '../src/db.js';

test('sichert eine bestehende Serverdatenbank vor der Android-Import-Migration', () => {
  const folder = mkdtempSync(join(tmpdir(), 'kostbar-android-schema-'));
  const path = join(folder, 'daten.db');
  const old = new DatabaseSync(path);
  for (const migration of MIGRATIONS.slice(0, -1)) {
    if (typeof migration === 'function') migration(old); else old.exec(migration);
  }
  old.exec(`PRAGMA user_version = ${MIGRATIONS.length - 1}`);
  old.close();

  const upgraded = openDb(path);
  try {
    const snapshot = readdirSync(folder).find(name => name.startsWith('vor-android-import-'));
    assert.ok(snapshot);
    const backup = new DatabaseSync(join(folder, snapshot, 'daten.db'), { readOnly: true });
    try {
      assert.equal(backup.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length - 1);
      assert.equal(backup.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='android_import'").get().n, 0);
      assert.equal(upgraded.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
    } finally { backup.close(); }
  } finally { upgraded.close(); }
});

test('Android-Import kann nach Abbruch erneut beginnen und übernimmt nur das ausgewählte Profil', () => {
  const media = mkdtempSync(join(tmpdir(), 'kostbar-android-fotos-'));
  const db = openDb();
  const ctx = { konto: { id: 17 }, userId: 1, pfade: { medien: media } };
  const date = '2026-11-01';
  const image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
  function entry(id, user, type, sourceId = null, photo = null) {
    return { id, user_id: user, date, role: 'snack', source_type: type, source_id: sourceId,
      title: `Test ${id}`, amount: 1, unit: 'g', nutrition_json: '{}', kcal: id * 10, photo_ref: photo };
  }
  const tables = {
    users: [{ id: 1, name: 'A' }, { id: 2, name: 'B' }],
    user_profiles: [{ user_id: 1, data_json: '{"activity":"low"}', diabetes_enabled: 0 }],
    settings: [{ key: 'current_user_id', value: '1' }],
    custom_foods: [{ id: 7, user_id: 1, name: 'Test-Lebensmittel' }],
    nutrition_entries: [entry(1, 1, 'custom', '7', 'test.png'), entry(2, 1, 'recipe', '15'),
      entry(3, 1, 'manual'), entry(4, 2, 'manual')],
    weight_entries: [{ id: 60, user_id: 1, date, weight_kg: 78 }],
    water_entries: [{ id: 8, user_id: 1, date, ml: 300 }],
    day_notes: [{ date, text: 'Testnotiz' }],
    steps: [{ id: 3, date, steps: 500 }],
    recipes: [{ id: 15, title: 'Testrezept', slug: 'fixture', servings: 2 }],
    recipe_ingredients: [{ id: 31, recipe_id: 15, pos: 0, name: 'Testzutat' }],
    recipe_steps: [{ id: 45, recipe_id: 15, pos: 0, text: 'Testschritt' }],
    recipe_ratings: [{ user_id: 1, recipe_id: 15, rating: 1 }],
  };
  const records = legacyRecords({ tables, photos: { 'test.png': 'data:image/png;base64,' + image } }, 1);
  const send = (record, account = '17') => importAndroidRecord(db, { ...record, device: 'test-device', account }, ctx);
  try {
    assert.throws(() => send(records[0], '99'), { status: 403 });
    for (const record of records.slice(0, 5)) assert.equal(send(record).confirmed, true);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM android_import').get().n, 5);
    for (const record of records) assert.equal(send(record).confirmed, true);
    for (const record of records) assert.equal(send(record).confirmed, true);

    const totals = db.prepare('SELECT source_table, COUNT(*) AS n FROM android_import GROUP BY source_table').all();
    assert.equal(totals.reduce((count, row) => count + row.n, 0), records.length);
    for (const { source_table, n } of totals) assert.equal(n, records.filter(record => record.table === source_table).length);
    const rows = db.prepare('SELECT title, date, kcal, nutrition_json FROM nutrition_entries ORDER BY id').all();
    assert.deepEqual(rows.map(row => [row.title, row.date, row.kcal]), [1, 2, 3].map(id => [`Test ${id}`, date, id * 10]));
    assert.equal(readFileSync(join(media, JSON.parse(rows[0].nutrition_json).foto)).toString('base64'), image);
    assert.equal(readdirSync(media).length, 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM weight_entries').get().n, 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM recipes').get().n, 1);
    assert.throws(() => send({ ...records[0], row: { ...records[0].row, name: 'Anderer Inhalt' } }), { status: 409 });
  } finally { db.close(); }
});
