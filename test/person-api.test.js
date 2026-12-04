// Zuschnitt auf die Person über die API (SPEC-Fassung 2: G2, P1, P2, P3, P7, R1).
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
const ROLLEN = ['fruehstueck', 'mittag', 'abend', 'snack'];
const WOCHE = '2026-11-16';
const PROFIL = { height_cm: 185, weight_kg: 107, age: 45, sex: 'm', activity: 'wenig', goal: 'abnehmen', diabetes: 'typ2_tabletten' };
let srv, base, db;

const zutat = (key, name, kcal, carbs, sugar, protein, fat, piece = null) =>
  db.prepare('INSERT INTO ingredients(key,name,kcal,carbs,sugar,protein,fat,piece_weight_g) VALUES (?,?,?,?,?,?,?,?)').run(key, name, kcal, carbs, sugar, protein, fat, piece);
const i = (name, amount, unit, ingredient_key) => ({ name, amount, unit, ingredient_key });
const rezept = (title, role, [kcal, carbs, protein, fat], ingredients, extra = {}) =>
  createRecipe(db, { title, role, category: extra.category ?? '', prep_min: 20, servings: extra.servings ?? 1, kcal, carbs, protein, fat,
    nutrition_source: 'eigen', ingredients, steps: ['Kochen.'], tags: extra.tags ?? [] });

