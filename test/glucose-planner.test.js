// Blutzucker → Planer und Portion (SPEC-Fassung 2, P5): Gericht-Gewichte und Mahlzeit-KH-Budgets wirken beim nächsten Vorschlag.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planWeek, planItem, alternatives, mulberry32, glucoseTargets } from '../src/planner.js';
import { carbSide, trimSide, scaleIngredients } from '../src/portion.js';
import { learn, effects, DEFAULT_SETTINGS, GERICHT_HINT } from '../src/glucose.js';
import { DEFAULT_TARGETS } from '../src/targets.js';

const ROLLEN = ['fruehstueck', 'mittag', 'abend', 'snack'];
const SEEDS = 300;
let nextId = 1;
const hafer = (g) => ({ label: 'Hafer', name: 'Haferflocken', key: 'haferflocken_kernig', carbs: g, carbs100: 59 });
const R = (role, kcal, carbs, protein, o = {}) =>
  ({ id: nextId++, title: o.title ?? `${role}-${nextId}`, role, kcal, carbs, protein, fat: Math.round((kcal - 4 * carbs - 4 * protein) / 9),
    sugar_free: 0, tags: ['vegetarisch'], category: '', ingredients: [], estimated: false, side: o.side ?? null });
const rezepte = [
  R('fruehstueck', 450, 45, 30, { side: hafer(30) }), R('fruehstueck', 420, 40, 32, { side: hafer(25) }), R('fruehstueck', 500, 50, 28, { side: hafer(35) }),
  R('fruehstueck', 380, 35, 30, { side: hafer(20) }), R('fruehstueck', 470, 48, 25, { side: hafer(30) }), R('fruehstueck', 400, 30, 35, { side: hafer(25) }),
  R('mittag', 650, 70, 40, { title: 'Nudelpfanne' }), R('mittag', 600, 60, 45), R('mittag', 700, 75, 38), R('mittag', 620, 65, 42), R('mittag', 680, 72, 36), R('mittag', 640, 60, 44),
  R('abend', 550, 45, 40), R('abend', 580, 50, 42), R('abend', 520, 40, 38), R('abend', 600, 55, 35), R('abend', 560, 48, 41), R('abend', 540, 42, 44),
  R('snack', 200, 10, 10), R('snack', 180, 8, 12), R('snack', 220, 15, 8), R('snack', 160, 5, 14), R('snack', 210, 12, 9),
];
const nudel = rezepte.find(r => r.title === 'Nudelpfanne');
const plane = (seed, glucose) => planWeek({ recipes: rezepte, rng: mulberry32(seed), prefs: glucose ? { glucose } : {} });
const zaehle = (glucose, id) => { let n = 0; for (let s = 0; s < SEEDS; s++) for (const d of plane(s, glucose).days) if (d.items.mittag?.id === id) n++; return n; };
const W = (t, mg, occasion, recipe_id) => ({ measured_at: t, mg_dl: mg, occasion, recipe_id, source: 'plan' });
const BUDGETS = { base: { fruehstueck: 50, mittag: 70, abend: 60, snack: 20 }, dayCarbs: 200 };
const info = new Map(rezepte.map(r => [r.id, { title: r.title, side: r.side }]));
const lerne = (readings) => learn({ readings, adjustments: [], profile: { diabetes: 'typ2' }, settings: DEFAULT_SETTINGS, recipes: info, budgets: BUDGETS, now: '2026-11-20T10:00:00' })
  .adjustments.map((a, i) => ({ id: i + 1, revoked_at: null, ...a }));

test('Nach 3 hohen Werten erscheint das Gericht über viele Seeds deutlich seltener', () => {
  const adj = lerne([W('2026-11-16T13:30', 195, 'nach_mittag', nudel.id), W('2026-11-17T13:30', 205, 'nach_mittag', nudel.id),
    W('2026-11-18T13:30', 190, 'nach_mittag', nudel.id)]);
  const e = effects(adj, '2026-11-20T10:00:00');
  assert.equal(e.recipes.get(nudel.id).level, 'seltener');
  const vorher = zaehle(null, nudel.id), nachher = zaehle(e, nudel.id);
  assert.ok(vorher > 300, `vorher ${vorher}`);
  assert.ok(nachher < vorher * 0.6, `vorher ${vorher}, nachher ${nachher}`);
  assert.ok(nachher > 0, 'seltener heißt nicht nie');
  // Hinweis am Plan-Element
  const it = plane(1, e).days.flatMap(d => [d.items.mittag]).find(x => x?.id === nudel.id) ?? planItem(nudel, DEFAULT_TARGETS, null, { glucose: e });
  assert.ok(it.glucose_hint.startsWith(GERICHT_HINT), it.glucose_hint);
});

