// Wochenplan mit Datenbank: erzeugen, lesen, Alternativen, tauschen, fester Mittag.
// Fassung 2: Ziele aus dem Profil, Portionsfaktor je Slot gespeichert (plan_items.factor), 👍/👎/Abneigungen, Zuckerbudget,
// Genussmomente; Mittagstisch-Gerichte nicht mehr planbar (P7).
import { randomInt } from 'node:crypto';
import { HttpError, ROLES } from './recipes.js';
import { planWeek, describeDay, alternatives, mulberry32, fixedEntry, isNeighbourRepeat, planItem, weekCounts, GENUSS_HINT, MAX_PER_WEEK, DAYS, ROLE_LABELS } from './planner.js';
import { getTargets, getPrefs, getProfile, loadRecipes, loadRecipesByIds, plannable, countWithoutImage } from './person.js';
import { glucoseEffects } from './tagebuch.js';
import { clampCuts, budgetBase } from './glucose.js';
import { buildExtra, insertExtra, listExtras, deleteExtra, getExtra, extraItem } from './extras.js';
import { dayBalance } from './balance.js';
import { currentUserId } from './user-context.js';

// Vorlieben plus Blutzucker-Wirkungen (P5: Gericht-Gewichte, KH-Kürzung je Mahlzeit) für den nächsten Vorschlag.
// Kürzungen werden gegen das aktuelle Profil begrenzt — nach einer Zieländerung wirken alte Anpassungen nicht weiter.
const prefsWithGlucose = (db, userId) => {
  const g = glucoseEffects(db, new Date(), userId);
  return { ...getPrefs(db, userId), glucose: { ...g, cuts: clampCuts(g.cuts, budgetBase(getTargets(db, userId))) } };
};

export { getTargets };
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isDay = (v) => Number.isInteger(v) && v >= 0 && v < DAYS;

