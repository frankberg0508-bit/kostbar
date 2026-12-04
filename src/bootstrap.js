// G3: Ein Befehl startet die App. Beim ersten Start werden die Startrezepte angelegt und der Katalog aus
// KATALOG_DIR importiert. Beide Schritte werden getrennt über einen Vermerk in `settings` gesteuert: Wer vorher
// `npm run seed` oder `npm run import` ausgeführt hat, bekommt den jeweils anderen Teil trotzdem. Ein Fehler beim
// Import setzt den Vermerk nicht — der nächste Start versucht es erneut.
import { existsSync } from 'node:fs';
import { seedRecipes } from './seed.js';
import { importKatalog, formatReport } from './katalog.js';

export const istLeer = (db) => db.prepare('SELECT COUNT(*) AS c FROM recipes').get().c === 0;

const erledigt = (db, key) => db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value === '1';
const vermerke = (db, key) =>
  db.prepare(`INSERT INTO settings(key,value) VALUES (?, '1') ON CONFLICT(key) DO UPDATE SET value='1'`).run(key);

export function erststart(db, katalogDir, log = () => {}) {
  const ergebnis = { seeded: false, katalog: null };
  if (!erledigt(db, 'seed_done')) {
    const { added } = seedRecipes(db);
    vermerke(db, 'seed_done');
    ergebnis.seeded = true;
    log(`Erster Start: ${added} Startrezepte angelegt.`);
  }
  if (!erledigt(db, 'katalog_done')) {
    if (!katalogDir || !existsSync(katalogDir)) {
      log('Kein Katalog-Ordner gefunden — die App läuft mit den Startrezepten.');
    } else {
      ergebnis.katalog = importKatalog(db, katalogDir);
      vermerke(db, 'katalog_done');
      log(formatReport(ergebnis.katalog).trimEnd());
    }
  }
  return ergebnis;
}
