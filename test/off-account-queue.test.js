import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { oeffneKontenDb } from '../src/konten.js';
import { saveOffProduct } from '../src/katalog.js';
import { OffError } from '../src/off-client.js';
import { processAccountQueues } from '../src/off-queue.js';

const createAccount = (root, catalog, slug, barcode) => {
  const db = openDb(join(root, slug, 'daten.db'), { katalog: catalog });
  saveOffProduct(db, { barcode, name: slug, source: 'eigen', kcal: 100, carbs: 10, protein: 6, fat: 4 });
  db.prepare("INSERT INTO off_uploads (barcode,status,attempts) VALUES (?,'waiting',0)").run(barcode);
  return db;
};

test('OFF-Intervalle bearbeiten aktive Konto-DBs, wiederholen Fehler und lassen offene Handles erhalten', async () => {
  const root = mkdtempSync(join(tmpdir(), 'kostbar-account-queue-'));
  const userRoot = join(root, 'users');
  const catalog = join(root, 'catalog.db');
  const kontenPfad = join(root, 'konten.db');
  const ids = { standard: '4000000000101', anna: '4000000000102', ben: '4000000000103', blocked: '4000000000104' };
  openDb(catalog).close();
  const standard = createAccount(userRoot, catalog, 'standard', ids.standard);
  const anna = createAccount(userRoot, catalog, 'anna', ids.anna);
  const ben = createAccount(userRoot, catalog, 'ben', ids.ben);
  const blocked = createAccount(userRoot, catalog, 'blocked', ids.blocked);
  const konten = oeffneKontenDb(kontenPfad);
  const add = konten.prepare('INSERT INTO konten (name,slug,passwort_hash,gesperrt) VALUES (?,?,?,?)');
  for (const slug of ['standard', 'anna', 'kaputt', 'ben', 'fehlend', '../ungueltig']) add.run(slug, slug, '', 0);
  add.run('blocked', 'blocked', '', 1);
  konten.close();
  mkdirSync(join(userRoot, 'kaputt'));
  writeFileSync(join(userRoot, 'kaputt', 'daten.db'), 'keine SQLite-Datenbank');
  anna.prepare("UPDATE off_uploads SET status='error', attempts=1, last_error='Netzfehler'").run();
  let failAnna = true;
  const sends = [];
  const errors = [];
  const offClient = { hasCredentials: true, exists: async () => false,
    uploadProduct: async product => {
      sends.push(product.barcode);
      if (product.barcode === ids.anna && failAnna) throw new OffError('vorübergehend nicht erreichbar');
    }, uploadPhotos: async () => {} };
  const options = { katalogDb: catalog, userRoot, kontenPfad, offClient, onError: (error, slug) => errors.push(slug) };
  const status = db => db.prepare('SELECT status,attempts FROM off_uploads').get();
  try {
    await Promise.all([processAccountQueues(standard, options), processAccountQueues(standard, options)]);
    assert.equal(status(standard).status, 'shared');
    assert.equal(status(ben).status, 'shared');
    assert.equal(status(anna).status, 'error');
    assert.ok(status(anna).attempts >= 2);
    assert.equal(status(blocked).status, 'waiting');
    assert.equal(existsSync(join(userRoot, 'fehlend')), false);
    assert.ok(errors.includes('kaputt'));
    assert.equal(sends.filter(id => id === ids.standard).length, 1, 'Standardkonto wird über den realen Pfad nicht doppelt verarbeitet');
    assert.equal(sends.filter(id => id === ids.ben).length, 1, 'parallele Läufe laden erfolgreiche Produkte nicht doppelt');
    failAnna = false;
    await processAccountQueues(standard, options);
    assert.equal(status(anna).status, 'shared');
    assert.equal(status(blocked).status, 'waiting');
    assert.equal(anna.prepare('SELECT 1 AS value').get().value, 1, 'bestehende API-Verbindung bleibt geöffnet');
    assert.equal(standard.prepare('SELECT 1 AS value').get().value, 1);
  } finally {
    for (const db of [standard, anna, ben, blocked]) db.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('ohne OFF-Zugang wird keine Konto-DB geöffnet oder angelegt', async () => {
  const db = openDb(':memory:');
  try {
    const result = await processAccountQueues(db, { userRoot: 'nicht-vorhanden', kontenPfad: 'nicht-vorhanden/user.db', offClient: { hasCredentials: false } });
    assert.deepEqual(result, []);
  } finally { db.close(); }
});
