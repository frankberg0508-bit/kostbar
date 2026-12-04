import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, cpSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.js';
import { importKatalog, formatReport, readKatalogFile } from '../src/katalog.js';
import { getRecipe, findRecipeIdBySlug, searchRecipes } from '../src/recipes.js';
import { seedRecipes } from '../src/seed.js';
import { SEED } from '../src/seed-data.js';

const here = dirname(fileURLToPath(import.meta.url));
const FIX = join(here, 'fixtures', 'katalog');
const count = (db, t) => db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c;
const plain = (o) => (o == null ? o : { ...o });
const ids = (liste) => liste.map(x => x.id).sort();
function tempDir() { return mkdtempSync(join(tmpdir(), 'mahlzeit-kat-')); }

test('Import: Zutaten, Produkte, Rezepte aus dem Fixture-Katalog mit Bericht', () => {
  const db = openDb(':memory:');
  const b = importKatalog(db, FIX);

  assert.equal(b.zutaten.neu, 8);
  assert.equal(b.zutaten.aktualisiert, 0);
  assert.deepEqual(ids(b.zutaten.uebersprungen), ['kaputt']);
  assert.ok(b.zutaten.uebersprungen[0].gruende.some(g => /name/.test(g)));
  assert.ok(b.zutaten.uebersprungen[0].gruende.some(g => /je100g\.kcal/.test(g)));
  assert.equal(count(db, 'ingredients'), 8);
  const quark = plain(db.prepare('SELECT * FROM ingredients WHERE key=?').get('magerquark'));
  assert.deepEqual(quark, { key: 'magerquark', name: 'Magerquark', department: 'Milchprodukte', kcal: 67, carbs: 4, sugar: 4, protein: 12, fat: 0.3, fiber: 0,
    piece_weight_g: null, pack_amount: 500, pack_unit: 'g', pack_label: 'Becher', image: 'bilder/produkte/4000000000001.png', source: 'BLS', as_of: '2026-11-18',
    density_g_ml: null });
  assert.equal(db.prepare('SELECT piece_weight_g p FROM ingredients WHERE key=?').get('ei').p, 60);

  assert.equal(b.produkte.neu, 2);
  assert.deepEqual(ids(b.produkte.uebersprungen), ['abc']);
  const g = b.produkte.uebersprungen[0].gruende.join(' ');
  assert.match(g, /barcode/); assert.match(g, /packung\.menge/); assert.match(g, /packung\.einheit/);
  // Spalten aus dem Katalog (Migration 4 ergänzt OFF-Spalten, die der Katalog-Import nicht setzt)
  const p = plain(db.prepare(`SELECT barcode,name,brand,store,ingredient_key,pack_amount,pack_unit,kcal,carbs,sugar,protein,fat,fiber,image,
    image_source,license,source,as_of FROM products WHERE barcode=?`).get('4000000000001'));
  assert.deepEqual(p, { barcode: '4000000000001', name: 'Magerquark', brand: 'Testhof', store: 'Testmarkt', ingredient_key: 'magerquark', pack_amount: 500, pack_unit: 'g',
    kcal: 66, carbs: 4.1, sugar: 4.1, protein: 12, fat: 0.2, fiber: null, image: 'bilder/produkte/4000000000001.png',
    image_source: 'https://world.openfoodfacts.org/product/4000000000001', license: 'CC BY-SA 3.0', source: 'off', as_of: '2026-11-18' });

  assert.equal(b.rezepte.neu, 2);
  assert.deepEqual(ids(b.rezepte.uebersprungen), ['Ohne Rolle', 'gurkensalat']);
  const gurke = b.rezepte.uebersprungen.find(x => x.id === 'gurkensalat').gruende.join(' ');
  assert.match(gurke, /gurke/); assert.match(gurke, /Stückgewicht/); assert.match(gurke, /kaputt/);
  const ohne = b.rezepte.uebersprungen.find(x => x.id === 'Ohne Rolle').gruende.join(' ');
  assert.match(ohne, /slug/); assert.match(ohne, /titel/); assert.match(ohne, /rolle/);
  // nicht halb importiert
  assert.equal(findRecipeIdBySlug(db, 'gurkensalat'), null);
  assert.equal(count(db, 'recipes'), 4); // + 2 aus extern/rezepte-extern.json (test/extern.test.js)

  const r = getRecipe(db, findRecipeIdBySlug(db, 'quark-beeren'));
  assert.equal(r.title, 'Quark mit Beeren');
  assert.equal(r.role, 'fruehstueck');
  assert.equal(r.category, 'Quark');
  assert.equal(r.prep_min, 5);
  assert.equal(r.tolerance_note, 'Kein Saft dazu.');
  assert.deepEqual([r.kcal, r.carbs, r.protein, r.fat], [213, 17, 31, 1]); // Handrechnung siehe nutrition-calc.test.js
  assert.equal(r.nutrition_source, 'berechnet');
  assert.equal(r.estimated, false);
  assert.deepEqual(r.tags, ['schnell', 'vegetarisch']);
  assert.equal(r.image_url, '/bilder/rezepte/quark-beeren.jpg');
  assert.deepEqual([r.image_author, r.image_license, r.image_source], ['Testfotograf', 'CC BY 4.0', 'https://commons.wikimedia.org/wiki/File:Test.jpg']);
  assert.deepEqual(r.ingredients.map(plain), [
    { name: 'Magerquark', amount: 250, unit: 'g', ingredient_key: 'magerquark' },
    { name: 'Beerenmischung TK', amount: 100, unit: 'g', ingredient_key: 'beeren_tk' },
    { name: 'Zimt', amount: 1, unit: 'Prise', ingredient_key: 'zimt' }]);
  assert.deepEqual(r.steps, ['Beeren auftauen.', 'Quark glatt rühren, Beeren darauf.']);

  const ei = getRecipe(db, findRecipeIdBySlug(db, 'ruehrei-hafer'));
  assert.deepEqual([ei.kcal, ei.carbs, ei.protein, ei.fat, ei.servings], [349, 23, 20, 19, 2]);
  assert.deepEqual(ei.ingredients.map(i => i.unit), ['Stück', 'EL', 'g', 'TL', 'ml']);
  // Bilddatei fehlt im Katalog → ohne Bild importiert (Platzhalter in der UI), Hinweis im Bericht
  assert.equal(ei.image_url, null);
  assert.equal(ei.image_author, null);
  assert.ok(b.rezepte.hinweise.some(h => h.id === 'ruehrei-hafer' && /fehlt\.jpg/.test(h.text)));
});

