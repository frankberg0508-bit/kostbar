// Scheibe 1d — externe Rezepte (Wikibooks-Kochbuch, TheMealDB) mit Quellenangabe. Nur Fixture + Temp-DB.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import net from 'node:net';
import { mkdtempSync, rmSync, cpSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb, MIGRATIONS } from '../src/db.js';
import { importKatalog, formatReport } from '../src/katalog.js';
import { getRecipe, findRecipeIdBySlug, normalizeImagePath, imageUrl } from '../src/recipes.js';
import { createHandler } from '../src/app.js';
import { serviceWorker, IMAGE_CACHE } from './helpers/service-worker.js';

const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, '..', 'public');
const FIX = join(here, 'fixtures', 'katalog');
const EXT = join(FIX, 'extern', 'rezepte-extern.json');
const count = (db, t) => db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c;
const tempDir = () => mkdtempSync(join(tmpdir(), 'mahlzeit-ext-'));
const bySlug = (db, slug) => getRecipe(db, findRecipeIdBySlug(db, slug));

// ---------- Migration 5 ----------
test('Migration 5: Rezept-Spalten für Quelle, Textlizenz, Autoren, angepasst', () => {
  const db = openDb(':memory:');
  assert.ok(MIGRATIONS.length >= 5);
  const s = db.prepare('PRAGMA table_info(recipes)').all();
  for (const n of ['source_name', 'source_url', 'text_license', 'text_authors', 'adapted']) assert.ok(s.some(c => c.name === n), 'recipes.' + n);
  assert.equal(s.find(c => c.name === 'adapted').dflt_value, '0');
  db.close();
});

