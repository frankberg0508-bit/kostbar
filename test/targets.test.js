import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeTargets, bmr, carbTarget, validateProfile, STANDARD_TARGETS, DEFAULT_SHARES } from '../src/targets.js';
import { estimateKcal } from '../public/wizard.js';
import { openDb } from '../src/db.js';
import { createHandler } from '../src/app.js';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const person = (o = {}) => ({ height_cm: 185, weight_kg: 107, age: 45, sex: 'm', activity: 'wenig', goal: 'abnehmen', diabetes: 'typ2_tabletten',
  diet: 'alles', dislikes: [], sugar_budget: 25, ...o });

test('G2 Grundumsatz nach Mifflin-St-Jeor (Handrechnung)', () => {
  // Mann: 10·107 + 6,25·185 − 5·45 + 5 = 1070 + 1156,25 − 225 + 5 = 2006,25
  assert.equal(bmr(person()), 2006.25);
  // Frau: 10·65 + 6,25·168 − 5·30 − 161 = 650 + 1050 − 150 − 161 = 1389
  assert.equal(bmr({ weight_kg: 65, height_cm: 168, age: 30, sex: 'w' }), 1389);
  // divers: Mittel der Konstanten (+5 / −161) = −78
  assert.equal(bmr({ weight_kg: 65, height_cm: 168, age: 30, sex: 'd' }), 1472);
});

test('G2 Beispielprofil (Mann, wenig Bewegung, abnehmen, Typ 2): Grundumsatz ist die Untergrenze', () => {
  const t = computeTargets(person());
  // Gesamtumsatz 2006,25 × 1,3 = 2608,1; − 750 = 1858,1 < Grundumsatz 2006,25 → 2006,25, aufgerundet auf 10 → 2010
  assert.equal(t.kcal, 2010);
  assert.equal(t.rechnung.grenze, 'grundumsatz');
  // KH 40 % (Diabetes): 2010 × 0,40 / 4 = 201 g
  assert.equal(t.carbs, 201);
  // BMI 107 / 1,85² = 31,3 > 30 → Referenzgewicht 25 × 1,85² = 85,56 kg; × 1,2 g (Abnehmen) = 102,7 → 103 g
  assert.equal(t.rechnung.referenzgewicht_kg, 85.6);
  assert.equal(t.protein, 103);
  // Fett Rest: (2010 − 4·201 − 4·103) / 9 = 794 / 9 = 88,2 → 88
  assert.equal(t.fat, 88);
  assert.equal(t.sugar_free_max, 25);
  assert.equal(t.fiber, 30);
  assert.equal(t.source, 'profil');
  // Grüner Bereich kcal ±5 %
  assert.equal(t.kcal_min, 1910);
  assert.equal(t.kcal_max, 2110);
});

test('G2 Frau 65 kg / 168 cm / 30 J / mittel / langsam / kein Diabetes', () => {
  const t = computeTargets(person({ weight_kg: 65, height_cm: 168, age: 30, sex: 'w', activity: 'mittel', goal: 'langsam', diabetes: 'kein' }));
  // 1389 × 1,5 = 2083,5; − 500 = 1583,5 → aufgerundet 1590 (über 1500 und Grundumsatz)
  assert.equal(t.kcal, 1590);
  assert.equal(t.rechnung.grenze, null);
  // KH 45 % ohne Diabetes: 1590 × 0,45 / 4 = 178,9 → 179
  assert.equal(t.carbs, 179);
  // BMI 23 → eigenes Gewicht: 65 × 1,2 = 78
  assert.equal(t.rechnung.referenzgewicht_kg, 65);
  assert.equal(t.protein, 78);
  // (1590 − 716 − 312) / 9 = 62,4 → 62
  assert.equal(t.fat, 62);
});

test('G2 nie unter 1500 kcal', () => {
  // Frau 50 kg / 155 cm / 70 J: Grundumsatz 957,75; × 1,3 = 1245,1; − 750 = 495 → 1500
  const t = computeTargets(person({ weight_kg: 50, height_cm: 155, age: 70, sex: 'w', goal: 'abnehmen', diabetes: 'kein' }));
  assert.equal(t.kcal, 1500);
  assert.equal(t.rechnung.grenze, '1500');
});

