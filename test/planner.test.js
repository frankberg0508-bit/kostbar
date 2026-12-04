import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planWeek, alternatives, mulberry32, dayScore, weekCounts, DEFAULT_TARGETS } from '../src/planner.js';
import { SEED } from '../src/seed-data.js';

const ROLLEN = ['fruehstueck', 'mittag', 'abend', 'snack'];
// Seed-Rezepte mit IDs, wie sie aus der DB kämen
const seedRezepte = () => SEED.map((r, i) => ({ ...r, id: i + 1, estimated: r.nutrition_source === 'schaetzung' }));
const r = (id, role, kcal, carbs, protein, fat = 10) => ({ id, title: `R${id}`, role, kcal, carbs, protein, fat, estimated: false });

test('A2.1 Planer füllt 7 Tage × Frühstück, Mittag, Abend, Snack mit Rezepten der passenden Rolle', () => {
  const plan = planWeek({ recipes: seedRezepte(), rng: mulberry32(1) });
  assert.equal(plan.days.length, 7);
  for (const d of plan.days) {
    assert.deepEqual(Object.keys(d.items), ROLLEN);
    for (const role of ROLLEN) {
      assert.ok(d.items[role], `Slot ${role} leer`);
      assert.equal(d.items[role].role, role);
    }
    assert.ok(d.balance.ampel.gesamt);
  }
});

test('A2.2 Nie dasselbe Rezept an zwei aufeinanderfolgenden Tagen in derselben Rolle (1000 Startwerte)', () => {
  const recipes = seedRezepte();
  for (let seed = 0; seed < 1000; seed++) {
    const plan = planWeek({ recipes, rng: mulberry32(seed) });
    for (let d = 1; d < 7; d++) for (const role of ROLLEN) {
      const a = plan.days[d - 1].items[role], b = plan.days[d].items[role];
      assert.ok(!(a && b && a.id === b.id), `Seed ${seed}, Tag ${d}, ${role}: ${b?.title} doppelt`);
    }
  }
});

test('A2.2 gilt auch bei knappem Bestand: zwei Rezepte je Rolle wechseln sich ab', () => {
  const recipes = ROLLEN.flatMap((role, n) => [r(n * 2 + 1, role, 500, 45, 30), r(n * 2 + 2, role, 500, 45, 30)]);
  for (let seed = 0; seed < 200; seed++) {
    const plan = planWeek({ recipes, rng: mulberry32(seed) });
    for (let d = 1; d < 7; d++) for (const role of ROLLEN)
      assert.notEqual(plan.days[d].items[role].id, plan.days[d - 1].items[role].id);
  }
});

test('Gleicher Startwert ergibt gleichen Plan, andere Startwerte ergeben andere Pläne', () => {
  const recipes = seedRezepte();
  const ids = (p) => p.days.map(d => ROLLEN.map(role => d.items[role]?.id).join(',')).join('|');
  assert.equal(ids(planWeek({ recipes, rng: mulberry32(42) })), ids(planWeek({ recipes, rng: mulberry32(42) })));
  const verschieden = new Set(Array.from({ length: 20 }, (_, s) => ids(planWeek({ recipes, rng: mulberry32(s) }))));
  assert.ok(verschieden.size > 1);
});

test('A2.5 Planer nimmt aus mehreren Kandidaten den mit der kleinsten Abweichung', () => {
  // Zwei Frühstücke treffen das Ziel, eines (99) reißt KH weit nach oben
  const recipes = [
    r(1, 'fruehstueck', 450, 40, 30), r(2, 'fruehstueck', 450, 40, 30), r(99, 'fruehstueck', 1200, 280, 5),
    r(3, 'mittag', 650, 65, 35), r(4, 'mittag', 650, 65, 35),
    r(5, 'abend', 550, 42, 40), r(6, 'abend', 550, 42, 40),
    r(7, 'snack', 400, 38, 12), r(8, 'snack', 400, 38, 12),
  ];
  for (let seed = 0; seed < 100; seed++) {
    const plan = planWeek({ recipes, rng: mulberry32(seed) });
    for (const d of plan.days) assert.notEqual(d.items.fruehstueck.id, 99, `Seed ${seed}`);
  }
});

test('A2.5 Suche über Kandidaten liegt im Mittel näher am Ziel als ein einzelner Zufallsgriff', () => {
  const recipes = seedRezepte();
  const mittel = (candidates) => {
    let sum = 0;
    for (let seed = 0; seed < 200; seed++)
      for (const d of planWeek({ recipes, rng: mulberry32(seed), candidates }).days) sum += dayScore(d.balance.totals, DEFAULT_TARGETS);
    return sum / 1400;
  };
  const suche = mittel(24), zufall = mittel(1);
  assert.ok(suche < zufall * 0.8, `Suche ${suche} vs. Zufall ${zufall}`);
});

test('A2.5 Gewichtung: KH-Abweichung wiegt schwerer als Eiweiß, Eiweiß schwerer als kcal (relativ zum Ziel)', () => {
  const t = DEFAULT_TARGETS;
  const basis = { kcal: 2050, carbs: t.carbs, protein: t.protein, fat: 75 };
  assert.equal(dayScore(basis, t), 0);
  const kh = dayScore({ ...basis, carbs: t.carbs * 1.1 }, t);
  const ew = dayScore({ ...basis, protein: t.protein * 1.1 }, t);
  const kcal = dayScore({ ...basis, kcal: t.kcal_max * 1.1 }, t);
  assert.ok(kh > ew && ew > kcal, `${kh} > ${ew} > ${kcal}`);
  // innerhalb des kcal-Korridors gibt es keine Abweichung
  assert.equal(dayScore({ ...basis, kcal: t.kcal_min }, t), 0);
});

