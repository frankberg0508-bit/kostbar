// G3: Ein Befehl startet die App — beim ersten Start werden Datenbank, Startrezepte und Katalog angelegt.
// Danach darf ein weiterer Start nichts mehr importieren. Fehlt der Katalog-Ordner, läuft die App trotzdem.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { openDb } from '../src/db.js';
import { erststart, istLeer } from '../src/bootstrap.js';
import { seedRecipes } from '../src/seed.js';
import { importKatalog } from '../src/katalog.js';

const here = dirname(fileURLToPath(import.meta.url));
const FIX = join(here, 'fixtures', 'katalog');

test('G3 Erster Start: Startrezepte und Katalog werden angelegt, der zweite Start ändert nichts', () => {
  const db = openDb(':memory:');
  assert.equal(istLeer(db), true);
  const meldungen = [];
  const erst = erststart(db, FIX, (m) => meldungen.push(m));
  assert.equal(erst.seeded, true);
  assert.equal(meldungen.length, 2, meldungen.join(' | '));
  assert.match(meldungen[0], /Startrezepte/);
  assert.match(meldungen[1], /Katalog:/);
  const nachErstem = db.prepare('SELECT COUNT(*) c FROM recipes').get().c;
  const zutaten = db.prepare('SELECT COUNT(*) c FROM ingredients').get().c;
  assert.ok(nachErstem > 20, `Startrezepte + Katalog, waren ${nachErstem}`);
  assert.ok(zutaten > 0);
  assert.equal(istLeer(db), false);

  const zweiter = erststart(db, FIX, (m) => meldungen.push(m));
  assert.equal(zweiter.seeded, false);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM recipes').get().c, nachErstem);
  db.close();
});

test('G3 Ohne Katalog-Ordner: Startrezepte reichen, kein Fehler', () => {
  const db = openDb(':memory:');
  const meldungen = [];
  const leer = mkdtempSync(join(tmpdir(), 'mahlzeit-ohne-katalog-'));
  try {
    const r = erststart(db, join(leer, 'gibt-es-nicht'), (m) => meldungen.push(m));
    assert.equal(r.seeded, true);
    assert.equal(r.katalog, null);
    assert.match(meldungen.join(' '), /Kein Katalog-Ordner/);
    assert.ok(db.prepare('SELECT COUNT(*) c FROM recipes').get().c > 0);
    assert.equal(db.prepare('SELECT COUNT(*) c FROM ingredients').get().c, 0);
  } finally { db.close(); rmSync(leer, { recursive: true, force: true }); }
});

test('G3 Nach „npm run seed" importiert der Start den Katalog trotzdem', () => {
  const db = openDb(':memory:');
  seedRecipes(db);
  const vorher = db.prepare('SELECT COUNT(*) c FROM recipes').get().c;
  const r = erststart(db, FIX, () => {});
  assert.ok(r.katalog, 'Katalog wurde importiert');
  assert.ok(db.prepare('SELECT COUNT(*) c FROM ingredients').get().c > 0);
  assert.ok(db.prepare('SELECT COUNT(*) c FROM recipes').get().c > vorher);
  db.close();
});

test('G3 Nach „npm run import" legt der Start die Startrezepte trotzdem an', () => {
  const db = openDb(':memory:');
  importKatalog(db, FIX);
  const vorher = db.prepare('SELECT COUNT(*) c FROM recipes').get().c;
  const r = erststart(db, FIX, () => {});
  assert.equal(r.seeded, true);
  assert.ok(db.prepare('SELECT COUNT(*) c FROM recipes').get().c > vorher);
  db.close();
});

test('G3 Fehlgeschlagener Katalogimport wird beim nächsten Start erneut versucht', () => {
  const db = openDb(':memory:');
  const leer = mkdtempSync(join(tmpdir(), 'mahlzeit-kaputt-'));
  const ziel = join(leer, 'katalog');
  try {
    writeFileSync(ziel, 'kein Ordner');
    assert.throws(() => erststart(db, ziel, () => {}), /Katalog-Ordner/);
    rmSync(ziel);
    cpSync(FIX, ziel, { recursive: true });
    const r = erststart(db, ziel, () => {});
    assert.ok(r.katalog, 'zweiter Versuch importiert');
    assert.ok(db.prepare('SELECT COUNT(*) c FROM ingredients').get().c > 0);
  } finally { db.close(); rmSync(leer, { recursive: true, force: true }); }
});
