import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passwortHashen, passwortPruefen } from '../src/konto.js';

test('Passwort-Registrierung: scrypt-Hash und Prüfung', () => {
  const hash = passwortHashen('ein sicheres Passwort');
  assert.match(hash, /^scrypt\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
  assert.equal(passwortPruefen(hash, 'ein sicheres Passwort'), true);
  assert.equal(passwortPruefen(hash, 'falsch'), false);
  assert.equal(passwortPruefen('google:123', 'egal'), false);
  assert.notEqual(hash, passwortHashen('ein sicheres Passwort'));
});
