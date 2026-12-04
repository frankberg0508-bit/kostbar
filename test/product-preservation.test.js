import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { getProduct, saveOffProduct } from '../src/katalog.js';
import { createCapturedProduct, processQueue } from '../src/off-share.js';
import { OffError } from '../src/off-client.js';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const complete = { kcal: 100, carbs: 10, protein: 6, fat: 4 };
const product = (extra = {}) => ({ barcode: '4000000000001', name: 'Produkt', brand: 'Marke', source: 'off-export',
  pack_amount: 500, pack_unit: 'g', salt: 1, categories: 'en:foods', nutriscore: 'a', ...complete, ...extra });
const temp = (t) => {
  const root = mkdtempSync(join(tmpdir(), 'kostbar-product-preservation-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
};

test('ein Teilscan löscht keine vollständigen OFF-Werte oder Metadaten', async () => {
  const db = openDb(':memory:');
  try {
    saveOffProduct(db, product());
    const before = getProduct(db, product().barcode);
    await assert.rejects(createCapturedProduct(db, { barcode: before.barcode, name: 'Teilscan' }), error => error.status === 409);
    assert.deepEqual(getProduct(db, before.barcode), before);
    assert.equal(saveOffProduct(db, product({ source: 'eigen', name: 'Anderer Name', kcal: 200, carbs: 20, protein: 12, fat: 8 })), false);
    assert.deepEqual(getProduct(db, before.barcode), before);
  } finally { db.close(); }
});

test('ein vollständiger Etikett-Scan ergänzt OFF-Lücken und erhält nicht eingegebene Felder', async () => {
  const db = openDb(':memory:');
  try {
    saveOffProduct(db, product({ protein: null, fat: null, image: 'fotos/alt.jpg', license: 'CC BY-SA' }));
    const result = await createCapturedProduct(db, { barcode: product().barcode, name: 'Gescannt', ...complete });
    for (const [field, value] of Object.entries(complete)) assert.equal(result.product[field], value);
    assert.equal(result.product.brand, 'Marke');
    assert.equal(result.product.pack_amount, 500);
    assert.equal(result.product.pack_unit, 'g');
    assert.equal(result.product.salt, 1);
    assert.equal(result.product.categories, 'en:foods');
    assert.equal(result.product.nutriscore, 'a');
    assert.equal(result.product.image, 'fotos/alt.jpg');
    assert.equal(result.product.license, 'CC BY-SA');
    assert.equal(result.product.name, 'Gescannt');
    assert.equal(result.product.source, 'eigen');
  } finally { db.close(); }
});

test('unvollständige eigene Produkte bleiben ergänzbar und vorhandene Fotos werden nachgeladen', async (t) => {
  const root = temp(t);
  const db = openDb(':memory:');
  try {
    await createCapturedProduct(db, { barcode: product().barcode, name: 'Teilscan', photos: { front: PNG } }, { photoDir: root });
    db.prepare('UPDATE off_uploads SET attempts=10, product_done=1').run();
    const uploads = [];
    let photos;
    const offClient = { hasCredentials: true, exists: async () => false,
      uploadProduct: async item => uploads.push(item), uploadPhotos: async (barcode, pictures) => { photos = pictures; } };
    const result = await createCapturedProduct(db, { barcode: product().barcode, name: 'Fertig', ...complete }, { photoDir: root, offClient });
    assert.equal(result.share.status, 'shared');
    assert.equal(result.share.attempts, 1);
    assert.equal(uploads.length, 1);
    assert.equal(uploads[0].kcal, 100);
    assert.ok(photos.front.data.length > 0);
    assert.equal(result.product.image, `fotos/${product().barcode}.png`);
    await assert.rejects(createCapturedProduct(db, { barcode: product().barcode, name: 'Doppelt', ...complete }), error => error.status === 409);
  } finally { db.close(); }
});

for (const abort of ['ABORT', 'ROLLBACK']) test(`DB-Abbruch (${abort}) erhält Fotos und rollt Produkt samt Uploadauftrag zurück`, async (t) => {
  const root = temp(t);
  const db = openDb(':memory:');
  const barcode = product().barcode;
  const oldPhoto = join(root, `${barcode}.png`);
  try {
    saveOffProduct(db, product({ source: 'eigen', protein: null, fat: null, image: `fotos/${barcode}.png` }));
    writeFileSync(oldPhoto, 'vorhandenes Foto');
    const before = getProduct(db, barcode);
    db.exec(`CREATE TRIGGER queue_failure BEFORE INSERT ON off_uploads BEGIN SELECT RAISE(${abort}, 'Testabbruch'); END`);
    await assert.rejects(createCapturedProduct(db, { barcode, name: 'Ergänzt', ...complete, photos: { front: PNG, nutrition: PNG } }, { photoDir: root }), /Testabbruch/);
    assert.deepEqual(getProduct(db, barcode), before);
    assert.equal(readFileSync(oldPhoto, 'utf8'), 'vorhandenes Foto');
    assert.equal(existsSync(join(root, 'naehrwerte', `N-${barcode}.png`)), false);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM off_uploads').get().n, 0);
  } finally { db.close(); }
});

test('Migration erhält vollständige Katalogdaten und bleibt beim Wiederholen unverändert', (t) => {
  const root = temp(t);
  const catalog = join(root, 'catalog.db');
  const account = join(root, 'account.db');
  let db = openDb(catalog);
  saveOffProduct(db, product());
  db.close();
  db = openDb(account);
  db.prepare('INSERT INTO products_local (barcode,name,source) VALUES (?,?,?)').run(product().barcode, 'Alter Teilscan', 'eigen');
  db.close();
  db = openDb(account, { katalog: catalog });
  const merged = getProduct(db, product().barcode);
  assert.equal(merged.kcal, 100);
  assert.equal(merged.name, 'Produkt');
  assert.equal(merged.brand, 'Marke');
  assert.equal(merged.source, 'off-export');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM products_local').get().n, 0);
  db.close();
  db = openDb(account, { katalog: catalog });
  assert.deepEqual(getProduct(db, product().barcode), merged);
  db.close();
});

test('existingOnly legt bei fehlendem Konto keinen Ordner und keine DB an', (t) => {
  const root = temp(t);
  const missing = join(root, 'fehlendes-konto', 'daten.db');
  assert.throws(() => openDb(missing, { existingOnly: true }), /fehlt/);
  assert.equal(existsSync(join(root, 'fehlendes-konto')), false);
});

test('widersprüchliche Teilergänzungen werden vor jeder Mutation abgelehnt', async () => {
  const db = openDb(':memory:');
  try {
    saveOffProduct(db, product({ source: 'eigen', carbs: null, protein: 0, fat: 0 }));
    const before = getProduct(db, product().barcode);
    await assert.rejects(createCapturedProduct(db, { barcode: before.barcode, name: 'Ergänzt', carbs: 100 }), error => error.status === 400);
    assert.deepEqual(getProduct(db, before.barcode), before);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM off_uploads').get().n, 0);
    const result = await createCapturedProduct(db, { barcode: before.barcode, name: 'Korrigiert', kcal: 400, carbs: 100 });
    assert.equal(result.product.kcal, 400);
    assert.equal(result.product.carbs, 100);
  } finally { db.close(); }
});

test('vollständige aber unplausible eigene Altwerte können korrigiert werden', async () => {
  const db = openDb(':memory:');
  try {
    saveOffProduct(db, product({ source: 'eigen', kcal: 100, carbs: 100, protein: 0, fat: 0 }));
    const result = await createCapturedProduct(db, { barcode: product().barcode, name: 'Korrigiert', kcal: 400 });
    assert.equal(result.product.kcal, 400);
    assert.equal(result.product.carbs, 100);
    assert.equal(result.product.brand, 'Marke');
  } finally { db.close(); }
});

test('Migration verwahrt widersprüchliche Altbestände und zeigt die EAN trotzdem nur einmal', (t) => {
  const root = temp(t);
  const catalog = join(root, 'catalog.db');
  const account = join(root, 'account.db');
  let db = openDb(catalog);
  saveOffProduct(db, product({ carbs: null, protein: 0, fat: 0 }));
  db.close();
  db = openDb(account);
  db.prepare('INSERT INTO products_local (barcode,name,source,carbs) VALUES (?,?,?,?)').run(product().barcode, 'Alter Teilscan', 'eigen', 100);
  db.close();
  db = openDb(account, { katalog: catalog });
  try {
    assert.equal(getProduct(db, product().barcode).carbs, null);
    assert.equal(getProduct(db, product().barcode).kcal, 100);
    assert.equal(db.prepare('SELECT carbs FROM products_local').get().carbs, 100, 'widersprüchliche Altangabe bleibt erhalten');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM products WHERE barcode=?').get(product().barcode).n, 1);
  } finally { db.close(); }
});

test('migrierte ungültige Altwerte lassen sich ohne Feldverlust korrigieren', async (t) => {
  const root = temp(t);
  const catalog = join(root, 'catalog.db');
  const account = join(root, 'account.db');
  openDb(catalog).close();
  let db = openDb(account);
  db.prepare(`INSERT INTO products_local (barcode,name,source,brand,kcal,carbs,protein,fat,pack_amount,pack_unit)
    VALUES (?,?,?,'Alte Marke',100,100,0,0,500,'g')`).run(product().barcode, 'Altbestand', 'eigen');
  db.close();
  db = openDb(account, { katalog: catalog });
  try {
    const result = await createCapturedProduct(db, { barcode: product().barcode, name: 'Korrigiert', kcal: 400 });
    assert.equal(result.product.kcal, 400);
    assert.equal(result.product.carbs, 100);
    assert.equal(result.product.brand, 'Alte Marke');
    assert.equal(result.product.pack_amount, 500);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM products WHERE barcode=?').get(product().barcode).n, 1);
  } finally { db.close(); }
  db = openDb(account, { katalog: catalog });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM products_local').get().n, 0);
  assert.equal(getProduct(db, product().barcode).kcal, 400);
  db.close();
});

test('Initialisierungsfehler bleibt erhalten und gibt die eigene Dateiverbindung frei', (t) => {
  const root = temp(t);
  const path = join(root, 'kaputt.db');
  writeFileSync(path, 'keine Datenbank');
  assert.throws(() => openDb(path, { existingOnly: true }), /file is not a database/);
  rmSync(path);
  assert.equal(existsSync(path), false);
});

test('Foto-Retry verwendet den neuen Zuschnitt auch nach einem Dateiformatwechsel', async (t) => {
  const root = temp(t);
  const db = openDb(':memory:');
  const barcode = product().barcode;
  try {
    saveOffProduct(db, product({ source: 'eigen', protein: null, image: `fotos/${barcode}.jpg` }));
    writeFileSync(join(root, `${barcode}.jpg`), 'altes Frontfoto');
    mkdirSync(join(root, 'naehrwerte'));
    const oldNutrition = join(root, 'naehrwerte', `N-${barcode}.jpg`);
    writeFileSync(oldNutrition, 'altes Nährwertfoto');
    utimesSync(oldNutrition, new Date('2020-01-01'), new Date('2020-01-01'));
    let fail = true;
    let retried;
    const offClient = { hasCredentials: true, exists: async () => false, uploadProduct: async () => {},
      uploadPhotos: async (code, photos) => {
        if (fail) throw new OffError('temporärer Bildfehler');
        retried = photos;
      } };
    const result = await createCapturedProduct(db, { barcode, name: 'Ergänzt', ...complete, photos: { front: PNG, nutrition: PNG } }, { photoDir: root, offClient });
    assert.equal(result.share.status, 'error');
    fail = false;
    await processQueue(db, { photoDir: root, offClient });
    assert.deepEqual(retried.front.data, readFileSync(join(root, `${barcode}.png`)));
    assert.deepEqual(retried.nutrition.data, readFileSync(join(root, 'naehrwerte', `N-${barcode}.png`)));
    assert.equal(existsSync(join(root, `${barcode}.jpg`)), true, 'ältere Dateien werden dabei nicht gelöscht');
  } finally { db.close(); }
});
