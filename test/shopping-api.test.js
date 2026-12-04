// Einkaufsliste (SPEC, Scheibe 3, A3.1–A3.4): aus dem Wochenplan, Einheiten zusammengefasst,
// nach Abteilung sortiert, in Packungen aufgerundet, Abhaken gespeichert.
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
import { getShopping } from '../src/shopping.js';

const pub = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const WOCHE = '2026-11-16';
const WOCHE2 = '2026-11-23';
const WOCHE3 = '2026-12-14';
const WOCHE4 = '2026-12-21';
const WOCHE5 = '2026-12-28';
const WOCHE6 = '2027-01-04';
const WOCHE7 = '2027-01-11';
let srv, base, db, dalId, plan2Id, plan7Id, zwiebelGrammId;

before(async () => {
  db = openDb(':memory:');
  seedRecipes(db);
  const ing = db.prepare(`INSERT INTO ingredients(key,name,department,kcal,carbs,sugar,protein,fat,fiber,pack_amount,pack_unit,pack_label,piece_weight_g)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const zutat = (key, name, department, pack_amount, pack_unit, pack_label, piece_weight_g = null) =>
    ing.run(key, name, department, 0, 0, 0, 0, 0, 0, pack_amount, pack_unit, pack_label, piece_weight_g);
  zutat('zwiebel', 'Zwiebel', 'Gemüse/Obst', 1000, 'g', 'Netz 1 kg', 80);
  zutat('linsen_rot', 'Rote Linsen (trocken)', 'Trockenware', 500, 'g', 'Packung 500 g');
  zutat('haehnchenbrust', 'Hähnchenbrustfilet', 'Fleisch/Fisch/Eier', 400, 'g', 'Packung 400 g');
  zutat('naturjoghurt_15', 'Naturjoghurt 1,5 %', 'Milchprodukte', 500, 'g', 'Becher 500 g');
  zutat('wasser', 'Wasser', 'Getränke', 1000, 'ml', 'Flasche 1 l');
  zutat('rapsoel', 'Rapsöl', 'Öle/Gewürze', 500, 'ml', 'Flasche 500 ml');
  zutat('kichererbsen', 'Kichererbsen (trocken)', 'Trockenware', 500, 'g', 'Packung 500 g');
  zutat('skyr', 'Skyr (natur)', 'Milchprodukte', 500, 'g', 'Becher 500 g');
  // Für die Umrechnung von Löffeln in Milliliter: eine Flüssigkeit ohne Packung, ein Gewürz und Honig.
  zutat('sojasauce', 'Sojasauce', 'Trockenware', null, null, null);
  zutat('zimt', 'Zimt', 'Trockenware', 50, 'g', 'Streuer 50 g');
  zutat('honig', 'Honig', 'Trockenware', 500, 'g', 'Glas 500 g');
  zutat('butter', 'Butter', 'Milchprodukte', 250, 'g', 'Packung 250 g');
  // Brot: eine Scheibe wiegt im Katalog 50 g; Roggenbrot hat bewusst kein Scheibengewicht.
  zutat('vollkornbrot', 'Vollkornbrot', 'Trockenware', 500, 'g', 'Laib 500 g', 50);
  zutat('roggenbrot', 'Roggenbrot', 'Trockenware', 500, 'g', 'Laib 500 g');

  const rezept = (title, role, servings, ingredients) => createRecipe(db, {
    title, role, category: role, prep_min: 20, servings, kcal: 600, carbs: 60, protein: 35, fat: 20, ingredients, steps: ['Kochen.'] });
  // A und D verwenden absichtlich denselben Zutatenschlüssel: gleiche Zutat wird summiert, obwohl der Name abweicht.
  const a = rezept('Linsen-Pfanne', 'mittag', 2, [
    { name: 'Zwiebel', amount: 1, unit: 'Stück', ingredient_key: 'zwiebel' },
    { name: 'Rote Linsen (trocken)', amount: 150, unit: 'g', ingredient_key: 'linsen_rot' },
    { name: 'Hähnchenbrustfilet', amount: 300, unit: 'g', ingredient_key: 'haehnchenbrust' },
    { name: 'Naturjoghurt 1,5 %', amount: 200, unit: 'g', ingredient_key: 'naturjoghurt_15' },
  ]);
  const b = rezept('Linsen-Salat', 'abend', 1, [
    { name: 'Zwiebel', amount: 2, unit: 'Stück', ingredient_key: 'zwiebel' },
    // Ohne Schlüssel, nur über den Namen: muss trotzdem zur selben Zwiebel-Zeile gehören (Altbestand/Startrezepte).
    { name: 'Zwiebel', amount: 1, unit: 'Stück' },
    { name: 'Linsen', amount: 100, unit: 'g', ingredient_key: 'linsen_rot' },
    { name: 'Wasser', amount: 500, unit: 'ml', ingredient_key: 'wasser' },
    { name: 'Rapsöl', amount: 15, unit: 'ml', ingredient_key: 'rapsoel' },
  ]);
  // Schreibweise der Einheit „Gramm": wird zu g normalisiert und mit den anderen Linsen summiert.
  const d = rezept('Linsen-Snack', 'snack', 1, [
    { name: 'Linsen', amount: 50, unit: 'Gramm', ingredient_key: 'linsen_rot' },
  ]);
  db.prepare('INSERT INTO plans(week_start, seed) VALUES (?, 1)').run(WOCHE);
  const planId = db.prepare('SELECT id FROM plans WHERE week_start=?').get(WOCHE).id;
  const platz = (day, role, recipeId, factor = 1) =>
    db.prepare('INSERT INTO plan_items(plan_id,day,role,recipe_id,factor) VALUES (?,?,?,?,?)').run(planId, day, role, recipeId, factor);
  platz(0, 'mittag', a.id);
  platz(2, 'mittag', a.id);
  platz(1, 'abend', b.id);
  platz(3, 'snack', d.id);
  // Fester Mittag ohne Rezept: hat keine Zutaten und gehört nicht auf die Liste.
  db.prepare(`INSERT INTO plan_items(plan_id,day,role,fixed_title,fixed_kcal,fixed_carbs,fixed_protein,fixed_fat)
    VALUES (?,4,'mittag','Kantine',700,70,30,25)`).run(planId);

  // Zweite Woche für die genauen Mengen: 192 g auf 2 Portionen und 502 g mit 500-g-Packung.
  const dal = rezept('Dal-Test', 'abend', 2, [
    { name: 'Rote Linsen (trocken)', amount: 192, unit: 'g', ingredient_key: 'linsen_rot' },
  ]);
  const pack = rezept('Pack-Test', 'abend', 2, [
    { name: 'Kichererbsen (trocken)', amount: 502, unit: 'g', ingredient_key: 'kichererbsen' },
  ]);
  db.prepare('INSERT INTO plans(week_start, seed) VALUES (?, 2)').run(WOCHE2);
  const plan2 = db.prepare('SELECT id FROM plans WHERE week_start=?').get(WOCHE2).id;
  const platz2 = (day, role, recipeId) =>
    db.prepare('INSERT INTO plan_items(plan_id,day,role,recipe_id,factor) VALUES (?,?,?,?,1)').run(plan2, day, role, recipeId);
  platz2(0, 'abend', dal.id);
  platz2(3, 'abend', pack.id);
  platz2(4, 'abend', pack.id);
  dalId = dal.id; plan2Id = plan2;

  // Dritte Woche: Löffel und Milliliter derselben Zutat (EL = 15 ml, TL = 5 ml) sowie die Fälle, in denen
  // bewusst nicht umgerechnet wird (Gewürz nur in Löffeln, Honig in g und EL ohne Dichte).
  db.prepare('INSERT INTO plans(week_start, seed) VALUES (?, 3)').run(WOCHE3);
  const plan3 = db.prepare('SELECT id FROM plans WHERE week_start=?').get(WOCHE3).id;
  const platz3 = (day, r) => db.prepare('INSERT INTO plan_items(plan_id,day,role,recipe_id,factor) VALUES (?,?,?,?,1)')
    .run(plan3, day, 'abend', r.id);
  platz3(0, rezept('Soja-Test', 'abend', 1, [
    { name: 'Sojasauce', amount: 10, unit: 'ml', ingredient_key: 'sojasauce' },
    { name: 'Sojasauce', amount: 2, unit: 'EL', ingredient_key: 'sojasauce' },
    { name: 'Sojasauce', amount: 1, unit: 'TL', ingredient_key: 'sojasauce' },
  ]));
  platz3(1, rezept('Zimt-Test', 'abend', 1, [
    { name: 'Zimt', amount: 1, unit: 'TL', ingredient_key: 'zimt' },
    { name: 'Zimt', amount: 1, unit: 'EL', ingredient_key: 'zimt' },
  ]));
  platz3(2, rezept('Honig-Test', 'abend', 1, [
    { name: 'Honig', amount: 20, unit: 'g', ingredient_key: 'honig' },
    { name: 'Honig', amount: 1, unit: 'EL', ingredient_key: 'honig' },
  ]));
  platz3(3, rezept('Öl-Test', 'abend', 1, [
    { name: 'Rapsöl', amount: 400, unit: 'ml', ingredient_key: 'rapsoel' },
    { name: 'Rapsöl', amount: 1, unit: 'EL', ingredient_key: 'rapsoel' },
  ]));

  // Vierte Woche: mit hinterlegter Dichte werden auch Gramm und Volumen derselben Zutat eine Zeile.
  db.prepare('INSERT INTO plans(week_start, seed) VALUES (?, 4)').run(WOCHE4);
  const plan4 = db.prepare('SELECT id FROM plans WHERE week_start=?').get(WOCHE4).id;
  const platz4 = (day, r) => db.prepare('INSERT INTO plan_items(plan_id,day,role,recipe_id,factor) VALUES (?,?,?,?,1)')
    .run(plan4, day, 'abend', r.id);
  platz4(0, rezept('Öl-Dichte-Test', 'abend', 1, [
    { name: 'Rapsöl', amount: 25, unit: 'g', ingredient_key: 'rapsoel' },
    { name: 'Rapsöl', amount: 1, unit: 'EL', ingredient_key: 'rapsoel' },
  ]));
  platz4(1, rezept('Butter-Dichte-Test', 'abend', 1, [
    { name: 'Butter', amount: 20, unit: 'g', ingredient_key: 'butter' },
    { name: 'Butter', amount: 1, unit: 'EL', ingredient_key: 'butter' },
  ]));

  // Fünfte Woche: Stück und Gramm derselben Zutat, wenn ein Stückgewicht hinterlegt ist (Zwiebel 80 g).
  db.prepare('INSERT INTO plans(week_start, seed) VALUES (?, 5)').run(WOCHE5);
  const plan5 = db.prepare('SELECT id FROM plans WHERE week_start=?').get(WOCHE5).id;
  db.prepare('INSERT INTO plan_items(plan_id,day,role,recipe_id,factor) VALUES (?,?,?,?,1)').run(plan5, 0, 'abend',
    rezept('Zwiebel-Test', 'abend', 1, [
      { name: 'Zwiebel', amount: 2, unit: 'Stück', ingredient_key: 'zwiebel' },
      { name: 'Zwiebel', amount: 150, unit: 'g', ingredient_key: 'zwiebel' },
    ]).id);

  // Sechste Woche: Scheiben und Gramm derselben Zutat, wenn ein Scheibengewicht hinterlegt ist (Brot 50 g).
  db.prepare('INSERT INTO plans(week_start, seed) VALUES (?, 6)').run(WOCHE6);
  const plan6 = db.prepare('SELECT id FROM plans WHERE week_start=?').get(WOCHE6).id;
  const platz6 = (day, r) => db.prepare('INSERT INTO plan_items(plan_id,day,role,recipe_id,factor) VALUES (?,?,?,?,1)')
    .run(plan6, day, 'abend', r.id);
  platz6(0, rezept('Brot-Test', 'abend', 1, [
    { name: 'Vollkornbrot', amount: 2, unit: 'Scheiben', ingredient_key: 'vollkornbrot' },
    { name: 'Vollkornbrot', amount: 100, unit: 'g', ingredient_key: 'vollkornbrot' },
  ]));
  platz6(1, rezept('Roggenbrot-Test', 'abend', 1, [
    { name: 'Roggenbrot', amount: 2, unit: 'Scheiben', ingredient_key: 'roggenbrot' },
    { name: 'Roggenbrot', amount: 100, unit: 'g', ingredient_key: 'roggenbrot' },
  ]));

  // Siebte Woche: erst nur Stück, später kommt Gramm derselben Zutat dazu — die Zeile wechselt den Schlüssel,
  // das Abhaken muss trotzdem erhalten bleiben.
  db.prepare('INSERT INTO plans(week_start, seed) VALUES (?, 7)').run(WOCHE7);
  plan7Id = db.prepare('SELECT id FROM plans WHERE week_start=?').get(WOCHE7).id;
  db.prepare('INSERT INTO plan_items(plan_id,day,role,recipe_id,factor) VALUES (?,?,?,?,1)').run(plan7Id, 0, 'abend',
    rezept('Zwiebel-Stück-Test', 'abend', 1, [
      { name: 'Zwiebel', amount: 2, unit: 'Stück', ingredient_key: 'zwiebel' },
    ]).id);
  zwiebelGrammId = rezept('Zwiebel-Gramm-Test', 'abend', 1, [
    { name: 'Zwiebel', amount: 150, unit: 'g', ingredient_key: 'zwiebel' },
  ]).id;

  srv = createServer(createHandler(db, pub));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => srv.close());

const req = async (method, path, body) => {
  const r = await fetch(base + path, { method, headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, headers: r.headers, text, body: r.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null };
};
const get = (p) => req('GET', p), post = (p, b) => req('POST', p, b);
const liste = async (ws = WOCHE) => (await get('/api/shopping?weekStart=' + ws)).body;
const eintrag = (body, name) => body.items.find(i => i.name === name);
const felder = (b) => b.errors.map(e => e.field).sort();

test('Migration 10: shopping_checks; Version 9 wird ohne Datenverlust angehoben', () => {
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
  assert.ok(MIGRATIONS.length >= 10);
  const sp = db.prepare('PRAGMA table_info(shopping_checks)').all().map(c => c.name);
  for (const s of ['week_start', 'item_key', 'checked', 'updated_at']) assert.ok(sp.includes(s), s);
  assert.throws(() => db.prepare(`INSERT INTO shopping_checks(week_start,item_key,checked) VALUES ('2026-11-16','x',2)`).run());
  const dir = mkdtempSync(join(tmpdir(), 'mahlzeit-einkauf-'));
  try {
    const file = join(dir, 'v9.db');
    const alt = new DatabaseSync(file);
    for (let i = 0; i < 9; i++) { const m = MIGRATIONS[i]; if (typeof m === 'function') m(alt); else alt.exec(m); }
    alt.exec('PRAGMA user_version = 9');
    alt.exec(`INSERT INTO settings(key,value) VALUES ('probe','ja')`);
    alt.close();
    const neu = openDb(file);
    assert.equal(neu.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
    assert.equal(neu.prepare(`SELECT value FROM settings WHERE key='probe'`).get().value, 'ja');
    neu.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('A3.1 Zutaten × Portionen: gleiche Zutat wird summiert, Einheiten zusammengefasst', async () => {
  const body = await liste();
  assert.equal(body.weekStart, WOCHE);
  // A steht zweimal im Plan (2 Portionen von 150 g bei servings 2 → je 75 g), B bringt 100 g, D 50 g.
  const linsen = eintrag(body, 'Rote Linsen (trocken)');
  assert.equal(linsen.amount, 300);
  assert.equal(linsen.unit, 'g');
  // Zwiebel: A zweimal ½ Stück + B 2 Stück + 1 Stück ohne Schlüssel = 4 Stück, eine Zeile über den Namen.
  const zwiebel = eintrag(body, 'Zwiebel');
  assert.equal(zwiebel.amount, 4);
  assert.equal(zwiebel.unit, 'Stück');
  assert.equal(zwiebel.key, 'k:zwiebel|Stück');
  assert.equal(body.items.filter(i => /zwiebel/i.test(i.key)).length, 1, 'kein n:-Zwilling');
  // Fester Mittag ohne Rezept hat keine Zutaten.
  assert.equal(body.items.some(i => /Kantine/.test(i.name)), false);
  for (const i of body.items) assert.ok(i.amount > 0, i.name);
});

test('A3.2 Abteilungen in fester Reihenfolge, Unbekanntes unter Sonstiges', async () => {
  const body = await liste();
  assert.deepEqual([...new Set(body.items.map(i => i.department))],
    ['Gemüse', 'Fleisch/Fisch/Eier', 'Milchprodukte', 'Trockenware', 'Getränke', 'Sonstiges']);
  const reihenfolge = body.items.map(i => i.department);
  assert.deepEqual(reihenfolge, [...reihenfolge].sort((a, b) => ['Gemüse', 'Fleisch/Fisch/Eier', 'Milchprodukte', 'Trockenware', 'Getränke', 'Sonstiges'].indexOf(a)
    - ['Gemüse', 'Fleisch/Fisch/Eier', 'Milchprodukte', 'Trockenware', 'Getränke', 'Sonstiges'].indexOf(b)));
  assert.equal(eintrag(body, 'Rapsöl').department, 'Sonstiges', 'Öle/Gewürze → Sonstiges');
});

test('A3.3 Packungsgröße: aufgerundete Packungen statt Gramm; ohne Packung die Menge', async () => {
  const body = await liste();
  const linsen = eintrag(body, 'Rote Linsen (trocken)');
  assert.equal(linsen.packs, 1);
  assert.equal(linsen.pack_label, 'Packung 500 g');
  assert.equal(linsen.display, '1 Packung 500 g');
  assert.equal(eintrag(body, 'Naturjoghurt 1,5 %').display, '1 Becher 500 g');
  assert.equal(eintrag(body, 'Hähnchenbrustfilet').display, '1 Packung 400 g');
  assert.equal(eintrag(body, 'Wasser').display, '1 Flasche 1 l');
  assert.equal(eintrag(body, 'Rapsöl').display, '1 Flasche 500 ml');
  const zwiebel = eintrag(body, 'Zwiebel');
  assert.equal(zwiebel.packs, null, 'Packung ist in g hinterlegt, Zutat in Stück → keine Umrechnung');
  assert.equal(zwiebel.display, '4 Stück');

  // Mehrbedarf als eine Packung: beide A-Portionen verdreifacht → 600 g, also zwei Packungen.
  db.prepare(`UPDATE plan_items SET factor=3 WHERE recipe_id=(SELECT id FROM recipes WHERE title='Linsen-Pfanne')`).run();
  const mehr = eintrag(await liste(), 'Rote Linsen (trocken)');
  assert.equal(mehr.amount, 600);
  assert.equal(mehr.packs, 2);
  assert.equal(mehr.display, '2 Packungen 500 g');
  db.prepare(`UPDATE plan_items SET factor=1 WHERE recipe_id=(SELECT id FROM recipes WHERE title='Linsen-Pfanne')`).run();
});

test('A3.1 Genaue Mengen statt Anzeige-Rundung: 192 g auf zwei Portionen ergeben 195 g, 502 g zwei Packungen', async () => {
  const erste = eintrag(await liste(WOCHE2), 'Rote Linsen (trocken)');
  // 192 g / 2 Portionen = 96 g je Portion; angezeigt wird auf 5 g aufgerundet (100 g).
  assert.equal(erste.amount, 100);
  db.prepare('INSERT INTO plan_items(plan_id,day,role,recipe_id,factor) VALUES (?,?,?,?,1)').run(plan2Id, 1, 'abend', dalId);
  const zweite = eintrag(await liste(WOCHE2), 'Rote Linsen (trocken)');
  // Zweimal 96 g = 192 g → 195 g. Mit gerundeten 95-g-Portionen wären es fälschlich 190 g.
  assert.equal(zweite.amount, 195);
  // 502 g brauchen zwei 500-g-Packungen; die gerundete Anzeige (505 g) darf die Packungszahl nicht senken.
  const kicher = eintrag(await liste(WOCHE2), 'Kichererbsen (trocken)');
  assert.equal(kicher.amount, 505);
  assert.equal(kicher.packs, 2);
  assert.equal(kicher.display, '2 Packungen 500 g');
});

test('A3.1 Löffel derselben Zutat werden mit Millilitern zu einer Zeile (EL = 15 ml, TL = 5 ml)', async () => {
  const body = await liste(WOCHE3);
  const soja = body.items.filter(i => i.name === 'Sojasauce');
  assert.equal(soja.length, 1, JSON.stringify(body.items));
  assert.equal(soja[0].unit, 'ml');
  assert.equal(soja[0].amount, 45, '10 ml + 2 EL (30 ml) + 1 TL (5 ml)');
  assert.equal(soja[0].key, 'k:sojasauce|ml');
});

test('A3.1 Ohne Milliliter bleiben Löffel getrennt; g und EL ohne Dichte werden nicht umgerechnet', async () => {
  const body = await liste(WOCHE3);
  assert.deepEqual(body.items.filter(i => i.name === 'Zimt').map(i => i.unit).sort(), ['EL', 'TL'],
    'ein Gewürz nur in Löffeln bleibt in Löffeln');
  assert.deepEqual(body.items.filter(i => i.name === 'Honig').map(i => i.unit).sort(), ['EL', 'g'],
    'ohne Dichte wird zwischen g und Volumen nicht umgerechnet');
});

test('A3.3 Umgerechnete Milliliter zählen bei den Packungen mit', async () => {
  const oel = eintrag(await liste(WOCHE3), 'Rapsöl');
  assert.equal(oel.amount, 415, '400 ml + 1 EL = 415 ml, auf 5 ml aufgerundet');
  assert.equal(oel.unit, 'ml');
  assert.equal(oel.packs, 1);
});

test('Migration 13: Spalte density_g_ml; Version 12 wird ohne Datenverlust angehoben', () => {
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
  assert.ok(MIGRATIONS.length >= 13);
  assert.ok(db.prepare('PRAGMA table_info(ingredients)').all().some(c => c.name === 'density_g_ml'));
  const dir = mkdtempSync(join(tmpdir(), 'mahlzeit-dichte-'));
  try {
    const datei = join(dir, 'v12.db');
    const alt = new DatabaseSync(datei);
    for (let i = 0; i < 12; i++) { const m = MIGRATIONS[i]; if (typeof m === 'function') m(alt); else alt.exec(m); }
    alt.exec('PRAGMA user_version = 12');
    alt.prepare(`INSERT INTO ingredients(key,name,department,kcal,carbs,protein,fat) VALUES ('alt','Alt','',1,2,3,4)`).run();
    alt.close();
    const neu = openDb(datei);
    assert.equal(neu.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
    assert.equal(neu.prepare(`SELECT name FROM ingredients WHERE key='alt'`).get().name, 'Alt');
    assert.equal(neu.prepare(`SELECT density_g_ml FROM ingredients WHERE key='alt'`).get().density_g_ml, null);
    neu.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('A3.1 Mit Dichte werden Gramm und Volumen derselben Zutat eine Zeile (Anzeige wie die Packung)', async () => {
  // Dichte wie im Katalog: Rapsöl 0,92 g/ml, Butter 0,91 g/ml.
  db.prepare('UPDATE ingredients SET density_g_ml=0.92 WHERE key=?').run('rapsoel');
  db.prepare('UPDATE ingredients SET density_g_ml=0.91 WHERE key=?').run('butter');
  const body = await liste(WOCHE4);
  const oel = body.items.filter(i => i.name === 'Rapsöl');
  assert.equal(oel.length, 1, JSON.stringify(body.items));
  assert.equal(oel[0].unit, 'ml', 'Flasche in ml → Anzeige in ml');
  assert.equal(oel[0].amount, 45, '25 g / 0,92 = 27,2 ml + 1 EL (15 ml) = 42,2 ml, auf 5 ml aufgerundet');
  const butter = body.items.filter(i => i.name === 'Butter');
  assert.equal(butter.length, 1);
  assert.equal(butter[0].unit, 'g', 'Packung in g → Anzeige in g');
  assert.equal(butter[0].amount, 35, '20 g + 1 EL (15 ml × 0,91 = 13,65 g) = 33,65 g, auf 5 g aufgerundet');
});

test('A3.1 Mit Stückgewicht werden Stück und Gramm zu einer Zeile (Einheit der Packung)', async () => {
  const body = await liste(WOCHE5);
  const zwiebel = body.items.filter(i => i.name === 'Zwiebel');
  assert.equal(zwiebel.length, 1, JSON.stringify(body.items));
  assert.equal(zwiebel[0].unit, 'g', 'Netz in g → Anzeige in g');
  assert.equal(zwiebel[0].amount, 310, '2 Stück × 80 g + 150 g = 310 g');
  assert.equal(zwiebel[0].packs, 1);
});

test('A3.1 Mit Scheibengewicht werden Scheiben und Gramm zu einer Zeile (Einheit der Packung)', async () => {
  const body = await liste(WOCHE6);
  const brot = body.items.filter(i => i.name === 'Vollkornbrot');
  assert.equal(brot.length, 1, JSON.stringify(body.items));
  assert.equal(brot[0].unit, 'g', 'Laib in g → Anzeige in g');
  assert.equal(brot[0].amount, 200, '2 Scheiben × 50 g + 100 g = 200 g');
  assert.equal(brot[0].packs, 1);
  assert.equal(brot[0].display, '1 Laib 500 g');
  assert.deepEqual(body.items.filter(i => i.name === 'Roggenbrot').map(i => i.unit).sort(), ['Scheibe', 'g'],
    'ohne Scheibengewicht bleibt beides getrennt');
});

test('A3.4 Abhaken wird gespeichert und bleibt bei Planänderungen erhalten', async () => {
  const vorher = await liste();
  const linsen = eintrag(vorher, 'Rote Linsen (trocken)');
  const haehnchen = eintrag(vorher, 'Hähnchenbrustfilet');
  let r = await post('/api/shopping/check', { weekStart: WOCHE, key: linsen.key, checked: true });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.ok, true);
  assert.equal(eintrag(r.body, 'Rote Linsen (trocken)').checked, true);
  assert.equal(eintrag(await liste(), 'Rote Linsen (trocken)').checked, true, 'bleibt nach erneutem Laden');
  await post('/api/shopping/check', { weekStart: WOCHE, key: haehnchen.key, checked: true });

  // Planänderung: beide Gerichte A (Tag 0 und 2) werden durch den Linsen-Snack ersetzt → Hähnchen entfällt, Linsen bleiben.
  const snack = db.prepare(`SELECT id FROM recipes WHERE title='Linsen-Snack'`).get().id;
  const pfanne = db.prepare(`SELECT id FROM recipes WHERE title='Linsen-Pfanne'`).get().id;
  db.prepare(`UPDATE plan_items SET recipe_id=? WHERE recipe_id=?`).run(snack, pfanne);
  const nachher = await liste();
  assert.equal(eintrag(nachher, 'Hähnchenbrustfilet'), undefined);
  assert.equal(eintrag(nachher, 'Rote Linsen (trocken)').checked, true, 'Abhaken hängt an der Zutat, nicht an der Menge');

  const ab = await post('/api/shopping/check', { weekStart: WOCHE, key: linsen.key, checked: false });
  assert.equal(ab.status, 200);
  assert.equal(eintrag(await liste(), 'Rote Linsen (trocken)').checked, false);
});

test('A3.4 Abhaken bleibt, wenn eine Zeile durch Zusammenfassen ihren Schlüssel wechselt', async () => {
  const vorher = eintrag(await liste(WOCHE7), 'Zwiebel');
  assert.equal(vorher.key, 'k:zwiebel|Stück');
  assert.equal((await post('/api/shopping/check', { weekStart: WOCHE7, key: vorher.key, checked: true })).status, 200);

  // Jetzt kommt Gramm derselben Zutat dazu: aus zwei Zeilen wird eine mit dem Schlüssel der Zutat in Gramm.
  db.prepare('INSERT INTO plan_items(plan_id,day,role,recipe_id,factor) VALUES (?,?,?,?,1)')
    .run(plan7Id, 1, 'abend', zwiebelGrammId);
  const nachher = eintrag(await liste(WOCHE7), 'Zwiebel');
  assert.equal(nachher.key, 'k:zwiebel|g', JSON.stringify(nachher));
  assert.equal(nachher.amount, 310);
  assert.equal(nachher.checked, true, 'Abhaken hängt an der Zutat, nicht am Schlüssel');

  // Abwählen räumt auch den alten Schlüssel weg, sonst wäre die Zeile beim nächsten Laden wieder abgehakt.
  assert.equal((await post('/api/shopping/check', { weekStart: WOCHE7, key: nachher.key, checked: false })).status, 200);
  assert.equal(eintrag(await liste(WOCHE7), 'Zwiebel').checked, false);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM shopping_checks WHERE week_start=?').get(WOCHE7).n, 0,
    'kein zurückgebliebener Eintrag unter dem alten Schlüssel');
});

test('A3.1 „statt": Zutaten der ersetzten Mahlzeit stehen nicht auf der Liste', async () => {
  // Tag 1 (Dienstag) Abend war Linsen-Salat; er wird durch einen Apfel ersetzt.
  // Die Ersetzung von A3.4 (Linsen-Pfanne → Linsen-Snack an Tag 0 und 2) hier wiederholen, damit der Test auch
  // einzeln läuft (--test-name-pattern). Die Anweisung ist idempotent.
  const snack = db.prepare(`SELECT id FROM recipes WHERE title='Linsen-Snack'`).get().id;
  const pfanne = db.prepare(`SELECT id FROM recipes WHERE title='Linsen-Pfanne'`).get().id;
  db.prepare(`UPDATE plan_items SET recipe_id=? WHERE recipe_id=? AND plan_id=(SELECT id FROM plans WHERE week_start=?)`)
    .run(snack, pfanne, WOCHE);
  const r = await post('/api/extras', { date: '2026-11-17', mode: 'statt', role: 'abend', source: 'schnellwahl', key: 'apfel' });
  assert.equal(r.status, 201, r.text);
  const body = await liste();
  assert.equal(eintrag(body, 'Wasser'), undefined, 'Wasser kam nur im ersetzten Gericht vor');
  assert.equal(eintrag(body, 'Rapsöl'), undefined, 'Rapsöl kam nur im ersetzten Gericht vor');
  // Tag 0 und 2 wurden in A3.4 schon durch den Linsen-Snack ersetzt; der Snack steht zusätzlich an Tag 3.
  assert.equal(eintrag(body, 'Rote Linsen (trocken)').amount, 150, '3× 50 g aus dem Snack, B entfällt');
  await req('DELETE', '/api/extras/' + r.body.extra.id);
});

test('Eingaben geprüft: Woche, Schlüssel, checked; unbekannte Woche 404', async () => {
  assert.equal((await get('/api/shopping')).status, 400);
  assert.equal((await get('/api/shopping?weekStart=18.11.2026')).status, 400);
  assert.equal((await get('/api/shopping?weekStart=2026-11-17')).status, 400, 'kein Montag');
  assert.equal((await get('/api/shopping?weekStart=2026-11-30')).status, 404, 'kein Plan');
  const bad = await post('/api/shopping/check', { weekStart: WOCHE, key: '', checked: 'ja' });
  assert.equal(bad.status, 400);
  assert.deepEqual(felder(bad.body), ['checked', 'key']);
  assert.equal((await post('/api/shopping/check', { weekStart: WOCHE, key: 'gibt-es-nicht', checked: true })).status, 404);
  assert.equal((await post('/api/shopping/check', { weekStart: '2026-11-17', key: 'x', checked: true })).status, 400);
});

test('A3.5 Aliasliste: Startrezept-Name ohne Schlüssel findet die Stammzutat (eine Zeile, richtige Abteilung)', () => {
  const rezept = createRecipe(db, { title: 'Skyr-Test', role: 'fruehstueck', category: 'Frühstück',
    prep_min: 5, servings: 1, kcal: 300, carbs: 20, protein: 30, fat: 8,
    ingredients: [{ name: 'Skyr', amount: 250, unit: 'g' }], steps: ['Anrühren.'] });
  const woche = '2026-12-07';
  db.prepare('INSERT INTO plans(week_start, seed) VALUES (?, 4)').run(woche);
  const pid = db.prepare('SELECT id FROM plans WHERE week_start=?').get(woche).id;
  db.prepare('INSERT INTO plan_items(plan_id,day,role,recipe_id,factor) VALUES (?,0,?,?,1)')
    .run(pid, 'fruehstueck', rezept.id);
  const liste = getShopping(db, woche);
  const skyrs = liste.items.filter(i => /skyr/i.test(i.name));
  assert.equal(skyrs.length, 1, JSON.stringify(liste.items));
  assert.equal(skyrs[0].name, 'Skyr (natur)', 'Stammzutat statt Rezeptname');
  assert.equal(skyrs[0].department, 'Milchprodukte');
  assert.ok(skyrs[0].packs >= 1, 'Packungsgröße der Stammzutat wird genutzt');
});

test('UI: Einkauf ist vorerst nicht im Hauptmenü; die API bleibt erhalten', async () => {
  const html = await (await fetch(base + '/')).text();
  assert.doesNotMatch(html, /data-view="shopping"/);
  const js = await (await fetch(base + '/app.js')).text();
  assert.doesNotMatch(js, /data-view="shopping"/);
  const r = await fetch(base + '/api/shopping?weekStart=' + WOCHE);
  assert.equal(r.status, 200);
  assert.doesNotMatch(js, /Ausrutscher|gesündigt|Sünde/i);
});
