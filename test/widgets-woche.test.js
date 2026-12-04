import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const lies = (name) => readFile(new URL(`../public/widgets/${name}/index.js`, import.meta.url), 'utf8');
const basis = await readFile(new URL('../public/components/widgetkarte/index.js', import.meta.url), 'utf8');

test('wochenTage liefert sieben Tage ab Montag', () => {
  assert.match(basis, /export function wochenTage\(iso\)/);
  assert.match(basis, /const montag = wochenStart\(iso\)/);
  assert.match(basis, /Array\.from\(\{ length: 7 \}/);
});

test('Alle Widgets mit Wochenverlauf nutzen Montag bis Sonntag', async () => {
  for (const name of ['aktivitaet', 'gewicht', 'blutzucker', 'budget', 'glp1']) {
    const quelle = await lies(name);
    assert.match(quelle, /wochenTage\(ctx\.date\)/, `${name} nutzt wochenTage`);
  }
});

test('Statistik bleibt bei den letzten sieben Tagen', async () => {
  const quelle = await readFile(new URL('../public/nutrition-view.js', import.meta.url), 'utf8');
  assert.match(quelle, /period=week/);
  assert.doesNotMatch(quelle, /wochenTage\(/);
});
