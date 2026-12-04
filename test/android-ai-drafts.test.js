import test from 'node:test';
import assert from 'node:assert/strict';
import { jsonAusText, validiereKarten } from '../src/android/ai-drafts.js';

test('KI-Entwurf: gültiges JSON im Codeblock wird zu einer geprüften Karte', () => {
  const antwort = 'Hier ist ein Vorschlag:\n```json\n' + JSON.stringify({
    schemaVersion: 1,
    suggestions: [{
      title: 'Haferbrei mit Beeren',
      role: 'fruehstueck',
      ingredients: [{ name: 'Haferflocken', amount: 60, unit: 'g' }, { name: 'Beeren', amount: 100, unit: 'g' }],
      nutrition: { kcal: 380, carbs: 58, protein: 14, fat: 8, fiber: 9 },
      reason: 'Ballaststoffreich und schnell gemacht.',
    }],
  }) + '\n```';
  const daten = jsonAusText(antwort);
  assert.equal(daten.schemaVersion, 1);
  const karten = validiereKarten(antwort);
  assert.equal(karten.length, 1);
  assert.equal(karten[0].titel, 'Haferbrei mit Beeren');
  assert.equal(karten[0].rolle, 'fruehstueck');
  assert.deepEqual(karten[0].zutaten[0], { name: 'Haferflocken', menge: 60, einheit: 'g' });
});

test('KI-Entwurf: fehlende Nährwerte, falsche Einheiten und Nicht-JSON werden verworfen', () => {
  assert.deepEqual(validiereKarten('Das ist nur Text.'), []);
  assert.deepEqual(validiereKarten(JSON.stringify({ suggestions: [{ title: 'Ohne Werte' }] })), []);
  assert.deepEqual(validiereKarten(JSON.stringify({
    suggestions: [{ title: 'Falsche Einheit', ingredients: [{ name: 'Milch', amount: 200, unit: 'tasse' }], nutrition: { kcal: 100, carbs: 5, protein: 3, fat: 2 } }],
  })), []);
});

test('KI-Entwurf: höchstens fünf Karten und unbekannte Rolle fällt auf Snack zurück', () => {
  const suggestions = Array.from({ length: 7 }, (_, i) => ({
    title: `Vorschlag ${i + 1}`,
    role: 'unbekannt',
    ingredients: [{ name: 'Zutat', amount: 10, unit: 'g' }],
    nutrition: { kcal: 100, carbs: 10, protein: 5, fat: 3 },
  }));
  const karten = validiereKarten(JSON.stringify({ suggestions }));
  assert.equal(karten.length, 5);
  assert.ok(karten.every((karte) => karte.rolle === 'snack'));
});
