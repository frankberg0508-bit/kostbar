import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { ensureNutritionSchema, addEntry, deleteEntry } from '../src/nutrition-diary.js';
import { nutritionStats, rangeStats, resolveWindow, isoAddDays, mondayOf, WINDOWS } from '../src/nutrition-stats.js';

const AT = new Date('2026-11-20T12:00:00');
const N = (kcal, carbs, protein, fat, fiber = 0, sugar = 0) => ({ kcal, carbs, protein, fat, fiber, sugar });

function fresh() {
  const db = openDb(':memory:');
  ensureNutritionSchema(db);
  db.prepare("INSERT INTO users(id,name) VALUES (2,'Anna')").run();
  return db;
}

function entry(db, date, time, role, title, nutrition, user_id = 1) {
  return addEntry(db, { date, time, role, title, user_id, amount: 1, unit: 'portion', nutrition }, { now: AT });
}

test('Tagesfenster: Summen, Rollen, Makroanteile, Top-Lebensmittel und leeres Vorfenster', () => {
  const db = fresh();
  entry(db, '2026-11-20', '08:00', 'fruehstueck', 'Frühstück', N(500, 50, 25, 15, 5, 20));
  entry(db, '2026-11-20', '16:00', 'snack', 'Quark', N(300, 30, 10, 10, 2, 8));
  const s = nutritionStats(db, { window: 'day', end_date: '2026-11-20' });
  assert.equal(s.window, 'day');
  assert.equal(s.from, '2026-11-20');
  assert.equal(s.to, '2026-11-20');
  assert.equal(s.days, 1);
  assert.equal(s.days_logged, 1);
  assert.equal(s.entry_count, 2);
  assert.deepEqual(s.totals, { kcal: 800, carbs: 80, protein: 35, fat: 25, fiber: 7, sugar: 28, salt: 0 });
  assert.deepEqual(s.averages.per_day, { kcal: 800, carbs: 80, protein: 35, fat: 25, sugar: 28, salt: 0 });
  assert.deepEqual(s.averages.per_logged_day, { kcal: 800, carbs: 80, protein: 35, fat: 25 });
  assert.deepEqual(s.macros_share, { carbs: 46.7, protein: 20.4, fat: 32.8 });
  assert.equal(s.by_role.fruehstueck.kcal, 500);
  assert.equal(s.by_role.snack.kcal, 300);
  assert.equal(s.by_role.mittag.kcal, 0);
  assert.equal(s.by_role.abend.kcal, 0);
  assert.equal(s.series.length, 1);
  assert.equal(s.series[0].entry_count, 2);
  assert.deepEqual(s.top_foods.map(f => [f.title, f.entries, f.kcal]), [['Frühstück', 1, 500], ['Quark', 1, 300]]);
  assert.equal(s.trend.previous.from, '2026-11-19');
  assert.equal(s.trend.previous.to, '2026-11-19');
  assert.equal(s.trend.kcal_pct, null);
  assert.equal(s.trend.carbs_pct, null);
});

