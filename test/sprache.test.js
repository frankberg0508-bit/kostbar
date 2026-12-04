// Sprache: Der Endpunkt liefert MP3 oder WAV und prüft Text, Länge, Anbieter und Stimme. Die TTS-Dienste werden ersetzt,
// damit die Tests ohne Netz und ohne Microsoft-Konto laufen.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { setTimeout as warten } from 'node:timers/promises';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { openDb } from '../src/db.js';
import { HttpError } from '../src/recipes.js';
import { DEUTSCHE_STIMMEN, MAX_SPRACH_TEXT, STANDARD_STIMME, sprachAudio, sprachEingabe, sprechText } from '../src/sprache.js';
const { createHandler } = await import('../src/app.js');

beforeEach(t => {
  t.mock.method(MsEdgeTTS.prototype, 'setMetadata', async () => {});
  t.mock.method(MsEdgeTTS.prototype, 'toStream', () => ({ audioStream: Readable.from([Buffer.from('ID3fake-mp3')]) }));
});

const serverFuer = async (tts, db) => {
  const app = createServer(createHandler(db, new URL('../public/', import.meta.url).pathname, { tts }));
  await new Promise(fertig => app.listen(0, '127.0.0.1', fertig));
  return app;
};

const lokalesFetch = globalThis.fetch;
const frage = (app, pfad, opt) => lokalesFetch(`http://127.0.0.1:${app.address().port}${pfad}`, opt);
const vorlesen = (app, body) => frage(app, '/api/sprache', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});

function setzeEnv(t, werte) {
  for (const [name, wert] of Object.entries(werte)) {
    const vorher = process.env[name];
    if (wert === undefined) delete process.env[name];
    else process.env[name] = wert;
    t.after(() => {
      if (vorher === undefined) delete process.env[name];
      else process.env[name] = vorher;
    });
  }
}

test('POST /api/sprache liefert standardmäßig Edge-MP3 mit Katja', async (t) => {
  setzeEnv(t, { SPRACH_STIMME: undefined });
  const upstream = t.mock.method(globalThis, 'fetch', async () => { assert.fail('Edge darf VoiceStudio nicht aufrufen'); });
  const db = openDb(':memory:');
  const app = await serverFuer(undefined, db);
  try {
    const r = await vorlesen(app, { text: '  Heute   gibt es Quark & Honig.  ' });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'audio/mpeg');
    assert.equal(r.headers.get('cache-control'), 'no-store');
    const audio = Buffer.from(await r.arrayBuffer());
    assert.equal(audio.toString(), 'ID3fake-mp3');
    assert.equal(upstream.mock.callCount(), 0);
    assert.deepEqual(MsEdgeTTS.prototype.setMetadata.mock.calls[0].arguments, [
      STANDARD_STIMME, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3,
    ]);
    assert.deepEqual(MsEdgeTTS.prototype.toStream.mock.calls[0].arguments, ['Heute gibt es Quark &amp; Honig.']);
  } finally {
    await new Promise(fertig => app.close(fertig));
    db.close();
  }
});

test('Stimme lässt sich wählen, unbekannte Stimmen werden abgelehnt', async () => {
  const db = openDb(':memory:');
  const aufrufe = [];
  const app = await serverFuer(async (text, optionen) => { aufrufe.push(optionen.stimme); return Buffer.from('mp3'); }, db);
  try {
    const gut = await frage(app, '/api/sprache', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'Guten Tag', stimme: 'de-DE-ConradNeural' }),
    });
    assert.equal(gut.status, 200);
    const schlecht = await frage(app, '/api/sprache', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'Guten Tag', stimme: 'en-US-AriaNeural' }),
    });
    assert.equal(schlecht.status, 400);
    assert.match((await schlecht.json()).error, /Unbekannte Stimme/);
    assert.deepEqual(aufrufe, ['de-DE-ConradNeural']);
  } finally {
    await new Promise(fertig => app.close(fertig));
    db.close();
  }
});

test('Leerer und zu langer Text sowie falsche Methode enden als JSON-Fehler', async () => {
  const db = openDb(':memory:');
  const app = await serverFuer(async () => { throw new Error('darf nicht aufgerufen werden'); }, db);
  try {
    const leer = await frage(app, '/api/sprache', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '   ' }),
    });
    assert.equal(leer.status, 400);
    assert.match((await leer.json()).error, /Kein Text/);
    const lang = await frage(app, '/api/sprache', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'a'.repeat(MAX_SPRACH_TEXT + 1) }),
    });
    assert.equal(lang.status, 413);
    assert.match((await lang.json()).error, new RegExp(String(MAX_SPRACH_TEXT)));
    const falsch = await frage(app, '/api/sprache');
    assert.equal(falsch.status, 405);
    assert.match((await falsch.json()).error, /Methode/);
  } finally {
    await new Promise(fertig => app.close(fertig));
    db.close();
  }
});

