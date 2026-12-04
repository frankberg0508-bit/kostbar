// Swipe-/Geschmacksbereich: reine Präferenzlogik und schmale DB-Funktionen.
// Ein Wisch schreibt ausschließlich in recipe_ratings — nie in Pläne, Tagebuch oder Sonstiges.
// Die Tabelle wird nutzerbezogen erwartet:
//   recipe_ratings(user_id, recipe_id, rating, updated_at, PRIMARY KEY(user_id, recipe_id))
// ensureUserRatingSchema() hebt die bisherige Ein-Nutzer-Tabelle einmalig auf dieses Schema an.

export const DEFAULT_USER_ID = 'lokal';
export const SWIPE_RATINGS = Object.freeze({ LIKE: 1, DISLIKE: -1, NONE: 0 });
export const SWIPE_CATEGORIES = Object.freeze([
  { key: 'fruehstueck', label: 'Frühstück' },
  { key: 'mittagessen', label: 'Mittagessen' },
  { key: 'abendbrot', label: 'Abendbrot' },
  { key: 'dessert', label: 'Dessert' },
  { key: 'getraenke', label: 'Getränke' },
  { key: 'snacks', label: 'Snacks' },
]);
const CATEGORY_KEYS = new Set(SWIPE_CATEGORIES.map(c => c.key));

export class PreferenceError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'PreferenceError';
    this.code = code;
  }
}

const fail = (message, code) => { throw new PreferenceError(message, code); };
const finite = (v, fallback = 0) => (v != null && Number.isFinite(Number(v)) ? Number(v) : fallback);

export function normalizeUserId(userId = DEFAULT_USER_ID) {
  if (userId == null) return DEFAULT_USER_ID;
  const value = String(userId).trim();
  if (!value) fail('user_id darf nicht leer sein', 'INVALID_USER');
  if (value.length > 200) fail('user_id ist zu lang', 'INVALID_USER');
  return value;
}

export function normalizeRecipeId(recipeId) {
  const id = Number(recipeId);
  if (!Number.isInteger(id) || id <= 0) fail('recipe_id muss eine positive Ganzzahl sein', 'INVALID_RECIPE');
  return id;
}

export function normalizeRating(rating) {
  const value = Number(rating);
  if (value !== SWIPE_RATINGS.LIKE && value !== SWIPE_RATINGS.DISLIKE && value !== SWIPE_RATINGS.NONE)
    fail('rating muss 1 (mag ich), -1 (nie wieder) oder 0 (zurücknehmen) sein', 'INVALID_RATING');
  return value;
}

export function normalizeLimit(limit = 20) {
  const n = Number(limit);
  if (!Number.isFinite(n) || n < 0) fail('limit muss eine Zahl ≥ 0 sein', 'INVALID_LIMIT');
  return Math.min(Math.floor(n), 500);
}

export function parseTags(tags) {
  if (Array.isArray(tags)) return tags.filter(t => typeof t === 'string');
  if (typeof tags !== 'string' || !tags.trim()) return [];
  try {
    const parsed = JSON.parse(tags);
    return Array.isArray(parsed) ? parsed.filter(t => typeof t === 'string') : [];
  } catch { return []; }
}

const DRINK_RE = /(shake|smoothie|lemonade|limonade|kompot|compote drink|drink|getr(?:ä|ae)nk|cocktail|punsch|bowle|mojito|margarita|negroni|spiced hot cocoa|hot cocoa|syrup drink|syrop)\b/i;

export function isDrinkRecipe(recipe) {
  const category = String(recipe?.category ?? '');
  return /getr(?:ä|ae)nk|drink/i.test(category) || DRINK_RE.test(String(recipe?.title ?? ''));
}

// Süße Snacks und Genussrezepte sind Dessert. Süße Frühstücksrezepte bleiben Frühstück.
export function isDessertRecipe(recipe) {
  const tags = parseTags(recipe?.tags);
  const category = String(recipe?.category ?? '').trim().toLowerCase();
  return category === 'genuss' || category === 'dessert'
    || tags.some(t => t.toLowerCase() === 'dessert')
    || (recipe?.role === 'snack' && tags.some(t => t.toLowerCase() === 'suess'));
}

