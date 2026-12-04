// Blutzucker-Tagebuch mit Datenbank (SPEC-Fassung 2, P4–P6): Messwerte, Zuordnung zur Mahlzeit, Lernen, Anpassungen,
// Einstellungen, CSV-Export. Reine Regeln in glucose.js.
import { HttpError } from './recipes.js';
import { getProfile, getTargets, loadRecipes } from './person.js';
import {
  DEFAULT_SETTINGS, OCCASION_LABELS, GENERAL_SAFETY, validateReading, validateSettings, parseNumber, toMgdl, toMmol, assignMeal,
  suggestOccasion, safetyNotes, learn, effects, autoAdjust, localIso, validDateTime, addDaysIso, budgetBase, RULES, slotFor, TAGESZEITEN,
} from './glucose.js';
import { currentUserId } from './user-context.js';

const check = (errors, msg = 'Ungültige Eingabe') => { if (errors.length) throw new HttpError(400, msg, errors); };
const nowOf = (ctx) => ctx?.now ?? new Date();
const userOf = (db, ctx) => ctx?.userId ?? currentUserId(db);
const settingsKey = (userId) => `glucose:${userId}`;

export function getGlucoseSettings(db, userId = currentUserId(db)) {
  // Nutzer 1 liest für Bestandsinstallationen einmalig die alte globale Zeile als Standard.
  // Andere Nutzer bekommen ausschließlich ihre eigene Einstellung.
  const row = db.prepare('SELECT value FROM settings WHERE key=?').get(settingsKey(userId))
    ?? (userId === 1 ? db.prepare(`SELECT value FROM settings WHERE key='glucose'`).get() : null);
  try { const s = { ...DEFAULT_SETTINGS, ...JSON.parse(row?.value ?? '{}') }; return validateSettings(s).length ? { ...DEFAULT_SETTINGS } : s; }
  catch { return { ...DEFAULT_SETTINGS }; }
}