test('Fehler des TTS-Dienstes wird als 502 mit Klartext gemeldet', async () => {
  const db = openDb(':memory:');
  const app = await serverFuer(async () => { throw new HttpError(502, 'Vorlesen ist gerade nicht möglich (Netz weg)'); }, db);
  try {
    const r = await frage(app, '/api/sprache', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Hallo' }),
    });
    assert.equal(r.status, 502);
    const body = await r.json();
    assert.match(body.error, /Vorlesen ist gerade nicht möglich/);
  } finally {
    await new Promise(fertig => app.close(fertig));
    db.close();
  }
});

test('sprachEingabe normalisiert Text und nimmt nur deutsche Stimmen an', () => {
  assert.deepEqual(sprachEingabe({ text: ' A  b\nc ' }), { text: 'A b c', anbieter: 'edge', stimme: STANDARD_STIMME });
  assert.equal(sprachEingabe({ text: 'Hallo', stimme: 'de-DE-KatjaNeural' }).stimme, 'de-DE-KatjaNeural');
  assert.equal(sprachEingabe({ text: 'Hallo', stimme: 'de-AT-IngridNeural' }).stimme, 'de-AT-IngridNeural');
  assert.equal(sprachEingabe({ text: 'Hallo', stimme: 'de-CH-LeniNeural' }).stimme, 'de-CH-LeniNeural');
  assert.throws(() => sprachEingabe({ text: '' }), /Kein Text/);
  assert.throws(() => sprachEingabe({ text: 'x'.repeat(MAX_SPRACH_TEXT + 1) }), /zu lang/);
  assert.throws(() => sprachEingabe({ text: 'Hallo', stimme: 'en-US-AriaNeural' }), /Unbekannte Stimme/);
});

test('Stimmenliste liefert beide Anbieter, die Edge-Metadaten und die Standards', async (t) => {
  setzeEnv(t, { SPRACH_STIMME: undefined });
  const db = openDb(':memory:');
  const app = await serverFuer(async () => Buffer.from('mp3'), db);
  try {
    const r = await frage(app, '/api/sprache/stimmen');
    assert.equal(r.status, 200);
    const daten = await r.json();
    assert.equal(daten.standard, STANDARD_STIMME);
    assert.equal(daten.standardAnbieter, 'edge');
    assert.deepEqual(Object.keys(daten.anbieter), ['edge', 'voicestudio']);
    assert.deepEqual(daten.anbieter.edge, { stimmen: daten.stimmen, standard: STANDARD_STIMME });
    const voiceStudio = daten.anbieter.voicestudio;
    assert.equal(voiceStudio.standard, 'd4e2184c');
    assert.equal(voiceStudio.stimmen.length, 16);
    assert.equal(new Set(voiceStudio.stimmen.map(s => s.id)).size, 16);
    assert.deepEqual(voiceStudio.stimmen[0], { id: 'd4e2184c', name: 'Adrian', anbieter: 'voicestudio' });
    for (const stimme of voiceStudio.stimmen) {
      assert.match(stimme.id, /^[a-f0-9]{8}$/);
      assert.ok(stimme.name);
      assert.equal(stimme.anbieter, 'voicestudio');
    }
    assert.equal(daten.stimmen.length, DEUTSCHE_STIMMEN.length);
    for (const stimme of daten.stimmen) {
      assert.match(stimme.id, /^de-[A-Z]{2}-/);
      assert.ok(stimme.name);
      assert.match(stimme.geschlecht, /^(weiblich|männlich)$/);
      assert.ok(stimme.land);
    }
    const ids = daten.stimmen.map((s) => s.id);
    for (const id of ['de-DE-KatjaNeural', 'de-DE-ConradNeural', 'de-AT-IngridNeural', 'de-CH-LeniNeural']) {
      assert.ok(ids.includes(id), `${id} fehlt in der Stimmenliste`);
    }
  } finally {
    await new Promise(fertig => app.close(fertig));
    db.close();
  }
});

test('VoiceStudio nutzt ein zugelassenes Profil oder Adrian und liefert WAV', async (t) => {
  setzeEnv(t, { VOICESTUDIO_URL: 'http://voicestudio.invalid:3900/', VOICESTUDIO_KEY: 'test-key' });
  const wav = Buffer.from('RIFFfakeWAVE');
  const upstream = t.mock.method(globalThis, 'fetch', async () => new Response(wav, {
    headers: { 'content-type': 'audio/wav' },
  }));
  const db = openDb(':memory:');
  const app = await serverFuer(undefined, db);
  try {
    for (const [stimme, profil] of [['d9f7cc51', 'd9f7cc51'], [undefined, 'd4e2184c']]) {
      const r = await vorlesen(app, { text: '  A &\n B. ', anbieter: 'voicestudio', stimme });
      assert.equal(r.status, 200);
      assert.equal(r.headers.get('content-type'), 'audio/wav');
      assert.equal(r.headers.get('cache-control'), 'no-store');
      assert.deepEqual(Buffer.from(await r.arrayBuffer()), wav);

      const [url, opt] = upstream.mock.calls.at(-1).arguments;
      assert.equal(String(url), 'http://voicestudio.invalid:3900/generate');
      assert.equal(opt.method, 'POST');
      assert.equal(new Headers(opt.headers).get('authorization'), 'Bearer test-key');
      assert.ok(opt.body instanceof FormData);
      assert.deepEqual(Object.fromEntries(opt.body), {
        text: 'A & B.', profile_id: profil, effect_preset: 'raw', language: 'de',
      });
      assert.ok(opt.signal instanceof AbortSignal);
    }
    assert.equal(upstream.mock.callCount(), 2);
  } finally {
    await new Promise(fertig => app.close(fertig));
    db.close();
  }
});

