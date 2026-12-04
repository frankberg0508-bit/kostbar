import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchesAllergy, excludeReason } from '../src/taste.js';

test('Allergien sind harte Ausschlüsse, fehlende Angaben gelten nicht als frei', () => {
  assert.equal(matchesAllergy({ title: 'Nusskuchen', ingredients: [], allergens_json: '[]' }, ['schalenfruechte']), true);
  assert.equal(matchesAllergy({ title: 'Milchreis', ingredients: [], allergens_json: '[]' }, ['milch']), true);
  assert.equal(matchesAllergy({ title: 'Reis mit Gemüse', ingredients: [], allergens_json: '[]' }, ['schalenfruechte']), false);
  assert.equal(matchesAllergy({ title: 'Reis mit Gemüse', ingredients: [], allergens_json: null }, ['schalenfruechte']), true);
  assert.equal(excludeReason({ id: 1, title: 'Nusskuchen', ingredients: [], allergens_json: '[]' }, { allergies: ['schalenfruechte'] }), 'allergie');
});
