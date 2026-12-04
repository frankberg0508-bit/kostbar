// O2–O6: Produkt selbst erfassen, lokal speichern und — wenn eingeschaltet und ein Konto hinterlegt ist — an
// Open Food Facts teilen. Warteschlange mit Status je Produkt, Energieprüfung, nie bestehende Daten überschreiben.
// Alle Netzaufrufe gehen gegen ein Testdouble; Zugangsdaten kommen nur aus der Umgebung des Testprozesses.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, rmSync, readFileSync, existsSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb, MIGRATIONS } from '../src/db.js';
import { createHandler } from '../src/app.js';
import { createOffClient, offClientFromEnv } from '../src/off-client.js';
import { processQueue, processUpload } from '../src/off-share.js';
import { getProduct, saveOffProduct, searchProducts } from '../src/katalog.js';

const pub = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const HEUTE = '2026-11-18';
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const DATA_URL = 'data:image/png;base64,' + PNG;

let double, doubleBase, app, appBase, db, photos;
const state = { lookups: 0, productPosts: [], photoPosts: [], failProduct: false, failPhoto: false, failPhotoSoft: false,
  exists: false, existsIncomplete: false, existsNutritionMissing: false, delay: 0 };

const offProduct = (code) => ({
  status: 1, code,
  product: { code, product_name_de: 'Schon bei OFF', brands: 'Alt', quantity: '500 g',
    nutriments: { 'energy-kcal_100g': 100, carbohydrates_100g: 10, proteins_100g: 5, fat_100g: 2 } },
});

function reset() {
  state.lookups = 0; state.productPosts = []; state.photoPosts = [];
  state.failProduct = false; state.failPhoto = false; state.exists = false; state.delay = 0;
  state.existsIncomplete = false; state.existsNutritionMissing = false; state.failPhotoSoft = false;
}

before(async () => {
  double = createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks);
      const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
      const antwort = () => {
        if (/^\/api\/v2\/product\/(\d+)\.json/.test(req.url)) {
          state.lookups++;
          const code = /^\/api\/v2\/product\/(\d+)\.json/.exec(req.url)[1];
          return send(200, state.exists ? offProduct(code)
            : state.existsNutritionMissing ? { status: 1, code, product: {
                code, product_name_de: 'Unvollständig bei OFF', brands: 'Alt', quantity: '500 g', nutriments: {}
              } }
              : state.existsIncomplete ? { status: 1, code, product: { code } }
                : { status: 0, code });
        }
        if (req.url === '/cgi/product_jqm2.pl') {
          state.productPosts.push(raw.toString('utf8'));
          return send(state.failProduct ? 500 : 200, { status: state.failProduct ? 0 : 1 });
        }
        if (req.url === '/cgi/product_image_upload.pl') {
          state.photoPosts.push(raw);
          return send(state.failPhoto ? 500 : 200, state.failPhotoSoft ? { status: 0 } : { status: 'status ok' });
        }
        send(404, { status: 0 });
      };
      if (state.delay) setTimeout(antwort, state.delay); else antwort();
    });
  });
  await new Promise(r => double.listen(0, '127.0.0.1', r));
  doubleBase = `http://127.0.0.1:${double.address().port}`;
  photos = mkdtempSync(join(tmpdir(), 'mahlzeit-fotos-'));

  db = openDb(':memory:');
  const client = createOffClient({ base: doubleBase, timeoutMs: 1000, user: 'testuser', password: 'testpasswort' });
  app = createServer(createHandler(db, pub, { offClient: client, photoDir: photos,
    clock: () => new Date(HEUTE + 'T10:00:00Z') }));
  await new Promise(r => app.listen(0, '127.0.0.1', r));
  appBase = `http://127.0.0.1:${app.address().port}`;
});
after(() => { app.close(); double.close(); rmSync(photos, { recursive: true, force: true }); });

