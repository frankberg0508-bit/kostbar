// Push-to-talk: Halten startet genau eine Aufnahme, Loslassen stoppt sie. Kein Toggle.
// Der zweite Durchlauf muss wieder starten, auch wenn der erste schon beendet ist.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sprechKnopf } from '../public/sprechknopf.js';

function aufbau({ bereit = async () => {} } = {}) {
  let starts = 0;
  let stops = 0;
  const offen = [];
  const aufnahme = () => {
    starts += 1;
    return new Promise((fertig, fehler) => offen.push({
      fertig: ergebnis => fertig(String(ergebnis?.matches?.[0] ?? '')),
      fehler,
    }));
  };
  const stoppen = () => { stops += 1; return Promise.resolve(); };
  return {
    knob: sprechKnopf({ erkennung: {}, bereit, aufnahme, stoppen }),
    offen,
    stand: () => ({ starts, stops }),
  };
}

test('down startet, up stoppt, zweiter Durchlauf startet wieder', async () => {
  const { knob, offen, stand } = aufbau();

  const ersterStart = await knob.starten();
  assert.equal(ersterStart.gestartet, true);
  assert.deepEqual(stand(), { starts: 1, stops: 0 });
  assert.equal(knob.istAktiv(), true);

  const ersterLauf = knob.beenden();
  assert.deepEqual(stand(), { starts: 1, stops: 1 });
  assert.equal(knob.istAktiv(), false);
  offen[0].fertig({ matches: ['hallo'] });
  assert.equal(await ersterLauf, 'hallo');
  assert.equal(knob.hatAufnahme(), false);

  const zweiterStart = await knob.starten();
  assert.equal(zweiterStart.gestartet, true);
  assert.deepEqual(stand(), { starts: 2, stops: 1 });
  const zweiterLauf = knob.beenden();
  assert.deepEqual(stand(), { starts: 2, stops: 2 });
  offen[1].fertig({ matches: ['zweiter'] });
  assert.equal(await zweiterLauf, 'zweiter');
});

test('Loslassen vor der Freigabe startet gar nicht erst und stoppt nichts', async () => {
  let bereitFertig;
  const { knob, stand } = aufbau({ bereit: () => new Promise(fertig => { bereitFertig = fertig; }) });

  const start = knob.starten();
  assert.equal(knob.beenden(), null);
  assert.deepEqual(stand(), { starts: 0, stops: 0 });

  bereitFertig();
  const ergebnis = await start;
  assert.equal(ergebnis.abgebrochen, true);
  assert.equal(ergebnis.gestartet, false);
  assert.deepEqual(stand(), { starts: 0, stops: 0 });
});

test('300-ms-Freigabe: Loslassen in der Wartezeit verwirft den Start', async () => {
  const { knob, stand } = aufbau({ bereit: () => new Promise(fertig => setTimeout(fertig, 300)) });

  const start = knob.starten();
  await new Promise(fertig => setTimeout(fertig, 50));
  assert.equal(knob.beenden(), null, 'waehrend der Freigabe gibt es noch keine Aufnahme zu stoppen');

  const ergebnis = await start;
  assert.equal(ergebnis.gestartet, false);
  assert.equal(ergebnis.abgebrochen, true);
  assert.deepEqual(stand(), { starts: 0, stops: 0 }, 'das Mikrofon startet nach dem Loslassen nicht heimlich');
});

test('Fehler nach dem Loslassen bleibt als Fehler sichtbar', async () => {
  let bereitScheitert;
  const { knob } = aufbau({ bereit: () => new Promise((fertig, fehler) => { bereitScheitert = fehler; }) });

  const start = knob.starten();
  knob.beenden();
  const fehler = new Error('permission denied');
  bereitScheitert(fehler);

  const ergebnis = await start;
  assert.equal(ergebnis.abgebrochen, true);
  assert.equal(ergebnis.fehler, fehler, 'eine gescheiterte Freigabe darf nicht als stiller Abbruch enden');
});

test('stop nur bei eigener laufender Aufnahme, nicht nach natuerlichem Ende', async () => {
  const { knob, offen, stand } = aufbau();

  assert.equal(knob.beenden(), null);
  assert.deepEqual(stand(), { starts: 0, stops: 0 });

  await knob.starten();
  offen[0].fertig({ matches: ['fertig'] });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(knob.istAktiv(), false);

  const lauf = knob.beenden();
  assert.deepEqual(stand(), { starts: 1, stops: 0 }, 'kein stop(), wenn die Erkennung schon fertig ist');
  assert.equal(await lauf, 'fertig');
});

test('Abbrechen stoppt eine laufende Aufnahme und verwirft das Ergebnis', async () => {
  const { knob, stand } = aufbau();

  await knob.starten();
  knob.abbrechen();
  assert.deepEqual(stand(), { starts: 1, stops: 1 });
  assert.equal(knob.istAktiv(), false);
  assert.equal(knob.hatAufnahme(), false);
});

test('Fehler bei der Freigabe startet keine Aufnahme', async () => {
  const fehler = new Error('kein Mikrofon');
  const { knob, stand } = aufbau({ bereit: async () => { throw fehler; } });

  const ergebnis = await knob.starten();
  assert.equal(ergebnis.gestartet, false);
  assert.equal(ergebnis.fehler, fehler);
  assert.deepEqual(stand(), { starts: 0, stops: 0 });
});
