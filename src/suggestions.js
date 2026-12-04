import { HttpError, present } from './recipes.js';
import { currentUserId } from './user-context.js';
import { getProfile, getTargets, isRetired } from './person.js';
import { ALLERGY_KEYS } from './targets.js';
import { dayTotals, validDate, validTime } from './nutrition-diary.js';
import { DISLIKE_GROUPS, matchesAllergy, matchesDislike } from './taste.js';

const MACROS = ['carbs', 'protein', 'fat', 'fiber'];
const FIELDS = ['kcal', ...MACROS];
const round1 = value => Math.round(value * 10) / 10;
const normalize = text => String(text ?? '').toLowerCase().replace(/ß/g, 'ss').normalize('NFKD')
  .replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// Rotation: gleiche Kandidaten, aber je Aufruf eine andere Auswahl. Saat kommt aus Datum, Uhrzeit
// und dem optionalen Zähler des Clients, damit sich Vorschläge sichtbar abwechseln.
function saat(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function zufallsfolge(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MEAL_WINDOWS = [['fruehstueck', '11:00'], ['mittag', '15:00'], ['abend', '21:00']];
const MEAL_ROLES = new Set(MEAL_WINDOWS.map(([role]) => role));
const MEAL_LABELS = {
  fruhstuck: 'fruehstueck', fruehstueck: 'fruehstueck', mittag: 'mittag', mittagessen: 'mittag',
  abend: 'abend', abendessen: 'abend', abendbrot: 'abend',
};
const BREAKFAST_FOOD = /^(?:haferflocken(?: kernig| zart)?|(?:kernige|zarte) haferflocken|musli|muesli|porridge|overnight oats)$/;

function labeledMeal(title) {
  const label = normalize(String(title ?? '').split(':', 1)[0]);
  return Object.hasOwn(MEAL_LABELS, label) ? MEAL_LABELS[label] : null;
}

function foodMeal(title, ingredientKey) {
  const labeled = labeledMeal(title);
  if (labeled) return labeled;
  const name = normalize(title);
  if (BREAKFAST_FOOD.test(name) || BREAKFAST_FOOD.test(normalize(ingredientKey))) return 'fruehstueck';
  return null;
}

function diaryMeal(entry) {
  if (MEAL_ROLES.has(entry.role)) return entry.role;
  if (entry.role !== 'snack') return null;

  const labeled = labeledMeal(entry.title);
  if (labeled) return labeled;
  if (validTime(entry.time) && entry.time >= '04:00' && entry.time < MEAL_WINDOWS[0][1]) {
    return foodMeal(entry.title);
  }
  return null;
}

function mealStatuses({ entries, planned_entries }) {
  const eaten = new Set(entries.map(diaryMeal));
  const planned = new Set(planned_entries.map(diaryMeal));
  return MEAL_WINDOWS.map(([role]) => ({
    role,
    status: eaten.has(role) ? 'eaten' : planned.has(role) ? 'planned' : 'open',
  }));
}

function localTime(now) {
  const date = now instanceof Date ? now : new Date(now ?? Date.now());
  const local = Number.isNaN(date.getTime()) ? new Date() : date;
  return [local.getHours(), local.getMinutes()].map(value => String(value).padStart(2, '0')).join(':');
}

export function declaredAllergens(json) {
  if (json == null) return null;
  try {
    const keys = JSON.parse(json);
    return Array.isArray(keys) && keys.every(key => ALLERGY_KEYS.includes(key)) ? keys : null;
  } catch {
    return null;
  }
}

function* candidates(db, kcal) {
  const ingredientRows = db.prepare('SELECT recipe_id, name, ingredient_key, amount, unit FROM recipe_ingredients').all();
  const ingredients = Map.groupBy(ingredientRows, row => row.recipe_id);
  const stepRows = db.prepare('SELECT recipe_id, text FROM recipe_steps ORDER BY recipe_id, pos').all();
  const schritte = new Map();
  for (const row of stepRows) {
    const text = String(row.text ?? '').trim();
    if (text) (schritte.get(row.recipe_id) ?? schritte.set(row.recipe_id, []).get(row.recipe_id)).push(text);
  }
  for (const row of db.prepare(`SELECT id, title, role, category, tags, kcal, carbs, protein, fat, NULL AS fiber, allergens_json
      FROM recipes WHERE kcal > 0 AND kcal <= ? ORDER BY kcal DESC, id`).iterate(kcal)) {
    if (!isRetired(row)) yield { ...row, tags: present(row).tags, source: 'recipe', ingredients: ingredients.get(row.id) ?? [], zubereitung: schritte.get(row.id) ?? [] };
  }
  for (const row of db.prepare(`SELECT id, barcode, name AS title, ingredient_key, kcal, carbs, protein, fat, fiber, salt, allergens_json
      FROM products WHERE kcal > 0 AND kcal <= ? ORDER BY kcal DESC, id`).iterate(kcal)) {
    yield { ...row, source: 'product', ingredients: [{ name: row.title, ingredient_key: row.ingredient_key }] };
  }
}

function fit(row, remaining) {
  const energyFit = row.kcal / remaining.kcal;
  const macroFit = MACROS.reduce((sum, key) => {
    const open = Math.max(0, remaining[key]);
    const amount = row[key] ?? 0;
    if (open === 0) return sum - (key === 'fiber' ? 0 : Math.min(1, amount / 30));
    return sum + (Math.min(amount, open) - (key === 'fiber' ? 0 : Math.max(0, amount - open))) / open;
  }, 0);
  return energyFit + macroFit / MACROS.length;
}

export function getSuggestions(db, query = {}, ctx = {}) {
  if (query.date !== undefined && !validDate(query.date)) throw new HttpError(400, 'Ungültiges Datum', [{ field: 'date', message: 'JJJJ-MM-TT erwartet' }]);
  if (query.time !== undefined && !validTime(query.time)) throw new HttpError(400, 'Ungültige Uhrzeit', [{ field: 'time', message: 'HH:MM erwartet' }]);
  // Unbekannte Mahlzeit nicht abweisen: lieber die offene Mahlzeit des Tages nehmen.
  // Sonst scheitert "Ersetzen" bei Eintraegen mit Rolle wie getraenk oder dessert.
  const mealUnbekannt = query.meal !== undefined && !MEAL_ROLES.has(query.meal);
  const rawLimit = String(query.limit ?? '6');
  const limit = Number(rawLimit);
  if (!/^\d+$/.test(rawLimit) || limit < 1 || limit > 50)
    throw new HttpError(400, 'Ungültiges Limit', [{ field: 'limit', message: 'Ganzzahl von 1 bis 50 erwartet' }]);

  const userId = ctx.userId ?? currentUserId(db);
  const profile = getProfile(db, userId);
  const targets = getTargets(db, userId);
  const diary = dayTotals(db, { date: query.date, user_id: String(userId) }, ctx);
  const { date, totals } = diary;
  const time = query.time ?? localTime(ctx.now);
  const meals = mealStatuses(diary);
  const meal = (mealUnbekannt ? undefined : query.meal) ?? meals.find(({ status }, index) => status === 'open' && time < MEAL_WINDOWS[index][1])?.role ?? 'snack';
  const remaining = Object.fromEntries(FIELDS.map(key => [key, round1(targets[key] - totals[key])]));
  const result = { date, remaining, meal, meals, items: [] };
  if (query.status_only === '1') return result;
  if (query.meal && meals.some(entry => entry.role === meal && entry.status !== 'open'))
    return { ...result, empty_reason: 'meal_recorded' };
  if (remaining.kcal <= 0) return { ...result, empty_reason: 'budget' };
  // Fokus auf eine Mahlzeit: die ausdrücklich gewählte oder die zur lokalen Uhrzeit passende.
  // Kandidaten ohne eigene Mahlzeitrolle (typisch: Produkte) werden diesem Fokus zugeordnet,
  // statt in einem unbedienten Rollen-Kontingent zu verschwinden.
  const auswahl = [];
  const zufall = zufallsfolge(saat([date, time, query.seed ?? '', String(userId)].join('|')));
  const gesehen = new Set([...(diary.entries ?? []), ...(diary.planned_entries ?? [])]
    .map(entry => normalize(entry.title)).filter(Boolean));

  const allergies = profile?.allergies ?? [];
  const dislikes = (profile?.dislikes ?? []).map(value => value.trim().toLowerCase());
  const groups = dislikes.filter(value => Object.hasOwn(DISLIKE_GROUPS, value));
  const terms = dislikes.filter(value => !Object.hasOwn(DISLIKE_GROUPS, value)).map(normalize).filter(Boolean);
  const compare = (a, b) => Number(a.disliked) - Number(b.disliked) || b.priority - a.priority || b.score - a.score;
  let excludedByAllergies = false;
  for (const row of candidates(db, remaining.kcal)) {
    const candidateMeal = row.role ?? foodMeal(row.title, row.ingredient_key);
    if (candidateMeal && candidateMeal !== meal) continue;
    const ziel = candidateMeal ?? meal;

    const declared = declaredAllergens(row.allergens_json);
    if (matchesAllergy(row, allergies)) {
      excludedByAllergies = true;
      continue;
    }

    let disliked = matchesDislike(row, dislikes);
    if (!disliked && (terms.length || groups.length)) {
      const descriptions = [row.title, ...row.ingredients.flatMap(i => [i.name, i.ingredient_key])].map(normalize);
      disliked = descriptions.some(text => terms.some(term => text.includes(term)) ||
        groups.some(group => text.split(' ').includes(group)));
    }
    const title = normalize(row.title);
    if (gesehen.has(title)) continue;
    gesehen.add(title);
    const rank = { disliked, priority: row.source === 'recipe' ? 2 : candidateMeal ? 1 : 0,
      score: fit(row, remaining) * (0.78 + zufall() * 0.44) };

    const portion = row.source === 'recipe' ? '1 Portion' : '100 g';
    const notes = [portion, 'Passt ins Kalorienbudget'];
    if (disliked) notes.push('Enthält eine deiner Abneigungen');
    if (!declared) notes.push('Allergenangaben fehlen');
    const nutrition = Object.fromEntries(FIELDS.map(key => [key, row[key]]));
    if (Number.isFinite(row.salt)) nutrition.salt = row.salt;
    auswahl.push({
      ...rank,
      item: {
        name: row.title, ...nutrition, source: row.source, source_id: row.barcode ?? row.id, meal: ziel,
        reason: notes.join(' · '),
        ...(row.source === 'recipe' && Array.isArray(row.ingredients)
          ? { ingredients: row.ingredients.map(z => ({ name: z.name, amount: z.amount ?? null, unit: z.unit ?? null })) }
          : {}),
        ...(row.source === 'recipe' && Array.isArray(row.zubereitung) && row.zubereitung.length
          ? { zubereitung: row.zubereitung.slice(0, 12) }
          : {}),
      },
    });
  }
  result.items = auswahl.sort(compare).slice(0, limit).map(entry => entry.item);
  return result.items.length ? result :
    { ...result, empty_reason: excludedByAllergies ? 'allergens' : 'no_match' };
}
