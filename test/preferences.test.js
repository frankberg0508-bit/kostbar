import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_USER_ID, SWIPE_CATEGORIES, SWIPE_RATINGS, PreferenceError,
  buildSwipeDeck, ensureUserRatingSchema, getSwipeDeck, getSwipeRating,
  isDessertRecipe, isDrinkRecipe, parseTags, setSwipeRating, swipeCategoryOf,
  swipeCategoryLabel, toRatingMap, undoSwipeRating,
} from '../src/preferences.js';

const recipe = (id, over = {}) => ({
  id,
  title: `Rezept ${id}`,
  category: '',
  role: 'abend',
  prep_min: 20,
  servings: 1,
  kcal: 500,
  carbs: 40,
  protein: 25,
  fat: 18,
  tags: '[]',
  image: null,
  image_ai: 0,
  ...over,
});

function newDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE recipes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'abend',
      prep_min INTEGER NOT NULL DEFAULT 0,
      servings REAL NOT NULL DEFAULT 1,
      kcal REAL NOT NULL DEFAULT 0,
      carbs REAL NOT NULL DEFAULT 0,
      protein REAL NOT NULL DEFAULT 0,
      fat REAL NOT NULL DEFAULT 0,
      tags TEXT NOT NULL DEFAULT '[]',
      image TEXT,
      image_ai INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE recipe_ratings (
      user_id TEXT NOT NULL,
      recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK (rating IN (-1, 1)),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, recipe_id)
    );
    CREATE TABLE plans (id INTEGER PRIMARY KEY AUTOINCREMENT, week_start TEXT);
    CREATE TABLE day_extras (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT);`);
  return db;
}

function addRecipes(db, rows) {
  const insert = db.prepare(`INSERT INTO recipes(id,title,category,role,prep_min,servings,kcal,carbs,protein,fat,tags,image,image_ai)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  for (const r of rows) insert.run(r.id, r.title, r.category, r.role, r.prep_min, r.servings, r.kcal, r.carbs, r.protein, r.fat, r.tags, r.image, r.image_ai);
}

const SEED = [
  recipe(1, { title: 'Magerquark mit Beeren', category: 'Frühstück', role: 'fruehstueck' }),
  recipe(2, { title: 'Overnight Oats', category: 'Haferflocken', role: 'fruehstueck', tags: '["suess"]' }),
  recipe(3, { title: 'Linsencurry', role: 'mittag', category: 'Pfanne' }),
  recipe(4, { title: 'Apfelkuchen', role: 'abend', category: 'Genuss', tags: '["suess","genuss"]' }),
  recipe(5, { title: 'Banana milkshake', role: 'abend', category: 'Pfanne' }),
  recipe(6, { title: 'Nüsse', role: 'snack', category: 'Zwischendurch' }),
  recipe(7, { title: 'Kakao-Quarkcreme', role: 'snack', category: 'Quark', tags: '["suess"]' }),
];

test('Swipe-Kategorien: sechs feste Schlüssel, Getränk/Dessert vor Rolle, süßes Frühstück bleibt Frühstück', () => {
  assert.deepEqual(SWIPE_CATEGORIES.map(c => c.key), ['fruehstueck', 'mittagessen', 'abendbrot', 'dessert', 'getraenke', 'snacks']);
  assert.deepEqual(SWIPE_CATEGORIES.map(c => c.label), ['Frühstück', 'Mittagessen', 'Abendbrot', 'Dessert', 'Getränke', 'Snacks']);
  assert.equal(swipeCategoryOf(SEED[0]), 'fruehstueck');
  assert.equal(swipeCategoryOf(SEED[1]), 'fruehstueck');
  assert.equal(swipeCategoryOf(SEED[2]), 'mittagessen');
  assert.equal(swipeCategoryOf(SEED[3]), 'dessert');
  assert.equal(swipeCategoryOf(SEED[4]), 'getraenke');
  assert.equal(swipeCategoryOf(SEED[5]), 'snacks');
  assert.equal(swipeCategoryOf(SEED[6]), 'dessert');
  assert.equal(swipeCategoryOf({ title: 'Saftiger Mandarinenkuchen', role: 'abend', category: 'Genuss', tags: '["suess"]' }), 'dessert');
  assert.equal(swipeCategoryOf({ title: 'Kakao-Chia-Quark', role: 'fruehstueck', category: 'Quark', tags: '["suess"]' }), 'fruehstueck');
  assert.equal(swipeCategoryOf({ title: 'Kakao korzenne (spiced hot cocoa)', role: 'abend', category: 'Pfanne', tags: '[]' }), 'getraenke');
  assert.equal(swipeCategoryOf({ title: 'Unbekannt', role: 'zwischendurch' }), null);
  assert.equal(swipeCategoryLabel('abendbrot'), 'Abendbrot');
  assert.equal(isDrinkRecipe({ title: 'Avocadoshake' }), true);
  assert.equal(isDessertRecipe({ title: 'Kuchen', role: 'abend' }), false);
  assert.deepEqual(parseTags('["suess","dessert"]'), ['suess', 'dessert']);
  assert.deepEqual(parseTags('kaputt'), []);
  assert.equal(DEFAULT_USER_ID, 'lokal');
  assert.deepEqual(SWIPE_RATINGS, { LIKE: 1, DISLIKE: -1, NONE: 0 });
});

