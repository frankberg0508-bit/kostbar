import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../src/db.js';
import { searchProducts } from '../src/katalog.js';

// Leistung: 150 000 synthetische Produkte in einer Temp-DB (Datei, wie im Betrieb). Gemessen wird searchProducts
// (Abfrage + Zählung), je Suche der Median aus 3 Läufen. Ziel < 200 ms.
test('Suche bei 150 000 Produkten < 200 ms', { timeout: 180000 }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mahlzeit-perf-'));
  const gross = openDb(join(dir, 'perf.db'));
  try {
    const W = ['Bio', 'Vollmilch', 'Joghurt', 'Haferflocken', 'Käse', 'Gouda', 'Schokolade', 'Vollkorn', 'Brot', 'Nudeln', 'Reis', 'Tomaten',
      'Quark', 'Butter', 'Apfel', 'Saft', 'Müsli', 'Kekse', 'Wurst', 'Schinken', 'Lachs', 'Thunfisch', 'Linsen', 'Bohnen', 'Erbsen', 'Mais',
      'Paprika', 'Gurken', 'Senf', 'Ketchup', 'Mayonnaise', 'Öl', 'Essig', 'Zucker', 'Mehl', 'Honig', 'Marmelade', 'Erdbeer', 'Kirsch', 'Nuss',
      'Mandel', 'Kaffee', 'Tee', 'Kakao', 'Eis', 'Pizza', 'Spinat', 'Brokkoli', 'Karotten', 'Kartoffel', 'Chips', 'Cracker', 'Riegel', 'Drink'];
    const M = ['Edeka', 'Rewe', 'Aldi', 'Lidl', 'Kaufland', 'Penny', 'Netto', 'dm', 'Alnatura', 'Milsani', 'Gut&Günstig', 'Ja!', 'K-Classic'];
    let x = 12345; // mulberry32, deterministisch
    const rnd = (n) => { x = (x + 0x6D2B79F5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; };
    const ins = gross.prepare(`INSERT INTO products(barcode,name,brand,kcal,carbs,protein,fat,source,image_url_remote,nutriscore)
      VALUES (?,?,?,?,?,?,?,'off-export',?,?)`);
    const t0 = Date.now();
    gross.exec('BEGIN');
    for (let i = 0; i < 150000; i++) {
      const name = `${W[rnd(W.length)]} ${W[rnd(W.length)]}${rnd(3) ? '' : ' ' + W[rnd(W.length)]} ${rnd(900) + 100} g`;
      ins.run(String(4000000000000 + i), name, M[rnd(M.length)], 100 + rnd(400), rnd(60), rnd(30), rnd(30), 'https://images.openfoodfacts.org/x.jpg', 'abcde'[rnd(5)]);
    }
    gross.exec('COMMIT');
    gross.exec(`INSERT INTO products_fts(products_fts) VALUES ('optimize')`);
    // Indizierte Kategoriezuordnung wie im Betrieb, damit auch Ordnerabrufe unter Last gemessen werden.
    gross.exec(`INSERT INTO product_categories(barcode,group_key,sub_key,source,confidence)
      SELECT barcode,
        CASE id % 10 WHEN 0 THEN 'dairy' WHEN 1 THEN 'produce' WHEN 2 THEN 'meat_fish' WHEN 3 THEN 'bakery'
          WHEN 4 THEN 'grains' WHEN 5 THEN 'pantry' WHEN 6 THEN 'sweets' WHEN 7 THEN 'beverages'
          WHEN 8 THEN 'ready' ELSE 'other' END,
        CASE id % 10 WHEN 0 THEN 'milk' WHEN 1 THEN 'fruit' WHEN 2 THEN 'meat' WHEN 3 THEN 'bread'
          WHEN 4 THEN 'pasta' WHEN 5 THEN 'sauce' WHEN 6 THEN 'chocolate' WHEN 7 THEN 'water'
          WHEN 8 THEN 'pizza' ELSE 'other' END,
        'perf', 1 FROM products`);
    t.diagnostic(`150 000 Zeilen eingefügt in ${Date.now() - t0} ms`);
    const messen = (q) => {
      const ms = [];
      let r;
      for (let k = 0; k < 3; k++) { const s = performance.now(); r = searchProducts(gross, q); ms.push(performance.now() - s); }
      ms.sort((a, b) => a - b);
      return { ms: ms[1], total: r.total, n: r.items.length };
    };
    for (const q of [{ q: 'milch' }, { q: 'käse' }, { q: 'bio vollmilch' }, { q: 'schoko' }, { q: 'öl' }, { q: 'ei' }, { q: 'edeka' },
      {}, { offset: '100000' }, { q: 'milch', offset: '3000' }, { q: '4000000123456' }, { q: 'gibtsnicht' },
      { group: 'dairy' }, { group: 'dairy', subgroup: 'milk' }, { q: 'milch', group: 'dairy', subgroup: 'milk' }]) {
      const m = messen(q);
      t.diagnostic(`Suche ${JSON.stringify(q)}: ${m.ms.toFixed(1)} ms, ${m.total} Treffer`);
      console.log(`[Messung] Suche ${JSON.stringify(q)}: ${m.ms.toFixed(1)} ms, ${m.total} Treffer`);
      assert.ok(m.ms < 200, `${JSON.stringify(q)} dauerte ${m.ms.toFixed(1)} ms`);
    }
  } finally { gross.close(); rmSync(dir, { recursive: true, force: true }); }
});
