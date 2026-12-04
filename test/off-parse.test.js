import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuantity, checkNutrition } from '../src/off-import.js';

test('Mengen: g, kg, ml, l, cl, Stück, Mehrfachpackungen, Komma als Dezimalzeichen', () => {
  const f = [
    ['500 g', 500, 'g'], ['500g', 500, 'g'], ['500 Gramm', 500, 'g'], ['1 kg', 1000, 'g'], ['2,5 kg', 2500, 'g'], ['0,250 kg', 250, 'g'],
    ['250 ml', 250, 'ml'], ['1 l', 1000, 'ml'], ['1,5 l', 1500, 'ml'], ['1.5 L', 1500, 'ml'], ['0,33 l', 330, 'ml'], ['33 cl', 330, 'ml'], ['5 dl', 500, 'ml'],
    ['1 Liter', 1000, 'ml'], ['6 x 1,5 l', 9000, 'ml'], ['6x1,5l', 9000, 'ml'], ['4 × 125 g', 500, 'g'], ['2 * 250 g', 500, 'g'],
    ['10 Stück', 10, 'stk'], ['10 Stk.', 10, 'stk'], ['6 St', 6, 'stk'], ['500 g ℮', 500, 'g'], ['500 g e', 500, 'g'],
    ['500 g (2 x 250 g)', 500, 'g'], ['Netto: 400 g', 400, 'g'], [' 400  G ', 400, 'g'],
  ];
  for (const [s, menge, einheit] of f) assert.deepEqual(parseQuantity(s), { amount: menge, unit: einheit }, s);
});

test('Mengen: Unlesbares und Mehrdeutiges → null (nicht raten)', () => {
  for (const s of ['', null, undefined, 'ca. 500 g', '400-500 g', '3.5 oz', 'eine Packung', '1,000 g', '1.000 kg', '0 g', 'g', '500', 'Eier 10 Stück', '2 Dosen'])
    assert.equal(parseQuantity(s), null, String(s));
});

test('Plausibilität: gültige Werte, Ballaststoffe, Polyole und Alkohol werden berücksichtigt', () => {
  assert.equal(checkNutrition({ kcal: 372, carbs: 58.7, protein: 13.5, fat: 7, fiber: 10 }), null); // Haferflocken
  assert.equal(checkNutrition({ kcal: 0, carbs: 0, protein: 0, fat: 0 }), null); // Wasser
  assert.equal(checkNutrition({ kcal: 10, carbs: 0, protein: 0, fat: 0 }), null); // kleine Werte: ± 15 kcal
  // Zuckerfreier Kaugummi: 60 g Polyole zählen 2,4 kcal/g statt 4
  assert.equal(checkNutrition({ kcal: 160, carbs: 64, polyols: 60, protein: 0, fat: 0 }), null);
  // Bier: 5 % vol Alkohol ≈ 3,9 g × 7 kcal
  assert.equal(checkNutrition({ kcal: 42, carbs: 3, protein: 0.4, fat: 0, alcohol: 5 }), null);
  // Ballaststoffreich: ohne 2 kcal/g Ballaststoffe wäre die Abweichung zu groß
  assert.equal(checkNutrition({ kcal: 100, carbs: 5, protein: 5, fat: 2, fiber: 25 }), null);
});

test('Plausibilität: fehlend, Bereich, Summe, Energie', () => {
  assert.equal(checkNutrition({ kcal: null, carbs: 1, protein: 1, fat: 1 }), 'naehrwerte_fehlen');
  assert.equal(checkNutrition({ kcal: 100, carbs: 1, protein: null, fat: 1 }), 'naehrwerte_fehlen');
  assert.equal(checkNutrition({ kcal: 100, carbs: 101, protein: 0, fat: 0 }), 'unplausibel_bereich');
  assert.equal(checkNutrition({ kcal: 960, carbs: 0, protein: 0, fat: 100 }), 'unplausibel_bereich');
  assert.equal(checkNutrition({ kcal: -1, carbs: 0, protein: 0, fat: 0 }), 'unplausibel_bereich');
  assert.equal(checkNutrition({ kcal: 600, carbs: 60, protein: 30, fat: 20 }), 'unplausibel_summe');
  assert.equal(checkNutrition({ kcal: 100, carbs: 60, protein: 10, fat: 10 }), 'unplausibel_energie'); // erwartet 370
  assert.equal(checkNutrition({ kcal: 500, carbs: 10, protein: 5, fat: 2 }), 'unplausibel_energie'); // kJ statt kcal?
});
