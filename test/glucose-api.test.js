// Blutzucker-Tagebuch über die API (echter Server, In-Memory-DB, eingestellte Uhr): P4–P6, Migration 8, CSV-Export.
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
import { createRecipe } from '../src/recipes.js';

const pub = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const WOCHE = '2026-11-16'; // Montag
let srv, base, db, uhr = new Date(2026, 10, 18, 10, 0, 0);
const ids = {};
before(async () => {
  db = openDb(':memory:');
  db.exec(`INSERT INTO ingredients(key, name, kcal, carbs, protein, fat) VALUES ('haferflocken_kernig', 'Haferflocken (kernig)', 372, 59, 13.5, 7),
    ('magerquark', 'Magerquark', 68, 4.1, 12, 0.2)`);
  const R = (title, role, kcal, carbs, protein, fat, ingredients = []) =>
    createRecipe(db, { title, role, category: role, prep_min: 10, servings: 1, kcal, carbs, protein, fat, ingredients, steps: [] }).id;
  ids.hafer = R('Haferbrei mit Quark', 'fruehstueck', 450, 45, 30, 12,
    [{ name: 'Haferflocken (kernig)', amount: 60, unit: 'g', ingredient_key: 'haferflocken_kernig' }, { name: 'Magerquark', amount: 200, unit: 'g', ingredient_key: 'magerquark' }]);
  ids.hafer2 = R('Overnight Oats', 'fruehstueck', 430, 42, 31, 11,
    [{ name: 'Haferflocken (kernig)', amount: 55, unit: 'g', ingredient_key: 'haferflocken_kernig' }, { name: 'Magerquark', amount: 200, unit: 'g', ingredient_key: 'magerquark' }]);
  ids.ei = R('Rührei', 'fruehstueck', 420, 20, 32, 22);
  for (const [t, k, c, p, f] of [['Linsen-Eintopf', 620, 60, 35, 20], ['Hähnchen-Reis-Pfanne', 650, 62, 42, 18], ['Gemüse-Omelett', 580, 45, 32, 26]]) R(t, 'mittag', k, c, p, f);
  for (const [t, k, c, p, f] of [['Lachs mit Gemüse', 560, 40, 40, 22], ['Putenpfanne', 540, 45, 42, 18], ['Bohnensalat', 520, 48, 30, 20]]) R(t, 'abend', k, c, p, f);
  for (const [t, k, c, p, f] of [['Joghurt', 180, 12, 14, 6], ['Nüsse', 200, 6, 6, 16], ['Apfel mit Quark', 190, 20, 12, 3]]) R(t, 'snack', k, c, p, f);
  srv = createServer(createHandler(db, pub, { clock: () => uhr }));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => srv.close());
const req = async (method, path, o) => {
  const r = await fetch(base + path, { method, headers: o ? { 'content-type': 'application/json' } : {}, body: o ? JSON.stringify(o) : undefined });
  const text = await r.text();
  return { status: r.status, headers: r.headers, text, body: r.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null };
};
const felder = (b) => b.errors.map(e => e.field).sort();
const profil = (diabetes) => req('PUT', '/api/profile', { height_cm: 180, weight_kg: 90, age: 50, sex: 'm', activity: 'wenig', goal: 'langsam', diabetes });

test('Migration 8: Tabellen für Messwerte und Anpassungen, plan_items.carb_trim, Standard-Einstellungen; alte DB wird angehoben', () => {
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
  assert.ok(MIGRATIONS.length >= 8);
  const sp = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);
  for (const s of ['measured_at', 'mg_dl', 'unit', 'occasion', 'note', 'plan_item_id', 'recipe_id', 'meal_role', 'meal_title', 'meal_source']) assert.ok(sp('glucose_readings').includes(s), s);
  for (const s of ['level', 'kind', 'recipe_id', 'role', 'old_value', 'new_value', 'reason', 'created_at', 'until', 'revoked_at']) assert.ok(sp('glucose_adjustments').includes(s), s);
  assert.ok(sp('plan_items').includes('carb_trim'));
  assert.deepEqual(JSON.parse(db.prepare(`SELECT value FROM settings WHERE key='glucose'`).get().value), { post_meal_max: 180, fasting_min: 80, fasting_max: 130, unit: 'mg/dl' });
  assert.throws(() => db.prepare(`INSERT INTO glucose_readings(measured_at, mg_dl, occasion) VALUES ('2026-11-18T08:00', 10, 'sonst')`).run());
  const dir = mkdtempSync(join(tmpdir(), 'kostbar-bz-'));
  try {
    const file = join(dir, 'v7.db');
    const alt = new DatabaseSync(file);
    for (let i = 0; i < 7; i++) { const m = MIGRATIONS[i]; if (typeof m === 'function') m(alt); else alt.exec(m); }
    alt.exec('PRAGMA user_version = 7');
    alt.exec(`INSERT INTO plans(week_start, seed) VALUES ('2026-11-16', 1); INSERT INTO plan_items(plan_id, day, role, fixed_title, fixed_kcal, fixed_carbs, fixed_protein, fixed_fat) VALUES (1, 0, 'mittag', 'Kantine', 700, 70, 30, 25)`);
    alt.close();
    const neu = openDb(file);
    assert.equal(neu.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
    assert.equal(neu.prepare('SELECT fixed_title FROM plan_items').get().fixed_title, 'Kantine');
    neu.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('E: Messwert anlegen (mg/dl und mmol/l), Validierung mit Feldern', async () => {
  let r = await req('POST', '/api/glucose', { value: '6,5', unit: 'mmol/l', occasion: 'nuechtern', measured_at: '2026-11-17T07:10', note: 'vor dem Sport' });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.reading.mg_dl, 117);
  assert.equal(r.body.reading.mmol_l, 6.5);
  assert.equal(r.body.reading.unit, 'mmol/l');
  assert.equal(r.body.reading.note, 'vor dem Sport');
  r = await req('POST', '/api/glucose', { value: 19, unit: 'mg/dl', occasion: 'sonst' });
  assert.equal(r.status, 400);
  assert.deepEqual(felder(r.body), ['value']);
  r = await req('POST', '/api/glucose', { value: 40, unit: 'mmol/l', occasion: 'gestern', measured_at: '17.11.2026' });
  assert.deepEqual(felder(r.body), ['measured_at', 'occasion', 'value']);
  // ohne Zeitpunkt: Uhrzeit des Servers
  r = await req('POST', '/api/glucose', { value: 120, occasion: 'sonst' });
  assert.equal(r.body.reading.measured_at, '2026-11-18T10:00');
  assert.equal((await req('DELETE', '/api/glucose/' + r.body.reading.id)).status, 200);
  assert.equal((await req('DELETE', '/api/glucose/' + r.body.reading.id)).status, 404);
});

test('P4 „nach Frühstück" wird der geplanten Mahlzeit des Tages zugeordnet; Vorschlag des Anlasses', async () => {
  await req('POST', '/api/plan/generate', { weekStart: WOCHE, seed: 3 });
  const plan = (await req('GET', '/api/plan?weekStart=' + WOCHE)).body;
  const mi = plan.days[1].items.fruehstueck; // Dienstag
  const r = await req('POST', '/api/glucose', { value: 150, occasion: 'nach_fruehstueck', measured_at: '2026-11-17T09:40' });
  assert.equal(r.body.reading.meal.role, 'fruehstueck');
  assert.equal(r.body.reading.meal.recipe_id, mi.id);
  assert.equal(r.body.reading.meal.title, mi.title);
  assert.equal(r.body.reading.meal.source, 'plan');
  const ohne = await req('POST', '/api/glucose', { value: 150, occasion: 'nach_abend', measured_at: '2026-12-30T19:40' });
  assert.equal(ohne.body.reading.meal.recipe_id, null);
  await req('DELETE', '/api/glucose/' + ohne.body.reading.id);
  const g = (await req('GET', '/api/glucose?now=2026-11-17T13:20')).body;
  assert.equal(g.vorschlag.occasion, 'nach_mittag');
  assert.equal(g.vorschlag.title, plan.days[1].items.mittag.title);
  assert.ok(g.letzte.length >= 2);
  assert.ok(g.sicherheit.length >= 2);
  assert.equal(g.auto.on, false, 'ohne Profil keine automatische Anpassung');
  const w = (await req('GET', '/api/glucose?from=2026-11-16&to=2026-11-22')).body.woche;
  assert.ok(w.every(x => x.measured_at >= '2026-11-16' && x.measured_at < '2026-11-23'));
});

test('P4 „statt" gegessene Mahlzeit (Ergänzung) gewinnt bei der Zuordnung und lernt nicht für die Mahlzeit', async () => {
  db.prepare(`INSERT INTO day_extras(date, mode, role, source, title, portion, kcal, carbs) VALUES ('2026-11-17', 'statt', 'abend', 'schnellwahl', 'Pizza beim Italiener', '1 Stück', 900, 100)`).run();
  const r = await req('POST', '/api/glucose', { value: 210, occasion: 'nach_abend', measured_at: '2026-11-17T20:30' });
  assert.deepEqual([r.body.reading.meal.title, r.body.reading.meal.source, r.body.reading.meal.recipe_id], ['Pizza beim Italiener', 'statt', null]);
  await req('DELETE', '/api/glucose/' + r.body.reading.id);
  db.exec('DELETE FROM day_extras');
});

test('P6 Sicherheit: Hypo-Hinweis, sehr hoch mit 116117/112', async () => {
  let r = await req('POST', '/api/glucose', { value: 62, occasion: 'sonst', measured_at: '2026-11-17T16:00' });
  assert.equal(r.body.sicherheit[0].art, 'unterzucker');
  assert.match(r.body.sicherheit[0].text, /15–20 g/);
  r = await req('POST', '/api/glucose', { value: 18.5, unit: 'mmol/l', occasion: 'sonst', measured_at: '2026-11-17T22:00' });
  assert.equal(r.body.sicherheit[0].art, 'sehr_hoch');
  assert.match(r.body.sicherheit[0].text, /116117.*112/s);
});

test('P5/P6 Typ 2: drei hohe Werte nach dem Frühstück → Anpassungen mit Satz; Rücknahme; Typ 1 schaltet ab', async () => {
  await profil('typ2');
  db.exec('DELETE FROM glucose_readings');
  // Frühstück fest auf Haferbrei (Mo, Mi, Fr), dann drei hohe Werte
  db.prepare(`UPDATE plan_items SET recipe_id=? WHERE role='fruehstueck' AND day IN (0, 2, 4) AND plan_id=(SELECT id FROM plans WHERE week_start=?)`).run(ids.hafer, WOCHE);
  let letzte;
  for (const [d, v] of [['16', 195], ['18', 205]]) {
    letzte = await req('POST', '/api/glucose', { value: v, occasion: 'nach_fruehstueck', measured_at: `2026-11-${d}T09:30` });
    assert.deepEqual(letzte.body.anpassungen, [], '1–2 Werte ändern nichts');
  }
  uhr = new Date(2026, 10, 20, 10, 0, 0);
  letzte = await req('POST', '/api/glucose', { value: 190, occasion: 'nach_fruehstueck', measured_at: '2026-11-20T09:30' });
  const neu = letzte.body.anpassungen;
  assert.equal(neu.length, 2, JSON.stringify(neu));
  const meal = neu.find(a => a.level === 'mahlzeit'), ger = neu.find(a => a.level === 'gericht');
  assert.equal(meal.reason, 'Nach dem Frühstück lag dein Wert dreimal über 180 — ich plane morgens jetzt etwas weniger Hafer (−5 g Kohlenhydrate, dafür mehr Eiweiß und Gemüse).');
  assert.equal(meal.new_value, meal.old_value - 5);
  assert.equal(ger.recipe_id, ids.hafer);
  assert.match(ger.reason, /Haferbrei mit Quark/);
  const liste = (await req('GET', '/api/glucose/adjustments')).body;
  assert.equal(liste.filter(a => a.active).length, 2);

  // nicht rückwirkend: der gespeicherte Plan bleibt, „Woche neu vorschlagen" nutzt die Anpassung
  const vorher = (await req('GET', '/api/plan?weekStart=' + WOCHE)).body;
  assert.equal(vorher.days[0].items.fruehstueck.carb_trim ?? 0, 0);
  const neuPlan = (await req('POST', '/api/plan/generate', { weekStart: '2026-11-23', seed: 5 })).body;
  for (const d of neuPlan.days) {
    const it = d.items.fruehstueck;
    if (it.id === ids.hafer || it.id === ids.hafer2) { assert.ok(it.carb_trim >= 5, `${it.title}: ${it.carb_trim}`); assert.match(it.glucose_hint, /Hafer/); }
  }
  // Rezept mit Kürzung: Haferflocken weniger in der Zutatenliste
  const mitHafer = neuPlan.days.map(d => d.items.fruehstueck).find(it => it.carb_trim > 0);
  assert.ok(mitHafer, "mindestens ein Frühstück mit gekürzter Beilage");
  {
    const rez = (await req('GET', `/api/recipes/${mitHafer.id}?factor=${mitHafer.factor}&trim=${mitHafer.carb_trim}`)).body;
    assert.ok(rez.portion.trimmed && rez.portion.trimmed.to < rez.portion.trimmed.from, JSON.stringify(rez.portion.trimmed));
    assert.equal(rez.portion.carbs, mitHafer.carbs);
  }
  assert.equal((await req('GET', `/api/recipes/${ids.hafer}?factor=1&trim=500`)).status, 400);
  // Kürzung nie größer als die Portion: keine negativen Nährwerte
  const ruhrei = (await req('GET', `/api/recipes/${ids.ei}?factor=1&trim=100`)).body;
  assert.equal(ruhrei.portion.carb_trim, 20);
  assert.equal(ruhrei.portion.carbs, 0);
  assert.ok(ruhrei.portion.kcal >= 0);

  // Rücknahme
  const r1 = await req('POST', `/api/glucose/adjustments/${meal.id}/revoke`, {});
  assert.equal(r1.status, 200);
  assert.equal(r1.body.active, false);
  assert.equal((await req('POST', `/api/glucose/adjustments/${meal.id}/revoke`, {})).status, 409);
  assert.equal((await req('POST', '/api/glucose/adjustments/9999/revoke', {})).status, 404);
  const p2 = (await req('POST', '/api/plan/generate', { weekStart: '2026-11-30', seed: 5 })).body;
  assert.ok(p2.days.every(d => !(d.items.fruehstueck.carb_trim > 0) || d.items.fruehstueck.id === ids.hafer), 'Budget-Kürzung zurückgenommen');

  // Typ 1: Tagebuch ja, automatische Anpassung aus
  await profil('typ1_insulin');
  const g = (await req('GET', '/api/glucose')).body;
  assert.equal(g.auto.on, false);
  assert.match(g.auto.reason, /Insulin/);
  const p3 = (await req('POST', '/api/plan/generate', { weekStart: '2026-12-07', seed: 5 })).body;
  assert.ok(p3.days.every(d => !d.items.fruehstueck.glucose_hint && !(d.items.fruehstueck.carb_trim > 0)));
  for (const d of ['21', '22', '23']) {
    const x = await req('POST', '/api/glucose', { value: 240, occasion: 'nach_mittag', measured_at: `2026-11-${d}T13:30` });
    assert.equal(x.status, 201);
    assert.deepEqual(x.body.anpassungen, []);
  }
});

test('Einstellungen Blutzucker: lesen, ändern, prüfen', async () => {
  let r = await req('GET', '/api/glucose/settings');
  assert.equal(r.body.post_meal_max, 180);
  r = await req('PUT', '/api/glucose/settings', { post_meal_max: 160, fasting_min: 80, fasting_max: 120, unit: 'mmol/l' });
  assert.equal(r.status, 200);
  assert.equal(r.body.unit, 'mmol/l');
  r = await req('PUT', '/api/glucose/settings', { post_meal_max: 90, fasting_min: 80, fasting_max: 120, unit: 'mmol/l', fremd: 1 });
  assert.equal(r.status, 400);
  assert.deepEqual(felder(r.body), ['post_meal_max']);
  await req('PUT', '/api/glucose/settings', { post_meal_max: 180, fasting_min: 80, fasting_max: 130, unit: 'mg/dl' });
});

test('CSV-Export für Arzt/Beratung: Semikolon, deutsches Datum, Komma bei mmol/l, Formel-Schutz', async () => {
  await req('POST', '/api/glucose', { value: 7.2, unit: 'mmol/l', occasion: 'vor_mahlzeit', measured_at: '2026-11-19T12:05', note: '=SUMME(A1); "lecker"' });
  const r = await req('GET', '/api/glucose/export.csv');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /^text\/csv; charset=utf-8/);
  assert.match(r.headers.get('content-disposition'), /attachment; filename="blutzucker-.*\.csv"/);
  const zeilen = r.text.replace(/^﻿/, '').trim().split('\r\n');
  assert.equal(zeilen[0], 'Datum;Uhrzeit;Wert mg/dl;Wert mmol/l;Anlass;Mahlzeit;Notiz');
  assert.ok(zeilen.includes(`19.11.2026;12:05;130;7,2;vor einer Mahlzeit;;"'=SUMME(A1); ""lecker"""`), zeilen.join('\n'));
  assert.ok(zeilen.some(z => /^16\.11\.2026;09:30;195;10,8;nach dem Frühstück;Haferbrei mit Quark;$/.test(z)), zeilen.join('\n'));
  // aufsteigend nach Zeit
  const daten = zeilen.slice(1).map(z => z.split(';').slice(0, 2).join(' ')).map(s => s.replace(/(\d+)\.(\d+)\.(\d+) (.*)/, '$3-$2-$1 $4'));
  assert.deepEqual(daten, [...daten].sort());
});
