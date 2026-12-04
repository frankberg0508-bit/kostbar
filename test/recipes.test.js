import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { validateRecipe, createRecipe, getRecipe, updateRecipe, deleteRecipe, searchRecipes } from '../src/recipes.js';

const gut = (o = {}) => ({
  title: 'Quark mit Beeren', category: 'Frühstück', role: 'fruehstueck', prep_min: 5, servings: 1,
  kcal: 250, carbs: 15, protein: 30, fat: 5, nutrition_source: 'eigen',
  tolerance_note: 'Kein Saft dazu',
  ingredients: [{ name: 'Magerquark', amount: 250, unit: 'g' }, { name: 'Beeren', amount: 100, unit: 'g' }],
  steps: ['Quark in die Schüssel', 'Beeren dazu'], ...o,
});

test('A1.1 Datenbank wird angelegt, zweiter Start ändert nichts', () => {
  const db = openDb(':memory:');
  const v = db.prepare('PRAGMA user_version').get().user_version;
  assert.ok(v >= 1);
  createRecipe(db, gut());
  const db2 = openDb(':memory:');
  assert.equal(db2.prepare('PRAGMA user_version').get().user_version, v);
});

test('A1.2 Rezept anlegen liefert ID und alle Felder', () => {
  const db = openDb(':memory:');
  const r = createRecipe(db, gut());
  assert.ok(Number.isInteger(r.id));
  const g = getRecipe(db, r.id);
  assert.equal(g.title, 'Quark mit Beeren');
  assert.equal(g.prep_min, 5);
  assert.equal(g.servings, 1);
  assert.equal(g.kcal, 250);
  assert.equal(g.tolerance_note, 'Kein Saft dazu');
  assert.deepEqual(g.ingredients.map(i => i.name), ['Magerquark', 'Beeren']);
  assert.deepEqual(g.steps, ['Quark in die Schüssel', 'Beeren dazu']);
});

test('A1.3 Ungültige Eingaben werden mit Feldliste abgelehnt', () => {
  const fehler = (o) => validateRecipe(gut(o)).map(e => e.field);
  assert.deepEqual(validateRecipe(gut()), []);
  assert.ok(fehler({ title: '  ' }).includes('title'));
  assert.ok(fehler({ servings: 0 }).includes('servings'));
  assert.ok(fehler({ kcal: -1 }).includes('kcal'));
  assert.ok(fehler({ role: 'nachtisch' }).includes('role'));
  assert.ok(fehler({ prep_min: 'abc' }).includes('prep_min'));
  assert.ok(fehler({ nutrition_source: 'raten' }).includes('nutrition_source'));
  assert.ok(fehler({ ingredients: [{ name: '', amount: 1, unit: 'g' }] }).includes('ingredients'));
  // unplausibel: 100 g KH = 400 kcal, aber nur 250 kcal angegeben
  assert.ok(fehler({ carbs: 100 }).includes('carbs'));
  const db = openDb(':memory:');
  assert.throws(() => createRecipe(db, gut({ title: '' })), (e) => e.status === 400 && e.errors[0].field === 'title');
});

test('A1.4 Bearbeiten ersetzt Zutaten/Schritte, Löschen, unbekannte ID', () => {
  const db = openDb(':memory:');
  const r = createRecipe(db, gut());
  updateRecipe(db, r.id, gut({ title: 'Skyr mit Beeren', ingredients: [{ name: 'Skyr', amount: 250, unit: 'g' }], steps: ['Mischen'] }));
  const g = getRecipe(db, r.id);
  assert.equal(g.title, 'Skyr mit Beeren');
  assert.equal(g.ingredients.length, 1);
  assert.deepEqual(g.steps, ['Mischen']);
  assert.equal(deleteRecipe(db, r.id), true);
  assert.equal(getRecipe(db, r.id), null);
  assert.equal(deleteRecipe(db, r.id), false);
  assert.throws(() => updateRecipe(db, 999, gut()), (e) => e.status === 404);
  // keine verwaisten Zutaten
  assert.equal(db.prepare('SELECT COUNT(*) c FROM recipe_ingredients').get().c, 0);
});

test('A1.5 Suche nach Titel, Zutat, Kategorie, Rolle, Zeit', () => {
  const db = openDb(':memory:');
  createRecipe(db, gut());
  createRecipe(db, gut({ title: 'Linsensalat', category: 'Abend', role: 'abend', prep_min: 30, kcal: 450, carbs: 40, ingredients: [{ name: 'Linsen', amount: 200, unit: 'g' }] }));
  assert.equal(searchRecipes(db, { q: 'LINSEN' }).length, 1);       // Titel + Zutat, ohne Groß/Klein
  assert.equal(searchRecipes(db, { q: 'magerquark' }).length, 1);   // nur über Zutat
  assert.equal(searchRecipes(db, { role: 'abend' }).length, 1);
  assert.equal(searchRecipes(db, { category: 'Frühstück' }).length, 1);
  assert.equal(searchRecipes(db, { maxMin: 10 }).length, 1);
  assert.equal(searchRecipes(db, {}).length, 2);
  assert.equal(searchRecipes(db, { q: '%' }).length, 0);            // Platzhalter sind kein Wildcard
});

test('A1.5a Dessert-Filter zeigt süße Snacks, normale Snacks bleiben getrennt', () => {
  const db = openDb(':memory:');
  createRecipe(db, gut({ title: 'Schokocreme', category: 'Genuss', role: 'snack', tags: ['genuss', 'suess'] }));
  createRecipe(db, gut({ title: 'Gemüsesticks', category: 'Salat', role: 'snack', tags: ['herzhaft'] }));
  assert.deepEqual(searchRecipes(db, { role: 'dessert' }).map(r => r.title), ['Schokocreme']);
  assert.equal(searchRecipes(db, { role: 'snack' }).length, 2);
});

test('A1.6 Schätzung wird als estimated gekennzeichnet', () => {
  const db = openDb(':memory:');
  const a = createRecipe(db, gut({ nutrition_source: 'schaetzung' }));
  const b = createRecipe(db, gut({ nutrition_source: 'eigen' }));
  assert.equal(getRecipe(db, a.id).estimated, true);
  assert.equal(getRecipe(db, b.id).estimated, false);
});
