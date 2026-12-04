// Blutzucker-Tagebuch (SPEC-Fassung 2, P4–P6): reine Logik mit synthetischen Messreihen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  toMgdl, toMmol, validateReading, assignMeal, suggestOccasion, learn, effects, safetyNotes, autoAdjust, median,
  DEFAULT_SETTINGS, GERICHT_HINT, RULES, validateSettings, addDaysIso, clampCuts, budgetBase,
} from '../src/glucose.js';

const TYP2 = { diabetes: 'typ2' };
const BASE = { fruehstueck: 50, mittag: 70, abend: 60, snack: 20 };
const BUDGETS = { base: BASE, dayCarbs: 200 };
const rezepte = new Map([
  [1, { title: 'Haferbrei mit Beeren', side: { label: 'Hafer' } }],
  [2, { title: 'Linsensalat', side: null }],
  [3, { title: 'Nudelpfanne', side: { label: 'Nudeln' } }],
  [4, { title: 'Quark mit Hafer', side: { label: 'Hafer' } }],
]);
let nid = 1;
const W = (measured_at, mg_dl, occasion = 'nach_fruehstueck', recipe_id = 1, source = 'plan') =>
  ({ id: nid++, measured_at, mg_dl, occasion, recipe_id, source });
// Tag n (1-basiert) im November 2026, Uhrzeit hh:mm
const tag = (n, hm = '09:30') => `2026-11-${String(n).padStart(2, '0')}T${hm}`;
const jetzt = (n, hm = '10:00') => `${tag(n, hm)}:00`;
const lerne = (readings, adjustments = [], o = {}) =>
  learn({ readings, adjustments, profile: TYP2, settings: DEFAULT_SETTINGS, recipes: rezepte, budgets: BUDGETS, now: o.now ?? jetzt(20), ...o });
// Wendet erzeugte Anpassungen an (wie die DB: id + created_at)
let aid = 1;
const uebernehme = (liste, neu) => { for (const a of neu) liste.push({ id: aid++, revoked_at: null, ...a }); return liste; };

test('Einheiten: mmol/l → mg/dl mit 18,016; mg/dl → mmol/l auf 0,1', () => {
  assert.equal(toMgdl(5.5, 'mmol/l'), 99);
  assert.equal(toMgdl(10, 'mmol/l'), 180);
  assert.equal(toMgdl(142, 'mg/dl'), 142);
  assert.equal(toMmol(180), 10);
  assert.equal(toMmol(99), 5.5);
});

test('Validierung: 20–600 mg/dl, 1,1–33,3 mmol/l, Komma erlaubt, Anlass und Zeitpunkt geprüft', () => {
  const ok = (b) => assert.deepEqual(validateReading(b), [], JSON.stringify(b));
  const feld = (b) => validateReading(b).map(e => e.field);
  ok({ value: 20, unit: 'mg/dl', occasion: 'nuechtern' });
  ok({ value: 600, unit: 'mg/dl', occasion: 'sonst', measured_at: '2026-11-18T07:05' });
  ok({ value: '6,5', unit: 'mmol/l', occasion: 'nach_mittag' });
  ok({ value: 1.1, unit: 'mmol/l', occasion: 'vor_mahlzeit' });
  ok({ value: 33.3, unit: 'mmol/l', occasion: 'nach_snack' });
  assert.deepEqual(feld({ value: 19, unit: 'mg/dl', occasion: 'nuechtern' }), ['value']);
  assert.deepEqual(feld({ value: 601, unit: 'mg/dl', occasion: 'nuechtern' }), ['value']);
  assert.deepEqual(feld({ value: 33.4, unit: 'mmol/l', occasion: 'nuechtern' }), ['value']);
  assert.deepEqual(feld({ value: 'viel', unit: 'mg/dl', occasion: 'nuechtern' }), ['value']);
  assert.deepEqual(feld({ value: 100, unit: 'mg', occasion: 'nuechtern' }), ['unit']);
  assert.deepEqual(feld({ value: 100, unit: 'mg/dl', occasion: 'mittags' }), ['occasion']);
  assert.deepEqual(feld({ value: 100, unit: 'mg/dl', occasion: 'sonst', measured_at: '2026-02-30T08:00' }), ['measured_at']);
  assert.deepEqual(feld({ value: 100, unit: 'mg/dl', occasion: 'sonst', note: 'x'.repeat(301) }), ['note']);
});