// Eine Karte gehört genau einer Swipe-Kategorie an. Getränke haben Vorrang vor der Rolle.
export function swipeCategoryOf(recipe) {
  if (isDrinkRecipe(recipe)) return 'getraenke';
  if (isDessertRecipe(recipe)) return 'dessert';
  if (recipe?.role === 'fruehstueck') return 'fruehstueck';
  if (recipe?.role === 'mittag') return 'mittagessen';
  if (recipe?.role === 'abend') return 'abendbrot';
  if (recipe?.role === 'snack') return 'snacks';
  return null;
}

export const swipeCategoryLabel = (key) => SWIPE_CATEGORIES.find(c => c.key === key)?.label ?? '';

export function imageUrlFor(image) {
  if (!image) return null;
  const value = String(image).trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  return '/' + value.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/');
}

// Ratings dürfen als Map, Objekt ({ id: rating }) oder Liste von { recipe_id, rating } kommen.
export function toRatingMap(ratings) {
  const map = new Map();
  if (!ratings) return map;
  const put = (id, rating) => {
    const n = Number(rating);
    if ((n === SWIPE_RATINGS.LIKE || n === SWIPE_RATINGS.DISLIKE) && Number.isFinite(Number(id))) map.set(Number(id), n);
  };
  if (ratings instanceof Map) {
    for (const [id, rating] of ratings) put(id, rating);
  } else if (Array.isArray(ratings)) {
    for (const row of ratings) if (row) put(row.recipe_id ?? row.id, row.rating);
  } else if (typeof ratings === 'object') {
    for (const [id, rating] of Object.entries(ratings)) put(id, rating);
  }
  return map;
}

export const ratingOf = (ratings, recipeId) => toRatingMap(ratings).get(Number(recipeId)) ?? SWIPE_RATINGS.NONE;

export function toSwipeCard(recipe) {
  const tags = parseTags(recipe?.tags);
  const category = swipeCategoryOf(recipe);
  return {
    id: Number(recipe?.id),
    title: String(recipe?.title ?? ''),
    category: String(recipe?.category ?? ''),
    role: String(recipe?.role ?? ''),
    tags,
    prep_min: finite(recipe?.prep_min),
    servings: finite(recipe?.servings, 1),
    kcal: finite(recipe?.kcal),
    carbs: finite(recipe?.carbs),
    protein: finite(recipe?.protein),
    fat: finite(recipe?.fat),
    image_url: recipe?.image_url ?? imageUrlFor(recipe?.image),
    image_ai: Boolean(recipe?.image_ai),
    rating: SWIPE_RATINGS.NONE,
    swipe_category: category,
  };
}

// Reiner Kartenstapel: filtert Kategorie, bereits bewertete Rezepte und das Limit.
export function buildSwipeDeck(recipes, { category = null, limit = 20, ratings = null } = {}) {
  const cat = category == null || category === '' ? null : String(category);
  if (cat && !CATEGORY_KEYS.has(cat)) fail(`Unbekannte Swipe-Kategorie: ${cat}`, 'INVALID_CATEGORY');
  const max = normalizeLimit(limit);
  const rated = toRatingMap(ratings);
  if (max === 0) return [];
  const deck = [];
  const seen = new Set();
  for (const recipe of recipes ?? []) {
    const id = Number(recipe?.id);
    if (!Number.isInteger(id) || id <= 0 || seen.has(id) || rated.has(id)) continue;
    if (cat && swipeCategoryOf(recipe) !== cat) continue;
    seen.add(id);
    deck.push(toSwipeCard(recipe));
    if (deck.length >= max) break;
  }
  return deck;
}

const tableExists = (db, name) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));

