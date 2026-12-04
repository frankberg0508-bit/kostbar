// Datenbankzugriff für das optionale Gewichtsmodul. Die reine Glättung und Validierung liegt in progress.js.
import { HttpError } from './recipes.js';
import { validateWeightEntry, weightSummary } from './progress.js';
import { currentUserId } from './user-context.js';

const DAY_MS = 86400000;
const isoAddDays = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * DAY_MS).toISOString().slice(0, 10);
const today = (ctx) => ctx?.today ?? (ctx?.now ? new Date(ctx.now).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10));

export function getWeight(db, query = {}, ctx = {}) {
  const userId = ctx?.userId ?? currentUserId(db);
  const q = query ?? {};
  const end = q.end ?? today(ctx);
  const from = q.from ?? isoAddDays(end, -365);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || from > end)
    throw new HttpError(400, 'Ungültiger Zeitraum', [{ field: 'from', message: 'gültigen Zeitraum JJJJ-MM-TT … JJJJ-MM-TT erwartet' }]);
  const entries = db.prepare(`SELECT id,date,weight_kg,body_fat_pct,note,created_at FROM weight_entries
    WHERE user_id=? AND date>=? AND date<=? ORDER BY date`).all(userId, from, end);
  return { from, to: end, entries, summary: weightSummary(entries) };
}

// Neuestes Gewicht bis einschließlich eines Tages. Die Ziele und der Agent
// lesen das Gewicht hier — nicht aus einem Profilfeld.
export function latestWeight(db, { userId = null, date = null } = {}) {
  const uid = userId ?? currentUserId(db);
  const row = db.prepare(`SELECT date, weight_kg, body_fat_pct, note FROM weight_entries
    WHERE user_id=? ${date ? 'AND date<=?' : ''}
    ORDER BY date DESC LIMIT 1`).get(...(date ? [uid, date] : [uid]));
  return row ?? null;
}

export function putWeight(db, body = {}, ctx = {}) {
  const userId = ctx?.userId ?? currentUserId(db);
  const e = validateWeightEntry(body, { today: today(ctx) });
  const bedingt = Object.hasOwn(body, 'expected_entry');
  const erwartet = body.expected_entry;
  const vergleichsfelder = ['id', 'date', 'weight_kg', 'body_fat_pct', 'note', 'created_at'];
  if (bedingt && erwartet !== null && (typeof erwartet !== 'object' || Array.isArray(erwartet)
      || !vergleichsfelder.every(feld => Object.hasOwn(erwartet, feld))
      || !Number.isSafeInteger(erwartet.id) || erwartet.id <= 0 || typeof erwartet.date !== 'string'
      || !Number.isFinite(erwartet.weight_kg)
      || (erwartet.body_fat_pct !== null && !Number.isFinite(erwartet.body_fat_pct))
      || (erwartet.note !== null && typeof erwartet.note !== 'string') || typeof erwartet.created_at !== 'string')) {
    throw new HttpError(400, 'Ungültiger erwarteter Gewichtseintrag');
  }
  let result;
  if (bedingt && erwartet !== null) {
    // Vergleich und Schreiben sind ein SQL-Schritt: parallele Änderungen bleiben erhalten.
    result = db.prepare(`UPDATE weight_entries SET weight_kg=?, body_fat_pct=?, note=?
      WHERE user_id=? AND date=? AND ${vergleichsfelder.map(feld => `${feld} IS ?`).join(' AND ')}`)
      .run(e.weight_kg, e.body_fat_pct, e.note, userId, e.date, ...vergleichsfelder.map(feld => erwartet[feld]));
  } else {
    result = db.prepare(`INSERT INTO weight_entries(user_id,date,weight_kg,body_fat_pct,note,created_at)
      VALUES (?,?,?,?,?,datetime('now')) ON CONFLICT(user_id,date)
      ${bedingt ? 'DO NOTHING' : `DO UPDATE SET weight_kg=excluded.weight_kg,
        body_fat_pct=excluded.body_fat_pct, note=excluded.note`}`).run(
      userId, e.date, e.weight_kg, e.body_fat_pct, e.note,
    );
  }
  if (bedingt && !result.changes) {
    throw new HttpError(409, 'Der Gewichtseintrag wurde inzwischen geändert. Bitte erneut laden.');
  }
  return getWeight(db, { end: e.date }, { ...ctx, userId });
}

export function deleteWeight(db, date, ctx = {}) {
  const userId = ctx?.userId ?? currentUserId(db);
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date))
    throw new HttpError(400, 'Ungültiges Datum', [{ field: 'date', message: 'JJJJ-MM-TT erwartet' }]);
  const info = db.prepare('DELETE FROM weight_entries WHERE user_id=? AND date=?').run(userId, date);
  if (!info.changes) throw new HttpError(404, 'Gewichtseintrag nicht gefunden');
  return { ok: true, ...getWeight(db, { end: date }, { ...ctx, userId }) };
}
