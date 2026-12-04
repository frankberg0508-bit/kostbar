// O1 „Nehmen": Unbekannter Barcode → Live-Abfrage bei Open Food Facts, Treffer wird lokal gespeichert.
// O3: Ziel-Server über OFF_BASE konfigurierbar; Tests laufen ausschließlich gegen ein Testdouble im Prozess.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { openDb } from '../src/db.js';
import { createHandler } from '../src/app.js';
import { createOffClient, OffError, OFF_BASE } from '../src/off-client.js';

const pub = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const HEUTE = '2026-11-18';
let double, doubleBase, app, appBase, db, hits;

const produkt = (code, extra = {}) => ({
  status: 1,
  code,
  product: {
    code,
    product_name_de: 'Bio Haferdrink',
    product_name: 'Oat drink',
    brands: 'Testmarke, Zweitmarke',
    quantity: '1 l',
    nutriments: {
      'energy-kcal_100g': 46, carbohydrates_100g: 6.7, proteins_100g: 1, fat_100g: 1.5,
      sugars_100g: 3.3, fiber_100g: 0.8, salt_100g: 0.1,
    },
    categories_tags: ['en:plant-based-beverages', 'en:oat-milks', 'en:beverages'],
    nutriscore_grade: 'b',
    image_front_small_url: 'https://images.openfoodfacts.org/images/products/4000000000201/front_de.1.200.jpg',
    last_modified_t: 1700000000,
    ...extra,
  },
});

before(async () => {
  double = createServer((req, res) => {
    hits.push({ url: req.url, ua: req.headers['user-agent'] ?? '' });
    const m = /^\/api\/v2\/product\/(\d+)\.json/.exec(req.url);
    const send = (status, body, type = 'application/json') => {
      res.writeHead(status, { 'content-type': type }); res.end(typeof body === 'string' ? body : JSON.stringify(body));
    };
    if (!m) return send(404, { status: 0 });
    const code = m[1];
    if (code === '4000000000201') return send(200, produkt(code));
    if (code === '4000000000202') return send(200, { status: 0, code });
    if (code === '4000000000203') return send(200, produkt(code, { nutriments: { 'energy-kcal_100g': 500, carbohydrates_100g: 1, proteins_100g: 1, fat_100g: 1 } }));
    if (code === '4000000000204') return send(200, '{kaputt', 'application/json');
    if (code === '4000000000205') return send(500, { error: 'kaputt' });
    if (code === '4000000000206') return send(200, produkt(code, { product_name_de: '', product_name: '' }));
    if (code === '4000000000207') return send(200, produkt(code, { quantity: 'keine Angabe', image_front_small_url: 'https://boese.example/bild.jpg' }));
    if (code === '4000000000208') {
      // Langsam: der Client muss nach seiner Zeitgrenze aufgeben.
      return setTimeout(() => send(200, produkt(code)), 300);
    }
    if (code === '4000000000209') {
      // Kopfzeilen kommen sofort, der Rumpf nie: Das Zeitlimit muss auch das Lesen abdecken.
      res.writeHead(200, { 'content-type': 'application/json' });
      res.write('{"status":1,');
      return;
    }
    if (code === '4000000000210') return send(200, produkt(code, { product_name_de: '', product_name: 'Nur englisch' }));
    if (code === '4000000000212') { res.writeHead(302, { location: 'https://boese.example/produkt.json' }); return res.end(); }
    if (code === '4000000000213') return send(200, produkt(code, { quantity: '65 ml', nutriments: {} }));
    send(404, { status: 0 });
  });
  await new Promise(r => double.listen(0, '127.0.0.1', r));
  doubleBase = `http://127.0.0.1:${double.address().port}`;
  hits = [];

  db = openDb(':memory:');
  const client = createOffClient({ base: doubleBase, timeoutMs: 1000 });
  app = createServer(createHandler(db, pub, { offClient: client, clock: () => new Date(HEUTE + 'T10:00:00Z') }));
  await new Promise(r => app.listen(0, '127.0.0.1', r));
  appBase = `http://127.0.0.1:${app.address().port}`;
});
after(() => { app.close(); double.close(); });

const get = async (path) => {
  const r = await fetch(appBase + path);
  const text = await r.text();
  return { status: r.status, text, body: r.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null };
};

