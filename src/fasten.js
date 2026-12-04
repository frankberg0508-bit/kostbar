// Intervallfasten als fester Tagesplan: Startzeit und Stunden gelten jeden Tag.
// Die Berechnung, ob gerade gefastet wird, macht der Browser — nur er kennt die Zeitzone.
import { HttpError } from './recipes.js';

const PLAN_KEY = 'fasten_plan';
const MAX_STUNDEN = 48;

const uhr = (value) => {
  if (typeof value !== 'string') return null;
  const m = value.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
};

export function getFastenPlan(db) {
  let row;
  try { row = db.prepare("SELECT value FROM settings WHERE key=?").get(PLAN_KEY); } catch { return null; }
  if (!row) return null;
  try {
    const p = JSON.parse(row.value);
    const start = uhr(p?.start);
    const hours = Number(p?.hours);
    if (!start || !Number.isFinite(hours) || hours <= 0 || hours > MAX_STUNDEN) return null;
    return { start, hours };
  } catch { return null; }
}

export function setFastenPlan(db, body = {}) {
  const start = uhr(body?.start);
  const hours = Number(body?.hours);
  const errors = [];
  if (!start) errors.push({ field: 'start', message: 'Startzeit als HH:MM erwartet' });
  if (!Number.isFinite(hours) || hours <= 0 || hours > MAX_STUNDEN) errors.push({ field: 'hours', message: `Stunden 1 … ${MAX_STUNDEN} erwartet` });
  if (errors.length) throw new HttpError(400, 'Ungültige Eingabe', errors);
  const wert = JSON.stringify({ start, hours });
  db.prepare(`INSERT INTO settings(key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(PLAN_KEY, wert);
  return { start, hours };
}

export function deleteFastenPlan(db) {
  db.prepare('DELETE FROM settings WHERE key=?').run(PLAN_KEY);
  return { ok: true };
}

// Kompatibilität: alte Aufrufer bekommen einen Status im alten Format.
export function fastenStatus(db) {
  const plan = getFastenPlan(db);
  return plan ? { aktiv: false, plan, start: plan.start, ziel_stunden: plan.hours } : { aktiv: false, plan: null };
}
