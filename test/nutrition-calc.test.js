import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcRecipeNutrition, toGrams, UNIT_GRAMS } from '../src/nutrition-calc.js';

const Z = (kcal, kh, eiweiss, fett, stueckGewicht_g = null) => ({ je100g: { kcal, kh, eiweiss, fett }, stueckGewicht_g });
const zutaten = new Map(Object.entries({
  magerquark: Z(67, 4, 12, 0.3),
  beeren_tk: Z(45, 7, 1, 0.5),
  zimt: Z(250, 55, 4, 1.2),
  ei: Z(137, 1.5, 12, 9.5, 60),
  olivenoel: Z(884, 0, 0, 100),
  haferflocken: Z(370, 59, 13, 7),
  milch: Z(47, 4.8, 3.4, 1.5),
  gurke: Z(12, 1.8, 0.6, 0.2),          // ohne Stückgewicht
}));

test('Umrechnung in Gramm: g/ml 1:1, stk über Stückgewicht, el 10 g, tl 4 g, prise 0 g', () => {
  assert.deepEqual(UNIT_GRAMS, { g: 1, ml: 1, el: 10, tl: 4, prise: 0 });
  assert.equal(toGrams(250, 'g', zutaten.get('magerquark')), 250);
  assert.equal(toGrams(100, 'ml', zutaten.get('milch')), 100);
  assert.equal(toGrams(4, 'stk', zutaten.get('ei')), 240);
  assert.equal(toGrams(1, 'el', zutaten.get('olivenoel')), 10);
  assert.equal(toGrams(2, 'tl', zutaten.get('zimt')), 8);
  assert.equal(toGrams(3, 'prise', zutaten.get('zimt')), 0);
  assert.throws(() => toGrams(1, 'stk', zutaten.get('gurke')), /Stückgewicht/);
  assert.throws(() => toGrams(1, 'tasse', zutaten.get('milch')), /Einheit/);
});

test('Handrechnung 1: Quark mit Beeren, 1 Portion', () => {
  // kcal 2,5×67 + 45 + 0 = 212,5 → 213 (aufrunden) · KH 2,5×4 + 7 = 17 · Eiweiß 30 + 1 = 31 · Fett 0,75 + 0,5 = 1,25 → 1
  const r = calcRecipeNutrition({ portionen: 1, zutaten: [
    { key: 'magerquark', menge: 250, einheit: 'g' }, { key: 'beeren_tk', menge: 100, einheit: 'g' }, { key: 'zimt', menge: 1, einheit: 'prise' }] }, zutaten);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.perServing, { kcal: 213, kh: 17, eiweiss: 31, fett: 1 });
});

test('Handrechnung 2: Rührei mit Hafer, 2 Portionen, stk/el/tl/ml', () => {
  // Ei 4 stk = 240 g: 328,8 kcal · 3,6 KH · 28,8 E · 22,8 F
  // Öl 1 el = 10 g: 88,4 · 0 · 0 · 10
  // Hafer 60 g: 222 · 35,4 · 7,8 · 4,2
  // Zimt 1 tl = 4 g: 10 · 2,2 · 0,16 · 0,048
  // Milch 100 ml = 100 g: 47 · 4,8 · 3,4 · 1,5
  // Summe 696,2 · 46,0 · 40,16 · 38,548 → je Portion 348,1 → 349 · 23,0 → 23 (kein Aufrunden durch Gleitkomma-Rest) · 20,08 → 20 · 19,274 → 19
  const r = calcRecipeNutrition({ portionen: 2, zutaten: [
    { key: 'ei', menge: 4, einheit: 'stk' }, { key: 'olivenoel', menge: 1, einheit: 'el' }, { key: 'haferflocken', menge: 60, einheit: 'g' },
    { key: 'zimt', menge: 1, einheit: 'tl' }, { key: 'milch', menge: 100, einheit: 'ml' }] }, zutaten);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.perServing, { kcal: 349, kh: 23, eiweiss: 20, fett: 19 });
});

test('KH und kcal werden nie abgerundet, Eiweiß und Fett normal gerundet', () => {
  const m = new Map([['x', Z(100.1, 10.2, 5.4, 5.6)]]);
  const r = calcRecipeNutrition({ portionen: 1, zutaten: [{ key: 'x', menge: 100, einheit: 'g' }] }, m);
  assert.deepEqual(r.perServing, { kcal: 101, kh: 11, eiweiss: 5, fett: 6 });
});

test('Unbekannter Key, fehlendes Stückgewicht, unbekannte Einheit → Fehlerliste statt stiller 0', () => {
  const r = calcRecipeNutrition({ portionen: 1, zutaten: [
    { key: 'magerquark', menge: 250, einheit: 'g' }, { key: 'gibtsnicht', menge: 10, einheit: 'g' },
    { key: 'gurke', menge: 1, einheit: 'stk' }, { key: 'milch', menge: 1, einheit: 'tasse' }] }, zutaten);
  assert.equal(r.perServing, null);
  assert.deepEqual(r.errors.map(e => e.key), ['gibtsnicht', 'gurke', 'milch']);
  assert.match(r.errors[0].message, /unbekannt/i);
  assert.match(r.errors[1].message, /Stückgewicht/);
  assert.match(r.errors[2].message, /Einheit/);
});

test('Ungültige Menge oder Portionen → Fehler', () => {
  assert.deepEqual(calcRecipeNutrition({ portionen: 0, zutaten: [{ key: 'milch', menge: 100, einheit: 'ml' }] }, zutaten).errors.map(e => e.key), ['portionen']);
  assert.deepEqual(calcRecipeNutrition({ portionen: 1, zutaten: [{ key: 'milch', menge: -5, einheit: 'ml' }] }, zutaten).errors.map(e => e.key), ['milch']);
  assert.deepEqual(calcRecipeNutrition({ portionen: 1, zutaten: [] }, zutaten).errors.map(e => e.key), ['zutaten']);
  // Zutat ohne verwertbare Nährwerte
  const kaputt = new Map([['k', { je100g: { kcal: 10 }, stueckGewicht_g: null }]]);
  assert.deepEqual(calcRecipeNutrition({ portionen: 1, zutaten: [{ key: 'k', menge: 1, einheit: 'g' }] }, kaputt).errors.map(e => e.key), ['k']);
});