const req = async (method, path, body) => {
  const r = await fetch(appBase + path, { method, headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, text, body: r.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null };
};
const get = (p) => req('GET', p), post = (p, b) => req('POST', p, b), put = (p, b) => req('PUT', p, b);
const felder = (b) => (b.errors ?? []).map(e => e.field).sort();

const eintrag = (over = {}) => ({
  barcode: '4000000000301', name: 'Test-Joghurt', brand: 'Testmarke', pack_amount: 500, pack_unit: 'g',
  kcal: 64, carbs: 5.2, sugar: 4.8, protein: 4.1, fat: 1.5, fiber: 0, salt: 0.12,
  photos: { front: DATA_URL },
  ...over,
});

test('Migration: off_uploads samt product_done; ältere Datei wird ohne Datenverlust angehoben', () => {
  assert.ok(MIGRATIONS.length >= 12);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
  const sp = db.prepare('PRAGMA table_info(off_uploads)').all().map(c => c.name);
  for (const s of ['barcode', 'status', 'attempts', 'last_error', 'shared_at', 'updated_at', 'product_done']) assert.ok(sp.includes(s), s);
  assert.throws(() => db.prepare(`INSERT INTO off_uploads(barcode,status) VALUES ('x','quatsch')`).run());
  const dir = mkdtempSync(join(tmpdir(), 'mahlzeit-off-'));
  try {
    const file = join(dir, 'v10.db');
    const alt = new DatabaseSync(file);
    for (let i = 0; i < 10; i++) { const m = MIGRATIONS[i]; if (typeof m === 'function') m(alt); else alt.exec(m); }
    alt.exec('PRAGMA user_version = 10');
    alt.exec(`INSERT INTO settings(key,value) VALUES ('probe','ja')`);
    alt.close();
    const neu = openDb(file);
    assert.equal(neu.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
    assert.equal(neu.prepare(`SELECT value FROM settings WHERE key='probe'`).get().value, 'ja');
    neu.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('O3/O6 OFF ist standardmäßig aktiv und wird zentral für alle Konten verwendet', async () => {
  const anfang = await get('/api/off/settings');
  assert.equal(anfang.status, 200, anfang.text);
  assert.equal(anfang.body.enabled, true);
  assert.equal(anfang.body.account, true, 'Client mit Zugangsdaten');
  assert.match(anfang.body.notice, /Produktdaten und Produktfotos/);
  assert.match(anfang.body.notice, /keine persönlichen Daten/);
  assert.match(anfang.body.notice, /ODbL/);
  assert.match(anfang.body.notice, /CC BY-SA/);
  assert.doesNotMatch(anfang.text, /testpasswort|testuser|OFF_PASSWORD|OFF_USER/);
  assert.equal((await put('/api/off/settings', { enabled: false })).body.enabled, true);
  assert.equal((await get('/api/off/settings')).body.enabled, true, 'ältere App-Fassungen können OFF nicht abschalten');
});

test('Normale EAN-Suche lädt einen unbekannten OFF-Treffer einmal in den gemeinsamen Katalog', async () => {
  reset();
  state.exists = true;
  try {
    const code = '4100000000999';
    const erste = await get(`/api/products?q=${code}`);
    assert.equal(erste.status, 200, erste.text);
    assert.equal(erste.body.total, 1);
    assert.equal(erste.body.items[0].barcode, code);
    assert.equal(erste.body.items[0].name, 'Schon bei OFF');
    assert.equal(state.lookups, 1);

    const zweite = await get(`/api/products?q=${code}`);
    assert.equal(zweite.status, 200, zweite.text);
    assert.equal(zweite.body.total, 1);
    assert.equal(state.lookups, 1, 'beim zweiten Aufruf kommt der Treffer aus dem Katalog');
  } finally {
    state.exists = false;
  }
});

test('O3 Umgebung: ohne OFF_USER/OFF_PASSWORD ist kein Konto hinterlegt; Werte erscheinen nirgends', () => {
  const leer = offClientFromEnv({});
  assert.equal(leer.hasCredentials, false);
  const mit = offClientFromEnv({ OFF_USER: 'u', OFF_PASSWORD: 'p', OFF_BASE: 'https://off.example' });
  assert.equal(mit.hasCredentials, true);
  assert.equal(mit.base, 'https://off.example');
  assert.equal('user' in mit, false); assert.equal('password' in mit, false);
});

test('O2 Produkt erfassen: Prüfung, doppelter Barcode 409, Speichern mit Foto und automatischem OFF-Upload', async () => {
  reset();
  const falsch = await post('/api/products', {});
  assert.equal(falsch.status, 400);
  assert.ok(felder(falsch.body).includes('barcode') && felder(falsch.body).includes('name'));
  const unplausibel = await post('/api/products', eintrag({ kcal: 500 }));
  assert.equal(unplausibel.status, 400);
  assert.ok(felder(unplausibel.body).includes('kcal'));
  assert.equal((await post('/api/products', eintrag({ barcode: '12ab' }))).status, 400);
  assert.equal((await post('/api/products', eintrag({ pack_unit: 'pfund' }))).status, 400);
  assert.equal((await post('/api/products', eintrag({ photos: { front: 'data:image/png;base64,AAAA' } }))).status, 400, 'kaputtes Bild');

  const r = await post('/api/products', eintrag());
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.product.source, 'eigen');
  assert.equal(r.body.product.curated, true);
  assert.equal(r.body.product.name, 'Test-Joghurt');
  assert.equal(r.body.product.pack_amount, 500);
  assert.match(r.body.product.image_url, /^\/fotos\/4000000000301\.png$/);
  assert.equal(r.body.share.status, 'shared', 'OFF wird automatisch gepflegt');
  assert.equal(state.productPosts.length, 1);
  assert.equal(state.photoPosts.length, 1);
  const datei = join(photos, '4000000000301.png');
  assert.ok(existsSync(datei));
  assert.equal(readFileSync(datei).toString('base64'), PNG);
  const bild = await fetch(appBase + r.body.product.image_url);
  assert.equal(bild.status, 200);
  assert.equal(bild.headers.get('content-type'), 'image/png');
  assert.equal(Buffer.from(await bild.arrayBuffer()).toString('base64'), PNG);
  assert.equal((await get('/api/products/4000000000301')).body.name, 'Test-Joghurt');
  assert.equal((await post('/api/products', eintrag())).status, 409);
  assert.equal(state.productPosts.length, 1, 'nur das neue Produkt wird hochgeladen');
});

test('O2/O4 Teilen: Produkt wird angelegt und sofort hochgeladen; Status „geteilt", keine Zugangsdaten in Antworten', async () => {
  reset();
  await put('/api/off/settings', { enabled: true });
  const r = await post('/api/products', eintrag({ barcode: '4000000000302', name: 'Teil-Joghurt', photos: { front: DATA_URL, nutrition: DATA_URL } }));
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.share.status, 'shared');
  assert.ok(r.body.share.shared_at);
  assert.equal(state.lookups, 1, 'vor dem Anlegen wird geprüft, ob OFF das Produkt schon hat');
  assert.equal(state.productPosts.length, 1);
  const form = new URLSearchParams(state.productPosts[0]);
  assert.equal(form.get('code'), '4000000000302');
  assert.equal(form.get('product_name'), 'Teil-Joghurt');
  assert.equal(form.get('product_name_de'), 'Teil-Joghurt');
  assert.equal(form.get('lang'), 'de');
  assert.equal(form.get('brands'), 'Testmarke');
  assert.equal(form.get('quantity'), '500 g');
  assert.equal(form.get('energy-kcal_100g'), '64');
  assert.equal(form.get('carbohydrates_100g'), '5.2');
  assert.equal(form.get('proteins_100g'), '4.1');
  assert.equal(form.get('fat_100g'), '1.5');
  assert.equal(form.get('sugars_100g'), '4.8');
  assert.equal(form.get('nutriment_energy-kcal'), '64');
  assert.equal(form.get('nutriment_energy-kcal_unit'), 'kcal');
  assert.equal(form.get('nutriment_proteins'), '4.1');
  assert.equal(form.get('nutriment_proteins_unit'), 'g');
  assert.equal(form.get('user_id'), 'testuser');
  assert.equal(form.get('password'), 'testpasswort');
  // Zwei Fotos, getrennt nach Feld; Dateinamen und PNG-Inhalt kommen an.
  assert.equal(state.photoPosts.length, 2);
  for (const raw of state.photoPosts) {
    assert.match(raw.toString('latin1'), /name="imgupload_(front|nutrition)"; filename="4000000000302-\1\.png"/);
    assert.ok(raw.includes(Buffer.from(PNG, 'base64')));
  }
  assert.doesNotMatch(r.text, /testpasswort|testuser|OFF_PASSWORD|OFF_USER/);
  const liste = await get('/api/off/settings');
  assert.equal(liste.body.uploads.find(u => u.barcode === '4000000000302').status, 'shared');
  assert.doesNotMatch(liste.text, /testpasswort|testuser/);
});

test('O5 Bestehendes bei OFF wird nie überschrieben: Status „exists", kein Upload', async () => {
  reset();
  await put('/api/off/settings', { enabled: true });
  state.exists = true;
  const r = await post('/api/products', eintrag({ barcode: '4000000000303', name: 'Schon da' }));
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.share.status, 'exists');
  assert.equal(state.productPosts.length, 0, 'nichts überschrieben');
  assert.equal(state.photoPosts.length, 0);
  assert.equal((await get('/api/products/4000000000303')).body.name, 'Schon da', 'lokal trotzdem nutzbar');
});

test('O4 Fehler landen in der Warteschlange und werden später erneut versucht', async () => {
  reset();
  await put('/api/off/settings', { enabled: true });
  state.failProduct = true;
  const r = await post('/api/products', eintrag({ barcode: '4000000000304', name: 'Wartet' }));
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.share.status, 'error');
  assert.match(r.body.share.last_error, /500/);
  assert.equal(r.body.share.attempts, 1);
  assert.doesNotMatch(r.text, /testpasswort/);
  assert.equal((await get('/api/products/4000000000304')).status, 200, 'lokal gespeichert');

  // Später: OFF antwortet wieder. Erneuter Versuch über die API.
  state.failProduct = false;
  state.delay = 10;
  const versuch = await post('/api/off/uploads/retry', {});
  assert.equal(versuch.status, 200, versuch.text);
  const fertig = versuch.body.uploads.find(u => u.barcode === '4000000000304');
  assert.equal(fertig.status, 'shared', fertig.last_error);
  // „Erneut versuchen" ist eine bewusste Handlung und setzt das Versuchskonto zurück (danach 1 neuer Versuch).
  assert.equal(fertig.attempts, 1);
  assert.equal(fertig.last_error, null);
  assert.equal(state.productPosts.length, 2);
});

test('O4 Warteschlange direkt: processQueue arbeitet nur mit Konto und lässt Fehler stehen', async () => {
  reset();
  db.prepare(`INSERT INTO off_uploads(barcode,status,attempts,last_error) VALUES ('4000000000399','waiting',0,NULL)`).run();
  const ohne = createOffClient({ base: doubleBase });
  const leer = await processQueue(db, { offClient: ohne, now: new Date(HEUTE + 'T10:00:00Z') });
  assert.equal(leer.length, 0);
  assert.equal(db.prepare(`SELECT status FROM off_uploads WHERE barcode='4000000000399'`).get().status, 'waiting');
  db.prepare(`DELETE FROM off_uploads WHERE barcode='4000000000399'`).run();
});

test('O4 Teilfehler: Produkt angelegt, Foto scheitert → Retry lädt das Foto nach statt „exists"', async () => {
  reset();
  await put('/api/off/settings', { enabled: true });
  state.failPhoto = true;
  const r = await post('/api/products', eintrag({ barcode: '4000000000307', name: 'Foto-Fehler' }));
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.share.status, 'error');
  assert.match(r.body.share.last_error, /Foto/);
  assert.equal(state.productPosts.length, 1, 'die Produktdaten sind bei OFF angekommen');
  assert.equal(state.photoPosts.length, 1, 'das Foto wurde versucht');

  // Beim zweiten Versuch antwortet OFF beim Foto wieder. Das Produkt ist jetzt bei OFF vorhanden — trotzdem darf
  // der Eintrag nicht als „exists" gelten, sonst fehlt das Foto für immer.
  state.failPhoto = false;
  const versuch = await post('/api/off/uploads/retry', {});
  assert.equal(versuch.status, 200, versuch.text);
  const fertig = versuch.body.uploads.find(u => u.barcode === '4000000000307');
  assert.equal(fertig.status, 'shared', JSON.stringify(fertig));
  assert.equal(state.productPosts.length, 1, 'Produktdaten werden nicht ein zweites Mal gesendet');
  assert.equal(state.photoPosts.length, 2, 'das fehlende Foto wird nachgeladen');
});

