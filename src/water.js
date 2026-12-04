import { HttpError } from './recipes.js';

/** Tagesziel Trinken. Bewusst fest, kann später aus dem Profil kommen. */
export const WATER_TARGET_ML = 2000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ML = 5000;

const userOf = (db, ctx) => Number(ctx?.userId ?? 1) || 1;
const check = (errors, msg = 'Ungültige Eingabe') => { if (errors.length) throw new HttpError(400, msg, errors); };
const localIso = value => {
  const d = value instanceof Date ? value : new Date(value ?? Date.now());
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

function validDate(value) {
  if (!DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
}

export function dayWater(db, userId, date) {
  const row = db.prepare('SELECT COALESCE(SUM(ml), 0) AS ml FROM water_entries WHERE user_id = ? AND date = ?').get(userId, date);
  const ml = Number(row?.ml) || 0;
  return { date, ml, target_ml: WATER_TARGET_ML, percent: Math.min(100, Math.round(ml / WATER_TARGET_ML * 100)) };
}

/** GET /api/water?date=… oder ?from=…&to=… */
export function getWater(db, q = {}, ctx) {
  const userId = userOf(db, ctx);
  const heute = q.date && validDate(q.date) ? q.date : localIso(ctx?.now ?? new Date());
  const errors = [];
  if (q.date && !validDate(q.date)) errors.push({ field: 'date', message: 'Datum JJJJ-MM-TT erwartet' });
  if (q.from && !validDate(q.from)) errors.push({ field: 'from', message: 'Datum JJJJ-MM-TT erwartet' });
  if (q.to && !validDate(q.to)) errors.push({ field: 'to', message: 'Datum JJJJ-MM-TT erwartet' });
  check(errors);

  if (q.from || q.to) {
    const from = q.from ?? q.to, to = q.to ?? q.from;
    if (from > to) throw new HttpError(400, 'Ungültiger Bereich', [{ field: 'from', message: 'Start liegt nach dem Ende' }]);
    const rows = db.prepare(`SELECT date, SUM(ml) AS ml FROM water_entries
      WHERE user_id = ? AND date BETWEEN ? AND ? GROUP BY date`).all(userId, from, to);
    const tage = new Map(rows.map(r => [r.date, Number(r.ml) || 0]));
    const out = [];
    for (let d = from; d <= to;) {
      out.push({ date: d, ml: tage.get(d) ?? 0, target_ml: WATER_TARGET_ML });
      const next = new Date(d + 'T12:00:00'); next.setDate(next.getDate() + 1);
      const iso = localIso(next);
      if (iso === d) break;
      d = iso;
    }
    return { from, to, target_ml: WATER_TARGET_ML, days: out };
  }
  return dayWater(db, userId, heute);
}

/** POST /api/water { date?, ml } — addiert eine Zugabe; negative Werte nehmen wieder weg. */
export function addWater(db, body = {}, ctx) {
  const userId = userOf(db, ctx);
  const date = body.date ?? localIso(ctx?.now ?? new Date());
  let ml = Number(body.ml);
  const errors = [];
  if (!validDate(date)) errors.push({ field: 'date', message: 'Datum JJJJ-MM-TT erwartet' });
  if (!Number.isInteger(ml) || ml === 0 || Math.abs(ml) > MAX_ML) {
    errors.push({ field: 'ml', message: `Milliliter -${MAX_ML} … ${MAX_ML} ohne 0 erwartet` });
  }
  check(errors, 'Ungültige Trinkmenge');
  const aktuell = dayWater(db, userId, date).ml;
  ml = Math.max(-aktuell, Math.min(MAX_ML - aktuell, ml));
  if (ml === 0) return dayWater(db, userId, date);
  db.prepare('INSERT INTO water_entries(user_id, date, ml) VALUES (?, ?, ?)').run(userId, date, ml);
  return dayWater(db, userId, date);
}

/** PUT /api/water { date?, ml } — setzt den Tagesstand absolut. */
export function setWater(db, body = {}, ctx) {
  const userId = userOf(db, ctx);
  const date = body.date ?? localIso(ctx?.now ?? new Date());
  const ml = Number(body.ml);
  const errors = [];
  if (!validDate(date)) errors.push({ field: 'date', message: 'Datum JJJJ-MM-TT erwartet' });
  if (!Number.isInteger(ml) || ml < 0 || ml > MAX_ML) {
    errors.push({ field: 'ml', message: `Milliliter 0 … ${MAX_ML} erwartet` });
  }
  check(errors, 'Ungültige Trinkmenge');
  const aktuell = dayWater(db, userId, date).ml;
  const delta = ml - aktuell;
  if (delta !== 0) {
    db.prepare('INSERT INTO water_entries(user_id, date, ml) VALUES (?, ?, ?)').run(userId, date, delta);
  }
  return dayWater(db, userId, date);
}

/** DELETE /api/water?date=… — nimmt die letzte Zugabe des Tages zurück. */
export function undoWater(db, q = {}, ctx) {
  const userId = userOf(db, ctx);
  const date = q.date ?? localIso(ctx?.now ?? new Date());
  if (!validDate(date)) throw new HttpError(400, 'Ungültige Eingabe', [{ field: 'date', message: 'Datum JJJJ-MM-TT erwartet' }]);
  const row = db.prepare('SELECT id FROM water_entries WHERE user_id = ? AND date = ? ORDER BY id DESC LIMIT 1').get(userId, date);
  if (!row) throw new HttpError(404, 'Keine Trinkmenge für diesen Tag');
  db.prepare('DELETE FROM water_entries WHERE id = ?').run(row.id);
  return dayWater(db, userId, date);
}
