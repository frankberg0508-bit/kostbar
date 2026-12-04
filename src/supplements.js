// Nahrungsergänzung: aktive Liste je Tag mit Häkchen.
import { HttpError } from './recipes.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MIN_NAME = 3;
const MAX_NAME = 80;

function validDate(value) {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
}

const localIso = (d = new Date()) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

const fehler = (errors) => { if (errors.length) throw new HttpError(400, 'Ungültige Eingabe', errors); };

export function ensureSupplements(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS supplements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      aktiv INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS supplement_checks (
      date TEXT NOT NULL,
      supplement_id INTEGER NOT NULL,
      genommen INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(date, supplement_id)
    );
  `);
}

export function supplementsListe(db, date) {
  const errors = [];
  if (!validDate(date)) errors.push({ field: 'date', message: 'Datum JJJJ-MM-TT erwartet' });
  fehler(errors);
  const liste = db.prepare(`SELECT s.id, s.name, COALESCE(c.genommen, 0) AS genommen
    FROM supplements s
    LEFT JOIN supplement_checks c ON c.supplement_id = s.id AND c.date = ?
    WHERE s.aktiv = 1
    ORDER BY s.id`).all(date);
  return { date, liste: liste.map((r) => ({ id: r.id, name: r.name, genommen: Number(r.genommen) === 1 })) };
}

export function supplementAnlegen(db, body = {}) {
  const name = String(body?.name ?? '').trim().replace(/\s+/g, ' ');
  if (name.length < MIN_NAME || name.length > MAX_NAME) {
    throw new HttpError(400, 'Ungültige Eingabe', [{ field: 'name', message: `Name mit ${MIN_NAME} … ${MAX_NAME} Zeichen erwartet` }]);
  }
  db.prepare('INSERT INTO supplements(name, aktiv) VALUES (?, 1)').run(name);
  return supplementsListe(db, localIso());
}

// Entfernen heißt: nicht mehr aktiv. Die alten Häkchen bleiben für die Vergangenheit erhalten.
export function supplementLoeschen(db, id) {
  const nummer = Number(id);
  if (!Number.isInteger(nummer) || nummer <= 0) throw new HttpError(400, 'Ungültige Kennung');
  if (!db.prepare('UPDATE supplements SET aktiv = 0 WHERE id = ? AND aktiv = 1').run(nummer).changes) {
    throw new HttpError(404, 'Tablette nicht gefunden');
  }
  return { ok: true };
}

export function supplementToggle(db, body = {}) {
  const errors = [];
  const date = body?.date;
  if (!validDate(date)) errors.push({ field: 'date', message: 'Datum JJJJ-MM-TT erwartet' });
  const id = Number(body?.id);
  if (!Number.isInteger(id) || id <= 0) errors.push({ field: 'id', message: 'positive Ganzzahl erwartet' });
  const roh = body?.genommen;
  let genommen = null;
  if (typeof roh === 'boolean') genommen = roh ? 1 : 0;
  else if (roh === 0 || roh === 1) genommen = roh;
  else errors.push({ field: 'genommen', message: 'true/false oder 1/0 erwartet' });
  fehler(errors);
  const exists = db.prepare('SELECT 1 FROM supplements WHERE id = ? AND aktiv = 1').get(id);
  if (!exists) throw new HttpError(404, 'Supplement nicht gefunden');
  db.prepare(`INSERT INTO supplement_checks(date, supplement_id, genommen) VALUES (?, ?, ?)
    ON CONFLICT(date, supplement_id) DO UPDATE SET genommen = excluded.genommen`).run(date, id, genommen);
  return supplementsListe(db, date);
}
