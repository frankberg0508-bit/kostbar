import test from 'node:test';
import assert from 'node:assert/strict';
import { orbZustand } from '../public/kospa/orb.js';

test('ohne Ziel bleibt die Kugel neutral und leer', () => {
  const z = orbZustand(0, 0);
  assert.equal(z.anteil, 0);
  assert.equal(z.stimmung, 'neutral');
});

test('genug uebrig: freundlich und Themenfarbe', () => {
  const z = orbZustand(800, 2000);
  assert.equal(z.stimmung, 'gut');
  assert.equal(z.farbe, null, 'ohne eigene Farbe gilt der Themen-Akzent');
  assert.equal(z.mund, 'laecheln');
});

test('kurz vor dem Ziel: gelb und neutral', () => {
  const z = orbZustand(1900, 2000);
  assert.equal(z.stimmung, 'knapp');
  assert.equal(z.farbe, '#fbbf24');
  assert.equal(z.mund, 'gerade');
});

test('ueber dem Ziel: rot und boese', () => {
  const z = orbZustand(2400, 2000);
  assert.equal(z.stimmung, 'boese');
  assert.equal(z.farbe, '#f87171');
  assert.equal(z.mund, 'sauer');
  assert.equal(z.anteil, 1);
});

test('Ringanteil folgt dem Verhaeltnis', () => {
  assert.equal(orbZustand(1000, 2000).anteil, 0.5);
});