test('Pausiertes Gericht kommt nicht in Plan und Alternativen', () => {
  const e = { recipes: new Map([[nudel.id, { level: 'pause', weight: 0, hint: 'pausiert' }]]), cuts: {} };
  for (let s = 0; s < 100; s++) for (const d of plane(s, e).days) assert.notEqual(d.items.mittag?.id, nudel.id);
  const p = plane(7, e);
  const alts = alternatives({ recipes: rezepte, days: p.days, day: 3, role: 'mittag', prefs: { glucose: e } });
  assert.ok(alts.length > 0);
  assert.ok(!alts.some(a => a.recipe.id === nudel.id));
});

test('Budget-Änderung senkt die KH der betroffenen Mahlzeit (über die Beilage), andere Mahlzeiten bleiben', () => {
  const e = { recipes: new Map(), cuts: { fruehstueck: 10 } };
  let sumOhne = 0, sumMit = 0, n = 0;
  for (let s = 0; s < SEEDS; s++) {
    const a = plane(s), b = plane(s, e);
    for (const d of a.days) sumOhne += d.items.fruehstueck.carbs;
    for (const d of b.days) {
      const it = d.items.fruehstueck;
      sumMit += it.carbs; n++;
      assert.equal(it.carb_trim, 10, 'genau das Budget-Minus, die Beilage reicht');
      assert.ok(Math.abs(it.carbs - (it.base.carbs * it.factor - 10)) < 0.2, `KH ${it.carbs}`);
      assert.match(it.glucose_hint, /weniger Hafer/);
      for (const r of ['mittag', 'abend', 'snack']) assert.equal(d.items[r]?.carb_trim ?? 0, 0);
    }
  }
  assert.ok(sumOhne / n - sumMit / n >= 7, `Frühstück im Mittel ${Math.round(sumOhne / n)} → ${Math.round(sumMit / n)} g KH`);
});

test('Kürzung höchstens die Hälfte der Beilage; ohne Beilage wird die Portion kleiner (nie unter 0,75)', () => {
  const r = R('fruehstueck', 450, 45, 30, { side: hafer(8) });
  const it = planItem(r, DEFAULT_TARGETS, null, { glucose: { recipes: new Map(), cuts: { fruehstueck: 10 } } });
  const f0 = planItem(r, DEFAULT_TARGETS).factor;
  assert.ok(it.carb_trim <= 8 * f0 / 2 + 1e-9, `trim ${it.carb_trim}`);
  assert.ok(it.factor < f0, 'den Rest macht eine kleinere Portion');
  const ohne = R('fruehstueck', 450, 45, 30);
  const a = planItem(ohne, DEFAULT_TARGETS), b = planItem(ohne, DEFAULT_TARGETS, null, { glucose: { recipes: new Map(), cuts: { fruehstueck: 10 } } });
  assert.equal(b.carb_trim ?? 0, 0);
  assert.ok(b.factor < a.factor && b.factor >= 0.75);
  assert.ok(b.carbs < a.carbs);
});

test('Gericht „kleiner": ein Drittel der Beilage weniger', () => {
  const r = R('abend', 560, 50, 40, { side: { label: 'Reis', name: 'Vollkornreis', key: 'vollkornreis', carbs: 30, carbs100: 73 } });
  const it = planItem(r, DEFAULT_TARGETS, null, { glucose: { recipes: new Map([[r.id, { level: 'kleiner', weight: 0.3, hint: GERICHT_HINT }]]), cuts: {} } });
  assert.ok(Math.abs(it.carb_trim - 10 * it.factor) < 0.6, `trim ${it.carb_trim} bei Faktor ${it.factor}`);
  assert.match(it.glucose_hint, /weniger Reis/);
});