test('O5 vorhandener OFF-Eintrag ohne Nährwerte wird mit geprüften Scanwerten ergänzt', async () => {
  reset();
  state.existsNutritionMissing = true;
  await put('/api/off/settings', { enabled: true });
  const r = await post('/api/products', eintrag({ barcode: '4000000000320', name: 'Scan-Remoulade' }));
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.share.status, 'shared', JSON.stringify(r.body.share));
  assert.equal(state.productPosts.length, 1);
  assert.equal(state.photoPosts.length, 1);
  assert.match(state.productPosts[0], /nutriment_energy-kcal=64/);
  assert.match(state.productPosts[0], /nutriment_proteins=4\.1/);
});

test('O5 OFF kennt das Produkt, liefert aber unbrauchbare Daten → „exists", kein Upload', async () => {
  reset();
  await put('/api/off/settings', { enabled: true });
  // Ohne Namen und Nährwerte ist die Antwort für uns unbrauchbar (lookup → null). Sie beweist aber, dass OFF den
  // Barcode kennt — und dann darf nichts überschrieben werden.
  state.existsIncomplete = true;
  const r = await post('/api/products', eintrag({ barcode: '4000000000308', name: 'Unvollständig bei OFF' }));
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.share.status, 'exists', JSON.stringify(r.body.share));
  assert.equal(state.productPosts.length, 0, 'nichts überschrieben');
  assert.equal(state.photoPosts.length, 0);
});

