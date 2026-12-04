import { karte as karteBauen } from './components/karte/index.js';

// Ein Text für jeden leeren Graphen — Diagramm, Sparkline, Balken und Ring.
export const LEER_TEXT = 'Noch keine Daten';

// Einbettbare Ansichten „Heute“ und „Statistik“ für Kostbar.
// Keine Abhängigkeiten, kein Build, kein Zugriff auf die Haupt-App.
//
// Verträge:
//   GET /api/diary?date=JJJJ-MM-TT
//     { date, entries:[{ id, title, meal, portion, kcal, carbs, protein, fat, estimated, time }],
//       totals?, targets?, remaining? }
//   GET /api/stats?period=week|month|90d|year&end=JJJJ-MM-TT
//     { period, days:[{ date, kcal, carbs, protein, fat, target_kcal, has_data }], aggregate? }
//
// Callbacks werden als Objekt übergeben, damit die Hauptintegration Suche und Portion verbindet:
//   onAdd({ date, meal })                 – Eintrag hinzufügen
//   onSearch({ date, meal, query })       – Suche öffnen/ausführen
//   onPortion({ date, meal, entries })    – Portion anpassen
//   onDelete({ date, entry })             – Eintrag löschen (Promise erlaubt)
//   onPeriodChange({ period, end })       – Zeitraum in der Statistik gewechselt
// Ohne onDelete wird DELETE /api/diary/:id versucht; der Pfad ist über deletePath(entry) änderbar.

export const MEALS = Object.freeze([
  { key: 'fruehstueck', label: 'Frühstück' },
  { key: 'mittag', label: 'Mittag' },
  { key: 'abend', label: 'Abend' },
  { key: 'snack', label: 'Zwischendurch' },
]);

export const MEAL_DISTRIBUTION = Object.freeze([
  { key: 'fruehstueck', label: 'Frühstück', tone: 0 },
  { key: 'mittag', label: 'Mittag', tone: 1 },
  { key: 'abend', label: 'Abend', tone: 2 },
  { key: 'snack', label: 'Zwischendurch', tone: 3 },
  { key: 'getraenk', label: 'Getränke', tone: 4 },
  { key: 'dessert', label: 'Dessert', tone: 5 },
]);

export const MACRO_DISTRIBUTION = Object.freeze([
  { key: 'carbs', label: 'Kohlenhydrate', tone: 0 },
  { key: 'protein', label: 'Eiweiß', tone: 1 },
  { key: 'fat', label: 'Fett', tone: 2 },
]);

export const TARGET_NUTRIENTS = Object.freeze([
  { key: 'carbs', label: 'Kohlenhydrate', short: 'KH', tone: 0 },
  { key: 'protein', label: 'Eiweiß', short: 'Eiweiß', tone: 1 },
  { key: 'fat', label: 'Fett', short: 'Fett', tone: 2 },
  { key: 'fiber', label: 'Ballaststoffe', short: 'Faser', tone: 3 },
]);

export const PERIODS = Object.freeze([
  { key: 'week', label: '7 Tage', days: 7 },
  { key: 'month', label: '30 Tage', days: 30 },
  { key: '90d', label: '90 Tage', days: 90 },
  { key: 'year', label: '1 Jahr', days: 365 },
]);

export const TARGET_TOLERANCE = 0.1;
const API_DIARY = '/api/diary';
const API_STATS = '/api/stats';
const SVG_NS = 'http://www.w3.org/2000/svg';
const OFFLINE_TEXT = 'Keine Verbindung — bitte prüfe dein Netz und versuche es noch einmal.';

let uid = 0;
const nextId = (prefix = 'nv') => `${prefix}-${++uid}`;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const first = (...values) => values.find((v) => v !== undefined && v !== null && v !== '');
const firstNumber = (...values) => {
  for (const value of values) {
    if (value === undefined || value === null || value === '') continue;
    const n = typeof value === 'string' ? Number(value.replace(',', '.')) : Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
};
const toNumber = (...values) => firstNumber(...values) ?? 0;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round2 = (value) => Math.round(value * 100) / 100;
const sum = (values) => values.reduce((total, value) => total + (Number.isFinite(value) ? value : 0), 0);
const average = (values) => {
  const valid = values.filter((value) => Number.isFinite(value));
  return valid.length ? sum(valid) / valid.length : 0;
};

const numberFormats = new Map();
export function formatNumber(value, digits = 0) {
  const n = Number(value);
  const safe = Number.isFinite(n) ? n : 0;
  const key = String(digits);
  let formatter = numberFormats.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
    numberFormats.set(key, formatter);
  }
  return formatter.format(safe);
}

export function formatKcal(value, { estimated = false } = {}) {
  const text = `${formatNumber(Math.round(Number(value) || 0))} kcal`;
  return estimated ? `≈ ${text}` : text;
}

export function formatGrams(value) {
  return `${formatNumber(Math.round(Number(value) || 0))} g`;
}

export function formatPercent(ratio, digits = 0) {
  return `${formatNumber((Number(ratio) || 0) * 100, digits)} %`;
}

