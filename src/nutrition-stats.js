// Auswertung des Ernährungstagebuchs. Liest ausschließlich nutrition_entries aus src/nutrition-diary.js.
// Zeitfenster: Tag, Woche (7), Monat (30), 90 und 365 Tage. Serien sind lückenlos (fehlende Tage = 0).
import { HttpError } from './recipes.js';
import { DEFAULT_USER, ROLE_CHOICES, ensureNutritionSchema, normalizeUserId, validDate } from './nutrition-diary.js';

export const WINDOWS = { day: 1, week: 7, month: 30, '90d': 90, '365d': 365 };
const ALIASES = {
  tag: 'day', tageswert: 'day', day: 'day',
  woche: 'week', week: 'week',
  monat: 'month', month: 'month',
  '90tage': '90d', '90d': '90d', '90': '90d',
  '365tage': '365d', '365d': '365d', '365': '365d', jahr: '365d', year: '365d',
};
export const MAX_RANGE_DAYS = 3660;
const DAY_MS = 86400000;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const r1 = (x) => Math.round(x * 10 + Number.EPSILON) / 10;
const n = (v) => (isNum(v) ? v : 0);

export const isoAddDays = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * DAY_MS).toISOString().slice(0, 10);
export const dayDiff = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / DAY_MS);
export const mondayOf = (date) => {
  const t = Date.parse(date + 'T00:00:00Z');
  const weekday = (new Date(t).getUTCDay() + 6) % 7;
  return new Date(t - weekday * DAY_MS).toISOString().slice(0, 10);
};
export const monthOf = (date) => date.slice(0, 7);

export function resolveWindow(window = 'week') {
  const key = ALIASES[String(window ?? '').trim().toLowerCase()];
  if (!key) throw new HttpError(400, 'Ungültiges Zeitfenster', [{ field: 'window', message: `eine von ${Object.keys(WINDOWS).join(', ')} erwartet` }]);
  return key;
}

const zeroTotals = () => ({ kcal: 0, carbs: 0, protein: 0, fat: 0, fiber: 0, sugar: 0, salt: 0 });
const addTotals = (sum, row) => {
  for (const k of ['kcal', 'carbs', 'protein', 'fat', 'fiber', 'sugar', 'salt']) sum[k] += n(row[k]);
  return sum;
};
const roundTotals = (t) => ({
  kcal: r1(t.kcal), carbs: r1(t.carbs), protein: r1(t.protein), fat: r1(t.fat), fiber: r1(t.fiber), sugar: r1(t.sugar), salt: r1(t.salt),
});

function macroShares(totals) {
  const kcal = totals.carbs * 4 + totals.protein * 4 + totals.fat * 9;
  if (!(kcal > 0)) return null;
  return { carbs: r1(totals.carbs * 4 / kcal * 100), protein: r1(totals.protein * 4 / kcal * 100), fat: r1(totals.fat * 9 / kcal * 100) };
}

function bucket(list, keyOf) {
  const map = new Map();
  for (const day of list) {
    const key = keyOf(day);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(day);
  }
  return map;
}

function summarize(group, days) {
  const totals = zeroTotals();
  let logged = 0, entries = 0;
  for (const d of group) {
    addTotals(totals, d.totals);
    if (d.entry_count > 0) logged++;
    entries += d.entry_count;
  }
  const rounded = roundTotals(totals);
  return { days, logged_days: logged, entry_count: entries, totals: rounded,
    average_per_day: { kcal: r1(rounded.kcal / days), carbs: r1(rounded.carbs / days), protein: r1(rounded.protein / days), fat: r1(rounded.fat / days) } };
}