test('G2 Halten: kein Defizit, Eiweiß 1,0 g/kg', () => {
  const t = computeTargets(person({ goal: 'halten', weight_kg: 80, height_cm: 180, activity: 'viel' }));
  // 10·80 + 6,25·180 − 225 + 5 = 1705; × 1,7 = 2898,5 → 2900
  assert.equal(t.kcal, 2900);
  assert.equal(t.protein, 80);
});

test('G2 Kohlenhydrate mindestens 130 g', () => {
  assert.equal(carbTarget(1000, 0.40), 130);
  assert.equal(carbTarget(2010, 0.40), 201);
});

test('G2 Ohne Profil: neutrale Standardwerte 2000 kcal / 200 g KH / 90 g Eiweiß und Hinweis', () => {
  const t = computeTargets(null);
  assert.deepEqual([t.kcal, t.carbs, t.protein], [2000, 200, 90]);
  assert.equal(t.source, 'standard');
  assert.equal(t.fiber, 30);
  assert.match(t.hinweise.join(' '), /Profil einrichten/);
  assert.deepEqual(STANDARD_TARGETS.kcal, 2000);
});

test('G2/G5 Typ 1 mit Insulin: klarer Hinweis, dass die App keine Insulindosierung macht', () => {
  const t = computeTargets(person({ diabetes: 'typ1_insulin' }));
  assert.match(t.hinweise.join(' '), /keine Insulindosierung/);
  assert.equal(computeTargets(person()).hinweise.some(h => /Insulin/.test(h)), false);
});

test('P1 Mahlzeit-Anteile: Standard 25/35/30/10 %, einstellbar', () => {
  assert.deepEqual(DEFAULT_SHARES, { fruehstueck: 0.25, mittag: 0.35, abend: 0.30, snack: 0.10 });
  assert.deepEqual(computeTargets(null).shares, DEFAULT_SHARES);
  const eigene = { fruehstueck: 0.2, mittag: 0.4, abend: 0.3, snack: 0.1 };
  assert.deepEqual(computeTargets(person({ shares: eigene })).shares, eigene);
});

test('G2 Profil-Validierung: Pflichtfelder, Bereiche, Auswahlwerte', () => {
  assert.deepEqual(validateProfile(person()), []);
  const felder = (p) => validateProfile(p).map(e => e.field).sort();
  assert.deepEqual(felder({}), ['activity', 'age', 'diabetes', 'goal', 'height_cm', 'sex']);
  assert.deepEqual(felder(person({ height_cm: 90, weight_kg: 400, age: 12 })), ['age', 'height_cm']);
  assert.deepEqual(felder(person({ sex: 'x', activity: 'sehr', goal: 'zunehmen_x', diabetes: 'ja', diet: 'vegan' })), ['activity', 'diabetes', 'diet', 'goal', 'sex']);
  assert.deepEqual(felder(person({ sugar_budget: 60 })), ['sugar_budget']);
  assert.deepEqual(felder(person({ sugar_budget: 20 })), ['sugar_budget']);
  assert.deepEqual(felder(person({ dislikes: ['fisch', 'Böse Zutat!'] })), []);
  assert.deepEqual(felder(person({ dislikes: ['   '] })), ['dislikes']);
  // Vererbte Objekteigenschaften sind keine gültigen Auswahlwerte (sonst NaN-Ziele oder Absturz im Planer).
  assert.deepEqual(felder(person({ activity: 'constructor' })), ['activity']);
  assert.deepEqual(felder(person({ goal: '__proto__' })), ['goal']);
  assert.deepEqual(felder(person({ goal: 'toString' })), ['goal']);
  assert.deepEqual(felder(person({ dislikes: 'fisch' })), ['dislikes']);
  assert.deepEqual(felder(person({ shares: { fruehstueck: 0.5, mittag: 0.5, abend: 0.5, snack: 0.1 } })), ['shares']);
  assert.deepEqual(felder(person({ shares: { fruehstueck: 0.25, mittag: 0.35, abend: 0.3 } })), ['shares']);
  // optionale Felder dürfen fehlen
  const { diet, dislikes, sugar_budget, ...pflicht } = person();
  assert.deepEqual(validateProfile(pflicht), []);
  const t = computeTargets(pflicht);
  assert.equal(t.sugar_free_max, 25);
});