test('Nicht rückwirkend: gespeicherter Faktor und gespeicherte Kürzung gelten, neue Wirkungen nicht', () => {
  const r = rezepte[0];
  const e = { recipes: new Map([[r.id, { level: 'kleiner', weight: 0.3, hint: GERICHT_HINT }]]), cuts: { fruehstueck: 10 } };
  const alt = planItem(r, DEFAULT_TARGETS, 1.1, { trim: 0, glucose: e });
  assert.equal(alt.carbs, Math.ceil(45 * 1.1 * 10 - 1e-6) / 10);
  assert.equal(alt.carb_trim ?? 0, 0);
  const gespeichert = planItem(r, DEFAULT_TARGETS, 1.1, { trim: 5 });
  assert.equal(gespeichert.carb_trim, 5);
});

test('Gespeicherte Kürzung wird auf die Portion begrenzt (keine negativen Nährwerte)', () => {
  const r = R('fruehstueck', 420, 20, 30); // 20 g KH je Portion, keine Beilage
  const it = planItem(r, DEFAULT_TARGETS, 1, { trim: 100 });
  assert.equal(it.carb_trim, 20);
  assert.equal(it.carbs, 0);
  assert.ok(it.kcal >= 0, `kcal ${it.kcal}`);
  const mitBeilage = R('fruehstueck', 450, 45, 30, { side: hafer(10) });
  const b = planItem(mitBeilage, DEFAULT_TARGETS, 1, { trim: 100 });
  assert.ok(b.carb_trim <= 10, `trim ${b.carb_trim}`);
  assert.ok(b.carbs >= 0, `KH ${b.carbs}`);
});

test('Zielverschiebung: KH −Summe der Kürzungen (nie unter 130 g), Eiweiß + gleich viel', () => {
  const t = glucoseTargets(DEFAULT_TARGETS, { fruehstueck: 10, abend: 5 });
  assert.equal(t.carbs, DEFAULT_TARGETS.carbs - 15);
  assert.equal(t.protein, DEFAULT_TARGETS.protein + 15);
  assert.equal(t.kcal, DEFAULT_TARGETS.kcal);
  assert.equal(glucoseTargets({ ...DEFAULT_TARGETS, carbs: 135 }, { mittag: 20 }).carbs, 130);
  assert.equal(glucoseTargets(DEFAULT_TARGETS, {}), DEFAULT_TARGETS);
});

test('Beilage erkennen: Schlüssel oder Name; Kürzung der Zutat in Alltagsmaß', () => {
  const inf = new Map([['haferflocken_kernig', { carbs: 59, piece_weight_g: null }], ['magerquark', { carbs: 4, piece_weight_g: null }],
    ['kartoffeln', { carbs: 15, piece_weight_g: 100 }]]);
  const s = carbSide([{ name: 'Magerquark', amount: 250, unit: 'g', ingredient_key: 'magerquark' },
    { name: 'Haferflocken (kernig)', amount: 50, unit: 'g', ingredient_key: 'haferflocken_kernig' }], 1, inf);
  assert.equal(s.label, 'Hafer');
  assert.equal(s.carbs, 29.5);
  const k = carbSide([{ name: 'Kartoffeln', amount: 6, unit: 'Stück', ingredient_key: 'kartoffeln' }], 2, inf);
  assert.deepEqual([k.label, k.carbs], ['Kartoffeln', 45]);
  const ohneKey = carbSide([{ name: 'Haferflocken', amount: 50, unit: 'g' }], 1, new Map());
  assert.equal(ohneKey.label, 'Hafer');
  assert.equal(carbSide([{ name: 'Magerquark', amount: 250, unit: 'g', ingredient_key: 'magerquark' }], 1, inf), null);
  // 10 g KH je Portion weniger bei 2 Portionen: 20 g KH = 34 g Hafer → 100 g − 34 g ≈ 65 g
  const zut = scaleIngredients([{ name: 'Haferflocken (kernig)', amount: 100, unit: 'g', ingredient_key: 'haferflocken_kernig' }], 1, { info: inf, servings: 2 }).ingredients;
  const t = trimSide(zut, 2, carbSide(zut, 2, inf), 10);
  assert.equal(t.ingredients[0].amount, 65);
  assert.deepEqual(t.trimmed, { name: 'Haferflocken (kernig)', from: 100, to: 65, unit: 'g' });
  // Stück: halbe Stück
  const kz = [{ name: 'Kartoffeln', amount: 6, unit: 'Stück', ingredient_key: 'kartoffeln' }];
  const kt = trimSide(kz, 2, carbSide(kz, 2, inf), 7.5);
  assert.equal(kt.ingredients[0].amount, 5);
});
