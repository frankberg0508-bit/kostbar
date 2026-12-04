// Zuschnitt auf die Person mit Datenbank: Profil (settings „profile"), 👍/👎, planbare Rezepte mit Zutaten und freiem Zucker,
// Rezept mit skalierten Zutaten. Reine Logik in targets.js, portion.js, taste.js.
import { HttpError, getRecipe, present } from './recipes.js';
import { computeTargets, validateProfile, cleanProfile, allowsPersonalKcal } from './targets.js';
import { DISLIKE_GROUPS, freeSugarPerPortion, isGenuss, excludeReason } from './taste.js';
import { scaleIngredients, scaleItem, carbSide, trimSide, trimItem, FACTOR_MIN, FACTOR_MAX } from './portion.js';
import { currentUserId } from './user-context.js';
import { latestWeight } from './progress-store.js';
import { goalsLesen, goalsSchreiben } from './settings.js';

export const MEDICAL_NOTE = 'Kostbar ist ein Gerüst für deinen Alltag, keine Therapie. Ernährungsberatung und Ärztin oder Arzt gehen vor — '
  + 'besonders bei Diabetes-Medikamenten oder Insulin. Die App gibt keine Medikamenten- oder Insulinempfehlungen.';
// P7: Mittagstisch ist zurückgestellt — seine Startrezepte bleiben in der Datenbank, werden aber nicht mehr geplant.
export const RETIRED_CATEGORIES = ['Mittagstisch'];

function legacyProfile(db) {
  const row = db.prepare(`SELECT value FROM settings WHERE key='profile'`).get();
  if (!row) return null;
  try { const p = JSON.parse(row.value); return validateProfile(p).length ? null : p; } catch { return null; }
}

export function getProfile(db, userId = currentUserId(db)) {
  const row = db.prepare('SELECT data_json FROM user_profiles WHERE user_id=?').get(userId);
  if (row) {
    try {
      const p = JSON.parse(row.data_json);
      if (p && Object.keys(p).length && !validateProfile(p).length) return p;
    } catch { /* Kompatibilitätsfallback unten */ }
  }
  return userId === 1 ? legacyProfile(db) : null;
}

export function profileResponse(db, userId = currentUserId(db)) {
  const profile = getProfile(db, userId);
  const lists = Object.fromEntries(['allergies', 'dislikes', 'conditions'].map(field => [field, profile?.[field] ?? []]));
  const weight = latestWeight(db, { userId });
  const goals = goalsLesen(db);
  const targets = computeTargets(profile, {
    weight: weight?.weight_kg,
    target_kcal: goals.target_kcal,
    activity_in_budget: goals.activity_in_budget,
  });
  return {
    profile: profile && { ...profile, ...lists }, ...lists, targets,
    weight: weight ? { date: weight.date, weight_kg: weight.weight_kg, body_fat_pct: weight.body_fat_pct, note: weight.note } : null,
    hasWeightEntries: !!weight, goals, medizinischerHinweis: MEDICAL_NOTE,
    gruppen: Object.entries(DISLIKE_GROUPS).map(([key, g]) => ({ key, label: g.label })),
  };
}