export function formatDate(iso, { long = false, weekday = false, timeZone = 'UTC' } = {}) {
  const text = String(iso ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return text || '—';
  const date = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return text;
  const options = long || weekday
    ? { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric', timeZone }
    : { day: '2-digit', month: '2-digit', year: 'numeric', timeZone };
  return new Intl.DateTimeFormat('de-DE', options).format(date);
}

export function todayIso(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function periodLabel(period) {
  return PERIODS.find((p) => p.key === period)?.label ?? PERIODS[0].label;
}

export function normalizePeriod(period) {
  return PERIODS.some((p) => p.key === period) ? period : PERIODS[0].key;
}

const MEAL_ALIASES = {
  fruehstueck: 'fruehstueck', frühstück: 'fruehstueck', breakfast: 'fruehstueck', morning: 'fruehstueck',
  mittag: 'mittag', mittagessen: 'mittag', lunch: 'mittag', noon: 'mittag',
  abend: 'abend', abendessen: 'abend', dinner: 'abend', supper: 'abend', evening: 'abend',
  snack: 'snack', zwischendurch: 'snack', zwischenmahlzeit: 'snack',
  getraenk: 'getraenk', getränk: 'getraenk', drink: 'getraenk', beverage: 'getraenk',
  dessert: 'dessert', nachtisch: 'dessert',
};

export function normalizeMealKey(value) {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!raw) return 'sonstige';
  const plain = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return MEAL_ALIASES[raw] ?? MEAL_ALIASES[plain] ?? plain.replace(/\s+/g, '_');
}

const EXTRA_MEAL_LABELS = { getraenk: 'Getränke', dessert: 'Dessert', sonstige: 'Weitere Einträge' };
const mealLabel = (key) => MEALS.find((m) => m.key === key)?.label ?? EXTRA_MEAL_LABELS[key] ?? key;

function normalizeTime(value) {
  if (typeof value !== 'string') return '';
  const match = value.match(/(\d{2}:\d{2})/);
  return match ? match[1] : '';
}

const UNIT_LABELS = { g: 'g', ml: 'ml', stk: 'Stück', portion: 'Portion' };
function portionText(entry) {
  const explicit = first(entry.portion, entry.size, '');
  if (explicit) return String(explicit);
  const amount = firstNumber(entry.amount, entry.quantity);
  if (amount === null) return '';
  const unit = String(first(entry.unit, '') ?? '').trim();
  return `${formatNumber(amount, Number.isInteger(amount) ? 0 : 1)}${unit ? ` ${UNIT_LABELS[unit] ?? unit}` : ''}`;
}

function normalizeEntry(raw, mealHint, index) {
  const entry = isObject(raw) ? raw : {};
  return {
    id: first(entry.id, entry.entry_id, entry.extra_id, null),
    title: String(first(entry.title, entry.name, entry.food, entry.label, 'Eintrag')),
    meal: normalizeMealKey(first(entry.meal, entry.role, entry.slot, entry.type, entry.category, mealHint)),
    portion: portionText(entry),
    time: normalizeTime(first(entry.time, entry.measured_at, entry.created_at, entry.at, '')),
    kcal: toNumber(entry.kcal, entry.calories, entry.energy_kcal, entry.energy),
    carbs: toNumber(entry.carbs, entry.carbohydrates, entry.kohlenhydrate),
    protein: toNumber(entry.protein, entry.eiweiss, entry.proteins),
    fat: toNumber(entry.fat, entry.fett, entry.fats),
    fiber: firstNumber(entry.fiber, entry.nutrition?.fiber),
    estimated: Boolean(first(entry.estimated, entry.is_estimated, entry.schaetzung, false)),
    source: first(entry.source, entry.quelle, null),
    index,
    raw: entry,
  };
}

const entryTotals = (entries) => ({
  kcal: sum(entries.map((entry) => entry.kcal)),
  carbs: sum(entries.map((entry) => entry.carbs)),
  protein: sum(entries.map((entry) => entry.protein)),
  fat: sum(entries.map((entry) => entry.fat)),
  fiber: sum(entries.map((entry) => entry.fiber)),
});

export function groupEntries(entries) {
  const buckets = new Map(MEAL_DISTRIBUTION.map((meal) => [meal.key, []]));
  for (const entry of entries) {
    if (!buckets.has(entry.meal)) buckets.set(entry.meal, []);
    buckets.get(entry.meal).push(entry);
  }
  const groups = [...buckets.entries()].map(([key, list]) => ({ key, label: mealLabel(key), entries: list }));
  const order = new Map(MEAL_DISTRIBUTION.map((meal, index) => [meal.key, index]));
  return groups.sort((a, b) => (order.get(a.key) ?? 99) - (order.get(b.key) ?? 99) || a.label.localeCompare(b.label));
}

export function normalizeDiary(input = {}, { date } = {}) {
  const data = isObject(input) ? input : {};
  let entries = [];
  const rawEntries = first(Array.isArray(data.entries) ? data.entries : null, Array.isArray(data.items) ? data.items : null,
    Array.isArray(data.eintraege) ? data.eintraege : null, []) ?? [];
  if (rawEntries.length) {
    entries = rawEntries.map((entry, index) => normalizeEntry(entry, null, index));
  } else if (isObject(data.meals)) {
    for (const [meal, list] of Object.entries(data.meals)) {
      if (!Array.isArray(list)) continue;
      for (const raw of list) entries.push(normalizeEntry(raw, meal, entries.length));
    }
  }

  const summed = entryTotals(entries);
  const providedTotals = first(isObject(data.totals) ? data.totals : null, isObject(data.sum) ? data.sum : null,
    isObject(data.consumed) ? data.consumed : null, isObject(data.intake) ? data.intake : null, {}) ?? {};
  const totals = {
    kcal: toNumber(providedTotals.kcal, providedTotals.calories, providedTotals.energy, summed.kcal),
    carbs: toNumber(providedTotals.carbs, providedTotals.carbohydrates, providedTotals.kohlenhydrate, summed.carbs),
    protein: toNumber(providedTotals.protein, providedTotals.eiweiss, summed.protein),
    fat: toNumber(providedTotals.fat, providedTotals.fett, summed.fat),
    fiber: toNumber(providedTotals.fiber, summed.fiber),
    sugar: toNumber(providedTotals.sugar, providedTotals.zucker, summed.sugar),
  };

  const budgetNumber = typeof data.budget === 'number' ? { kcal: data.budget } : null;
  const providedTargets = first(isObject(data.targets) ? data.targets : null, isObject(data.goals) ? data.goals : null,
    isObject(data.daily_targets) ? data.daily_targets : null, isObject(data.ziele) ? data.ziele : null,
    isObject(data.budget) ? data.budget : null, budgetNumber, {}) ?? {};
  const targets = {
    kcal: toNumber(providedTargets.kcal, providedTargets.calories, providedTargets.energy),
    carbs: toNumber(providedTargets.carbs, providedTargets.carbohydrates, providedTargets.kohlenhydrate),
    protein: toNumber(providedTargets.protein, providedTargets.eiweiss),
    fat: toNumber(providedTargets.fat, providedTargets.fett),
    fiber: toNumber(providedTargets.fiber),
    sugar_free: toNumber(providedTargets.sugar_free, providedTargets.sugar_free_max),
  };

  const remainingNumber = typeof data.remaining === 'number' ? { kcal: data.remaining }
    : typeof data.rest === 'number' ? { kcal: data.rest } : null;
  const providedRemaining = first(isObject(data.remaining) ? data.remaining : null, isObject(data.rest) ? data.rest : null,
    isObject(data.left) ? data.left : null, isObject(data.remaining_targets) ? data.remaining_targets : null,
    remainingNumber, {}) ?? {};
  const remaining = {
    kcal: toNumber(providedRemaining.kcal, providedRemaining.calories, targets.kcal - totals.kcal),
    carbs: toNumber(providedRemaining.carbs, providedRemaining.carbohydrates, targets.carbs - totals.carbs),
    protein: toNumber(providedRemaining.protein, providedRemaining.eiweiss, targets.protein - totals.protein),
    fat: toNumber(providedRemaining.fat, providedRemaining.fett, targets.fat - totals.fat),
  };

  return {
    date: String(first(data.date, date, '')),
    entries,
    totals,
    targets,
    remaining,
    meals: Object.fromEntries(groupEntries(entries).map((group) => [group.key, group.entries])),
    groups: groupEntries(entries),
    raw: data,
  };
}

function normalizeDay(raw, index) {
  if (typeof raw === 'number') {
    return { date: '', kcal: raw, carbs: 0, protein: 0, fat: 0, target_kcal: 0, entries: raw > 0 ? 1 : 0, has_data: raw > 0 };
  }
  const day = isObject(raw) ? raw : {};
  const targets = isObject(day.targets) ? day.targets : {};
  const totals = isObject(day.totals) ? day.totals : {};
  const kcal = toNumber(day.kcal, totals.kcal, day.calories, day.energy_kcal, day.energy);
  const carbs = toNumber(day.carbs, totals.carbs, day.carbohydrates, day.kohlenhydrate);
  const protein = toNumber(day.protein, totals.protein, day.eiweiss, day.proteins);
  const fat = toNumber(day.fat, totals.fat, day.fett, day.fats);
  const fiber = toNumber(day.fiber, totals.fiber, day.ballaststoffe);
  const sugar = toNumber(day.sugar, totals.sugar, day.zucker);
  const salt = toNumber(day.salt, totals.salt, day.salz);
  const entries = toNumber(day.entries, day.count, day.anzahl, day.entry_count);
  const hasData = day.has_data !== undefined ? Boolean(day.has_data)
    : entries > 0 || kcal > 0 || carbs > 0 || protein > 0 || fat > 0;
  return {
    date: String(first(day.date, day.day, day.datum, '')),
    kcal, carbs, protein, fat, fiber, sugar, salt,
    target_kcal: toNumber(day.target_kcal, day.targets?.kcal, day.goal_kcal, targets.kcal, targets.target_kcal),
    entries,
    has_data: hasData,
    index,
    raw: day,
  };
}

function normalizeMacroDistribution(data, aggregateRaw, averages) {
  const shareRaw = first(
    isObject(data.macros_share) ? data.macros_share : null,
    isObject(data.macro_share) ? data.macro_share : null,
    isObject(aggregateRaw.macros_share) ? aggregateRaw.macros_share : null,
    {},
  ) ?? {};
  const grams = {
    carbs: toNumber(averages.carbs, averages.carbohydrates, averages.kohlenhydrate),
    protein: toNumber(averages.protein, averages.eiweiss),
    fat: toNumber(averages.fat, averages.fett),
  };
  const shared = {
    carbs: toNumber(shareRaw.carbs, shareRaw.carbohydrates, shareRaw.kohlenhydrate),
    protein: toNumber(shareRaw.protein, shareRaw.eiweiss),
    fat: toNumber(shareRaw.fat, shareRaw.fett),
  };
  const energy = { carbs: grams.carbs * 4, protein: grams.protein * 4, fat: grams.fat * 9 };
  const values = sum(Object.values(shared)) > 0 ? shared : energy;
  const total = sum(Object.values(values));
  const items = MACRO_DISTRIBUTION.map((definition) => ({
    ...definition,
    value: total > 0 ? values[definition.key] : 0,
    percent: total > 0 ? values[definition.key] / total * 100 : 0,
    grams: grams[definition.key],
  }));
  return {
    items,
    shares: total > 0 ? Object.fromEntries(items.map((item) => [item.key, round2(item.percent)])) : null,
  };
}

function normalizeMealDistribution(data, aggregateRaw) {
  const raw = first(
    isObject(data.by_role) ? data.by_role : null,
    isObject(data.byRole) ? data.byRole : null,
    isObject(data.meal_totals) ? data.meal_totals : null,
    isObject(aggregateRaw.by_role) ? aggregateRaw.by_role : null,
    {},
  ) ?? {};
  const items = MEAL_DISTRIBUTION.map((definition) => {
    const value = raw[definition.key];
    const kcal = typeof value === 'number' ? value : toNumber(value?.kcal, value?.calories, value?.energie);
    return { ...definition, value: kcal, kcal };
  });
  const totalKcal = sum(items.map((item) => item.value));
  for (const item of items) item.percent = totalKcal > 0 ? item.value / totalKcal * 100 : 0;
  return { items, totalKcal };
}

export function normalizeStats(input = {}, { period = 'week', end = '', minDays = 3, targets: optionTargets = null } = {}) {
  const data = isObject(input) ? input : {};
  const resolvedPeriod = normalizePeriod(first(data.period, data.window, period));
  const rawDays = first(Array.isArray(data.days) ? data.days : null, Array.isArray(data.daily) ? data.daily : null,
    Array.isArray(data.series) ? data.series : null, Array.isArray(data.tage) ? data.tage : null, []) ?? [];
  const days = rawDays.map((day, index) => normalizeDay(day, index));
  const targetKcalFromDays = average(days.filter((day) => day.has_data && day.target_kcal > 0).map((day) => day.target_kcal));
  const providedTargets = first(isObject(optionTargets) ? optionTargets : null,
    isObject(data.targets) ? data.targets : null, isObject(data.goals) ? data.goals : null,
    isObject(data.daily_targets) ? data.daily_targets : null, isObject(data.ziele) ? data.ziele : null, {}) ?? {};
  const targets = {
    kcal: toNumber(providedTargets.kcal, providedTargets.calories, providedTargets.energy, targetKcalFromDays),
    carbs: toNumber(providedTargets.carbs, providedTargets.carbohydrates, providedTargets.kohlenhydrate),
    protein: toNumber(providedTargets.protein, providedTargets.eiweiss),
    fat: toNumber(providedTargets.fat, providedTargets.fett),
    fiber: toNumber(providedTargets.fiber, providedTargets.ballaststoffe),
    sugar: toNumber(providedTargets.sugar_free, providedTargets.sugar_free_max, providedTargets.sugar),
  };
  const targetKcal = toNumber(data.target_kcal, targets.kcal, targetKcalFromDays);
  if (targetKcal > 0) {
    for (const day of days) {
      if (day.has_data && !(day.target_kcal > 0)) day.target_kcal = targetKcal;
    }
  }

  const aggregateRaw = first(isObject(data.aggregate) ? data.aggregate : null, isObject(data.summary) ? data.summary : null,
    isObject(data.aggregat) ? data.aggregat : null, {}) ?? {};
  const averagesRaw = first(isObject(data.averages) ? data.averages : null, isObject(aggregateRaw.averages) ? aggregateRaw.averages : null, {}) ?? {};
  const perDayRaw = first(isObject(averagesRaw.per_day) ? averagesRaw.per_day : null,
    isObject(averagesRaw.per_day_logged) ? averagesRaw.per_day_logged : null, {}) ?? {};
  const averageRaw = first(isObject(aggregateRaw.average) ? aggregateRaw.average : null,
    isObject(aggregateRaw.avg) ? aggregateRaw.avg : null, isObject(aggregateRaw.durchschnitt) ? aggregateRaw.durchschnitt : null,
    perDayRaw, {}) ?? {};
  const daysWithData = firstNumber(aggregateRaw.days_with_data, aggregateRaw.days_with_entries, aggregateRaw.count,
    aggregateRaw.days_logged, aggregateRaw.erfasste_tage, data.days_logged,
    days.filter((day) => day.has_data).length) ?? 0;

  const dataDays = days.filter((day) => day.has_data);
  const avgKcal = firstNumber(aggregateRaw.avg_kcal, aggregateRaw.average_kcal, aggregateRaw.kcal_avg,
    averageRaw.kcal, averageRaw.calories) ?? average(dataDays.map((day) => day.kcal));
  const avgCarbs = firstNumber(aggregateRaw.avg_carbs, aggregateRaw.average_carbs, aggregateRaw.carbs_avg,
    averageRaw.carbs, averageRaw.carbohydrates) ?? average(dataDays.map((day) => day.carbs));
  const avgProtein = firstNumber(aggregateRaw.avg_protein, aggregateRaw.average_protein, aggregateRaw.protein_avg,
    averageRaw.protein, averageRaw.eiweiss) ?? average(dataDays.map((day) => day.protein));
  const avgFat = firstNumber(aggregateRaw.avg_fat, aggregateRaw.average_fat, aggregateRaw.fat_avg,
    averageRaw.fat, averageRaw.fett) ?? average(dataDays.map((day) => day.fat));
  const avgFiber = firstNumber(aggregateRaw.avg_fiber, aggregateRaw.average_fiber, aggregateRaw.fiber_avg,
    averageRaw.fiber, averageRaw.ballaststoffe) ?? average(dataDays.map((day) => day.fiber));
  const avgSugar = firstNumber(aggregateRaw.avg_sugar, aggregateRaw.average_sugar, aggregateRaw.sugar_avg,
    averageRaw.sugar, averageRaw.zucker) ?? average(dataDays.map((day) => day.sugar));
  const avgSalt = firstNumber(aggregateRaw.avg_salt, aggregateRaw.average_salt, aggregateRaw.salt_avg,
    averageRaw.salt, averageRaw.salz) ?? average(dataDays.map((day) => day.salt));
  const macroDistribution = normalizeMacroDistribution(data, aggregateRaw,
    { carbs: avgCarbs, protein: avgProtein, fat: avgFat });
  const mealDistribution = normalizeMealDistribution(data, aggregateRaw);

  const targetDaysComputed = days.filter((day) => day.has_data && day.target_kcal > 0).length;
  const targetHitsComputed = days.filter((day) => day.has_data && day.target_kcal > 0
    && Math.abs(day.kcal - day.target_kcal) <= day.target_kcal * TARGET_TOLERANCE).length;
  let targetHits = firstNumber(aggregateRaw.target_hits, aggregateRaw.hits, aggregateRaw.goal_hits, aggregateRaw.ziele_erreicht);
  let targetDays = firstNumber(aggregateRaw.target_days, aggregateRaw.days_with_target, aggregateRaw.ziele_gesamt);
  if (targetHits === null && targetDaysComputed > 0) targetHits = targetHitsComputed;
  if (targetDays === null) targetDays = targetDaysComputed || (targetHits !== null ? daysWithData : 0);

  const min = Math.max(1, Number(minDays) || 3);
  const targetRate = targetDays > 0 && targetHits !== null ? targetHits / targetDays : null;
  return {
    period: resolvedPeriod,
    end: String(first(data.end, data.to, end, '')),
    from: String(first(data.from, data.start, '')),
    to: String(first(data.to, data.end, end, '')),
    days,
    targets,
    targetKcal,
    aggregate: {
      avg_kcal: avgKcal,
      avg_carbs: avgCarbs,
      avg_protein: avgProtein,
      avg_fat: avgFat,
      avg_fiber: avgFiber,
      avg_sugar: avgSugar,
      avg_salt: avgSalt,
      days_with_data: daysWithData,
      target_hits: targetHits,
      target_days: targetDays,
      target_rate: targetRate,
    },
    daysWithData,
    targetHits,
    targetDays,
    targetRate,
    macroDistribution: macroDistribution.items,
    macroShares: macroDistribution.shares,
    mealDistribution: mealDistribution.items,
    mealKcal: mealDistribution.totalKcal,
    enoughDays: daysWithData >= min,
    minDays: min,
    empty: daysWithData === 0,
    raw: data,
  };
}

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const dayValue = (day) => {
  if (typeof day === 'number') return Number.isFinite(day) ? day : null;
  if (!isObject(day)) return null;
  return firstNumber(day.kcal, day.value, day.amount);
};

const dayHasData = (day) => {
  if (typeof day === 'number') return day > 0;
  if (!isObject(day)) return false;
  if (day.has_data !== undefined) return Boolean(day.has_data) || (dayValue(day) ?? 0) > 0;
  return (dayValue(day) ?? 0) > 0 || toNumber(day.entries) > 0;
};

export function lineChartGeometry(days = [], opts = {}) {
  const width = Number(opts.width) || 640;
  const height = Number(opts.height) || 220;
  const padding = { left: 46, right: 16, top: 24, bottom: 28 };
  const innerWidth = Math.max(1, width - padding.left - padding.right);
  const innerHeight = Math.max(1, height - padding.top - padding.bottom);
  const target = Math.max(0, Number(opts.target) || 0);
  // zielGut: true bedeutet "mehr ist besser" (Schritte). Standard ist "weniger ist besser" (Kalorien, Blutzucker).
  const zielGut = Boolean(opts.zielGut);
  const axisFormat = typeof opts.axisFormat === 'function' ? opts.axisFormat : (wert) => formatNumber(wert);
  const slots = (Array.isArray(days) ? days : [])
    .map((day, index) => ({ day, index, value: dayValue(day), hasData: dayHasData(day) }));
  const values = slots.filter((item) => item.hasData && item.value !== null);
  const zahlen = values.map((item) => item.value);
  let min = zahlen.length ? Math.min(...zahlen) : 0;
  let max = zahlen.length ? Math.max(...zahlen) : 1;
  if (max - min < 1) { min -= 1; max += 1; }
  // Das Ziel gehört immer in den sichtbaren Bereich, sonst fehlt die gestrichelte
  // Linie samt Ziel-Chip, sobald alle Werte darunter (oder darüber) liegen.
  if (target > 0) {
    min = Math.min(min, target);
    max = Math.max(max, target);
    if (max - min < 1) { min -= 1; max += 1; }
  }
  const spanne = Math.max(1, max - min);
  const unten = min - spanne * 0.12;
  const oben = max + spanne * 0.04;
  const spanneY = Math.max(1, oben - unten);
  const xAt = (index) => padding.left + (slots.length === 1 ? innerWidth / 2 : (index / Math.max(1, slots.length - 1)) * innerWidth);
  const yAt = (value) => padding.top + innerHeight - ((clamp(value, unten, oben) - unten) / spanneY) * innerHeight;
  const points = values.map((item) => ({
    x: round2(xAt(item.index)),
    y: round2(yAt(item.value)),
    value: item.value,
    date: isObject(item.day) ? String(first(item.day.date, item.day.day, '')) : '',
  }));
  const segments = [];
  for (const item of slots) {
    if (!item.hasData || item.value === null) { if (segments.at(-1)?.length) segments.push([]); continue; }
    if (!segments.length || !segments.at(-1)?.length && segments.at(-1) !== undefined) segments.push([]);
    if (!segments.length) segments.push([]);
    segments.at(-1).push({ x: round2(xAt(item.index)), y: round2(yAt(item.value)), value: item.value });
  }
  const smoothPath = (segment) => {
    if (!segment.length) return '';
    if (segment.length === 1) return `M${segment[0].x} ${segment[0].y}`;
    if (segment.length === 2) return `M${segment[0].x} ${segment[0].y} L${segment[1].x} ${segment[1].y}`;
    let path = `M${segment[0].x} ${segment[0].y}`;
    for (let index = 0; index < segment.length - 1; index++) {
      const p0 = segment[index - 1] ?? segment[index];
      const p1 = segment[index];
      const p2 = segment[index + 1];
      const p3 = segment[index + 2] ?? p2;
      const cp1x = round2(p1.x + (p2.x - p0.x) / 6);
      const cp1y = round2(clamp(p1.y + (p2.y - p0.y) / 6, Math.min(p1.y, p2.y), Math.max(p1.y, p2.y)));
      const cp2x = round2(p2.x - (p3.x - p1.x) / 6);
      const cp2y = round2(clamp(p2.y - (p3.y - p1.y) / 6, Math.min(p1.y, p2.y), Math.max(p1.y, p2.y)));
      path += ` C${cp1x} ${cp1y} ${cp2x} ${cp2y} ${p2.x} ${p2.y}`;
    }
    return path;
  };
  const path = segments.map(smoothPath).filter(Boolean).join(' ');
  const trendFenster = slots.length >= 30 ? 7 : 3;
  const trendQueue = [];
  const trendSegments = [];
  let trendSegment = [];
  for (const item of slots) {
    if (item.hasData && item.value !== null) trendQueue.push(item.value);
    if (trendQueue.length > trendFenster) trendQueue.shift();
    // Fehlende Tage reißen die Trendlinie nicht ab: sie verbindet die Tage mit
    // Werten durch, damit der Verlauf durchgängig bleibt.
    if (!item.hasData || item.value === null) continue;
    const durchschnitt = trendQueue.reduce((summe, wert) => summe + wert, 0) / trendQueue.length;
    trendSegment.push({ x: round2(xAt(item.index)), y: round2(yAt(durchschnitt)), value: durchschnitt });
  }
  if (trendSegment.length) trendSegments.push(trendSegment);
  const trendPath = trendSegments.map(smoothPath).filter(Boolean).join(' ');
  const balkenBreite = innerWidth / Math.max(1, slots.length);
  const bars = slots.map((item, index) => {
    if (!item.hasData || item.value === null) return null;
    const y = yAt(item.value);
    return {
      x: round2(padding.left + index * balkenBreite + balkenBreite * 0.18),
      y: round2(y),
      width: round2(Math.max(1, balkenBreite * 0.64)),
      height: round2(Math.max(1, padding.top + innerHeight - y)),
      ueberZiel: target > 0 && item.value > target,
      klasse: (() => {
        if (!(target > 0)) return 'nv-daten-bar';
        const ueber = item.value > target;
        if (zielGut) return ueber ? 'nv-daten-bar ist-ziel-erreicht' : 'nv-daten-bar ist-unter-ziel';
        return ueber ? 'nv-daten-bar ist-ueber-ziel' : 'nv-daten-bar';
      })(),
      value: item.value,
      date: isObject(item.day) ? String(first(item.day.date, item.day.day, '')) : '',
      protein: isObject(item.day) ? toNumber(item.day.protein) : 0,
      carbs: isObject(item.day) ? toNumber(item.day.carbs) : 0,
      fat: isObject(item.day) ? toNumber(item.day.fat) : 0,
      hitX: round2(padding.left + index * balkenBreite),
      hitWidth: round2(balkenBreite),
    };
  }).filter(Boolean);
  const schrittRoh = spanne / 4;
  const schrittPotenz = 10 ** Math.floor(Math.log10(Math.max(1, schrittRoh)));
  const schrittAnteil = schrittRoh / schrittPotenz;
  const schritt = (schrittAnteil <= 1 ? 1 : schrittAnteil <= 2 ? 2 : schrittAnteil <= 5 ? 5 : 10) * schrittPotenz;
  const grid = [];
  for (let wert = Math.ceil(min / schritt) * schritt; wert < max; wert += schritt) {
    if (wert <= min || wert >= max) continue;
    if (wert - min < spanne * 0.06 || max - wert < spanne * 0.06) continue;
    grid.push({ value: wert, y: round2(yAt(wert)), label: axisFormat(wert), fein: true });
  }
  grid.push({ value: max, y: round2(yAt(max)), label: axisFormat(max) });
  grid.push({ value: min, y: round2(yAt(min)), label: axisFormat(min) });
  const labelEvery = Math.max(1, Math.ceil(slots.length / 6));
  const xLabels = [];
  slots.forEach((slot, index) => {
    if (index !== 0 && index !== slots.length - 1 && index % labelEvery !== 0) return;
    const date = isObject(slot.day) ? String(first(slot.day.date, slot.day.day, '')) : '';
    const text = date ? formatDate(date) : `#${index + 1}`;
    if (!xLabels.length || xLabels[xLabels.length - 1].text !== text) xLabels.push({ x: round2(xAt(index)), text });
  });
  // Bei langen Zeiträumen liegen die letzten beiden Datumsangaben sonst übereinander.
  const MIN_ABSTAND = 104;
  for (let i = xLabels.length - 2; i > 0; i -= 1) {
    if (xLabels[i + 1].x - xLabels[i].x < MIN_ABSTAND) xLabels.splice(i, 1);
  }
  const zielFormat = typeof opts.format === 'function' ? opts.format : formatKcal;
  const zielText = opts.targetLabel ? String(opts.targetLabel) : `Ziel ${zielFormat(target)}`;
  const targetLine = target > 0 && target >= min && target <= max
    ? { y: round2(yAt(target)), value: target, label: zielText }
    : null;
  const label = opts.label ?? 'Kalorienverlauf';
  const ariaLabel = points.length
    ? `${label}: ${points.length} erfasste Tage${points.length ? `, ${zielFormat(Math.min(...points.map((p) => p.value)))} bis ${zielFormat(Math.max(...points.map((p) => p.value)))}` : ''}${target ? `, ${zielText}` : ''}`
    : `${label}: noch keine Daten`;
  return {
    width, height, padding,
    plot: { x: padding.left, y: padding.top, width: innerWidth, height: innerHeight },
    points, segments, path, bars, trendPath, trendSegments, trendFenster, grid, xLabels, targetLine, max,
    empty: points.length === 0,
    label, ariaLabel,
  };
}

function zielLabelGeometrie(geometry) {
  if (!geometry.targetLine) return null;
  const rechts = geometry.width - geometry.padding.right;
  const text = geometry.targetLine.label;
  const chipBreite = Math.min(geometry.width * 0.6, text.length * 6.2 + 14);
  const textY = Math.max(12, geometry.targetLine.y - 5);
  return {
    text, rechts, chipX: rechts - chipBreite + 7, chipBreite,
    chipY: Math.max(1, textY - 13), chipHoehe: 15, textY,
  };
}

function chartSvgString(geometry, id) {
  const titleId = `${id}-title`;
  const grid = geometry.grid.map((line) => (
    `<line class="${line.fein ? 'nv-grid nv-grid-fein' : 'nv-grid'}" x1="${geometry.padding.left}" y1="${line.y}" x2="${geometry.width - geometry.padding.right}" y2="${line.y}"></line>`
    + `<text class="nv-axis" x="${geometry.padding.left - 8}" y="${line.y + 4}" text-anchor="end">${escapeXml(line.label)}</text>`
  )).join('');
  const labels = geometry.xLabels.map((label, index) => {
    const ende = geometry.xLabels.length - 1;
    const anker = geometry.xLabels.length === 1 ? 'middle' : index === 0 ? 'start' : index === ende ? 'end' : 'middle';
    return `<text class="nv-axis" x="${label.x}" y="${geometry.height - 8}" text-anchor="${anker}">${escapeXml(label.text)}</text>`;
  }).join('');
  const target = geometry.targetLine
    ? `<line class="nv-target" x1="${geometry.padding.left}" y1="${geometry.targetLine.y}" x2="${geometry.width - geometry.padding.right}" y2="${geometry.targetLine.y}" stroke-dasharray="6 5"></line>`
    : '';
  const zielLabel = zielLabelGeometrie(geometry);
  const targetLabel = zielLabel
    ? `<rect class="nv-target-chip" x="${zielLabel.chipX.toFixed(1)}" y="${zielLabel.chipY.toFixed(1)}" width="${zielLabel.chipBreite.toFixed(1)}" height="${zielLabel.chipHoehe}" rx="7.5"></rect>`
      + `<text class="nv-target-label" x="${zielLabel.rechts}" y="${zielLabel.textY.toFixed(1)}" text-anchor="end">${escapeXml(zielLabel.text)}</text>`
    : '';
  const balken = geometry.bars.map((bar) => `<rect class="${bar.klasse ?? 'nv-daten-bar'}" x="${bar.x}" y="${bar.y}" width="${bar.width}" height="${bar.height}" rx="1.5"></rect>`).join('');
  const body = geometry.empty
    ? `<text class="nv-chart-empty" x="${geometry.width / 2}" y="${geometry.height / 2}" text-anchor="middle">${LEER_TEXT}</text>`
    : `${grid}${target}${labels}${balken}<path class="nv-trend" d="${geometry.trendPath}"></path>${targetLabel}`;
  return `<svg xmlns="${SVG_NS}" viewBox="0 0 ${geometry.width} ${geometry.height}" role="img" aria-labelledby="${escapeXml(titleId)}" class="nv-chart">`
    + `<title id="${escapeXml(titleId)}">${escapeXml(geometry.ariaLabel)}</title>`
    + `<g aria-hidden="true">${body}</g></svg>`;
}

export function buildLineChart(days = [], opts = {}) {
  const geometry = lineChartGeometry(days, opts);
  return chartSvgString(geometry, opts.id ?? nextId('nv-line'));
}

export function sparklineGeometry(values = [], opts = {}) {
  const width = Number(opts.width) || 200;
  const height = Number(opts.height) || 48;
  const pad = 5;
  const numbers = [];
  for (const value of Array.isArray(values) ? values : []) {
    const n = typeof value === 'number' ? value : firstNumber(value?.value, value?.kcal, value?.amount);
    if (n !== null && Number.isFinite(n)) numbers.push(n);
  }
  const min = numbers.length ? Math.min(...numbers) : 0;
  const max = numbers.length ? Math.max(...numbers) : 0;
  const span = max - min || 1;
  const innerWidth = width - pad * 2;
  const innerHeight = height - pad * 2;
  const xAt = (index) => pad + (numbers.length === 1 ? innerWidth / 2 : (index / (numbers.length - 1)) * innerWidth);
  const yAt = (value) => height - pad - ((value - min) / span) * innerHeight;
  const points = numbers.map((value, index) => ({ x: round2(xAt(index)), y: round2(yAt(value)), value }));
  const path = points.map((point, index) => `${index ? 'L' : 'M'}${point.x} ${point.y}`).join(' ');
  const baseline = height - pad;
  const areaPath = points.length ? `${path} L${points[points.length - 1].x} ${baseline} L${points[0].x} ${baseline} Z` : '';
  return {
    width, height, points, path, areaPath, min, max,
    empty: points.length === 0,
    ariaLabel: opts.label ?? 'Verlauf',
  };
}

function sparklineSvgString(geometry, id) {
  const titleId = `${id}-title`;
  const body = geometry.empty
    ? `<text class="nv-chart-empty" x="${geometry.width / 2}" y="${geometry.height / 2 + 4}" text-anchor="middle">${LEER_TEXT}</text>`
    : `<path class="nv-spark-area" d="${geometry.areaPath}"></path><path class="nv-spark-line" d="${geometry.path}"></path>`
      + `<circle class="nv-dot" cx="${geometry.points[geometry.points.length - 1].x}" cy="${geometry.points[geometry.points.length - 1].y}" r="3"></circle>`;
  return `<svg xmlns="${SVG_NS}" viewBox="0 0 ${geometry.width} ${geometry.height}" role="img" aria-labelledby="${escapeXml(titleId)}" class="nv-sparkline">`
    + `<title id="${escapeXml(titleId)}">${escapeXml(geometry.ariaLabel)}</title><g aria-hidden="true">${body}</g></svg>`;
}

export function buildSparkline(values = [], opts = {}) {
  return sparklineSvgString(sparklineGeometry(values, opts), opts.id ?? nextId('nv-spark'));
}

function gewichtBalkenSvg(punkte, opts = {}) {
  const width = 640;
  const height = 172;
  const rand = { left: 54, right: 10, top: 14, bottom: 30 };
  const zahlen = punkte.map((punkt) => Number(punkt.wert)).filter((n) => Number.isFinite(n));
  if (!zahlen.length) return '';
  const ziel = Number(opts.ziel) || 0;
  const min = Math.min(...zahlen);
  const max = Math.max(...zahlen);
  const domMin = ziel > 0 ? Math.min(min, ziel) : min;
  const domMax = ziel > 0 ? Math.max(max, ziel) : max;
  const spanne = Math.max(0.2, domMax - domMin);
  const unten = domMin - spanne * 0.08;
  const oben = domMax + spanne * 0.05;
  const innenBreite = width - rand.left - rand.right;
  const innenHoehe = height - rand.top - rand.bottom;
  const basis = height - rand.bottom;
  const yAt = (wert) => rand.top + innenHoehe - ((wert - unten) / Math.max(0.01, oben - unten)) * innenHoehe;
  const balkenBreite = innenBreite / Math.max(1, zahlen.length);
  const balken = zahlen.map((wert, index) => {
    const x = rand.left + index * balkenBreite + balkenBreite * 0.15;
    const y = yAt(wert);
    return `<rect class="nv-daten-bar" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(balkenBreite * 0.7).toFixed(1)}" height="${Math.max(1, basis - y).toFixed(1)}" rx="1.5"></rect>`;
  }).join('');
  const schrittRoh = spanne / 4;
  const schrittPotenz = 10 ** Math.floor(Math.log10(Math.max(0.1, schrittRoh)));
  const schrittAnteil = schrittRoh / schrittPotenz;
  const schritt = (schrittAnteil <= 1 ? 1 : schrittAnteil <= 2 ? 2 : schrittAnteil <= 5 ? 5 : 10) * schrittPotenz;
  const gridTeile = [];
  const gridLinie = (wert, fein) => {
    const y = yAt(wert).toFixed(1);
    gridTeile.push(`<line class="nv-grid${fein ? ' nv-grid-fein' : ''}" x1="${rand.left}" y1="${y}" x2="${width - rand.right}" y2="${y}"></line>`);
    gridTeile.push(`<text class="nv-axis" x="${rand.left - 8}" y="${(Number(y) + 4).toFixed(1)}" text-anchor="end">${escapeXml(formatNumber(wert, 1))}</text>`);
  };
  for (let wert = Math.ceil(min / schritt) * schritt; wert < max; wert += schritt) {
    if (wert <= min || wert >= max) continue;
    if (wert - min < spanne * 0.06 || max - wert < spanne * 0.06) continue;
    gridLinie(wert, true);
  }
  gridLinie(max, false);
  gridLinie(min, false);
  const fenster = zahlen.length >= 30 ? 7 : 3;
  const queue = [];
  const trendPunkte = zahlen.map((wert, index) => {
    queue.push(wert);
    if (queue.length > fenster) queue.shift();
    const durchschnitt = queue.reduce((summe, n) => summe + n, 0) / queue.length;
    return [rand.left + (index + 0.5) * balkenBreite, yAt(durchschnitt)];
  });
  let linie = `M${trendPunkte[0][0].toFixed(1)} ${trendPunkte[0][1].toFixed(1)}`;
  for (let index = 0; index < trendPunkte.length - 1; index += 1) {
    const p0 = trendPunkte[index - 1] ?? trendPunkte[index];
    const p1 = trendPunkte[index];
    const p2 = trendPunkte[index + 1];
    const p3 = trendPunkte[index + 2] ?? p2;
    const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
    const cp1y = clamp(p1[1] + (p2[1] - p0[1]) / 6, Math.min(p1[1], p2[1]), Math.max(p1[1], p2[1]));
    const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
    const cp2y = clamp(p2[1] - (p3[1] - p1[1]) / 6, Math.min(p1[1], p2[1]), Math.max(p1[1], p2[1]));
    linie += ` C${cp1x.toFixed(1)} ${cp1y.toFixed(1)} ${cp2x.toFixed(1)} ${cp2y.toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  const zielY = ziel > 0 ? yAt(ziel) : null;
  const zielLinie = zielY === null ? '' : `<line class="nv-target" x1="${rand.left}" y1="${zielY.toFixed(1)}" x2="${width - rand.right}" y2="${zielY.toFixed(1)}" stroke-dasharray="6 5"></line>`;
  const zielLabel = zielY === null ? '' : `<text class="nv-target-label" x="${width - rand.right}" y="${Math.max(10, zielY - 6).toFixed(1)}" text-anchor="end">Ziel ${escapeXml(formatNumber(ziel, 1))} kg</text>`;
  const labelEvery = Math.max(1, Math.ceil(punkte.length / 6));
  const datumLabels = punkte.map((punkt, index) => {
    if (index !== 0 && index !== punkte.length - 1 && index % labelEvery !== 0) return '';
    const x = rand.left + (index + 0.5) * balkenBreite;
    return `<text class="nv-axis" x="${x.toFixed(1)}" y="${height - 9}" text-anchor="middle">${escapeXml(punkt.date ? formatDate(punkt.date) : `#${index + 1}`)}</text>`;
  }).join('');
  const hitFlaechen = zahlen.map((wert, index) => `<rect class="nv-hit" x="${(rand.left + index * balkenBreite).toFixed(1)}" y="${rand.top}" width="${balkenBreite.toFixed(1)}" height="${innenHoehe}"></rect>`).join('');
  const label = `Gewichtsverlauf: ${formatNumber(min, 1)} bis ${formatNumber(max, 1)} kg`;
  return `<svg xmlns="${SVG_NS}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(label)}" class="nv-gewicht-bars"><g aria-hidden="true">${gridTeile.join('')}${zielLinie}${balken}<path class="nv-trend" d="${linie}"></path>${zielLabel}${datumLabels}${hitFlaechen}</g></svg>`;
}

export function barGeometry(values = [], opts = {}) {
  const width = Number(opts.width) || 200;
  const height = Number(opts.height) || 48;
  const gap = 3;
  const numbers = (Array.isArray(values) ? values : [])
    .map((value) => (typeof value === 'number' ? value : firstNumber(value?.value, value?.kcal, value?.amount)))
    .filter((value) => value !== null && Number.isFinite(value));
  const max = Math.max(0, Number(opts.max) || 0) || Math.max(1, ...numbers);
  const barWidth = numbers.length ? Math.max(1, (width - gap * (numbers.length - 1)) / numbers.length) : 0;
  const bars = numbers.map((value, index) => {
    const barHeight = clamp(value / max, 0, 1) * height;
    return {
      x: round2(index * (barWidth + gap)),
      y: round2(height - barHeight),
      width: round2(barWidth),
      height: round2(barHeight),
      value,
    };
  });
  return {
    width, height, bars, max,
    empty: bars.length === 0,
    ariaLabel: opts.label ?? 'Balkenverlauf',
  };
}

export function buildBars(values = [], opts = {}) {
  const geometry = barGeometry(values, opts);
  const id = opts.id ?? nextId('nv-bars');
  const titleId = `${id}-title`;
  const body = geometry.empty
    ? `<text class="nv-chart-empty" x="${geometry.width / 2}" y="${geometry.height / 2 + 4}" text-anchor="middle">${LEER_TEXT}</text>`
    : geometry.bars.map((bar) => `<rect class="nv-bar" x="${bar.x}" y="${bar.y}" width="${bar.width}" height="${bar.height}" rx="1"></rect>`).join('');
  return `<svg xmlns="${SVG_NS}" viewBox="0 0 ${geometry.width} ${geometry.height}" role="img" aria-labelledby="${escapeXml(titleId)}" class="nv-bars">`
    + `<title id="${escapeXml(titleId)}">${escapeXml(geometry.ariaLabel)}</title><g aria-hidden="true">${body}</g></svg>`;
}

export function donutGeometry(items = [], opts = {}) {
  const size = Number(opts.size) || 196;
  const strokeWidth = Number(opts.strokeWidth) || 26;
  const clean = (Array.isArray(items) ? items : [])
    .map((item, index) => ({
      key: String(first(item?.key, index)),
      label: String(first(item?.label, item?.name, item?.key, `Wert ${index + 1}`)),
      value: toNumber(item?.value, item?.percent, item?.kcal),
      tone: Number.isInteger(item?.tone) ? item.tone : index,
    }))
    .filter((item) => item.value > 0);
  const total = sum(clean.map((item) => item.value));
  let offset = 0;
  const slices = clean.map((item) => {
    const fraction = total > 0 ? item.value / total : 0;
    const slice = {
      ...item,
      fraction,
      percent: fraction * 100,
      dashArray: `${round2(fraction * 100)} ${round2(100 - fraction * 100)}`,
      dashOffset: offset === 0 ? 0 : round2(-offset),
    };
    offset += fraction * 100;
    return slice;
  });
  const percentText = slices.map((slice) => `${slice.label} ${formatPercent(slice.fraction)}`).join(', ');
  const label = opts.label ?? 'Verteilung';
  return {
    size,
    strokeWidth,
    radius: (size - strokeWidth) / 2,
    center: size / 2,
    slices,
    total,
    empty: slices.length === 0,
    centerValue: opts.centerValue ?? '',
    centerLabel: opts.centerLabel ?? '',
    ariaLabel: slices.length ? `${label}: ${percentText}` : `${label}: noch keine Daten`,
  };
}

export function buildDonutChart(items = [], opts = {}) {
  const geometry = donutGeometry(items, opts);
  const id = opts.id ?? nextId('nv-donut');
  const titleId = `${id}-title`;
  const track = `<circle class="nv-donut-track" cx="${geometry.center}" cy="${geometry.center}" r="${geometry.radius}" fill="none" stroke-width="${geometry.strokeWidth}"></circle>`;
  const slices = geometry.slices.map((slice) => `<circle class="nv-donut-seg nv-tone-${escapeXml(slice.tone)}" cx="${geometry.center}" cy="${geometry.center}" r="${geometry.radius}" fill="none" stroke-width="${geometry.strokeWidth}" pathLength="100" stroke-dasharray="${slice.dashArray}" stroke-dashoffset="${slice.dashOffset}" transform="rotate(-90 ${geometry.center} ${geometry.center})"></circle>`).join('');
  const center = geometry.empty ? `<text class="nv-chart-empty" x="${geometry.center}" y="${geometry.center + 4}" text-anchor="middle">${LEER_TEXT}</text>`
    : `${geometry.centerValue ? `<text class="nv-donut-value" x="${geometry.center}" y="${geometry.center - 2}" text-anchor="middle">${escapeXml(geometry.centerValue)}</text>` : ''}`
      + `${geometry.centerLabel ? `<text class="nv-donut-label" x="${geometry.center}" y="${geometry.center + 17}" text-anchor="middle">${escapeXml(geometry.centerLabel)}</text>` : ''}`;
  return `<svg xmlns="${SVG_NS}" viewBox="0 0 ${geometry.size} ${geometry.size}" role="img" aria-labelledby="${escapeXml(titleId)}" class="nv-donut">`
    + `<title id="${escapeXml(titleId)}">${escapeXml(geometry.ariaLabel)}</title><g aria-hidden="true">${track}${slices}${center}</g></svg>`;
}

function polarPoint(cx, cy, radius, degrees) {
  const angle = (degrees - 90) * Math.PI / 180;
  return { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) };
}

function ringArcPath(cx, cy, innerRadius, outerRadius, startAngle, endAngle) {
  const innerStart = polarPoint(cx, cy, innerRadius, startAngle);
  const outerStart = polarPoint(cx, cy, outerRadius, startAngle);
  const innerEnd = polarPoint(cx, cy, innerRadius, endAngle);
  const outerEnd = polarPoint(cx, cy, outerRadius, endAngle);
  const largeArc = endAngle - startAngle > 180 ? 1 : 0;
  return `M${round2(outerStart.x)} ${round2(outerStart.y)} A${outerRadius} ${outerRadius} 0 ${largeArc} 1 ${round2(outerEnd.x)} ${round2(outerEnd.y)} L${round2(innerEnd.x)} ${round2(innerEnd.y)} A${innerRadius} ${innerRadius} 0 ${largeArc} 0 ${round2(innerStart.x)} ${round2(innerStart.y)} Z`;
}

export function macroTargetGeometry(items = [], opts = {}) {
  const size = Number(opts.size) || 292;
  const outerRadius = Number(opts.outerRadius) || 132;
  const innerRadius = Number(opts.innerRadius) || 56;
  const ringWidth = Number(opts.ringWidth) || 13;
  const gap = Number(opts.gap) || 2.5;
  const center = size / 2;
  const clean = (Array.isArray(items) ? items : []).slice(0, 4).map((item, index) => {
    const actual = Math.max(0, toNumber(item?.actual, item?.value));
    const target = Math.max(0, toNumber(item?.target));
    return {
      key: String(first(item?.key, index)),
      label: String(first(item?.label, item?.key, `Wert ${index + 1}`)),
      short: String(first(item?.short, item?.label, item?.key, `W ${index + 1}`)),
      tone: Number.isInteger(item?.tone) ? item.tone : index,
      actual,
      target,
      ratio: target > 0 ? actual / target : 0,
      percent: target > 0 ? actual / target * 100 : 0,
    };
  });
  const sector = 360 / Math.max(1, clean.length);
  const targetTrackEnd = outerRadius - ringWidth - 6;
  const sectors = clean.map((item, index) => {
    const startAngle = index * sector + gap / 2;
    const endAngle = (index + 1) * sector - gap / 2;
    const fillRatio = clamp(item.ratio, 0, 1);
    const fillRadius = innerRadius + (targetTrackEnd - innerRadius) * fillRatio;
    return {
      ...item,
      startAngle,
      endAngle,
      targetPath: ringArcPath(center, center, outerRadius - ringWidth, outerRadius, startAngle, endAngle),
      trackPath: ringArcPath(center, center, innerRadius, targetTrackEnd, startAngle, endAngle),
      fillPath: fillRatio > 0 ? ringArcPath(center, center, innerRadius, fillRadius, startAngle, endAngle) : '',
      overflow: item.ratio > 1.001,
    };
  });
  return {
    size, center, outerRadius, innerRadius, ringWidth, targetTrackEnd, sectors,
    centerValue: opts.centerValue ?? '', centerLabel: opts.centerLabel ?? '', centerSubtext: opts.centerSubtext ?? '',
    hasActual: clean.some((item) => item.actual > 0),
    ariaLabel: opts.label
      ? `${opts.label}: ${clean.map((item) => `${item.label} ${formatNumber(item.actual)} von ${formatNumber(item.target)}`).join(', ')}`
      : 'Ziel und Verbrauch',
  };
}

export function buildMacroTargetChart(items = [], opts = {}) {
  const geometry = macroTargetGeometry(items, opts);
  const id = opts.id ?? nextId('nv-target-pie');
  const titleId = `${id}-title`;
  const sectors = geometry.sectors.map((sector) => (
    `<path class="nv-target-track nv-tone-${escapeXml(sector.tone)}" d="${sector.trackPath}"></path>`
    + `<path class="nv-target-outer nv-tone-${escapeXml(sector.tone)}" d="${sector.targetPath}"></path>`
    + (sector.fillPath ? `<path class="nv-target-fill nv-tone-${escapeXml(sector.tone)}${sector.overflow ? ' nv-over' : ''}" d="${sector.fillPath}"></path>` : '')
  )).join('');
  const center = geometry.centerValue
    ? `<text class="nv-target-center-value" x="${geometry.center}" y="${geometry.center - 2}" text-anchor="middle">${escapeXml(geometry.centerValue)}</text>`
      + `<text class="nv-target-center-label" x="${geometry.center}" y="${geometry.center + 17}" text-anchor="middle">${escapeXml(geometry.centerLabel)}</text>`
      + (geometry.centerSubtext ? `<text class="nv-target-center-sub" x="${geometry.center}" y="${geometry.center + 34}" text-anchor="middle">${escapeXml(geometry.centerSubtext)}</text>` : '')
    : '';
  return `<svg xmlns="${SVG_NS}" viewBox="0 0 ${geometry.size} ${geometry.size}" role="img" aria-labelledby="${escapeXml(titleId)}" class="nv-target-pie">`
    + `<title id="${escapeXml(titleId)}">${escapeXml(geometry.ariaLabel)}</title><g aria-hidden="true">${sectors}${center}</g></svg>`;
}

// ---------- DOM ----------
function element(doc, tag, attrs = {}, ...children) {
  const node = doc.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = String(value);
    else if (key === 'style' && isObject(value)) Object.assign(node.style, value);
    else if (key === 'dataset' && isObject(value)) Object.assign(node.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  appendChildren(doc, node, children);
  return node;
}

// Karte mit dem lokalen Element-Helfer bauen: ein Baustein, eine Stelle fürs Aussehen.
function karte(doc, options) {
  return karteBauen((tag, attrs, ...kinder) => element(doc, tag, attrs, ...kinder), options);
}

function appendChildren(doc, node, children) {
  for (const child of children.flat(Infinity)) {
    if (child === undefined || child === null || child === false) continue;
    if (typeof child === 'object' && child.nodeType) node.append(child);
    else node.append(doc.createTextNode(String(child)));
  }
}

function svgElement(doc, tag, attrs = {}) {
  const node = doc.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value !== undefined && value !== null) node.setAttribute(key, String(value));
  }
  return node;
}

// Klick irgendwo daneben schließt den Tooltip. Einmal pro Dokument registriert,
// damit die Liste der Zuhörer beim Neuzeichnen der Diagramme nicht wächst.
let tooltipAussenHaken = false;
function tooltipAussenSchliessen(doc) {
  if (tooltipAussenHaken) return;
  tooltipAussenHaken = true;
  doc.addEventListener('pointerdown', (event) => {
    const tipps = [...doc.querySelectorAll('.nv-tooltip')].filter((tip) => !tip.hidden);
    if (!tipps.length) return;
    if (event.target?.closest?.('.nv-chart, .nv-tooltip')) return;
    tipps.forEach((tip) => { tip.hidden = true; });
    doc.querySelectorAll('.nv-chart .ist-aktiv').forEach((el) => el.classList.remove('ist-aktiv'));
  }, true);
}

function haengeTooltip(doc, svg, daten, inhaltFuer) {
  if (!svg || !daten.length) return;
  tooltipAussenSchliessen(doc);
  // Der Chart wird gebaut, bevor er im DOM hängt. Deshalb wird die Ablage erst
  // beim Zeigen bestimmt: in einem Dialog gehört der Tooltip in den Dialog,
  // sonst liegt er hinter dem Top-Layer. Außerhalb bleibt er am body.
  let tip = null;
  let rahmen = null;
  const holeTip = () => {
    rahmen = svg.isConnected && typeof svg.closest === 'function' ? (svg.closest('dialog') ?? null) : null;
    const ebene = rahmen ?? doc.body;
    if (!tip) {
      tip = doc.createElement('div');
      tip.className = 'nv-tooltip';
      tip.hidden = true;
    }
    if (tip.parentElement !== ebene) ebene.append(tip);
    tip.classList.toggle('ist-im-dialog', Boolean(rahmen));
    return tip;
  };
  const balken = [...svg.querySelectorAll('.nv-daten-bar')];
  // Treffer über die tatsächlichen Bildschirm-Rechtecke der Balken: kein Versatz durch SVG-Skalierung.
  const indexAusEvent = (event) => {
    if (!balken.length) return -1;
    const x = event.clientX;
    const y = event.clientY;
    const kasten = balken.map((kachel) => kachel.getBoundingClientRect());
    const direkt = kasten.findIndex((r) =>
      x >= r.left - 6 && x <= r.right + 6 && y >= r.top - 16 && y <= r.bottom + 26);
    if (direkt >= 0) return direkt;
    const rahmen = svg.getBoundingClientRect();
    if (x < rahmen.left - 4 || x > rahmen.right + 4) return -1;
    if (y < rahmen.top - 10 || y > rahmen.bottom + 24) return -1;
    let bester = -1;
    let abstand = Infinity;
    kasten.forEach((r, i) => {
      const d = Math.abs(x - (r.left + r.width / 2));
      if (d < abstand) { abstand = d; bester = i; }
    });
    return bester;
  };
  // Tooltip sitzt mittig über dem angetippten Balken, nicht am Finger.
  const setzePosition = (index) => {
    const kachel = balken[index];
    if (!kachel || !tip || tip.hidden) return;
    const kasten = kachel.getBoundingClientRect();
    const breite = tip.offsetWidth || 186;
    const hoehe = tip.offsetHeight || 60;
    const bezug = rahmen
      ? rahmen.getBoundingClientRect()
      : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
    let links = kasten.left + kasten.width / 2 - breite / 2 - bezug.left;
    links = Math.max(8, Math.min(links, bezug.width - breite - 8));
    let oben = kasten.top - hoehe - 8 - bezug.top;
    if (oben < 8) oben = kasten.bottom + 8 - bezug.top;
    oben = Math.max(8, Math.min(oben, bezug.height - hoehe - 8));
    tip.style.left = `${links}px`;
    tip.style.top = `${oben}px`;
  };
  const markiere = (index) => {
    balken.forEach((el, i) => el.classList.toggle('ist-aktiv', i === index));
  };
  const verberge = () => {
    if (tip) tip.hidden = true;
    markiere(-1);
  };
  let aktiverIndex = -1;
  let versteckTimer = 0;
  const spaeterVerbergen = (ms = 5000) => {
    clearTimeout(versteckTimer);
    versteckTimer = setTimeout(() => { verberge(); aktiverIndex = -1; }, ms);
  };
  const zeigeIndex = (index) => {
    const punkt = daten[index];
    if (!punkt) return;
    if (aktiverIndex !== index || !tip || tip.hidden) {
      holeTip();
      // Auf einer Seite darf immer nur ein Tooltip offen sein: fremde schliessen.
      doc.querySelectorAll('.nv-tooltip').forEach((el) => { if (el !== tip) el.hidden = true; });
      doc.querySelectorAll('.nv-daten-bar.ist-aktiv').forEach((el) => { if (!balken.includes(el)) el.classList.remove('ist-aktiv'); });
      tip.innerHTML = inhaltFuer(punkt, index);
      tip.hidden = false;
      markiere(index);
      aktiverIndex = index;
    }
    setzePosition(index);
  };
  balken.forEach((kachel, index) => {
    kachel.addEventListener('pointerenter', () => zeigeIndex(index));
  });
  svg.addEventListener('pointermove', (event) => {
    if (event.pointerType && event.pointerType !== 'mouse') return; // Finger nicht als Hover werten
    const index = indexAusEvent(event);
    if (index >= 0) zeigeIndex(index);
  });
  svg.addEventListener('pointerleave', (event) => {
    // Beim Finger kommt pointerleave direkt nach dem Loslassen – dann bleibt der Tooltip stehen.
    if (event.pointerType && event.pointerType !== 'mouse') return;
    clearTimeout(versteckTimer);
    verberge();
    aktiverIndex = -1;
  });
  let letzterTipp = 0;
  const antippen = (event) => {
    // pointerdown + click gehören zusammen: innerhalb von 400 ms nur einmal auswerten.
    const jetzt = Date.now();
    if (event.type === 'click' && jetzt - letzterTipp < 400) return;
    letzterTipp = jetzt;
    const index = indexAusEvent(event);
    if (index < 0) return;
    zeigeIndex(index);
    spaeterVerbergen(5000);
  };
  svg.addEventListener('pointerdown', antippen);
  svg.addEventListener('click', antippen);
}

export function chartNode(doc, geometry, {
  id = nextId('nv-chart'), className = 'nv-chart',
  wertText = (bar) => formatKcal(bar.value), mitMakros = false,
} = {}) {
  const titleId = `${id}-title`;
  const svg = svgElement(doc, 'svg', {
    viewBox: `0 0 ${geometry.width} ${geometry.height}`,
    role: 'img',
    'aria-labelledby': titleId,
    class: className,
  });
  const title = svgElement(doc, 'title', { id: titleId });
  title.textContent = geometry.ariaLabel;
  svg.append(title);
  const group = svgElement(doc, 'g', { 'aria-hidden': 'true' });
  if (geometry.empty) {
    const empty = svgElement(doc, 'text', {
      class: 'nv-chart-empty', x: geometry.width / 2, y: geometry.height / 2, 'text-anchor': 'middle',
    });
    empty.textContent = LEER_TEXT;
    group.append(empty);
  } else {
    for (const line of geometry.grid) {
      group.append(svgElement(doc, 'line', {
        class: line.fein ? 'nv-grid nv-grid-fein' : 'nv-grid',
        x1: geometry.padding.left, y1: line.y,
        x2: geometry.width - geometry.padding.right, y2: line.y,
      }));
      const label = svgElement(doc, 'text', {
        class: 'nv-axis', x: geometry.padding.left - 8, y: line.y + 4, 'text-anchor': 'end',
      });
      label.textContent = line.label;
      group.append(label);
    }
    if (geometry.targetLine) {
      group.append(svgElement(doc, 'line', {
        class: 'nv-target', x1: geometry.padding.left, y1: geometry.targetLine.y,
        x2: geometry.width - geometry.padding.right, y2: geometry.targetLine.y, 'stroke-dasharray': '6 5',
      }));
    }
    geometry.xLabels.forEach((label, index) => {
      const letzteStelle = geometry.xLabels.length - 1;
      const anker = geometry.xLabels.length === 1 ? 'middle' : index === 0 ? 'start' : index === letzteStelle ? 'end' : 'middle';
      const text = svgElement(doc, 'text', {
        class: 'nv-axis', x: label.x, y: geometry.height - 8, 'text-anchor': anker,
      });
      text.textContent = label.text;
      group.append(text);
    });
    const balkenKnoten = geometry.bars.map((bar) => {
      const knoten = svgElement(doc, 'rect', {
        class: bar.klasse ?? 'nv-daten-bar',
        x: bar.x, y: bar.y, width: bar.width, height: bar.height, rx: 1.5,
      });
      group.append(knoten);
      return knoten;
    });
    if (geometry.trendPath) group.append(svgElement(doc, 'path', { class: 'nv-trend', d: geometry.trendPath }));
    const zielLabel = zielLabelGeometrie(geometry);
    if (zielLabel) {
      group.append(svgElement(doc, 'rect', {
        class: 'nv-target-chip', x: zielLabel.chipX, y: zielLabel.chipY,
        width: zielLabel.chipBreite, height: zielLabel.chipHoehe, rx: 7.5,
      }));
      const text = svgElement(doc, 'text', {
        class: 'nv-target-label', x: zielLabel.rechts, y: zielLabel.textY, 'text-anchor': 'end',
      });
      text.textContent = zielLabel.text;
      group.append(text);
    }
    for (const bar of geometry.bars) {
      group.append(svgElement(doc, 'rect', {
        class: 'nv-hit', x: bar.hitX, y: geometry.padding.top,
        width: bar.hitWidth, height: geometry.plot.height,
      }));
    }
  }
  svg.append(group);
  if (geometry.bars.length) {
    const ziel = geometry.targetLine?.value ?? 0;
    haengeTooltip(doc, svg, geometry.bars, (bar) => {
      const teile = [];
      if (bar.date) teile.push(`<div class="nv-tooltip-datum">${escapeXml(formatDate(bar.date))}</div>`);
      teile.push(`<div class="nv-tooltip-wert">${escapeXml(wertText(bar))}</div>`);
      if (mitMakros) {
        teile.push(`<div class="nv-tooltip-makros">Eiweiß ${escapeXml(formatNumber(bar.protein))} g · KH ${escapeXml(formatNumber(bar.carbs))} g · Fett ${escapeXml(formatNumber(bar.fat))} g</div>`);
      }
      if (ziel > 0) {
        const abweichung = Math.round(bar.value - ziel);
        teile.push(`<div class="nv-tooltip-meta">${abweichung > 0
          ? `+${formatNumber(abweichung)} über Ziel`
          : abweichung < 0 ? `−${formatNumber(Math.abs(abweichung))} unter Ziel` : 'genau am Ziel'}</div>`);
      }
      return teile.join('');
    });
  }
  return svg;
}

function barsNode(doc, geometry, { id = nextId('nv-bars'), className = 'nv-bars' } = {}) {
  const titleId = `${id}-title`;
  const svg = svgElement(doc, 'svg', {
    viewBox: `0 0 ${geometry.width} ${geometry.height}`,
    role: 'img',
    'aria-labelledby': titleId,
    class: className,
  });
  const title = svgElement(doc, 'title', { id: titleId });
  title.textContent = geometry.ariaLabel;
  svg.append(title);
  const group = svgElement(doc, 'g', { 'aria-hidden': 'true' });
  if (geometry.empty) {
    const empty = svgElement(doc, 'text', {
      class: 'nv-chart-empty', x: geometry.width / 2, y: geometry.height / 2 + 4, 'text-anchor': 'middle',
    });
    empty.textContent = LEER_TEXT;
    group.append(empty);
  } else {
    for (const bar of geometry.bars) {
      group.append(svgElement(doc, 'rect', {
        class: 'nv-bar', x: bar.x, y: bar.y, width: bar.width, height: bar.height, rx: 1,
      }));
    }
  }
  svg.append(group);
  return svg;
}

function donutNode(doc, geometry, { id = nextId('nv-donut'), className = 'nv-donut' } = {}) {
  const titleId = `${id}-title`;
  const svg = svgElement(doc, 'svg', {
    viewBox: `0 0 ${geometry.size} ${geometry.size}`,
    role: 'img',
    'aria-labelledby': titleId,
    class: className,
  });
  const title = svgElement(doc, 'title', { id: titleId });
  title.textContent = geometry.ariaLabel;
  svg.append(title);
  const group = svgElement(doc, 'g', { 'aria-hidden': 'true' });
  group.append(svgElement(doc, 'circle', {
    class: 'nv-donut-track', cx: geometry.center, cy: geometry.center, r: geometry.radius,
    fill: 'none', 'stroke-width': geometry.strokeWidth,
  }));
  if (geometry.empty) {
    const empty = svgElement(doc, 'text', {
      class: 'nv-chart-empty', x: geometry.center, y: geometry.center + 4, 'text-anchor': 'middle',
    });
    empty.textContent = LEER_TEXT;
    group.append(empty);
  } else {
    for (const slice of geometry.slices) {
      group.append(svgElement(doc, 'circle', {
        class: `nv-donut-seg nv-tone-${slice.tone}`,
        cx: geometry.center, cy: geometry.center, r: geometry.radius,
        fill: 'none', 'stroke-width': geometry.strokeWidth, pathLength: 100,
        'stroke-dasharray': slice.dashArray, 'stroke-dashoffset': slice.dashOffset,
        transform: `rotate(-90 ${geometry.center} ${geometry.center})`,
      }));
    }
    if (geometry.centerValue) {
      const value = svgElement(doc, 'text', {
        class: 'nv-donut-value', x: geometry.center, y: geometry.center - 2, 'text-anchor': 'middle',
      });
      value.textContent = geometry.centerValue;
      group.append(value);
    }
    if (geometry.centerLabel) {
      const label = svgElement(doc, 'text', {
        class: 'nv-donut-label', x: geometry.center, y: geometry.center + 17, 'text-anchor': 'middle',
      });
      label.textContent = geometry.centerLabel;
      group.append(label);
    }
  }
  svg.append(group);
  return svg;
}

function macroTargetNode(doc, geometry, { id = nextId('nv-target-pie'), className = 'nv-target-pie' } = {}) {
  const titleId = `${id}-title`;
  const svg = svgElement(doc, 'svg', {
    viewBox: `0 0 ${geometry.size} ${geometry.size}`,
    role: 'img',
    'aria-labelledby': titleId,
    class: className,
  });
  const title = svgElement(doc, 'title', { id: titleId });
  title.textContent = geometry.ariaLabel;
  svg.append(title);
  const group = svgElement(doc, 'g', { 'aria-hidden': 'true' });
  for (const sector of geometry.sectors) {
    group.append(svgElement(doc, 'path', { class: `nv-target-track nv-tone-${sector.tone}`, d: sector.trackPath }));
    group.append(svgElement(doc, 'path', { class: `nv-target-outer nv-tone-${sector.tone}`, d: sector.targetPath }));
    if (sector.fillPath) group.append(svgElement(doc, 'path', {
      class: `nv-target-fill nv-tone-${sector.tone}${sector.overflow ? ' nv-over' : ''}`,
      d: sector.fillPath,
    }));
  }
  if (geometry.centerValue) {
    const value = svgElement(doc, 'text', {
      class: 'nv-target-center-value', x: geometry.center, y: geometry.center - 2, 'text-anchor': 'middle',
    });
    value.textContent = geometry.centerValue;
    group.append(value);
    const label = svgElement(doc, 'text', {
      class: 'nv-target-center-label', x: geometry.center, y: geometry.center + 17, 'text-anchor': 'middle',
    });
    label.textContent = geometry.centerLabel;
    group.append(label);
    if (geometry.centerSubtext) {
      const sub = svgElement(doc, 'text', {
        class: 'nv-target-center-sub', x: geometry.center, y: geometry.center + 34, 'text-anchor': 'middle',
      });
      sub.textContent = geometry.centerSubtext;
      group.append(sub);
    }
  }
  svg.append(group);
  return svg;
}

function sugarLine(doc, actual, target) {
  const safeActual = Math.max(0, Number(actual) || 0);
  const safeTarget = Math.max(0, Number(target) || 0);
  const ratio = safeTarget > 0 ? safeActual / safeTarget : 0;
  const width = clamp(ratio, 0, 1) * 100;
  return element(doc, 'div', { class: `nv-sugar-meter${ratio > 1 ? ' nv-over' : ''}` },
    element(doc, 'div', { class: 'nv-sugar-head' },
      element(doc, 'span', {}, 'Zucker'),
      element(doc, 'strong', {}, safeTarget > 0 ? `${formatGrams(safeActual)} / ${formatGrams(safeTarget)}` : formatGrams(safeActual))),
    element(doc, 'div', {
      class: 'nv-sugar-track', role: 'progressbar', 'aria-label': `Zucker: ${formatGrams(safeActual)} von ${formatGrams(safeTarget)}`,
      'aria-valuemin': 0, 'aria-valuemax': Math.round(safeTarget), 'aria-valuenow': Math.round(safeActual),
    }, element(doc, 'span', { class: 'nv-sugar-fill', style: { width: `${width.toFixed(1)}%` } })),
    safeTarget > 0 ? element(doc, 'span', { class: 'nv-meta' }, `${formatPercent(ratio)} des Zuckerbudgets`) : element(doc, 'span', { class: 'nv-meta' }, 'Kein Zuckerbudget hinterlegt'));
}

const RING_MAKROS = [
  ['protein', 'Eiweiß', '#7aa8ff'],
  ['fiber', 'Ballaststoffe', '#8fd694'],
  ['fat', 'Fett', '#ffb27a'],
  ['carbs', 'Kohlenhydrate', '#ffd166'],
  ['salt', 'Salz', '#ff92a8'],
];

function ringVerlauf(segmente) {
  const gesamt = segmente.reduce((summe, s) => summe + s.ziel, 0) || 1;
  const stops = [];
  let pos = 0;
  for (const segment of segmente) {
    const breite = segment.ziel / gesamt * 100;
    const start = pos;
    const ende = pos + breite;
    pos = ende;
    const fuell = segment.ziel > 0 ? Math.max(0, Math.min(1, segment.ist / segment.ziel)) : 0;
    const fuellEnde = start + breite * fuell;
    const luecke = Math.min(.8, breite * .25);
    if (fuell > 0) stops.push(`${segment.farbe} ${start}% ${fuellEnde}%`);
    stops.push(`${segment.farbe}22 ${fuellEnde}% ${ende - luecke}%`);
    stops.push(`transparent ${ende - luecke}% ${ende}%`);
  }
  return `conic-gradient(from 0deg, ${stops.join(', ')})`;
}

function makroSpur(doc, werte, farbe, ziel = 0) {
  const v = (werte || []).map(Number).filter((n) => Number.isFinite(n) && n > 0);
  if (v.length < 2) return null;
  const breite = 240, hoehe = 44, rand = 3;
  const zielWert = Number(ziel) > 0 ? Number(ziel) : 0;
  const min = Math.min(...v, zielWert || Math.min(...v));
  const max = Math.max(...v, zielWert || Math.max(...v));
  const spanne = (max - min) || 1;
  const yVon = (n) => hoehe - rand - ((n - min) / spanne) * (hoehe - rand * 2);
  // Werte leicht glätten, damit keine Zacken entstehen
  const glatt = v.map((n, i) => {
    if (i === 0 || i === v.length - 1) return n;
    return (v[i - 1] + n * 2 + v[i + 1]) / 4;
  });
  const punkte = glatt.map((n, i) => [(i / (v.length - 1)) * breite, yVon(n)]);
  const catmull = (p0, p1, p2, p3, t) => 0.5 * (
    (2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
      + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  let pfad = `M ${punkte[0][0].toFixed(1)} ${punkte[0][1].toFixed(1)}`;
  for (let i = 0; i < punkte.length - 1; i += 1) {
    const p0 = punkte[i - 1] || punkte[i];
    const p1 = punkte[i];
    const p2 = punkte[i + 1];
    const p3 = punkte[i + 2] || p2;
    let seg = '';
    for (const t of [1 / 3, 2 / 3, 1]) {
      const x = catmull(p0[0], p1[0], p2[0], p3[0], t);
      const y = catmull(p0[1], p1[1], p2[1], p3[1], t);
      seg += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    pfad += seg;
  }
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${breite} ${hoehe}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'nv-macro-spur');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.color = farbe;

  if (zielWert > 0) {
    const yZiel = yVon(zielWert).toFixed(1);
    const flaeche = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
    flaeche.setAttribute('d', `${pfad} L ${punkte[punkte.length - 1][0].toFixed(1)} ${yZiel} L ${punkte[0][0].toFixed(1)} ${yZiel} Z`);
    flaeche.setAttribute('fill', 'currentColor');
    flaeche.setAttribute('opacity', '0.10');
    flaeche.setAttribute('stroke', 'none');
    svg.append(flaeche);

    const linieZiel = doc.createElementNS('http://www.w3.org/2000/svg', 'line');
    linieZiel.setAttribute('x1', '0');
    linieZiel.setAttribute('x2', String(breite));
    linieZiel.setAttribute('y1', yZiel);
    linieZiel.setAttribute('y2', yZiel);
    linieZiel.setAttribute('stroke', 'currentColor');
    linieZiel.setAttribute('stroke-width', '1');
    linieZiel.setAttribute('stroke-dasharray', '3 4');
    linieZiel.setAttribute('opacity', '0.45');
    svg.append(linieZiel);
  }

  const linie = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
  linie.setAttribute('d', pfad);
  linie.setAttribute('fill', 'none');
  linie.setAttribute('stroke', 'currentColor');
  linie.setAttribute('stroke-width', '1.6');
  linie.setAttribute('stroke-linecap', 'round');
  linie.setAttribute('stroke-linejoin', 'round');
  svg.append(linie);
  return svg;
}

function macroTargetCard(doc, model) {
  const werte = { protein: model.aggregate.avg_protein, fiber: model.aggregate.avg_fiber, fat: model.aggregate.avg_fat,
    carbs: model.aggregate.avg_carbs, sugar: model.aggregate.avg_sugar };
  const segmente = RING_MAKROS
    .map(([key, label, farbe]) => ({
      key, label, farbe,
      ziel: Number(model.targets[key]) || 0,
      ist: Number(werte[key]) || 0,
    }))
    .filter((segment) => segment.ziel > 0);
  const hatZiel = model.targetKcal > 0;
  const anteil = hatZiel ? Math.max(0, Math.min(100, model.aggregate.avg_kcal / model.targetKcal * 100)) : 0;

  const wasserTage = model.extras?.wasser?.days ?? [];
  const wasserZiel = Number(model.extras?.wasser?.target_ml) || 2000;
  const wasserMl = wasserTage.length
    ? wasserTage.reduce((summe, tag) => summe + (Number(tag.ml) || 0), 0) / wasserTage.length
    : 0;
  const wasserProzent = Math.max(0, Math.min(100, wasserMl / wasserZiel * 100));
  const liter = (ml, stellen = 2) => `${(ml / 1000).toFixed(stellen).replace('.', ',')} l`;

  const blasen = element(doc, 'span', { class: 'heute-wasser-blasen', 'aria-hidden': 'true' });
  for (let i = 0; i < 10; i += 1) {
    const klein = i < 6;
    const blase = element(doc, 'span', { class: `heute-wasser-blase ${klein ? 'ist-klein' : 'ist-gross'}` });
    const groesse = klein ? 4 + Math.random() * 1.5 : 8 + Math.random() * 3;
    blase.style.left = `${(8 + Math.random() * 84).toFixed(1)}%`;
    blase.style.width = `${groesse.toFixed(1)}px`;
    blase.style.height = `${groesse.toFixed(1)}px`;
    const dauer = (klein ? 7 : 11) + Math.random() * 6;
    const versatz = Math.random() * dauer;
    blase.style.setProperty('--blase-y', `${(42 + Math.random() * (klein ? 44 : 36)).toFixed(0)}%`);
    blase.style.animationDuration = `${dauer.toFixed(1)}s`;
    blase.style.animationDelay = `-${versatz.toFixed(1)}s`;
    const strecke = doc.defaultView?.matchMedia?.('(max-width: 760px)').matches ? 190 : 290;
    blase.animate?.(
      [{ transform: 'translateY(0) scale(.85)', opacity: 0 },
       { opacity: 1, offset: .12 },
       { transform: `translateY(-${strecke}px) scale(1.06)`, opacity: 0 }],
      { duration: dauer * 1000, delay: -versatz * 1000, iterations: Infinity, easing: 'linear' });
    blasen.append(blase);
  }
  const wasser = element(doc, 'div', { class: 'heute-wasser-regler' },
    blasen,
    element(doc, 'span', { class: 'heute-wasser-label' }, 'Wasser'),
    element(doc, 'strong', { class: 'heute-wasser-wert' }, liter(wasserMl)),
    element(doc, 'span', { class: 'heute-wasser-ziel' }, `von ${liter(wasserZiel, 1)}`));
  wasser.style.setProperty('--wasser', `${wasserProzent.toFixed(1)}%`);
  const mitte = element(doc, 'div', { class: 'heute-ring-mitte' }, wasser);

  const ring = element(doc, 'div', { class: 'heute-ring' }, mitte);
  // Wie auf Heute: der Aussenring zeigt nur den Kalorienverlauf, die Makrowerte
  // stehen als eigene Zeilen darunter.
  ring.style.setProperty('--heute-fortschritt', `${anteil}%`);

  const salzZiel = Number(model.raw?.targets?.salt ?? model.targets.salt ?? 6) || 0;
  const restText = (rest, ziel, format) => {
    if (!ziel) return '';
    if (rest <= 0) return 'Ziel erreicht';
    return `noch ${format(rest)} übrig`;
  };
  const zeile = (label, wert, ziel, key, zusatz = '') => {
    const format = key === 'salt' ? value => `${saltNumber.format(value)} g` : formatGrams;
    const farbe = RING_MAKROS.find((eintrag) => eintrag[0] === key)?.[2] ?? 'currentColor';
    const reihe = (model.days || []).map((tag) => (tag.has_data ? Number(tag[key]) : 0));
    const spur = makroSpur(doc, reihe, farbe, ziel);
    return element(doc, 'div', { class: 'nv-macro', 'data-macro': key },
      element(doc, 'div', { class: 'nv-macro-head' },
        element(doc, 'span', {}, label),
        element(doc, 'span', { class: 'nv-macro-werte' },
          element(doc, 'strong', {}, ziel > 0 ? `Ø ${format(wert)} / ${format(ziel)}` : `Ø ${format(wert)}`),
          zusatz ? element(doc, 'span', { class: 'nv-macro-zusatz' }, zusatz) : null)),
      spur);
  };
  const wasserBalken = (() => {
    const rest = wasserZiel - wasserMl;
    const literRest = (ml) => `${(ml / 1000).toFixed(2).replace('.', ',')} l`;
    return element(doc, 'div', { class: 'nv-macro', 'data-macro': 'water' },
      element(doc, 'div', { class: 'nv-macro-head' },
        element(doc, 'span', {}, 'Wasser'),
        element(doc, 'strong', {}, `${liter(wasserMl)} / ${liter(wasserZiel, 1)}`)),
      makroSpur(doc, wasserTage.map((tag) => Number(tag.ml) || 0), '#4fd1e0', wasserZiel));
  })();

  return karte(doc, {
    groesse: 'flaeche',
    klasse: 'heute-bilanz',
    direkt: true,
    inhalt: [
    element(doc, 'section', { class: 'kospa-karte kospa-karte--flaeche nv-card nv-budget', 'aria-label': 'Statistik-Bilanz' },
      element(doc, 'div', { class: 'heute-ring-buehne' }, ring)),
    element(doc, 'section', { class: 'kospa-karte kospa-karte--flaeche nv-card heute-makros' },
      element(doc, 'div', { class: 'nv-macros' },
        zeile('Eiweiß', model.aggregate.avg_protein, model.targets.protein, 'protein'),
        zeile('Ballaststoffe', model.aggregate.avg_fiber, model.targets.fiber, 'fiber'),
        zeile('Fett', model.aggregate.avg_fat, model.targets.fat, 'fat'),
        zeile('Kohlenhydrate', model.aggregate.avg_carbs, model.targets.carbs, 'carbs',
          Number(model.aggregate.avg_sugar) > 0 ? `davon Zucker ${formatGrams(model.aggregate.avg_sugar)}` : ''),
        zeile('Salz', Number(model.aggregate.avg_salt) || 0, salzZiel, 'salt'),
        wasserBalken)),
    ],
  });
}

function donutCard(doc, { title, subtitle, items, centerValue, centerLabel, legendValue }) {
  const total = sum(items.map((item) => toNumber(item.value)));
  const geometry = donutGeometry(items, { label: title, centerValue, centerLabel });
  const legend = element(doc, 'ul', { class: 'nv-donut-legend' }, ...items.map((item) => {
    const percent = total > 0 ? toNumber(item.value) / total : 0;
    return element(doc, 'li', { class: 'nv-donut-legend-row' },
      element(doc, 'span', { class: `nv-donut-marker nv-tone-${Number.isInteger(item.tone) ? item.tone : 0}`, 'aria-hidden': 'true' }),
      element(doc, 'span', { class: 'nv-donut-legend-label' }, item.label),
      element(doc, 'strong', {}, formatPercent(percent)),
      legendValue ? element(doc, 'span', { class: 'nv-donut-legend-value' }, legendValue(item)) : null);
  }));
  return element(doc, 'section', { class: 'kospa-karte kospa-karte--flaeche nv-card nv-donut-card' },
    element(doc, 'div', { class: 'nv-card-head' },
      element(doc, 'h3', {}, title),
      subtitle ? element(doc, 'span', { class: 'nv-meta' }, subtitle) : null),
    element(doc, 'div', { class: 'nv-donut-layout' }, donutNode(doc, geometry), legend));
}

function progressBar(doc, value, max, label, format = formatKcal, anteil = null) {
  const safeMax = Math.max(0, Number(max) || 0);
  const safeValue = Math.max(0, Number(value) || 0);
  const percent = safeMax > 0 ? clamp((safeValue / safeMax) * 100, 0, 100) : 0;
  const fill = element(doc, 'span', { class: 'nv-progress-fill', style: { width: `${percent.toFixed(1)}%` } });
  const teil = Number(anteil);
  const track = element(doc, 'div', {
    class: 'nv-progress',
    role: 'progressbar',
    'aria-label': label,
    'aria-valuemin': 0,
    'aria-valuemax': safeMax,
    'aria-valuenow': Math.min(safeValue, safeMax),
    'aria-valuetext': `${format(safeValue)} von ${format(safeMax)}`,
  }, fill);
  // Zucker: senkrechte Grenze auf dem Balken, an der Stelle des Zuckerwerts.
  if (safeMax > 0 && Number.isFinite(teil) && teil > 0) {
    const marke = clamp(teil / safeMax * 100, 0, 100);
    track.append(element(doc, 'span', {
      class: 'nv-progress-marke', style: { left: `${marke.toFixed(1)}%` },
      title: `davon Zucker ${formatGrams(teil)}`,
    }));
  }
  return track;
}

function statCard(doc, label, value, hint = '') {
  return element(doc, 'div', { class: 'nv-stat' },
    element(doc, 'span', { class: 'nv-stat-label' }, label),
    element(doc, 'strong', {}, value),
    hint ? element(doc, 'span', { class: 'nv-stat-hint' }, hint) : null);
}

const saltNumber = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });

function macroCard(doc, label, current, target, incomplete = false, key, anteil = null, anteilHinweis = '') {
  const hasTarget = target > 0;
  const hasValue = Number.isFinite(current);
  const over = hasTarget && hasValue && current > target;
  const format = key === 'salt' ? value => `${saltNumber.format(value)} g` : formatGrams;
  const actual = hasValue ? format(current) : '—';
  return element(doc, 'div', { class: 'nv-macro', 'data-macro': key },
    element(doc, 'div', { class: 'nv-macro-head' },
      element(doc, 'span', {}, label),
      element(doc, 'span', { class: 'nv-macro-werte' },
        element(doc, 'strong', {}, hasTarget ? `${actual} / ${format(target)}` : actual),
        anteilHinweis ? element(doc, 'span', { class: 'nv-macro-zusatz' }, anteilHinweis) : null)),
    hasTarget && hasValue ? progressBar(doc, current, target, `${label}: ${actual} von ${format(target)}`, format, anteil)
      : hasTarget ? element(doc, 'div', { class: 'nv-progress', 'aria-hidden': 'true' }) : null,
    element(doc, 'span', { class: `nv-meta${over ? ' nv-over' : ''}` },
      [!hasValue ? 'Keine Angabe' : incomplete ? 'Angaben unvollständig' : '', !hasTarget ? 'Kein Ziel' : over ? 'Über Ziel' : ''].filter(Boolean).join(' · ')));
}

function zutatenText(entry) {
  const roh = entry?.raw ?? entry ?? {};
  const zutaten = Array.isArray(roh.ingredients) ? roh.ingredients.filter(z => z && z.name) : [];
  if (!zutaten.length) {
    const vorbereitung = String(roh.preparation ?? '').trim();
    return /^(?:unbekannt|keine angabe|—)?$/i.test(vorbereitung) ? '' : vorbereitung;
  }
  const liste = zutaten.slice(0, 12).map(z => `${z.amount != null ? `${formatNumber(z.amount)} ${z.unit || 'g'} ` : ''}${z.name}`);
  return `Zutaten: ${liste.join(', ')}${zutaten.length > 12 ? ' …' : ''}`;
}

function entryRow(doc, entry, actions, timeline = false) {
  const stufe = String(entry.raw?.schwierigkeit ?? '').trim();
  const meta = (timeline ? [entry.portion] : [entry.portion, entry.time]).concat(stufe ? [stufe] : [])
    .filter(Boolean).join(' · ');
  const canDelete = typeof actions.canDelete === 'function' ? actions.canDelete(entry) : actions.canDelete;
  const canReplace = typeof actions.canReplace === 'function' ? actions.canReplace(entry) : actions.canReplace;
  // normalizeEntry reicht das Offline-Merkmal nicht durch — es steckt nur in raw und in der ID.
  const wartet = entry.offline === true || entry.raw?.offline === true || String(entry.id ?? '').startsWith('offline-');
  const beschreibung = zutatenText(entry);
  return element(doc, 'li', { class: 'nv-entry kospa-karte kospa-karte--zeile' },
    timeline ? element(doc, 'time', { class: 'heute-eintrag-uhr', datetime: entry.time || null }, entry.time || '—') : null,
    element(doc, actions.canEdit ? 'button' : 'div', actions.canEdit
      ? { class: 'nv-entry-main nv-entry-edit', type: 'button', onclick: () => actions.edit(entry),
          'aria-label': `Eintrag „${entry.title}“ bearbeiten` }
      : { class: 'nv-entry-main' },
      element(doc, 'span', { class: 'nv-entry-title' }, entry.title,
        entry.estimated ? element(doc, 'span', { class: 'nv-est', title: 'Geschätzter Wert' }, ' ≈') : null,
        // Noch nicht beim Server: ohne Marker sieht der Eintrag aus wie jeder andere.
        wartet ? element(doc, 'span', { class: 'nv-wartet', title: 'Wird übertragen, sobald wieder Netz da ist' }, ' wartet') : null),
      meta ? element(doc, 'span', { class: 'nv-meta' }, meta) : null),
    element(doc, 'span', { class: 'nv-entry-kcal' }, formatKcal(entry.kcal, { estimated: entry.estimated })),
    element(doc, 'span', { class: 'nv-entry-macros' },
      element(doc, 'span', { class: 'nv-mk kh' }, `${formatGrams(entry.carbs)} KH`), ' · ',
      element(doc, 'span', { class: 'nv-mk ew' }, `${formatGrams(entry.protein)} Eiweiß`), ' · ',
      element(doc, 'span', { class: 'nv-mk fett' }, `${formatGrams(entry.fat)} Fett`)),
    beschreibung ? element(doc, 'span', { class: 'nv-entry-beschreibung' }, beschreibung) : null,
    element(doc, 'span', { class: 'nv-entry-actions' },
      canReplace ? element(doc, 'button', {
        class: 'nv-icon-btn nv-icon-ersetzen', type: 'button', title: 'Ersetzen',
        'aria-label': `Eintrag „${entry.title}“ durch einen anderen Vorschlag ersetzen`,
        onclick: (event) => actions.replace(entry, event.currentTarget),
      }, element(doc, 'span', { class: 'nv-ersetzen-pfeil' }, '↻')) : null,
      canDelete ? element(doc, 'button', {
        class: 'nv-icon-btn', type: 'button', title: 'Löschen',
        'aria-label': `Eintrag „${entry.title}“ löschen`,
        onclick: () => actions.remove(entry),
      }, '✕') : null));
}

function todayBody(doc, model, ctx) {
  const { ids, actions, timeline } = ctx;
  const targetKcal = model.targets.kcal;
  const remaining = model.remaining.kcal;
  const overBudget = targetKcal > 0 && remaining < 0;
  const budgetBlock = element(doc, 'section', { class: 'kospa-karte kospa-karte--flaeche nv-card nv-budget', 'aria-labelledby': ids.budget },
    element(doc, 'div', { class: 'nv-card-head' },
      element(doc, 'h3', { id: ids.budget }, 'Tagesbilanz'),
      element(doc, 'span', { class: 'nv-meta' }, targetKcal > 0 ? `${formatPercent(model.totals.kcal / targetKcal)} des Budgets` : 'Kein Budget hinterlegt')),
    element(doc, 'div', { class: 'nv-budget-grid' },
      statCard(doc, 'Budget', targetKcal > 0 ? formatKcal(targetKcal) : '—', 'Tagesziel'),
      statCard(doc, 'Einnahmen', formatKcal(model.totals.kcal), 'gegessen'),
      statCard(doc, 'Rest', targetKcal > 0 ? formatKcal(remaining) : '—', overBudget ? 'über Budget' : targetKcal > 0 ? 'noch verfügbar' : '')), 
    targetKcal > 0 ? progressBar(doc, model.totals.kcal, targetKcal, `Kalorien: ${formatKcal(model.totals.kcal)} von ${formatKcal(targetKcal)}`) : null);

  const macroGrid = element(doc, 'section', { class: 'kospa-karte kospa-karte--flaeche nv-card', 'aria-labelledby': ids.macros },
    element(doc, 'div', { class: 'nv-card-head' }, element(doc, 'h3', { id: ids.macros }, 'Makros')),
    element(doc, 'div', { class: 'nv-macros' },
      macroCard(doc, 'Eiweiß', model.totals.protein, model.targets.protein, false, 'protein'),
      macroCard(doc, 'Ballaststoffe', model.totals.fiber, model.targets.fiber, model.entries.some(entry => entry.fiber === null), 'fiber'),
      macroCard(doc, 'Fett', model.totals.fat, model.targets.fat, false, 'fat'),
      macroCard(doc, 'Kohlenhydrate', model.totals.carbs, model.targets.carbs, false, 'carbs',
        timeline ? model.totals.sugar : null,
        timeline && Number.isFinite(model.totals.sugar) ? `davon Zucker ca. ${formatGrams(model.totals.sugar)}` : ''),
      timeline ? macroCard(doc, 'Salz', model.raw.totals?.salt ?? null, model.raw.targets?.salt,
        model.raw.salt_incomplete, 'salt') : null));

  if (timeline) {
    const sorted = [...model.entries].sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
    const list = element(doc, 'section', { class: 'heute-verlauf', 'aria-label': 'Tagebucheinträge nach Uhrzeit' },
      sorted.length ? element(doc, 'ul', { class: 'nv-entries' }, sorted.map(entry => entryRow(doc, entry, actions, true)))
        : element(doc, 'p', { class: 'nv-meta heute-leer' }, 'Keine Einträge an diesem Tag.'));
    return [budgetBlock, macroGrid, list];
  }

  const mealSections = model.groups.map((group) => {
    const sectionId = nextId('nv-meal');
    const kcal = sum(group.entries.map((entry) => entry.kcal));
    return element(doc, 'section', { class: 'kospa-karte kospa-karte--flaeche nv-meal', 'aria-labelledby': sectionId },
      element(doc, 'div', { class: 'nv-meal-head' },
        element(doc, 'div', { class: 'nv-meal-title' },
          element(doc, 'h3', { id: sectionId }, group.label),
          group.entries.length ? element(doc, 'span', { class: 'nv-meta' }, formatKcal(kcal)) : null),
        element(doc, 'div', { class: 'nv-meal-actions' },
          actions.canAdd ? element(doc, 'button', {
            class: 'nv-btn nv-btn-small', type: 'button',
            'aria-label': `Zu ${group.label} hinzufügen`,
            onclick: () => actions.add(group.key),
          }, 'Hinzufügen') : null,
          actions.canPortion ? element(doc, 'button', {
            class: 'nv-btn nv-btn-ghost nv-btn-small', type: 'button',
            'aria-label': `Portion für ${group.label} anpassen`,
            onclick: () => actions.portion(group.key),
          }, 'Portion') : null)),
      group.entries.length
        ? element(doc, 'ul', { class: 'nv-entries' }, ...group.entries.map((entry) => entryRow(doc, entry, actions)))
        : element(doc, 'p', { class: 'nv-empty nv-meal-empty' }, 'Noch nichts eingetragen.'));
  });

  return [budgetBlock, macroGrid, element(doc, 'div', { class: 'nv-meals' }, ...mealSections)];
}

async function ladeZusatz(request, from, to) {
  const hole = (pfad) => request(pfad).catch(() => null);
  const [gewicht, wasser, blutzucker, profil, schritte] = await Promise.all([
    hole(`/api/progress/weight?from=${encodeURIComponent(from)}&end=${encodeURIComponent(to)}`),
    hole(`/api/water?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
    hole(`/api/glucose?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
    hole('/api/profile'),
    hole(`/api/schritte?von=${encodeURIComponent(from)}&bis=${encodeURIComponent(to)}`),
  ]);
  return { gewicht, wasser, blutzucker, profil, schritte };
}

function laengsteSerie(days) {
  let best = 0;
  let lauf = 0;
  for (const day of days) {
    if (day.has_data) { lauf += 1; best = Math.max(best, lauf); } else { lauf = 0; }
  }
  return best;
}

function kpiKarte(doc, label, wert, hinweis) {
  return element(doc, 'div', { class: 'nv-kpi' },
    element(doc, 'span', { class: 'nv-kpi-label' }, label),
    element(doc, 'strong', { class: 'nv-kpi-wert' }, wert),
    hinweis ? element(doc, 'span', { class: 'nv-meta' }, hinweis) : null);
}

function statsUeberblick(doc, model) {
  const a = model.aggregate;
  const serie = laengsteSerie(model.days);
  return element(doc, 'section', { class: 'kospa-karte kospa-karte--flaeche nv-card' },
    element(doc, 'div', { class: 'nv-kpi-grid' },
      kpiKarte(doc, 'Ø Kalorien', formatKcal(a.avg_kcal), 'pro erfasstem Tag'),
      kpiKarte(doc, 'Erfasste Tage', formatNumber(model.daysWithData), `von ${formatNumber(model.days.length)}`),
      kpiKarte(doc, 'Zieltreffer', model.targetRate == null ? '—' : formatPercent(model.targetRate),
        model.targetDays ? `${formatNumber(model.targetHits)} von ${formatNumber(model.targetDays)}` : 'kein Ziel'),
      kpiKarte(doc, 'Längste Serie', `${formatNumber(serie)} Tage`, 'am Stück erfasst')));
}

function statsMakros(doc, model) {
  const a = model.aggregate;
  const t = model.targets;
  const balken = (label, wert, ziel, format = formatGrams) => {
    const anteil = ziel > 0 ? Math.min(100, wert / ziel * 100) : 0;
    const fuell = element(doc, 'span', { class: 'nv-progress-fill' });
    fuell.style.width = `${anteil.toFixed(1)}%`;
    return element(doc, 'div', { class: 'nv-macro' },
      element(doc, 'div', { class: 'nv-macro-head' }, element(doc, 'span', {}, label),
        element(doc, 'strong', {}, ziel > 0 ? `${format(wert)} / ${format(ziel)}` : format(wert))),
      element(doc, 'div', { class: 'nv-progress' }, fuell));
  };
  return element(doc, 'section', { class: 'kospa-karte kospa-karte--flaeche nv-card' },
    element(doc, 'div', { class: 'nv-card-head' }, element(doc, 'h3', {}, 'Ø Nährwerte pro Tag')),
    balken('Eiweiß', a.avg_protein, t.protein),
    balken('Kohlenhydrate', a.avg_carbs, t.carbs),
    balken('Fett', a.avg_fat, t.fat),
    balken('Ballaststoffe', a.avg_fiber, t.fiber),
    balken('Zucker', a.avg_sugar, t.sugar));
}

function statsWochentage(doc, model) {
  const namen = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  const summen = namen.map(() => ({ sum: 0, n: 0 }));
  for (const day of model.days) {
    if (!day.has_data || !day.date) continue;
    const index = (new Date(`${day.date}T00:00:00Z`).getUTCDay() + 6) % 7;
    summen[index].sum += day.kcal;
    summen[index].n += 1;
  }
  if (summen.every((s) => s.n === 0)) return null;
  const werte = summen.map((s) => (s.n ? s.sum / s.n : 0));
  const max = Math.max(1, ...werte);
  const zeilen = namen.map((name, index) => element(doc, 'div', { class: 'nv-wtag' },
    element(doc, 'span', { class: 'nv-wtag-name' }, name),
    element(doc, 'div', { class: 'nv-progress' },
      (() => { const f = element(doc, 'span', { class: 'nv-progress-fill' }); f.style.width = `${(werte[index] / max * 100).toFixed(1)}%`; return f; })()),
    element(doc, 'span', { class: 'nv-meta' }, summen[index].n ? formatKcal(werte[index]) : '—')));
  return element(doc, 'section', { class: 'kospa-karte kospa-karte--flaeche nv-card' },
    element(doc, 'div', { class: 'nv-card-head' }, element(doc, 'h3', {}, 'Nach Wochentag'),
      element(doc, 'span', { class: 'nv-meta' }, 'Ø Kalorien')), ...zeilen);
}

function zielChip(doc, text, aktion = null) {
  if (!text) return null;
  if (typeof aktion !== 'function') return element(doc, 'span', { class: 'nv-ziel-chip' }, text);
  return element(doc, 'button', {
    type: 'button',
    class: 'nv-ziel-chip nv-ziel-chip--knopf',
    title: 'Ziel ändern',
    'aria-label': `${text} – Ziel ändern`,
    onclick: () => aktion(),
  }, text);
}

function zieleAus(model) {
  const roh = model.extras?.profil?.goals ?? model.extras?.ziele ?? {};
  const zahl = (wert, min, max, ersatz) => {
    const n = Number(wert);
    return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : ersatz;
  };
  const profilZiel = String(model.extras?.profil?.profile?.goal ?? '');
  const ausProfil = profilZiel === 'abnehmen' || profilZiel === 'langsam' ? 'abnehmen'
    : profilZiel === 'zunehmen' ? 'zunehmen'
      : profilZiel ? 'halten' : null;
  const richtung = ['abnehmen', 'halten', 'zunehmen'].includes(roh.weight_direction)
    ? roh.weight_direction : ausProfil;
  return {
    gewicht: Number(model.extras?.profil?.goals?.target_weight_kg ?? roh.target_weight_kg) || 0,
    schritte: zahl(roh.target_steps, 1000, 100000, 10000),
    blutzucker: zahl(roh.target_glucose, 50, 300, 120),
    richtung,
  };
}

function kopfRechts(doc, ...teile) {
  const inhalt = teile.filter(Boolean);
  return inhalt.length ? element(doc, 'span', { class: 'nv-card-head-rechts' }, ...inhalt) : null;
}

// Gewicht und Blutzucker laufen wie Kalorien und Schritte über alle Tage des
// Zeitraums. Sonst zeigt der 90-Tage-Blick bei diesen beiden nur die Tage mit
// Eintrag — und die Balken stehen viel zu breit.
function tagesRaster(model, werteProTag) {
  const tage = Array.isArray(model.days) ? model.days : [];
  if (!tage.length) {
    return [...werteProTag.entries()].map(([date, value]) => ({ date, value, has_data: true }));
  }
  return tage.map((tag) => {
    const date = String(tag.date ?? '');
    const hat = werteProTag.has(date);
    return { date, value: hat ? werteProTag.get(date) : null, has_data: hat };
  });
}

function statsGewicht(doc, model, aktionen = {}) {
  const zielBearbeiten = typeof aktionen.zielBearbeiten === 'function' ? aktionen.zielBearbeiten : null;
  const eintraege = model.extras?.gewicht?.entries ?? [];
  const punkte = eintraege
    .map((eintrag) => ({ date: String(eintrag.date || ''), value: Number(eintrag.weight_kg) }))
    .filter((punkt) => Number.isFinite(punkt.value));
  if (!punkte.length) {
    return element(doc, 'section', { class: 'kospa-karte kospa-karte--flaeche nv-card' },
      element(doc, 'div', { class: 'nv-card-head' }, element(doc, 'h3', {}, 'Gewicht'),
        element(doc, 'span', { class: 'nv-meta' }, 'noch keine Werte')),
      element(doc, 'p', { class: 'nv-meta' },
        'Noch kein Gewicht im gewählten Zeitraum. Sobald du dich wiegst, erscheint hier der Verlauf.'));
  }
  const erst = punkte[0].value;
  const letzt = punkte[punkte.length - 1].value;
  const delta = letzt - erst;
  const ziel = zieleAus(model).gewicht;
  const raster = tagesRaster(model, new Map(punkte.map((punkt) => [punkt.date, punkt.value])));
  const geometry = lineChartGeometry(raster, {
    label: 'Gewichtsverlauf', height: 220,
    target: ziel > 20 ? ziel : 0,
    targetLabel: ziel > 20 ? `Ziel ${formatNumber(ziel, 1)} kg` : '',
    axisFormat: (wert) => formatNumber(wert, 1),
    format: (wert) => `${formatNumber(wert, 1)} kg`,
  });
  const richtung = Math.abs(delta) < 0.05 ? 'unverändert' : `${delta < 0 ? '▼' : '▲'} ${formatNumber(Math.abs(delta), 1)} kg im Zeitraum`;
  const richtungswahl = zieleAus(model).richtung;
  const deltaGut = Math.abs(delta) < 0.05 || !richtungswahl ? null
    : richtungswahl === 'zunehmen' ? delta > 0 : richtungswahl === 'abnehmen' ? delta < 0 : null;
  const deltaKlasse = deltaGut === null ? '' : deltaGut ? ' ist-gut' : ' ist-schlecht';
  return element(doc, 'section', { class: 'kospa-karte kospa-karte--flaeche nv-card nv-chart-card' },
    element(doc, 'div', { class: 'nv-card-head' },
      element(doc, 'h3', {}, 'Gewicht'),
      kopfRechts(doc,
        element(doc, 'span', { class: `nv-meta${deltaKlasse}` }, richtung),
        zielChip(doc, ziel > 20 ? `Ziel ${formatNumber(ziel, 1)} kg` : 'Ziel –',
          zielBearbeiten && (() => zielBearbeiten({
            schluessel: 'target_weight_kg', titel: 'Zielgewicht', einheit: 'kg',
            min: 25, max: 400, schritt: 0.1, wert: ziel > 20 ? ziel : null,
            unter: 'Wunschgewicht und Richtung. Die Richtung entscheidet, ob ein Minus oder ein Plus als Erfolg zählt.',
            optionen: [
              { wert: 'abnehmen', label: 'Abnehmen' },
              { wert: 'halten', label: 'Halten' },
              { wert: 'zunehmen', label: 'Zunehmen' },
            ],
            optionAktuell: richtungswahl,
            optionSchluessel: 'weight_direction',
          }))))),
    chartNode(doc, geometry, { wertText: (bar) => `${formatNumber(bar.value, 1)} kg` }),
    element(doc, 'p', { class: 'nv-meta' },
      'Kräftige Linie: Trend. Werte aus den eingetragenen Wiegeungen.'));
}

function statsBlutzucker(doc, model, aktionen = {}) {
  const zielBearbeiten = typeof aktionen.zielBearbeiten === 'function' ? aktionen.zielBearbeiten : null;
  const eintraege = model.extras?.blutzucker;
  const liste = Array.isArray(eintraege) ? eintraege : (eintraege?.woche ?? []);
  const proTag = new Map();
  for (const eintrag of liste) {
    const tag = String(eintrag.measured_at ?? '').slice(0, 10);
    const wert = Number(eintrag.mg_dl);
    if (!tag || !Number.isFinite(wert)) continue;
    const bisher = proTag.get(tag) ?? [];
    bisher.push(wert);
    proTag.set(tag, bisher);
  }
  const punkte = [...proTag.entries()]
    .map(([date, werte]) => ({ date, value: Math.round(werte.reduce((a, b) => a + b, 0) / werte.length) }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const hatDaten = punkte.length > 0;
  const schnitt = hatDaten
    ? Math.round(punkte.reduce((summe, tag) => summe + tag.value, 0) / punkte.length) : null;
  const hoch = hatDaten ? punkte.reduce((a, b) => (b.value > a.value ? b : a)) : null;
  const tief = hatDaten ? punkte.reduce((a, b) => (b.value < a.value ? b : a)) : null;
  const zielBz = zieleAus(model).blutzucker;
  const raster = tagesRaster(model, new Map(punkte.map((punkt) => [punkt.date, punkt.value])));
  const geometry = lineChartGeometry(raster, {
    label: 'Blutzucker: Tagesdurchschnitt', height: 220,
    target: zielBz, targetLabel: `Ziel ${zielBz} mg/dl`,
    format: (wert) => `${formatNumber(wert)} mg/dl`,
  });
  // Wie bei Schritten und Kalorien: die Karte steht immer, ohne Werte mit
  // leerem Diagramm statt mit einer Ersatzmeldung.
  return element(doc, 'section', { class: 'kospa-karte kospa-karte--flaeche nv-card nv-chart-card' },
    element(doc, 'div', { class: 'nv-card-head' },
      element(doc, 'h3', {}, 'Blutzucker'),
      kopfRechts(doc,
        element(doc, 'span', { class: 'nv-meta' }, schnitt == null ? '' : `Ø ${formatNumber(schnitt)} mg/dl`),
        zielChip(doc, `Ziel ${zielBz} mg/dl`,
          zielBearbeiten && (() => zielBearbeiten({
            schluessel: 'target_glucose', titel: 'Blutzucker-Ziel', einheit: 'mg/dl',
            min: 50, max: 300, schritt: 1, wert: zielBz,
          }))))),
    chartNode(doc, geometry, { wertText: (bar) => `${formatNumber(bar.value)} mg/dl` }),
    element(doc, 'p', { class: 'nv-meta' },
      hatDaten
        ? `Höchster Tag ${formatNumber(hoch.value)} mg/dl (${formatDate(hoch.date)}) · niedrigster Tag ${formatNumber(tief.value)} mg/dl (${formatDate(tief.date)}).`
        : 'Noch keine Messungen im gewählten Zeitraum.'));
}

function statsMahlzeiten(doc, model) {
  const rollen = model.raw?.by_role ?? {};
  const karten = [];
  const rollenNamen = { fruehstueck: 'Frühstück', mittag: 'Mittag', abend: 'Abend', snack: 'Zwischendurch', getraenk: 'Getränke' };
  const rollenZeilen = Object.entries(rollen)
    .filter(([, v]) => Number(v?.kcal) > 0)
    .map(([key, v]) => element(doc, 'div', { class: 'nv-wtag' },
      element(doc, 'span', { class: 'nv-wtag-name' }, rollenNamen[key] ?? key),
      element(doc, 'span', { class: 'nv-meta' }, formatKcal(v.kcal))));
  if (rollenZeilen.length) {
    karten.push(element(doc, 'section', { class: 'kospa-karte kospa-karte--flaeche nv-card' },
      element(doc, 'div', { class: 'nv-card-head' }, element(doc, 'h3', {}, 'Nach Mahlzeit')), ...rollenZeilen));
  }
  return karten.length ? element(doc, 'div', { class: 'nv-extra-grid' }, ...karten) : null;
}

function statsBody(doc, model, aktionen = {}) {
  const zielBearbeiten = typeof aktionen.zielBearbeiten === 'function' ? aktionen.zielBearbeiten : null;
  const ziele = zieleAus(model);
  const targetCard = macroTargetCard(doc, model);

  const chartGeometry = lineChartGeometry(model.days, { target: model.targetKcal, label: 'Kalorienverlauf' });
  const chartSection = element(doc, 'section', { class: 'kospa-karte kospa-karte--flaeche nv-card nv-chart-card' },
    element(doc, 'div', { class: 'nv-card-head' },
      element(doc, 'h3', {}, 'Kalorienverlauf'),
      zielChip(doc, model.targetKcal > 0 ? `Ziel ${formatKcal(model.targetKcal)}` : 'Ziel –')),
    chartNode(doc, chartGeometry, { mitMakros: true }),
    element(doc, 'p', { class: 'nv-meta' },
      `${chartGeometry.targetLine ? `Gestrichelte Linie: Tagesziel ${formatKcal(model.targetKcal)}. ` : ''}Kräftige Linie: ${chartGeometry.trendFenster}-Tage-Trend.`));

  // Schritte je Tag - gleiche Darstellung wie der Kalorienverlauf.
  const schritteJeTag = new Map((model.schritte || []).map((e) => [String(e.date), Number(e.steps) || 0]));
  const schritteRoh = model.days.map((day) => ({ date: day.date, wert: schritteJeTag.get(String(day.date)) ?? null }));
  const schritteSumme = schritteRoh.reduce((summe, tag) => summe + (tag.wert ?? 0), 0);
  // Auch ohne Werte bleibt die Karte stehen: gleicher Platz, gleicher Hinweis
  // wie in allen anderen Diagrammen, statt dass der Block einfach verschwindet.
  const schritteTage = schritteSumme > 0
    ? schritteRoh.map((tag) => ({ date: tag.date, value: tag.wert }))
    : schritteRoh.map((tag) => ({ date: tag.date, value: null }));
  const schritteSection = (() => {
        const geometry = lineChartGeometry(schritteTage, {
          label: 'Schritte', height: 220, target: ziele.schritte, zielGut: true,
          targetLabel: `Ziel ${formatNumber(ziele.schritte)}`,
          format: (wert) => `${formatNumber(wert)} Schritte`,
        });
        const schnitt = Math.round(schritteSumme / Math.max(1, schritteTage.length));
        return element(doc, 'section', { class: 'kospa-karte kospa-karte--flaeche nv-card nv-chart-card' },
          element(doc, 'div', { class: 'nv-card-head' },
            element(doc, 'h3', {}, 'Schritte'),
            kopfRechts(doc,
              element(doc, 'span', { class: 'nv-meta' }, `Ø ${formatNumber(schnitt)} am Tag`),
              zielChip(doc, `Ziel ${formatNumber(ziele.schritte)}`,
                zielBearbeiten && (() => zielBearbeiten({
                  schluessel: 'target_steps', titel: 'Schrittziel', einheit: 'Schritte',
                  min: 1000, max: 100000, schritt: 500, wert: ziele.schritte,
                }))))),
          chartNode(doc, geometry, { wertText: (bar) => `${formatNumber(bar.value)} Schritte` }),
          element(doc, 'p', { class: 'nv-meta' },
            `Gestrichelte Linie: ${formatNumber(ziele.schritte)} Schritte. Werte kommen aus Health Connect und werden laufend nachgetragen.`));
      })();

  const bzEintraege = Array.isArray(model.extras?.blutzucker)
    ? model.extras.blutzucker
    : (model.extras?.blutzucker?.woche ?? []);
  const bzProTag = new Map();
  for (const eintrag of bzEintraege) {
    const tag = String(eintrag.measured_at ?? '').slice(0, 10);
    const wert = Number(eintrag.mg_dl);
    const stunde = Number(String(eintrag.measured_at ?? '').slice(11, 13));
    if (!tag || !Number.isFinite(wert)) continue;
    const slot = Number.isFinite(stunde)
      ? (stunde < 11 ? 'morgens' : stunde < 15 ? 'mittags' : stunde < 22 ? 'abends' : 'spaet')
      : null;
    if (!slot) continue;
    const tagWerte = bzProTag.get(tag) ?? {};
    const bisher = tagWerte[slot];
    if (!bisher || eintrag.measured_at > bisher.zeit) tagWerte[slot] = { wert, zeit: eintrag.measured_at };
    bzProTag.set(tag, tagWerte);
  }
  const schritteProTag = new Map((model.schritte || []).map((e) => [String(e.date), Number(e.steps) || 0]));
  const gewichtProTag = new Map((model.extras?.gewicht?.entries ?? []).map((e) => [String(e.date), Number(e.weight_kg)]));

  const tabelle = (caption, kopf, zeilen) => element(doc, 'table', { class: 'nv-table' },
    element(doc, 'caption', {}, caption),
    element(doc, 'thead', {}, element(doc, 'tr', {}, ...kopf.map((h) => element(doc, 'th', { scope: 'col' }, h)))),
    element(doc, 'tbody', {}, ...zeilen));
  const zeile = (day, ...werte) => element(doc, 'tr', {},
    element(doc, 'th', { scope: 'row' }, day.date ? formatDate(day.date) : '—'),
    ...werte.map((wert) => element(doc, 'td', {}, wert)));

  const tabellen = {
    tageswerte: tabelle('Tageswerte',
      ['Datum', 'kcal', 'KH (g)', 'Eiweiß (g)', 'Fett (g)', 'Ballaststoffe (g)', 'Salz (g)', 'Zucker (g)'],
      model.days.map((day) => zeile(day,
        day.has_data ? formatNumber(day.kcal) : '—',
        day.has_data ? formatNumber(day.carbs) : '—',
        day.has_data ? formatNumber(day.protein) : '—',
        day.has_data ? formatNumber(day.fat) : '—',
        day.has_data ? formatNumber(day.fiber) : '—',
        day.has_data ? saltNumber.format(day.salt ?? 0) : '—',
        day.has_data ? formatNumber(day.sugar) : '—'))),
    blutzucker: tabelle('Blutzucker (mg/dl)',
      ['Datum', 'Morgens', 'Mittags', 'Abends', 'Spät'],
      model.days.map((day) => {
        const bz = bzProTag.get(day.date) ?? {};
        return zeile(day, ...['morgens', 'mittags', 'abends', 'spaet']
          .map((slot) => (bz[slot] ? formatNumber(bz[slot].wert) : '—')));
      })),
    schritte: tabelle('Schritte',
      ['Datum', 'Schritte'],
      model.days.map((day) => {
        const wert = schritteProTag.get(day.date);
        return zeile(day, wert ? formatNumber(wert) : '—');
      })),
    gewicht: tabelle('Gewicht',
      ['Datum', 'Gewicht (kg)'],
      model.days.map((day) => {
        const wert = gewichtProTag.get(day.date);
        return zeile(day, Number.isFinite(wert) ? formatNumber(wert, 1) : '—');
      })),
  };
  const reihenfolge = [['tageswerte', 'Tageswerte'], ['blutzucker', 'Blutzucker'], ['schritte', 'Schritte'], ['gewicht', 'Gewicht']];
  const panel = element(doc, 'div', { class: 'nv-table-panel' });
  const knopfListe = reihenfolge.map(([key, label]) => element(doc, 'button', {
    type: 'button', class: 'nv-table-tab', 'data-view': key, role: 'tab',
  }, label));
  const zeige = (key) => {
    panel.replaceChildren(tabellen[key] ?? tabellen.tageswerte);
    for (const knopf of knopfListe) {
      const aktiv = knopf.dataset.view === key;
      knopf.classList.toggle('is-active', aktiv);
      knopf.setAttribute('aria-selected', String(aktiv));
    }
  };
  for (const knopf of knopfListe) knopf.addEventListener('click', () => zeige(knopf.dataset.view));
  zeige('tageswerte');

  const table = model.days.length
    ? element(doc, 'details', { class: 'nv-table-wrap' },
        element(doc, 'summary', {}, 'Werte als Tabelle'),
        element(doc, 'div', { class: 'nv-table-tabs', role: 'tablist' }, ...knopfListe),
        panel)
    : null;

  const note = model.empty
    ? 'Noch keine Einträge in diesem Zeitraum. Sobald du Mahlzeiten erfasst, entsteht hier ein Verlauf.'
    : !model.enoughDays
      ? `Erst ${formatNumber(model.daysWithData)} von mindestens ${formatNumber(model.minDays)} Tagen erfasst. Mehr Tage machen den Vergleich aussagekräftiger.`
      : `Grundlage: ${formatNumber(model.daysWithData)} Tage mit Einträgen.`;

  return [
    model.empty ? element(doc, 'p', { class: 'nv-empty nv-empty-state', role: 'status' }, 'Noch keine Daten für diesen Zeitraum.') : null,
    element(doc, 'p', { class: 'nv-note' }, note),
    statsUeberblick(doc, model),
    targetCard,
    chartSection,
    schritteSection,
    statsGewicht(doc, model, aktionen),
    statsBlutzucker(doc, model, aktionen),
    table,
  ];
}

function requestFor(opts) {
  const rawRequest = opts.request ?? opts.api ?? (typeof fetch === 'function' ? (path, init) => fetch(path, init) : null);
  if (!rawRequest) throw new Error('Kein fetch verfügbar. Bitte request/api als Funktion übergeben.');
  return async (path, init) => {
    const response = await rawRequest(path, init);
    if (response && typeof response === 'object' && typeof response.json === 'function') {
      const status = Number(response.status) || 0;
      if (response.ok === false || status >= 400) {
        let message = `Der Server hat nicht geantwortet (${status || 'Fehler'}).`;
        try {
          const body = await response.json();
          if (body?.error) message = body.error;
        } catch { /* Antwort war kein JSON. */ }
        throw Object.assign(new Error(message), { status });
      }
      try {
        return await response.json();
      } catch (error) {
        if (init?.method === 'DELETE' || status === 204) return null;
        throw error;
      }
    }
    return response;
  };
}

function errorText(error) {
  if (error?.offline) return OFFLINE_TEXT;
  if (/fetch|network|offline/i.test(String(error?.message ?? ''))) return OFFLINE_TEXT;
  return error?.message || 'Etwas hat nicht geklappt — bitte versuche es noch einmal.';
}

function requireContainer(container) {
  if (!container || typeof container.replaceChildren !== 'function') {
    throw new TypeError('renderToday/renderStats: container muss ein DOM-Element sein.');
  }
  const doc = container.ownerDocument ?? globalThis.document;
  if (!doc) throw new Error('Kein Dokument verfügbar.');
  return doc;
}

function applyStatsTargets(model, values) {
  const targets = {
    kcal: toNumber(values.kcal, values.calories),
    carbs: toNumber(values.carbs, values.carbohydrates),
    protein: toNumber(values.protein, values.eiweiss),
    fat: toNumber(values.fat, values.fett),
    fiber: toNumber(values.fiber, values.ballaststoffe),
    sugar: toNumber(values.sugar_free, values.sugar_free_max, values.sugar),
  };
  if (!(targets.kcal > 0)) return model;
  model.targets = targets;
  model.targetKcal = targets.kcal;
  for (const day of model.days) {
    if (day.has_data && !(day.target_kcal > 0)) day.target_kcal = targets.kcal;
  }
  model.targetDays = model.days.filter((day) => day.has_data && day.target_kcal > 0).length;
  model.targetHits = model.days.filter((day) => day.has_data && day.target_kcal > 0
    && Math.abs(day.kcal - day.target_kcal) <= day.target_kcal * TARGET_TOLERANCE).length;
  model.targetRate = model.targetDays > 0 ? model.targetHits / model.targetDays : null;
  model.aggregate.target_days = model.targetDays;
  model.aggregate.target_hits = model.targetHits;
  model.aggregate.target_rate = model.targetRate;
  return model;
}

function refreshDiary(model) {
  const totals = entryTotals(model.entries);
  model.totals = { ...model.totals, ...totals };
  model.remaining = {
    kcal: model.targets.kcal - totals.kcal,
    carbs: model.targets.carbs - totals.carbs,
    protein: model.targets.protein - totals.protein,
    fat: model.targets.fat - totals.fat,
  };
  model.groups = groupEntries(model.entries);
  model.meals = Object.fromEntries(model.groups.map((group) => [group.key, group.entries]));
}

export async function renderToday(container, opts = {}) {
  const doc = requireContainer(container);
  const request = requestFor(opts);
  const today = todayIso(opts.now);
  const date = String(opts.date ?? today);
  const future = date > today;
  const ids = { title: nextId('nv-today'), budget: nextId('nv-budget'), macros: nextId('nv-macros') };
  const loading = element(doc, 'p', { class: 'nv-loading', role: 'status' }, 'Heute wird geladen …');
  container.replaceChildren(loading);

  let model;
  try {
    model = normalizeDiary(await request(`${API_DIARY}?date=${encodeURIComponent(date)}`), { date });
  } catch (error) {
    const message = errorText(error);
    opts.onError?.(error);
    const retry = element(doc, 'button', {
      class: 'nv-btn', type: 'button', onclick: () => { renderToday(container, opts).catch(() => {}); },
    }, 'Erneut versuchen');
    container.replaceChildren(element(doc, 'section', { class: 'nv nv-today' },
      element(doc, 'div', { class: 'kospa-karte kospa-karte--flaeche nv-card nv-error-card' },
        element(doc, 'h2', {}, 'Heute'),
        element(doc, 'p', { class: 'nv-error', role: 'alert' }, message),
        retry)));
    return null;
  }

  const section = element(doc, 'section', { class: 'nv nv-today', 'aria-labelledby': ids.title });
  const body = element(doc, 'div', { class: 'nv-body' });
  const live = element(doc, 'p', { class: 'nv-status', role: 'status', 'aria-live': 'polite' });
  const alert = element(doc, 'p', { class: 'nv-error', role: 'alert' });
  const showError = (error) => { alert.textContent = errorText(error); live.textContent = ''; };

  const canAdd = typeof opts.onAdd === 'function' || typeof opts.onSearch === 'function';
  const canSearch = typeof opts.onSearch === 'function';
  const canPortion = typeof opts.onPortion === 'function';
  const canEdit = typeof opts.onEdit === 'function';
  const handle = (result) => {
    if (result && typeof result.catch === 'function') result.catch(showError);
    return result;
  };
  const deletePath = typeof opts.deletePath === 'function'
    ? opts.deletePath
    : (entry) => `${API_DIARY}/${encodeURIComponent(entry.id)}`;

  const actions = {
    canAdd,
    canPortion,
    canEdit,
    canReplace: (entry) => typeof opts.onReplace === 'function' && entry.id != null && entry.raw?.snapshot?.ki === true,
    canDelete: (entry) => typeof opts.onDelete === 'function' || (entry.id !== null && entry.id !== undefined),
    add(meal) {
      alert.textContent = '';
      const payload = { date, meal };
      try {
        if (typeof opts.onAdd === 'function') return handle(opts.onAdd(payload));
        return handle(opts.onSearch?.({ ...payload, query: '' }));
      } catch (error) { showError(error); return null; }
    },
    portion(meal) {
      alert.textContent = '';
      try {
        return handle(opts.onPortion?.({ date, meal, entries: model.groups.find((group) => group.key === meal)?.entries ?? [] }));
      } catch (error) { showError(error); return null; }
    },
    replace(entry, button) {
      alert.textContent = '';
      // Waehrend gesucht wird, dreht sich der Pfeil und der Knopf ist gesperrt.
      if (button) {
        button.disabled = true;
        button.classList.add('is-loading');
        button.setAttribute('aria-busy', 'true');
      }
      const freigeben = () => {
        if (!button) return;
        button.disabled = false;
        button.classList.remove('is-loading');
        button.removeAttribute('aria-busy');
      };
      try {
        return Promise.resolve(handle(opts.onReplace?.({ entry, date }))).finally(freigeben);
      } catch (error) {
        freigeben();
        showError(error);
        return null;
      }
    },
    edit(entry) {
      alert.textContent = '';
      try { return handle(opts.onEdit({ date, entry })); }
      catch (error) { showError(error); return null; }
    },
    async remove(entry, button) {
      alert.textContent = '';
      live.textContent = 'Eintrag wird gelöscht …';
      if (button) button.disabled = true;
      try {
        if (typeof opts.onDelete === 'function') await opts.onDelete({ date, entry });
        else await request(deletePath(entry), { method: 'DELETE' });
        const index = model.entries.indexOf(entry);
        if (index >= 0) model.entries.splice(index, 1);
        refreshDiary(model);
        refresh();
        live.textContent = `„${entry.title}“ gelöscht.`;
      } catch (error) {
        if (button) button.disabled = false;
        showError(error);
      }
    },
  };

  const refresh = () => {
    body.replaceChildren(...todayBody(doc, model, { ids, actions, timeline: opts.timeline }));
  };

  const searchId = nextId('nv-search');
  const searchInput = canSearch
    ? element(doc, 'input', { id: searchId, type: 'search', placeholder: 'Lebensmittel suchen', 'aria-label': 'Lebensmittel suchen' })
    : null;
  const search = canSearch
    ? element(doc, 'form', {
        class: 'nv-search', role: 'search',
        onsubmit: (event) => {
          event.preventDefault();
          alert.textContent = '';
          try {
            return handle(opts.onSearch({ date, meal: null, query: String(searchInput.value ?? '').trim() }));
          } catch (error) { showError(error); return null; }
        },
      },
      element(doc, 'label', { class: 'nv-sr', for: searchId }, 'Lebensmittel suchen'),
      searchInput,
      element(doc, 'button', { class: 'nv-btn', type: 'submit' }, 'Suchen'))
    : null;

  const header = element(doc, 'header', { class: 'nv-head' },
    element(doc, 'div', { class: 'nv-head-copy' },
      element(doc, 'p', { class: 'nv-kicker' }, 'Tagebuch'),
      element(doc, 'h2', { id: ids.title }, 'Heute'),
      element(doc, 'p', { class: 'nv-meta' }, formatDate(date, { weekday: true }))),
    element(doc, 'div', { class: 'nv-head-actions' },
      search,
      canAdd ? element(doc, 'button', {
        class: 'nv-btn nv-btn-ghost', type: 'button', onclick: () => actions.add(null),
      }, future ? 'Mahlzeit planen' : 'Eintrag hinzufügen') : null));

  refresh();
  section.append(header, body, live, alert);
  container.replaceChildren(section);
  return model;
}

export function periodMenue(doc, { period, onSelect, symbol } = {}) {
  const knopf = doc.createElement('button');
  knopf.type = 'button';
  knopf.className = 'home-menue-knopf';
  knopf.setAttribute('aria-label', 'Zeitraum wählen');
  knopf.setAttribute('aria-expanded', 'false');
  knopf.title = 'Zeitraum';
  if (typeof symbol === 'function') knopf.append(symbol('menue'));
  else knopf.textContent = '⋯';

  const panel = doc.createElement('div');
  panel.className = 'home-menue';
  panel.hidden = true;
  panel.setAttribute('role', 'menu');
  for (const entry of PERIODS) {
    const eintrag = doc.createElement('button');
    eintrag.type = 'button';
    eintrag.className = 'home-menue-eintrag';
    eintrag.textContent = entry.label;
    eintrag.setAttribute('role', 'menuitem');
    if (entry.key === period) eintrag.setAttribute('aria-current', 'true');
    eintrag.addEventListener('click', () => {
      panel.hidden = true;
      knopf.setAttribute('aria-expanded', 'false');
      onSelect?.(entry.key);
    });
    panel.append(eintrag);
  }

  const halter = doc.createElement('div');
  halter.className = 'home-menue-halter';
  halter.append(knopf, panel);
  const schliessen = () => {
    panel.hidden = true;
    knopf.setAttribute('aria-expanded', 'false');
  };
  knopf.addEventListener('click', () => {
    const offen = panel.hidden;
    panel.hidden = !offen;
    knopf.setAttribute('aria-expanded', String(offen));
  });
  const aufPointer = (event) => {
    if (!halter.isConnected) {
      doc.removeEventListener('pointerdown', aufPointer);
      return;
    }
    if (panel.hidden || panel.contains(event.target) || knopf.contains(event.target)) return;
    schliessen();
  };
  doc.addEventListener('pointerdown', aufPointer);
  return halter;
}

function zielDialogBauen(doc, request, beiErfolg) {
  const titel = element(doc, 'h2', {}, 'Ziel ändern');
  const unter = element(doc, 'p', { class: 'meta' }, 'Der Wert gilt für alle Zeiträume.');
  const wahl = element(doc, 'div', { class: 'nv-ziel-wahl', role: 'radiogroup', 'aria-label': 'Richtung', hidden: true });
  const wahlLabel = element(doc, 'p', { class: 'meta', hidden: true }, 'Richtung');
  const feld = element(doc, 'input', {
    class: 'nv-ziel-feld', type: 'number', inputmode: 'decimal', step: 'any', required: 'required',
    'aria-label': 'Neuer Zielwert',
  });
  const einheit = element(doc, 'span', { class: 'meta' }, '');
  const fehler = element(doc, 'p', { class: 'err', role: 'alert' });
  const speichern = element(doc, 'button', { class: 'btn', type: 'submit' }, 'Speichern');
  const abbrechen = element(doc, 'button', {
    class: 'btn sek', type: 'button', onclick: () => dialog.close(),
  }, 'Abbrechen');
  const form = element(doc, 'form', { class: 'mz-dialog-inhalt' },
    titel, unter, wahlLabel, wahl,
    element(doc, 'p', { class: 'meta' }, 'Neuer Zielwert'),
    element(doc, 'div', { class: 'nv-ziel-zeile' }, feld, einheit),
    fehler,
    element(doc, 'div', { class: 'row' }, abbrechen, speichern));
  const dialog = element(doc, 'dialog', { class: 'mz-dialog ziel-fenster', 'aria-label': 'Ziel ändern' }, form);
  let auftrag = null;
  let gewaehlt = null;

  function wahlZeichnen() {
    if (!auftrag?.optionen?.length) return;
    wahl.replaceChildren(...auftrag.optionen.map((option) =>
      element(doc, 'button', {
        type: 'button',
        class: 'nv-ziel-option',
        'aria-pressed': option.wert === gewaehlt ? 'true' : 'false',
        onclick: () => { gewaehlt = option.wert; wahlZeichnen(); },
      }, option.label)));
  }

  form.addEventListener('submit', async (ereignis) => {
    ereignis.preventDefault();
    if (!auftrag) return;
    const wert = Number(String(feld.value).replace(',', '.'));
    if (!Number.isFinite(wert) || wert < auftrag.min || wert > auftrag.max) {
      fehler.textContent = `Bitte einen Wert zwischen ${formatNumber(auftrag.min)} und ${formatNumber(auftrag.max)} ${auftrag.einheit} eintragen.`;
      return;
    }
    speichern.disabled = true;
    fehler.textContent = '';
    const nutzlast = { [auftrag.schluessel]: wert };
    if (auftrag.optionSchluessel && gewaehlt) nutzlast[auftrag.optionSchluessel] = gewaehlt;
    try {
      await request('/api/goals', { method: 'PUT', body: { goals: nutzlast } });
      dialog.close();
      await beiErfolg();
    } catch (error) {
      fehler.textContent = errorText(error);
    } finally {
      speichern.disabled = false;
    }
  });

  return {
    knoten: dialog,
    oeffnen(neu) {
      auftrag = neu;
      titel.textContent = neu.titel;
      unter.textContent = neu.unter ?? 'Der Wert gilt für alle Zeiträume.';
      feld.min = String(neu.min);
      feld.max = String(neu.max);
      feld.step = String(neu.schritt ?? 1);
      feld.value = neu.wert == null ? '' : String(neu.wert);
      einheit.textContent = neu.einheit;
      fehler.textContent = '';
      gewaehlt = neu.optionAktuell ?? null;
      const hatWahl = Boolean(neu.optionen?.length);
      wahl.hidden = !hatWahl;
      wahlLabel.hidden = !hatWahl;
      wahlZeichnen();
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      feld.focus();
      feld.select?.();
    },
  };
}

export async function renderStats(container, opts = {}) {
  const doc = requireContainer(container);
  const request = requestFor(opts);
  const end = String(opts.end ?? todayIso(opts.now));
  let period = normalizePeriod(opts.period);
  let sequence = 0;
  const ids = { title: nextId('nv-stats') };
  const section = element(doc, 'section', { class: 'nv nv-stats', 'aria-labelledby': ids.title });
  const body = element(doc, 'div', { class: 'nv-body' });
  const live = element(doc, 'p', { class: 'nv-status', role: 'status', 'aria-live': 'polite' });
  const alert = element(doc, 'p', { class: 'nv-error', role: 'alert' });
  const zielDialog = zielDialogBauen(doc, request, () => load());
  const periodMeta = element(doc, 'p', { class: 'nv-meta' }, `${periodLabel(period)} · bis ${formatDate(end)}`);
  const headings = element(doc, 'header', { class: 'nv-head' },
    element(doc, 'div', { class: 'nv-head-copy' },
      element(doc, 'p', { class: 'nv-kicker' }, 'Auswertung'),
      element(doc, 'h2', { id: ids.title }, 'Statistik'),
      periodMeta));

  // Sichtbare Leiste statt Aufklappmenü: alle Zeiträume auf einen Blick, zentriert.
  const zeigePeriode = opts.periodControl !== false;
  const periodKnopf = new Map();
  const periodNav = zeigePeriode ? element(doc, 'nav', { class: 'nv-periode-leiste', 'aria-label': 'Zeitraum' },
    ...PERIODS.map((entry) => {
      const knopf = element(doc, 'button', {
        type: 'button', class: 'nv-periode-knopf',
        'aria-current': entry.key === period ? 'true' : null,
        onclick: () => { choosePeriod(entry.key).catch(() => {}); },
      }, entry.label);
      periodKnopf.set(entry.key, knopf);
      return knopf;
    })) : null;

  function periodeMarkieren() {
    for (const [key, knopf] of periodKnopf) {
      if (key === period) knopf.setAttribute('aria-current', 'true');
      else knopf.removeAttribute('aria-current');
    }
  }

  async function choosePeriod(nextPeriod) {
    if (nextPeriod === period) return null;
    period = nextPeriod;
    periodeMarkieren();
    periodMeta.textContent = `${periodLabel(period)} · bis ${formatDate(end)}`;
    try { await opts.onPeriodChange?.({ period, end }); } catch (error) { alert.textContent = errorText(error); }
    return load();
  }

  async function load() {
    const current = ++sequence;
    alert.textContent = '';
    live.textContent = 'Statistik wird geladen …';
    body.replaceChildren(element(doc, 'p', { class: 'nv-loading' }, 'Statistik wird geladen …'));
    try {
      const raw = await request(`${API_STATS}?period=${encodeURIComponent(period)}&end=${encodeURIComponent(end)}&end_date=${encodeURIComponent(end)}`);
      if (current !== sequence) return null;
      const model = normalizeStats(raw, { period, end, minDays: opts.minDays, targets: opts.targets });
      // Ältere API-Stände liefern in der Statistik keine Ziele. Dann einmalig den Tagesüberblick fragen.
      if (!(model.targetKcal > 0) && opts.loadTargets !== false) {
        try {
          const diary = normalizeDiary(await request(`${API_DIARY}?date=${encodeURIComponent(end)}`), { date: end });
          if (current !== sequence) return null;
          applyStatsTargets(model, diary.targets);
        } catch { /* Ziele sind optional; die Statistik bleibt auch ohne Ziel nutzbar. */ }
      }
      const extras = await ladeZusatz(request, model.from || model.days[0]?.date || end, end);
      if (current !== sequence) return null;
      model.schritte = Array.isArray(extras?.schritte) ? extras.schritte : [];
      body.replaceChildren(...statsBody(doc, { ...model, extras }, {
        zielBearbeiten: (auftrag) => zielDialog.oeffnen(auftrag),
      }).filter(Boolean));
      live.textContent = model.empty ? 'Noch keine Daten in diesem Zeitraum.' : '';
      return model;
    } catch (error) {
      if (current !== sequence) return null;
      opts.onError?.(error);
      live.textContent = '';
      const retry = element(doc, 'button', {
        class: 'nv-btn', type: 'button', onclick: () => { load().catch(() => {}); },
      }, 'Erneut versuchen');
      body.replaceChildren(element(doc, 'div', { class: 'kospa-karte kospa-karte--flaeche nv-card nv-error-card' },
        element(doc, 'p', { class: 'nv-error', role: 'alert' }, errorText(error)),
        retry));
      return null;
    }
  }

  if (opts.headSlot && periodNav) {
    opts.headSlot.append(periodNav);
    section.append(headings, body, live, alert, zielDialog.knoten);
  } else if (periodNav) {
    section.append(headings, periodNav, body, live, alert, zielDialog.knoten);
  } else {
    section.append(headings, body, live, alert, zielDialog.knoten);
  }
  container.replaceChildren(section);
  return load();
}
