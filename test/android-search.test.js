import test from 'node:test';
import assert from 'node:assert/strict';
import initSqlJs from 'sql.js';
import { createOffCache } from '../src/android/off-cache.js';
import { mergeProducts, normalizeSearchText, rankProducts } from '../src/android/search-ranking.js';

const produkt = (barcode, name, brand = '') => ({ barcode, name, brand });

test('Suche: Umlaute, ß, Marken und mehrere Wörter werden normalisiert', () => {
  assert.equal(normalizeSearchText('Hähnchen-Rücken, gegart'), 'hahnchen rucken gegart');
  assert.equal(normalizeSearchText('Straße & Käse'), 'strasse kase');

  const produkte = [
    produkt('1', 'Käseaufschnitt', 'Köstlich'),
    produkt('2', 'Straßenkäse', 'Alpenhof'),
    produkt('3', 'Haferflocken kernig', 'Kornwerk'),
    produkt('4', 'Vollkornbrot', 'Bäckerei'),
  ];
  assert.deepEqual(rankProducts(produkte, 'kase').items.map((p) => p.barcode), ['1', '2']);
  assert.deepEqual(rankProducts(produkte, 'strasse').items.map((p) => p.barcode), ['2']);
  assert.deepEqual(rankProducts(produkte, 'hafer kernig').items.map((p) => p.barcode), ['3']);
  assert.deepEqual(rankProducts(produkte, 'kostlich').items.map((p) => p.barcode), ['1']);
});

test('Suche: Ranking bevorzugt exakt, Prefix und Marke vor Substring', () => {
  const produkte = [
    produkt('1', 'Brotaufstrich mit Milch'),
    produkt('2', 'Milchreis'),
    produkt('3', 'Frische Milch'),
    produkt('4', 'Proteinpulver', 'Milch'),
  ];
  assert.deepEqual(rankProducts(produkte, 'milch').items.map((p) => p.barcode), ['4', '2', '1', '3']);
});

test('Suche: ein einzelner Tippfehler wird bei kurzen Begriffen toleriert', () => {
  const produkte = [produkt('1', 'Vollkornbrot'), produkt('2', 'Weizenbrot')];
  assert.deepEqual(rankProducts(produkte, 'volkornbrot').items.map((p) => p.barcode), ['1']);
  assert.deepEqual(rankProducts(produkte, 'volkornbrt').items, []);
});

test('OFF-Cache: Treffer und Ranking überleben Export und erneutes Öffnen', async () => {
  const SQL = await initSqlJs();
  const cache = createOffCache(SQL);
  cache.putMany([
    produkt('4000000000001', 'Hähnchenbrust', 'Hofgut'),
    produkt('4000000000002', 'Vollkornbrot', 'Bäckerei'),
    produkt('4000000000003', 'Milchschokolade', 'Köstlich'),
  ]);
  assert.equal(cache.count(), 3);
  assert.deepEqual(cache.search('hahnchen').items.map((p) => p.barcode), ['4000000000001']);
  assert.deepEqual(cache.search('volkornbrot').items.map((p) => p.barcode), ['4000000000002']);
  assert.deepEqual(cache.search('kostlich').items.map((p) => p.barcode), ['4000000000003']);

  const bytes = cache.export();
  const wieder = createOffCache(SQL, bytes);
  assert.equal(wieder.count(), 3);
  assert.deepEqual(wieder.search('milchschokolade').items.map((p) => p.barcode), ['4000000000003']);
});

test('Produktzusammenführung: gleicher Barcode, jüngerer Stand gewinnt', () => {
  const alt = { barcode: '1', name: 'Alt', last_modified: 10 };
  const neu = { barcode: '1', name: 'Neu', last_modified: 20 };
  assert.deepEqual(mergeProducts([alt], [neu]).map((p) => p.name), ['Neu']);
});
