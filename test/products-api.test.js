import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { openDb } from '../src/db.js';
import { createHandler } from '../src/app.js';
import { importKatalog } from '../src/katalog.js';
import { importOff } from '../src/off-import.js';
import { saveProductCategory } from '../src/product-categories.js';
import { serviceWorker } from './helpers/service-worker.js';

const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, '..', 'public');
let srv, base, db;
before(async () => {
  db = openDb(':memory:');
  importKatalog(db, join(here, 'fixtures', 'katalog'));
  await importOff(db, createReadStream(join(here, 'fixtures', 'off-sample.csv.gz')).pipe(createGunzip()), { today: '2026-11-18' });
  srv = createServer(createHandler(db, pub));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => srv.close());
const json = async (path, status = 200) => { const r = await fetch(base + path); assert.equal(r.status, status, path); return r.json(); };

test('GET /api/products: Seite mit total/limit/offset/items, handverlesene zuerst', async () => {
  const s = await json('/api/products');
  assert.equal(s.total, 20);
  assert.equal(s.limit, 24);
  assert.equal(s.offset, 0);
  assert.equal(s.items.length, 20);
  assert.deepEqual(s.items.slice(0, 2).map(p => p.curated), [true, true]);
  assert.ok(s.items.slice(2).every(p => p.curated === false && p.source === 'off-export'));
});

test('Suche: Teilwort über alle Produkte, handverlesene zuerst, dann Relevanz (Name beginnt mit Suchwort)', async () => {
  const s = await json('/api/products?q=quark');
  assert.deepEqual(s.items.map(p => p.barcode), ['4000000000001', '4000000000120']); // Magerquark (Katalog), Speisequark (OFF)
  assert.equal(s.total, 2);
  // ohne Umlaute / Groß-Klein; Marke zählt
  assert.deepEqual((await json('/api/products?q=KASEREI')).items.map(p => p.barcode), ['4000000000105']);
  assert.deepEqual((await json('/api/products?q=kölln')).items.map(p => p.barcode), ['4000000000101']);
  // mehrere Wörter: alle müssen vorkommen
  assert.deepEqual((await json('/api/products?q=hafer kernig')).items.map(p => p.barcode), ['4000000000101']);
  // Relevanz: Name beginnt mit dem Suchwort vor Treffern mitten im Namen
  assert.deepEqual((await json('/api/products?q=hafer')).items.map(p => p.barcode), ['4000000000002', '4000000000130', '4000000000101']);
  // kurze Suchwörter (< 3 Zeichen) gehen auch
  assert.ok((await json('/api/products?q=öl')).items.some(p => p.barcode === '4000000000128'));
  // Barcode direkt
  assert.deepEqual((await json('/api/products?q=4000000000119')).items.map(p => p.name), ['Pils']);
  // % ist ein Zeichen, kein Platzhalter: nur der Name mit „%" trifft
  assert.deepEqual((await json('/api/products?q=%25')).items.map(p => p.barcode), ['4000000000102']);
  assert.deepEqual((await json('/api/products?q=%22')).items, []);
});

test('Produktkategorien: Haupt- und Unterordner filtern, Metadaten in der Antwort', async () => {
  db.prepare(`UPDATE products SET categories='en:beverages,en:waters' WHERE barcode='4000000000102'`).run();
  db.prepare(`UPDATE products SET categories='en:dairies,en:milks' WHERE barcode='4000000000103'`).run();
  const row = code => db.prepare(`SELECT p.*, i.department AS ingredient_department FROM products p
    LEFT JOIN ingredients i ON i.key=p.ingredient_key WHERE p.barcode=?`).get(code);
  saveProductCategory(db, row('4000000000102'));
  saveProductCategory(db, row('4000000000103'));
  const getraenke = await json('/api/products?group=beverages&page=1&limit=100');
  assert.ok(getraenke.items.some(p => p.barcode === '4000000000102'));
  assert.ok(getraenke.items.every(p => p.category_group === 'beverages'));
  assert.equal(getraenke.items.find(p => p.barcode === '4000000000102').category_label, 'Getränke');
  const milch = await json('/api/products?group=dairy&subgroup=milk&limit=100');
  assert.ok(milch.items.some(p => p.barcode === '4000000000103'));
  assert.ok(milch.items.every(p => p.category_group === 'dairy' && p.category_subgroup === 'milk'));
  assert.equal(milch.items.find(p => p.barcode === '4000000000103').category_label, 'Milchprodukte & Eier');
  await json('/api/products?group=unbekannt', 400);
  await json('/api/products?subgroup=milk', 400);
  await json('/api/products?group=dairy&subgroup=unbekannt', 400);
});

test('Kategorieübersicht: Gesamtzahlen und Unterordner mit Produktzahlen', async () => {
  const s = await json('/api/product-categories');
  assert.equal(s.total, 20);
  assert.ok(s.groups.length >= 10);
  assert.ok(s.groups.some(g => g.key === 'dairy' && g.label === 'Milchprodukte & Eier'));
  const dairy = await json('/api/product-categories?group=dairy');
  assert.equal(dairy.group.key, 'dairy');
  assert.ok(dairy.subgroups.some(g => g.key === 'milk' && g.count > 0));
  assert.ok(dairy.subgroups.some(g => g.key === 'cheese'));
  await json('/api/product-categories?group=unbekannt', 400);
});

test('Paging: page/limit/offset, Standard 24, höchstens 100; ungültige Werte → 400', async () => {
  const a = await json('/api/products?limit=5');
  const b = await json('/api/products?limit=5&offset=5');
  assert.equal(a.items.length, 5); assert.equal(b.items.length, 5);
  assert.equal(new Set([...a.items, ...b.items].map(p => p.barcode)).size, 10);
  assert.equal((await json('/api/products?limit=1000')).limit, 100);
  const leer = await json('/api/products?offset=500');
  assert.deepEqual([leer.total, leer.items.length], [20, 0]);
  for (const q of ['limit=0', 'limit=abc', 'offset=-1', 'offset=1.5']) await json('/api/products?' + q, 400);
});

test('Antwortfelder: Proxy-Bild für OFF, lokales Bild für Katalog, Nutri-Score, Packung optional', async () => {
  const s = await json('/api/products?q=haferflocken');
  const kat = s.items.find(p => p.barcode === '4000000000101');
  assert.equal(kat.image_url, '/bilder/produkt/4000000000101');
  assert.equal(kat.nutriscore, 'a');
  const m = (await json('/api/products?q=magerquark')).items.find(p => p.barcode === '4000000000001');
  assert.equal(m.image_url, '/bilder/produkte/4000000000001.png');
  assert.equal(m.ingredient_name, 'Magerquark');
  assert.deepEqual((await json('/api/products?ingredient=magerquark')).items.map(p => p.barcode), ['4000000000001']);
});

test('GET /api/products/:barcode → Produkt oder 404', async () => {
  const p = await json('/api/products/4000000000104');
  assert.equal(p.name, 'Freilandeier Größe M');
  assert.deepEqual([p.pack_amount, p.pack_unit], [10, 'stk']);
  assert.equal(p.curated, false);
  assert.equal((await json('/api/products/4000000000001')).curated, true);
  await json('/api/products/4999999999999', 404);
  await json('/api/products/abc', 404);
});

test('UI Produkte-Tab: Ordner, echte Seiten, Remote-Bilder lazy ohne Referrer, OFF-Kennzeichnung, Nutri-Score', async () => {
  const html = await (await fetch(base + '/')).text();
  assert.match(html, /logo\.svg/);
  const js = await (await fetch(base + '/app.js')).text();
  assert.doesNotMatch(js, /Mehr laden/);
  assert.match(js, /product-categories/);
  assert.match(js, /produkt-ordner-grid/);
  assert.match(js, /seitenzahlen/);
  assert.match(js, /limit: '24'/);
  assert.match(js, /category_subgroup_label/);
  assert.match(js, /referrerpolicy: 'no-referrer'/);
  assert.match(js, /loading: 'lazy'/);
  assert.match(js, /Open Food Facts/);
  assert.match(js, /Filter zurücksetzen/);
  assert.match(js, /produkt-suche/);
  assert.match(js, /Desserts/);
  assert.match(js, /Getränke/);
  assert.match(js, /kategorie-gross/);
  assert.match(js, /'aria-label': 'Produkte suchen'/);
  assert.match(js, /'aria-label': 'Produktpfad'/);
  assert.match(js, /rezept-toolbar/);
  assert.doesNotMatch(js, /Wähle eine Kategorie oder suche direkt nach einem Rezept/);
  assert.match(js, /Nährwerte unvollständig/);
  assert.match(js, /world\.openfoodfacts\.org\/product\//);
  assert.match(js, /nutriscore/);
  assert.match(js, /onerror/); // Platzhalter bei Fehler
  const css = await (await fetch(base + '/kospa/style.css')).text();
  assert.match(css, /\.ns-a/); assert.match(css, /\.ns-e/);
  assert.match(css, /max-width:76rem/);
  assert.match(css, /\.produkte-karten/);
  assert.match(css, /\.produkt-ordner-grid/);
  assert.match(css, /\.seitenzahlen/);
  assert.match(css, /\.karten\{display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.doesNotMatch(css, /rezept-hintergrund|produkt-hintergrund/);
  assert.match(css, /--bg:#fbf7ed/);
  assert.match(css, /--cy:#4e7a3d/);
  assert.doesNotMatch(css, /#0e7490|#22d3ee/);
  assert.equal((await fetch(base + '/logo.svg')).status, 200);
});

test('Service Worker: fremde Hosts (Remote-Produktbilder) werden nie gecacht', async () => {
  const sw = serviceWorker(async () => new Response('fremd', { headers: { 'content-type': 'image/jpeg' } }));
  const antwort = await sw.anfrage('https://images.openfoodfacts.org/images/products/4000000000101/front_de.3.200.jpg');
  assert.equal(antwort, undefined, 'der Worker behandelt fremde Hosts gar nicht');
  assert.deepEqual(sw.cacheNamen(), []);
  assert.deepEqual(sw.abrufe(), [], 'fremde Bilder werden nicht einmal vom Worker geladen');
});