test('O3 Client: OFF_BASE ist konfigurierbar, Standard ist die Produktion; Kennung wird mitgeschickt', async () => {
  assert.equal(OFF_BASE, 'https://world.openfoodfacts.org');
  const client = createOffClient({ base: doubleBase + '/', timeoutMs: 1000 });
  const p = await client.lookup('4000000000201', { today: HEUTE });
  assert.equal(p.barcode, '4000000000201');
  assert.match(hits.at(-1).url, /^\/api\/v2\/product\/4000000000201\.json\?fields=/);
  assert.match(hits.at(-1).ua, /Kostbar/);
});

test('O1 Client: vollständiges Produkt wird in die lokalen Felder übersetzt', async () => {
  const p = await createOffClient({ base: doubleBase }).lookup('4000000000201', { today: HEUTE });
  assert.equal(p.name, 'Bio Haferdrink', 'deutscher Name hat Vorrang');
  assert.equal(p.brand, 'Testmarke');
  assert.equal(p.pack_amount, 1000);
  assert.equal(p.pack_unit, 'ml');
  assert.equal(p.kcal, 46);
  assert.equal(p.carbs, 6.7);
  assert.equal(p.sugar, 3.3);
  assert.equal(p.protein, 1);
  assert.equal(p.fat, 1.5);
  assert.equal(p.fiber, 0.8);
  assert.equal(p.salt, 0.1);
  assert.equal(p.nutriscore, 'b');
  assert.equal(p.categories, 'en:plant-based-beverages,en:oat-milks,en:beverages');
  assert.equal(p.last_modified, 1700000000);
  assert.equal(p.image_url_remote, 'https://images.openfoodfacts.org/images/products/4000000000201/front_de.1.200.jpg');
  assert.equal(p.license, 'Daten ODbL, Bild CC BY-SA 3.0, Open Food Facts');
  assert.equal(p.source, 'off-export');
  assert.equal(p.as_of, HEUTE);
});

test('O1 Client: unbekannt, unplausibel, ohne Namen → null (nichts wird gespeichert)', async () => {
  const client = createOffClient({ base: doubleBase });
  assert.equal(await client.lookup('4000000000202'), null, 'status 0');
  assert.equal(await client.lookup('4000000000203'), null, 'Energieprüfung wie beim Import');
  assert.equal(await client.lookup('4000000000206'), null, 'ohne Namen unbrauchbar');
  assert.equal(await client.lookup('4999999999999'), null, '404');
});

test('O3 Client: Serverfehler, kaputtes JSON und Zeitüberschreitung werden zu OffError', async () => {
  const client = createOffClient({ base: doubleBase, timeoutMs: 1000 });
  await assert.rejects(client.lookup('4000000000205'), OffError);
  await assert.rejects(client.lookup('4000000000204'), OffError);
  const schnell = createOffClient({ base: doubleBase, timeoutMs: 50 });
  await assert.rejects(schnell.lookup('4000000000208'), OffError);
});

test('O3 Client: Das Zeitlimit gilt auch für den Antwort-Rumpf, nicht nur für die Kopfzeilen', async () => {
  const client = createOffClient({ base: doubleBase, timeoutMs: 100 });
  const start = Date.now();
  await assert.rejects(client.lookup('4000000000209'), OffError);
  assert.ok(Date.now() - start < 1000, `dauerte ${Date.now() - start} ms`);
});

test('O1 Client: englischer Produktname dient als Rückfall', async () => {
  const p = await createOffClient({ base: doubleBase }).lookup('4000000000210', { today: HEUTE });
  assert.equal(p.name, 'Nur englisch');
});

test('O3 Client: OFF_BASE nur über https (außer lokal), Umleitungen werden nicht befolgt', async () => {
  assert.throws(() => createOffClient({ base: 'http://world.openfoodfacts.org' }), /https/);
  assert.throws(() => createOffClient({ base: 'ftp://world.openfoodfacts.org' }), /https/);
  assert.equal(createOffClient({ base: doubleBase }).base, doubleBase, 'http auf 127.0.0.1 bleibt für Tests erlaubt');
  await assert.rejects(createOffClient({ base: doubleBase }).lookup('4000000000212', { today: HEUTE }), OffError);
});

