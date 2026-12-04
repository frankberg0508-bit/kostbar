// Cache-Reihenfolge: Der feste Block enthält keine Tageswerte, lageJetzt nur den beweglichen Rest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { systemFest, lageJetzt, systemAuftrag } from '../src/agent/prompt.js';

test('systemFest bleibt fest, lageJetzt trägt die Tageswerte', () => {
  const args = {
    profil: { goal: 'abnehmen', height_cm: 180, weight_kg: 99, allergies: ['Eier'], diabetes: 'typ2' },
    verdichtung: 'Bisher: Haferflocken, offen: Abendessen.',
  };
  const fest = systemFest(args);
  for (const wort of ['Gegessen', 'Heute ist der', 'Vorrat', 'Gedächtnis']) {
    assert.doesNotMatch(fest, new RegExp(wort));
  }
  assert.match(fest, /Bisher: Haferflocken/);
  assert.match(fest, /Allergien: Eier/);
  assert.match(fest, /Diabetes: typ2/);
  assert.match(fest, /Profil: .*Größe: 180 cm/);
  assert.match(fest, /profil_lesen/);
  assert.doesNotMatch(fest, /99/);
  assert.doesNotMatch(fest, /Profil \(JSON\)/);
  assert.match(fest, /## Persona & Tonfall/);

  const lage = lageJetzt({
    lage: { day: { date: '2026-11-26', totals: { kcal: 1200 }, remaining: { kcal: 800 } }, fehlt: ['abend'] },
    vorrat: 'Vorrat-Y',
    bild: true,
  });
  assert.match(lage, /Heute ist der 2026-11-26/);
  assert.match(lage, /Gegessen: 1200 kcal/);
  assert.doesNotMatch(lage, /Gedächtnis/);
  assert.match(lage, /Vorrat-Y/);
  assert.match(lage, /Bild/);

  const auftrag = systemAuftrag({ ...args, ...{ lage: { day: { date: '2026-11-26', totals: {}, remaining: {} }, fehlt: [] } } });
  assert.ok(auftrag.startsWith(fest.split('\n\n')[0]));
});
