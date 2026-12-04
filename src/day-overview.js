// Verbindet Ernährungstagebuch, Ziele und den gespeicherten Tagesplan zu einer Ansicht für „Heute“.
import { HttpError } from './recipes.js';
import { currentUserId } from './user-context.js';
import { getProfile, getTargets } from './person.js';
import { dayTotals, validDate } from './nutrition-diary.js';
import { latestWeight, getWeight } from './progress-store.js';
import { goalsLesen } from './settings.js';
import { getPlanDayItems } from './plans.js';
import { schritteTag, KCAL_JE_SCHRITT_KG } from './schritte.js';

const DAY_MS = 86400000;
const mondayOf = (date) => {
  const t = Date.parse(date + 'T00:00:00Z');
  const weekday = (new Date(t).getUTCDay() + 6) % 7;
  return new Date(t - weekday * DAY_MS).toISOString().slice(0, 10);
};
const dayIndex = (weekStart, date) => Math.round((Date.parse(date + 'T00:00:00Z') - Date.parse(weekStart + 'T00:00:00Z')) / DAY_MS);
// Konfigurierbarer Orientierungswert in Gramm pro Tag (DGE, FAQ Speisesalz).
const DEFAULT_SALT_GUIDE_G = 6;
function saltGuide() {
  const configured = Number(process.env.KOSTBAR_SALT_GUIDE_G);
  return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_SALT_GUIDE_G;
}
const round1 = (x) => Math.round(x * 10) / 10;

export function getDayOverview(db, query = {}, ctx = {}) {
  const userId = ctx?.userId ?? currentUserId(db);
  const date = query?.date ?? ctx?.today ?? new Date().toISOString().slice(0, 10);
  if (!validDate(date)) throw new HttpError(400, 'Ungültiges Datum', [{ field: 'date', message: 'JJJJ-MM-TT erwartet' }]);
  const profile = getProfile(db, userId);
  const goals = goalsLesen(db);
  const latest = latestWeight(db, { userId, date });
  const targets = { ...getTargets(db, userId), salt: saltGuide() };
  // Echte Schritte sind Anzeige und Werkzeug, kein zweiter Aufschlag auf den
  // activity_factor. Der Faktor ist bereits die Schätzung für den Alltag.
  const tag = schritteTag(db, date);
  const bewegung = {
    schritte: tag.steps,
    hatEintrag: tag.id != null,
    bonus: 0,
    kcal_je_schritt: Math.round(KCAL_JE_SCHRITT_KG * (Number(latest?.weight_kg) || 0) * 1000) / 1000,
  };
  const diary = dayTotals(db, { date, user_id: String(userId) }, ctx);
  const remaining = Object.fromEntries(['kcal', 'carbs', 'protein', 'fat', 'fiber'].map(k => [k, round1((targets[k] ?? 0) - diary.totals[k])]));

  const weekStart = mondayOf(date);
  const idx = dayIndex(weekStart, date);
  const plan = db.prepare('SELECT id,seed FROM plans WHERE user_id=? AND week_start=?').get(userId, weekStart);
  const planned = [];
  if (plan && idx >= 0 && idx <= 6) {
    const eaten = new Set(diary.entries.map(e => Number(e.plan_item_id)).filter(Number.isInteger));
    const rows = db.prepare(`SELECT id,role FROM plan_items WHERE plan_id=? AND day=?
      ORDER BY CASE role WHEN 'fruehstueck' THEN 0 WHEN 'mittag' THEN 1 WHEN 'abend' THEN 2 WHEN 'snack' THEN 3 ELSE 4 END`).all(plan.id, idx);
    // Nur diesen Tag laden: der volle Wochenplan kostete hier rund 40 ms pro Abruf.
    const dayItems = getPlanDayItems(db, weekStart, idx, userId);
    for (const r of rows) {
      const slot = dayItems?.[r.role];
      if (!slot) continue;
      planned.push({
        plan_item_id: r.id, role: r.role,
        title: slot.title ?? 'Geplante Mahlzeit', prep_min: slot.prep_min ?? null,
        kcal: slot.kcal ?? 0, carbs: slot.carbs ?? 0, protein: slot.protein ?? 0, fat: slot.fat ?? 0,
        image_url: slot.image_url ?? null, image_ai: !!slot.image_ai, estimated: slot.estimated !== false,
        eaten: eaten.has(Number(r.id)),
      });
    }
  }

  let weight = null;
  if (goals.weight_tracking !== false) {
    try { weight = getWeight(db, { end: date }, { ...ctx, userId }).summary; } catch { weight = null; }
  }
  return {
    date, weekStart, userId, profileConfigured: !!profile,
    targets, totals: { ...diary.totals, sugar: diary.totals.sugar }, salt_incomplete: diary.salt_incomplete, remaining, by_role: diary.by_role,
    entries: diary.entries.map(e => ({ ...e, meal: e.role, portion: `${e.amount} ${e.unit}` })),
    entry_count: diary.entry_count,
    planned_entries: diary.planned_entries, planned_totals: diary.planned_totals,
    planned, weight, bewegung,
    optional: { diabetesEnabled: !!profile?.diabetes_enabled, weightTracking: goals.weight_tracking !== false },
  };
}
