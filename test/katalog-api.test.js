import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import net from 'node:net';
import { mkdtempSync, rmSync, cpSync, writeFileSync, readFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { openDb } from '../src/db.js';
import { createHandler } from '../src/app.js';
import { importKatalog } from '../src/katalog.js';
import { seedRecipes } from '../src/seed.js';

const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, '..', 'public');
const FIX = join(here, 'fixtures', 'katalog');
let srv, base, db, kat;
before(async () => {
  // Kopie des Fixtures, ergänzt um eine webp-Datei und eine Nicht-Bild-Datei unter bilder/
  kat = mkdtempSync(join(tmpdir(), 'mahlzeit-bilder-'));
  cpSync(FIX, kat, { recursive: true });
  writeFileSync(join(kat, 'bilder', 'rezepte', 'test.webp'), Buffer.from('RIFF\x1a\x00\x00\x00WEBPVP8L', 'latin1'));
  writeFileSync(join(kat, 'bilder', 'notiz.txt'), 'nicht ausliefern');
  db = openDb(':memory:');
  seedRecipes(db);
  importKatalog(db, kat);
  srv = createServer(createHandler(db, pub, { katalogDir: kat }));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => { srv.close(); rmSync(kat, { recursive: true, force: true }); });
const get = (path) => fetch(base + path);
const json = async (path) => { const r = await get(path); assert.equal(r.status, 200, path); return r.json(); };
const roh = (path, method = 'GET') => new Promise((res) => {
  const s = net.connect(srv.address().port, '127.0.0.1', () => s.write(`${method} ${path} HTTP/1.1\r\nHost: 127.0.0.1:${srv.address().port}\r\nConnection: close\r\n\r\n`));
  let d = ''; s.on('data', c => d += c); s.on('end', () => res(d));
});

test('GET /bilder/… liefert Bilder aus <KATALOG_DIR>/bilder mit Content-Type und Cache-Header', async () => {
  const jpg = await get('/bilder/rezepte/quark-beeren.jpg');
  assert.equal(jpg.status, 200);
  assert.equal(jpg.headers.get('content-type'), 'image/jpeg');
  assert.match(jpg.headers.get('cache-control'), /max-age=\d+/);
  assert.equal(jpg.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await jpg.arrayBuffer()), readFileSync(join(FIX, 'bilder', 'rezepte', 'quark-beeren.jpg')));
  // S-12: Produktfotos liegen persönlich unter /fotos/ und sind über den Katalogpfad gesperrt.
  assert.equal((await get('/bilder/produkte/4000000000001.png')).status, 404);
  const webp = await get('/bilder/rezepte/test.webp');
  assert.equal(webp.headers.get('content-type'), 'image/webp');
  await webp.arrayBuffer();
  assert.equal((await get('/bilder/rezepte/gibtsnicht.jpg')).status, 404);
  assert.equal((await get('/bilder/notiz.txt')).status, 404); // nur Bildformate
  assert.equal((await get('/bilder/rezepte')).status, 404);
  assert.equal((await fetch(base + '/bilder/rezepte/quark-beeren.jpg', { method: 'POST' })).status, 405);
});

test('GET /bilder/… wehrt Pfadausbruch ab (.., %2e%2e, %2f, %5c)', async () => {
  for (const p of ['/bilder/..%2fzutaten.json', '/bilder/..%2f..%2fpackage.json', '/bilder/%2e%2e%2fzutaten.json', '/bilder/%2e%2e/zutaten.json',
    '/bilder/rezepte/..%2f..%2fzutaten.json', '/bilder/..%5czutaten.json', '/bilder/..%5c..%5c..%5cserver.js', '/bilder/../zutaten.json',
    '/bilder/%2e%2e%2f%2e%2e%2fserver.js', '/bilder/%00.jpg']) {
    const a = await roh(p);
    assert.match(a, /^HTTP\/1\.1 (400|403|404)/, p);
    assert.doesNotMatch(a, /magerquark|"name": "mahlzeit"|createServer/, p);
  }
});

test('Symlinks im Bildordner führen nicht aus dem Ordner heraus', { skip: process.platform === 'win32' }, async (t) => {
  const aussen = mkdtempSync(join(tmpdir(), 'mz-aussen-'));
  const ziel = join(aussen, 'geheim.png');
  writeFileSync(ziel, 'GEHEIM');
  t.after(() => rmSync(aussen, { recursive: true, force: true }));
  const link = join(kat, 'bilder', 'link.png');
  symlinkSync(ziel, link);
  t.after(() => rmSync(link, { force: true }));

  const r = await fetch(base + '/bilder/link.png');
  assert.equal(r.status, 403);
  assert.ok(!(await r.text()).includes('GEHEIM'));
});

test('GET /api/ingredients: alle Zutaten mit Bild-URL', async () => {
  const z = await json('/api/ingredients');
  assert.equal(z.length, 8);
  const q = z.find(x => x.key === 'magerquark');
  assert.equal(q.name, 'Magerquark');
  assert.equal(q.image_url, '/bilder/produkte/4000000000001.png');
  assert.equal(q.pack_amount, 500);
  assert.equal(z.find(x => x.key === 'ei').piece_weight_g, 60);
});

