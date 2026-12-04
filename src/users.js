// Benutzerordner: ein Ordner je Benutzer unter User/<slug>/.
// Der Ordner wird aus User/.template kopiert; Profil und Einstellungen entstehen
// direkt in der persönlichen daten.db. Der Katalog bleibt davon unberührt.
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { openDb, KATALOG_TABELLEN, FTS_TABELLEN } from './db.js';
import { KONTEN_DB, oeffneKontenDb } from './konten.js';
import { deleteAccount } from './person.js';
import { chatDbSchliessen } from './chat-db.js';
import { pfadeFuer } from './profil-datei.js';
import { agentConfig } from './agent/config.js';

export const USER_ROOT = process.env.KOSTBAR_USER_ROOT
  ? resolve(process.env.KOSTBAR_USER_ROOT)
  : join(fileURLToPath(new URL('..', import.meta.url)), 'User');

export function benutzerSlug(name) {
  return String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function benutzerListe(root = USER_ROOT) {
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter(e => e.isDirectory() && !e.name.startsWith('.'))
    .map(e => {
      let name = e.name;
      const dbPfad = join(root, e.name, 'daten.db');
      if (existsSync(dbPfad)) {
        try {
          const db = new DatabaseSync(dbPfad, { readOnly: true });
          try { name = db.prepare('SELECT name FROM users WHERE id=1').get()?.name || name; }
          finally { db.close(); }
        } catch { /* alte/defekte DB: Ordnername bleibt */ }
      }
      return { slug: e.name, name, datenbank: existsSync(dbPfad) };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

function rechteSetzen(pfad) {
  // 770/660 statt 777/666. Scheitert das Setzen (z. B. fremde Dateien aus einer Altinstallation),
  // läuft das Anlegen trotzdem weiter — Rechte sind Beiwerk, der Benutzerordner zählt.
  try {
    const info = statSync(pfad);
    if (info.isDirectory()) {
      try { chmodSync(pfad, 0o770); } catch { /* still weiter */ }
      for (const kind of readdirSync(pfad)) rechteSetzen(join(pfad, kind));
    } else {
      try { chmodSync(pfad, 0o660); } catch { /* still weiter */ }
    }
  } catch { /* nicht abbrechen */ }
}

export function benutzerAnlegen(name, { root = USER_ROOT, vorlage = join(root, '.template'), slug: slugWahl = null } = {}) {
  const anzeige = String(name ?? '').trim();
  if (!anzeige) throw new Error('Name fehlt');
  // Der Anzeigename darf doppelt vorkommen; der Ordner-Slug muss eindeutig sein.
  const slug = slugWahl ? benutzerSlug(slugWahl) : benutzerSlug(anzeige);
  if (!slug) throw new Error(`Aus "${anzeige}" lässt sich kein Ordnername bilden`);
  if (!existsSync(vorlage)) throw new Error(`Vorlage fehlt: ${vorlage}`);
  const ziel = join(root, slug);
  if (existsSync(ziel)) throw new Error(`Benutzer "${anzeige}" gibt es schon (User/${slug})`);

  cpSync(vorlage, ziel, { recursive: true });

  // Profil nur in der Datenbank; keine profil.json/einstellungen.json mehr.
  const agentZiel = join(ziel, 'agent');
  mkdirSync(agentZiel, { recursive: true });

  const dbPfad = join(ziel, 'daten.db');
  const db = openDb(dbPfad);
  // Die persönliche Datei braucht keine Katalogtabellen. Sie werden beim Serverstart ausgeblendet
  // und über die gemeinsame, für Produktdaten schreibbare katalog.db gelesen.
  for (const tabelle of [...KATALOG_TABELLEN, ...FTS_TABELLEN]) {
    try { db.exec(`DROP TABLE IF EXISTS main."${tabelle}"`); } catch { /* FTS-Modul evtl. nicht vorhanden */ }
  }
  db.prepare('UPDATE users SET name=? WHERE id=1').run(anzeige);
  db.prepare(`INSERT INTO user_profiles(user_id,data_json) VALUES (1,?)
    ON CONFLICT(user_id) DO UPDATE SET data_json=excluded.data_json`).run(JSON.stringify({ name: anzeige }));
  db.prepare(`INSERT INTO settings(key,value) VALUES ('current_user_id','1')
              ON CONFLICT(key) DO UPDATE SET value='1'`).run();
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  db.close();

  // Agent-Arbeitsumgebung sofort anlegen: config.json, skills/ und eingang/.
  // Sonst entstehen sie erst beim ersten Chat — zu spät für den Eingang-Ordner.
  agentConfig(pfadeFuer(ziel));

  rechteSetzen(ziel);
  return { slug, pfad: ziel, datenbank: dbPfad, name: anzeige };
}

// Nur echte Konten-Slugs: keine Punkt-Ordner (.template), keine Pfadanteile, keine Verschachtelung.
function kontoSlug(slug) {
  const s = String(slug ?? '').trim();
  if (!s || s.startsWith('.') || s.includes('/') || s.includes('\\')) return null;
  return s === benutzerSlug(s) ? s : null;
}

// Konto vollständig löschen: persönliche Datenbank, Benutzerordner samt agent/
// (chat.db, skills, Transport) und Kontenzeile in User/user.db.
// Ohne slug wird der Slug über die Konto-ID gesucht.
// Gibt zurück, was tatsächlich entfernt wurde, damit die Route eine ehrliche Antwort geben kann.
export function kontoLoeschen(db, { userId, slug = null, kontoId = null, root = USER_ROOT, kontenDbPfad = KONTEN_DB } = {}) {
  let zielSlug = kontoSlug(slug);
  let kontenZeileGeloescht = false;
  let kontenDb = null;
  try {
    kontenDb = oeffneKontenDb(kontenDbPfad);
    if (!zielSlug && kontoId != null) {
      zielSlug = kontoSlug(kontenDb.prepare('SELECT slug FROM konten WHERE id=?').get(kontoId)?.slug);
    }

    // Erst Daten und Ordner, dann die Kontenzeile: schlägt das Aufräumen fehl, bleibt der
    // Zugang für einen zweiten Versuch bestehen statt einen verwaisten Datenordner zu hinterlassen.
    const daten = deleteAccount(db, userId);

    let ordner = null;
    let ordnerGeloescht = false;
    if (zielSlug) {
      ordner = join(root, zielSlug);
      const wurzel = resolve(root);
      const ziel = resolve(ordner);
      // Niemals User/ selbst, niemals .template, niemals tiefer als eine Ebene.
      const sicher = ziel !== wurzel && dirname(ziel) === wurzel && !zielSlug.startsWith('.');
      if (sicher && existsSync(ziel)) {
        try {
          chatDbSchliessen(join(ziel, 'agent', 'chat.db'));
          rmSync(ziel, { recursive: true, force: true });
          ordnerGeloescht = true;
        } catch { ordnerGeloescht = false; }
      }
    }

    if (zielSlug) {
      const weg = kontenDb.prepare('DELETE FROM konten WHERE slug=?').run(zielSlug);
      kontenZeileGeloescht = Number(weg.changes) > 0;
    }

    return {
      geloescht: true,
      userId: daten.userId,
      slug: zielSlug,
      ordner,
      ordnerGeloescht,
      kontenZeileGeloescht,
      tabellen: daten.tabellen,
    };
  } finally {
    try { kontenDb?.close(); } catch { /* schon zu */ }
  }
}
