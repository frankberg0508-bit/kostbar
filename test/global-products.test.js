import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { getProduct, saveOffProduct } from '../src/katalog.js';

function testOrdner(t, name) {
  const root = mkdtempSync(join(tmpdir(), `kostbar-${name}-`));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function katalogAnlegen(pfad) {
  const db = openDb(pfad);
  db.close();
}

function kontoMitProdukt(pfad, produkt) {
  const db = openDb(pfad);
  db.prepare(`INSERT INTO products_local
    (barcode,name,brand,pack_amount,pack_unit,kcal,carbs,sugar,protein,fat,fiber,salt,image,source,as_of)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    produkt.barcode, produkt.name, produkt.brand ?? '', 500, 'g', produkt.kcal, 3, 2, 4, 5, 1, 0.2,
    `fotos/${produkt.barcode}.jpg`, 'eigen', '2026-11-30');
  db.close();
}

test('bestehende Scanprodukte wandern in den gemeinsamen Katalog und sind in jedem Konto sichtbar', (t) => {
  const root = testOrdner(t, 'shared-products');
  const katalog = join(root, 'katalog.db');
  const kontoA = join(root, 'konto-a.db');
  const kontoB = join(root, 'konto-b.db');
  katalogAnlegen(katalog);
  kontoMitProdukt(kontoA, { barcode: '4316268732185', name: 'Würzige Remoulade', brand: 'Wonder Cream', kcal: 585 });
  openDb(kontoB).close();

  const a = openDb(kontoA, { katalog });
  try {
    assert.equal(a.prepare('SELECT COUNT(*) AS n FROM products_local').get().n, 0);
    assert.equal(a.prepare("SELECT COUNT(*) AS n FROM katalog.products WHERE barcode='4316268732185'").get().n, 1);
    assert.equal(getProduct(a, '4316268732185')?.name, 'Würzige Remoulade');
  } finally { a.close(); }

  const b = openDb(kontoB, { katalog });
  try {
    assert.equal(getProduct(b, '4316268732185')?.kcal, 585);
  } finally { b.close(); }
});

test('neue Scanprodukte werden einmal im Katalog gespeichert und ein OFF-Platzhalter wird ergänzt', (t) => {
  const root = testOrdner(t, 'shared-write');
  const katalog = join(root, 'katalog.db');
  const kontoA = join(root, 'konto-a.db');
  const kontoB = join(root, 'konto-b.db');
  katalogAnlegen(katalog);
  openDb(kontoA).close();
  openDb(kontoB).close();

  const a = openDb(kontoA, { katalog });
  const b = openDb(kontoB, { katalog });
  try {
    assert.equal(saveOffProduct(a, {
      barcode: '4316268732185', name: 'OFF-Remoulade', brand: 'Wonder Cream', source: 'off-export',
      pack_amount: null, pack_unit: null, kcal: null, carbs: null, protein: null, fat: null,
    }), true);
    assert.equal(saveOffProduct(a, {
      barcode: '4316268732185', name: 'Würzige Remoulade', brand: 'Wonder Cream', source: 'eigen',
      pack_amount: 500, pack_unit: 'ml', kcal: 585, carbs: 3.6, sugar: 3, protein: 1.3, fat: 62.9, salt: 1.2,
      image: 'fotos/4316268732185.jpg', as_of: '2026-11-30',
    }), true);
    assert.equal(a.prepare("SELECT COUNT(*) AS n FROM katalog.products WHERE barcode='4316268732185'").get().n, 1);
    assert.equal(a.prepare('SELECT COUNT(*) AS n FROM products_local').get().n, 0);
    assert.equal(getProduct(a, '4316268732185')?.kcal, 585);
    assert.equal(getProduct(b, '4316268732185')?.name, 'Würzige Remoulade',
      'ein bereits geöffnetes zweites Konto sieht den neuen Katalogdatensatz sofort');
    assert.equal(saveOffProduct(b, {
      barcode: '4316268732185', name: 'Alter OFF-Name', source: 'off-export',
    }), false, 'vollständige Scanprodukte dürfen nicht erneut von OFF überschrieben werden');
  } finally { b.close(); a.close(); }
});
