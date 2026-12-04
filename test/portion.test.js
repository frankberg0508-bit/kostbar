import { test } from 'node:test';
import assert from 'node:assert/strict';
import { portionFactor, slotKcal, roundAmount, scaleIngredients, scaleItem, FACTOR_MIN, FACTOR_MAX } from '../src/portion.js';
import { DEFAULT_TARGETS } from '../src/targets.js';

test('P1 Faktor = Zielanteil kcal / Rezept-kcal, begrenzt auf 0,75 … 1,5', () => {
  assert.deepEqual([FACTOR_MIN, FACTOR_MAX], [0.75, 1.5]);
  assert.equal(slotKcal(DEFAULT_TARGETS, 'fruehstueck'), 500); // 25 % von 2000
  assert.equal(slotKcal(DEFAULT_TARGETS, 'mittag'), 700);
  assert.equal(slotKcal(DEFAULT_TARGETS, 'snack'), 200);
  assert.equal(portionFactor(400, 500), 1.25);
  assert.equal(portionFactor(500, 500), 1);
  assert.equal(portionFactor(200, 500), 1.5);   // wäre 2,5
  assert.equal(portionFactor(1000, 500), 0.75); // wäre 0,5
  assert.equal(portionFactor(0, 500), 1);       // ohne kcal-Angabe nicht skalieren
});

test('P1 Rundung in Alltagsmaß: Stück ganz, Gramm auf 5 g, Löffel auf ½', () => {
  assert.equal(roundAmount(3 * 1.25, 'Stück', 3), 4);       // 3,75 Eier → 4
  assert.equal(roundAmount(2 * 1.2, 'Stück', 2), 2);        // 2,4 → 2
  assert.equal(roundAmount(1 * 0.75, 'Stück', 1), 1);       // nie 0 Stück, wenn das Rezept eins hat
  assert.equal(roundAmount(0.5 * 1.3, 'Stück', 0.5), 0.5);  // halbe Gurke bleibt in halben Stück
  assert.equal(roundAmount(2 * 1.3, 'Scheiben', 2), 3);     // 2,6 Scheiben → 3
  assert.equal(roundAmount(250 * 1.13, 'g', 250), 285);     // 282,5 → 285
  assert.equal(roundAmount(100 * 1.21, 'ml', 100), 120);
  assert.equal(roundAmount(3 * 1.2, 'g', 3), 4);            // unter 5 g: auf ganze Gramm
  assert.equal(roundAmount(1 * 1.3, 'EL', 1), 1.5);
  assert.equal(roundAmount(1 * 1.2, 'TL', 1), 1);
  assert.equal(roundAmount(1 * 0.75, 'TL', 1), 1);          // ¾ TL → 1 (½-Schritte, aufgerundet bei Gleichstand)
  assert.equal(roundAmount(0.5 * 0.75, 'EL', 0.5), 0.5);    // nie unter ½ Löffel
  assert.equal(roundAmount(1 * 1.4, 'Prise', 1), 1);        // Prise bleibt Prise
});

const INFO = new Map([
  ['kartoffeln', { carbs: 15, piece_weight_g: 100 }],
  ['haferflocken_kernig', { carbs: 58.7, piece_weight_g: null }],
  ['ei', { carbs: 0.7, piece_weight_g: 60 }],
  ['magerquark', { carbs: 4, piece_weight_g: null }],
]);
const z = (name, amount, unit, ingredient_key) => ({ name, amount, unit, ingredient_key });

test('P1 Skalierte Zutaten: Menge × Faktor, gerundet; KH-Verschiebung durch Rundung wird ausgewiesen', () => {
  const r = scaleIngredients([z('Eier', 2, 'Stück', 'ei'), z('Magerquark', 250, 'g', 'magerquark')], 1.13, { info: INFO, servings: 1 });
  assert.deepEqual(r.ingredients.map(i => i.amount), [2, 285]);
  // KH genau: 2,26 Eier · 60 g · 0,7 % + 282,5 g · 4 % ; gerundet: 2 · 60 · 0,7 % + 285 · 4 %
  const genau = 2.26 * 60 * 0.007 + 282.5 * 0.04, gerundet = 120 * 0.007 + 285 * 0.04;
  assert.ok(Math.abs(r.carbs_shift - (gerundet - genau)) <= 0.005, r.carbs_shift); // auf 0,01 g gerundet
  assert.equal(r.adjusted, null);
});

