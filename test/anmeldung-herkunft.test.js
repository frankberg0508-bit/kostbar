import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const temp = mkdtempSync(join(tmpdir(), 'kostbar-anmeldung-herkunft-'));
const previous = new Map(['KONTEN_DB', 'KONTO_SECRET'].map(key => [key, process.env[key]]));
process.env.KONTEN_DB = join(temp, 'konten.db');
process.env.KONTO_SECRET = 'isolierter-herkunftstest-mindestens-32-zeichen';
const { createHandler } = await import('../src/app.js');
const { openDb } = await import('../src/db.js');
const { oeffneKontenDb } = await import('../src/konten.js');
const { kontoAnlegenDb, passwortHashen, appCodeAnlegen } = await import('../src/konto.js');
const gate = { benutzer: 'Testtor', passwort: 'Tor-Testpasswort', secret: 'isoliertes-testtor', tage: 30 };
let server, base, db, konto;

before(async () => {
  const konten = oeffneKontenDb();
  try { konto = kontoAnlegenDb(konten, { name: 'Passwortkonto', passwortHash: passwortHashen('Konto-Testpasswort') }); }
  finally { konten.close(); }
  db = openDb(':memory:');
  server = createServer(createHandler(db, fileURLToPath(new URL('../public', import.meta.url)), { zugang: gate }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  db?.close();
  for (const [key, value] of previous) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  rmSync(temp, { recursive: true, force: true });
});

const post = (path, body, headers = {}) => fetch(base + path, {
  method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
});
const abgewiesen = () => [
  [{ origin: 'https://fremd.example', 'content-type': 'text/plain' }, 403],
  [{ origin: 'https://fremd.example' }, 403],
  [{ 'sec-fetch-site': 'cross-site' }, 403],
  [{ origin: 'null' }, 403],
  [{ origin: base, 'content-type': 'text/plain' }, 415],
];

test('Login setzt bei fremder Herkunft weder Konto- noch Tor-Cookie, auch mit gültigem Passwort', async () => {
  for (const benutzer of ['Passwortkonto', gate.benutzer]) {
    const passwort = benutzer === gate.benutzer ? gate.passwort : 'Konto-Testpasswort';
    for (const [headers, status] of abgewiesen()) {
      const response = await post('/api/zugang/login', { benutzer, passwort }, headers);
      assert.equal(response.status, status);
      assert.deepEqual(response.headers.getSetCookie(), []);
    }
  }
});

test('Passwortlogin erlaubt eigene WebView-Herkunft und native Anfragen ohne Origin', async () => {
  for (const headers of [{ origin: base, 'sec-fetch-site': 'same-origin' }, {}]) {
    const response = await post('/api/zugang/login', { benutzer: konto.slug, passwort: 'Konto-Testpasswort' }, headers);
    assert.equal(response.status, 200);
    assert.match(response.headers.getSetCookie().join(';'), /kostbar_konto=/);
  }
  const response = await post('/api/zugang/login', { benutzer: gate.benutzer, passwort: gate.passwort }, { origin: base });
  assert.equal(response.status, 200);
  assert.match(response.headers.getSetCookie().join(';'), /kostbar_zugang=/);
});

test('Fremde App-Code-Einlösung setzt kein Cookie und verbraucht den gültigen Code nicht', async () => {
  for (const [headers, status] of abgewiesen()) {
    const code = appCodeAnlegen(konto.id);
    const rejected = await post('/api/konto/app-anmelden', { code }, headers);
    assert.equal(rejected.status, status);
    assert.deepEqual(rejected.headers.getSetCookie(), []);
    const accepted = await post('/api/konto/app-anmelden', { code }, { origin: base, 'sec-fetch-site': 'same-origin' });
    assert.equal(accepted.status, 200);
    assert.match(accepted.headers.getSetCookie().join(';'), /kostbar_konto=/);
    assert.equal((await post('/api/konto/app-anmelden', { code })).status, 401);
  }
});

test('Native App-Code-Einlösung ohne Origin setzt weiterhin die Sitzung', async () => {
  const response = await post('/api/konto/app-anmelden', { code: appCodeAnlegen(konto.id) });
  assert.equal(response.status, 200);
  const cookie = response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
  const identity = await (await fetch(base + '/api/konto/ich', { headers: { cookie } })).json();
  assert.equal(identity.angemeldet, true);
  assert.equal(identity.slug, konto.slug);
});