test('Kalorienvorschau und Serverziel stimmen für alle Zielarten und Untergrenzen überein', () => {
  const profiles = [
    person(),
    person({ sex: 'w', weight_kg: 50, height_cm: 155, age: 70, activity: 'wenig' }),
    person({ sex: 'w', weight_kg: 75, height_cm: 168, age: 30, activity: 'mittel' }),
    person({ sex: 'm', weight_kg: 82, height_cm: 180, age: 30, activity: 'viel' }),
    person({ sex: 'm', weight_kg: 82.01, height_cm: 180, age: 30, activity: 'viel' }),
    person({ sex: 'd', weight_kg: 75, height_cm: 168, age: 30, activity: 'viel' }),
  ];
  for (const p of profiles) {
    for (const [goal, deficit] of [['langsam', 500], ['abnehmen', 750], ['halten', 0], ['muskelaufbau', 0]]) {
      assert.equal(estimateKcal(p, deficit), computeTargets({ ...p, goal }).kcal);
    }
    const custom = { ...p, target_kcal: 1800 };
    const preview = estimateKcal(p, 750, 1800);
    assert.equal(preview !== null, validateProfile(custom).length === 0);
    assert.equal(computeTargets(custom).kcal, preview ?? computeTargets(p).kcal);
  }
  const exact = profiles[3];
  assert.equal(bmr(exact), 1800);
  assert.equal(estimateKcal(exact, 500, 1800), 1800);
  assert.equal(estimateKcal(profiles[4], 500, 1800), null);
});

test('Profil-API speichert Alltagsauswahl und zulässiges persönliches Ziel für die Tagesbilanz', async t => {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO weight_entries(user_id,date,weight_kg) VALUES (1,'2026-11-20',75)").run();
  const publicDir = fileURLToPath(new URL('../public', import.meta.url));
  const server = createServer(createHandler(db, publicDir));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
  });
  const request = async (path, profile) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/${path}`, profile && {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(profile),
    });
    return { status: response.status, body: await response.json() };
  };

  const p = person({ weight_kg: 75, height_cm: 168, age: 30, sex: 'w', activity: 'mittel', goal: 'langsam', diabetes: 'kein' });
  const conditions = ['wenig_kochzeit', 'oft_unterwegs', 'bestehender_eintrag'];
  const saved = await request('profile', { ...p, conditions, target_kcal: 1800 });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.goals.target_kcal, 1800);
  assert.deepEqual(saved.body.profile.conditions, conditions);
  assert.equal(saved.body.targets.rechnung.zielart, 'persoenlich');
  assert.equal(saved.body.targets.kcal, 1800);
  assert.deepEqual((await request('profile')).body, saved.body);

  const day = await request('diary?date=2026-11-20');
  assert.equal(day.status, 200);
  assert.equal(day.body.targets.kcal, 1800);
  assert.equal(day.body.remaining.kcal, 1800);
  for (const bad of [person({ target_kcal: 1800 }), { ...p, goal: 'halten', target_kcal: 1800 }, { ...p, target_kcal: 1700 }]) {
    const rejected = await request('profile', bad);
    assert.equal(rejected.status, 400);
    assert.deepEqual(rejected.body.errors.map(error => error.field), ['target_kcal']);
  }

  assert.equal((await request('profile', p)).body.targets.kcal, 1800);
  const cleared = await request('profile', { ...p, target_kcal: null, conditions: [] });
  assert.equal(cleared.body.profile.target_kcal, undefined);
  assert.deepEqual(cleared.body.profile.conditions, []);
  assert.equal(cleared.body.targets.kcal, computeTargets(p).kcal);
  assert.equal((await request('profile', { ...p, target_kcal: 1800 })).status, 200);
  const changed = await request('profile', { ...p, goal: 'halten' });
  assert.equal(changed.status, 200);
  assert.equal(changed.body.profile.target_kcal, undefined);
  assert.equal(changed.body.targets.kcal, computeTargets({ ...p, goal: 'halten' }).kcal);
});