test('Import ist idempotent: zweimal laufen = gleiche Zahlen, gleiche IDs', () => {
  const db = openDb(':memory:');
  importKatalog(db, FIX);
  const vorher = ['ingredients', 'products', 'recipes', 'recipe_ingredients', 'recipe_steps'].map(t => count(db, t));
  const idQuark = findRecipeIdBySlug(db, 'quark-beeren');
  const b = importKatalog(db, FIX);
  assert.deepEqual(['ingredients', 'products', 'recipes', 'recipe_ingredients', 'recipe_steps'].map(t => count(db, t)), vorher);
  assert.deepEqual([b.zutaten.neu, b.zutaten.aktualisiert, b.produkte.neu, b.produkte.aktualisiert, b.rezepte.neu, b.rezepte.aktualisiert], [0, 8, 0, 2, 0, 2]);
  assert.equal(findRecipeIdBySlug(db, 'quark-beeren'), idQuark);
  assert.equal(getRecipe(db, idQuark).kcal, 213);
});

test('Zutaten-Import: unbrauchbare Dichte wird übersprungen statt den Import abzubrechen', () => {
  const db = openDb(':memory:');
  const dir = tempDir();
  try {
    cpSync(FIX, dir, { recursive: true });
    const z = JSON.parse(readFileSync(join(dir, 'zutaten.json'), 'utf8'));
    z.find(x => x.key === 'magerquark').dichte = '0,92'; // Text statt Zahl: sonst still ignoriert
    z.push({ key: 'testoel', name: 'Testöl', je100g: { kcal: 900, kh: 0, eiweiss: 0, fett: 100 },
      dichte: { x: 1 }, quelle: 'Test', stand: '2026-11-18' });
    writeFileSync(join(dir, 'zutaten.json'), JSON.stringify(z));
    const b = importKatalog(db, dir);
    const grund = (id) => b.zutaten.uebersprungen.find(x => x.id === id)?.gruende.join(' ') ?? '';
    assert.match(grund('magerquark'), /dichte/);
    assert.match(grund('testoel'), /dichte/);
    assert.equal(b.zutaten.neu, 7, 'die übrigen Zutaten kommen weiter durch');
    assert.equal(b.zutaten.aktualisiert, 0);
    assert.equal(count(db, 'ingredients'), 7);
    assert.equal(db.prepare(`SELECT density_g_ml FROM ingredients WHERE key='magerquark'`).get(), undefined);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('Upsert: geänderte Zutat aktualisiert Zutat und berechnete Rezeptwerte; alte Seeds bleiben', () => {
  const db = openDb(':memory:');
  seedRecipes(db);
  importKatalog(db, FIX);
  assert.equal(count(db, 'recipes'), SEED.length + 4);
  const dir = tempDir();
  try {
    cpSync(FIX, dir, { recursive: true });
    const z = JSON.parse(readFileSync(join(dir, 'zutaten.json'), 'utf8'));
    z.find(x => x.key === 'magerquark').je100g.kcal = 75; // 2,5 × 75 + 45 = 232,5 → 233
    z.find(x => x.key === 'magerquark').dichte = 1.03; // Dichte für die Einkaufsliste wird mit importiert
    writeFileSync(join(dir, 'zutaten.json'), JSON.stringify(z));
    const b = importKatalog(db, dir);
    assert.equal(b.zutaten.aktualisiert, 8);
    assert.equal(db.prepare('SELECT kcal FROM ingredients WHERE key=?').get('magerquark').kcal, 75);
    assert.equal(db.prepare('SELECT density_g_ml FROM ingredients WHERE key=?').get('magerquark').density_g_ml, 1.03);
    assert.equal(getRecipe(db, findRecipeIdBySlug(db, 'quark-beeren')).kcal, 233);
    assert.equal(count(db, 'recipes'), SEED.length + 4);
    assert.equal(searchRecipes(db, { q: 'Magerquark mit Beeren' }).length, 1); // Seed unverändert da
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('Fehlende Datei: Teil wird mit Meldung übersprungen; Rezepte rechnen mit Zutaten aus der DB', () => {
  const db = openDb(':memory:');
  const dir = tempDir();
  try {
    cpSync(join(FIX, 'zutaten.json'), join(dir, 'zutaten.json'));
    const b = importKatalog(db, dir);
    assert.equal(b.zutaten.neu, 8);
    assert.equal(b.produkte.gelesen, false);
    assert.match(b.produkte.meldung, /produkte\.json fehlt/);
    assert.equal(b.rezepte.gelesen, false);
    assert.match(b.rezepte.meldung, /rezepte\.json fehlt/);
    assert.equal(count(db, 'products'), 0);

    rmSync(join(dir, 'zutaten.json'));
    cpSync(join(FIX, 'rezepte.json'), join(dir, 'rezepte.json'));
    const c = importKatalog(db, dir);
    assert.equal(c.zutaten.gelesen, false);
    assert.equal(c.rezepte.neu, 2);
    assert.equal(getRecipe(db, findRecipeIdBySlug(db, 'ruehrei-hafer')).kcal, 349);
    // Bild relativ zum gelesenen Katalog: hier fehlt bilder/ → kein Bild, Hinweis
    assert.equal(getRecipe(db, findRecipeIdBySlug(db, 'quark-beeren')).image_url, null);

    writeFileSync(join(dir, 'produkte.json'), '{kaputt');
    const d = importKatalog(db, dir);
    assert.equal(d.produkte.gelesen, false);
    assert.match(d.produkte.meldung, /JSON/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('Dateiformat: Liste oder Objekt mit Liste (rezepte/zutaten/produkte) werden gelesen', () => {
  const dir = tempDir();
  try {
    writeFileSync(join(dir, 'a.json'), '[{"key":"x"}]');
    writeFileSync(join(dir, 'b.json'), '{"version":1,"zutaten":[{"key":"y"}]}');
    writeFileSync(join(dir, 'c.json'), '{"version":1}');
    assert.deepEqual(readKatalogFile(join(dir, 'a.json'), 'zutaten').liste, [{ key: 'x' }]);
    assert.deepEqual(readKatalogFile(join(dir, 'b.json'), 'zutaten').liste, [{ key: 'y' }]);
    assert.match(readKatalogFile(join(dir, 'c.json'), 'zutaten').meldung, /Liste/);
    assert.match(readKatalogFile(join(dir, 'fehlt.json'), 'zutaten').meldung, /fehlt/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('Bericht als Text nennt Zahlen und Gründe', () => {
  const db = openDb(':memory:');
  const t = formatReport(importKatalog(db, FIX));
  assert.match(t, /Zutaten: 8 neu, 0 aktualisiert, 1 übersprungen/);
  assert.match(t, /Produkte: 2 neu, 0 aktualisiert, 1 übersprungen/);
  assert.match(t, /Rezepte: 2 neu, 0 aktualisiert, 2 übersprungen/);
  assert.match(t, /gurkensalat: .*Stückgewicht/);
  assert.match(t, /fehlt\.jpg/);
});

test('scripts/import-katalog.js: Pfad als Argument, DB aus DATA_DIR, zweimal laufen = gleiche Zahlen', () => {
  const data = tempDir();
  try {
    const script = join(here, '..', 'scripts', 'import-katalog.js');
    const run = () => execFileSync(process.execPath, [script, FIX], { env: { ...process.env, DATA_DIR: data }, encoding: 'utf8' });
    const a = run();
    assert.match(a, /Zutaten: 8 neu, 0 aktualisiert, 1 übersprungen/);
    assert.match(a, /Rezepte: 2 neu/);
    const b = run();
    assert.match(b, /Zutaten: 0 neu, 8 aktualisiert, 1 übersprungen/);
    assert.match(b, /Rezepte: 0 neu, 2 aktualisiert, 2 übersprungen/);
    assert.ok(existsSync(join(data, 'kostbar-alt.db')));
    const db = new DatabaseSync(join(data, 'kostbar-alt.db'));
    try { assert.equal(count(db, 'recipes'), 4); assert.equal(count(db, 'products'), 2); } finally { db.close(); }
    // nicht vorhandener Katalog → Exit-Code ≠ 0
    assert.throws(() => execFileSync(process.execPath, [script, join(data, 'gibtsnicht')], { env: { ...process.env, DATA_DIR: data }, stdio: 'pipe' }));
  } finally { rmSync(data, { recursive: true, force: true }); }
});
