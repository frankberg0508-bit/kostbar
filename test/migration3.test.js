import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb, MIGRATIONS } from '../src/db.js';
import { createRecipe, getRecipe, updateRecipe, searchRecipes, validateRecipe, imageUrl, normalizeImagePath } from '../src/recipes.js';

const spalten = (db, t) => db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);
const gut = (o = {}) => ({
  title: 'Quark mit Beeren', category: 'Quark', role: 'fruehstueck', prep_min: 5, servings: 1,
  kcal: 213, carbs: 17, protein: 31, fat: 1, nutrition_source: 'eigen', tolerance_note: '',
  ingredients: [{ name: 'Magerquark', amount: 250, unit: 'g' }], steps: ['Rühren'], ...o,
});

test('Migration 3: Tabellen ingredients/products, neue Spalten an recipes und recipe_ingredients', () => {
  const db = openDb(':memory:');
  assert.ok(MIGRATIONS.length >= 3);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
  for (const s of ['key', 'name', 'department', 'kcal', 'carbs', 'sugar', 'protein', 'fat', 'fiber', 'piece_weight_g', 'pack_amount', 'pack_unit', 'pack_label', 'image', 'source', 'as_of'])
    assert.ok(spalten(db, 'ingredients').includes(s), 'ingredients.' + s);
  for (const s of ['barcode', 'name', 'brand', 'store', 'ingredient_key', 'pack_amount', 'pack_unit', 'kcal', 'carbs', 'sugar', 'protein', 'fat', 'fiber', 'image', 'image_source', 'license', 'source', 'as_of'])
    assert.ok(spalten(db, 'products').includes(s), 'products.' + s);
  for (const s of ['slug', 'image', 'image_author', 'image_license', 'image_source', 'tags'])
    assert.ok(spalten(db, 'recipes').includes(s), 'recipes.' + s);
  assert.ok(spalten(db, 'recipe_ingredients').includes('ingredient_key'));
  // slug ist UNIQUE, aber mehrere alte Rezepte ohne slug sind erlaubt
  db.exec(`INSERT INTO recipes(title) VALUES ('a'), ('b')`);
  db.exec(`INSERT INTO recipes(title, slug) VALUES ('c', 'x')`);
  assert.throws(() => db.exec(`INSERT INTO recipes(title, slug) VALUES ('d', 'x')`), /UNIQUE/);
});