test('P1 KH-Abweichung durch Rundung > 5 g wird über eine Gramm-Zutat ausgeglichen (Handrechnung)', () => {
  // 3 Kartoffeln × 1,17 = 3,51 → 4 Stück: +0,49 · 100 g · 15 % = +7,35 g KH
  // Haferflocken 50 g × 1,17 = 58,5 g; Ausgleich auf 45 g: (45 − 58,5) · 58,7 % = −7,92 g → Summe −0,57 g
  const r = scaleIngredients([z('Kartoffeln', 3, 'Stück', 'kartoffeln'), z('Haferflocken', 50, 'g', 'haferflocken_kernig')], 1.17, { info: INFO, servings: 1 });
  assert.deepEqual(r.ingredients.map(i => i.amount), [4, 45]);
  assert.equal(r.adjusted, 'haferflocken_kernig');
  assert.ok(Math.abs(r.carbs_shift) <= 5, r.carbs_shift);
  assert.ok(Math.abs(r.carbs_shift - (-0.57)) < 0.01, r.carbs_shift);
});

test('P1 Bei mehreren Portionen zählt die Verschiebung je Portion', () => {
  // 4 Portionen: dieselbe Rundung verteilt sich, +7,35 / 4 < 5 → kein Ausgleich
  const r = scaleIngredients([z('Kartoffeln', 3, 'Stück', 'kartoffeln'), z('Haferflocken', 50, 'g', 'haferflocken_kernig')], 1.17, { info: INFO, servings: 4 });
  assert.deepEqual(r.ingredients.map(i => i.amount), [4, 60]);
  assert.equal(r.adjusted, null);
});

test('P1 KH-Verschiebung bleibt über viele Faktoren und Rezepte ≤ 5 g je Portion, wenn eine Gramm-Zutat da ist', () => {
  for (let f = FACTOR_MIN; f <= FACTOR_MAX + 1e-9; f += 0.01) for (const k of [1, 2, 3, 5]) {
    const r = scaleIngredients([z('Kartoffeln', k, 'Stück', 'kartoffeln'), z('Eier', k, 'Stück', 'ei'), z('Haferflocken', 40, 'g', 'haferflocken_kernig')], f, { info: INFO, servings: 1 });
    assert.ok(Math.abs(r.carbs_shift) <= 5 + 1e-9, `f=${f.toFixed(2)} k=${k}: ${r.carbs_shift}`);
    for (const i of r.ingredients) assert.ok(i.amount > 0);
  }
});

test('P1 skaliertes Plan-Element: Nährwerte × Faktor, Grundwerte bleiben erhalten', () => {
  const rezept = { id: 1, title: 'X', role: 'fruehstueck', kcal: 400, carbs: 40, protein: 30, fat: 10, sugar_free: 4 };
  const it = scaleItem(rezept, 1.25);
  assert.deepEqual([it.factor, it.kcal, it.carbs, it.protein, it.fat, it.sugar_free], [1.25, 500, 50, 37.5, 12.5, 5]);
  assert.deepEqual(it.base, { kcal: 400, carbs: 40, protein: 30, fat: 10, sugar_free: 4 });
  // kcal und KH werden nie abgerundet (Projektregel), Rest auf 0,1
  const b = scaleItem({ ...rezept, kcal: 333, carbs: 33 }, 1.11);
  assert.equal(b.kcal, 369.7); // 369,63 → 369,7
  assert.equal(b.carbs, 36.7); // 36,63 → 36,7
});

test('P1 Ohne Gramm-Zutat mit KH: die KH-reichste Stückzutat darf halbe Stück haben', () => {
  // 3 Kartoffeln × 1,17 = 3,51 → 4 wäre +7,35 g KH, 3 wäre −7,65 g → 3½ (−0,15 g)
  const r = scaleIngredients([z('Hähnchenbrust', 180, 'g', 'haehnchenbrust'), z('Kartoffeln', 3, 'Stück', 'kartoffeln')], 1.17,
    { info: new Map([...INFO, ['haehnchenbrust', { carbs: 0 }]]), servings: 1 });
  assert.deepEqual(r.ingredients.map(i => i.amount), [210, 3.5]);
  assert.equal(r.adjusted, 'kartoffeln');
  assert.ok(Math.abs(r.carbs_shift) <= 5);
});
