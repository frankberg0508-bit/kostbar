import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS, openDb } from '../src/db.js';
import {
  ensureNutritionSchema, NUTRITION_COLUMNS, CONTRACT_COLUMNS, addEntry, getEntry, listEntries, updateEntry, deleteEntry,
  dayTotals, searchFoods, skaliereRezeptZutaten,
} from '../src/nutrition-diary.js';

const AT = new Date('2026-11-20T08:20:00');
const LATER = new Date('2026-11-20T09:30:00');

function seed() {
  const db = openDb(':memory:');
  ensureNutritionSchema(db);
  const ing = db.prepare(`INSERT INTO ingredients(key,name,department,kcal,carbs,sugar,protein,fat,fiber,piece_weight_g,image,source,as_of)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  ing.run('haferflocken', 'Haferflocken', 'Getreide', 370, 59, 1, 13, 7, 10, null, null, 'katalog', '2026-10-01');
  ing.run('ei', 'Ei', 'Eier', 137, 1.5, 0.4, 12, 9.5, 0, 60, null, 'katalog', '2026-10-01');
  ing.run('magerquark', 'Magerquark', 'Milchprodukte', 67, 4, 4, 12, 0.3, 0, null, null, 'katalog', '2026-10-01');
  db.prepare("INSERT INTO users(id,name) VALUES (2,'Anna')").run();
  db.prepare(`INSERT INTO products(barcode,name,brand,store,pack_amount,pack_unit,kcal,carbs,sugar,protein,fat,fiber,license,source,as_of)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run('4000000000001', 'Speisequark', 'Käserei', 'Markt', 500, 'g', 67, 4, 4, 12, 0.3, 0, 'ODbL', 'off-export', '2026-10-01');
  const rec = db.prepare(`INSERT INTO recipes(title,category,role,prep_min,servings,kcal,carbs,protein,fat,nutrition_source,slug,tags)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  rec.run('Quark mit Beeren', 'Frühstück', 'fruehstueck', 10, 2, 500, 50, 30, 20, 'berechnet', 'quark-beeren', '[]');
  rec.run('Geschätzter Kuchen', 'Genuss', 'snack', 5, 1, 350, 45, 5, 15, 'schaetzung', 'kuchen', '[]');
  return db;
}

test('Schema nutrition_entries enthält den vereinbarten Vertrag; photo_ref ist das optionale Zusatzfeld aus Migration 15', () => {
  const db = seed();
  const cols = db.prepare('PRAGMA table_info(nutrition_entries)').all().map(c => c.name);
  assert.deepEqual(cols, NUTRITION_COLUMNS);
  assert.deepEqual(cols.filter(c => c !== 'photo_ref'), CONTRACT_COLUMNS);
  assert.deepEqual(CONTRACT_COLUMNS, ['id', 'user_id', 'date', 'time', 'role', 'source_type', 'source_id', 'title', 'amount', 'unit', 'grams',
    'preparation', 'nutrition_json', 'kcal', 'carbs', 'protein', 'fat', 'fiber', 'sugar', 'estimated', 'plan_item_id', 'created_at', 'updated_at', 'status', 'salt']);
});

test('Zutat: Snapshot je 100 g, Tageswerte, Stückgewicht und leere optionale Werte', () => {
  const db = seed();
  const e = addEntry(db, { date: '2026-11-20', time: '08:15', role: 'fruehstueck', source_type: 'ingredient', source_id: 'haferflocken',
    amount: 60, unit: 'g', preparation: 'roh' }, { now: AT });
  assert.equal(e.title, 'Haferflocken');
  assert.equal(e.grams, 60);
  assert.equal(e.kcal, 222);
  assert.equal(e.carbs, 35.4);
  assert.equal(e.protein, 7.8);
  assert.equal(e.fat, 4.2);
  assert.equal(e.fiber, 6);
  assert.equal(e.sugar, 0.6);
  assert.equal(e.estimated, false);
  assert.equal(e.created_at, '2026-11-20T08:20:00');
  assert.equal(e.updated_at, '2026-11-20T08:20:00');
  assert.equal(e.snapshot.basis, '100g');
  assert.deepEqual(e.snapshot.per, { kcal: 370, carbs: 59, protein: 13, fat: 7, fiber: 10, sugar: 1 });

  const ei = addEntry(db, { date: '2026-11-21', time: '12:00', role: 'mittag', source_type: 'ingredient', source_id: 'ei', amount: 2, unit: 'stk' }, { now: AT });
  assert.equal(ei.grams, 120);
  assert.equal(ei.kcal, 164.4);
  assert.equal(ei.protein, 14.4);
});

test('Snapshot bleibt nach Katalogänderung unverändert; Update skaliert nur den Snapshot und führt Historie', () => {
  const db = seed();
  const e = addEntry(db, { date: '2026-11-20', time: '08:15', role: 'fruehstueck', source_type: 'ingredient', source_id: 'haferflocken',
    amount: 60, unit: 'g' }, { now: AT });
  db.prepare(`UPDATE ingredients SET name='Haferflocken neu', kcal=999, carbs=1 WHERE key='haferflocken'`).run();
  const unverändert = getEntry(db, e.id);
  assert.equal(unverändert.title, 'Haferflocken');
  assert.equal(unverändert.kcal, 222);
  assert.equal(unverändert.snapshot.per.kcal, 370);

  const up = updateEntry(db, e.id, { amount: 90 }, { now: LATER });
  assert.equal(up.amount, 90);
  assert.equal(up.grams, 90);
  assert.equal(up.kcal, 333);
  assert.equal(up.carbs, 53.1);
  assert.equal(up.protein, 11.7);
  assert.equal(up.fat, 6.3);
  assert.equal(up.fiber, 9);
  assert.equal(up.sugar, 0.9);
  assert.equal(up.created_at, '2026-11-20T08:20:00');
  assert.equal(up.updated_at, '2026-11-20T09:30:00');
  assert.equal(up.history.length, 1);
  assert.equal(up.history[0].amount, 60);
  assert.equal(up.history[0].totals.kcal, 222);
});

test('Produkt: Nährwerte je 100 g aus der Quelle, Metadaten im Snapshot', () => {
  const db = seed();
  const e = addEntry(db, { date: '2026-11-20', time: '12:00', role: 'mittag', source_type: 'product', source_id: '4000000000001', amount: 250, unit: 'g' }, { now: AT });
  assert.equal(e.title, 'Speisequark');
  assert.equal(e.grams, 250);
  assert.equal(e.kcal, 167.5);
  assert.equal(e.carbs, 10);
  assert.equal(e.protein, 30);
  assert.equal(e.fat, 0.8);
  assert.equal(e.snapshot.source.barcode, '4000000000001');
  assert.equal(e.snapshot.source.license, 'ODbL');
});

test('Rezept: Portionen, geschätzte Quelle und leere Faser-/Zuckerwerte', () => {
  const db = seed();
  const e = addEntry(db, { date: '2026-11-20', time: '18:00', role: 'abend', source_type: 'recipe', source_id: '1', amount: 2, unit: 'portion' }, { now: AT });
  assert.equal(e.title, 'Quark mit Beeren');
  assert.equal(e.amount, 2);
  assert.equal(e.grams, null);
  assert.equal(e.kcal, 1000);
  assert.equal(e.carbs, 100);
  assert.equal(e.protein, 60);
  assert.equal(e.fat, 40);
  assert.equal(e.fiber, null);
  assert.equal(e.sugar, null);
  assert.equal(e.snapshot.basis, 'portion');
  assert.equal(e.estimated, false);

  const kuchen = addEntry(db, { date: '2026-11-20', time: '16:00', role: 'snack', source_type: 'recipe', source_id: '2', amount: 1, unit: 'portion' }, { now: AT });
  assert.equal(kuchen.estimated, true);
  assert.equal(kuchen.kcal, 350);
});

test('Manueller Eintrag: Pflichtwerte, Schätzkennzeichen und Ersetzen der Nährwerte', () => {
  const db = seed();
  const e = addEntry(db, { date: '2026-11-20', time: '20:00', role: 'abend', title: 'Eigene Mahlzeit', amount: 250, unit: 'g',
    nutrition: { kcal: 350, carbs: 40, protein: 20, fat: 10, fiber: 5, sugar: 12 } }, { now: AT });
  assert.equal(e.source_type, 'manual');
  assert.equal(e.source_id, null);
  assert.equal(e.grams, 250);
  assert.equal(e.kcal, 350);
  assert.equal(e.sugar, 12);
  assert.equal(e.estimated, true);
  assert.equal(e.snapshot.basis, 'entry');

  const up = updateEntry(db, e.id, { nutrition: { kcal: 420, carbs: 45, protein: 22, fat: 12, fiber: 6, sugar: 15 } }, { now: LATER });
  assert.equal(up.kcal, 420);
  assert.equal(up.carbs, 45);
  assert.equal(up.sugar, 15);
  assert.equal(up.history.length, 1);
  assert.equal(up.history[0].totals.kcal, 350);
});

test('Eingaben am Rand: Datum, Zeit, Rolle, Menge, Einheit, Quelle, Nährwerte, Flags', () => {
  const db = seed();
  const base = { date: '2026-11-20', time: '08:00', role: 'fruehstueck', source_type: 'ingredient', source_id: 'haferflocken', amount: 50, unit: 'g' };
  const denied = (patch, field, status = 400) => assert.throws(
    () => addEntry(db, { ...base, ...patch }, { now: AT }),
    (err) => err.status === status && err.errors.some(e => e.field === field),
  );
  denied({ date: '2026-02-30' }, 'date');
  denied({ time: '24:00' }, 'time');
  denied({ role: 'nacht' }, 'role');
  denied({ amount: 0 }, 'amount');
  denied({ amount: '50' }, 'amount');
  denied({ amount: 10001 }, 'amount');
  denied({ unit: 'tasse' }, 'unit');
  denied({ source_type: 'zauber' }, 'source_type');
  denied({ source_id: 'gibtsnicht' }, 'source_id', 404);
  denied({ preparation: 'frittiert' }, 'preparation');
  denied({ estimated: 'ja' }, 'estimated');
  denied({ plan_item_id: 0 }, 'plan_item_id');
  denied({ user_id: '' }, 'user_id');
  denied({ source_type: 'manual', source_id: null, title: 'Ohne Werte' }, 'nutrition');
  denied({ source_type: 'manual', source_id: null, title: 'Negativ', nutrition: { kcal: -1, carbs: 0, protein: 0, fat: 0 } }, 'nutrition.kcal');
  denied({ title: 'x'.repeat(201) }, 'title');
  assert.throws(() => updateEntry(db, 9999, { amount: 100 }), (err) => err.status === 404);
});

test('Gemeinsame Suche: Zutaten, Produkte und Rezepte mit einheitlichem Treffertyp', () => {
  const db = seed();
  const s = searchFoods(db, { q: 'quark' });
  assert.equal(s.count, 3);
  assert.deepEqual(new Set(s.items.map(i => i.type)), new Set(['ingredient', 'product', 'recipe']));
  for (const item of s.items) {
    for (const key of ['type', 'source', 'source_id', 'title', 'nutrition', 'portions', 'estimated', 'source_info', 'license'])
      assert.ok(Object.hasOwn(item, key), `${item.type}: ${key} fehlt`);
    assert.ok(Array.isArray(item.portions) && item.portions.length > 0);
    assert.ok(['100g', 'portion'].includes(item.nutrition.basis));
  }
  const recipe = s.items.find(i => i.type === 'recipe');
  assert.equal(recipe.source, 'recipes');
  assert.equal(recipe.nutrition.basis, 'portion');
  assert.equal(recipe.nutrition.kcal, 500);
  assert.equal(recipe.portions[0].unit, 'portion');
  const ingredient = s.items.find(i => i.type === 'ingredient');
  assert.deepEqual(ingredient.portions.map(p => p.key), ['100g']);
  assert.equal(ingredient.source_info.catalog, 'ingredients');

  const onlyRecipe = searchFoods(db, { q: 'quark', type: 'recipe' });
  assert.deepEqual(onlyRecipe.items.map(i => i.type), ['recipe']);
  assert.equal(searchFoods(db, { q: 'quark', limit: 1 }).items.length, 1);
  assert.equal(searchFoods(db, { q: 'quark', type: 'product' }).items[0].source_id, '4000000000001');
  assert.throws(() => searchFoods(db, { type: 'zauber' }), (err) => err.status === 400 && err.errors[0].field === 'type');
  assert.throws(() => searchFoods(db, { limit: 0 }), (err) => err.status === 400 && err.errors[0].field === 'limit');
  assert.throws(() => searchFoods(db, { q: 'x'.repeat(101) }), (err) => err.status === 400 && err.errors[0].field === 'q');
});

test('Tagessummen nach Rolle, Listenfilter und Nutzertrennung', () => {
  const db = seed();
  addEntry(db, { date: '2026-11-21', time: '08:00', role: 'fruehstueck', title: 'Frühstück', amount: 1, unit: 'portion',
    nutrition: { kcal: 500, carbs: 50, protein: 25, fat: 15, fiber: 5, sugar: 20 } }, { now: AT });
  addEntry(db, { date: '2026-11-21', time: '16:00', role: 'snack', title: 'Snack', amount: 1, unit: 'portion',
    nutrition: { kcal: 300, carbs: 30, protein: 10, fat: 10, fiber: 2, sugar: 8 } }, { now: AT });
  addEntry(db, { date: '2026-11-21', time: '09:00', user_id: 2, role: 'fruehstueck', title: 'Annas Frühstück', amount: 1, unit: 'portion',
    nutrition: { kcal: 111, carbs: 11, protein: 11, fat: 11 } }, { now: AT });

  const day = dayTotals(db, '2026-11-21');
  assert.equal(day.entry_count, 2); // Standardnutzer „local"
  assert.deepEqual(day.totals, { kcal: 800, carbs: 80, protein: 35, fat: 25, fiber: 7, sugar: 28, salt: null });
  assert.equal(day.salt_incomplete, true);
  assert.equal(day.by_role.fruehstueck.kcal, 500);
  assert.equal(day.by_role.snack.kcal, 300);
  assert.equal(day.by_role.mittag.kcal, 0);
  assert.equal(day.by_role.abend.kcal, 0);
  assert.equal(day.by_role.getraenk.kcal, 0);
  assert.equal(day.by_role.dessert.kcal, 0);

  assert.equal(listEntries(db, { date: '2026-11-21' }).length, 2);
  assert.equal(listEntries(db, { date: '2026-11-21', role: 'snack' }).length, 1);
  assert.equal(listEntries(db, { user_id: 2 }).length, 1);
  assert.equal(listEntries(db, { from: '2026-11-21', to: '2026-11-21' }).length, 2);
  assert.equal(listEntries(db, { from: '2026-11-22' }).length, 0);
  assert.throws(() => listEntries(db, { from: '2026-11-22', to: '2026-11-21' }), (err) => err.status === 400);
});

test('Löschen: genau einmal, fremde Nutzer sehen den Eintrag nicht', () => {
  const db = seed();
  const e = addEntry(db, { date: '2026-11-20', role: 'snack', title: 'Weg damit', amount: 1, unit: 'portion',
    nutrition: { kcal: 100, carbs: 1, protein: 1, fat: 1 } }, { now: AT });
  assert.equal(getEntry(db, e.id).title, 'Weg damit');
  assert.throws(() => deleteEntry(db, e.id, { user_id: 2 }), (err) => err.status === 404);
  assert.deepEqual(deleteEntry(db, e.id), { ok: true });
  assert.equal(getEntry(db, e.id), null);
  assert.throws(() => deleteEntry(db, e.id), (err) => err.status === 404);
});

test('Produktsalz bleibt bei Gewichts- und Mengenänderungen an den Snapshot gebunden', () => {
  const db = seed();
  const source_id = '4000000000001';
  db.prepare("UPDATE products SET salt=0.12, pack_unit='ml' WHERE barcode=?").run(source_id);
  assert.equal(searchFoods(db, { type: 'product' }).items[0].nutrition.salt, 0.12);
  const addProduct = (amount, unit, grams) => addEntry(db, { source_type: 'product', source_id, amount, unit, grams }, { now: AT });
  const weighed = addProduct(25, 'g');
  const liquid = addProduct(125, 'ml', 150);
  const pieces = addProduct(2, 'stk', 40);
  assert.equal(weighed.nutrition.salt, 0.03);
  assert.equal(liquid.salt, 0.18);
  assert.equal(pieces.salt, 0.048);
  assert.equal(pieces.snapshot.per.salt, 0.12);

  db.prepare('UPDATE products SET salt=9 WHERE barcode=?').run(source_id);
  const updated = updateEntry(db, pieces.id, { amount: 3 }, { now: LATER });
  assert.equal(updated.grams, 60);
  assert.equal(updated.salt, 0.072);
  assert.equal(updated.history.at(-1).totals.salt, 0.048);
  assert.equal(updateEntry(db, liquid.id, { amount: 250 }, { now: LATER }).salt, 0.36);
  const day = dayTotals(db, weighed.date);
  assert.equal(day.totals.salt, 0.462);
  assert.equal(day.salt_incomplete, false);
});

test('Tagessalz unterscheidet unbekannte Werte, bekannte Nullwerte und Planung', () => {
  const db = seed();
  const product = { source_type: 'product', source_id: '4000000000001', amount: 100, unit: 'g' };
  const add = (status) => addEntry(db, { ...product, status }, { now: AT });
  const check = (salt, incomplete) => {
    const day = dayTotals(db, '2026-11-20');
    assert.equal(day.totals.salt, salt);
    assert.equal(day.salt_incomplete, incomplete);
  };

  check(0, false);
  const planned = add('planned');
  assert.equal(planned.salt, null);
  check(0, false);

  const missing = add('eaten');
  assert.equal(missing.salt, null);
  check(null, true);
  db.prepare('UPDATE products SET salt=0 WHERE barcode=?').run(product.source_id);
  assert.equal(add('eaten').salt, 0);
  check(0, true);
  deleteEntry(db, missing.id);
  check(0, false);
  db.prepare('UPDATE products SET salt=1.5 WHERE barcode=?').run(product.source_id);
  const knownPlan = add('planned');
  check(0, false);
  updateEntry(db, knownPlan.id, { status: 'eaten' });
  check(1.5, false);
});

test('Migration 19 lässt Salz für historische Produkt-Einträge unbekannt', () => {
  const db = new DatabaseSync(':memory:');
  for (const migration of MIGRATIONS.slice(0, 18)) {
    if (typeof migration === 'function') migration(db);
    else db.exec(migration);
  }
  db.exec(`INSERT INTO products(barcode,name,salt) VALUES ('12345678','Produkt',1.5);
    INSERT INTO nutrition_entries(user_id,date,time,role,source_type,source_id,title,amount,unit,grams,nutrition_json)
    VALUES (1,'2026-11-20','12:00','mittag','product','12345678','Produkt',100,'g',100,'{"basis":"100g","per":{}}');`);
  db.exec(MIGRATIONS[18]);
  assert.equal(getEntry(db, 1).salt, null);
  assert.equal(updateEntry(db, 1, { amount: 150 }, { now: LATER }).salt, null);
  const day = dayTotals(db, '2026-11-20');
  assert.equal(day.totals.salt, null);
  assert.equal(day.salt_incomplete, true);
});

test('Rezeptzutaten skalieren mit der Portionsmenge', () => {
  const zutaten = [{ name: 'Magerquark', amount: 200, unit: 'g' }];
  assert.equal(skaliereRezeptZutaten(zutaten, 1, 2)[0].amount, 100);
  assert.equal(skaliereRezeptZutaten(zutaten, 2, 2)[0].amount, 200);
});
