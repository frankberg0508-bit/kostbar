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
const WOCHE = '2026-11-16'; // Montag
let srv, base, db;
before(async () => {
  db = openDb(':memory:');
  seedRecipes(db);
  // Fassung 2, P7: Mittagstisch ist zurückgestellt, Mittag kommt aus Rezepten → drei Mittagsrezepte für die Tests
  for (const [title, kcal, carbs, protein, fat] of [['Linsen-Eintopf', 620, 60, 35, 20], ['Hähnchen-Reis-Pfanne', 650, 62, 42, 18], ['Gemüse-Omelett mit Kartoffeln', 580, 45, 32, 26]])
    createRecipe(db, { title, role: 'mittag', category: 'Mittag', prep_min: 25, servings: 1, kcal, carbs, protein, fat, ingredients: [], steps: [] });
  srv = createServer(createHandler(db, pub));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => srv.close());
const get = async (path) => { const r = await fetch(base + path); return { status: r.status, body: await r.json() }; };
const post = async (path, o) => {
  const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(o) });
  return { status: r.status, body: await r.json() };
};
const felder = (b) => b.errors.map(e => e.field).sort();
const keineWiederholung = (plan) => {
  for (let d = 1; d < 7; d++) for (const role of ROLLEN) {
    const a = plan.days[d - 1].items[role], b = plan.days[d].items[role];
    assert.ok(!(a && b && !a.fixed && !b.fixed && a.id === b.id), `Tag ${d} ${role} doppelt`);
  }
};