export function rangeStats(db, query = {}) {
  ensureNutritionSchema(db);
  const q = query ?? {};
  const errors = [];
  const add = (field, message) => errors.push({ field, message });
  const userId = normalizeUserId(q.user_id);
  if (!Number.isInteger(userId) || userId < 1) add('user_id', 'positive Nutzer-ID erwartet');
  if (!validDate(q.from)) add('from', 'Datum im Format JJJJ-MM-TT erwartet');
  if (!validDate(q.to)) add('to', 'Datum im Format JJJJ-MM-TT erwartet');
  if (validDate(q.from) && validDate(q.to) && q.from > q.to) add('from', 'Zeitraum beginnt nach seinem Ende');
  if (validDate(q.from) && validDate(q.to) && q.from <= q.to && dayDiff(q.from, q.to) + 1 > MAX_RANGE_DAYS)
    add('to', `Zeitraum höchstens ${MAX_RANGE_DAYS} Tage`);
  if (errors.length) throw new HttpError(400, 'Ungültige Parameter', errors);

  const from = q.from, to = q.to, days = dayDiff(from, to) + 1;
  const rows = db.prepare(`SELECT date, role, COUNT(*) AS entries, SUM(kcal) AS kcal, SUM(carbs) AS carbs,
      SUM(protein) AS protein, SUM(fat) AS fat, SUM(fiber) AS fiber, SUM(sugar) AS sugar, SUM(salt) AS salt
    FROM nutrition_entries WHERE user_id = ? AND date >= ? AND date <= ? AND status = 'eaten'
    GROUP BY date, role ORDER BY date`).all(userId, from, to);

  const byDate = new Map();
  const byRole = Object.fromEntries(ROLE_CHOICES.map(r => [r, zeroTotals()]));
  let entryCount = 0;
  for (const row of rows) {
    if (!byDate.has(row.date)) byDate.set(row.date, { totals: zeroTotals(), entry_count: 0 });
    const d = byDate.get(row.date);
    addTotals(d.totals, row);
    d.entry_count += n(row.entries);
    entryCount += n(row.entries);
    if (byRole[row.role]) addTotals(byRole[row.role], row);
  }

  const series = [];
  const totals = zeroTotals();
  let loggedDays = 0;
  for (let i = 0; i < days; i++) {
    const date = isoAddDays(from, i);
    const d = byDate.get(date) ?? { totals: zeroTotals(), entry_count: 0 };
    const rounded = roundTotals(d.totals);
    addTotals(totals, rounded);
    if (d.entry_count > 0) loggedDays++;
    series.push({ date, entry_count: d.entry_count, totals: rounded });
  }
  const roundedTotals = roundTotals(totals);
  const weeks = [...bucket(series, day => mondayOf(day.date)).entries()]
    .map(([week_start, group]) => ({ week_start, ...summarize(group, group.length) }));
  const months = [...bucket(series, day => monthOf(day.date)).entries()]
    .map(([month, group]) => ({ month, ...summarize(group, group.length) }));

  const foods = db.prepare(`SELECT title, COUNT(*) AS entries, SUM(kcal) AS kcal, SUM(carbs) AS carbs,
      SUM(protein) AS protein, SUM(fat) AS fat
    FROM nutrition_entries WHERE user_id = ? AND date >= ? AND date <= ? AND status = 'eaten'
    GROUP BY title COLLATE NOCASE ORDER BY entries DESC, kcal DESC LIMIT 5`).all(userId, from, to)
    .map(r => ({ title: r.title, entries: n(r.entries), kcal: r1(n(r.kcal)), carbs: r1(n(r.carbs)), protein: r1(n(r.protein)), fat: r1(n(r.fat)) }));

  return {
    user_id: userId, from, to, days, entry_count: entryCount, days_logged: loggedDays,
    totals: roundedTotals,
    averages: {
      per_day: { kcal: r1(roundedTotals.kcal / days), carbs: r1(roundedTotals.carbs / days), protein: r1(roundedTotals.protein / days), fat: r1(roundedTotals.fat / days), sugar: r1(roundedTotals.sugar / days), salt: r1(roundedTotals.salt / days) },
      per_logged_day: loggedDays ? { kcal: r1(roundedTotals.kcal / loggedDays), carbs: r1(roundedTotals.carbs / loggedDays), protein: r1(roundedTotals.protein / loggedDays), fat: r1(roundedTotals.fat / loggedDays) } : null,
    },
    macros_share: macroShares(roundedTotals),
    by_role: Object.fromEntries(Object.entries(byRole).map(([k, v]) => [k, roundTotals(v)])),
    series, weeks, months, top_foods: foods,
  };
}

const pct = (current, previous) => (previous > 0 ? r1((current - previous) / previous * 100) : null);

// window = day | week | month | 90d | 365d (deutsche Schreibweisen werden angenommen).
// end/end_date ist der letzte Tag des Fensters (Standard: heute). trend vergleicht mit dem gleich langen Vorfenster.
export function nutritionStats(db, query = {}, ctx = {}) {
  const q = query ?? {};
  const window = resolveWindow(q.window ?? 'week');
  const days = WINDOWS[window];
  const today = q.end ?? q.end_date ?? q.endDate ?? ctx.today ?? ctx.now?.slice?.(0, 10) ?? new Date().toISOString().slice(0, 10);
  if (!validDate(today)) throw new HttpError(400, 'Ungültige Parameter', [{ field: 'end_date', message: 'Datum im Format JJJJ-MM-TT erwartet' }]);
  const userId = normalizeUserId(q.user_id);
  const from = isoAddDays(today, -(days - 1));
  const current = rangeStats(db, { user_id: userId, from, to: today });
  const previousTo = isoAddDays(from, -1);
  const previousFrom = isoAddDays(previousTo, -(days - 1));
  const previous = rangeStats(db, { user_id: userId, from: previousFrom, to: previousTo });
  return {
    window, from, to: today, days,
    ...current,
    trend: {
      previous: { from: previous.from, to: previous.to, totals: previous.totals, average_per_day: previous.averages.per_day },
      kcal_pct: pct(current.averages.per_day.kcal, previous.averages.per_day.kcal),
      carbs_pct: pct(current.averages.per_day.carbs, previous.averages.per_day.carbs),
    },
  };
}
