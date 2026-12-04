// Lokaler Nutzerkontext für die erste Ernährungs-App-Fassung. Weitere lokale Profile und eine spätere
// Anmeldung können dieselben user_id-Felder verwenden; die API muss dafür nur den aktiven Nutzer auflösen.
import { HttpError } from './recipes.js';

export const DEFAULT_USER_ID = 1;

export function currentUserId(db) {
  const row = db.prepare(`SELECT value FROM settings WHERE key='current_user_id'`).get();
  const id = Number(row?.value);
  if (Number.isInteger(id) && id > 0 && db.prepare('SELECT 1 FROM users WHERE id=? AND archived_at IS NULL').get(id)) return id;
  const erster = db.prepare('SELECT id FROM users WHERE archived_at IS NULL ORDER BY id LIMIT 1').get();
  return erster?.id ?? DEFAULT_USER_ID;
}

export function listUsers(db, aktivId = currentUserId(db)) {
  const active = Number(aktivId) || currentUserId(db);
  return db.prepare(`SELECT id, name, created_at, archived_at FROM users WHERE archived_at IS NULL ORDER BY id`).all()
    .map(u => ({ ...u, active: u.id === active }));
}

// S-13: In einer persönlichen Datenbank (Konto-Cookie) gibt es genau einen Nutzer. Ein Wechsel auf eine
// andere ID ist kein Einstellungswert, sondern ein Zugriff auf fremde Daten — deshalb 403.
export function setCurrentUser(db, id, ctx = null) {
  if (ctx?.konto) {
    if (Number(id) !== Number(ctx.userId)) throw new HttpError(403, 'Der aktive Nutzer lässt sich in einem Konto nicht wechseln');
    return listUsers(db, ctx.userId);
  }
  if (!Number.isInteger(id) || !db.prepare('SELECT 1 FROM users WHERE id=? AND archived_at IS NULL').get(id))
    throw new HttpError(400, 'Ungültiger Nutzer', [{ field: 'userId', message: 'Aktiver lokaler Nutzer erwartet' }]);
  db.prepare(`INSERT INTO settings(key,value) VALUES ('current_user_id',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(String(id));
  return listUsers(db, id);
}

export function userContextResponse(db, ctx = null) {
  const aktiv = ctx?.konto ? Number(ctx.userId) : currentUserId(db);
  const users = listUsers(db, aktiv);
  return { userId: aktiv, users, multiUser: users.length > 1 };
}