test('A2.6 Fehlende Rollen und unerreichbare Ziele werden je Tag benannt', () => {
  const recipes = [r(1, 'fruehstueck', 300, 30, 20), r(2, 'fruehstueck', 300, 30, 20), r(3, 'abend', 400, 40, 30), r(4, 'abend', 400, 40, 30)];
  const plan = planWeek({ recipes, rng: mulberry32(3) });
  for (const d of plan.days) {
    assert.equal(d.items.mittag, null);
    assert.equal(d.items.snack, null);
    assert.ok(d.issues.some(i => /Mittag/.test(i)), d.issues.join(' / '));
    assert.ok(d.issues.some(i => /Zwischendurch/.test(i)), d.issues.join(' / '));
    assert.equal(d.balance.ampel.gesamt, 'rot');
    assert.ok(d.issues.some(i => /nicht erreichbar/.test(i)), d.issues.join(' / '));
  }
});

test('A2.6 Nur ein Rezept in einer Rolle: Slot bleibt jeden zweiten Tag leer statt zu wiederholen, mit Grund', () => {
  const recipes = [r(1, 'fruehstueck', 450, 40, 30), r(2, 'fruehstueck', 450, 40, 30), r(3, 'abend', 550, 42, 40)];
  const plan = planWeek({ recipes, rng: mulberry32(5) });
  for (let d = 1; d < 7; d++) {
    const a = plan.days[d - 1].items.abend, b = plan.days[d].items.abend;
    assert.ok(!(a && b), `Tag ${d}: Abend doppelt`);
  }
  const leer = plan.days.filter(d => !d.items.abend);
  assert.ok(leer.length >= 3);
  for (const d of leer) assert.ok(d.issues.some(i => /Abend/.test(i) && /Vortag/.test(i)), d.issues.join(' / '));
});

test('A2.6 Ein Tag im grünen Bereich hat keine Ziel-Hinweise', () => {
  const recipes = [
    r(1, 'fruehstueck', 450, 40, 30), r(2, 'fruehstueck', 450, 40, 30),
    r(3, 'mittag', 650, 65, 35), r(4, 'mittag', 650, 65, 35),
    r(5, 'abend', 550, 42, 40), r(6, 'abend', 550, 42, 40),
    r(7, 'snack', 400, 38, 12), r(8, 'snack', 400, 38, 12),
  ];
  const plan = planWeek({ recipes, rng: mulberry32(1) });
  for (const d of plan.days) { assert.equal(d.balance.ampel.gesamt, 'gruen'); assert.deepEqual(d.issues, []); }
});

test('A2.7 Mittag kann ein fester Freitext-Eintrag mit Schätzwerten sein', () => {
  const fest = { title: 'Mittagstisch: Gulasch mit Nudeln', kcal: 720, carbs: 70, protein: 38, fat: 30 };
  const plan = planWeek({ recipes: seedRezepte(), rng: mulberry32(7), fixed: { 2: fest } });
  const m = plan.days[2].items.mittag;
  assert.equal(m.fixed, true);
  assert.equal(m.estimated, true);
  assert.equal(m.title, fest.title);
  assert.equal(m.id, undefined);
  assert.equal(plan.days[2].balance.totals.estimated, true);
  const sum = ROLLEN.reduce((s, role) => s + (plan.days[2].items[role]?.kcal ?? 0), 0);
  assert.equal(plan.days[2].balance.totals.kcal, sum);
  // die anderen Tage bekommen weiter Rezepte
  assert.ok(plan.days[1].items.mittag.id);
});

test('A2.4 Alternativen: passende Rolle, ohne Rezepte der Nachbartage und ohne das aktuelle, bestes zuerst', () => {
  const recipes = seedRezepte();
  const plan = planWeek({ recipes, rng: mulberry32(11) });
  const day = 3, role = 'abend';
  const alt = alternatives({ recipes, days: plan.days, day, role });
  const verboten = [plan.days[2].items.abend.id, plan.days[3].items.abend.id, plan.days[4].items.abend.id];
  assert.ok(alt.length > 0);
  for (const a of alt) {
    assert.equal(a.recipe.role, role);
    assert.ok(!verboten.includes(a.recipe.id), a.recipe.title);
    assert.ok(a.balance.ampel.gesamt);
  }
  // R2 (Fassung 2): Rezepte, die schon 2× in der Woche stehen (ohne diesen Slot), fallen ebenfalls weg.
  const n = weekCounts(plan.days, { day, role });
  const erwartet = recipes.filter(x => x.role === 'abend' && !verboten.includes(x.id) && (n.get(x.id) ?? 0) < 2);
  assert.equal(alt.length, erwartet.length);
  for (let i = 1; i < alt.length; i++) assert.ok(alt[i - 1].score <= alt[i].score);
});

test('mulberry32 ist deterministisch und liefert Werte in [0, 1)', () => {
  const a = mulberry32(123), b = mulberry32(123);
  for (let i = 0; i < 1000; i++) { const x = a(); assert.equal(x, b()); assert.ok(x >= 0 && x < 1); }
});