// Legt das nutzerbezogene Schema an bzw. überführt die alte Tabelle ohne Datenverlust.
export function ensureUserRatingSchema(db) {
  if (!db || typeof db.prepare !== 'function' || typeof db.exec !== 'function')
    fail('Datenbankobjekt erwartet', 'INVALID_DB');
  if (!tableExists(db, 'recipe_ratings')) {
    db.exec(`CREATE TABLE recipe_ratings (
      user_id TEXT NOT NULL,
      recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK (rating IN (-1, 1)),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, recipe_id)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_recipe_ratings_user_recipe
      ON recipe_ratings(user_id, recipe_id);`);
    return { created: true, migrated: false, userAware: true };
  }

  const columns = db.prepare('PRAGMA table_info(recipe_ratings)').all().map(c => c.name);
  if (!columns.includes('user_id')) {
    const updated = columns.includes('updated_at') ? 'updated_at' : "datetime('now')";
    db.exec('BEGIN');
    try {
      db.exec(`ALTER TABLE recipe_ratings RENAME TO recipe_ratings_legacy;
        CREATE TABLE recipe_ratings (
          user_id TEXT NOT NULL,
          recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
          rating INTEGER NOT NULL CHECK (rating IN (-1, 1)),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (user_id, recipe_id)
        );
        INSERT INTO recipe_ratings(user_id, recipe_id, rating, updated_at)
          SELECT '${DEFAULT_USER_ID}', recipe_id, rating, ${updated} FROM recipe_ratings_legacy;
        DROP TABLE recipe_ratings_legacy;`);
      db.exec('COMMIT');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch { /* Rollback nur, wenn nötig. */ }
      throw e;
    }
    db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_recipe_ratings_user_recipe
      ON recipe_ratings(user_id, recipe_id);`);
    return { created: false, migrated: true, userAware: true };
  }

  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_recipe_ratings_user_recipe
    ON recipe_ratings(user_id, recipe_id);`);
  return { created: false, migrated: false, userAware: true };
}

export function getSwipeRating(db, userId, recipeId) {
  ensureUserRatingSchema(db);
  const user = normalizeUserId(userId);
  const id = normalizeRecipeId(recipeId);
  const row = db.prepare('SELECT rating FROM recipe_ratings WHERE user_id=? AND recipe_id=?').get(user, id);
  return { recipe_id: id, rating: row?.rating ?? SWIPE_RATINGS.NONE };
}

export function listSwipeRatings(db, userId) {
  ensureUserRatingSchema(db);
  const user = normalizeUserId(userId);
  return db.prepare('SELECT recipe_id, rating, updated_at FROM recipe_ratings WHERE user_id=? ORDER BY recipe_id').all(user);
}

// Liefert die vorherige Bewertung mit, damit die Oberfläche exakt zurücknehmen kann.
export function setSwipeRating(db, userId, recipeId, rating) {
  ensureUserRatingSchema(db);
  const user = normalizeUserId(userId);
  const id = normalizeRecipeId(recipeId);
  const value = normalizeRating(rating);
  if (!db.prepare('SELECT 1 FROM recipes WHERE id=?').get(id)) fail('Rezept nicht gefunden', 'RECIPE_NOT_FOUND');
  const previous = getSwipeRating(db, user, id).rating;
  if (value === SWIPE_RATINGS.NONE) {
    db.prepare('DELETE FROM recipe_ratings WHERE user_id=? AND recipe_id=?').run(user, id);
  } else {
    db.prepare(`INSERT INTO recipe_ratings(user_id, recipe_id, rating) VALUES (?, ?, ?)
      ON CONFLICT(user_id, recipe_id) DO UPDATE SET rating=excluded.rating, updated_at=datetime('now')`).run(user, id, value);
  }
  return { recipe_id: id, rating: value, previous_rating: previous };
}

// Zurücknehmen ist wieder nur eine Ratingschreibung, keine Plan- oder Tagebuchaktion.
export const undoSwipeRating = (db, userId, recipeId, previousRating = SWIPE_RATINGS.NONE) =>
  setSwipeRating(db, userId, recipeId, previousRating);

// Offene, noch nicht bewertete Rezepte für genau einen Nutzer. Kategorie und Limit werden in JS angewandt,
// damit dieselbe reine Klassifikation wie im Test und in der Oberfläche gilt.
export function getSwipeDeck(db, { userId = DEFAULT_USER_ID, category = null, limit = 20 } = {}) {
  ensureUserRatingSchema(db);
  const user = normalizeUserId(userId);
  const cat = category == null || category === '' ? null : String(category);
  if (cat && !CATEGORY_KEYS.has(cat)) fail(`Unbekannte Swipe-Kategorie: ${cat}`, 'INVALID_CATEGORY');
  const max = normalizeLimit(limit);
  const rows = db.prepare(`SELECT r.id, r.title, r.category, r.role, r.prep_min, r.servings, r.kcal,
      r.carbs, r.protein, r.fat, r.tags, r.image, r.image_ai
    FROM recipes r
    LEFT JOIN recipe_ratings rr
      ON rr.recipe_id=r.id AND rr.user_id=? AND rr.rating IN (-1, 1)
    WHERE rr.recipe_id IS NULL
    ORDER BY r.title COLLATE NOCASE, r.id`).all(user);
  return buildSwipeDeck(rows, { category: cat, limit: max });
}
