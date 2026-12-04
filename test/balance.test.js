import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ampelKcal, ampelCarbs, ampelProtein, dayTotals, dayBalance, BANDS } from '../src/balance.js';
import { DEFAULT_TARGETS } from '../src/targets.js';

// Fassung 2 (G2): Die Ampel misst relativ zum persönlichen Tagesziel statt an festen Grenzen (früher 1900–2150 kcal usw.).
// Grün: kcal ±5 %, KH ±10 %, Eiweiß ≥ 90 %. Gelb: kcal ±15 %, KH ±20 %, Eiweiß ≥ 75 %. Sonst rot.
const ziel = { kcal: 2400, carbs: 240, protein: 120 };

test('A2.3/G2 Ampel kcal relativ zum Ziel: grün ±5 %, gelb ±15 %, sonst rot', () => {
  assert.deepEqual(BANDS.kcal, { green: 0.05, yellow: 0.15 });
  assert.equal(ampelKcal(2280, ziel), 'gruen');  // −5 %
  assert.equal(ampelKcal(2520, ziel), 'gruen');  // +5 %
  assert.equal(ampelKcal(2279, ziel), 'gelb');
  assert.equal(ampelKcal(2521, ziel), 'gelb');
  assert.equal(ampelKcal(2040, ziel), 'gelb');   // −15 %
  assert.equal(ampelKcal(2760, ziel), 'gelb');   // +15 %
  assert.equal(ampelKcal(2039, ziel), 'rot');
  assert.equal(ampelKcal(2761, ziel), 'rot');
});

test('A2.3/G2 Ampel KH relativ: grün ±10 %, gelb ±20 %, sonst rot', () => {
  assert.equal(ampelCarbs(216, ziel), 'gruen');
  assert.equal(ampelCarbs(264, ziel), 'gruen');
  assert.equal(ampelCarbs(215, ziel), 'gelb');
  assert.equal(ampelCarbs(265, ziel), 'gelb');
  assert.equal(ampelCarbs(192, ziel), 'gelb');
  assert.equal(ampelCarbs(288, ziel), 'gelb');
  assert.equal(ampelCarbs(191, ziel), 'rot');
  assert.equal(ampelCarbs(289, ziel), 'rot');
});

test('A2.3/G2 Ampel Eiweiß relativ: grün ≥ 90 %, gelb ≥ 75 %, sonst rot (mehr ist nie schlecht)', () => {
  assert.equal(ampelProtein(108, ziel), 'gruen');
  assert.equal(ampelProtein(300, ziel), 'gruen');
  assert.equal(ampelProtein(107, ziel), 'gelb');
  assert.equal(ampelProtein(90, ziel), 'gelb');
  assert.equal(ampelProtein(89, ziel), 'rot');
});

test('A2.3 Ohne Profil gelten die Standardziele 2000 kcal / 200 g KH / 90 g Eiweiß', () => {
  assert.equal(ampelKcal(1900), 'gruen');
  assert.equal(ampelKcal(2100), 'gruen');
  assert.equal(ampelKcal(1899), 'gelb');
  assert.equal(ampelCarbs(180), 'gruen');
  assert.equal(ampelCarbs(159), 'rot');
  assert.equal(ampelProtein(81), 'gruen');
  assert.equal(ampelProtein(80), 'gelb');
  assert.equal(DEFAULT_TARGETS.kcal, 2000);
});

test('A2.3 Ein Tag mit 750 kcal / 125 g KH ist rot', () => {
  const b = dayBalance([{ kcal: 750, carbs: 125, protein: 120, fat: 10 }]);
  assert.equal(b.ampel.kcal, 'rot');
  assert.equal(b.ampel.gesamt, 'rot');
});

test('A2.3 Gesamtampel ist die schlechteste der drei (relativ zum übergebenen Ziel)', () => {
  // kcal grün, KH gelb (−15 %), Eiweiß grün → gelb
  assert.equal(dayBalance([{ kcal: 2400, carbs: 204, protein: 120, fat: 70 }], ziel).ampel.gesamt, 'gelb');
  // kcal grün, KH grün, Eiweiß rot → rot
  assert.equal(dayBalance([{ kcal: 2400, carbs: 240, protein: 80, fat: 70 }], ziel).ampel.gesamt, 'rot');
  assert.equal(dayBalance([{ kcal: 2400, carbs: 240, protein: 120, fat: 70 }], ziel).ampel.gesamt, 'gruen');
  // gleicher Tag, anderes Ziel → andere Ampel
  assert.equal(dayBalance([{ kcal: 2400, carbs: 240, protein: 120, fat: 70 }]).ampel.kcal, 'rot');
});

test('Tagesbilanz summiert Slots, leere Slots zählen nicht, Schätzung färbt die Summe; freier Zucker wird mitgezählt', () => {
  const t = dayTotals([{ kcal: 500, carbs: 40, protein: 30, fat: 10, sugar_free: 6 }, null, { kcal: 600, carbs: 60, protein: 35, fat: 20, estimated: true }]);
  assert.deepEqual(t, { kcal: 1100, carbs: 100, protein: 65, fat: 30, sugar_free: 6, estimated: true });
  assert.equal(dayTotals([{ kcal: 1, carbs: 0, protein: 0, fat: 0 }]).estimated, false);
});
