import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
const server = await readFile(new URL('../src/off-share.js', import.meta.url), 'utf8');

test('Produkt- und Nährwertfoto können zugeschnitten werden und senden nur den Ausschnitt', () => {
  assert.match(app, /const fotoFront = fotoFeld\('Produktbild'/);
  assert.match(app, /const fotoNaehr = fotoFeld\('Nährwerttabelle'[^;]+\);/);
  assert.doesNotMatch(app, /fotoNaehr = fotoFeld\([^;]+\{ zuschneiden: false \}/);
  assert.match(app, /const zugeschnitten = await bildZuschneiden\(stand\.daten\)/);
  assert.match(app, /stand\.daten = zugeschnitten/);
  const payload = app.slice(app.indexOf("photos: {", app.indexOf("await api('/products'")), app.indexOf('} });', app.indexOf("photos: {")));
  assert.match(payload, /front: fotoFront\.stand\.daten/);
  assert.match(payload, /nutrition: fotoNaehr\.stand\.daten/);
});

test('Scanfotos werden unter dem dauerhaften Produktbildpfad abgelegt', () => {
  assert.match(server, /art === 'nutrition' \? `naehrwerte\/N-\$\{barcode\}\.\$\{ext\}` : `\$\{barcode\}\.\$\{ext\}`/);
  assert.match(server, /fotosSpeichern\(barcode, fotos, ctx\.photoDir\)/);
  assert.match(server, /mkdirSync\(dirname\(datei\), \{ recursive: true \}\)/);
});
