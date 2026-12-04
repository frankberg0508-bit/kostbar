// Tagesnotizen: eine Notiz je Kalendertag (JJJJ-MM-TT).
import { HttpError } from './recipes.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ZEICHEN = 2000;

function validDate(value) {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
}

const fehler = (errors) => { if (errors.length) throw new HttpError(400, 'Ungültige Eingabe', errors); };

export function ensureNotizen(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS day_notes (
      date TEXT PRIMARY KEY,
      text TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);
}

export function getNotiz(db, date) {
  const errors = [];
  if (!validDate(date)) errors.push({ field: 'date', message: 'Datum JJJJ-MM-TT erwartet' });
  fehler(errors);
  const row = db.prepare('SELECT date, text FROM day_notes WHERE date = ?').get(date);
  return { date, text: row?.text ?? '' };
}

export function putNotiz(db, body = {}) {
  const date = body?.date;
  const errors = [];
  if (!validDate(date)) errors.push({ field: 'date', message: 'Datum JJJJ-MM-TT erwartet' });
  if (body?.text != null && typeof body.text !== 'string') errors.push({ field: 'text', message: 'Text erwartet' });
  fehler(errors);
  const text = String(body?.text ?? '').slice(0, MAX_ZEICHEN);
  db.prepare(`INSERT INTO day_notes(date, text, updated_at) VALUES (?, ?, datetime('now'))
    ON CONFLICT(date) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at`).run(date, text);
  return getNotiz(db, date);
}
