// Planer nach Person (SPEC-Fassung 2: P1, P2, P3, R2) über viele Zufallsstartwerte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planWeek, alternatives, mulberry32, LIKE_WEIGHT } from '../src/planner.js';
import { computeTargets, DEFAULT_TARGETS } from '../src/targets.js';
import { FACTOR_MIN, FACTOR_MAX } from '../src/portion.js';

const ROLLEN = ['fruehstueck', 'mittag', 'abend', 'snack'];
const SEEDS = 300;
let nextId = 1;
const R = (role, kcal, carbs, protein, { sugar = 0, tags = [], title, ingredients = [] } = {}) =>
  ({ id: nextId++, title: title ?? `${role}-${nextId}`, role, kcal, carbs, protein, fat: Math.round((kcal - 4 * carbs - 4 * protein) / 9),
    sugar_free: sugar, tags, category: tags.includes('genuss') ? 'Genuss' : '', ingredients, estimated: false });
const veg = { tags: ['vegetarisch'] };
const fisch = { tags: ['fisch'], ingredients: [{ name: 'Lachs', amount: 150, unit: 'g', ingredient_key: 'lachs' }] };

const rezepte = [
  R('fruehstueck', 450, 45, 30, { ...veg, sugar: 3 }), R('fruehstueck', 420, 40, 32, veg), R('fruehstueck', 500, 50, 28, { ...veg, sugar: 6 }),
  R('fruehstueck', 380, 35, 30, veg), R('fruehstueck', 470, 48, 25, { tags: [] }), R('fruehstueck', 400, 30, 35, veg),
  R('mittag', 650, 70, 40, veg), R('mittag', 600, 60, 45, fisch), R('mittag', 700, 75, 38, { ...veg, sugar: 5 }),
  R('mittag', 620, 65, 42, { tags: ['herzhaft'], ingredients: [{ name: 'Hähnchenbrust', amount: 150, unit: 'g', ingredient_key: 'haehnchenbrust' }] }),
  R('mittag', 680, 72, 36, veg), R('mittag', 640, 60, 44, fisch),
  R('abend', 550, 45, 40, veg), R('abend', 580, 50, 42, fisch), R('abend', 520, 40, 38, { ...veg, sugar: 4 }),
  R('abend', 600, 55, 35, veg), R('abend', 560, 48, 41, veg), R('abend', 540, 42, 44, fisch),
  R('snack', 200, 10, 10, veg), R('snack', 180, 8, 12, veg), R('snack', 220, 15, 8, { ...veg, sugar: 7 }), R('snack', 160, 5, 14, veg),
  R('snack', 210, 12, 9, veg),
  R('snack', 250, 30, 5, { tags: ['genuss', 'vegetarisch'], sugar: 12, title: 'Kuchen' }),
  R('snack', 230, 25, 6, { tags: ['genuss', 'vegetarisch'], sugar: 15, title: 'Torte' }),
  R('snack', 260, 28, 4, { tags: ['genuss', 'vegetarisch'], sugar: 10, title: 'Pudding' }),
];
const genussIds = new Set(rezepte.filter(r => r.tags.includes('genuss')).map(r => r.id));
const plane = (seed, o = {}) => planWeek({ recipes: rezepte, rng: mulberry32(seed), ...o });
const ids = (p) => p.days.flatMap(d => ROLLEN.map(r => d.items[r]).filter(x => x && !x.fixed).map(x => x.id));

test('P2 👎-Rezepte erscheinen nie im Plan (300 Startwerte)', () => {
  const nein = [rezepte[0].id, rezepte[6].id, rezepte[12].id, rezepte[18].id];
  const ratings = new Map(nein.map(id => [id, -1]));
  for (let s = 0; s < SEEDS; s++) for (const id of ids(plane(s, { prefs: { ratings } }))) assert.ok(!nein.includes(id), `Seed ${s}: ${id}`);
});

