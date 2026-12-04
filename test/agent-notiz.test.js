import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { ensureNotizen, getNotiz } from '../src/notizen.js';
import { TOOLS, werkzeuge } from '../src/agent/tools.js';

function bauen() {
  const db = openDb(':memory:');
  ensureNotizen(db);
  const notizLog = [];
  const ausfuehren = werkzeuge(db, {
    profil: {}, ctx: { date: '2026-11-28', today: '2026-11-28' },
    karten: [], vorratLog: { vorrat: [], einkauf: [] }, notizLog,
  });
  return { db, notizLog, ausfuehren };
}

test('notiz_schreiben steht als Werkzeug bereit', () => {
  const namen = TOOLS.map((t) => t.function.name);
  assert.ok(namen.includes('notiz_schreiben'));
  const def = TOOLS.find((t) => t.function.name === 'notiz_schreiben');
  assert.deepEqual(def.function.parameters.properties.modus.enum, ['ersetzen', 'anhaengen', 'loeschen']);
});

test('notiz_schreiben: ersetzen, anhaengen, loeschen', async () => {
  const { db, notizLog, ausfuehren } = bauen();
  try {
    let r = await ausfuehren('notiz_schreiben', { modus: 'ersetzen', text: '# Samstag' });
    assert.equal(r.ok, true);
    assert.equal(getNotiz(db, '2026-11-28').text, '# Samstag');

    r = await ausfuehren('notiz_schreiben', { modus: 'anhaengen', text: '- Wasser 2 l' });
    assert.equal(r.ok, true);
    assert.equal(getNotiz(db, '2026-11-28').text, '# Samstag\n- Wasser 2 l');

    r = await ausfuehren('notiz_schreiben', { modus: 'anhaengen', text: '   ' });
    assert.equal(getNotiz(db, '2026-11-28').text, '# Samstag\n- Wasser 2 l');

    r = await ausfuehren('notiz_schreiben', { modus: 'loeschen' });
    assert.equal(r.ok, true);
    assert.equal(getNotiz(db, '2026-11-28').text, '');
    assert.equal(notizLog.length, 4);
  } finally { db.close(); }
});

test('notiz_schreiben: ohne datum gilt der Tag aus dem Chat', async () => {
  const { db, ausfuehren } = bauen();
  try {
    await ausfuehren('notiz_schreiben', { modus: 'ersetzen', text: 'Hallo' });
    assert.equal(getNotiz(db, '2026-11-28').text, 'Hallo');
    assert.equal(getNotiz(db, '2026-11-27').text, '');
  } finally { db.close(); }
});

test('notiz_schreiben: ungültiges Datum wird gemeldet, nicht gespeichert', async () => {
  const { db, notizLog, ausfuehren } = bauen();
  try {
    const r = await ausfuehren('notiz_schreiben', { modus: 'ersetzen', text: 'x', datum: '28.11.2026' });
    assert.equal(r.fehler !== undefined, true);
    assert.equal(notizLog.length, 0);
    assert.throws(() => getNotiz(db, '28.11.2026'));
  } finally { db.close(); }
});
