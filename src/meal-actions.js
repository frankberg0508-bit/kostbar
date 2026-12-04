// Übernimmt einen geplanten Slot ausdrücklich ins Ernährungstagebuch. Die Planung bleibt dabei erhalten;
// der Snapshot landet genau einmal im Tagebuch, auch wenn derselbe Knopf mehrfach gedrückt wird.
import { HttpError, ROLES } from './recipes.js';
import { currentUserId } from './user-context.js';
import { addEntry, listEntries } from './nutrition-diary.js';
import { getPlan, weekStartError } from './plans.js';

const DAY_MS = 86400000;
const addDays = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * DAY_MS).toISOString().slice(0, 10);

export function confirmPlannedMeal(db, body = {}, ctx = {}) {
  const userId = ctx?.userId ?? currentUserId(db);
  const errors = [];
  const add = (field, message) => errors.push({ field, message });
  const weekError = weekStartError(body.weekStart);
  if (weekError) add('weekStart', weekError);
  if (!Number.isInteger(body.day) || body.day < 0 || body.day > 6) add('day', 'Tag 0 … 6 erwartet');
  if (!ROLES.includes(body.role)) add('role', `eine von ${ROLES.join(', ')} erwartet`);
  if (errors.length) throw new HttpError(400, 'Ungültige Eingabe', errors);

  const plan = db.prepare('SELECT id FROM plans WHERE user_id=? AND week_start=?').get(userId, body.weekStart);
  if (!plan) throw new HttpError(404, 'Kein Plan für diese Woche');
  const item = db.prepare('SELECT * FROM plan_items WHERE plan_id=? AND day=? AND role=?').get(plan.id, body.day, body.role);
  if (!item) throw new HttpError(404, 'Für diesen Slot ist keine Mahlzeit geplant');

  const vorher = listEntries(db, { user_id: String(userId), date: addDays(body.weekStart, body.day), limit: 2000 })
    .find(e => Number(e.plan_item_id) === item.id);
  if (vorher) return { created: false, entry: vorher };

  const date = addDays(body.weekStart, body.day);
  // Die Tagesansicht rechnet Portionsfaktor und Kohlenhydrat-Kürzung bereits ein. Dieser bestätigte Stand
  // wird als Snapshot übernommen; ein erneutes Rechnen aus dem Rezept würde die Portion verfälschen.
  const day = getPlan(db, body.weekStart, { ...ctx, userId }).days.find(d => d.day === body.day);
  const slot = day?.items?.[body.role];
  if (!slot) throw new HttpError(409, 'Der geplante Slot enthält keine übernehmbare Mahlzeit');
  const recipeSource = Number.isInteger(slot.id) ? String(slot.id) : null;
  const entry = addEntry(db, {
    user_id: String(userId), date, role: body.role, source_type: recipeSource ? 'recipe' : 'manual',
    source_id: recipeSource, title: slot.title,
    amount: 1, unit: 'portion', preparation: 'verzehrfertig', estimated: !!slot.estimated, plan_item_id: item.id,
    ...(recipeSource ? {} : { nutrition: {
      kcal: slot.kcal ?? 0, carbs: slot.carbs ?? 0, protein: slot.protein ?? 0, fat: slot.fat ?? 0,
      fiber: null, sugar: null,
    } }),
  }, recipeSource ? { ...ctx, trustedCatalogSnapshot: {
    kcal: slot.kcal ?? 0, carbs: slot.carbs ?? 0, protein: slot.protein ?? 0, fat: slot.fat ?? 0, fiber: null, sugar: null,
  } } : ctx);
  return { created: true, entry };
}
