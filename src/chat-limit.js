// Tageslimit für KI-Anfragen (Chat, Etikett-Scan, Foto-Schätzung).
// Gezählt wird eine Zeile je Datum — ab Mitternacht beginnt der Zähler von selbst wieder bei null.
import { HttpError } from './recipes.js';
import { settingsLesen, settingsSchreiben } from './settings.js';

export const CHAT_LIMIT = Number(process.env.CHAT_LIMIT ?? 120);

function limitGueltig(limit) {
  return Number.isInteger(limit) && limit >= 0 && limit <= 100000;
}

export function limitSetzen(db, limit) {
  if (!limitGueltig(limit)) throw new HttpError(400, 'Das Tageslimit muss eine ganze Zahl zwischen 0 und 100000 sein.');
  settingsSchreiben(db, 'chat.limit', limit);
  return { limit };
}

function limitFehler(limit) {
  const jetzt = new Date();
  const mitternacht = new Date(Date.UTC(jetzt.getUTCFullYear(), jetzt.getUTCMonth(), jetzt.getUTCDate() + 1, 0, 0, 0));
  const stunden = Math.max(1, Math.ceil((mitternacht - jetzt) / 3600000));
  return new HttpError(429, `Du hast dein Tageslimit von ${limit} KI-Anfragen verbraucht. In ${stunden} Stunden ist es wieder frei.`);
}

// Stand ohne Ausnahme: für die Anzeige in der Oberfläche (auch bei 0 noch 200).
export function limitStand(db, datum) {
  const konfiguriert = settingsLesen(db, 'chat.limit');
  const limit = limitGueltig(konfiguriert) ? konfiguriert : CHAT_LIMIT;
  const zeile = db.prepare('SELECT anzahl FROM chat_nutzung WHERE datum=?').get(datum);
  const benutzt = Number(zeile?.anzahl) || 0;
  return { limit, benutzt, rest: Math.max(0, limit - benutzt) };
}

export function limitPruefen(db, datum) {
  const { limit, benutzt, rest } = limitStand(db, datum);
  if (benutzt >= limit) throw limitFehler(limit);
  return { limit, anzahl: benutzt, rest };
}

// S-10: Kontingent vor dem Modellaufruf reservieren. Prüfen und Hochzählen laufen ohne await
// in einem Zug; parallele Anfragen können deshalb nicht alle an der Prüfung vorbeikommen.
export function limitReservieren(db, datum) {
  const { limit, anzahl, rest } = limitPruefen(db, datum);
  db.prepare(`INSERT INTO chat_nutzung(datum,anzahl) VALUES (?,1)
    ON CONFLICT(datum) DO UPDATE SET anzahl = anzahl + 1`).run(datum);
  return { limit, anzahl: anzahl + 1, rest: Math.max(0, rest - 1) };
}

// Bleibt für Aufrufer, die nur nachträglich zählen wollen (Altbestand, Tests).
export function limitZaehlen(db, datum) {
  db.prepare(`INSERT INTO chat_nutzung(datum,anzahl) VALUES (?,1)
    ON CONFLICT(datum) DO UPDATE SET anzahl = anzahl + 1`).run(datum);
}
