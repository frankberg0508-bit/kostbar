import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatBildFehler, chatBilderVorbereiten, MAX_CHAT_BILD_BYTES, MAX_CHAT_BILDER_BYTES } from '../public/chat-bilder.js';
import { chatBilderLesen } from '../src/agent/bilder.js';

const foto = (name, size = 100) => ({ name, type: 'image/png', size });
const daten = (bytes = 8, wert = 1) => {
  const puffer = Buffer.alloc(bytes, wert);
  Buffer.from('89504e470d0a1a0a', 'hex').copy(puffer);
  return `data:image/png;base64,${puffer.toString('base64')}`;
};

test('Client lässt zehn Bilder in Reihenfolge zu und weist das elfte ab', async () => {
  const dateien = Array.from({ length: 11 }, (_, i) => foto(`${i + 1}.png`));
  const gelesen = [];
  const r = await chatBilderVorbereiten(dateien, async datei => {
    gelesen.push(datei.name);
    return daten(1000, Number(datei.name.split('.')[0]));
  });
  assert.equal(r.bilder.length, 10);
  assert.deepEqual(r.dateien, dateien.slice(0, 10));
  assert.deepEqual(gelesen, dateien.slice(0, 10).map(d => d.name));
  assert.deepEqual(r.hinweise, ['Höchstens zehn Bilder je Nachricht.']);
});

test('Zehn 6-MiB-Originale mit je ~600 KB gesendeter Daten-URL gehen alle durch', async () => {
  const dateien = Array.from({ length: 10 }, (_, i) => foto(`${i + 1}.png`, 6 * 1024 * 1024));
  const gelesen = [];
  const r = await chatBilderVorbereiten(dateien, async datei => {
    gelesen.push(datei.name);
    return daten(600 * 1024, 1);
  });
  assert.equal(gelesen.length, 10);
  assert.equal(r.bilder.length, 10);
  assert.equal(r.dateien.length, 10);
  assert.deepEqual(r.hinweise, []);
});

test('Client meldet Übergröße nach der Kodierung und Lesefehler; übrige Bilder bleiben', async () => {
  // riesig.png ist auf der Platte winzig; zu groß ist erst die gesendete Daten-URL.
  const dateien = [foto('eins.png'), foto('riesig.png', 100), foto('kaputt.png'), foto('vier.png')];
  const r = await chatBilderVorbereiten(dateien, async datei => {
    if (datei.name === 'kaputt.png') throw new Error('Lesefehler');
    if (datei.name === 'riesig.png') return daten(MAX_CHAT_BILD_BYTES + 1);
    return daten(1000);
  });
  assert.deepEqual(r.dateien.map(d => d.name), ['eins.png', 'vier.png']);
  assert.equal(r.bilder.length, 2);
  assert.match(r.hinweise[0], /Bild 2.*riesig.png.*8 MiB/);
  assert.match(r.hinweise[1], /Bild 3.*kaputt.png.*nicht gelesen/);
  assert.equal(chatBildFehler(foto('exakt.png', MAX_CHAT_BILD_BYTES), 0, 0, 'Bild 1'), null);
  assert.equal(chatBildFehler(foto('exakt.png', 2 * 1024 * 1024), 6, 48 * 1024 * 1024, 'Bild 7'), null);
  assert.match(chatBildFehler(foto('zuletzt.png', 1), 7, MAX_CHAT_BILDER_BYTES, 'Bild 8'), /Bild 8.*50 MiB/);
});

test('Server wahrt Reihenfolge, bild-Rückfall und Vorrang von bilder', () => {
  const bilder = [daten(8), daten(9), daten(10)];
  assert.deepEqual(chatBilderLesen({ bilder, bild: daten(11) }).bilder.map(b => b.base64), bilder.map(b => b.split(',')[1]));
  assert.equal(chatBilderLesen({ bild: bilder[0] }).bilder[0].base64, bilder[0].split(',')[1]);
  assert.equal(chatBilderLesen({ bilder: [], bild: bilder[0] }).bilder.length, 0);
  // Ein vorhandenes bilder-Feld gilt auch leer als ausdrücklich „keine Fotos".
  assert.equal(chatBilderLesen({ bilder: [] }).explizit, true);
  // Alte Clients senden ohne Foto `bild: null` oder `""`; beides bleibt „kein Upload".
  assert.equal(chatBilderLesen({ bild: null }).explizit, false);
  assert.equal(chatBilderLesen({ bild: '' }).explizit, false);
  const r = chatBilderLesen({ bilder: Array(11).fill(bilder[0]) });
  assert.equal(r.bilder.length, 10);
  assert.match(r.hinweise[0], /Bild 11.*zehn/);
});

test('Server überspringt ungültige Formate und Base64 statt die Nachricht zu verwerfen', () => {
  const gueltig = daten();
  const r = chatBilderLesen({ bilder: [gueltig, 'data:image/gif;base64,AAAA', 'data:image/png;base64,AB==', 'data:image/png;base64,QUJD', gueltig] });
  assert.equal(r.bilder.length, 2);
  assert.equal(r.hinweise.length, 3);
  assert.match(r.hinweise[0], /Bild 2.*ungültig/);
  assert.match(r.hinweise[1], /Bild 3.*ungültige Bilddaten/);
  assert.match(r.hinweise[2], /Bild 4.*keine gültige/);
  assert.equal(chatBilderLesen({ bilder: [false, null, {}] }).bilder.length, 0);
  assert.match(chatBilderLesen({ bilder: 'kaputt' }).hinweise[0], /Liste/);
});

test('Server hält 8 MiB je Bild und 50 MiB insgesamt ein und lässt kleinere Nachfolger zu', () => {
  const gross = daten(MAX_CHAT_BILD_BYTES);
  const r = chatBilderLesen({ bilder: [daten(MAX_CHAT_BILD_BYTES + 1), ...Array(6).fill(gross), daten(3 * 1024 * 1024), daten(2 * 1024 * 1024)] });
  assert.equal(r.bilder.length, 7);
  assert.equal(r.bilder.reduce((summe, b) => summe + b.bytes, 0), MAX_CHAT_BILDER_BYTES);
  assert.match(r.hinweise[0], /Bild 1.*8 MiB/);
  assert.match(r.hinweise[1], /Bild 8.*50 MiB/);
});
