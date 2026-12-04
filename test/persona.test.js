import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { personaLesen, personaSchreiben, personaBlock, personaHash } from '../src/persona.js';

test('Persona: Standard, Override, Block und Hash', () => {
  const db = openDb(':memory:');
  try {
    const standard = personaLesen(db);
    assert.equal(standard.aktiv, 'locker');
    assert.equal(standard.profile.locker.ansprache, 'du');
    const vorher = personaHash(standard);
    const neu = personaSchreiben(db, {
      aktiv: 'sachlich',
      profile: { sachlich: { ansprache: 'Sie', beschreibung: 'Sprich ruhig und sachlich.', beispiel: 'Kurz und klar.' } },
    });
    assert.equal(neu.aktiv, 'sachlich');
    assert.equal(neu.profile.sachlich.ansprache, 'Sie');
    assert.notEqual(personaHash(neu), vorher);
    assert.match(personaBlock(neu), /Aktiv: Sachlich/);
    assert.match(personaBlock(neu), /Ansprache: Sie/);
    assert.match(personaBlock(neu), /Kurz und klar/);
    assert.equal(personaSchreiben(db, { aktiv: 'gibtsnicht' }).aktiv, 'sachlich');
  } finally { db.close(); }
});
