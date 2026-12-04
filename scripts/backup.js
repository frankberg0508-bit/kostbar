// Sicherung im laufenden Betrieb: node scripts/backup.js
// Persönliche Daten (User/<name>/daten.db) und Katalog (data/katalog.db) laufen im WAL-Modus.
// Ein einfaches Kopieren kann eine unvollständige Kopie ergeben, deshalb wird mit VACUUM INTO
// eine konsistente Momentaufnahme gezogen. Beide Dateien landen in einem gemeinsamen Ordner,
// damit ein Rückspielen immer zusammenpasst.
//   $USER_DB      persönliche Datenbank (Standard User/beispiel/daten.db)
//   $KATALOG_DB   Katalogdatei (Standard data/katalog.db)
//   $BACKUP_DIR   Zielordner (Standard data/sicherungen)
//   $BACKUP_KEEP  wie viele Sicherungen bleiben (Standard 7; ältere werden entfernt)
import '../src/env.js';
import { mkdirSync, cpSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = resolve(process.env.DATA_DIR ?? join(root, 'data'));
const userDb = resolve(process.env.USER_DB ?? join(root, 'User', 'beispiel', 'daten.db'));
const katalogDb = resolve(process.env.KATALOG_DB ?? join(dataDir, 'katalog.db'));
const backupDir = resolve(process.env.BACKUP_DIR ?? join(dataDir, 'sicherungen'));
const fotosDir = join(dataDir, 'fotos');
const behalten = Number(process.env.BACKUP_KEEP ?? 7);

const NAME = /^kostbar-\d{4}-\d{2}-\d{2}t\d{2}-\d{2}-\d{2}$/;

function aufraeumen() {
  const alt = readdirSync(backupDir).filter(n => NAME.test(n)).sort();
  for (const n of alt.slice(0, Math.max(0, alt.length - behalten))) {
    rmSync(join(backupDir, n), { recursive: true, force: true });
  }
}

function momentaufnahme(quelle, ziel) {
  const db = new DatabaseSync(quelle);
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    db.exec(`VACUUM INTO '${ziel.replace(/'/g, "''")}'`);
  } finally {
    db.close();
  }
}

function sichern() {
  for (const datei of [userDb, katalogDb]) {
    if (!existsSync(datei)) throw new Error(`Keine Datenbank unter ${datei}`);
  }
  if (!Number.isInteger(behalten) || behalten < 1) throw new Error('BACKUP_KEEP muss eine ganze Zahl ab 1 sein');
  mkdirSync(backupDir, { recursive: true });
  const name = 'kostbar-' + new Date().toISOString().slice(0, 19).replace(/:/g, '-').toLowerCase();
  const ziel = join(backupDir, name);
  if (existsSync(ziel)) throw new Error(`Sicherung ${ziel} gibt es schon`);

  mkdirSync(ziel);
  try {
    momentaufnahme(userDb, join(ziel, 'daten.db'));
    momentaufnahme(katalogDb, join(ziel, 'katalog.db'));
    let fotos = 0;
    if (existsSync(fotosDir)) {
      cpSync(fotosDir, join(ziel, 'fotos'), { recursive: true });
      fotos = readdirSync(join(ziel, 'fotos')).length;
    }
    aufraeumen();
    console.log(`Sicherung: ${ziel}`);
    console.log(`Daten: ${userDb}`);
    console.log(`Katalog: ${katalogDb}`);
    console.log(`Fotos: ${fotos}`);
  } catch (e) {
    // Keine halbe Sicherung stehen lassen, die später für voll gehalten wird.
    rmSync(ziel, { recursive: true, force: true });
    throw e;
  }
}

try {
  sichern();
} catch (e) {
  console.error('Sicherung abgebrochen: ' + e.message);
  process.exitCode = 1;
}