test('Migration 2 → 3: bestehende Rezepte und Pläne bleiben erhalten', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mahlzeit-'));
  const offen = [];
  try {
    const file = join(dir, 'v2.db');
    const alt = new DatabaseSync(file);
    alt.exec(MIGRATIONS[0]); alt.exec(MIGRATIONS[1]); alt.exec('PRAGMA user_version = 2');
    alt.exec(`INSERT INTO recipes(title, role, kcal, carbs) VALUES ('Altes Rezept', 'abend', 500, 40)`);
    alt.exec(`INSERT INTO recipe_ingredients(recipe_id, pos, name, amount, unit) VALUES (1, 0, 'Brot', 100, 'g')`);
    alt.exec(`INSERT INTO plans(week_start, seed) VALUES ('2026-11-16', 5)`);
    alt.exec(`INSERT INTO plan_items(plan_id, day, role, recipe_id) VALUES (1, 0, 'abend', 1)`);
    alt.close();
    const neu = openDb(file); offen.push(neu);
    assert.equal(neu.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
    const r = getRecipe(neu, 1);
    assert.equal(r.title, 'Altes Rezept');
    assert.equal(r.kcal, 500);
    assert.equal(r.slug, null);
    assert.equal(r.image_url, null);
    assert.deepEqual(r.tags, []);
    assert.deepEqual(r.ingredients.map(i => ({ ...i })), [{ name: 'Brot', amount: 100, unit: 'g', ingredient_key: null }]);
    assert.equal(neu.prepare('SELECT COUNT(*) c FROM plan_items').get().c, 1);
    neu.close(); offen.pop();
    const nochmal = openDb(file); offen.push(nochmal);
    assert.equal(nochmal.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
  } finally {
    for (const d of offen) d.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Bildpfade: relativ zu katalog/ oder mit Präfix, Ausbruch und fremde Wurzeln abgelehnt', () => {
  assert.equal(normalizeImagePath('bilder/rezepte/quark.jpg'), 'bilder/rezepte/quark.jpg');
  assert.equal(normalizeImagePath('katalog/bilder/rezepte/quark.jpg'), 'bilder/rezepte/quark.jpg');
  assert.equal(normalizeImagePath('./katalog/bilder/rezepte/quark.jpg'), 'bilder/rezepte/quark.jpg');
  assert.equal(normalizeImagePath('/bilder/rezepte/quark.jpg'), 'bilder/rezepte/quark.jpg');
  assert.equal(normalizeImagePath('katalog\\bilder\\produkte\\4000.png'), 'bilder/produkte/4000.png');
  assert.equal(normalizeImagePath(null), null);
  assert.equal(normalizeImagePath(''), null);
  for (const bad of ['bilder/../server.js', '../bilder/x.jpg', 'daten/x.jpg', 'https://example.org/x.jpg', 'bilder/', 'bilder/x.exe'])
    assert.throws(() => normalizeImagePath(bad), Error, bad);
  assert.equal(imageUrl('bilder/rezepte/quark beeren.jpg'), '/bilder/rezepte/quark%20beeren.jpg');
  assert.equal(imageUrl(null), null);
});

test('Rezept mit slug, Bild, Bildnachweis, tags und Quelle „berechnet" (estimated: false)', () => {
  const db = openDb(':memory:');
  const r = createRecipe(db, gut({ slug: 'quark-beeren', nutrition_source: 'berechnet', tags: ['schnell', 'vegetarisch'],
    image: 'katalog/bilder/rezepte/quark-beeren.jpg', image_author: 'Testfotograf', image_license: 'CC BY 4.0', image_source: 'https://commons.wikimedia.org/wiki/File:Test.jpg',
    ingredients: [{ name: 'Magerquark', amount: 250, unit: 'g', ingredient_key: 'magerquark' }] }));
  assert.equal(r.slug, 'quark-beeren');
  assert.equal(r.estimated, false);
  assert.equal(r.nutrition_source, 'berechnet');
  assert.equal(r.image, 'bilder/rezepte/quark-beeren.jpg');
  assert.equal(r.image_url, '/bilder/rezepte/quark-beeren.jpg');
  assert.equal(r.image_author, 'Testfotograf');
  assert.equal(r.image_license, 'CC BY 4.0');
  assert.deepEqual(r.tags, ['schnell', 'vegetarisch']);
  assert.equal(r.ingredients[0].ingredient_key, 'magerquark');
  const [l] = searchRecipes(db, {});
  assert.equal(l.image_url, '/bilder/rezepte/quark-beeren.jpg');
  assert.deepEqual(l.tags, ['schnell', 'vegetarisch']);
  assert.equal(l.slug, 'quark-beeren');
  // Bearbeiten über die Oberfläche (ohne Bildfelder) behält Bild, slug und tags
  const u = updateRecipe(db, r.id, gut({ title: 'Quark neu' }));
  assert.equal(u.title, 'Quark neu');
  assert.equal(u.slug, 'quark-beeren');
  assert.equal(u.image_url, '/bilder/rezepte/quark-beeren.jpg');
  assert.deepEqual(u.tags, ['schnell', 'vegetarisch']);
  // Rundreise: Antwort zurückschicken ändert nichts
  const rund = updateRecipe(db, r.id, u);
  assert.equal(rund.image, 'bilder/rezepte/quark-beeren.jpg');
});

test('Validierung: slug, tags, Bild und doppelter slug → Feldliste', () => {
  const felder = (o) => validateRecipe(gut(o)).map(e => e.field).sort();
  assert.deepEqual(felder({ nutrition_source: 'berechnet' }), []);
  assert.deepEqual(felder({ slug: 'Groß Buchstaben', tags: 'x', image: '../x.jpg', image_author: 5 }), ['image', 'image_author', 'slug', 'tags']);
  assert.deepEqual(felder({ tags: ['ok', 3] }), ['tags']);
  const db = openDb(':memory:');
  createRecipe(db, gut({ slug: 'eins' }));
  const zwei = createRecipe(db, gut({ slug: 'zwei' }));
  assert.throws(() => createRecipe(db, gut({ slug: 'eins' })), e => e.status === 400 && e.errors[0].field === 'slug');
  assert.throws(() => updateRecipe(db, zwei.id, gut({ slug: 'eins' })), e => e.status === 400 && e.errors[0].field === 'slug');
});
