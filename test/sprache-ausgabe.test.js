// Sprachausgabe im Browser-Teil: Anbieter und Stimme gehen bei jeder Anfrage mit;
// eine abgelehnte Stimme blockiert das Vorlesen nicht. fetch und Audio sind Attrappen,
// damit weder Netz noch echter Lautsprecher nötig sind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sprachAusgabe, sprachAufnahmeStoppen } from '../public/sprache.js';

class FakeAudio {
  constructor(url) { this.url = url; this.src = url; }
  addEventListener() {}
  async play() {}
  pause() {}
}

const erfolgreich = () => ({ ok: true, status: 200, blob: async () => new Blob(['mp3'], { type: 'audio/mpeg' }) });
const unbekannteStimme = () => ({ ok: false, status: 400, json: async () => ({ error: 'Unbekannte Stimme' }) });

test('ohne Anbieter gilt Edge; unbekannte Stimme wird beim selben Anbieter ohne Stimme wiederholt', async () => {
  const altFetch = globalThis.fetch;
  const altAudio = globalThis.Audio;
  const aufrufe = [];
  const abgelehnt = [];
  globalThis.Audio = FakeAudio;
  globalThis.fetch = async (pfad, optionen) => {
    aufrufe.push(JSON.parse(optionen.body));
    return aufrufe.length === 1 ? unbekannteStimme() : erfolgreich();
  };
  try {
    await sprachAusgabe().spielen('Hallo', {
      stimme: 'de-AT-IngridNeural',
      onStimmeAbgelehnt: (stimme, anbieter) => { abgelehnt.push([stimme, anbieter]); },
    });
    assert.deepEqual(aufrufe, [
      { text: 'Hallo', anbieter: 'edge', stimme: 'de-AT-IngridNeural' },
      { text: 'Hallo', anbieter: 'edge' },
    ]);
    assert.deepEqual(abgelehnt, [['de-AT-IngridNeural', 'edge']]);
  } finally {
    globalThis.fetch = altFetch;
    globalThis.Audio = altAudio;
  }
});

test('VoiceStudio bleibt beim Wiederholen derselbe Anbieter', async () => {
  const altFetch = globalThis.fetch;
  const altAudio = globalThis.Audio;
  const aufrufe = [];
  const abgelehnt = [];
  globalThis.Audio = FakeAudio;
  globalThis.fetch = async (pfad, optionen) => {
    aufrufe.push(JSON.parse(optionen.body));
    return aufrufe.length === 1 ? unbekannteStimme() : erfolgreich();
  };
  try {
    await sprachAusgabe().spielen('Hallo', {
      anbieter: 'voicestudio',
      stimme: 'alte-stimme',
      onStimmeAbgelehnt: (stimme, anbieter) => { abgelehnt.push([stimme, anbieter]); },
    });
    assert.deepEqual(aufrufe, [
      { text: 'Hallo', anbieter: 'voicestudio', stimme: 'alte-stimme' },
      { text: 'Hallo', anbieter: 'voicestudio' },
    ]);
    assert.deepEqual(abgelehnt, [['alte-stimme', 'voicestudio']]);
  } finally {
    globalThis.fetch = altFetch;
    globalThis.Audio = altAudio;
  }
});

test('Eine gewählte VoiceStudio-Klonstimme wird angefragt und als WAV abgespielt', async (t) => {
  const altAudio = globalThis.Audio;
  globalThis.Audio = FakeAudio;
  t.after(() => { globalThis.Audio = altAudio; });
  const wav = new Blob(['RIFF'], { type: 'audio/wav' });
  const anfragen = t.mock.method(globalThis, 'fetch', async () => ({ ok: true, status: 200, blob: async () => wav }));
  const audioUrl = t.mock.method(URL, 'createObjectURL');
  const ausgabe = sprachAusgabe();
  try {
    await ausgabe.spielen('Hallo', { anbieter: 'voicestudio', stimme: 'd9f7cc51' });
    assert.equal(anfragen.mock.callCount(), 1);
    const [pfad, optionen] = anfragen.mock.calls[0].arguments;
    assert.equal(pfad, '/api/sprache');
    assert.deepEqual(JSON.parse(optionen.body), { text: 'Hallo', anbieter: 'voicestudio', stimme: 'd9f7cc51' });
    assert.deepEqual(audioUrl.mock.calls[0].arguments, [wav]);
    assert.equal(ausgabe.laeuft(), true);
  } finally {
    ausgabe.stoppen();
  }
});

