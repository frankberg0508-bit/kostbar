// „Etwas anderes gegessen oder getrunken?" (SPEC-Fassung 2, E1–E4): API, Bilanz, Vorschläge, UI-Auslieferung.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb, MIGRATIONS } from '../src/db.js';
import { createHandler } from '../src/app.js';
import { seedRecipes } from '../src/seed.js';
import { createRecipe } from '../src/recipes.js';

const pub = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const WOCHE = '2026-11-16';
const HEUTE = '2026-11-18';
let srv, base, db, uhr = new Date(2026, 10, 18, 10, 0, 0);
const naeher = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} ≠ ${b}`);

before(async () => {
  db = openDb(':memory:');
  seedRecipes(db);
  // Eigene Mittagsrezepte: die Startrezepte für Mittag sind Mittagstisch und damit nicht planbar (P7).
  for (const [t, k, c, p, f] of [['Linsen-Eintopf', 620, 60, 35, 20], ['Hähnchen-Reis-Pfanne', 650, 62, 42, 18], ['Gemüse-Omelett', 580, 45, 32, 26]])
    createRecipe(db, { title: t, role: 'mittag', category: 'mittag', prep_min: 25, servings: 1, kcal: k, carbs: c, protein: p, fat: f, ingredients: [], steps: ['Kochen.'] });
  db.prepare(`INSERT INTO products(barcode,name,brand,pack_amount,pack_unit,kcal,carbs,sugar,protein,fat,source)
    VALUES ('4000000000017','Bio Joghurt','Edeka',500,'g',68,4.1,4.1,12,0.2,'off-export')`).run();
  srv = createServer(createHandler(db, pub, { clock: () => uhr }));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
  await post('/api/plan/generate', { weekStart: WOCHE, seed: 3 });
});
after(() => srv.close());
const req = async (method, path, body) => {
  const r = await fetch(base + path, { method, headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, headers: r.headers, text, body: r.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null };
};
const get = (p) => req('GET', p), post = (p, b) => req('POST', p, b), del = (p) => req('DELETE', p);
const felder = (b) => b.errors.map(e => e.field).sort();
const tag = async () => (await get('/api/plan?weekStart=' + WOCHE)).body.days.find(d => d.date === HEUTE);

test('Migration 9: day_extras mit Prüfungen; Version 8 wird ohne Datenverlust angehoben', () => {
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
  assert.ok(MIGRATIONS.length >= 9);
  const sp = db.prepare('PRAGMA table_info(day_extras)').all().map(c => c.name);
  for (const s of ['date', 'mode', 'role', 'source', 'title', 'portion', 'barcode', 'kcal', 'carbs', 'protein', 'fat', 'sugar_free', 'estimated', 'created_at']) assert.ok(sp.includes(s), s);
  assert.throws(() => db.prepare(`INSERT INTO day_extras(date,mode,source,title,portion) VALUES ('2026-11-18','weg','schnellwahl','X','1')`).run());
  const dir = mkdtempSync(join(tmpdir(), 'mahlzeit-e-'));
  try {
    const file = join(dir, 'v8.db');
    const alt = new DatabaseSync(file);
    for (let i = 0; i < 8; i++) { const m = MIGRATIONS[i]; if (typeof m === 'function') m(alt); else alt.exec(m); }
    alt.exec('PRAGMA user_version = 8');
    alt.exec(`INSERT INTO settings(key,value) VALUES ('probe','42')`);
    alt.close();
    const neu = openDb(file);
    assert.equal(neu.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
    assert.equal(neu.prepare(`SELECT value FROM settings WHERE key='probe'`).get().value, '42');
    neu.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('Migration 15: nichtleere Ergänzungen und Blutzucker-Anpassungen werden Nutzer 1 zugeordnet', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mahlzeit-v15-'));
  try {
    const file = join(dir, 'v14.db');
    const alt = new DatabaseSync(file);
    for (let i = 0; i < 14; i++) { const m = MIGRATIONS[i]; if (typeof m === 'function') m(alt); else alt.exec(m); }
    alt.exec(`PRAGMA user_version = 14;
      INSERT INTO day_extras(date,mode,source,title,portion) VALUES ('2026-11-18','zusaetzlich','schnellwahl','Apfel','1 Stück');
      INSERT INTO glucose_adjustments(level,kind,role,old_value,new_value,reason,created_at)
        VALUES ('mahlzeit','kh_budget','fruehstueck',45,40,'Test','2026-11-18T10:00');`);
    alt.close();
    const neu = openDb(file);
    assert.equal(neu.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
    assert.equal(neu.prepare('SELECT user_id FROM day_extras').get().user_id, 1);
    assert.equal(neu.prepare('SELECT user_id FROM glucose_adjustments').get().user_id, 1);
    assert.equal(neu.prepare('SELECT title FROM day_extras').get().title, 'Apfel');
    neu.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('E1 Schnellwahl: sechs Alltagsmaß-Portionen; Glas Cola wird zusätzlich eingerechnet (≈)', async () => {
  const q = await get('/api/extras/quick');
  assert.deepEqual(q.body.choices.map(c => c.key), ['kaffee_milch', 'cola', 'kuchen', 'bier', 'apfel', 'nuesse']);
  for (const c of q.body.choices) assert.match(c.portion, /Tasse|Glas|Stück|Apfel|Handvoll/);
  const vorher = await tag();
  const r = await post('/api/extras', { date: HEUTE, mode: 'zusaetzlich', source: 'schnellwahl', key: 'cola' });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.extra.title, 'Glas Cola');
  assert.equal(r.body.extra.estimated, true);
  assert.equal(r.body.extra.carbs, 21);
  naeher(r.body.balance.totals.carbs, vorher.balance.totals.carbs + 21, 'Kohlenhydrate');
  naeher(r.body.balance.totals.kcal, vorher.balance.totals.kcal + 84, 'kcal');
  assert.equal(r.body.extras.length, 1);
  const nachher = await tag();
  assert.equal(nachher.extras.length, 1);
  assert.equal(nachher.extras[0].title, 'Glas Cola');
  assert.deepEqual(nachher.items, vorher.items, 'zusätzlich ersetzt keine Mahlzeit');
  assert.ok(Array.isArray(r.body.vorschlaege) && r.body.vorschlaege.length >= 1);
  for (const v of r.body.vorschlaege) assert.ok(v.items.length >= 1 && v.items.length <= 2);
});

test('E1 Produkt: Werte aus der lokalen DB mal Menge; unbekannter Barcode 404, Menge und Datum geprüft', async () => {
  const r = await post('/api/extras', { date: HEUTE, mode: 'zusaetzlich', source: 'produkt', barcode: '4000000000017', amount_g: 150 });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.extra.title, 'Bio Joghurt');
  assert.equal(r.body.extra.portion, '150 g');
  assert.equal(r.body.extra.estimated, false);
  naeher(r.body.extra.kcal, 102, 'kcal'); // 68 × 1,5
  naeher(r.body.extra.carbs, 6.15, 'KH'); // 4,1 × 1,5
  naeher(r.body.extra.sugar_free, 6.15, 'Zucker');
  assert.equal(r.body.extra.barcode, '4000000000017');
  assert.equal((await post('/api/extras', { date: HEUTE, mode: 'zusaetzlich', source: 'produkt', barcode: '4000000000099', amount_g: 100 })).status, 404);
  const bad = await post('/api/extras', { date: '18.11.2026', mode: 'irgendwas', role: 'quatsch', source: 'produkt', barcode: '12', amount_g: 0 });
  assert.equal(bad.status, 400);
  assert.deepEqual(felder(bad.body), ['amount_g', 'barcode', 'date', 'mode']);
  const ohneRolle = await post('/api/extras', { date: HEUTE, mode: 'statt', source: 'schnellwahl', key: 'apfel' });
  assert.deepEqual(felder(ohneRolle.body), ['role']);
  assert.equal((await get('/api/extras?date=18.11.2026')).status, 400);
});

test('E2/E3 „statt": Mahlzeit wird ersetzt, Bilanz angepasst, Vorschläge ohne diese Mahlzeit; 409 und Rücknahme', async () => {
  const vorher = await tag();
  const alt = vorher.items.mittag;
  const r = await post('/api/extras', { date: HEUTE, mode: 'statt', role: 'mittag', source: 'schnellwahl', key: 'apfel' });
  assert.equal(r.status, 201, r.text);
  const nachher = await tag();
  assert.equal(nachher.items.mittag.extra, true);
  assert.equal(nachher.items.mittag.title, 'Apfel');
  assert.equal(nachher.items.mittag.extra_id, r.body.extra.id);
  naeher(nachher.balance.totals.carbs, vorher.balance.totals.carbs - alt.carbs + 14, 'KH');
  assert.ok(r.body.vorschlaege.every(v => v.role !== 'mittag'));
  assert.equal((await post('/api/extras', { date: HEUTE, mode: 'statt', role: 'mittag', source: 'schnellwahl', key: 'bier' })).status, 409);
  const d = await del('/api/extras/' + r.body.extra.id);
  assert.equal(d.status, 200);
  assert.equal(d.body.ok, true);
  const zurueck = await tag();
  assert.equal(zurueck.items.mittag.title, alt.title);
  assert.equal(zurueck.items.mittag.extra, undefined);
  assert.equal(zurueck.extras.length, vorher.extras.length, 'die anderen Einträge bleiben');
  assert.equal((await del('/api/extras/' + r.body.extra.id)).status, 404);
});

test('E3 Vorschläge nur für heute und für noch offene Mahlzeiten; ohne Tadel', async () => {
  uhr = new Date(2026, 10, 18, 16, 0, 0);
  let x = (await get('/api/extras?date=' + HEUTE)).body;
  const rollen = x.vorschlaege.map(v => v.role);
  assert.ok(rollen.includes('abend'), JSON.stringify(rollen));
  assert.ok(rollen.every(r => ['abend', 'snack'].includes(r)), JSON.stringify(rollen));
  uhr = new Date(2026, 10, 18, 22, 30, 0);
  x = (await get('/api/extras?date=' + HEUTE)).body;
  assert.deepEqual(x.vorschlaege, []);
  uhr = new Date(2026, 10, 18, 10, 0, 0);
  x = (await get('/api/extras?date=2026-11-17')).body;
  assert.deepEqual(x.vorschlaege, [], 'nicht heute → keine Tagesvorschläge');
  const texte = JSON.stringify(x.vorschlaege) + JSON.stringify((await get('/api/extras?date=' + HEUTE)).body);
  assert.doesNotMatch(texte, /Ausrutscher|gesündigt|Sünde/i);
});

test('E4 ohne Ergänzungen bleibt der Plan unverändert; alle Ergänzungen löschbar', async () => {
  const liste = (await get('/api/extras?date=' + HEUTE)).body.extras;
  for (const e of liste) assert.equal((await del('/api/extras/' + e.id)).status, 200);
  const d = await tag();
  assert.deepEqual(d.extras, []);
  const leer = (await get('/api/extras?date=' + HEUTE)).body;
  assert.deepEqual(leer.extras, []);
  assert.deepEqual(leer.vorschlaege, []);
});

test('E1–E4: bisherige Zusatzlogik bleibt erhalten, neue Oberfläche nutzt das Tagebuch', async () => {
  const html = await (await fetch(base + '/')).text();
  assert.match(html, /<nav data-component="tab-leiste" aria-label="Hauptmenü"><\/nav>/);
  assert.doesNotMatch(html, /data-view="woche"/);
  const js = await (await fetch(base + '/app.js')).text();
  assert.match(js, /renderToday/);
  assert.doesNotMatch(js, /Ausrutscher|gesündigt|Sünde/i);
});

test('Review: ungültige Kalenderdaten werden mit 400 abgewiesen, nicht mit 500', async () => {
  for (const date of ['2026-13-01', '2026-11-31']) {
    const r = await post('/api/extras', { date, mode: 'zusaetzlich', source: 'schnellwahl', key: 'cola' });
    assert.equal(r.status, 400, `${date}: ${r.text}`);
    assert.deepEqual(felder(r.body), ['date'], date);
  }
});

test('Review: „statt" verschiebt das Ziel der Tagesvorschläge nicht doppelt', async () => {
  uhr = new Date(2026, 10, 18, 10, 0, 0);
  const plan = (await get('/api/plan?weekStart=' + WOCHE)).body;
  const r = await post('/api/extras', { date: HEUTE, mode: 'statt', role: 'mittag', source: 'schnellwahl', key: 'apfel' });
  assert.equal(r.status, 201, r.text);
  assert.ok(r.body.vorschlaege.length >= 1, JSON.stringify(r.body.vorschlaege));
  // Die Mahlzeit ist im Tagesplan schon durch den Apfel ersetzt. Ein zusätzliches Ziel-Minus würde die Vorschläge
  // unnötig hochskalieren; erlaubt ist nur die Portionsspanne 0,75 … 1,5 des unveränderten Ziels.
  for (const v of r.body.vorschlaege) {
    const ziel = plan.targets.kcal * plan.targets.shares[v.role];
    for (const it of v.items) {
      const f = Math.min(1.5, Math.max(0.75, ziel / it.base.kcal));
      const max = Math.ceil(it.base.kcal * f * 10) / 10 + 0.11;
      assert.ok(it.kcal <= max, `${v.role} „${it.title}": ${it.kcal} kcal > ${max} (Ziel ${ziel})`);
    }
  }
  await del('/api/extras/' + r.body.extra.id);
});