test('Wochenfenster: 7 lückenlose Tage, Nulltage, Tages- und Loggtag-Durchschnitt', () => {
  const db = fresh();
  entry(db, '2026-11-14', '12:00', 'mittag', 'Tag 1', N(700, 70, 30, 20));
  entry(db, '2026-11-18', '12:00', 'mittag', 'Tag 2', N(600, 60, 25, 18));
  entry(db, '2026-11-20', '08:00', 'fruehstueck', 'Tag 3a', N(500, 50, 25, 15));
  entry(db, '2026-11-20', '16:00', 'snack', 'Tag 3b', N(300, 30, 10, 10));
  const s = nutritionStats(db, { window: 'week', end_date: '2026-11-20' });
  assert.equal(s.from, '2026-11-14');
  assert.equal(s.days, 7);
  assert.equal(s.entry_count, 4);
  assert.equal(s.days_logged, 3);
  assert.deepEqual(s.totals, { kcal: 2100, carbs: 210, protein: 90, fat: 63, fiber: 0, sugar: 0, salt: 0 });
  assert.deepEqual(s.averages.per_day, { kcal: 300, carbs: 30, protein: 12.9, fat: 9, sugar: 0, salt: 0 });
  assert.deepEqual(s.averages.per_logged_day, { kcal: 700, carbs: 70, protein: 30, fat: 21 });
  assert.equal(s.series.length, 7);
  assert.deepEqual(s.series.map(d => d.date), ['2026-11-14', '2026-11-15', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20']);
  assert.equal(s.series.find(d => d.date === '2026-11-15').entry_count, 0);
  assert.equal(s.series.find(d => d.date === '2026-11-15').totals.kcal, 0);
  assert.equal(s.series.find(d => d.date === '2026-11-20').entry_count, 2);
  assert.equal(s.weeks.length, 2);
  assert.deepEqual(s.weeks.map(w => [w.week_start, w.days, w.logged_days, w.totals.kcal]),
    [[mondayOf('2026-11-14'), 2, 1, 700], [mondayOf('2026-11-20'), 5, 2, 1400]]);
});

test('90- und 365-Tage-Fenster: Grenzen, Ausschluss älterer Einträge und deutsche Aliase', () => {
  const db = fresh();
  entry(db, '2026-11-20', '12:00', 'mittag', 'Heute', N(800, 80, 35, 25));
  entry(db, '2026-10-01', '12:00', 'mittag', 'Oktober', N(1000, 100, 40, 30));
  entry(db, '2026-03-01', '12:00', 'mittag', 'März', N(2000, 200, 80, 60));
  entry(db, '2025-11-01', '12:00', 'mittag', 'Zu alt', N(4000, 400, 160, 120));
  const end = '2026-11-20';
  const day = nutritionStats(db, { window: 'day', end_date: end });
  const week = nutritionStats(db, { window: 'week', end_date: end });
  const month = nutritionStats(db, { window: 'month', end_date: end });
  const d90 = nutritionStats(db, { window: '90d', end_date: end });
  const d365 = nutritionStats(db, { window: '365d', end_date: end });
  assert.equal(day.totals.kcal, 800);
  assert.equal(week.totals.kcal, 800);
  assert.equal(month.totals.kcal, 800);
  assert.equal(d90.from, isoAddDays(end, -89));
  assert.equal(d90.totals.kcal, 1800);
  assert.equal(d90.days, 90);
  assert.equal(d365.from, isoAddDays(end, -364));
  assert.equal(d365.totals.kcal, 3800); // 2025-11-01 liegt vor dem Fenster
  assert.equal(d365.days, 365);
  const alias = nutritionStats(db, { window: '90tage', end_date: end });
  assert.equal(alias.window, '90d');
  assert.equal(alias.totals.kcal, 1800);
  assert.equal(resolveWindow('Woche'), 'week');
  assert.equal(resolveWindow('365tage'), '365d');
  assert.deepEqual(WINDOWS, { day: 1, week: 7, month: 30, '90d': 90, '365d': 365 });

  const m90 = Object.fromEntries(d90.months.map(m => [m.month, m.totals.kcal]));
  assert.equal(m90['2026-08'], 0);
  assert.equal(m90['2026-10'], 1000);
  assert.equal(m90['2026-11'], 800);
  const m365 = Object.fromEntries(d365.months.map(m => [m.month, m.totals.kcal]));
  assert.equal(m365['2025-11'], 0); // nur die Tage ab 21.11. zählen
  assert.equal(m365['2026-03'], 2000);
  assert.equal(m365['2026-10'], 1000);
  assert.equal(m365['2026-11'], 800);
});

test('Trend zum Vorfenster, Top-Lebensmittel und Wochen-/Monatsgruppen', () => {
  const db = fresh();
  entry(db, '2026-11-10', '12:00', 'mittag', 'Reis mit Gemüse', N(700, 70, 30, 20));
  entry(db, '2026-11-20', '12:00', 'mittag', 'Reis mit Gemüse', N(500, 50, 25, 15));
  entry(db, '2026-11-20', '08:00', 'fruehstueck', 'Quark', N(300, 30, 10, 10));
  const s = nutritionStats(db, { window: 'week', end_date: '2026-11-20' });
  assert.equal(s.trend.previous.from, '2026-11-07');
  assert.equal(s.trend.previous.to, '2026-11-13');
  assert.equal(s.trend.previous.totals.kcal, 700);
  assert.equal(s.trend.kcal_pct, 14.3); // 114,3 statt 100 kcal/Tag
  assert.equal(s.trend.carbs_pct, 14);   // 11,4 statt 10 g/Tag
  assert.deepEqual(s.top_foods.map(f => [f.title, f.entries, f.kcal]), [['Reis mit Gemüse', 1, 500], ['Quark', 1, 300]]);

  const r = rangeStats(db, { from: '2026-11-09', to: '2026-11-20' });
  assert.equal(r.days, 12);
  assert.equal(r.weeks.length, 2);
  assert.deepEqual(r.weeks.map(w => [w.week_start, w.totals.kcal]), [['2026-11-09', 700], ['2026-11-16', 800]]);
  assert.equal(r.weeks[1].days, 5);
  assert.equal(r.weeks[1].average_per_day.kcal, 160);
  assert.equal(r.months.length, 1);
  assert.equal(r.months[0].month, '2026-11');
  assert.equal(r.months[0].totals.kcal, 1500);
});

test('Lückenlose Serie, Nutzertrennung und Summe der Serie entspricht dem Gesamtwert', () => {
  const db = fresh();
  entry(db, '2026-11-20', '12:00', 'mittag', 'Lokal', N(500, 50, 25, 15));
  entry(db, '2026-11-20', '12:00', 'mittag', 'Anna', N(900, 90, 40, 30), 2);
  const lokal = rangeStats(db, { user_id: 1, from: '2026-11-14', to: '2026-11-20' });
  const anna = rangeStats(db, { user_id: 2, from: '2026-11-14', to: '2026-11-20' });
  assert.equal(lokal.totals.kcal, 500);
  assert.equal(anna.totals.kcal, 900);
  assert.equal(lokal.series.length, 7);
  assert.equal(lokal.series.reduce((sum, d) => sum + d.totals.kcal, 0), lokal.totals.kcal);
  assert.equal(anna.days_logged, 1);
  const gone = deleteEntry(db, anna.series.find(d => d.entry_count > 0) ? 2 : 2);
  assert.deepEqual(gone, { ok: true });
  assert.equal(rangeStats(db, { user_id: 2, from: '2026-11-14', to: '2026-11-20' }).totals.kcal, 0);
});

test('Eingaben am Rand: Fenster, Enddatum, Zeitraum und Nutzer-ID', () => {
  const db = fresh();
  assert.throws(() => nutritionStats(db, { window: 'quartal' }), (err) => err.status === 400 && err.errors[0].field === 'window');
  assert.throws(() => nutritionStats(db, { window: 'week', end_date: '2026-02-30' }), (err) => err.status === 400 && err.errors[0].field === 'end_date');
  assert.throws(() => rangeStats(db, { from: '2026-11-21', to: '2026-11-20' }), (err) => err.status === 400 && err.errors[0].field === 'from');
  assert.throws(() => rangeStats(db, { from: '2026-11-20' }), (err) => err.status === 400 && err.errors.some(e => e.field === 'to'));
  assert.throws(() => rangeStats(db, { from: '2010-01-01', to: '2026-01-01' }), (err) => err.status === 400 && err.errors.some(e => e.field === 'to'));
  assert.throws(() => rangeStats(db, { user_id: 0, from: '2026-11-20', to: '2026-11-20' }), (err) => err.status === 400 && err.errors[0].field === 'user_id');
  assert.throws(() => rangeStats(db, { user_id: 'anna', from: '2026-11-20', to: '2026-11-20' }), (err) => err.status === 400);
});