before(async () => {
  db = openDb(':memory:');
  seedRecipes(db);
  zutat('zucker', 'Zucker', 400, 100, 100, 0, 0);
  zutat('haehnchenbrust', 'Hähnchenbrust', 110, 0, 0.2, 23, 1.5);
  zutat('kartoffeln', 'Kartoffeln', 75, 15, 0.8, 2, 0.1, 100);
  zutat('linsen_rot', 'Rote Linsen', 340, 50, 1.2, 24, 1.5);
  zutat('weizenmehl', 'Weizenmehl', 340, 70, 0.7, 10, 1);
  // P7: Mittag kommt aus Rezepten (Mittagstisch zurückgestellt)
  rezept('Hähnchen mit Kartoffeln', 'mittag', [620, 55, 48, 18], [i('Hähnchenbrust', 180, 'g', 'haehnchenbrust'), i('Kartoffeln', 3, 'Stück', 'kartoffeln')], { tags: ['herzhaft'] });
  rezept('Linsencurry', 'mittag', [600, 70, 30, 15], [i('Rote Linsen', 100, 'g', 'linsen_rot')], { tags: ['vegetarisch'] });
  rezept('Hähnchen-Gemüse-Pfanne', 'mittag', [550, 40, 45, 18], [i('Hähnchenbrust', 150, 'g', 'haehnchenbrust')], { tags: ['herzhaft'] });
  rezept('Linsen-Kartoffel-Eintopf', 'mittag', [580, 65, 28, 14], [i('Rote Linsen', 80, 'g', 'linsen_rot'), i('Kartoffeln', 2, 'Stück', 'kartoffeln')], { tags: ['vegetarisch'] });
  rezept('Apfelkuchen', 'snack', [260, 32, 4, 12], [i('Weizenmehl', 250, 'g', 'weizenmehl'), i('Zucker', 40, 'g', 'zucker')], { tags: ['genuss', 'vegetarisch'], category: 'Genuss', servings: 8 });
  rezept('Zuckerbombe', 'snack', [300, 60, 2, 5], [i('Zucker', 30, 'g', 'zucker')], { tags: ['vegetarisch'] }); // 30 g freier Zucker > 8 g
  srv = createServer(createHandler(db, pub));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => srv.close());
const req = async (method, path, body) => {
  const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
const get = (p) => req('GET', p), post = (p, b) => req('POST', p, b), put = (p, b) => req('PUT', p, b);
const felder = (b) => b.errors.map(e => e.field).sort();
const idVon = (title) => db.prepare('SELECT id FROM recipes WHERE title=?').get(title).id;
const planIds = (plan) => plan.days.flatMap(d => ROLLEN.map(r => d.items[r]).filter(x => x && !x.fixed).map(x => x.id));

test('Migration 7: plan_items.factor, recipes.image_ai, recipe_ratings; Datenbank Version 6 wird angehoben', () => {
  assert.ok(MIGRATIONS.length >= 7);
  const spalten = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);
  assert.ok(spalten('plan_items').includes('factor'));
  assert.ok(spalten('recipes').includes('image_ai'));
  assert.deepEqual(spalten('recipe_ratings').sort(), ['rating', 'recipe_id', 'updated_at', 'user_id']);
  const dir = mkdtempSync(join(tmpdir(), 'mahlzeit-m7-'));
  try {
    const file = join(dir, 'v6.db');
    const alt = new DatabaseSync(file);
    for (let v = 0; v < 6; v++) { const m = MIGRATIONS[v]; if (typeof m === 'function') m(alt); else alt.exec(m); }
    alt.exec('PRAGMA user_version = 6');
    alt.exec(`INSERT INTO recipes(title, role, kcal, image) VALUES ('Alt', 'abend', 500, 'bilder/x.jpg')`);
    alt.close();
    const neu = openDb(file);
    assert.equal(neu.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
    assert.deepEqual({ ...neu.prepare('SELECT title, image, image_ai FROM recipes').get() }, { title: 'Alt', image: 'bilder/x.jpg', image_ai: 0 });
    neu.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('G2 GET /api/profile ohne Profil: Standardziele und Hinweis „Profil einrichten", medizinischer Hinweis', async () => {
  const r = await get('/api/profile');
  assert.equal(r.status, 200);
  assert.equal(r.body.profile, null);
  assert.deepEqual([r.body.targets.kcal, r.body.targets.carbs, r.body.targets.protein], [2000, 200, 90]);
  assert.match(r.body.targets.hinweise.join(' '), /Profil einrichten/);
  assert.match(r.body.medizinischerHinweis, /keine Therapie/);
  assert.ok(r.body.gruppen.some(g => g.key === 'fisch' && g.label === 'Fisch'));
  const p = await get(`/api/plan?weekStart=${WOCHE}`);
  assert.equal(p.status, 404);
});

test('G2 PUT /api/profile: Validierung mit Feldliste, gültiges Profil → persönliche Ziele', async () => {
  const bad = await put('/api/profile', { ...PROFIL, height_cm: 50, sex: 'x', sugar_budget: 70 });
  assert.equal(bad.status, 400);
  assert.deepEqual(felder(bad.body), ['height_cm', 'sex', 'sugar_budget']);
  assert.equal((await put('/api/profile', [])).status, 400);
  const ok = await put('/api/profile', { ...PROFIL, fremd: 'weg' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.targets.kcal, 2010);
  assert.equal(ok.body.targets.carbs, 201);
  assert.equal(ok.body.targets.protein, 103);
  assert.equal(ok.body.profile.fremd, undefined);
  assert.deepEqual([ok.body.profile.diet, ok.body.profile.sugar_budget, ok.body.profile.dislikes], ['alles', 25, []]);
  const g = await get('/api/profile');
  assert.deepEqual(g.body.profile, ok.body.profile);
  assert.equal(g.body.targets.source, 'profil');
});

test('G2/P1 Plan rechnet mit den persönlichen Zielen; jeder Slot ist skaliert und der Faktor gespeichert', async () => {
  await put('/api/profile', PROFIL);
  const g = await post('/api/plan/generate', { weekStart: WOCHE, seed: 3 });
  assert.equal(g.status, 200);
  assert.equal(g.body.targets.kcal, 2010);
  assert.equal(g.body.profil, true);
  for (const d of g.body.days) for (const role of ROLLEN) {
    const it = d.items[role];
    assert.ok(it, `${d.date} ${role}`);
    assert.ok(it.factor >= 0.75 && it.factor <= 1.5, it.factor);
    assert.ok(Math.abs(it.kcal - it.base.kcal * it.factor) <= 0.1 + 1e-9);
  }
  const plan = db.prepare('SELECT id FROM plans WHERE week_start=?').get(WOCHE);
  const ohne = db.prepare('SELECT COUNT(*) c FROM plan_items WHERE plan_id=? AND recipe_id IS NOT NULL AND factor IS NULL').get(plan.id).c;
  assert.equal(ohne, 0);
  // GET liefert dasselbe; eine Profiländerung ändert gespeicherte Faktoren nicht
  await put('/api/profile', { ...PROFIL, weight_kg: 80, goal: 'halten' });
  const nachher = (await get(`/api/plan?weekStart=${WOCHE}`)).body;
  assert.deepEqual(nachher.days.map(d => d.items.abend.factor), g.body.days.map(d => d.items.abend.factor));
  await put('/api/profile', PROFIL);
});

test('P7 Mittagstisch wird nicht mehr geplant; Mittag kommt aus Rezepten', async () => {
  const mittagstisch = new Set(db.prepare(`SELECT id FROM recipes WHERE category='Mittagstisch'`).all().map(r => r.id));
  assert.ok(mittagstisch.size > 0);
  for (let seed = 0; seed < 30; seed++) {
    const p = (await post('/api/plan/generate', { weekStart: '2026-12-07', seed })).body;
    for (const id of planIds(p)) assert.ok(!mittagstisch.has(id), `Seed ${seed}`);
    for (const d of p.days) assert.ok(d.items.mittag && !d.items.mittag.fixed);
  }
});

test('P3 Freier Zucker je Tag ≤ Budget, Rezepte über 8 g nie, Genussmoment 1–2× ohne Folgetage', async () => {
  const bombe = idVon('Zuckerbombe'), kuchen = idVon('Apfelkuchen');
  for (let seed = 0; seed < 30; seed++) {
    const p = (await post('/api/plan/generate', { weekStart: '2026-12-07', seed })).body;
    assert.ok(!planIds(p).includes(bombe));
    const tage = p.days.filter(d => d.genuss).map(d => d.day);
    assert.ok(tage.length >= 1 && tage.length <= 2, `Seed ${seed}: ${tage}`);
    if (tage.length === 2) assert.ok(tage[1] - tage[0] > 1);
    for (const d of p.days) {
      assert.ok(d.balance.totals.sugar_free <= p.targets.sugar_free_max + 1e-9);
      if (d.genuss) { assert.equal(d.items.snack.id, kuchen); assert.equal(d.items.snack.genuss, true); }
    }
    assert.equal(p.woche.genuss, tage.length);
  }
});

test('P2 👍/👎 per API: 👎 erscheint nie, 0 nimmt die Bewertung zurück; Validierung', async () => {
  const id = idVon('Linsencurry');
  const r = await post(`/api/recipes/${id}/rating`, { rating: -1 });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { recipe_id: id, rating: -1 });
  assert.equal((await get(`/api/recipes/${id}`)).body.rating, -1);
  for (let seed = 0; seed < 30; seed++) assert.ok(!planIds((await post('/api/plan/generate', { weekStart: '2026-12-07', seed })).body).includes(id), `Seed ${seed}`);
  const alt = (await get(`/api/plan/alternatives?weekStart=2026-12-07&day=3&role=mittag`)).body;
  assert.ok(!alt.some(a => a.recipe.id === id));
  assert.equal((await post(`/api/recipes/${id}/rating`, { rating: 0 })).body.rating, 0);
  assert.equal((await get(`/api/recipes/${id}`)).body.rating, 0);
  assert.equal((await post(`/api/recipes/${id}/rating`, { rating: 1 })).body.rating, 1);
  assert.deepEqual(felder((await post(`/api/recipes/${id}/rating`, { rating: 5 })).body), ['rating']);
  assert.equal((await post('/api/recipes/99999/rating', { rating: 1 })).status, 404);
  assert.equal((await get(`/api/recipes/${id}/rating`)).status, 405);
  await post(`/api/recipes/${id}/rating`, { rating: 0 });
});

test('P2 Abneigungen und vegetarisch aus dem Profil wirken im Plan', async () => {
  await put('/api/profile', { ...PROFIL, diet: 'vegetarisch', dislikes: ['nuesse'] });
  const fleischOderFisch = /hähnchen|pute|thunfisch|lachs|schinken/i;
  for (let seed = 0; seed < 20; seed++) {
    const p = (await post('/api/plan/generate', { weekStart: '2026-12-07', seed })).body;
    for (const d of p.days) for (const role of ROLLEN) {
      const t = d.items[role]?.title ?? '';
      assert.ok(!fleischOderFisch.test(t), `Seed ${seed}: ${t}`);
      assert.ok(!/walnüss|nüsse/i.test(t), `Seed ${seed}: ${t}`);
    }
  }
  await put('/api/profile', PROFIL);
});

test('P1 Rezept mit Faktor: skalierte Zutaten in Alltagsmaß; Faktor außerhalb 0,75–1,5 → 400', async () => {
  const id = idVon('Hähnchen mit Kartoffeln');
  const r = await get(`/api/recipes/${id}?factor=1.17`);
  assert.equal(r.status, 200);
  assert.equal(r.body.portion.factor, 1.17);
  assert.deepEqual(r.body.portion.ingredients.map(x => [x.name, x.amount, x.unit]), [['Hähnchenbrust', 210, 'g'], ['Kartoffeln', 3.5, 'Stück']]);
  assert.ok(Math.abs(r.body.portion.carbs_shift) <= 5);
  assert.equal(r.body.portion.kcal, 725.4); // 620 × 1,17
  assert.deepEqual(r.body.ingredients.map(x => x.amount), [180, 3]); // Original bleibt
  assert.equal((await get(`/api/recipes/${id}?factor=2`)).status, 400);
  assert.equal((await get(`/api/recipes/${id}?factor=abc`)).status, 400);
});

test('Tauschen speichert den Faktor des neuen Rezepts; Bilanz entspricht der Alternative', async () => {
  await post('/api/plan/generate', { weekStart: WOCHE, seed: 22 });
  const [erste] = (await get(`/api/plan/alternatives?weekStart=${WOCHE}&day=3&role=abend`)).body;
  assert.ok(erste.recipe.factor >= 0.75);
  const s = await post('/api/plan/swap', { weekStart: WOCHE, day: 3, role: 'abend', recipeId: erste.recipe.id });
  assert.equal(s.status, 200);
  assert.equal(s.body.days[3].items.abend.factor, erste.recipe.factor);
  assert.deepEqual(s.body.days[3].balance, erste.balance);
});

test('R1 Plan meldet, wie viele planbare Rezepte kein Bild haben; Woche meldet Faktor-Spanne und Doppelte', async () => {
  const p = (await post('/api/plan/generate', { weekStart: WOCHE, seed: 5 })).body;
  const planbar = db.prepare(`SELECT COUNT(*) c FROM recipes WHERE category <> 'Mittagstisch' AND image IS NULL AND title <> 'Zuckerbombe'`).get().c;
  assert.equal(p.woche.ohneBild, planbar);
  assert.ok(p.woche.faktoren.min >= 0.75 && p.woche.faktoren.max <= 1.5 && p.woche.faktoren.min <= p.woche.faktoren.max);
  assert.ok(Array.isArray(p.woche.doppelt));
});

test('G2/G5/P2 Profil und Ernährungsfunktionen sind über die neue Hauptnavigation erreichbar', async () => {
  const html = await (await fetch(base + '/')).text();
  assert.match(html, /<nav data-component="tab-leiste" aria-label="Hauptmenü"><\/nav>/);
  const js = await (await fetch(base + '/app.js')).text();
  for (const muster of [/startWizard/, /\/profile/, /Lizenzen & Hinweise/, /Ernährungsberatung und Ärztin oder Arzt/, /persona/,
    /\/rating/, /Schmeckt mir/, /Nicht mehr vorschlagen/, /Was passt jetzt\?/, /\?factor=/, /Zutaten für deine Portion/]) assert.match(js, muster);
  assert.doesNotMatch(js, /Ausrutscher|gesündigt|Sünde/i); // U6: keine Schuld-Sprache
});