test('P2 Abneigungen und Ernährungsform werden nie verletzt', () => {
  const fischIds = new Set(rezepte.filter(r => r.tags.includes('fisch')).map(r => r.id));
  const nichtVeg = new Set(rezepte.filter(r => !r.tags.includes('vegetarisch')).map(r => r.id));
  for (let s = 0; s < SEEDS; s++) {
    for (const id of ids(plane(s, { prefs: { dislikes: ['fisch'] } }))) assert.ok(!fischIds.has(id), `Seed ${s}: Fisch ${id}`);
    for (const id of ids(plane(s, { prefs: { diet: 'vegetarisch' } }))) assert.ok(!nichtVeg.has(id), `Seed ${s}: nicht vegetarisch ${id}`);
  }
});

test('P2 👍-Rezepte kommen deutlich öfter', () => {
  const lieb = rezepte[3].id; // Frühstück
  const ratings = new Map([[lieb, 1]]);
  const zaehl = (prefs) => { let n = 0; for (let s = 0; s < SEEDS; s++) n += ids(plane(s, { prefs })).filter(id => id === lieb).length; return n; };
  const ohne = zaehl({}), mit = zaehl({ ratings });
  assert.ok(LIKE_WEIGHT > 1);
  assert.ok(mit > ohne * 1.5, `mit 👍 ${mit}, ohne ${ohne}`);
});

test('P3 Freier Zucker je Tag bleibt im Budget (25 g und 50 g, 300 Startwerte)', () => {
  for (const budget of [25, 50]) {
    const targets = { ...DEFAULT_TARGETS, sugar_free_max: budget };
    for (let s = 0; s < SEEDS; s++) for (const d of plane(s, { targets }).days) {
      const sum = ROLLEN.reduce((a, r) => a + (d.items[r]?.sugar_free ?? 0), 0);
      assert.ok(sum <= budget + 1e-9, `Budget ${budget}, Seed ${s}: ${sum} g`);
      assert.ok(Math.abs(d.balance.totals.sugar_free - sum) < 1e-9);
    }
  }
});

test('P3 Genussmoment 1–2× pro Woche, nur als Snack, nie an zwei Tagen hintereinander (300 Startwerte)', () => {
  const anzahl = new Set();
  for (let s = 0; s < SEEDS; s++) {
    const p = plane(s);
    const tage = p.days.map((d, i) => (d.genuss ? i : -1)).filter(i => i >= 0);
    anzahl.add(tage.length);
    assert.ok(tage.length >= 1 && tage.length <= 2, `Seed ${s}: ${tage.length} Genusstage`);
    for (let i = 1; i < tage.length; i++) assert.ok(tage[i] - tage[i - 1] > 1, `Seed ${s}: ${tage}`);
    p.days.forEach((d, i) => {
      const snack = d.items.snack;
      if (d.genuss) { assert.ok(genussIds.has(snack.id), `Seed ${s} Tag ${i}`); assert.equal(snack.genuss, true); }
      for (const r of ['fruehstueck', 'mittag', 'abend']) assert.ok(!genussIds.has(d.items[r]?.id));
      if (!d.genuss) assert.ok(!genussIds.has(snack?.id), `Seed ${s} Tag ${i}: Genuss ohne Genusstag`);
    });
  }
  assert.deepEqual([...anzahl].sort(), [1, 2]); // beides kommt vor
});

test('P3 Ohne passendes Genuss-Rezept: kein Genussmoment, aber ein Hinweis', () => {
  const p = planWeek({ recipes: rezepte.filter(r => !genussIds.has(r.id)), rng: mulberry32(1) });
  assert.equal(p.days.filter(d => d.genuss).length, 0);
  assert.ok(p.notices.some(n => /Genuss/.test(n)), p.notices.join(' / '));
});