test('Migration 2: Tabellen plans/plan_items, alte Datenbank (Version 1) wird ohne Datenverlust angehoben', () => {
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
  assert.ok(MIGRATIONS.length >= 2);
  const tabellen = db.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all().map(t => t.name);
  assert.ok(tabellen.includes('plans') && tabellen.includes('plan_items'));
  const spalten = db.prepare('PRAGMA table_info(plan_items)').all().map(c => c.name);
  for (const s of ['plan_id', 'day', 'role', 'recipe_id', 'fixed_title', 'fixed_kcal', 'fixed_carbs', 'fixed_protein', 'fixed_fat']) assert.ok(spalten.includes(s), s);

  const dir = mkdtempSync(join(tmpdir(), 'mahlzeit-'));
  try {
    const file = join(dir, 'alt.db');
    const alt = new DatabaseSync(file);
    alt.exec(MIGRATIONS[0]); alt.exec('PRAGMA user_version = 1');
    alt.exec(`INSERT INTO recipes(title, role, kcal) VALUES ('Altes Rezept', 'abend', 500)`);
    alt.close();
    const neu = openDb(file);
    assert.equal(neu.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
    assert.equal(neu.prepare('SELECT COUNT(*) c FROM recipes').get().c, 1);
    neu.close();
    const nochmal = openDb(file); // zweiter Start ändert nichts
    assert.equal(nochmal.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
    nochmal.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('GET /api/plan ohne Plan → 404, ohne weekStart → 400', async () => {
  const leer = await get(`/api/plan?weekStart=2026-11-30`);
  assert.equal(leer.status, 404);
  const ohne = await get('/api/plan');
  assert.equal(ohne.status, 400);
  assert.deepEqual(felder(ohne.body), ['weekStart']);
});

test('A2.1 POST /api/plan/generate erzeugt 7 Tage × 4 Mahlzeiten, GET liefert denselben Plan', async () => {
  const g = await post('/api/plan/generate', { weekStart: WOCHE, seed: 7 });
  assert.equal(g.status, 200);
  const plan = g.body;
  assert.equal(plan.weekStart, WOCHE);
  assert.equal(plan.seed, 7);
  assert.equal(plan.days.length, 7);
  assert.deepEqual(plan.days.map(d => d.date), ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22']);
  for (const d of plan.days) {
    for (const role of ROLLEN) { assert.ok(d.items[role], `${d.date} ${role}`); assert.equal(d.items[role].role, role); }
    assert.ok(['gruen', 'gelb', 'rot'].includes(d.balance.ampel.gesamt));
    assert.ok(Array.isArray(d.issues));
  }
  keineWiederholung(plan);
  // Fassung 2, P7: Mittagstisch-Rezepte (Schätzungen) werden nicht mehr geplant, Mittag kommt aus Rezepten.
  // (Früher: „Mittagstisch ist Schätzung → Tagessumme geschätzt"; die ≈-Weitergabe prüft jetzt A2.7 mit dem festen Eintrag.)
  for (const d of plan.days) assert.doesNotMatch(d.items.mittag.title, /^Mittagstisch/);
  const g2 = await get(`/api/plan?weekStart=${WOCHE}`);
  assert.equal(g2.status, 200);
  assert.deepEqual(g2.body, plan);
  // gleicher Startwert → gleicher Plan
  const g3 = await post('/api/plan/generate', { weekStart: WOCHE, seed: 7 });
  assert.deepEqual(g3.body, plan);
});

test('A2.2 über die API: viele Startwerte, nie Wiederholung am Folgetag', async () => {
  for (let seed = 100; seed < 140; seed++) keineWiederholung((await post('/api/plan/generate', { weekStart: '2026-12-07', seed })).body);
  // ohne seed: Server wählt einen und gibt ihn zurück
  const ohne = await post('/api/plan/generate', { weekStart: '2026-12-07' });
  assert.equal(ohne.status, 200);
  assert.ok(Number.isInteger(ohne.body.seed));
});

test('generate: Validierung mit 400 und Feldliste', async () => {
  const dienstag = await post('/api/plan/generate', { weekStart: '2026-11-17' });
  assert.equal(dienstag.status, 400);
  assert.deepEqual(felder(dienstag.body), ['weekStart']);
  assert.deepEqual(felder((await post('/api/plan/generate', { weekStart: '2026-02-30' })).body), ['weekStart']);
  assert.deepEqual(felder((await post('/api/plan/generate', { weekStart: 'morgen' })).body), ['weekStart']);
  const beides = await post('/api/plan/generate', { weekStart: 5, seed: -1 });
  assert.equal(beides.status, 400);
  assert.deepEqual(felder(beides.body), ['seed', 'weekStart']);
  assert.equal((await post('/api/plan/generate', { weekStart: WOCHE, seed: 1.5 })).status, 400);
});

test('A2.4 Alternativen für einen Slot: passende Rolle, ohne Nachbartage', async () => {
  const plan = (await post('/api/plan/generate', { weekStart: WOCHE, seed: 21 })).body;
  const a = await get(`/api/plan/alternatives?weekStart=${WOCHE}&day=3&role=abend`);
  assert.equal(a.status, 200);
  const verboten = [2, 3, 4].map(d => plan.days[d].items.abend.id);
  assert.ok(a.body.length > 0);
  for (const alt of a.body) {
    assert.equal(alt.recipe.role, 'abend');
    assert.ok(!verboten.includes(alt.recipe.id));
    assert.ok(['gruen', 'gelb', 'rot'].includes(alt.balance.ampel.gesamt));
  }
  const bad = await get(`/api/plan/alternatives?weekStart=${WOCHE}&day=7&role=nachtisch`);
  assert.equal(bad.status, 400);
  assert.deepEqual(felder(bad.body), ['day', 'role']);
  assert.equal((await get(`/api/plan/alternatives?weekStart=2026-11-30&day=1&role=abend`)).status, 404);
});

test('A2.4 Slot tauschen: Alternative wird übernommen; Nachbar-Wiederholung, falsche Rolle, unbekanntes Rezept → 400', async () => {
  const plan = (await post('/api/plan/generate', { weekStart: WOCHE, seed: 22 })).body;
  const [erste] = (await get(`/api/plan/alternatives?weekStart=${WOCHE}&day=3&role=abend`)).body;
  const s = await post('/api/plan/swap', { weekStart: WOCHE, day: 3, role: 'abend', recipeId: erste.recipe.id });
  assert.equal(s.status, 200);
  assert.equal(s.body.days[3].items.abend.id, erste.recipe.id);
  assert.deepEqual(s.body.days[3].balance, erste.balance);
  // übrige Slots unverändert
  assert.equal(s.body.days[3].items.fruehstueck.id, plan.days[3].items.fruehstueck.id);
  assert.equal(s.body.days[2].items.abend.id, plan.days[2].items.abend.id);

  const nachbar = await post('/api/plan/swap', { weekStart: WOCHE, day: 3, role: 'abend', recipeId: plan.days[4].items.abend.id });
  assert.equal(nachbar.status, 400);
  assert.deepEqual(felder(nachbar.body), ['recipeId']);
  const fruehstueck = plan.days[0].items.fruehstueck.id;
  const rolle = await post('/api/plan/swap', { weekStart: WOCHE, day: 3, role: 'abend', recipeId: fruehstueck });
  assert.equal(rolle.status, 400);
  assert.deepEqual(felder(rolle.body), ['recipeId']);
  assert.deepEqual(felder((await post('/api/plan/swap', { weekStart: WOCHE, day: 3, role: 'abend', recipeId: 99999 })).body), ['recipeId']);
  assert.deepEqual(felder((await post('/api/plan/swap', { weekStart: WOCHE, day: -1, role: 'x', recipeId: 'a' })).body), ['day', 'recipeId', 'role']);
});

test('A2.7 Fester Mittagseintrag (Freitext mit Schätzwerten) wird gesetzt, bleibt beim Neu-Vorschlagen erhalten', async () => {
  await post('/api/plan/generate', { weekStart: WOCHE, seed: 23 });
  const fest = { weekStart: WOCHE, day: 1, title: 'Mittagstisch: Gulasch mit Nudeln', kcal: 720, carbs: 70, protein: 38, fat: 30 };
  const f = await post('/api/plan/fixed', fest);
  assert.equal(f.status, 200);
  const m = f.body.days[1].items.mittag;
  assert.equal(m.fixed, true);
  assert.equal(m.estimated, true);
  assert.equal(m.title, fest.title);
  assert.equal(m.kcal, 720);
  assert.equal(f.body.days[1].balance.totals.estimated, true);

  const neu = await post('/api/plan/generate', { weekStart: WOCHE, seed: 24 });
  assert.equal(neu.body.days[1].items.mittag.title, fest.title);
  assert.equal(neu.body.days[1].items.mittag.fixed, true);
  keineWiederholung(neu.body);

  // Tauschen ersetzt den festen Eintrag wieder durch ein Rezept
  const [alt] = (await get(`/api/plan/alternatives?weekStart=${WOCHE}&day=1&role=mittag`)).body;
  const s = await post('/api/plan/swap', { weekStart: WOCHE, day: 1, role: 'mittag', recipeId: alt.recipe.id });
  assert.equal(s.body.days[1].items.mittag.fixed, undefined);
  assert.equal(s.body.days[1].items.mittag.id, alt.recipe.id);
});

test('fixed: Validierung mit 400 und Feldliste, ohne Plan 404', async () => {
  const bad = await post('/api/plan/fixed', { weekStart: WOCHE, day: 9, title: ' ', kcal: -1, carbs: 10, protein: 'x', fat: 5 });
  assert.equal(bad.status, 400);
  assert.deepEqual(felder(bad.body), ['day', 'kcal', 'protein', 'title']);
  const unplausibel = await post('/api/plan/fixed', { weekStart: WOCHE, day: 1, title: 'X', kcal: 200, carbs: 100, protein: 5, fat: 5 });
  assert.deepEqual(felder(unplausibel.body), ['carbs']);
  assert.equal((await post('/api/plan/fixed', { weekStart: '2026-11-30', day: 1, title: 'X', kcal: 500, carbs: 50, protein: 30, fat: 20 })).status, 404);
});

// Fassung 2, G2: Ziele kommen aus dem Profil (früher feste Werte bzw. settings target_*); ohne Profil Standardwerte.
test('Ziele kommen aus dem Profil und erscheinen im Plan', async () => {
  const ohne = await get(`/api/plan?weekStart=${WOCHE}`);
  assert.deepEqual([ohne.body.targets.kcal, ohne.body.targets.carbs, ohne.body.targets.protein], [2000, 200, 90]);
  assert.equal(ohne.body.profil, false);
  db.prepare(`INSERT INTO settings(key, value) VALUES ('profile', ?)`).run(JSON.stringify({ height_cm: 168, weight_kg: 65, age: 30, sex: 'w',
    activity: 'mittel', goal: 'langsam', diabetes: 'kein' }));
  try {
    const p = await get(`/api/plan?weekStart=${WOCHE}`);
    assert.deepEqual([p.body.targets.kcal, p.body.targets.carbs, p.body.targets.protein], [1590, 179, 78]); // Handrechnung in targets.test.js
    assert.equal(p.body.profil, true);
  } finally { db.prepare(`DELETE FROM settings WHERE key='profile'`).run(); }
});

test('UI: Heute ist Startansicht; „Was passt jetzt?“ ersetzt den Wochenplan', async () => {
  const html = await (await fetch(base + '/')).text();
  assert.match(html, /<nav data-component="tab-leiste" aria-label="Hauptmenü"><\/nav>/);
  assert.doesNotMatch(html, /data-view="woche"/);
  const js = await (await fetch(base + '/app.js')).text();
  assert.match(js, /async function heute/);
  assert.match(js, /Was passt jetzt\?/);
  assert.match(js, /renderStats/);
});

test('Unbekannte Methode auf Plan-Pfad → 405', async () => {
  const r = await fetch(base + '/api/plan/generate');
  assert.equal(r.status, 405);
});
