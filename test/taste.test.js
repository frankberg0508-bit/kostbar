import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FREE_SUGAR_SHARE, freeSugarPerPortion, isGenuss, isVegetarian, matchesDislike, excludeReason, SUGAR_LIMIT, DISLIKE_GROUPS } from '../src/taste.js';

const INFO = new Map([
  ['zucker', { sugar: 100 }], ['honig', { sugar: 75 }], ['zartbitterschokolade', { sugar: 17.5 }],
  ['sahne_30', { sugar: 3.2 }], ['apfel', { sugar: 10.8, piece_weight_g: 150 }], ['magerquark', { sugar: 4.1 }],
  ['tomatensaft', { sugar: 2.9 }],
]);
const z = (key, amount, unit = 'g', name = key) => ({ name, amount, unit, ingredient_key: key });

test('P3 freier Zucker: nur zugesetzter Zucker, Honig, Schokolade zählen — Milchzucker, Obst, Gemüsesaft nicht', () => {
  assert.deepEqual(Object.keys(FREE_SUGAR_SHARE).filter(k => INFO.has(k)).sort(), ['honig', 'zartbitterschokolade', 'zucker']);
  for (const k of ['sahne_30', 'apfel', 'magerquark', 'tomatensaft']) assert.equal(FREE_SUGAR_SHARE[k] ?? 0, 0, k);
  // 10 g Zucker + 1 EL (10 g) Honig · 75 % + 20 g Schokolade · 17,5 % = 10 + 7,5 + 3,5 = 21 g für 3 Portionen = 7 g
  const zutaten = [z('zucker', 10), z('honig', 1, 'EL'), z('zartbitterschokolade', 20), z('sahne_30', 200, 'ml'), z('apfel', 2, 'Stück'), z('magerquark', 250)];
  assert.equal(freeSugarPerPortion(zutaten, 3, INFO), 7);
  // 1 TL Zucker = 4 g; Prise zählt nicht
  assert.equal(freeSugarPerPortion([z('zucker', 1, 'TL'), z('zucker', 1, 'Prise')], 1, INFO), 4);
  // ohne Zutatenschlüssel (Startrezepte): Name „Zucker"/„Honig" zählt trotzdem
  assert.equal(freeSugarPerPortion([{ name: 'Zucker', amount: 5, unit: 'g' }, { name: 'Erythrit', amount: 5, unit: 'g' }], 1, new Map()), 5);
  assert.equal(freeSugarPerPortion([], 1, INFO), 0);
});

test('P3 Grenzen je Portion: normale Rezepte 8 g, Genuss-Rezepte 18 g', () => {
  assert.deepEqual(SUGAR_LIMIT, { normal: 8, genuss: 18 });
  assert.equal(isGenuss({ tags: ['genuss', 'suess'] }), true);
  assert.equal(isGenuss({ tags: [], category: 'Genuss' }), true);
  assert.equal(isGenuss({ tags: ['etwas-zucker'] }), false);
  assert.equal(excludeReason({ id: 1, tags: [], sugar_free: 8 }, {}), null);
  assert.equal(excludeReason({ id: 1, tags: [], sugar_free: 8.1 }, {}), 'zucker');
  assert.equal(excludeReason({ id: 1, tags: ['genuss'], sugar_free: 18 }, {}), null);
  assert.equal(excludeReason({ id: 1, tags: ['genuss'], sugar_free: 18.5 }, {}), 'zucker');
});

const fischRezept = { id: 2, title: 'Ofenlachs', tags: ['fisch'], ingredients: [z('lachs', 150, 'g', 'Lachs'), z('kartoffeln', 200)] };
const startRezept = { id: 3, title: 'Salat mit Thunfisch', tags: [], ingredients: [{ name: 'Thunfisch im eigenen Saft', amount: 1, unit: 'Dose' }] };
const quark = { id: 4, title: 'Quark', tags: [], ingredients: [z('magerquark', 250, 'g', 'Magerquark'), z('walnuesse', 20, 'g', 'Walnüsse')] };
const pilz = { id: 5, title: 'Pilzpfanne', tags: ['vegetarisch'], ingredients: [z('champignons', 250, 'g', 'Champignons')] };
const haehnchen = { id: 6, title: 'Hähnchen', tags: ['herzhaft'], ingredients: [z('haehnchenbrust', 150, 'g', 'Hähnchenbrust')] };

test('P2 Abneigungen: Gruppen (fisch, pilze, nuesse …) oder einzelne Zutaten-Schlüssel', () => {
  for (const g of ['fisch', 'meeresfruechte', 'fleisch', 'schwein', 'pilze', 'nuesse', 'koriander']) assert.ok(DISLIKE_GROUPS[g], g);
  assert.equal(matchesDislike(fischRezept, ['fisch']), true);
  assert.equal(matchesDislike(startRezept, ['fisch']), true); // Startrezept ohne Schlüssel: über den Namen
  assert.equal(matchesDislike(quark, ['fisch']), false);
  assert.equal(matchesDislike(quark, ['nuesse']), true);
  assert.equal(matchesDislike(pilz, ['pilze']), true);
  assert.equal(matchesDislike(quark, ['magerquark']), true);   // einzelner Zutaten-Schlüssel
  assert.equal(matchesDislike(quark, ['skyr']), false);
  assert.equal(matchesDislike({ id: 9, title: 'Curry mit Koriander', tags: [], ingredients: [] }, ['koriander']), true);
  assert.equal(matchesDislike(quark, []), false);
  // Vererbte Eigenschaften (constructor, toString, __proto__) sind keine Gruppen und dürfen nicht abstürzen.
  for (const d of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) assert.equal(matchesDislike(quark, [d]), false, d);
});

test('P2 Ernährungsform vegetarisch: Tag „vegetarisch" oder keine Fleisch-/Fisch-Zutat; ohne Zutaten unbekannt → nicht vegetarisch', () => {
  assert.equal(isVegetarian(quark), true);
  assert.equal(isVegetarian(pilz), true);
  assert.equal(isVegetarian(fischRezept), false);
  assert.equal(isVegetarian(startRezept), false);
  assert.equal(isVegetarian(haehnchen), false);
  assert.equal(isVegetarian({ id: 7, title: 'Mittagstisch', tags: [], ingredients: [] }), false);
  assert.equal(isVegetarian({ id: 8, title: 'Brühe', tags: [], ingredients: [z('rinderbruehe', 500, 'ml', 'Rinderbrühe')] }), false);
});

test('P2 Ausschlussgründe: 👎, Abneigung, Ernährungsform', () => {
  const prefs = { ratings: new Map([[4, -1], [5, 1]]), dislikes: ['fisch'], diet: 'vegetarisch' };
  assert.equal(excludeReason(quark, prefs), 'abgelehnt');
  assert.equal(excludeReason(fischRezept, prefs), 'abneigung');
  assert.equal(excludeReason(haehnchen, prefs), 'ernaehrung');
  assert.equal(excludeReason(pilz, prefs), null);
  // Ratings dürfen auch als Objekt kommen
  assert.equal(excludeReason(quark, { ratings: { 4: -1 } }), 'abgelehnt');
});
