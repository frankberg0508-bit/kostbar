import test from 'node:test';
import assert from 'node:assert/strict';
import initSqlJs from 'sql.js';
import { createDbAdapter } from '../src/android/db.js';
import { SCHEMA_SQL } from '../src/android/schema.js';
import { INGREDIENTS, RECIPES } from '../src/android/seed.generated.js';
import { seedLokal } from '../src/android/seed-local.js';
import { dayOverview } from '../src/android/day-overview.js';
import { profileResponse, putProfile } from '../src/person.js';
import { createCustomFood, searchFoods } from '../src/nutrition-diary.js';
import { addEntry } from '../src/nutrition-diary.js';
import { getSuggestions } from '../src/suggestions.js';
import { nutritionStats } from '../src/nutrition-stats.js';
import { normalizeDiary } from '../public/nutrition-view.js';

const TAG = '2026-11-27';
const KONTEXT = { userId: 1, today: TAG, now: new Date(TAG + 'T12:00:00') };
const PROFIL = {
  name: 'Testperson',
  height_cm: 180,
  age: 42,
  sex: 'm',
  activity: 'mittel',
  activity_factor: 1.5,
  beruf: 'sitzend',
  goal: 'halten',
  diabetes: 'kein',
  diabetes_enabled: false,
  diet: 'alles',
  dislikes: [],
  allergies: [],
  conditions: [],
  favorites: [],
  cooking_level: 'gern',
  convenience: 'nein',
  sugar_budget: 25,
  shares: { fruehstueck: 0.25, mittag: 0.35, abend: 0.30, snack: 0.10 },
};

async function neueDatenbank() {
  const SQL = await initSqlJs();
  const db = createDbAdapter(SQL);
  db.exec(SCHEMA_SQL);
  seedLokal(db, INGREDIENTS, RECIPES);
  return db;
}

test('Android-Schema und Grundkatalog sind vollständig offline angelegt', async () => {
  const db = await neueDatenbank();
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM ingredients').get().c, 196);
  assert.ok(db.prepare('SELECT COUNT(*) AS c FROM recipes').get().c >= 90);
  assert.ok(db.prepare("SELECT COUNT(*) AS c FROM recipes WHERE role='mittag'").get().c > 0);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 1);
});

test('Profil, Gewicht, Tagebuch, Statistik und „Was passt jetzt?“ laufen lokal', async () => {
  const db = await neueDatenbank();
  const profil = putProfile(db, { ...PROFIL, weight_kg: 82 }, KONTEXT);
  assert.equal(profil.profile.name, 'Testperson');
  assert.ok(profil.targets.kcal > 1500);
  assert.equal(profil.weight.weight_kg, 82);

  const mittag = getSuggestions(db, { date: TAG, time: '12:00', meal: 'mittag', limit: 5 }, KONTEXT);
  assert.ok(mittag.items.length > 0, 'Mittagsvorschläge sind vorhanden');
  const vorschlag = mittag.items[0];
  assert.equal(vorschlag.source, 'recipe');

  const eintrag = addEntry(db, {
    date: TAG,
    time: '12:15',
    role: 'mittag',
    source_type: 'recipe',
    source_id: String(vorschlag.source_id),
    amount: 1,
    unit: 'portion',
  }, KONTEXT);
  assert.equal(eintrag.title, vorschlag.name);
  assert.ok(eintrag.kcal > 0);

  const tagesansicht = dayOverview(db, 1, TAG, KONTEXT);
  const modell = normalizeDiary(tagesansicht, { date: TAG });
  assert.equal(tagesansicht.profileConfigured, true);
  assert.equal(modell.entries.length, 1);
  assert.equal(modell.totals.kcal, eintrag.kcal);
  assert.ok(modell.remaining.kcal > 0);

  const stats = nutritionStats(db, { window: 'week', end: TAG, user_id: '1' }, KONTEXT);
  assert.equal(stats.totals.kcal, eintrag.kcal);
  assert.equal(stats.days, 7);
  assert.equal(stats.to, TAG);
});

test('Lebensmittelsuche und eigene Lebensmittel funktionieren ohne Server', async () => {
  const db = await neueDatenbank();
  const treffer = searchFoods(db, { q: 'quark', limit: 10 }, KONTEXT);
  assert.ok(treffer.items.some((item) => item.type === 'ingredient'));
  assert.ok(treffer.items.some((item) => item.type === 'recipe'));

  const eigenes = createCustomFood(db, {
    name: 'Test-Müsli',
    brand: 'Offline',
    nutrition: { kcal: 350, carbs: 55, protein: 12, fat: 8, fiber: 7, sugar: 9, salt: 0.2 },
    serving_amount: 50,
    serving_unit: 'g',
    serving_grams: 50,
  }, KONTEXT);
  assert.equal(eigenes.title, 'Test-Müsli');
  assert.equal(eigenes.type, 'custom');

  const danach = searchFoods(db, { q: 'müsli', limit: 10 }, KONTEXT);
  assert.ok(danach.items.some((item) => item.title === 'Test-Müsli'));
});

test('SQLite-Bytes lassen sich exportieren und verlustfrei wieder öffnen', async () => {
  const db = await neueDatenbank();
  putProfile(db, { ...PROFIL, weight_kg: 80 }, KONTEXT);
  addEntry(db, {
    date: TAG,
    time: '08:00',
    role: 'fruehstueck',
    source_type: 'manual',
    title: 'Offline-Test',
    amount: 1,
    unit: 'portion',
    nutrition: { kcal: 321, carbs: 20, protein: 10, fat: 12, fiber: 3, sugar: 2, salt: 0.3 },
  }, KONTEXT);

  const SQL = await initSqlJs();
  const wieder = createDbAdapter(SQL, db.export());
  assert.equal(wieder.prepare('SELECT COUNT(*) AS c FROM nutrition_entries').get().c, 1);
  assert.equal(wieder.prepare("SELECT json_extract(data_json, '$.name') AS name FROM user_profiles WHERE user_id=1").get().name, 'Testperson');
  assert.equal(profileResponse(wieder, 1).weight.weight_kg, 80);
});
