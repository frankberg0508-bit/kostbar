import test from 'node:test';
import assert from 'node:assert/strict';
import { sprachAufnahme, sprachAufnahmeStoppen } from '../public/sprache.js';

function plugin() {
  const starts = [];
  const stops = [];
  const events = new Map();
  return {
    starts,
    stops,
    events,
    addListener(event, callback) {
      const callbacks = events.get(event) ?? new Set();
      events.set(event, callbacks);
      callbacks.add(callback);
      return Promise.resolve({ remove: () => callbacks.delete(callback) });
    },
    emit(event, data) {
      for (const callback of events.get(event) ?? []) callback(data);
    },
    async start(options) { starts.push(options); },
    async stop(options) { stops.push(options); },
  };
}

const weitermachen = () => new Promise(resolve => setImmediate(resolve));

test('Android-Sitzungsende beim Halten startet eine neue Runde und sendet erst nach Stop', async () => {
  const erkennung = plugin();
  const lauf = sprachAufnahme(erkennung);
  let erledigt = false;
  lauf.then(() => { erledigt = true; }, () => { erledigt = true; });
  await weitermachen();
  const erste = erkennung.starts[0].recognitionId;
  assert.ok(erste);
  erkennung.emit('partialResults', { recognitionId: erste, matches: ['Ich habe'] });
  erkennung.emit('segmentResults', { recognitionId: erste, matches: ['Ich habe heute gegessen', 'andere Variante'] });
  erkennung.emit('recognitionEnd', { recognitionId: erste });
  await weitermachen();
  assert.equal(erledigt, false);
  assert.equal(erkennung.starts.length, 2);
  const zweite = erkennung.starts[1].recognitionId;
  assert.notEqual(zweite, erste);
  erkennung.emit('partialResults', { recognitionId: erste, matches: ['zu spät'] });
  erkennung.emit('partialResults', { recognitionId: zweite, matches: ['zwei'] });
  erkennung.emit('partialResults', { recognitionId: zweite, matches: ['zwei Äpfel'] });
  await sprachAufnahmeStoppen(erkennung);
  assert.deepEqual(erkennung.stops, [{ recognitionId: zweite }]);
  erkennung.emit('recognitionEnd', { recognitionId: zweite, matches: ['zwei rote Äpfel'] });
  assert.equal(await lauf, 'Ich habe heute gegessen zwei rote Äpfel');
  assert.equal(erkennung.starts.length, 2);
});

test('Stop-Fallback einer alten Aufnahme beendet nur diese Aufnahme', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const erkennung = plugin();
  const alt = sprachAufnahme(erkennung);
  await weitermachen();
  const erste = erkennung.starts[0].recognitionId;
  erkennung.emit('partialResults', { recognitionId: erste, matches: ['alt'] });
  await sprachAufnahmeStoppen(erkennung);

  const neu = sprachAufnahme(erkennung);
  let neuesEnde = false;
  neu.then(() => { neuesEnde = true; }, () => { neuesEnde = true; });
  await weitermachen();
  t.mock.timers.tick(900);
  await weitermachen();
  assert.equal(await alt, 'alt');
  assert.equal(neuesEnde, false);
  const zweite = erkennung.starts[1].recognitionId;
  erkennung.emit('partialResults', { recognitionId: zweite, matches: ['neu'] });
  await sprachAufnahmeStoppen(erkennung);
  erkennung.emit('recognitionEnd', { recognitionId: zweite });
  assert.equal(await neu, 'neu');
});

test('Verbindungsabbruch wird beim Halten erneut versucht, nach Loslassen bleibt das Mikro aus', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const erkennung = plugin();
  const lauf = sprachAufnahme(erkennung);
  const ergebnis = assert.rejects(lauf, /no match/i);
  await weitermachen();
  erkennung.emit('recognitionEnd', { recognitionId: erkennung.starts[0].recognitionId, code: 11 });
  t.mock.timers.tick(250);
  await weitermachen();
  assert.equal(erkennung.starts.length, 2);
  erkennung.emit('recognitionEnd', { recognitionId: erkennung.starts[1].recognitionId, code: 11 });
  await sprachAufnahmeStoppen(erkennung);
  t.mock.timers.tick(900);
  await ergebnis;
  assert.equal(erkennung.starts.length, 2);
});

test('Loslassen während der Listener-Anmeldung startet keine native Aufnahme', async () => {
  const erkennung = plugin();
  const addListener = erkennung.addListener;
  let anmelden;
  erkennung.addListener = (...args) => new Promise(resolve => {
    anmelden = () => {
      erkennung.addListener = addListener;
      resolve(addListener(...args));
    };
  });
  const lauf = sprachAufnahme(erkennung);
  const ergebnis = assert.rejects(lauf, /no match/i);
  await weitermachen();
  await sprachAufnahmeStoppen(erkennung);
  anmelden();
  await ergebnis;
  assert.deepEqual(erkennung.starts, []);
  assert.deepEqual(erkennung.stops, []);
});
