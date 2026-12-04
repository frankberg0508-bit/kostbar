// PWA ohne Netz (Scheibe 6): Die Hülle kommt aus dem Service Worker, die Daten nicht. Dann muss die App
// einen verständlichen deutschen Satz zeigen statt „Failed to fetch".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { serviceWorker, swQuelle, IMAGE_CACHE, SHELL_CACHE } from './helpers/service-worker.js';

const pub = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const js = readFileSync(join(pub, 'app.js'), 'utf8');

test('Ohne Verbindung: deutscher Hinweis statt technischer Fehlermeldung', () => {
  assert.match(js, /Keine Verbindung/);
  assert.match(js, /Netz/);
  // Der Server kann auch mit HTML oder leer antworten; dann darf kein JSON-Parse-Fehler beim Nutzer landen.
  assert.match(js, /\.json\(\)\.catch/);
  assert.doesNotMatch(js, /Failed to fetch|NetworkError|Unexpected token/);
});

test('Fehler werden als role="alert" ausgegeben, nicht als Fließtext', () => {
  assert.match(js, /role: 'alert'/);
  assert.doesNotMatch(js, /Ausrutscher|gesündigt|Sünde/);
});

test('Service Worker: persönliche Fotos und Chat-Medien bleiben aus jedem Cache', async () => {
  const sw = serviceWorker(async () => new Response('privat', { headers: { 'content-type': 'image/jpeg' } }));
  assert.equal(await sw.anfrage('/fotos/2026-11-27T10-00-00-abcdef.jpg'), undefined);
  assert.equal(await sw.anfrage('/medien/2026-11-27T10-00-00-abcdef.jpg'), undefined);
  assert.deepEqual(sw.cacheNamen(), []);
  assert.deepEqual(sw.abrufe(), [], 'persönliche Bilder werden nicht einmal vom Worker geladen');
});

test('Service Worker: Katalogbilder kommen cache-first aus IMAGE_CACHE', async () => {
  const sw = serviceWorker(async () => new Response('jpg', { headers: { 'content-type': 'image/jpeg' } }));
  const pfade = ['/bilder/rezepte/quark.jpg', '/extern/bilder/rezepte/eintopf.jpg', '/ki-bilder/ruehrei.jpg'];
  for (const pfad of pfade) {
    assert.equal((await sw.anfrage(pfad)).status, 200, pfad);
    assert.equal((await sw.anfrage(pfad)).status, 200, pfad);
  }
  assert.deepEqual(await sw.eintraege(IMAGE_CACHE), pfade);
  assert.deepEqual(sw.abrufe().map(url => new URL(url).pathname), pfade, 'zweiter Abruf kommt aus dem Cache');
});

test('Service Worker: nur erfolgreiche Antworten landen im Cache', async () => {
  let status = 500;
  const sw = serviceWorker(async () => new Response('antwort', {
    status,
    headers: { 'content-type': 'image/jpeg' },
  }));
  await sw.anfrage('/bilder/rezepte/quark.jpg');
  assert.deepEqual(await sw.eintraege(IMAGE_CACHE), [], '500 landet nicht im Bildcache');
  status = 404;
  await sw.anfrage('/bilder/rezepte/quark.jpg');
  assert.deepEqual(await sw.eintraege(IMAGE_CACHE), [], '404 landet nicht im Bildcache');
  status = 200;
  await sw.anfrage('/bilder/rezepte/quark.jpg');
  assert.deepEqual(await sw.eintraege(IMAGE_CACHE), ['/bilder/rezepte/quark.jpg']);

  const huelle = serviceWorker(async () => new Response('<html>fehlt</html>', {
    status: 404,
    headers: { 'content-type': 'text/html' },
  }));
  await huelle.anfrage('/', { mode: 'navigate', destination: 'document' });
  assert.deepEqual(await huelle.eintraege(SHELL_CACHE), [], '404-Seite landet nicht in der Hülle');
});

test('Service Worker: API-Lesen und -Schreiben laufen über die neuen Funktionen', () => {
  assert.match(swQuelle, /function apiLesen\(/);
  assert.match(swQuelle, /function apiSchreiben\(/);
  assert.match(swQuelle, /apiLesen\(e, url\)/);
  assert.match(swQuelle, /apiSchreiben\(e\.request/);
});

test('Wartender Eintrag: Bearbeiten trifft die Absicht, nicht den Server', () => {
  // Genau ein PATCH bleibt übrig — der Weg für Einträge, die der Server schon kennt.
  const patches = js.split("api('/diary/' + entry.id, { method: 'PATCH'").length - 1;
  assert.equal(patches, 1, 'nur der Server-Eintrag geht per PATCH raus');
  assert.match(js, /warteschlange\.aendern\(/);
  assert.match(js, /warteschlange\.nachId\(/);
  assert.match(js, /angepassteAnzeige\(/);
});

test('Nährwerte eines wartenden Eintrags wachsen mit der Menge', async () => {
  const { angepassteAnzeige } = await import('../public/offline-warteschlange.js');
  const skaliert = angepassteAnzeige({ title: 'Reis', kcal: 200, carbs: 40, salt: null }, 100, 150);
  assert.equal(skaliert.kcal, 300);
  assert.equal(skaliert.carbs, 60);
  assert.equal(skaliert.salt, null, 'fehlende Werte bleiben fehlend statt 0');
  assert.equal(skaliert.title, 'Reis', 'Text bleibt unangetastet');
  assert.equal(angepassteAnzeige(null, 1, 2), null);
  assert.equal(angepassteAnzeige({ kcal: 100 }, 0, 50).kcal, 100, 'ohne alte Menge wird nicht geraten');
  assert.equal(angepassteAnzeige({ kcal: 100 }, 100, 0).kcal, 100, 'Menge 0 rechnet nichts kaputt');
});

test('Doppelte Absicht: gleiche Einträge werden vor dem Nachsenden erkannt', async () => {
  const { signatur } = await import('../public/offline-warteschlange.js');
  const cola = { date: '2026-11-29', role: 'getraenk', title: 'Cola', amount: 300, unit: 'ml' };
  assert.equal(signatur(cola), signatur({ ...cola, title: 'cola ' }), 'Groß-/Kleinschreibung und Leerzeichen egal');
  assert.notEqual(signatur(cola), signatur({ ...cola, amount: 500 }), 'andere Menge ist ein anderer Eintrag');
  assert.equal(
    signatur({ date: '2026-11-29', role: 'snack', source_type: 'product', source_id: '123', amount: 1, unit: 'portion' }),
    signatur({ date: '2026-11-29', role: 'snack', source_type: 'product', source_id: '123', amount: 1, unit: 'portion', title: 'egal' }),
    'Katalogware wird über die Quelle erkannt, nicht über den Titel');
  assert.equal(signatur({ date: '2026-11-29', role: 'snack', amount: 1, unit: 'g' }), null, 'ohne Quelle und Titel wird nicht geraten');
});

test('Warteschlange: Netzfehler wird als unklarer Ausgang gemerkt', () => {
  const quelle = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'offline-warteschlange.js'), 'utf8');
  assert.match(quelle, /ungewiss: true/, 'der Ausgang wird am Eintrag vermerkt');
  assert.match(quelle, /bereitsAngekommen\(/, 'vor dem nächsten Versuch wird nachgesehen');
  assert.match(quelle, /abgleich=/, 'die Abfrage umgeht den Cache des Service Workers');
});