// weekStart: ISO-Datum eines Montags (eine Woche = ein Plan).
export function weekStartError(ws) {
  if (typeof ws !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(ws)) return 'Datum im Format JJJJ-MM-TT erwartet';
  const d = new Date(ws + 'T00:00:00Z');
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== ws) return 'Kein gültiges Datum';
  if (d.getUTCDay() !== 1) return 'Die Woche beginnt an einem Montag';
  return null;
}
const addDays = (ws, n) => new Date(Date.parse(ws + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

function check(errors) { if (errors.length) throw new HttpError(400, 'Ungültige Eingabe', errors); }
function collect(fn) { const e = []; fn((field, message) => e.push({ field, message })); return e; }

// Plan-Element für die API: skalierte Werte, Faktor, Grundwerte; ohne Zutaten/Schritte.
const slim = (it) => ({ id: it.id, title: it.title, role: it.role, prep_min: it.prep_min, factor: it.factor, base: it.base,
  kcal: it.kcal, carbs: it.carbs, protein: it.protein, fat: it.fat, sugar_free: it.sugar_free,
  nutrition_source: it.nutrition_source, estimated: it.estimated, tolerance_note: it.tolerance_note,
  image_url: it.image_url ?? null, image_ai: !!it.image_ai, rating: it.rating ?? 0, genuss: !!it.genuss,
  carb_trim: it.carb_trim ?? 0, ...(it.glucose_hint ? { glucose_hint: it.glucose_hint } : {}),
  ...(it.genuss ? { hint: GENUSS_HINT } : {}) });

const planRow = (db, ws, userId = currentUserId(db)) => db.prepare('SELECT * FROM plans WHERE user_id=? AND week_start=?').get(userId, ws);
function requirePlan(db, ws, userId = currentUserId(db)) {
  const p = planRow(db, ws, userId);
  if (!p) throw new HttpError(404, 'Kein Plan für diese Woche');
  return p;
}

function tx(db, fn) {
  db.exec('BEGIN');
  try { const v = fn(); db.exec('COMMIT'); return v; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

const upsertItem = (db) => db.prepare(`INSERT INTO plan_items(plan_id, day, role, recipe_id, fixed_title, fixed_kcal, fixed_carbs, fixed_protein, fixed_fat, factor, carb_trim)
  VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(plan_id, day, role) DO UPDATE SET recipe_id=excluded.recipe_id, fixed_title=excluded.fixed_title,
  fixed_kcal=excluded.fixed_kcal, fixed_carbs=excluded.fixed_carbs, fixed_protein=excluded.fixed_protein, fixed_fat=excluded.fixed_fat, factor=excluded.factor,
  carb_trim=excluded.carb_trim`);

const fixedFromRow = (row) => ({ title: row.fixed_title, kcal: row.fixed_kcal, carbs: row.fixed_carbs, protein: row.fixed_protein, fat: row.fixed_fat });

// Lädt Plan, Ziele, Vorlieben und Rezepte. Gespeicherter Faktor und gespeicherte KH-Kürzung gelten (Blutzucker wirkt nicht
// rückwirkend, nur der Hinweis „bei dir eher hoch" ist aktuell); fehlt der Faktor (Plan von vor Migration 7), wird er aus dem
// aktuellen Profil berechnet.
function loadPlan(db, ws, userId = currentUserId(db)) {
  const plan = requirePlan(db, ws, userId);
  const all = loadRecipes(db, userId);
  const recipes = plannable(all);
  const byId = new Map(all.map(r => [r.id, r]));
  const targets = getTargets(db, userId);
  const prefs = prefsWithGlucose(db, userId);
  const items = Array.from({ length: DAYS }, () => Object.fromEntries(ROLES.map(r => [r, null])));
  for (const row of db.prepare('SELECT * FROM plan_items WHERE plan_id=?').all(plan.id)) {
    if (!(row.role in items[row.day])) continue;
    items[row.day][row.role] = row.fixed_title != null ? fixedEntry(fixedFromRow(row))
      : byId.has(row.recipe_id) ? slim(planItem(byId.get(row.recipe_id), targets, row.factor,
        { trim: row.carb_trim ?? 0, glucose: row.factor == null ? null : prefs.glucose })) : null;
  }
  // E1–E4: Ergänzungen je Datum. „statt" ersetzt den Slot (steht damit schon im Tagesplan), „zusaetzlich" kommt
  // zur Bilanz dazu. Nur die zusätzlichen Werte verschieben das Ziel der Tagesvorschläge; beim Ersetzen wäre das
  // eine zweite Verrechnung, weil describeDay und alternatives den ersetzten Slot bereits mitzählen.
  const days = items.map((it, d) => {
    const date = addDays(ws, d);
    const alle = listExtras(db, date, userId);
    const zusatz = [];
    const delta = { kcal: 0, carbs: 0, sugar_free: 0 };
    for (const e of alle) {
      if (e.mode === 'statt' && e.role && e.role in it) {
        it[e.role] = extraItem(e);
      } else {
        zusatz.push(extraItem(e));
        delta.kcal += e.kcal; delta.carbs += e.carbs; delta.sugar_free += e.sugar_free;
      }
    }
    return { day: d, date, ...describeDay(it, { recipes, prev: items[d - 1] ?? null, targets, extras: zusatz }),
      genuss: !!it.snack?.genuss, extras: alle, _extra_delta: delta };
  });
  return { plan, all, recipes, targets, prefs, days };
}

// Interne Rechenhilfe (_extra_delta) bleibt aus der API heraus.
const publicDay = ({ _extra_delta, ...d }) => d;

// Montag der Woche, in der das Datum liegt.
const mondayOf = (date) => addDays(date, -((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7));

// Wochenüberblick: Genussmomente, doppelte Rezepte (Titel + Anzahl), Faktor-Spanne, planbare Rezepte ohne Bild (R1).
function weekSummary(days, recipes, prefs) {
  const n = weekCounts(days);
  const titel = new Map(days.flatMap(d => ROLES.map(r => d.items[r]).filter(x => x && !x.fixed && !x.extra).map(x => [x.id, x.title])));
  const f = days.flatMap(d => ROLES.map(r => d.items[r]?.factor).filter(isNum));
  const doppelt = [...n].filter(([, k]) => k > 1).map(([id, k]) => ({ id, title: titel.get(id), anzahl: k }));
  const hinweise = [];
  if (!days.some(d => d.genuss)) hinweise.push('Diese Woche ohne Genussmoment: Kein Genuss-Rezept passt gerade (Zuckerbudget, Abneigungen oder 👎).');
  for (const x of doppelt.filter(x => x.anzahl > MAX_PER_WEEK))
    hinweise.push(`„${x.title}" kommt diese Woche ${x.anzahl}× vor – es gibt zu wenig passende Rezepte für mehr Abwechslung.`);
  return {
    genuss: days.filter(d => d.genuss).length, doppelt, hinweise,
    faktoren: f.length ? { min: Math.min(...f), max: Math.max(...f) } : null,
    ohneBild: countWithoutImage(recipes, prefs),
  };
}

export function getPlan(db, ws, ctx = null) {
  check(collect(add => { const e = weekStartError(ws); if (e) add('weekStart', e); }));
  const userId = ctx?.userId ?? currentUserId(db);
  const { plan, recipes, targets, prefs, days } = loadPlan(db, ws, userId);
  return { weekStart: ws, seed: plan.seed, targets, profil: !!getProfile(db), days: days.map(publicDay), woche: weekSummary(days, recipes, prefs) };
}

// Nur ein Tag: die Heute-Ansicht braucht keine sieben Tage und keine tausend Rezepte.
// Ergebnis wie loadPlan().days[day].items, aber ohne die restliche Woche zu rechnen.
export function getPlanDayItems(db, ws, day, userId = currentUserId(db)) {
  const plan = planRow(db, ws, userId);
  if (!plan) return null;
  const rows = db.prepare('SELECT * FROM plan_items WHERE plan_id=? AND day=?').all(plan.id, day);
  const byId = new Map(loadRecipesByIds(db, userId, rows.map(r => r.recipe_id)).map(r => [r.id, r]));
  const targets = getTargets(db, userId);
  const prefs = prefsWithGlucose(db, userId);
  const items = {};
  for (const row of rows) {
    items[row.role] = row.fixed_title != null ? fixedEntry(fixedFromRow(row))
      : byId.has(row.recipe_id) ? slim(planItem(byId.get(row.recipe_id), targets, row.factor,
        { trim: row.carb_trim ?? 0, glucose: row.factor == null ? null : prefs.glucose })) : null;
  }
  // E1–E4: „statt" ersetzt den Slot genau wie im vollen Wochenplan.
  for (const e of listExtras(db, addDays(ws, day), userId)) {
    if (e.mode === 'statt' && e.role && e.role in items) items[e.role] = extraItem(e);
  }
  return items;
}

export function generatePlan(db, body, ctx = null) {
  const b = body ?? {};
  check(collect(add => {
    const e = weekStartError(b.weekStart); if (e) add('weekStart', e);
    if (b.seed != null && !(Number.isInteger(b.seed) && b.seed >= 0 && b.seed < 2 ** 32)) add('seed', 'Ganze Zahl 0 … 4294967295 erwartet');
  }));
  const ws = b.weekStart;
  const userId = ctx?.userId ?? currentUserId(db);
  const seed = b.seed ?? randomInt(0, 2 ** 32);
  const recipes = plannable(loadRecipes(db, userId));
  const targets = getTargets(db, userId);
  const prefs = prefsWithGlucose(db, userId);
  return tx(db, () => {
    const old = planRow(db, ws, userId);
    const fixed = {};
    if (old) for (const row of db.prepare('SELECT * FROM plan_items WHERE plan_id=? AND fixed_title IS NOT NULL').all(old.id)) fixed[row.day] = fixedFromRow(row);
    const { days } = planWeek({ recipes, targets, rng: mulberry32(seed), fixed, prefs });
    db.prepare(`INSERT INTO plans(user_id, week_start, seed) VALUES (?, ?, ?) ON CONFLICT(user_id, week_start) DO UPDATE SET seed=excluded.seed, updated_at=datetime('now')`).run(userId, ws, seed);
    const id = planRow(db, ws, userId).id;
    db.prepare('DELETE FROM plan_items WHERE plan_id=?').run(id);
    const ins = upsertItem(db);
    days.forEach((d, n) => {
      for (const role of ROLES) {
        const it = d.items[role];
        if (!it) continue;
        if (it.fixed) ins.run(id, n, role, null, it.title, it.kcal, it.carbs, it.protein, it.fat, null, null);
        else ins.run(id, n, role, it.id, null, null, null, null, null, it.factor, it.carb_trim || null);
      }
    });
    return getPlan(db, ws, { userId });
  });
}

function slotErrors(add, b) {
  const e = weekStartError(b.weekStart); if (e) add('weekStart', e);
  if (!isDay(b.day)) add('day', 'Tag 0 (Montag) … 6 (Sonntag) erwartet');
}

export function getAlternatives(db, q, ctx = null) {
  const b = { weekStart: q.weekStart, day: q.day === undefined || q.day === '' ? NaN : Number(q.day), role: q.role };
  check(collect(add => { slotErrors(add, b); if (!ROLES.includes(b.role)) add('role', `Rolle muss eine von ${ROLES.join(', ')} sein`); }));
  const userId = ctx?.userId ?? currentUserId(db);
  const { recipes, targets, prefs, days } = loadPlan(db, b.weekStart, userId);
  return alternatives({ recipes, days, day: b.day, role: b.role, targets, prefs }).map(a => ({ recipe: slim(a.recipe), balance: a.balance, score: a.score }));
}

export function swapSlot(db, body, ctx = null) {
  const b = body ?? {};
  const role = ROLES.includes(b.role) ? b.role : null;
  check(collect(add => {
    slotErrors(add, b);
    if (!role) add('role', `Rolle muss eine von ${ROLES.join(', ')} sein`);
    if (!Number.isInteger(b.recipeId)) add('recipeId', 'Rezept-ID erwartet');
  }));
  const userId = ctx?.userId ?? currentUserId(db);
  const { plan, all, targets, days, prefs } = loadPlan(db, b.weekStart, userId);
  const recipe = all.find(r => r.id === b.recipeId);
  check(collect(add => {
    if (!recipe) add('recipeId', 'Rezept nicht gefunden');
    else if (recipe.role !== role) add('recipeId', 'Rezept passt nicht zur Mahlzeit');
    else if (isNeighbourRepeat(days, b.day, role, recipe.id)) add('recipeId', 'Gleiches Rezept wie am Vortag oder Folgetag');
  }));
  const it = planItem(recipe, targets, null, { glucose: prefs.glucose });
  upsertItem(db).run(plan.id, b.day, role, recipe.id, null, null, null, null, null, it.factor, it.carb_trim || null);
  db.prepare(`UPDATE plans SET updated_at=datetime('now') WHERE id=?`).run(plan.id);
  return getPlan(db, b.weekStart, { userId });
}

// A2.7: fester Mittag als Freitext mit Schätzwerten (immer estimated, nicht skaliert).
export function setFixedLunch(db, body, ctx = null) {
  const b = body ?? {};
  check(collect(add => {
    slotErrors(add, b);
    if (typeof b.title !== 'string' || !b.title.trim()) add('title', 'Titel fehlt');
    else if (b.title.length > 200) add('title', 'Titel zu lang');
    for (const f of ['kcal', 'carbs', 'protein', 'fat']) if (!isNum(b[f]) || b[f] < 0) add(f, 'Nährwert muss eine Zahl ≥ 0 sein');
    if (isNum(b.kcal) && b.kcal >= 0 && isNum(b.carbs) && b.carbs > b.kcal / 4 + 1) add('carbs', 'Unplausibel: Kohlenhydrate × 4 übersteigen die Kalorien');
  }));
  const userId = ctx?.userId ?? currentUserId(db);
  const plan = requirePlan(db, b.weekStart, userId);
  upsertItem(db).run(plan.id, b.day, 'mittag', null, b.title.trim(), b.kcal, b.carbs, b.protein, b.fat, null, null);
  db.prepare(`UPDATE plans SET updated_at=datetime('now') WHERE id=?`).run(plan.id);
  return getPlan(db, b.weekStart, { userId });
}

// ---------- E1–E4: „Etwas anderes gegessen oder getrunken?" ----------
const dateError = (s) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return 'Datum im Format JJJJ-MM-TT erwartet';
  const d = new Date(s + 'T00:00:00Z');
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? 'Kein gültiges Datum' : null;
};
const localDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
// E3: „Rest des Tages" betrifft den heutigen Tag; Mahlzeiten, deren Zeit vorbei ist, werden nicht mehr vorgeschlagen.
const OFFEN_BIS = { fruehstueck: 11, mittag: 15, abend: 21, snack: 22 };

// E3: leichtere Alternativen für die noch offenen Mahlzeiten. Das Ziel wird nur um „zusätzliche" Ergänzungen
// verschoben — eine ersetzte Mahlzeit steht schon im Tagesplan, den alternatives bewertet.
function tagesVorschlaege(loaded, day, delta, now) {
  if (!day || day.date !== localDate(now)) return [];
  const t = { ...loaded.targets };
  t.kcal = Math.max(1, t.kcal - delta.kcal);
  t.kcal_min = Math.max(0, t.kcal_min - delta.kcal);
  t.kcal_max = Math.max(0, t.kcal_max - delta.kcal);
  t.carbs = Math.max(1, t.carbs - delta.carbs);
  if (t.sugar_free_max != null) t.sugar_free_max = Math.max(0, t.sugar_free_max - delta.sugar_free);
  const ersetzt = new Set(day.extras.filter(e => e.mode === 'statt').map(e => e.role));
  const stunde = now.getHours();
  return ROLES.filter(r => stunde < OFFEN_BIS[r] && day.items[r] && !ersetzt.has(r)).map(role => ({
    role, label: ROLE_LABELS[role],
    items: alternatives({ recipes: loaded.recipes, days: loaded.days, day: day.day, role, targets: t, prefs: loaded.prefs })
      .slice(0, 2).map(a => slim(a.recipe)),
  })).filter(x => x.items.length);
}

// Tag, Ergänzungen, Bilanz und Vorschläge. Ohne Plan in dieser Woche bleibt die Ergänzung gültig (E4) —
// dann zählt nur sie selbst, Vorschläge gibt es keine.
function extrasInfo(db, date, ctx) {
  const userId = ctx?.userId ?? currentUserId(db);
  const ws = mondayOf(date);
  const plan = planRow(db, ws, userId);
  const extras = listExtras(db, date, userId);
  if (!plan) return { date, extras, balance: dayBalance(extras.map(extraItem), getTargets(db, userId)), vorschlaege: [] };
  const loaded = loadPlan(db, ws, userId);
  const day = loaded.days.find(d => d.date === date);
  return { date, extras, balance: day ? day.balance : dayBalance(extras.map(extraItem), loaded.targets),
    vorschlaege: day && extras.length ? tagesVorschlaege(loaded, day, day._extra_delta, ctx?.now ?? new Date()) : [] };
}

export function getDayExtras(db, q, ctx) {
  check(collect(add => { const e = dateError(q.date); if (e) add('date', e); }));
  return extrasInfo(db, q.date, ctx);
}

export function addExtra(db, body, ctx) {
  const userId = ctx?.userId ?? currentUserId(db);
  const e = buildExtra(db, body);
  if (e.mode === 'statt' && listExtras(db, e.date, userId).some(x => x.mode === 'statt' && x.role === e.role))
    throw new HttpError(409, 'Für diese Mahlzeit ist schon etwas anderes eingetragen');
  const extra = insertExtra(db, e, userId);
  return { extra, ...extrasInfo(db, e.date, ctx) };
}

export function removeExtra(db, id, ctx) {
  const userId = ctx?.userId ?? currentUserId(db);
  const row = getExtra(db, id, userId);
  if (!row || !deleteExtra(db, id, userId)) throw new HttpError(404, 'Ergänzung nicht gefunden');
  return { ok: true, date: row.date, ...extrasInfo(db, row.date, ctx) };
}