test('O4 zwei Läufe gleichzeitig: derselbe Eintrag wird nur einmal hochgeladen', async () => {
  reset();
  saveOffProduct(db, { barcode: '4000000000310', name: 'Doppelt', brand: '', pack_amount: 100, pack_unit: 'g',
    kcal: 100, carbs: 10, protein: 5, fat: 2, source: 'eigen' });
  db.prepare(`INSERT INTO off_uploads(barcode,status,attempts) VALUES ('4000000000310','waiting',0)`).run();
  const client = createOffClient({ base: doubleBase, timeoutMs: 2000, user: 'testuser', password: 'testpasswort' });
  state.delay = 50;
  try {
    await Promise.all([
      processQueue(db, { offClient: client, now: new Date(HEUTE + 'T10:00:00Z') }),
      processQueue(db, { offClient: client, now: new Date(HEUTE + 'T10:00:00Z') }),
    ]);
    assert.equal(state.productPosts.length, 1, 'kein doppelter Upload');
    assert.equal(db.prepare(`SELECT status FROM off_uploads WHERE barcode='4000000000310'`).get().status, 'shared');
  } finally {
    db.prepare(`DELETE FROM off_uploads WHERE barcode='4000000000310'`).run();
  }
});

test('O4 derselbe Eintrag gleichzeitig (Sofort-Upload und Warteschlange): nur ein Upload', async () => {
  reset();
  saveOffProduct(db, { barcode: '4000000000317', name: 'Gleichzeitig', brand: '', pack_amount: 100, pack_unit: 'g',
    kcal: 100, carbs: 10, protein: 5, fat: 2, source: 'eigen' });
  db.prepare(`INSERT INTO off_uploads(barcode,status,attempts) VALUES ('4000000000317','waiting',0)`).run();
  const client = createOffClient({ base: doubleBase, timeoutMs: 2000, user: 'testuser', password: 'testpasswort' });
  state.delay = 50;
  try {
    await Promise.all([
      processUpload(db, '4000000000317', { offClient: client, now: new Date(HEUTE + 'T10:00:00Z') }),
      processUpload(db, '4000000000317', { offClient: client, now: new Date(HEUTE + 'T10:00:00Z') }),
    ]);
    assert.equal(state.productPosts.length, 1, 'kein doppelter Upload');
    assert.equal(db.prepare(`SELECT status FROM off_uploads WHERE barcode='4000000000317'`).get().status, 'shared');
  } finally {
    db.prepare(`DELETE FROM off_uploads WHERE barcode='4000000000317'`).run();
  }
});