test('Einstellungen: Zielbereich prüfbar, Standard < 180 nach Mahlzeit, nüchtern 80–130', () => {
  assert.deepEqual(DEFAULT_SETTINGS, { post_meal_max: 180, fasting_min: 80, fasting_max: 130, unit: 'mg/dl' });
  assert.deepEqual(validateSettings({ post_meal_max: 160, fasting_min: 90, fasting_max: 120, unit: 'mmol/l' }), []);
  assert.deepEqual(validateSettings({ post_meal_max: 100, fasting_min: 100, fasting_max: 95, unit: 'x' }).map(e => e.field).sort(),
    ['fasting_max', 'post_meal_max', 'unit']);
});

test('P4 Zuordnung: „nach X" → geplante Mahlzeit dieses Slots, fester Eintrag, „statt"-Ersatz', () => {
  const plan = { plan_item_id: 7, recipe_id: 3, title: 'Nudelpfanne', fixed: false };
  assert.deepEqual(assignMeal('nach_mittag', plan), { role: 'mittag', plan_item_id: 7, recipe_id: 3, title: 'Nudelpfanne', source: 'plan' });
  assert.deepEqual(assignMeal('nach_mittag', { plan_item_id: 8, recipe_id: null, title: 'Kantine', fixed: true }),
    { role: 'mittag', plan_item_id: 8, recipe_id: null, title: 'Kantine', source: 'fest' });
  assert.deepEqual(assignMeal('nach_mittag', plan, { recipe_id: 4, title: 'Quark mit Hafer' }),
    { role: 'mittag', plan_item_id: 7, recipe_id: 4, title: 'Quark mit Hafer', source: 'statt' });
  assert.deepEqual(assignMeal('nach_abend', null), { role: 'abend', plan_item_id: null, recipe_id: null, title: null, source: null });
  for (const o of ['nuechtern', 'vor_mahlzeit', 'sonst'])
    assert.deepEqual(assignMeal(o, plan), { role: null, plan_item_id: null, recipe_id: null, title: null, source: null });
});

test('P4 Anlass vorausgewählt nach Uhrzeit und Plan', () => {
  const alle = ['fruehstueck', 'mittag', 'abend', 'snack'];
  assert.equal(suggestOccasion('06:45', alle), 'nuechtern');
  assert.equal(suggestOccasion('09:40', alle), 'nach_fruehstueck');
  assert.equal(suggestOccasion('11:50', alle), 'vor_mahlzeit');
  assert.equal(suggestOccasion('13:30', alle), 'nach_mittag');
  assert.equal(suggestOccasion('16:10', alle), 'nach_snack');
  assert.equal(suggestOccasion('16:10', ['fruehstueck', 'mittag', 'abend']), 'sonst');
  assert.equal(suggestOccasion('19:45', alle), 'nach_abend');
  assert.equal(suggestOccasion('02:00', alle), 'sonst');
});

test('Median', () => {
  assert.equal(median([190, 170, 200]), 190);
  assert.equal(median([100, 200, 150, 250]), 175);
});

test('P5 1–2 Werte ändern nichts (Gericht und Mahlzeit)', () => {
  assert.deepEqual(lerne([W(tag(10), 260)]).adjustments, []);
  assert.deepEqual(lerne([W(tag(10), 260), W(tag(11), 250)]).adjustments, []);
});