test('Migration 4 → 5: bestehende Rezepte, Zutaten und Schritte bleiben erhalten', () => {
  const dir = tempDir();
  try {
    const file = join(dir, 'v4.db');
    const alt = new DatabaseSync(file);
    alt.exec(MIGRATIONS[0]); alt.exec(MIGRATIONS[1]); alt.exec(MIGRATIONS[2]); MIGRATIONS[3](alt); alt.exec('PRAGMA user_version = 4');
    alt.exec(`INSERT INTO recipes(title,category,role,prep_min,servings,kcal,carbs,protein,fat,nutrition_source,tolerance_note,slug,image,tags)
      VALUES ('Quark mit Beeren','Quark','fruehstueck',5,1,213,17,31,1,'berechnet','Kein Saft','quark-beeren','bilder/rezepte/q.jpg','["schnell"]')`);
    alt.exec(`INSERT INTO recipe_ingredients(recipe_id,pos,name,amount,unit,ingredient_key) VALUES (1,0,'Magerquark',250,'g','magerquark')`);
    alt.exec(`INSERT INTO recipe_steps(recipe_id,pos,text) VALUES (1,0,'Verrühren.')`);
    alt.close();
    const db = openDb(file);
    try {
      assert.equal(db.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
      const r = getRecipe(db, 1);
      assert.deepEqual([r.title, r.slug, r.kcal, r.tolerance_note, r.image_url, r.tags], ['Quark mit Beeren', 'quark-beeren', 213, 'Kein Saft', '/bilder/rezepte/q.jpg', ['schnell']]);
      assert.deepEqual(r.ingredients.map(i => i.name), ['Magerquark']);
      assert.deepEqual(r.steps, ['Verrühren.']);
      assert.deepEqual([r.source_name, r.source_url, r.text_license, r.text_authors, r.adapted], [null, null, null, null, false]);
    } finally { db.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ---------- Bildpfade unter extern/bilder ----------
test('Bildpfade: extern/bilder/… ist erlaubt (auch mit Präfix katalog/), Ausbruch nicht', () => {
  assert.equal(normalizeImagePath('extern/bilder/wb-x.jpg'), 'extern/bilder/wb-x.jpg');
  assert.equal(normalizeImagePath('katalog/extern/bilder/wb-x.jpg'), 'extern/bilder/wb-x.jpg');
  assert.equal(normalizeImagePath('katalog\\extern\\bilder\\wb-x.png'), 'extern/bilder/wb-x.png');
  for (const bad of ['extern/x.jpg', 'extern/bilder/', 'extern/bilder/../../server.js', 'extern/../bilder/x.jpg', 'extern/bilder/x.json', 'extern/cache/x.jpg'])
    assert.throws(() => normalizeImagePath(bad), undefined, bad);
  assert.equal(imageUrl('extern/bilder/wb x.jpg'), '/extern/bilder/wb%20x.jpg');
});

// ---------- Import ----------
test('Import: externe Rezepte mit Quelle, Lizenz, Autoren, angepasst; eigene Rezepte bekommen source_name „eigen"', () => {
  const db = openDb(':memory:');
  const b = importKatalog(db, FIX);
  assert.equal(b.extern.gelesen, true);
  assert.deepEqual([b.extern.neu, b.extern.aktualisiert, b.extern.uebersprungen.length], [2, 0, 0]);
  assert.equal(b.rezepte.neu, 2);
  assert.equal(count(db, 'recipes'), 4);

  const wb = bySlug(db, 'wb-quark-beeren');
  assert.deepEqual([wb.source_name, wb.source_url, wb.text_license, wb.text_authors, wb.adapted],
    ['wikibooks', 'https://de.wikibooks.org/wiki/Kochbuch/_Beerenquark', 'CC BY-SA 4.0', 'Wikibooks-Autoren, siehe Versionsgeschichte', true]);
  assert.equal(wb.tolerance_note, 'Angepasst: 1 EL Zucker weggelassen.');
  assert.equal(wb.image_url, '/extern/bilder/wb-quark-beeren.jpg');
  assert.deepEqual([wb.image_author, wb.image_license], ['Testfotograf', 'CC0']);
  // gleiche Nährwertrechnung wie bei rezepte.json: 2,5 × 67 + 45 = 212,5 → 213 kcal; KH 10 + 7 = 17
  assert.deepEqual([wb.kcal, wb.carbs, wb.protein, wb.fat, wb.nutrition_source], [213, 17, 31, 1, 'berechnet']);

  const mdb = bySlug(db, 'mdb-ei-gurke');
  assert.deepEqual([mdb.source_name, mdb.source_url, mdb.adapted], ['themealdb', 'https://www.themealdb.com/meal/1', false]);
  assert.equal(mdb.text_license, 'eigener Text (Zutaten/Mengen nach TheMealDB)');
  assert.equal(mdb.image_url, null);
  // je Portion: 120 g Ei (164,4 kcal) + 5 g Öl (44,2) + 100 g Gurke (12) = 220,6 → 221; KH 1,8 + 1,8 → 4
  assert.deepEqual([mdb.kcal, mdb.carbs, mdb.protein, mdb.fat], [221, 4, 15, 17]);

  const eigen = bySlug(db, 'quark-beeren');
  assert.deepEqual([eigen.source_name, eigen.source_url, eigen.adapted], ['eigen', null, false]);
});

test('Import externer Rezepte ist idempotent: zweimal = gleiche Zahlen, gleiche IDs', () => {
  const db = openDb(':memory:');
  importKatalog(db, FIX);
  const tabellen = ['recipes', 'recipe_ingredients', 'recipe_steps'];
  const vorher = tabellen.map(t => count(db, t));
  const id = findRecipeIdBySlug(db, 'wb-quark-beeren');
  const b = importKatalog(db, FIX);
  assert.deepEqual(tabellen.map(t => count(db, t)), vorher);
  assert.deepEqual([b.extern.neu, b.extern.aktualisiert, b.extern.uebersprungen.length], [0, 2, 0]);
  assert.equal(findRecipeIdBySlug(db, 'wb-quark-beeren'), id);
  assert.equal(bySlug(db, 'wb-quark-beeren').source_name, 'wikibooks');
});

test('Ungültige externe Einträge werden mit Grund übersprungen; slug eines eigenen Rezepts wird nicht überschrieben', () => {
  const db = openDb(':memory:');
  const dir = tempDir();
  try {
    cpSync(FIX, dir, { recursive: true });
    const datei = join(dir, 'extern', 'rezepte-extern.json');
    const d = JSON.parse(readFileSync(datei, 'utf8'));
    const basis = d.rezepte[1];
    d.rezepte.push({ ...basis, slug: 'fremde-quelle', quelle: 'chefkoch' });
    d.rezepte.push({ ...basis, slug: 'boeser-link', quelleUrl: 'javascript:alert(1)' });
    d.rezepte.push({ ...basis, slug: 'ohne-lizenz', textLizenz: '' });
    d.rezepte.push({ ...basis, slug: 'angepasst-text', angepasst: 'ja' });
    d.rezepte.push({ ...basis, slug: 'quark-beeren', titel: 'Fremder Quark' }); // gehört rezepte.json
    writeFileSync(datei, JSON.stringify(d));
    const b = importKatalog(db, dir);
    assert.equal(b.extern.neu, 2);
    const grund = (id) => (b.extern.uebersprungen.find(u => u.id === id)?.gruende ?? []).join(' ');
    assert.match(grund('fremde-quelle'), /quelle/);
    assert.match(grund('boeser-link'), /quelleUrl/);
    assert.match(grund('ohne-lizenz'), /textLizenz/);
    assert.match(grund('angepasst-text'), /angepasst/);
    assert.match(grund('quark-beeren'), /slug/);
    assert.equal(b.extern.uebersprungen.length, 5);
    for (const s of ['fremde-quelle', 'boeser-link', 'ohne-lizenz', 'angepasst-text']) assert.equal(findRecipeIdBySlug(db, s), null, s);
    const eigen = bySlug(db, 'quark-beeren');
    assert.deepEqual([eigen.title, eigen.source_name], ['Quark mit Beeren', 'eigen']);
    // auch im zweiten Lauf (eigenes Rezept steht schon in der DB) bleibt es eigen
    importKatalog(db, dir);
    assert.deepEqual([bySlug(db, 'quark-beeren').title, bySlug(db, 'quark-beeren').source_name], ['Quark mit Beeren', 'eigen']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('Fehlt extern/rezepte-extern.json, wird der Teil mit Meldung übersprungen', () => {
  const db = openDb(':memory:');
  const dir = tempDir();
  try {
    for (const f of ['zutaten.json', 'rezepte.json']) cpSync(join(FIX, f), join(dir, f));
    const b = importKatalog(db, dir);
    assert.equal(b.extern.gelesen, false);
    assert.match(b.extern.meldung, /rezepte-extern\.json fehlt/);
    assert.equal(b.rezepte.neu, 2);
    assert.match(formatReport(b), /^Externe Rezepte: rezepte-extern\.json fehlt — übersprungen$/m);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('Bericht hat eine eigene Zeile „Externe Rezepte: …"', () => {
  const db = openDb(':memory:');
  const t = formatReport(importKatalog(db, FIX));
  assert.match(t, /^Rezepte: 2 neu, 0 aktualisiert, 2 übersprungen$/m);
  assert.match(t, /^Externe Rezepte: 2 neu, 0 aktualisiert, 0 übersprungen$/m);
});

// ---------- API, Bildroute, UI ----------
let srv, base, db, kat;
before(async () => {
  kat = mkdtempSync(join(tmpdir(), 'mahlzeit-ext-api-'));
  cpSync(FIX, kat, { recursive: true });
  writeFileSync(join(kat, 'extern', 'bilder', 'notiz.txt'), 'nicht ausliefern');
  db = openDb(':memory:');
  importKatalog(db, kat);
  srv = createServer(createHandler(db, pub, { katalogDir: kat }));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => { srv.close(); db.close(); rmSync(kat, { recursive: true, force: true }); });
const get = (path) => fetch(base + path);
const json = async (path) => { const r = await get(path); assert.equal(r.status, 200, path); return r.json(); };
const roh = (path) => new Promise((res) => {
  const s = net.connect(srv.address().port, '127.0.0.1', () => s.write(`GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${srv.address().port}\r\nConnection: close\r\n\r\n`));
  let d = ''; s.on('data', c => d += c); s.on('end', () => res(d));
});

test('API: Rezeptliste und Detail enthalten Quelle, Lizenz, Autoren, angepasst; Bearbeiten behält sie', async () => {
  const liste = await json('/api/recipes');
  const wb = liste.find(r => r.slug === 'wb-quark-beeren');
  assert.deepEqual([wb.source_name, wb.adapted], ['wikibooks', true]);
  assert.equal(liste.find(r => r.slug === 'quark-beeren').source_name, 'eigen');
  const d = await json('/api/recipes/' + wb.id);
  assert.deepEqual([d.source_name, d.source_url, d.text_license, d.text_authors, d.adapted],
    ['wikibooks', 'https://de.wikibooks.org/wiki/Kochbuch/_Beerenquark', 'CC BY-SA 4.0', 'Wikibooks-Autoren, siehe Versionsgeschichte', true]);
  // Die Oberfläche schickt die Quellenfelder beim Bearbeiten nicht mit → gespeicherte Werte bleiben
  const { title, category, role, prep_min, servings, kcal, carbs, protein, fat, nutrition_source, tolerance_note, ingredients, steps } = d;
  const put = await fetch(base + '/api/recipes/' + wb.id, { method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: title + ' (mein)', category, role, prep_min, servings, kcal, carbs, protein, fat, nutrition_source, tolerance_note, ingredients, steps }) });
  assert.equal(put.status, 200);
  const neu = await put.json();
  assert.deepEqual([neu.title, neu.source_name, neu.source_url, neu.text_license, neu.adapted],
    ['Beerenquark nach Wikibooks (mein)', 'wikibooks', 'https://de.wikibooks.org/wiki/Kochbuch/_Beerenquark', 'CC BY-SA 4.0', true]);
});

test('API: ungültige Quellenfelder werden mit 400 abgelehnt', async () => {
  const body = { title: 'X', role: 'snack', prep_min: 1, servings: 1, kcal: 10, carbs: 1, protein: 1, fat: 0, ingredients: [], steps: [], source_url: 'javascript:alert(1)', adapted: 'ja' };
  const r = await fetch(base + '/api/recipes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal(r.status, 400);
  const fehler = (await r.json()).errors.map(e => e.field);
  assert.ok(fehler.includes('source_url'));
  assert.ok(fehler.includes('adapted'));
});

test('GET /extern/bilder/… liefert Bilder aus <KATALOG_DIR>/extern/bilder, sonst nichts aus extern/', async () => {
  const jpg = await get('/extern/bilder/wb-quark-beeren.jpg');
  assert.equal(jpg.status, 200);
  assert.equal(jpg.headers.get('content-type'), 'image/jpeg');
  assert.match(jpg.headers.get('cache-control'), /max-age=\d+/);
  assert.deepEqual(Buffer.from(await jpg.arrayBuffer()), readFileSync(join(FIX, 'extern', 'bilder', 'wb-quark-beeren.jpg')));
  const d = await json('/api/recipes/' + findRecipeIdBySlug(db, 'wb-quark-beeren'));
  assert.equal((await get(d.image_url)).status, 200);
  assert.equal((await get('/extern/bilder/gibtsnicht.jpg')).status, 404);
  assert.equal((await get('/extern/bilder/notiz.txt')).status, 404);
  assert.equal((await get('/extern/rezepte-extern.json')).status, 404);
  assert.equal((await fetch(base + '/extern/bilder/wb-quark-beeren.jpg', { method: 'POST' })).status, 405);
});

test('GET /extern/bilder/… wehrt Pfadausbruch ab (.., %2e%2e, %2f, %5c, %00)', async () => {
  for (const p of ['/extern/bilder/..%2frezepte-extern.json', '/extern/bilder/..%2f..%2fzutaten.json', '/extern/bilder/%2e%2e%2f%2e%2e%2fzutaten.json',
    '/extern/bilder/%2e%2e/rezepte-extern.json', '/extern/bilder/..%5c..%5czutaten.json', '/extern/bilder/..%5c..%5c..%5c..%5cserver.js',
    '/extern/bilder/../rezepte-extern.json', '/extern/bilder/..%2f..%2fbilder%2frezepte%2fquark-beeren.jpg', '/extern/bilder/%00.jpg',
    '/extern/bilder/%2e%2e%2f%2e%2e%2f%2e%2e%2fpackage.json']) {
    const a = await roh(p);
    assert.match(a, /^HTTP\/1\.1 (400|403|404)/, p);
    assert.doesNotMatch(a, /magerquark|wikibooks|"name": "mahlzeit"|createServer/i, p);
  }
});

test('UI: Quellenangabe unter den Schritten, Hinweis „angepasst für Diabetes", Quellen-Badge auf Karten; SW cacht /extern/bilder/', async () => {
  const js = await (await get('/app.js')).text();
  assert.match(js, /source_name/);
  assert.match(js, /Wikibooks-Kochbuch/);
  assert.match(js, /Zutaten nach /);
  assert.match(js, /Text eigene Fassung/);
  assert.match(js, /angepasst für Diabetes/i);
  assert.match(js, /text_authors/);
  assert.match(js, /quelle-badge/);
  const css = await (await get('/kospa/style.css')).text();
  assert.match(css, /\.quelle-badge/);
  const sw = serviceWorker(async () => new Response('jpg', { headers: { 'content-type': 'image/jpeg' } }));
  await sw.anfrage('/extern/bilder/rezepte/quark-beeren.jpg');
  assert.deepEqual(await sw.eintraege(IMAGE_CACHE), ['/extern/bilder/rezepte/quark-beeren.jpg']);
});