test('O4 dauerhafter Fehler: nach 10 Versuchen kein Automatiklauf mehr, „Erneut versuchen" setzt zurück', async () => {
  reset();
  await put('/api/off/settings', { enabled: true });
  state.failProduct = true;
  const client = createOffClient({ base: doubleBase, timeoutMs: 1000, user: 'testuser', password: 'testpasswort' });
  const angelegt = await post('/api/products', eintrag({ barcode: '4000000000340', photos: {} }));
  assert.equal(angelegt.status, 201, angelegt.text);
  assert.equal(angelegt.body.share.status, 'error');
  for (let i = 0; i < 9; i++) await processQueue(db, { offClient: client, now: new Date(HEUTE + 'T10:00:00Z') });
  const versuche = db.prepare(`SELECT attempts, status FROM off_uploads WHERE barcode='4000000000340'`).get();
  assert.equal(versuche.attempts, 10);
  assert.equal(versuche.status, 'error');

  const vorher = state.productPosts.length;
  await processQueue(db, { offClient: client, now: new Date(HEUTE + 'T10:00:00Z') });
  assert.equal(state.productPosts.length, vorher, 'aufgegebener Eintrag wird nicht weiter versucht');

  state.failProduct = false;
  const r = await post('/api/off/uploads/retry', {});
  assert.equal(r.status, 200, r.text);
  const danach = r.body.uploads.find(u => u.barcode === '4000000000340');
  assert.equal(danach.status, 'shared', 'der Knopf versucht es erneut');
});

