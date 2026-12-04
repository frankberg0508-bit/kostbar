import { getProfile, getTargets } from '../person.js';
import { dayTotals } from '../nutrition-diary.js';
import { getWeight, latestWeight } from '../progress-store.js';
import { settingsLesen } from '../settings.js';
import { schritteTag, KCAL_JE_SCHRITT_KG } from '../schritte.js';

export const SALT_GUIDE_G = 6;
const round1 = (value) => Math.round(Number(value) * 10 + Number.EPSILON) / 10;
const mondayOf = (date) => {
  const t = Date.parse(date + 'T00:00:00Z');
  const weekday = (new Date(t).getUTCDay() + 6) % 7;
  return new Date(t - weekday * 86400000).toISOString().slice(0, 10);
};

export function dayOverview(db, userId, date, ctx) {
  const profile = getProfile(db, userId);
  const goals = settingsLesen(db, 'goals', {});
  const latest = latestWeight(db, { userId, date });
  const targets = { ...getTargets(db, userId), salt: SALT_GUIDE_G };
  const diary = dayTotals(db, { date, user_id: String(userId) }, ctx);
  const remaining = Object.fromEntries(['kcal', 'carbs', 'protein', 'fat', 'fiber']
    .map((key) => [key, round1((targets[key] ?? 0) - diary.totals[key])]));
  let weight = null;
  if (goals.weight_tracking !== false) {
    try { weight = getWeight(db, { end: date }, { ...ctx, userId }).summary; } catch { weight = null; }
  }
  const tag = schritteTag(db, date);
  return {
    date,
    weekStart: mondayOf(date),
    userId,
    profileConfigured: !!profile,
    targets,
    totals: { ...diary.totals, sugar: diary.totals.sugar },
    salt_incomplete: diary.salt_incomplete,
    remaining,
    by_role: diary.by_role,
    entries: diary.entries.map((entry) => ({ ...entry, meal: entry.role, portion: `${entry.amount} ${entry.unit}` })),
    entry_count: diary.entry_count,
    planned_entries: diary.planned_entries,
    planned_totals: diary.planned_totals,
    planned: [],
    weight,
    bewegung: {
      schritte: tag.steps,
      bonus: 0,
      kcal_je_schritt: Math.round(KCAL_JE_SCHRITT_KG * (Number(latest?.weight_kg) || 0) * 1000) / 1000,
    },
    optional: { diabetesEnabled: !!profile?.diabetes_enabled, weightTracking: goals.weight_tracking !== false },
  };
}