test('GET /api/products: Suche nach Name/Marke, Filter nach Zutat, Bild-URL und Nährwerte je 100 g', async () => {
  // Antwort seit Scheibe 1c: { total, limit, offset, items }
  const seite = await json('/api/products');
  assert.equal(seite.total, 2);
  const alle = seite.items;
  assert.equal(alle.length, 2);
  const p = alle.find(x => x.barcode === '4000000000001');
  assert.equal(p.image_url, '/bilder/produkte/4000000000001.png');
  assert.equal(p.brand, 'Testhof');
  assert.equal(p.ingredient_name, 'Magerquark');
  assert.deepEqual([p.pack_amount, p.pack_unit, p.kcal, p.carbs, p.protein, p.fat], [500, 'g', 66, 4.1, 12, 0.2]);
  assert.equal(p.license, 'CC BY-SA 3.0');
  assert.equal(alle.find(x => x.barcode === '4000000000002').image_url, null);
  assert.deepEqual((await json('/api/products?q=testhof')).items.map(x => x.barcode), ['4000000000001']); // Marke, ohne Groß/Klein
  assert.deepEqual((await json('/api/products?q=HAFER')).items.map(x => x.barcode), ['4000000000002']); // Name
  assert.deepEqual((await json('/api/products?ingredient=magerquark')).items.map(x => x.barcode), ['4000000000001']);
  assert.deepEqual((await json('/api/products?q=gibtsnicht')).items, []);
  assert.deepEqual((await json('/api/products?q=%25')).items, []); // % ist kein Platzhalter
  // POST ist seit O2 der Weg, ein eigenes Produkt zu erfassen; ein leerer Rumpf ist ungültig, keine Methode.
  const leer = await fetch(base + '/api/products', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(leer.status, 400);
  assert.ok((await leer.json()).errors.some(e => e.field === 'barcode'));
});

test('Rezept-Antworten enthalten slug, tags, Bild-URL und Bildnachweis; Plan-Slots die Bild-URL', async () => {
  const liste = await json('/api/recipes?q=quark mit beeren');
  const r = liste.find(x => x.slug === 'quark-beeren');
  assert.ok(r);
  assert.equal(r.image_url, '/bilder/rezepte/quark-beeren.jpg');
  assert.deepEqual(r.tags, ['schnell', 'vegetarisch']);
  const d = await json('/api/recipes/' + r.id);
  assert.deepEqual([d.image_url, d.image_author, d.image_license, d.image_source, d.slug],
    ['/bilder/rezepte/quark-beeren.jpg', 'Testfotograf', 'CC BY 4.0', 'https://commons.wikimedia.org/wiki/File:Test.jpg', 'quark-beeren']);
  assert.equal(d.nutrition_source, 'berechnet');
  assert.equal(d.estimated, false);
  // Bild-URL wird tatsächlich ausgeliefert
  assert.equal((await get(d.image_url)).status, 200);

  const plan = await (await fetch(base + '/api/plan/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ weekStart: '2026-11-16', seed: 3 }) })).json();
  for (const tag of plan.days) for (const it of Object.values(tag.items)) if (it && !it.fixed) assert.ok('image_url' in it, it.title);
  const alt = await json('/api/plan/alternatives?weekStart=2026-11-16&day=2&role=fruehstueck');
  assert.ok(alt.every(a => 'image_url' in a.recipe));
});

test('Ohne Katalog-Ordner liefert /bilder/… 404 statt Fehler', async () => {
  const s = createServer(createHandler(db, pub));
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  try {
    const r = await fetch(`http://127.0.0.1:${s.address().port}/bilder/rezepte/quark-beeren.jpg`);
    assert.equal(r.status, 404);
  } finally { s.close(); }
});

test('UI: Heute ist Startansicht; Rezepte und Produkte bleiben erreichbar; Kartenbilder sind lazy', async () => {
  const html = await (await get('/')).text();
  assert.match(html, /<nav data-component="tab-leiste" aria-label="Hauptmenü"><\/nav>/);
  const js = await (await get('/app.js')).text();
  assert.match(js, /Produktdaten:/);
  assert.match(js, /loading: 'lazy'/);
  assert.match(js, /image_url/);
  assert.match(js, /\/products\?/);
  assert.match(js, /Suche nach Produkt/);
  assert.match(js, /image_author/);
  assert.match(js, /image_license/);
  assert.match(js, /platzhalter/);
  const css = await (await get('/kospa/style.css')).text();
  assert.match(css, /\.bild/);
});

test('Service Worker: Bilder cache-first, API mit eigenem Cache, Shell und Aufräumen getrennt', async () => {
  const sw = await (await get('/sw.js')).text();
  assert.match(sw, /IMAGE_CACHE = 'kostbar-bilder-1'/);
  assert.match(sw, /API_CACHE = 'kostbar-api-1'/);
  assert.match(sw, /SHELL_CACHE = 'kostbar-shell-[1-9][0-9]*'/);
  assert.match(sw, /bilder\|extern\\\/bilder\|ki-bilder/);
  assert.match(sw, /startsWith\('\/api\/'\)/);
  assert.match(sw, /SHELL = \[/);
  // Aufräumen löscht nur, was nicht im Set der aktuellen Caches steht
  assert.match(sw, /aktuell\.has\(name\)/);
  // Altlasten des alten Namens werden weiterhin entfernt
  assert.match(sw, /startsWith\('tellerkreis-'\)/);
});