test('O4 Teilen an, aber kein Konto: Fehler bleibt stehen, kein Netzaufruf', async () => {
  reset();
  saveOffProduct(db, { barcode: '4000000000311', name: 'Ohne Konto', brand: '', pack_amount: 100, pack_unit: 'g',
    kcal: 100, carbs: 10, protein: 5, fat: 2, source: 'eigen' });
  db.prepare(`INSERT INTO off_uploads(barcode,status,attempts) VALUES ('4000000000311','waiting',0)`).run();
  const ohne = createOffClient({ base: doubleBase });
  try {
    const r = await processUpload(db, '4000000000311', { offClient: ohne, now: new Date(HEUTE + 'T10:00:00Z') });
    assert.equal(r.status, 'error');
    assert.match(r.last_error, /Konto/);
    assert.equal(state.lookups + state.productPosts.length + state.photoPosts.length, 0);
  } finally {
    db.prepare(`DELETE FROM off_uploads WHERE barcode='4000000000311'`).run();
  }
});

test('O5 saveOffProduct überschreibt vorhandene Zeilen nicht', () => {
  const basis = { brand: '', pack_amount: 100, pack_unit: 'g', kcal: 100, carbs: 10, protein: 5, fat: 2 };
  assert.equal(saveOffProduct(db, { ...basis, barcode: '4000000000313', name: 'Erster', source: 'eigen' }), true);
  assert.equal(saveOffProduct(db, { ...basis, barcode: '4000000000313', name: 'Zweiter', source: 'own' }), false);
  assert.equal(getProduct(db, '4000000000313').name, 'Erster');
});

test('O2 Foto-Inhalt muss zum angegebenen Format passen', async () => {
  // JPEG-Bytes als PNG deklariert: Länge und data-URL stimmen, nur der Dateikopf nicht.
  const jpegKopf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
  const r = await post('/api/products', eintrag({ barcode: '4000000000309',
    photos: { front: 'data:image/png;base64,' + jpegKopf.toString('base64') } }));
  assert.equal(r.status, 400, r.text);
  assert.ok(felder(r.body).includes('photos.front'));
});

test('O2 Fotos werden ohne EXIF-/GPS-Metadaten gespeichert', async () => {
  reset();
  const marker = 'GPS-LATITUDE-52.1234';
  const pngChunk = (typ, inhalt) => {
    const b = Buffer.alloc(12 + inhalt.length);
    b.writeUInt32BE(inhalt.length, 0);
    b.write(typ, 4, 'latin1');
    inhalt.copy(b, 8);
    return b;
  };
  const original = Buffer.from(PNG, 'base64');
  const png = Buffer.concat([original.subarray(0, 8), pngChunk('eXIf', Buffer.from(marker)), original.subarray(8)]);
  const p = await post('/api/products', eintrag({ barcode: '4000000000330',
    photos: { front: 'data:image/png;base64,' + png.toString('base64') } }));
  assert.equal(p.status, 201, p.text);
  const pngDatei = readFileSync(join(photos, '4000000000330.png'));
  assert.equal(pngDatei.subarray(0, 8).toString('latin1'), '\x89PNG\r\n\x1a\n');
  assert.ok(!pngDatei.includes(Buffer.from(marker)), 'GPS-Marker steckt noch im PNG');
  assert.ok(pngDatei.length < png.length, 'eXIf-Block wurde nicht entfernt');

  const exif = Buffer.from('Exif\0\0' + marker, 'latin1');
  const laenge = Buffer.alloc(2);
  laenge.writeUInt16BE(exif.length + 2);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), laenge, exif, Buffer.from([0xff, 0xd9])]);
  const j = await post('/api/products', eintrag({ barcode: '4000000000331',
    photos: { front: 'data:image/jpeg;base64,' + jpeg.toString('base64') } }));
  assert.equal(j.status, 201, j.text);
  const jpgDatei = readFileSync(join(photos, '4000000000331.jpg'));
  assert.deepEqual([...jpgDatei.subarray(0, 2)], [0xff, 0xd8]);
  assert.ok(!jpgDatei.includes(Buffer.from(marker)), 'APP1/Exif-Block steckt noch im JPEG');
});

