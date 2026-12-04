import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { CHAT_LIMIT, limitSetzen, limitStand, limitPruefen, limitReservieren, limitZaehlen } from '../src/chat-limit.js';

const HEUTE = '2026-11-30';
const MORGEN = '2026-12-01';

test('Neue und bestehende Konten ohne Einstellung verwenden das bisherige Limit', () => {
  const db = openDb(':memory:');
  try {
    assert.deepEqual(limitStand(db, HEUTE), { limit: CHAT_LIMIT, benutzt: 0, rest: CHAT_LIMIT });
    limitZaehlen(db, HEUTE);
    assert.deepEqual(limitStand(db, HEUTE), { limit: CHAT_LIMIT, benutzt: 1, rest: Math.max(0, CHAT_LIMIT - 1) });
    assert.equal(db.prepare("SELECT value FROM settings WHERE key='chat.limit'").get(), undefined);
  } finally { db.close(); }
});

test('Nutzerlimit bleibt nach erneutem Öffnen erhalten und ist je Datenbank getrennt', () => {
  const root = mkdtempSync(join(tmpdir(), 'kostbar-limit-'));
  const pfad = join(root, 'daten.db');
  let db = openDb(pfad);
  const andere = openDb(':memory:');
  try {
    assert.deepEqual(limitSetzen(db, 17), { limit: 17 });
    assert.equal(db.prepare("SELECT value FROM settings WHERE key='chat.limit'").get().value, '17');
    limitReservieren(db, HEUTE);
    db.close();
    db = openDb(pfad);
    assert.deepEqual(limitStand(db, HEUTE), { limit: 17, benutzt: 1, rest: 16 });
    assert.deepEqual(limitStand(andere, HEUTE), { limit: CHAT_LIMIT, benutzt: 0, rest: CHAT_LIMIT });
  } finally {
    db.close();
    andere.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('Ungültige gespeicherte Werte verwenden den Fallback', () => {
  const db = openDb(':memory:');
  try {
    const schreiben = db.prepare("INSERT INTO settings(key,value) VALUES ('chat.limit',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value");
    for (const wert of ['kaputt', 'null', 'true', '"12"', '-1', '1.5', '100001', '{}', '[]']) {
      schreiben.run(wert);
      assert.deepEqual(limitStand(db, HEUTE), { limit: CHAT_LIMIT, benutzt: 0, rest: CHAT_LIMIT }, wert);
    }
  } finally { db.close(); }
});

test('Setzen akzeptiert nur ganze Zahlen im erlaubten Bereich und erhält den Verbrauch', () => {
  const db = openDb(':memory:');
  try {
    limitSetzen(db, 9);
    limitZaehlen(db, HEUTE);
    for (const wert of [undefined, null, true, false, '5', '', [], {}, -1, 1.5, 100001, NaN, Infinity]) {
      assert.throws(() => limitSetzen(db, wert), e => e.status === 400);
      assert.deepEqual(limitStand(db, HEUTE), { limit: 9, benutzt: 1, rest: 8 });
    }
    limitSetzen(db, 100000);
    assert.deepEqual(limitStand(db, HEUTE), { limit: 100000, benutzt: 1, rest: 99999 });
  } finally { db.close(); }
});

test('Limit null Anfragen blockiert bereits die erste Reservierung', () => {
  const db = openDb(':memory:');
  try {
    limitSetzen(db, 0);
    assert.deepEqual(limitStand(db, HEUTE), { limit: 0, benutzt: 0, rest: 0 });
    for (const pruefen of [limitPruefen, limitReservieren]) {
      assert.throws(() => pruefen(db, HEUTE), e => e.status === 429 && /Tageslimit von 0 KI-Anfragen/.test(e.message));
    }
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM chat_nutzung').get().n, 0);
  } finally { db.close(); }
});

test('Reservierungen zählen bis zum Nutzerlimit und beginnen am nächsten Tag neu', () => {
  const db = openDb(':memory:');
  try {
    limitSetzen(db, 2);
    assert.deepEqual(limitPruefen(db, HEUTE), { limit: 2, anzahl: 0, rest: 2 });
    assert.deepEqual(limitReservieren(db, HEUTE), { limit: 2, anzahl: 1, rest: 1 });
    assert.deepEqual(limitReservieren(db, HEUTE), { limit: 2, anzahl: 2, rest: 0 });
    assert.throws(() => limitReservieren(db, HEUTE), e => e.status === 429 && /Tageslimit von 2 KI-Anfragen/.test(e.message));
    assert.deepEqual(limitStand(db, HEUTE), { limit: 2, benutzt: 2, rest: 0 });
    assert.deepEqual(limitReservieren(db, MORGEN), { limit: 2, anzahl: 1, rest: 1 });
    assert.equal(limitStand(db, HEUTE).benutzt, 2);
  } finally { db.close(); }
});

test('Senken und Erhöhen ändern den Tagesverbrauch nie', () => {
  const db = openDb(':memory:');
  try {
    limitSetzen(db, 3);
    limitReservieren(db, HEUTE);
    limitReservieren(db, HEUTE);
    limitSetzen(db, 1);
    assert.deepEqual(limitStand(db, HEUTE), { limit: 1, benutzt: 2, rest: 0 });
    assert.throws(() => limitReservieren(db, HEUTE), e => e.status === 429 && /Tageslimit von 1 KI-Anfragen/.test(e.message));
    limitSetzen(db, 4);
    assert.deepEqual(limitStand(db, HEUTE), { limit: 4, benutzt: 2, rest: 2 });
    assert.deepEqual(limitReservieren(db, HEUTE), { limit: 4, anzahl: 3, rest: 1 });
    limitSetzen(db, 0);
    assert.deepEqual(limitStand(db, HEUTE), { limit: 0, benutzt: 3, rest: 0 });
  } finally { db.close(); }
});

test('CHAT_LIMIT aus der Umgebung bleibt Fallback für alte Konten', () => {
  const code = `
    import { openDb } from './src/db.js';
    import { CHAT_LIMIT, limitStand, limitReservieren } from './src/chat-limit.js';
    const db = openDb(':memory:');
    const stand = limitStand(db, '2026-11-30');
    const reserviert = limitReservieren(db, '2026-11-30');
    db.close();
    console.log(JSON.stringify({ limit: CHAT_LIMIT, stand, reserviert }));
  `;
  const lauf = spawnSync(process.execPath, ['--input-type=module', '--eval', code], {
    cwd: new URL('..', import.meta.url), env: { ...process.env, CHAT_LIMIT: '7' }, encoding: 'utf8',
  });
  assert.equal(lauf.status, 0, lauf.stderr);
  assert.deepEqual(JSON.parse(lauf.stdout.trim()), {
    limit: 7, stand: { limit: 7, benutzt: 0, rest: 7 }, reserviert: { limit: 7, anzahl: 1, rest: 6 },
  });
});
