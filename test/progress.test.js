// Optionales Gewichtsmodul: Validierung, optionaler Eintrag, 7-Tage-Glättung und Trendänderung.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateWeightEntry, normalizeWeightEntries, upsertWeightEntry, removeWeightEntry,
  smoothWeights, trendChange, weightSummary,
  WEIGHT_MIN_KG, WEIGHT_MAX_KG, WEIGHT_NOTE_MAX,
} from '../src/progress.js';

const eintrag = (date, weight_kg, extra = {}) => ({ date, weight_kg, ...extra });
const felder = (fn) => {
  try { fn(); } catch (e) { return e.errors.map(x => x.field).sort(); }
  return [];
};

test('Gewicht: Pflichtfelder, Grenzen, optionaler Körperfettanteil und Notiz', () => {
  assert.deepEqual(validateWeightEntry({ date: '2026-11-20', weight_kg: 80.04, body_fat_pct: 21.06, note: '  Urlaub  ' }),
    { date: '2026-11-20', weight_kg: 80, body_fat_pct: 21.1, note: 'Urlaub' });
  assert.deepEqual(validateWeightEntry({ date: '2026-11-20', weight_kg: 80 }),
    { date: '2026-11-20', weight_kg: 80, body_fat_pct: null, note: null });
  assert.deepEqual(felder(() => validateWeightEntry({ date: '20.11.2026', weight_kg: WEIGHT_MIN_KG - 1, body_fat_pct: 2, note: 42 })),
    ['body_fat_pct', 'date', 'note', 'weight_kg']);
  assert.deepEqual(felder(() => validateWeightEntry({ date: '2026-11-20', weight_kg: WEIGHT_MAX_KG + 1 })), ['weight_kg']);
  assert.deepEqual(felder(() => validateWeightEntry({ date: '2026-11-20', weight_kg: 80, note: 'x'.repeat(WEIGHT_NOTE_MAX + 1) })), ['note']);
  assert.deepEqual(felder(() => validateWeightEntry({ date: '2026-11-21', weight_kg: 80 }, { today: '2026-11-20' })), ['date']);
  assert.throws(() => validateWeightEntry({ date: '2026-11-20', weight_kg: 80 }, { today: '20.11.2026' }), /today/);
});

test('Gewicht: doppelte Daten werden abgelehnt, Upsert ersetzt ohne die Eingabe zu verändern', () => {
  const alt = [eintrag('2026-11-18', 81), eintrag('2026-11-20', 80)];
  assert.deepEqual(normalizeWeightEntries(alt).map(e => e.date), ['2026-11-18', '2026-11-20']);
  assert.deepEqual(felder(() => normalizeWeightEntries([eintrag('2026-11-18', 81), eintrag('2026-11-18', 82)])), ['date']);

  const kopie = structuredClone(alt);
  const ersetzt = upsertWeightEntry(alt, eintrag('2026-11-20', 79.5));
  assert.deepEqual(alt, kopie);
  assert.deepEqual(ersetzt.map(e => [e.date, e.weight_kg]), [['2026-11-18', 81], ['2026-11-20', 79.5]]);
  const neu = upsertWeightEntry(alt, eintrag('2026-11-19', 80.5));
  assert.deepEqual(neu.map(e => e.date), ['2026-11-18', '2026-11-19', '2026-11-20']);
  assert.deepEqual(removeWeightEntry(alt, '2026-11-18').map(e => e.date), ['2026-11-20']);
  assert.deepEqual(felder(() => removeWeightEntry(alt, '18.11.2026')), ['date']);
});

test('Gewicht: 7-Tage-Glättung über Kalendertage, fehlende Tage zählen nicht als 0', () => {
  const eingabe = [
    eintrag('2026-11-09', 84), eintrag('2026-11-01', 80), eintrag('2026-11-08', 83),
    eintrag('2026-11-03', 82), eintrag('2026-11-02', 81),
  ];
  const kopie = structuredClone(eingabe);
  const punkte = smoothWeights(eingabe);
  assert.deepEqual(eingabe, kopie, 'Eingabe bleibt unverändert');
  assert.deepEqual(punkte.map(p => p.date), ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-08', '2026-11-09']);
  assert.deepEqual(punkte.map(p => p.trend_kg), [80, 80.5, 81, 82, 83]);
  assert.deepEqual(punkte.map(p => p.samples), [1, 2, 3, 3, 3]);
  // 11-09: 11-03, 11-08, 11-09; der 11-02 liegt außerhalb des 7-Tage-Fensters.
  assert.equal(punkte[4].trend_kg, 83);
  assert.equal(trendChange(punktMit(punkte, 1), 7), null);
  assert.equal(trendChange(punkte, 7), 2.5);
});

function punktMit(punkte, n) { return punkte.slice(0, n); }

test('Gewicht: Zusammenfassung mit letztem Wert, 7-Tage-Mittel und Änderung', () => {
  const punkte = [
    eintrag('2026-11-01', 80), eintrag('2026-11-02', 81), eintrag('2026-11-03', 82),
    eintrag('2026-11-08', 83), eintrag('2026-11-09', 84),
  ];
  const s = weightSummary(punkte);
  assert.equal(s.entries, 5);
  assert.deepEqual(s.latest, { date: '2026-11-09', weight_kg: 84 });
  assert.equal(s.average_7d, 83);
  assert.equal(s.trend_kg, 83);
  assert.equal(s.change_7d_kg, 2.5);
  assert.equal(s.first_date, '2026-11-01');
  assert.equal(s.last_date, '2026-11-09');
  assert.equal(s.points.length, 5);
  assert.deepEqual(weightSummary([]), {
    entries: 0, latest: null, average_7d: null, trend_kg: null, change_7d_kg: null,
    first_date: null, last_date: null, points: [],
  });
  assert.throws(() => smoothWeights([], { windowDays: 0 }), /windowDays/);
  assert.throws(() => smoothWeights([], { windowDays: 32 }), /windowDays/);
});