test('O2 Foto-Upload: HTTP 200 mit status 0 gilt als Ablehnung', async () => {
  reset();
  await put('/api/off/settings', { enabled: true });
  state.failPhotoSoft = true;
  const r = await post('/api/products', eintrag({ barcode: '4000000000314', name: 'Foto abgelehnt' }));
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.share.status, 'error');
  assert.match(r.body.share.last_error, /Foto/);
  assert.equal(state.photoPosts.length, 1);
});

test('Produktsuche: auch 6- und 7-stellige Barcodes (führende Nullen) werden gefunden', () => {
  const basis = { brand: '', pack_amount: 100, pack_unit: 'g', kcal: 100, carbs: 10, protein: 5, fat: 2, source: 'eigen' };
  saveOffProduct(db, { ...basis, barcode: '012345', name: 'Kurzer Barcode' });
  saveOffProduct(db, { ...basis, barcode: '0123456', name: 'Sieben Ziffern' });
  assert.deepEqual(searchProducts(db, { q: '012345' }).items.map(p => p.barcode), ['012345']);
  assert.deepEqual(searchProducts(db, { q: '0123456' }).items.map(p => p.barcode), ['0123456']);
});

test('O2 Grenzwerte der Erfassung: gültige Ränder werden angenommen, eins darüber abgelehnt', async () => {
  let nr = 0;
  const neu = () => '40000000005' + String(++nr).padStart(2, '0');
  const mager = { kcal: 400, carbs: 0, protein: 0, fat: 0 };
  const fett = { kcal: 950, carbs: 0, protein: 0, fat: 100, fiber: 25 };
  const faelle = [
    [fett, true],
    [{ ...fett, kcal: 951 }, false],
    [{ ...mager, carbs: 100 }, true], [{ ...mager, carbs: 101 }, false],
    [{ ...mager, protein: 100 }, true], [{ ...mager, protein: 101 }, false],
    [{ kcal: 900, carbs: 0, protein: 0, fat: 100 }, true], [{ kcal: 900, carbs: 0, protein: 0, fat: 101 }, false],
    [{ sugar: 0, fiber: 0, salt: 0 }, true], [{ sugar: 101 }, false], [{ fiber: -1 }, false], [{ salt: 101 }, false],
    [{ name: 'x'.repeat(200) }, true], [{ name: 'x'.repeat(201) }, false],
    [{ brand: 'y'.repeat(100) }, true], [{ brand: 'y'.repeat(101) }, false],
    [{ pack_amount: 100_000 }, true], [{ pack_amount: 100_001 }, false], [{ pack_amount: 0 }, false],
    [{ barcode: '12345' }, false], [{ pack_unit: 'stk' }, true], [{ pack_unit: 'kg' }, true], [{ pack_unit: 'pfund' }, false],
  ];
  for (const [over, gueltig] of faelle) {
    const r = await post('/api/products', eintrag({ barcode: neu(), ...over }));
    assert.equal(r.status, gueltig ? 201 : 400, JSON.stringify(over) + ' → ' + r.status + ' ' + r.text);
  }
});

test('O3 Zugangsdaten erscheinen bei einem Fehlversuch nicht in den Protokollen', async () => {
  reset();
  await put('/api/off/settings', { enabled: true });
  state.failProduct = true;
  const alt = { log: console.log, error: console.error, warn: console.warn };
  const zeilen = [];
  for (const k of Object.keys(alt)) console[k] = (...a) => zeilen.push(a.join(' '));
  try {
    const r = await post('/api/products', eintrag({ barcode: '4000000000510', name: 'Protokollprobe' }));
    assert.equal(r.status, 201, r.text);
    assert.equal(r.body.share.status, 'error');
  } finally {
    Object.assign(console, alt);
  }
  assert.doesNotMatch(zeilen.join('\n'), /testpasswort|testuser|OFF_PASSWORD|OFF_USER/);
});