test('O5 Client: exists erkennt auch vorhandene, aber unbrauchbare Produkte', async () => {
  const client = createOffClient({ base: doubleBase });
  assert.equal(await client.exists('4000000000201'), true);
  assert.equal(await client.exists('4000000000206'), true, 'bekannt, aber ohne Namen');
  assert.equal(await client.exists('4000000000203'), true, 'bekannt, aber unplausibel');
  assert.equal(await client.exists('4999999999999'), false);
});

test('O1 API: unbekannter Barcode wird live geholt, lokal gespeichert und beim zweiten Mal aus der DB bedient', async () => {
  const vorher = hits.length;
  const r = await get('/api/products/4000000000201');
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.name, 'Bio Haferdrink');
  assert.equal(r.body.barcode, '4000000000201');
  assert.equal(r.body.source, 'off-export');
  assert.equal(r.body.curated, false);
  assert.equal(r.body.as_of, HEUTE, 'Datum kommt von der Server-Uhr');
  assert.equal(hits.length, vorher + 1);
  const zeile = db.prepare('SELECT barcode, name, source, pack_amount, pack_unit FROM products WHERE barcode=?').get('4000000000201');
  assert.deepEqual({ ...zeile }, { barcode: '4000000000201', name: 'Bio Haferdrink', source: 'off-export', pack_amount: 1000, pack_unit: 'ml' });
  // Suche findet das neue Produkt (FTS-Trigger).
  assert.ok((await get('/api/products?q=Haferdrink')).body.items.some(p => p.barcode === '4000000000201'));
  // Zweiter Aufruf: lokal vorhanden, kein weiterer OFF-Aufruf.
  const nochmal = await get('/api/products/4000000000201');
  assert.equal(nochmal.status, 200);
  assert.equal(hits.length, vorher + 1);
});

test('O1 API: lokal vorhandenes Produkt wird nie durch einen Live-Aufruf ersetzt', async () => {
  db.prepare(`INSERT INTO products(barcode,name,brand,kcal,carbs,protein,fat,source)
    VALUES ('4000000000210','Eigenes Produkt','',100,10,5,2,'katalog')`).run();
  const vorher = hits.length;
  const r = await get('/api/products/4000000000210');
  assert.equal(r.status, 200);
  assert.equal(r.body.name, 'Eigenes Produkt');
  assert.equal(r.body.curated, true);
  assert.equal(hits.length, vorher, 'kein OFF-Aufruf bei lokalem Treffer');
});

test('O1 API: OFF kennt das Produkt nicht → 404 ohne lokale Zeile', async () => {
  const r = await get('/api/products/4000000000202');
  assert.equal(r.status, 404, r.text);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM products WHERE barcode=?').get('4000000000202').c, 0);
});

test('O1 API: unplausible OFF-Daten bleiben gesperrt, vorhandene Produkte ohne Nährwerte werden geladen', async () => {
  for (const code of ['4000000000203', '4000000000206']) {
    assert.equal((await get('/api/products/' + code)).status, 404, code);
    assert.equal(db.prepare('SELECT COUNT(*) c FROM products WHERE barcode=?').get(code).c, 0, code);
  }
  const unvollstaendig = await get('/api/products/4000000000213');
  assert.equal(unvollstaendig.status, 200, unvollstaendig.text);
  assert.equal(unvollstaendig.body.name, 'Bio Haferdrink');
  assert.equal(unvollstaendig.body.kcal, null);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM products WHERE barcode=?').get('4000000000213').c, 1);
  // Unsichere Bild-URL wird verworfen, das Produkt selbst bleibt brauchbar.
  const r = await get('/api/products/4000000000207');
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.image_url, null);
});

test('O3 API: OFF nicht erreichbar → 503 mit verständlichem Hinweis, keine Zugangsdaten', async () => {
  const r = await get('/api/products/4000000000205');
  assert.equal(r.status, 503, r.text);
  assert.match(r.body.error, /Open Food Facts/);
  assert.doesNotMatch(r.text, /OFF_PASSWORD|OFF_USER|Testpasswort/);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM products WHERE barcode=?').get('4000000000205').c, 0);
});

test('UI: Barcode-Erfassung ist vorerst nicht eingebunden; API und Meldungen werden separat geprüft', async () => {
  const js = await (await fetch(appBase + '/app.js')).text();
  assert.doesNotMatch(js, /auch Open Food Facts kennt es noch nicht/);
  assert.doesNotMatch(js, /Produkt selbst erfassen/);
});