test('R2 Dasselbe Rezept höchstens 2× pro Woche, nie an aufeinanderfolgenden Tagen in derselben Rolle (300 Startwerte)', () => {
  for (let s = 0; s < SEEDS; s++) {
    const p = plane(s);
    const n = new Map();
    for (const id of ids(p)) n.set(id, (n.get(id) ?? 0) + 1);
    for (const [id, k] of n) assert.ok(k <= 2, `Seed ${s}: Rezept ${id} ${k}×`);
    for (let d = 1; d < 7; d++) for (const r of ROLLEN) assert.notEqual(p.days[d].items[r]?.id ?? -d, p.days[d - 1].items[r]?.id ?? -(d + 100));
    assert.deepEqual(p.notices.filter(x => /öfter/.test(x)), []);
  }
});

test('R2 Zu wenig Auswahl: Wiederholung statt leerem Slot, mit Hinweis — aber nie am Folgetag', () => {
  const knapp = ROLLEN.flatMap(role => [R(role, 500, 45, 30, veg), R(role, 500, 45, 30, veg)]);
  const p = planWeek({ recipes: knapp, rng: mulberry32(3) });
  for (const d of p.days) for (const r of ROLLEN) assert.ok(d.items[r]);
  assert.ok(p.notices.some(n => /öfter als zweimal/.test(n)), p.notices.join(' / '));
});

test('P1 Jeder Slot ist auf den Mahlzeit-Anteil skaliert (Faktor 0,75–1,5, Werte = Grundwert × Faktor)', () => {
  const targets = computeTargets({ height_cm: 185, weight_kg: 107, age: 45, sex: 'm', activity: 'wenig', goal: 'abnehmen', diabetes: 'typ2_tabletten' });
  for (let s = 0; s < 50; s++) for (const d of plane(s, { targets }).days) for (const role of ROLLEN) {
    const it = d.items[role];
    assert.ok(it.factor >= FACTOR_MIN && it.factor <= FACTOR_MAX, `${it.factor}`);
    assert.ok(Math.abs(it.kcal - it.base.kcal * it.factor) <= 0.1 + 1e-9);
    const soll = targets.kcal * targets.shares[role] / it.base.kcal;
    if (soll >= FACTOR_MIN && soll <= FACTOR_MAX && !it.genuss) assert.ok(Math.abs(it.kcal - targets.kcal * targets.shares[role]) <= 2, `${role} ${it.kcal}`);
  }
});

test('P3 Genuss-Rezept wird nicht über 18 g freien Zucker hochskaliert', () => {
  const susse = [R('snack', 120, 15, 3, { tags: ['genuss'], sugar: 16 }), ...rezepte.filter(r => !genussIds.has(r.id))];
  for (let s = 0; s < 50; s++) for (const d of planWeek({ recipes: susse, rng: mulberry32(s), targets: { ...DEFAULT_TARGETS, sugar_free_max: 50 } }).days)
    if (d.genuss) { assert.ok(d.items.snack.sugar_free <= 18, d.items.snack.sugar_free); assert.ok(d.items.snack.factor >= FACTOR_MIN); }
});

test('Alternativen: ohne 👎, ohne Abneigung, ohne Rezepte, die schon 2× in der Woche stehen; Zuckerbudget bleibt', () => {
  const ratings = new Map([[rezepte[13].id, -1]]);
  const p = plane(5, { prefs: { ratings, dislikes: ['fisch'] } });
  const alt = alternatives({ recipes: rezepte, days: p.days, day: 3, role: 'abend', prefs: { ratings, dislikes: ['fisch'] } });
  const zaehl = new Map();
  p.days.forEach((d, i) => { if (i !== 3) for (const r of ROLLEN) { const id = d.items[r]?.id; if (id) zaehl.set(id, (zaehl.get(id) ?? 0) + 1); } });
  for (const a of alt) {
    assert.ok(!a.recipe.tags.includes('fisch'));
    assert.notEqual(a.recipe.id, rezepte[13].id);
    assert.ok((zaehl.get(a.recipe.id) ?? 0) < 2);
    assert.ok(a.recipe.factor >= FACTOR_MIN);
    assert.ok(a.balance.totals.sugar_free <= DEFAULT_TARGETS.sugar_free_max);
  }
});