test('Die API lehnt unbekannte Anbieter, fremde Stimmen und VoiceStudio-Aliasse ab', async () => {
  const db = openDb(':memory:');
  const app = await serverFuer(async () => { assert.fail('TTS darf nicht aufgerufen werden'); }, db);
  try {
    const ungueltig = [
      [{ anbieter: 'constructor' }, 'Unbekannter Anbieter'],
      [{ anbieter: 'voicestudio', stimme: STANDARD_STIMME }, 'Unbekannte Stimme'],
      [{ anbieter: 'voicestudio', stimme: 'alloy' }, 'Unbekannte Stimme'],
      [{ anbieter: 'edge', stimme: 'd4e2184c' }, 'Unbekannte Stimme'],
    ];
    for (const [optionen, fehler] of ungueltig) {
      const r = await vorlesen(app, { text: 'Hallo', ...optionen });
      assert.equal(r.status, 400);
      assert.equal((await r.json()).error, fehler);
    }
  } finally {
    await new Promise(fertig => app.close(fertig));
    db.close();
  }
});

test('VoiceStudio-HTTP-Fehler enden ohne Schlüssel oder Upstream-Body als 502', async (t) => {
  setzeEnv(t, { VOICESTUDIO_URL: undefined, VOICESTUDIO_KEY: 'test-key' });
  const upstream = t.mock.method(globalThis, 'fetch', async () => new Response('Bearer test-key', { status: 401 }));
  const db = openDb(':memory:');
  const app = await serverFuer(undefined, db);
  try {
    const r = await vorlesen(app, { text: 'Hallo', anbieter: 'voicestudio' });
    assert.equal(r.status, 502);
    assert.match((await r.json()).error, /^Vorlesen ist gerade nicht möglich \(VoiceStudio meldet HTTP 401\)$/);
    assert.equal(String(upstream.mock.calls[0].arguments[0]), 'http://127.0.0.1:3900/generate');
  } finally {
    await new Promise(fertig => app.close(fertig));
    db.close();
  }
});

test('Die VoiceStudio-Frist gilt auch beim Lesen der Audiodaten', async (t) => {
  setzeEnv(t, { VOICESTUDIO_KEY: 'test-key' });
  t.mock.method(globalThis, 'fetch', async (url, { signal }) => ({
    ok: true,
    headers: new Headers({ 'content-type': 'audio/wav' }),
    arrayBuffer: () => warten(1000, null, { signal }),
  }));
  await assert.rejects(sprachAudio('Hallo', { anbieter: 'voicestudio', fristMs: 5 }), {
    status: 502, message: 'Vorlesen ist gerade nicht möglich (VoiceStudio: Zeitüberschreitung)',
  });
});
test('Einheiten werden vor der Sprachausgabe ausgeschrieben', () => {
  assert.equal(sprechText('790 kcal, 57 g Eiweiß'), '790 Kilokalorien, 57 Gramm Eiweiß');
  assert.equal(sprechText('1,5 l Wasser und 250 ml Saft'), '1,5 Liter Wasser und 250 Milliliter Saft');
  assert.equal(sprechText('ca. 5 % und z. B. 2 kg'), 'circa 5 Prozent und zum Beispiel 2 Kilogramm');
  assert.equal(sprechText('0 g Fett, 900 mg Natrium'), '0 Gramm Fett, 900 Milligramm Natrium');
  assert.equal(sprechText('2 EL Öl, 1 TL Salz, 2 Stk. Eier'), '2 Esslöffel Öl, 1 Teelöffel Salz, 2 Stück Eier');
  assert.equal(sprechText('3 Scheiben Brot, 2 Zehen Knoblauch, 1 Pck. Vanillezucker'), '3 Scheiben Brot, 2 Zehen Knoblauch, 1 Päckchen Vanillezucker');
  assert.equal(sprechText('180 °C, 250 kJ, 900 µg Vitamin A'), '180 Grad Celsius, 250 Kilojoule, 900 Mikrogramm Vitamin A');
});