test('andere 400er bleiben ein sichtbarer Fehler', async () => {
  const altFetch = globalThis.fetch;
  const altAudio = globalThis.Audio;
  globalThis.Audio = FakeAudio;
  globalThis.fetch = async () => ({ ok: false, status: 400, json: async () => ({ error: 'Kein Text zum Vorlesen' }) });
  try {
    await assert.rejects(
      sprachAusgabe().spielen('Hallo', { anbieter: 'edge', stimme: 'de-AT-IngridNeural' }),
      (fehler) => fehler.status === 400 && /Kein Text/.test(fehler.message),
    );
  } finally {
    globalThis.fetch = altFetch;
    globalThis.Audio = altAudio;
  }
});

test('Aufnahme-Stopp wartet nicht auf ein Plugin, das stop() nie auflöst', async () => {
  let aufrufe = 0;
  const erkennung = {
    stop: () => {
      aufrufe += 1;
      return new Promise(() => {});
    },
  };
  const beginn = Date.now();
  await sprachAufnahmeStoppen(erkennung, { frist: 20 });
  assert.equal(aufrufe, 1);
  assert.ok(Date.now() - beginn < 1000, 'stop() blockiert den Aufrufer nicht');
});

test('Ein gestoppter Audio-Kontext startet verspätet weder Wiedergabe noch onStart', async t => {
  const altAudio = globalThis.Audio;
  const altAudioContext = globalThis.AudioContext;
  const kontextWartet = Promise.withResolvers();
  let resumeAufloesen;
  let spiele = 0;
  let starts = 0;
  let enden = 0;
  globalThis.Audio = class extends FakeAudio { async play() { spiele += 1; } };
  globalThis.AudioContext = class {
    state = 'suspended';
    resume() {
      const fortsetzen = Promise.withResolvers();
      resumeAufloesen = fortsetzen.resolve;
      kontextWartet.resolve();
      return fortsetzen.promise;
    }
  };
  t.after(() => {
    globalThis.Audio = altAudio;
    globalThis.AudioContext = altAudioContext;
  });
  t.mock.method(globalThis, 'fetch', async () => erfolgreich());

  const ausgabe = sprachAusgabe();
  const spielen = ausgabe.spielen('Stopp', {
    onStart: () => { starts += 1; },
    onEnde: () => { enden += 1; },
    onPegel() {},
  });
  await kontextWartet.promise;
  ausgabe.stoppen();
  resumeAufloesen();
  await spielen;
  assert.equal(enden, 1);
  assert.equal(starts, 0);
  assert.equal(spiele, 0);
});

test('Audioende aus einer alten Runde beendet die neue Wiedergabe nicht', async t => {
  const altAudio = globalThis.Audio;
  const elemente = [];
  globalThis.Audio = class extends FakeAudio {
    constructor(url) {
      super(url);
      this.events = {};
      elemente.push(this);
    }
    addEventListener(typ, handler) { this.events[typ] = handler; }
  };
  t.after(() => { globalThis.Audio = altAudio; });
  t.mock.method(globalThis, 'fetch', async () => erfolgreich());
  const ausgabe = sprachAusgabe();
  const ereignisse = [];
  await ausgabe.spielen('Eins', {
    onStart: () => ereignisse.push('Start Eins'),
    onEnde: () => ereignisse.push('Ende Eins'),
  });
  await ausgabe.spielen('Zwei', {
    onStart: () => ereignisse.push('Start Zwei'),
    onEnde: () => ereignisse.push('Ende Zwei'),
  });

  elemente[0].events.ended();
  await new Promise((fertig) => setTimeout(fertig, 0));
  assert.equal(ausgabe.laeuft(), true);
  assert.deepEqual(ereignisse, ['Start Eins', 'Ende Eins', 'Start Zwei']);
  elemente[1].events.ended();
  await new Promise((fertig) => setTimeout(fertig, 0));
  assert.equal(ausgabe.laeuft(), false);
  assert.deepEqual(ereignisse, ['Start Eins', 'Ende Eins', 'Start Zwei', 'Ende Zwei']);
});