test('O2 Foto-Leiche: wirft das Speichern, werden die Fotos wieder entfernt', async () => {
  db.exec(`CREATE TRIGGER platze BEFORE INSERT ON products WHEN NEW.barcode='4000000000315'
    BEGIN SELECT RAISE(ABORT, 'kaputt'); END`);
  try {
    const r = await post('/api/products', eintrag({ barcode: '4000000000315', name: 'Platzt' }));
    assert.equal(r.status, 500, r.text);
    assert.equal(existsSync(join(photos, '4000000000315.png')), false, 'kein Foto ohne Produkt');
  } finally {
    db.exec('DROP TRIGGER platze');
  }
});

test('O6 ein alter OFF-Schalter kann den automatischen Upload nicht mehr abschalten', async () => {
  reset();
  const einstellung = await put('/api/off/settings', { enabled: false });
  assert.equal(einstellung.body.enabled, true);
  const r = await post('/api/products', eintrag({ barcode: '4000000000305', name: 'Automatisch' }));
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.share.status, 'shared');
  assert.equal(db.prepare(`SELECT COUNT(*) c FROM off_uploads WHERE barcode='4000000000305'`).get().c, 1);
  assert.equal(state.productPosts.length, 1);
});

test('O5 Fotos geprüft: nur JPEG/PNG/WebP bis 3 MB, kein Pfad im Dateinamen', async () => {
  for (const bild of ['data:image/gif;base64,' + PNG, 'data:image/png;base64,' + Buffer.alloc(3_000_001).toString('base64')]) {
    const r = await post('/api/products', eintrag({ barcode: '4000000000306', photos: { front: bild } }));
    assert.equal(r.status, 400, r.text);
    assert.ok(felder(r.body).includes('photos.front'));
  }
  assert.equal((await get('/fotos/..%2F..%2Fetc%2Fpasswd')).status, 404);
  assert.equal((await get('/fotos/4000000000301.exe')).status, 404);
});

test('UI: Erfassen-Formular ist eingebunden; keine Zugangsdaten im Frontend', async () => {
  const js = await (await fetch(appBase + '/app.js')).text();
  assert.match(js, /Produkt hinzufügen/);
  assert.match(js, /Produktbild/);
  assert.match(js, /Nährwerttabelle/);
  assert.match(js, /api\('\/products', \{ method: 'POST'/);
  assert.doesNotMatch(js, /An Open Food Facts teilen|Mit Open Food Facts teilen/);
  assert.doesNotMatch(js, /OFF_PASSWORD|OFF_USER/);
});

test('Aufräumen: Fotodateien folgen dem festen Namensschema', () => {
  // Der Test legt seine Datei selbst an, damit er auch einzeln läuft (--test-name-pattern).
  // Produktbild liegt als <EAN>.<ext> im Fotoordner, Nährwertfotos als naehrwerte/N-<EAN>.<ext>.
  const eigen = join(photos, '4000000000398.png');
  const nwOrdner = join(photos, 'naehrwerte');
  const nwEigen = join(nwOrdner, 'N-4000000000398.png');
  mkdirSync(nwOrdner, { recursive: true });
  writeFileSync(eigen, Buffer.from(PNG, 'base64'));
  writeFileSync(nwEigen, Buffer.from(PNG, 'base64'));
  try {
    const DATEI = /^\d{6,14}\.(png|jpg|jpeg|webp)$/;
    const NAEHR = /^N-\d{6,14}\.(png|jpg|jpeg|webp)$/;
    const namen = readdirSync(photos).sort();
    assert.ok(namen.includes('4000000000398.png'));
    assert.ok(namen.every(n => n === 'naehrwerte' || DATEI.test(n)), namen.join(', '));
    const nw = readdirSync(nwOrdner).sort();
    assert.ok(nw.includes('N-4000000000398.png'));
    assert.ok(nw.every(n => NAEHR.test(n)), nw.join(', '));
  } finally {
    rmSync(eigen, { force: true });
    rmSync(nwEigen, { force: true });
  }
});
