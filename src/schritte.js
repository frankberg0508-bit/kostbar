// Schritte je Kalendertag: ein Wert pro Tag, daraus der Zuschlag fürs Kalorienbudget.
// Gerechnet wird nur der Mehraufwand gegenüber dem Sitzen (MET minus 1), damit der
// Grundumsatz nicht doppelt zählt. Faustwert: 0,0004 kcal je Schritt und Kilogramm.
import { HttpError } from './recipes.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_SCHRITTE = 100000;
const MAX_BONUS_KCAL = 2000;
export const KCAL_JE_SCHRITT_KG = 0.0004;

function validDate(value) {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
}
const fehler = (errors) => { if (errors.length) throw new HttpError(400, 'Ungültige Eingabe', errors); };

export function ensureSchritte(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS steps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL UNIQUE,
      steps INTEGER NOT NULL DEFAULT 0 CHECK (steps >= 0),
      note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);
  // Bestehende Datenbanken nachziehen: Kommentarspalte kam später dazu.
  const spalten = db.prepare('PRAGMA table_info(steps)').all().map((c) => c.name);
  if (!spalten.includes('note')) db.exec('ALTER TABLE steps ADD COLUMN note TEXT');
}

// Ein Tag: { date, steps } — ohne Eintrag 0.
export function schritteTag(db, date) {
  ensureSchritte(db);
  const row = db.prepare('SELECT id, date, steps, note FROM steps WHERE date = ?').get(date);
  return row ? { id: row.id, date: row.date, steps: row.steps, note: row.note ?? null } : { id: null, date, steps: 0, note: null };
}

// Liste für einen Zeitraum, neueste zuerst; ohne Grenzen die letzten 30 Einträge.
export function schritteListe(db, { von, bis } = {}) {
  ensureSchritte(db);
  if (von || bis) {
    if ((von && !validDate(von)) || (bis && !validDate(bis))) fehler([{ field: 'von', message: 'Datum JJJJ-MM-TT erwartet' }]);
    return db.prepare('SELECT id, date, steps, note FROM steps WHERE date >= ? AND date <= ? ORDER BY date DESC')
      .all(von ?? '0000-01-01', bis ?? '9999-12-31');
  }
  return db.prepare('SELECT id, date, steps, note FROM steps ORDER BY date DESC LIMIT 30').all();
}

// Ein Eintrag je Tag: derselbe Tag ersetzt den alten Wert.
export function putSchritte(db, body = {}) {
  ensureSchritte(db);
  const date = body?.date;
  const errors = [];
  if (!validDate(date)) errors.push({ field: 'date', message: 'Datum JJJJ-MM-TT erwartet' });
  const steps = Number(body?.steps);
  if (!Number.isFinite(steps) || steps < 0 || !Number.isInteger(steps)) errors.push({ field: 'steps', message: 'Ganze Schrittzahl erwartet' });
  if (Number.isInteger(steps) && steps > MAX_SCHRITTE) errors.push({ field: 'steps', message: `Höchstens ${MAX_SCHRITTE} Schritte` });
  fehler(errors);
  const note = body?.note == null ? null : String(body.note).trim().slice(0, 200) || null;
  db.prepare(`INSERT INTO steps(date, steps, note, updated_at) VALUES (?, ?, ?, datetime('now'))
    ON CONFLICT(date) DO UPDATE SET steps = excluded.steps, note = excluded.note, updated_at = excluded.updated_at`)
    .run(date, steps, note);
  return schritteTag(db, date);
}

export function deleteSchritte(db, date) {
  ensureSchritte(db);
  if (!validDate(date)) throw new HttpError(400, 'Datum JJJJ-MM-TT erwartet');
  if (!db.prepare('DELETE FROM steps WHERE date = ?').run(date).changes) throw new HttpError(404, 'Eintrag nicht gefunden');
  return { ok: true };
}

// Zuschlag in kcal, gedeckelt — schützt vor Tippfehlern wie 99000 Schritten.
// Ohne echtes Gewicht gibt es keinen erfundenen 30-kg-Bonus.
export function schrittBonus(schritte, gewichtKg) {
  const s = Math.min(MAX_SCHRITTE, Math.max(0, Math.round(Number(schritte) || 0)));
  const kg = Number(gewichtKg);
  if (!s || !Number.isFinite(kg) || kg <= 0) return 0;
  return Math.min(MAX_BONUS_KCAL, Math.round(s * Math.min(300, kg) * KCAL_JE_SCHRITT_KG));
}