test('P5 Gericht: 3 Werte über Ziel → seltener mit Hinweis „bei dir eher hoch — mit kleinerer Beilage"', () => {
  const r = lerne([W(tag(10), 190, 'nach_mittag', 2), W(tag(12), 200, 'nach_mittag', 2), W(tag(14), 185, 'nach_mittag', 2)]);
  const g = r.adjustments.filter(a => a.level === 'gericht');
  assert.equal(g.length, 1);
  assert.equal(g[0].recipe_id, 2);
  assert.equal(g[0].kind, 'seltener');
  assert.equal(g[0].old_value, 1);
  assert.equal(g[0].new_value, RULES.rareWeight);
  assert.match(g[0].reason, /^Nach „Linsensalat" lag dein Wert dreimal über 180 — ich plane es seltener ein/);
  const e = effects(uebernehme([], g), jetzt(20));
  assert.equal(e.recipes.get(2).weight, RULES.rareWeight);
  assert.equal(e.recipes.get(2).hint, GERICHT_HINT);
  assert.equal(GERICHT_HINT, 'bei dir eher hoch — mit kleinerer Beilage');
});

test('P5 Gericht: Median > 220 → mit weniger KH-Beilage (wenn es eine gibt), sonst pausiert', () => {
  const mitBeilage = lerne([W(tag(10), 230, 'nach_abend', 3), W(tag(11), 240, 'nach_abend', 3), W(tag(12), 225, 'nach_abend', 3)]);
  const k = mitBeilage.adjustments.find(a => a.level === 'gericht');
  assert.equal(k.kind, 'kleiner');
  assert.match(k.reason, /weniger Nudeln/);
  const ohne = lerne([W(tag(10), 230, 'nach_abend', 2), W(tag(11), 240, 'nach_abend', 2), W(tag(12), 225, 'nach_abend', 2)]);
  const p = ohne.adjustments.find(a => a.level === 'gericht');
  assert.equal(p.kind, 'pause');
  assert.equal(p.new_value, 0);
  assert.equal(p.until, addDaysIso(jetzt(20), RULES.pauseDays));
  const e = effects(uebernehme([], [p]), jetzt(21));
  assert.equal(e.recipes.get(2).weight, 0);
  // nach vier Wochen ist die Pause vorbei: dann nur noch seltener
  assert.equal(effects(uebernehme([], [p]), addDaysIso(jetzt(20), RULES.pauseDays + 1)).recipes.get(2).weight, RULES.rareWeight);
});

test('P5 Gericht: gleiche Werte erzeugen keine zweite Anpassung; bessere neue Werte → wieder normal (schrittweise)', () => {
  const adj = [];
  const rs = [W(tag(1), 230, 'nach_abend', 3), W(tag(2), 240, 'nach_abend', 3), W(tag(3), 225, 'nach_abend', 3)];
  uebernehme(adj, lerne(rs, adj, { now: jetzt(3) }).adjustments);
  assert.equal(adj.length, 2); // Gericht „kleiner" + Mahlzeit Abend −5 g
  assert.deepEqual(lerne(rs, adj, { now: jetzt(4) }).adjustments, []);
  const gut = [...rs, W(tag(5), 150, 'nach_abend', 3), W(tag(6), 140, 'nach_abend', 3), W(tag(7), 145, 'nach_abend', 3)];
  const r1 = lerne(gut, adj, { now: jetzt(7) }).adjustments.filter(a => a.level === 'gericht');
  assert.equal(r1.length, 1);
  assert.equal(r1[0].kind, 'seltener', 'von „kleiner" zuerst zurück auf „seltener"');
  uebernehme(adj, r1);
  const besser = [...gut, W(tag(8), 150, 'nach_abend', 3), W(tag(9), 130, 'nach_abend', 3), W(tag(10), 160, 'nach_abend', 3)];
  const r2 = lerne(besser, adj, { now: jetzt(10) }).adjustments.filter(a => a.level === 'gericht');
  assert.equal(r2[0].kind, 'normal');
  assert.match(r2[0].reason, /wieder ganz normal/);
  uebernehme(adj, r2);
  assert.equal(effects(adj, jetzt(11)).recipes.has(3), false);
});

test('P5 Mahlzeit: Frühstück 3× über 180 → KH-Budget −5 g mit freundlichem Satz', () => {
  const rs = [W(tag(10), 190, 'nach_fruehstueck', 1), W(tag(12), 200, 'nach_fruehstueck', 4), W(tag(14), 195, 'nach_fruehstueck', 1)];
  const m = lerne(rs, [], { now: jetzt(14) }).adjustments.filter(a => a.level === 'mahlzeit');
  assert.equal(m.length, 1);
  assert.deepEqual([m[0].role, m[0].old_value, m[0].new_value], ['fruehstueck', 50, 45]);
  assert.equal(m[0].reason, 'Nach dem Frühstück lag dein Wert dreimal über 180 — ich plane morgens jetzt etwas weniger Hafer (−5 g Kohlenhydrate, dafür mehr Eiweiß und Gemüse).');
  assert.deepEqual(effects(uebernehme([], m), jetzt(15)).cuts, { fruehstueck: 5 });
});

test('P5 Mahlzeit: Werte älter als 14 Tage zählen nicht; fester Eintrag und „statt" zählen nicht', () => {
  const alt = [W(tag(1), 200), W(tag(2), 210), W(tag(3), 220)];
  assert.equal(lerne(alt, [], { now: jetzt(20) }).adjustments.filter(a => a.level === 'mahlzeit').length, 0);
  const fremd = [W(tag(18), 200, 'nach_mittag', null, 'fest'), W(tag(19), 210, 'nach_mittag', null, 'fest'), W(tag(19, '14:00'), 220, 'nach_mittag', null, 'statt')];
  assert.equal(lerne(fremd, [], { now: jetzt(20) }).adjustments.length, 0);
});

test('P5 Mahlzeit: Budget sinkt höchstens 5 g pro Woche (8 Wochen täglich hohe Werte)', () => {
  const adj = [], rs = [];
  const start = Date.UTC(2026, 0, 5);
  const iso = (d, hm) => new Date(start + d * 86400000).toISOString().slice(0, 10) + 'T' + hm;
  for (let d = 0; d < 56; d++) {
    rs.push(W(iso(d, '09:30'), 200 + (d % 3) * 10, 'nach_fruehstueck', 2));
    uebernehme(adj, lerne(rs, adj, { now: iso(d, '10:00') + ':00' }).adjustments.map(a => ({ ...a })));
    const cuts = adj.filter(a => a.level === 'mahlzeit').map(a => ({ t: Date.parse(a.created_at + 'Z'), cut: a.old_value - a.new_value }));
    for (const c of cuts) assert.ok(c.cut > 0 && c.cut <= RULES.step);
    // in jedem 7-Tage-Fenster höchstens ein Schritt
    for (const a of cuts) assert.ok(cuts.filter(b => b.t > a.t - 7 * 86400000 && b.t <= a.t).length <= 1, `Tag ${d}`);
  }
  const e = effects(adj, iso(56, '10:00') + ':00');
  assert.ok(e.cuts.fruehstueck >= 15 && e.cuts.fruehstueck <= 8 * RULES.step, `cut ${e.cuts.fruehstueck}`);
  assert.ok(BASE.fruehstueck - e.cuts.fruehstueck >= BASE.fruehstueck * RULES.mealFloor, 'nie unter die Hälfte des Frühstücksbudgets');
});

test('P5 Tagesminimum 130 g KH wird nie unterschritten', () => {
  const adj = [], rs = [];
  const budgets = { base: { fruehstueck: 35, mittag: 45, abend: 40, snack: 20 }, dayCarbs: 140 };
  const start = Date.UTC(2026, 2, 2);
  const iso = (d, hm) => new Date(start + d * 86400000).toISOString().slice(0, 10) + 'T' + hm;
  let hinweis = null;
  for (let d = 0; d < 70; d++) {
    for (const [o, hm] of [['nach_fruehstueck', '09:30'], ['nach_mittag', '13:30'], ['nach_abend', '19:30']]) rs.push(W(iso(d, hm), 230, o, 2));
    const r = lerne(rs, adj, { budgets, now: iso(d, '21:00') + ':00' });
    uebernehme(adj, r.adjustments.filter(a => a.level === 'mahlzeit'));
    hinweis ??= r.hinweise.find(h => /130 g/.test(h));
    const cuts = effects(adj, iso(d, '21:00') + ':00').cuts;
    const summe = Object.values(cuts).reduce((a, b) => a + b, 0);
    assert.ok(budgets.dayCarbs - summe >= 130, `Tag ${d}: ${budgets.dayCarbs - summe} g`);
  }
  assert.equal(Object.values(effects(adj, iso(70, '21:00') + ':00').cuts).reduce((a, b) => a + b, 0), 10);
  assert.ok(hinweis, 'Hinweis, warum nicht weiter gesenkt wird');
});

test('P5 Tagesminimum rechnet mit der Summe der gerundeten Mahlzeiten-Budgets (kein Gramm durch Rundung verloren)', () => {
  // Tagesziel 201 g → gerundete Mahlzeiten 50 + 70 + 60 + 20 = 200 g. Das Minimum liegt bei 130 g, also dürfen zusammen
  // höchstens 70 g gekürzt werden — nicht 71, wie es das ungerundete Tagesziel erlauben würde.
  const budgets = { base: { fruehstueck: 50, mittag: 70, abend: 60, snack: 20 }, dayCarbs: 201 };
  const start = Date.UTC(2026, 4, 4);
  const iso = (d, hm) => new Date(start + d * 86400000).toISOString().slice(0, 10) + 'T' + hm;
  const adj = [], rs = [];
  for (let d = 0; d < 70; d++) {
    for (const [o, hm] of [['nach_fruehstueck', '09:30'], ['nach_mittag', '13:30'], ['nach_abend', '19:30'], ['nach_snack', '16:30']])
      rs.push(W(iso(d, hm), 230, o, 2));
    uebernehme(adj, lerne(rs, adj, { budgets, now: iso(d, '21:00') + ':00' }).adjustments.filter(a => a.level === 'mahlzeit'));
  }
  const summe = Object.values(effects(adj, iso(70, '21:00') + ':00').cuts).reduce((a, b) => a + b, 0);
  assert.ok(summe <= 70, `Kürzungen ${summe} g`);
  const baseSumme = Object.values(budgets.base).reduce((a, b) => a + b, 0);
  assert.ok(baseSumme - summe >= RULES.minDayCarbs, `${baseSumme - summe} g`);
});

test('P5 Kürzungen werden auf das Zulässige begrenzt (Profiländerung, alte Anpassungen)', () => {
  const base = { fruehstueck: 50, mittag: 70, abend: 60, snack: 20 };
  assert.deepEqual(clampCuts({ fruehstueck: -5, mittag: 3 }, base), { mittag: 3 });
  assert.deepEqual(clampCuts({ fruehstueck: 100, mittag: 100, abend: 100, snack: 100 }, base),
    { fruehstueck: 25, mittag: 5, abend: 30, snack: 10 }, 'je Mahlzeit höchstens die Hälfte, zusammen höchstens 70 g');
  const viel = clampCuts({ fruehstueck: 25, mittag: 35, abend: 30, snack: 10 }, base);
  assert.equal(Object.values(viel).reduce((a, b) => a + b, 0), 70, 'zusammen höchstens bis zum Tagesminimum');
  // Kleineres Profil: 164 g → 41 + 57 + 49 + 16 = 163 g; alte 70 g Kürzung sind dann nicht mehr zulässig (nur 33 g).
  assert.equal(Object.values(clampCuts({ fruehstueck: 25, mittag: 35, abend: 10 }, budgetBase({ carbs: 164, shares: { fruehstueck: .25, mittag: .35, abend: .3, snack: .1 } })))
    .reduce((a, b) => a + b, 0), 33);
});

test('P5 Rücknahme einer älteren Kürzung bei noch gültiger Erhöhung verbiegt das Budget nicht', () => {
  const adj = [
    { id: 1, level: 'mahlzeit', role: 'fruehstueck', kind: 'budget', old_value: 50, new_value: 45, created_at: '2026-11-01T10:00:00', until: null, revoked_at: '2026-11-10T10:00:00' },
    { id: 2, level: 'mahlzeit', role: 'fruehstueck', kind: 'budget', old_value: 45, new_value: 50, created_at: '2026-11-08T10:00:00', until: null, revoked_at: null },
  ];
  assert.deepEqual(effects(adj, jetzt(11), TYP2, BASE).cuts, {}, 'unterm Strich keine Kürzung');
  const rs = [W(tag(20), 200), W(tag(21), 210), W(tag(22), 205)];
  const neu = lerne(rs, adj, { now: jetzt(22) }).adjustments.filter(a => a.level === 'mahlzeit');
  assert.equal(neu.length, 1);
  assert.deepEqual([neu[0].old_value, neu[0].new_value], [50, 45], 'baut auf dem Ausgangsbudget auf, nicht auf 55 g');
  assert.deepEqual(effects(uebernehme([...adj], neu), jetzt(23), TYP2, BASE).cuts, { fruehstueck: 5 });
});

test('P5 Pause bleibt vier Wochen; „kleiner" → „pause" nennt den richtigen Grund', () => {
  const pause = { id: 1, level: 'gericht', recipe_id: 2, kind: 'pause', old_value: 0.3, new_value: 0,
    created_at: jetzt(10), until: addDaysIso(jetzt(10), RULES.pauseDays), revoked_at: null };
  const gute = [W(tag(12), 150, 'nach_abend', 2), W(tag(13), 140, 'nach_abend', 2), W(tag(14), 145, 'nach_abend', 2)];
  assert.deepEqual(lerne(gute, [pause], { now: jetzt(14) }).adjustments.filter(a => a.level === 'gericht'), [],
    'gute Werte heben eine laufende Pause nicht vorzeitig auf');
  const hohe = [W(tag(12), 240, 'nach_abend', 2), W(tag(13), 245, 'nach_abend', 2), W(tag(14), 235, 'nach_abend', 2)];
  assert.deepEqual(lerne(hohe, [pause], { now: jetzt(14) }).adjustments.filter(a => a.level === 'gericht'), [],
    'auch hohe Werte ändern die Pause vor Ablauf nicht');
  // „kleiner" war gesetzt, die Beilage ist inzwischen aus dem Rezept verschwunden → Pause, mit Pausen-Begründung.
  const kleiner = { id: 2, level: 'gericht', recipe_id: 2, kind: 'kleiner', old_value: 1, new_value: 0.3,
    created_at: jetzt(10), until: null, revoked_at: null };
  const r = lerne(hohe, [kleiner], { now: jetzt(14) }).adjustments.filter(a => a.level === 'gericht');
  assert.equal(r.length, 1);
  assert.equal(r[0].kind, 'pause');
  assert.match(r[0].reason, /vier Wochen lang weg/);
  assert.doesNotMatch(r[0].reason, /wieder in normaler Größe/);
});

test('P5 Gute Werte → Budget steigt langsam wieder (+5 g/Woche), nie über den Ausgangswert', () => {
  const adj = [];
  const hoch = [W(tag(1), 200), W(tag(2), 210), W(tag(3), 205)];
  uebernehme(adj, lerne(hoch, adj, { now: jetzt(3) }).adjustments.filter(a => a.level === 'mahlzeit'));
  assert.deepEqual(effects(adj, jetzt(4)).cuts, { fruehstueck: 5 });
  const gut = [...hoch, W(tag(5), 140), W(tag(6), 135), W(tag(7), 150)];
  assert.equal(lerne(gut, adj, { now: jetzt(7) }).adjustments.filter(a => a.level === 'mahlzeit').length, 0, 'erst nach einer Woche');
  const r = lerne(gut, adj, { now: jetzt(10) }).adjustments.filter(a => a.level === 'mahlzeit');
  assert.deepEqual([r[0].old_value, r[0].new_value], [45, 50]);
  assert.match(r[0].reason, /wieder etwas mehr/);
  uebernehme(adj, r);
  assert.deepEqual(effects(adj, jetzt(11)).cuts, {});
  const nochBesser = [...gut, W(tag(12), 120), W(tag(13), 125), W(tag(14), 118)];
  assert.equal(lerne(nochBesser, adj, { now: jetzt(25) }).adjustments.filter(a => a.level === 'mahlzeit').length, 0, 'nie über den Ausgangswert');
});

test('P5 Rücknahme stellt wieder her und wird nicht aus denselben Werten neu gelernt', () => {
  const adj = [];
  const rs = [W(tag(10), 190, 'nach_mittag', 2), W(tag(12), 200, 'nach_mittag', 2), W(tag(14), 185, 'nach_mittag', 2)];
  uebernehme(adj, lerne(rs, adj, { now: jetzt(14) }).adjustments);
  assert.equal(adj.length, 2);
  assert.ok(effects(adj, jetzt(15)).recipes.has(2));
  assert.deepEqual(effects(adj, jetzt(15)).cuts, { mittag: 5 });
  for (const a of adj) a.revoked_at = jetzt(15);
  const e = effects(adj, jetzt(16));
  assert.equal(e.recipes.has(2), false);
  assert.deepEqual(e.cuts, {});
  assert.deepEqual(lerne(rs, adj, { now: jetzt(16) }).adjustments, [], 'dieselben Werte lernen nicht neu');
  const neu = [...rs, W(tag(17), 200, 'nach_mittag', 2), W(tag(18), 210, 'nach_mittag', 2), W(tag(19), 190, 'nach_mittag', 2)];
  assert.equal(lerne(neu, adj, { now: jetzt(23) }).adjustments.length, 2, 'drei neue hohe Werte nach der Rücknahme');
});

test('P6 Werte < 70 lernen nichts', () => {
  const hypo = [W(tag(10), 60, 'nach_mittag', 2), W(tag(11), 55, 'nach_mittag', 2), W(tag(12), 65, 'nach_mittag', 2)];
  assert.deepEqual(lerne(hypo).adjustments, []);
  const gemischt = [W(tag(10), 200, 'nach_mittag', 2), W(tag(11), 210, 'nach_mittag', 2), W(tag(12), 60, 'nach_mittag', 2)];
  assert.deepEqual(lerne(gemischt).adjustments, [], 'Hypo-Wert zählt nicht als dritter Wert');
});

test('P6 Typ 1/Insulin und ohne Diabetes: Tagebuch ja, automatische Anpassung aus (mit Erklärung)', () => {
  const rs = [W(tag(10), 250, 'nach_mittag', 2), W(tag(11), 260, 'nach_mittag', 2), W(tag(12), 240, 'nach_mittag', 2)];
  for (const profile of [{ diabetes: 'typ1_insulin' }, { diabetes: 'kein' }, null]) {
    const r = lerne(rs, [], { profile });
    assert.deepEqual(r.adjustments, []);
    assert.equal(r.auto.on, false);
    assert.ok(r.auto.reason.length > 20);
  }
  assert.match(autoAdjust({ diabetes: 'typ1_insulin' }).reason, /Insulin/);
  assert.equal(autoAdjust({ diabetes: 'typ2_tabletten' }).on, true);
  // bestehende Anpassungen wirken bei Typ 1 nicht
  const adj = uebernehme([], lerne(rs).adjustments);
  assert.ok(adj.length);
  assert.equal(effects(adj, jetzt(20), { diabetes: 'typ1_insulin' }).recipes.size, 0);
  assert.deepEqual(effects(adj, jetzt(20), { diabetes: 'typ1_insulin' }).cuts, {});
});

test('P6 Sicherheitshinweise: < 70 Unterzuckerung, > 300 bzw. wiederholt > 250 ärztlich abklären; keine Medikamentenempfehlung', () => {
  const [h] = safetyNotes({ mg_dl: 62, occasion: 'sonst' }, []);
  assert.equal(h.art, 'unterzucker');
  assert.match(h.text, /15–20 g schnelle Kohlenhydrate/);
  assert.match(h.text, /nach/);
  assert.match(h.text, /Ärztin oder (deinen )?Arzt/);
  const [s] = safetyNotes({ mg_dl: 320, occasion: 'nach_mittag' }, []);
  assert.equal(s.art, 'sehr_hoch');
  assert.match(s.text, /116117/); assert.match(s.text, /112/);
  assert.deepEqual(safetyNotes({ mg_dl: 260, occasion: 'nach_mittag' }, []), [], 'ein einzelner Wert > 250 reicht nicht');
  const [w] = safetyNotes({ mg_dl: 260, occasion: 'nach_mittag' }, [255]);
  assert.equal(w.art, 'wiederholt_hoch');
  assert.match(w.text, /116117/);
  assert.deepEqual(safetyNotes({ mg_dl: 150, occasion: 'nach_mittag' }, [300, 280]), []);
  const n = safetyNotes({ mg_dl: 140, occasion: 'nuechtern' }, [], DEFAULT_SETTINGS);
  assert.equal(n[0].art, 'nuechtern');
  for (const x of [h, s, w, n[0]]) assert.doesNotMatch(x.text, /dosis|dosier|einheiten insulin|tablette (erhöhen|nehmen)|spritz/i);
  for (const x of [h, s, w, n[0]]) assert.doesNotMatch(x.text, /schlecht gemacht|schuld|versagt|falsch gegessen/i);
});
