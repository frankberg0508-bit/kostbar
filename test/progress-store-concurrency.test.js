import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { deleteWeight, getWeight, putWeight } from '../src/progress-store.js';

const date = '2026-11-30';
const ctx = { today: date, userId: 1 };
const initial = { date, weight_kg: 82, body_fat_pct: 20, note: 'Kommentar' };

function database(t) {
  const db = openDb(':memory:');
  t.after(() => db.close());
  return db;
}

const entry = db => getWeight(db, { from: date, end: date }, ctx).entries[0] ?? null;
const errorStatus = status => error => error.status === status;

test('Gewichtsimport mit passendem erwarteten Eintrag aktualisiert dieselbe Zeile', t => {
  const db = database(t);
  putWeight(db, initial, ctx);
  const expected = entry(db);
  putWeight(db, { ...initial, weight_kg: 81, expected_entry: expected }, ctx);
  assert.deepEqual({ ...entry(db) }, { ...expected, weight_kg: 81 });
});

test('Gewichtsimport erhält parallel geänderte Notiz, Körperfett und Gewicht', t => {
  const db = database(t);
  for (const change of [{ note: 'Neuer Kommentar' }, { body_fat_pct: 22 }, { weight_kg: 83 }]) {
    putWeight(db, initial, ctx);
    const expected = entry(db);
    putWeight(db, { ...initial, ...change }, ctx);
    const actual = entry(db);
    assert.throws(() => putWeight(db, { ...initial, weight_kg: 81, expected_entry: expected }, ctx), errorStatus(409));
    assert.deepEqual(entry(db), actual);
  }
});

test('Erwartet fehlendes Gewicht wird nur ohne konkurrierenden Eintrag angelegt', t => {
  const db = database(t);
  putWeight(db, { ...initial, expected_entry: null }, ctx);
  const actual = entry(db);
  assert.throws(() => putWeight(db, { ...initial, weight_kg: 81, expected_entry: null }, ctx), errorStatus(409));
  assert.deepEqual(entry(db), actual);
});

test('Während des Abgleichs gelöschtes Gewicht wird nicht wiederhergestellt', t => {
  const db = database(t);
  putWeight(db, initial, ctx);
  const expected = entry(db);
  deleteWeight(db, date, ctx);
  assert.throws(() => putWeight(db, { ...initial, weight_kg: 81, expected_entry: expected }, ctx), errorStatus(409));
  assert.equal(entry(db), null);
});

test('Zeilenidentität, Datum und Erstellungszeit gehören zum atomaren Gewichtsvergleich', t => {
  const db = database(t);
  putWeight(db, initial, ctx);
  const actual = entry(db);
  for (const change of [{ id: actual.id + 1 }, { date: '2026-11-29' }, { created_at: '2000-01-01 00:00:00' }]) {
    assert.throws(() => putWeight(db, { ...initial, weight_kg: 81, expected_entry: { ...actual, ...change } }, ctx), errorStatus(409));
    assert.deepEqual(entry(db), actual);
  }
});

test('Ungültige expected_entry-Typen und unvollständige Vergleichszeilen ergeben 400 ohne Änderung', t => {
  const db = database(t);
  putWeight(db, initial, ctx);
  const actual = entry(db);
  for (const expected of [undefined, false, 1, 'alt', [], {}, { ...actual, note: 7 },
    { ...actual, weight_kg: '82' }, { ...actual, id: null }]) {
    assert.throws(() => putWeight(db, { ...initial, weight_kg: 81, expected_entry: expected }, ctx), errorStatus(400));
    assert.deepEqual(entry(db), actual);
  }
});

test('Bestehende Aufrufer ohne expected_entry behalten normales Anlegen und Ersetzen', t => {
  const db = database(t);
  putWeight(db, initial, ctx);
  const actual = entry(db);
  putWeight(db, { date, weight_kg: 81 }, ctx);
  assert.deepEqual({ ...entry(db) }, { ...actual, weight_kg: 81, note: null, body_fat_pct: null });
});
