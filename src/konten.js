// Zentrale Konten-Datenbank in User/user.db.
// Sie hält nur die Anmeldung: Name, Ordner-Slug, Passwort-Hash und Einladungen.
// Die persönlichen Daten jedes Kontos liegen weiter in User/<slug>/daten.db.
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

// Tests und der Serverstart können die Konten-DB isolieren; im Betrieb bleibt es User/user.db.
export const KONTEN_DB = process.env.KONTEN_DB
  ? resolve(process.env.KONTEN_DB)
  : join(fileURLToPath(new URL('..', import.meta.url)), 'User', 'user.db');

export function oeffneKontenDb(pfad = KONTEN_DB) {
  mkdirSync(dirname(pfad), { recursive: true });
  const db = new DatabaseSync(pfad);
  db.exec(`
    CREATE TABLE IF NOT EXISTS konten (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      passwort_hash TEXT NOT NULL,
      angelegt_am TEXT NOT NULL DEFAULT (datetime('now')),
      letzter_login TEXT,
      email TEXT,
      google_sub TEXT,
      gesperrt INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS einladungen (
      token TEXT PRIMARY KEY,
      name TEXT,
      gueltig_bis TEXT NOT NULL,
      benutzt_am TEXT,
      angelegt_am TEXT NOT NULL DEFAULT (datetime('now')),
      konto_name TEXT
    );
    CREATE TABLE IF NOT EXISTS app_anmelde_codes (
      code_hash TEXT PRIMARY KEY,
      konto_id INTEGER NOT NULL,
      gueltig_bis TEXT NOT NULL,
      benutzt_am TEXT,
      angelegt_am TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_konten_slug ON konten(slug);
    CREATE INDEX IF NOT EXISTS idx_app_anmelde_codes_bis ON app_anmelde_codes(gueltig_bis);
    CREATE INDEX IF NOT EXISTS idx_einladungen_bis ON einladungen(gueltig_bis);
  `);
  const spalten = db.prepare('PRAGMA table_info(konten)').all().map((c) => c.name);
  if (!spalten.includes('email')) db.exec('ALTER TABLE konten ADD COLUMN email TEXT');
  if (!spalten.includes('google_sub')) db.exec('ALTER TABLE konten ADD COLUMN google_sub TEXT');
  const einladungSpalten = db.prepare('PRAGMA table_info(einladungen)').all().map((c) => c.name);
  if (!einladungSpalten.includes('konto_name')) db.exec('ALTER TABLE einladungen ADD COLUMN konto_name TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_konten_google ON konten(google_sub)');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_konten_email ON konten(email)');
  return db;
}

export function kontenAnzahl(pfad = KONTEN_DB) {
  if (!existsSync(pfad)) return 0;
  const db = oeffneKontenDb(pfad);
  try { return Number(db.prepare('SELECT COUNT(*) AS n FROM konten').get()?.n) || 0; }
  finally { db.close(); }
}