export function putProfile(db, body, ctx = null, userId = ctx?.userId ?? currentUserId(db)) {
  const errors = validateProfile(body);
  if (errors.length) throw new HttpError(400, 'Ungültiges Profil', errors);
  const previous = getProfile(db, userId);
  if (body.target_kcal != null) {
    const weight = latestWeight(db, { userId })?.weight_kg ?? body.weight_kg;
    const pruefung = { ...previous, ...body };
    if (Number(body.target_kcal) !== 1800 || !allowsPersonalKcal(pruefung, weight)) {
      throw new HttpError(400, 'Ungültiges Profil', [{
        field: 'target_kcal',
        message: '1.800 kcal sind nur beim Abnehmen und ab deiner persönlichen Untergrenze wählbar.',
      }]);
    }
  }
  const p = cleanProfile({
    ...body,
    allergies: body.allergies ?? previous?.allergies,
    conditions: body.conditions ?? previous?.conditions,
  });
  const json = JSON.stringify(p);
  db.exec('BEGIN');
  try {
    db.prepare(`INSERT INTO user_profiles(user_id,data_json,diabetes_enabled,updated_at)
      VALUES (?,?,?,datetime('now')) ON CONFLICT(user_id) DO UPDATE SET data_json=excluded.data_json,
      diabetes_enabled=excluded.diabetes_enabled, updated_at=datetime('now')`).run(userId, json, p.diabetes_enabled ? 1 : 0);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  // Ziele/Tracking gehören in settings, nicht ins Profil.
  goalsSchreiben(db, body);
  // Alte Clients senden beim ersten Profil noch weight_kg. Nur wenn es noch
  // keinen Gewichtseintrag gibt, wird daraus der Startpunkt; später nie überschreiben.
  if (!latestWeight(db, { userId })) {
    const start = Number(body.weight_kg);
    const datum = /^\d{4}-\d{2}-\d{2}$/.test(String(ctx?.today ?? ''))
      ? ctx.today : new Date().toISOString().slice(0, 10);
    if (Number.isFinite(start) && start >= 25 && start <= 400) {
      db.prepare(`INSERT INTO weight_entries(user_id,date,weight_kg,created_at)
        VALUES (?,?,?,datetime('now')) ON CONFLICT(user_id,date) DO NOTHING`).run(userId, datum, start);
    }
  }
  return profileResponse(db, userId);
}

export const getTargets = (db, userId = currentUserId(db)) => {
  const weight = latestWeight(db, { userId });
  const goals = goalsLesen(db);
  return computeTargets(getProfile(db, userId), {
    weight: weight?.weight_kg,
    target_kcal: goals.target_kcal,
    activity_in_budget: goals.activity_in_budget,
  });
};

export function getRatings(db, userId = currentUserId(db)) {
  return new Map(db.prepare('SELECT recipe_id, rating FROM recipe_ratings WHERE user_id=?').all(userId).map(r => [r.recipe_id, r.rating]));
}

export function getPrefs(db, userId = currentUserId(db)) {
  const p = getProfile(db, userId);
  return {
    ratings: getRatings(db, userId),
    dislikes: p?.dislikes ?? [],
    allergies: p?.allergies ?? [],
    diet: p?.diet ?? 'alles',
  };
}

// rating: 1 (👍), -1 (👎), 0 (zurücknehmen).
export function setRating(db, id, body, userId = currentUserId(db)) {
  const rating = body?.rating;
  if (![1, -1, 0].includes(rating)) throw new HttpError(400, 'Ungültige Bewertung', [{ field: 'rating', message: '1 (schmeckt mir), -1 (nicht mehr vorschlagen) oder 0 erwartet' }]);
  if (!db.prepare('SELECT 1 FROM recipes WHERE id=?').get(id)) throw new HttpError(404, 'Rezept nicht gefunden');
  if (rating === 0) db.prepare('DELETE FROM recipe_ratings WHERE user_id=? AND recipe_id=?').run(userId, id);
  else db.prepare(`INSERT INTO recipe_ratings(user_id,recipe_id,rating) VALUES (?,?,?) ON CONFLICT(user_id,recipe_id)
    DO UPDATE SET rating=excluded.rating, updated_at=datetime('now')`).run(userId, id, rating);
  return { recipe_id: id, rating };
}

// Zutaten-Infos je Schlüssel: KH und Zucker je 100 g, Stückgewicht.
export function ingredientInfo(db) {
  return new Map(db.prepare('SELECT key, carbs, sugar, piece_weight_g FROM ingredients').all().map(r => [r.key, { carbs: r.carbs, sugar: r.sugar, piece_weight_g: r.piece_weight_g }]));
}

// Gemeinsamer Abschluss: Zutaten, freier Zucker, Genuss-Kennzeichen, Bewertung.
function completeRecipes(rows, zutaten, info, ratings) {
  return rows.map(row => {
    const r = present(row);
    r.ingredients = zutaten.get(r.id) ?? [];
    r.sugar_free = freeSugarPerPortion(r.ingredients, r.servings, info);
    r.genuss = isGenuss(r);
    r.rating = ratings.get(r.id) ?? 0;
    r.side = carbSide(r.ingredients, r.servings, info); // KH-Beilage (Blutzucker, P5)
    return r;
  });
}

function ingredientsByRecipe(db, where = '', params = []) {
  const zutaten = new Map();
  for (const z of db.prepare(`SELECT recipe_id, name, amount, unit, ingredient_key FROM recipe_ingredients ${where} ORDER BY recipe_id, pos`).all(...params)) {
    if (!zutaten.has(z.recipe_id)) zutaten.set(z.recipe_id, []);
    zutaten.get(z.recipe_id).push({ name: z.name, amount: z.amount, unit: z.unit, ingredient_key: z.ingredient_key });
  }
  return zutaten;
}

// Alle Rezepte mit Zutaten, freiem Zucker je Portion, Genuss-Kennzeichen und Bewertung (für Planer und Plananzeige).
export function loadRecipes(db, userId = currentUserId(db)) {
  const info = ingredientInfo(db);
  const ratings = getRatings(db, userId);
  const zutaten = ingredientsByRecipe(db);
  return completeRecipes(db.prepare('SELECT * FROM recipes ORDER BY title COLLATE NOCASE').all(), zutaten, info, ratings);
}

// Nur ausgewählte Rezepte: die Heute-Ansicht braucht ein paar statt aller (über tausend).
export function loadRecipesByIds(db, userId, ids = []) {
  const liste = [...new Set(ids.filter(Number.isInteger))];
  if (!liste.length) return [];
  const platz = liste.map(() => '?').join(',');
  const info = ingredientInfo(db);
  const ratings = getRatings(db, userId);
  const zutaten = ingredientsByRecipe(db, `WHERE recipe_id IN (${platz})`, liste);
  return completeRecipes(db.prepare(`SELECT * FROM recipes WHERE id IN (${platz})`).all(...liste), zutaten, info, ratings);
}

export const isRetired = (r) => RETIRED_CATEGORIES.includes(r.category);
// Planbar: nicht zurückgestellt; 👎, Abneigung, Ernährungsform und Zuckergrenze prüft der Planer (excludeReason).
export const plannable = (recipes) => recipes.filter(r => !isRetired(r));
export const countWithoutImage = (recipes, prefs) => plannable(recipes).filter(r => !excludeReason(r, prefs) && !r.image).length;

// GET /api/recipes/:id?factor=…&trim=… — Rezept plus Portion für diese Person (skalierte Zutaten in Alltagsmaß).
// trim: im Plan gespeicherte KH-Kürzung je Portion (Blutzucker, P5) — die Beilage wird entsprechend weniger.
export function recipeForPerson(db, id, query = {}, userId = currentUserId(db)) {
  const r = getRecipe(db, id);
  if (!r) throw new HttpError(404, 'Rezept nicht gefunden');
  const info = ingredientInfo(db);
  r.sugar_free = freeSugarPerPortion(r.ingredients, r.servings, info);
  r.genuss = isGenuss(r);
  if (query.factor == null || query.factor === '') return r;
  const f = Number(query.factor);
  if (!Number.isFinite(f) || f < FACTOR_MIN || f > FACTOR_MAX)
    throw new HttpError(400, 'Ungültige Parameter', [{ field: 'factor', message: `Faktor ${FACTOR_MIN} … ${FACTOR_MAX} erwartet` }]);
  const trim = query.trim == null || query.trim === '' ? 0 : Number(query.trim);
  if (!Number.isFinite(trim) || trim < 0 || trim > 100)
    throw new HttpError(400, 'Ungültige Parameter', [{ field: 'trim', message: 'KH-Kürzung 0 … 100 g erwartet' }]);
  const s = scaleIngredients(r.ingredients, f / r.servings, { info, servings: r.servings });
  const side = trim > 0 ? carbSide(s.ingredients, r.servings, info) : null;
  // Eine Kürzung kann nie mehr wegnehmen, als die Portion (bzw. die Beilage) hergibt — sonst würden Nährwerte negativ.
  const cut = Math.min(trim, Math.max(0, side ? side.carbs : r.carbs * f));
  const t = trimSide(s.ingredients, r.servings, side, cut);
  const it = trimItem(scaleItem(r, f), cut);
  r.portion = { factor: f, servings: r.servings, ingredients: t.ingredients, carbs_shift: s.carbs_shift, adjusted: s.adjusted,
    kcal: it.kcal, carbs: it.carbs, protein: it.protein, fat: it.fat, sugar_free: it.sugar_free,
    carb_trim: cut, trimmed: t.trimmed, ...(cut > 0 ? { hinweis: side ? `${Math.round(cut)} g Kohlenhydrate weniger: etwas weniger ${side.label}, dafür mehr Gemüse oder Eiweiß.` : null } : {}) };
  return r;
}

// Persönliche Tabellen. Nach der Migration heißen sie ohne `_neu`.
const PERSOENLICHE_TABELLEN = ['user_profiles', 'custom_foods', 'nutrition_entries', 'weight_entries', 'day_extras',
  'glucose_adjustments', 'recipe_ratings', 'glucose_readings', 'shopping_checks', 'water_entries',
  'injections', 'day_notes', 'steps', 'supplements', 'supplement_checks', 'pantry_items', 'shopping_items',
  'value_entries', 'value_categories'];

// Tabellen ohne `user_id` gehören in einer persönlichen Datenbank komplett dem Nutzer.
const tabelleVorhanden = (db, tabelle) => Boolean(
  db.prepare(`SELECT 1 FROM sqlite_master WHERE type='table' AND name=?`).get(tabelle));

function tabellenInhaltLoeschen(db, tabelle, userId) {
  if (!tabelleVorhanden(db, tabelle)) return false;
  const spalten = new Set(db.prepare(`PRAGMA table_info("${tabelle}")`).all().map((c) => c.name));
  if (spalten.has('user_id')) db.prepare(`DELETE FROM "${tabelle}" WHERE user_id=?`).run(userId);
  else db.prepare(`DELETE FROM "${tabelle}"`).run();
  return true;
}

// Konto löschen: alle persönlichen Daten aus der Datenbank entfernen. Ordner und Kontenzeile
// räumt die aufrufende Stelle über kontoLoeschen() in users.js auf.
export function deleteAccount(db, userId = currentUserId(db)) {
  const geloescht = [];
  db.exec('BEGIN');
  try {
    for (const tabelle of PERSOENLICHE_TABELLEN) {
      if (tabellenInhaltLoeschen(db, tabelle, userId)) geloescht.push(tabelle);
    }
    if (tabelleVorhanden(db, 'settings')) {
      db.prepare(`DELETE FROM settings WHERE key IN ('profile','glucose','spritze','fasten_plan','goals','agent.persona','agent.config','ui','ki_gedaechtnis')`).run();
      const zeiger = db.prepare(`SELECT value FROM settings WHERE key='current_user_id'`).get();
      if (zeiger && Number(zeiger.value) === Number(userId)) db.prepare(`DELETE FROM settings WHERE key='current_user_id'`).run();
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return { geloescht: true, userId, tabellen: geloescht };
}