export function putGlucoseSettings(db, body, ctx = {}) {
  check(validateSettings(body), 'Ungültige Einstellungen');
  const userId = userOf(db, ctx);
  const s = { post_meal_max: body.post_meal_max, fasting_min: body.fasting_min, fasting_max: body.fasting_max, unit: body.unit };
  db.exec('BEGIN');
  try {
    db.prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
      .run(settingsKey(userId), JSON.stringify(s));
    // Kompatibilität für ältere Aufrufer; andere Nutzer lesen diese Zeile nie.
    if (userId === 1) db.prepare(`INSERT INTO settings(key,value) VALUES ('glucose',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`)
      .run(JSON.stringify(s));
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return s;
}

// Montag der Woche und Tag 0–6 zu einem Datum „JJJJ-MM-TT".
function weekDay(date) {
  const t = Date.parse(date + 'T00:00:00Z');
  const day = (new Date(t).getUTCDay() + 6) % 7;
  return { weekStart: new Date(t - day * 86400000).toISOString().slice(0, 10), day };
}
function planSlots(db, date, userId) {
  const { weekStart, day } = weekDay(date);
  const rows = db.prepare(`SELECT pi.id, pi.role, pi.recipe_id, pi.fixed_title, r.title FROM plan_items pi JOIN plans p ON p.id = pi.plan_id
    LEFT JOIN recipes r ON r.id = pi.recipe_id WHERE p.user_id = ? AND p.week_start = ? AND pi.day = ?`).all(userId, weekStart, day);
  return new Map(rows.map(x => [x.role, { plan_item_id: x.id, recipe_id: x.fixed_title != null ? null : x.recipe_id,
    title: x.fixed_title ?? x.title ?? null, fixed: x.fixed_title != null }]));
}

const readingOut = (r) => ({
  id: r.id, measured_at: r.measured_at, mg_dl: r.mg_dl, mmol_l: toMmol(r.mg_dl), unit: r.unit, occasion: r.occasion,
  slot: r.slot ?? slotFor(r.measured_at),
  occasion_label: OCCASION_LABELS[r.occasion], note: r.note ?? null,
  meal: { role: r.meal_role ?? null, recipe_id: r.recipe_id ?? null, title: r.meal_title ?? null, source: r.meal_source ?? null },
});
const adjustmentOut = (a, recipes) => ({
  id: a.id, level: a.level, kind: a.kind, recipe_id: a.recipe_id, role: a.role, target: a.level === 'gericht' ? (recipes?.get(a.recipe_id)?.title ?? null) : a.role,
  old_value: a.old_value, new_value: a.new_value, reason: a.reason, created_at: a.created_at, until: a.until, revoked_at: a.revoked_at, active: !a.revoked_at,
});

const allAdjustments = (db, userId) => db.prepare('SELECT * FROM glucose_adjustments WHERE user_id=? ORDER BY created_at, id').all(userId);
// Für die Lern-Regeln: Werte „nach einer Mahlzeit" der letzten 180 Tage (ältere entscheiden nichts mehr).
const learningReadings = (db, now, userId) => db.prepare(`SELECT id, measured_at, mg_dl, occasion, recipe_id, meal_source AS source FROM glucose_readings
  WHERE user_id=? AND occasion LIKE 'nach_%' AND measured_at >= ? ORDER BY measured_at`).all(userId, addDaysIso(localIso(now), -180));

// Wirkung der gültigen Anpassungen für den Planer (leer bei Typ 1/Insulin, ohne Diabetes oder ohne Profil).
export function glucoseEffects(db, now = new Date(), userId = currentUserId(db)) {
  return effects(allAdjustments(db, userId), localIso(now, true), getProfile(db, userId), budgetBase(getTargets(db, userId)));
}

function budgets(db, userId) {
  const base = budgetBase(getTargets(db, userId));
  // Maßgeblich ist die Summe der gerundeten Mahlzeiten-Budgets, nicht das ungerundete Tagesziel — sonst kann das
  // Tagesminimum durch Rundung um ein bis zwei Gramm unterschritten werden.
  return { base, dayCarbs: Object.values(base).reduce((a, b) => a + b, 0) };
}

export function addReading(db, body, ctx) {
  const userId = userOf(db, ctx);
  const now = nowOf(ctx);
  const b = body ?? {};
  const settings = getGlucoseSettings(db, userId);
  const unit = b.unit ?? settings.unit;
  check(validateReading({ ...b, unit }));
  const mg = toMgdl(parseNumber(b.value), unit);
  const measured_at = b.measured_at ? b.measured_at.slice(0, 16) : localIso(now);
  const slot = b.slot ?? slotFor(measured_at);
  const role = assignMeal(b.occasion, null).role;
  // „statt" gegessen (Ergänzung, Migration 9): der jüngste Ersatz für diese Mahlzeit an diesem Tag gewinnt.
  const statt = role ? db.prepare(`SELECT title FROM day_extras WHERE user_id=? AND date=? AND mode='statt' AND role=? ORDER BY id DESC LIMIT 1`)
    .get(userId, measured_at.slice(0, 10), role) ?? null : null;
  const meal = role ? assignMeal(b.occasion, planSlots(db, measured_at.slice(0, 10), userId).get(role) ?? null, statt && { recipe_id: null, title: statt.title })
    : assignMeal(b.occasion, null);
  const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim() : null;
  // Messwert und daraus gelernte Anpassungen gehören zusammen: entweder beides oder nichts.
  db.exec('BEGIN');
  try {
    const tx = db.prepare(`INSERT INTO glucose_readings(user_id, measured_at, mg_dl, unit, occasion, note, meal_role, plan_item_id, recipe_id, meal_title, meal_source, slot)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(userId, measured_at, mg, unit, b.occasion, note, meal.role, meal.plan_item_id, meal.recipe_id, meal.title, meal.source, slot);
    const reading = db.prepare('SELECT * FROM glucose_readings WHERE id=? AND user_id=?').get(Number(tx.lastInsertRowid), userId);
    const recent = db.prepare(`SELECT mg_dl FROM glucose_readings WHERE user_id=? AND id <> ? AND measured_at >= ? AND measured_at <= ?`)
      .all(userId, reading.id, addDaysIso(measured_at, -RULES.highRepeatDays), measured_at).map(x => x.mg_dl);
    const sicherheit = safetyNotes(reading, recent, settings);
    // Lernen (P5): neue Anpassungen speichern
    const recipes = new Map(loadRecipes(db, userId).map(r => [r.id, { title: r.title, side: r.side }]));
    const res = learn({ readings: learningReadings(db, now, userId), adjustments: allAdjustments(db, userId), profile: getProfile(db, userId), settings,
      recipes, budgets: budgets(db, userId), now: localIso(now, true) });
    const ins = db.prepare(`INSERT INTO glucose_adjustments(user_id, level, kind, recipe_id, role, old_value, new_value, reason, created_at, until) VALUES (?,?,?,?,?,?,?,?,?,?)`);
    const neu = res.adjustments.map(a => {
      const id = Number(ins.run(userId, a.level, a.kind, a.recipe_id, a.role, a.old_value, a.new_value, a.reason, a.created_at, a.until).lastInsertRowid);
      return adjustmentOut(db.prepare('SELECT * FROM glucose_adjustments WHERE id=? AND user_id=?').get(id, userId), recipes);
    });
    db.exec('COMMIT');
    return { reading: readingOut(reading), sicherheit, anpassungen: neu, hinweise: res.hinweise, auto: res.auto };
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function updateReading(db, id, body, ctx = {}) {
  const userId = userOf(db, ctx);
  const row = db.prepare('SELECT * FROM glucose_readings WHERE id=? AND user_id=?').get(id, userId);
  if (!row) throw new HttpError(404, 'Messwert nicht gefunden');
  const b = body ?? {};
  const unit = b.unit ?? row.unit ?? getGlucoseSettings(db, userId).unit;
  const occasion = b.occasion ?? row.occasion;
  check(validateReading({ value: b.value, unit, occasion, note: b.note ?? row.note, measured_at: b.measured_at ?? row.measured_at }));
  const mg = toMgdl(parseNumber(b.value), unit);
  const note = b.note === undefined ? row.note : (String(b.note).trim() || null);
  const slot = b.slot ?? row.slot ?? slotFor(b.measured_at ?? row.measured_at);
  db.prepare('UPDATE glucose_readings SET mg_dl=?, unit=?, occasion=?, note=?, slot=? WHERE id=? AND user_id=?')
    .run(mg, unit, occasion, note, slot, id, userId);
  return { reading: readingOut(db.prepare('SELECT * FROM glucose_readings WHERE id=? AND user_id=?').get(id, userId)) };
}

export function deleteReading(db, id, ctx = {}) {
  const userId = userOf(db, ctx);
  if (!db.prepare('DELETE FROM glucose_readings WHERE id=? AND user_id=?').run(id, userId).changes) throw new HttpError(404, 'Messwert nicht gefunden');
  return { ok: true };
}

const recipeTitles = (db) => new Map(db.prepare('SELECT id, title FROM recipes').all().map(r => [r.id, { title: r.title }]));

export function listAdjustments(db, ctx = {}) {
  const titles = recipeTitles(db);
  return allAdjustments(db, userOf(db, ctx)).reverse().map(a => adjustmentOut(a, titles));
}

export function revokeAdjustment(db, id, ctx) {
  const userId = userOf(db, ctx);
  const a = db.prepare('SELECT * FROM glucose_adjustments WHERE id=? AND user_id=?').get(id, userId);
  if (!a) throw new HttpError(404, 'Anpassung nicht gefunden');
  if (a.revoked_at) throw new HttpError(409, 'Schon zurückgenommen');
  db.prepare('UPDATE glucose_adjustments SET revoked_at=? WHERE id=? AND user_id=?').run(localIso(nowOf(ctx), true), id, userId);
  return adjustmentOut(db.prepare('SELECT * FROM glucose_adjustments WHERE id=? AND user_id=?').get(id, userId), recipeTitles(db));
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
// GET /api/glucose?now=JJJJ-MM-TTTHH:MM&from=JJJJ-MM-TT&to=JJJJ-MM-TT — Überblick: letzte Werte, Woche (für die Kurve),
// Vorschlag für den Anlass (Uhrzeit des Geräts + Plan), Anpassungen, Einstellungen, Sicherheitshinweise.
export function glucoseOverview(db, q = {}, ctx) {
  const userId = userOf(db, ctx);
  check([
    ...(q.now && !validDateTime(q.now) ? [{ field: 'now', message: 'Zeitpunkt im Format JJJJ-MM-TTTHH:MM erwartet' }] : []),
    ...['from', 'to'].filter(f => q[f] && !(DATE.test(q[f]) && validDateTime(q[f] + 'T00:00'))).map(f => ({ field: f, message: 'Datum JJJJ-MM-TT erwartet' })),
  ], 'Ungültige Parameter');
  const jetzt = q.now ? q.now.slice(0, 16) : localIso(nowOf(ctx));
  const settings = getGlucoseSettings(db, userId);
  const slots = planSlots(db, jetzt.slice(0, 10), userId);
  const occasion = suggestOccasion(jetzt.slice(11, 16), slots.size ? [...slots.keys()] : null);
  const meal = assignMeal(occasion, slots.get(assignMeal(occasion, null).role) ?? null);
  const to = q.to ?? jetzt.slice(0, 10), from = q.from ?? addDaysIso(to + 'T00:00', -6).slice(0, 10);
  const woche = db.prepare('SELECT * FROM glucose_readings WHERE user_id=? AND measured_at >= ? AND measured_at < ? ORDER BY measured_at')
    .all(userId, from, addDaysIso(to + 'T00:00', 1).slice(0, 10)).map(readingOut);
  const letzte = db.prepare('SELECT * FROM glucose_readings WHERE user_id=? ORDER BY measured_at DESC, id DESC LIMIT 20').all(userId).map(readingOut);
  return {
    settings, auto: autoAdjust(getProfile(db, userId)), vorschlag: { occasion, title: meal.title, role: meal.role },
    letzte, woche, from, to, anpassungen: listAdjustments(db, { userId }).slice(0, 50), sicherheit: GENERAL_SAFETY, anlaesse: OCCASION_LABELS,
  };
}

// ---------- CSV-Export (P4) ----------
// Semikolon, deutsches Datum, Komma als Dezimaltrenner; UTF-8 mit BOM (Excel). Felder, die Excel als Formel lesen würde
// (=, +, -, @ am Anfang), bekommen ein Hochkomma vorangestellt.
const csvField = (v) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const deDatum = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const komma = (x) => String(x).replace('.', ',');

export function exportCsv(db, ctx) {
  const userId = userOf(db, ctx);
  const rows = db.prepare('SELECT * FROM glucose_readings WHERE user_id=? ORDER BY measured_at, id').all(userId);
  const lines = [['Datum', 'Uhrzeit', 'Wert mg/dl', 'Wert mmol/l', 'Anlass', 'Mahlzeit', 'Notiz'].join(';')];
  for (const r of rows) lines.push([deDatum(r.measured_at), r.measured_at.slice(11, 16), Math.round(r.mg_dl), komma(toMmol(r.mg_dl)),
    OCCASION_LABELS[r.occasion], r.meal_title, r.note].map(csvField).join(';'));
  return { body: '﻿' + lines.join('\r\n') + '\r\n', filename: `blutzucker-${localIso(nowOf(ctx)).slice(0, 10)}.csv` };
}