test('Reiner Deck: Kategorie, Limit und bereits bewertete Rezepte werden gefiltert', () => {
  const ratings = new Map([[1, SWIPE_RATINGS.LIKE], [2, SWIPE_RATINGS.DISLIKE]]);
  assert.deepEqual(buildSwipeDeck(SEED, { category: 'fruehstueck', ratings }).map(c => c.id), []);
  assert.deepEqual(buildSwipeDeck(SEED, { ratings, limit: 3 }).map(c => c.id), [3, 4, 5]);
  assert.deepEqual(buildSwipeDeck(SEED, { category: 'getraenke' }).map(c => c.id), [5]);
  assert.deepEqual(buildSwipeDeck(SEED, { category: 'snacks' }).map(c => c.id), [6]);
  assert.deepEqual(buildSwipeDeck(SEED, { rating: 0, limit: 0 }).map(c => c.id), []);
  assert.equal(buildSwipeDeck(SEED, { limit: 500 }).length, SEED.length);
  assert.deepEqual(toRatingMap({ 1: 1, 2: -1, 3: 0 }), new Map([[1, 1], [2, -1]]));
  assert.deepEqual(toRatingMap([{ recipe_id: 3, rating: 1 }, { id: 4, rating: '0' }]), new Map([[3, 1]]));
  assert.throws(() => buildSwipeDeck(SEED, { category: 'fruehstueck-typ' }), (e) => e instanceof PreferenceError && e.code === 'INVALID_CATEGORY');
  assert.deepEqual(buildSwipeDeck(SEED, { category: 'fruehstueck' }).map(c => c.swipe_category), ['fruehstueck', 'fruehstueck']);
  assert.equal(buildSwipeDeck(SEED, { limit: 1 })[0].rating, 0);
});

test('DB: Nutzertrennung, Bewertung, Zurücknehmen und offener Deck ohne Plan-/Tagebuchwirkung', () => {
  const db = newDb();
  addRecipes(db, SEED);
  const beforePlans = db.prepare('SELECT COUNT(*) AS c FROM plans').get().c;
  const beforeExtras = db.prepare('SELECT COUNT(*) AS c FROM day_extras').get().c;

  assert.deepEqual(getSwipeDeck(db, { userId: 'anna', category: 'fruehstueck', limit: 10 }).map(c => c.id), [1, 2]);
  assert.deepEqual(getSwipeDeck(db, { userId: 'anna', category: 'dessert' }).map(c => c.id), [4, 7]);
  assert.deepEqual(getSwipeDeck(db, { userId: 'anna', limit: 2 }).map(c => c.id), [4, 5]);

  assert.deepEqual(setSwipeRating(db, 'anna', 1, 1), { recipe_id: 1, rating: 1, previous_rating: 0 });
  assert.deepEqual(getSwipeRating(db, 'anna', 1), { recipe_id: 1, rating: 1 });
  assert.deepEqual(getSwipeDeck(db, { userId: 'anna', category: 'fruehstueck' }).map(c => c.id), [2]);
  assert.deepEqual(getSwipeDeck(db, { userId: 'ben', category: 'fruehstueck' }).map(c => c.id), [1, 2]);

  assert.deepEqual(setSwipeRating(db, 'anna', 1, -1), { recipe_id: 1, rating: -1, previous_rating: 1 });
  assert.deepEqual(getSwipeRating(db, 'anna', 1), { recipe_id: 1, rating: -1 });
  assert.deepEqual(undoSwipeRating(db, 'anna', 1, 1), { recipe_id: 1, rating: 1, previous_rating: -1 });
  assert.deepEqual(getSwipeRating(db, 'anna', 1), { recipe_id: 1, rating: 1 });
  assert.deepEqual(undoSwipeRating(db, 'anna', 1, 0), { recipe_id: 1, rating: 0, previous_rating: 1 });
  assert.deepEqual(getSwipeRating(db, 'anna', 1), { recipe_id: 1, rating: 0 });
  assert.deepEqual(getSwipeDeck(db, { userId: 'anna', category: 'fruehstueck' }).map(c => c.id), [1, 2]);

  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM plans').get().c, beforePlans);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM day_extras').get().c, beforeExtras);
  assert.throws(() => setSwipeRating(db, 'anna', 1, 2), (e) => e instanceof PreferenceError && e.code === 'INVALID_RATING');
  assert.throws(() => setSwipeRating(db, 'anna', 999, 1), (e) => e instanceof PreferenceError && e.code === 'RECIPE_NOT_FOUND');
  assert.throws(() => getSwipeDeck(db, { userId: '', category: 'fruehstueck' }), (e) => e instanceof PreferenceError && e.code === 'INVALID_USER');
});

test('Migration: alte Ein-Nutzer-Tabelle bekommt user_id und behält bestehende Bewertungen', () => {
  const db = newDb();
  db.exec(`DROP TABLE recipe_ratings;
    CREATE TABLE recipe_ratings (
      recipe_id INTEGER PRIMARY KEY REFERENCES recipes(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK (rating IN (-1, 1)),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );`);
  addRecipes(db, [SEED[0], SEED[1]]);
  db.prepare('INSERT INTO recipe_ratings(recipe_id, rating) VALUES (?, ?)').run(1, 1);
  assert.deepEqual(ensureUserRatingSchema(db), { created: false, migrated: true, userAware: true });
  const columns = db.prepare('PRAGMA table_info(recipe_ratings)').all().map(c => c.name);
  assert.ok(columns.includes('user_id'));
  assert.deepEqual(getSwipeRating(db, DEFAULT_USER_ID, 1), { recipe_id: 1, rating: 1 });
  assert.deepEqual(getSwipeDeck(db, { userId: DEFAULT_USER_ID, category: 'fruehstueck' }).map(c => c.id), [2]);
  assert.deepEqual(setSwipeRating(db, 'zweite-person', 1, -1), { recipe_id: 1, rating: -1, previous_rating: 0 });
});
