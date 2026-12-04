import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const temp = mkdtempSync(join(tmpdir(), 'kostbar-registrierung-sicherheit-'));
const envKeys = ['KOSTBAR_USER_ROOT', 'KONTEN_DB', 'KONTO_SECRET'];
const previous = new Map(envKeys.map(key => [key, process.env[key]]));
process.env.KOSTBAR_USER_ROOT = join(temp, 'User');
process.env.KONTEN_DB = join(temp, 'konten.db');
process.env.KONTO_SECRET = 'isolierter-registrierungstest-mindestens-32-zeichen';

const { createHandler } = await import('../src/app.js');
const { openDb } = await import('../src/db.js');
const { oeffneKontenDb } = await import('../src/konten.js');
const { einladungAnlegen, einladungPruefen, kontoAnlegenDb, passwortHashen, passwortPruefen } = await import('../src/konto.js');
const gate = { benutzer: 'test-tor', passwort: 'test-tor-passwort', secret: 'isoliertes-test-tor', tage: 30 };
let server, base, standardDb;

function kontenLesen() {
  const db = oeffneKontenDb();
  try { return db.prepare('SELECT * FROM konten ORDER BY id').all(); }
  finally { db.close(); }
}

function bestehendesKonto(name, { hash = '', ordner = true, gesperrt = false } = {}) {
  const db = oeffneKontenDb();
  let konto;
  try {
    konto = kontoAnlegenDb(db, { name, email: `${name.toLowerCase().replace(/ /g, '-')}@example.test`,
      passwortHash: hash, googleSub: `google-${name}` });
    if (gesperrt) db.prepare('UPDATE konten SET gesperrt=1 WHERE id=?').run(konto.id);
  } finally { db.close(); }
  if (ordner) {
    mkdirSync(join(process.env.KOSTBAR_USER_ROOT, konto.slug), { recursive: true });
    writeFileSync(join(process.env.KOSTBAR_USER_ROOT, konto.slug, 'bestand.txt'), 'Persönliche Bestandsdaten');
  }
  return kontenLesen().find(row => row.id === konto.id);
}

async function registrieren(token, name, { headers = {}, passwort = 'Neues Testpasswort' } = {}) {
  return fetch(base + '/api/konto/registrieren', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ token, name, passwort, wiederholung: passwort }),
  });
}

before(async () => {
  mkdirSync(join(process.env.KOSTBAR_USER_ROOT, '.template'), { recursive: true });
  standardDb = openDb(':memory:');
  server = createServer(createHandler(standardDb, fileURLToPath(new URL('../public', import.meta.url)), {
    zugang: gate, kontoPflicht: true,
  }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  standardDb?.close();
  for (const [key, value] of previous) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  rmSync(temp, { recursive: true, force: true });
});

test('neues Passwortkonto wird angelegt, angemeldet und verbraucht die Einladung einmal', async () => {
  const invite = einladungAnlegen({ name: 'Neues Konto' });
  const response = await registrieren(invite.token, 'Neues Konto');
  assert.equal(response.status, 201, await response.clone().text());
  const cookie = response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
  const identity = await (await fetch(base + '/api/konto/ich', { headers: { cookie } })).json();
  assert.equal(identity.angemeldet, true);
  assert.equal(identity.slug, 'neues-konto');
  const konto = kontenLesen().find(row => row.slug === 'neues-konto');
  assert.equal(passwortPruefen(konto.passwort_hash, 'Neues Testpasswort'), true);
  assert.equal(einladungPruefen(invite.token), null);
  assert.equal(existsSync(join(process.env.KOSTBAR_USER_ROOT, konto.slug, 'daten.db')), true);
  const replay = await registrieren(invite.token, 'Noch ein Konto');
  assert.equal(replay.status, 400);
  assert.equal(replay.headers.getSetCookie().length, 0);
  assert.equal(kontenLesen().some(row => row.slug === 'noch-ein-konto'), false);
  const login = await fetch(base + '/api/zugang/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ benutzer: 'neues-konto', passwort: 'Neues Testpasswort' }),
  });
  assert.equal(login.status, 200);
  assert.match(login.headers.getSetCookie().join(';'), /kostbar_konto=/);
});

test('fremde Einladung übernimmt weder ein Google-Konto noch dessen persönliche Dateien', async () => {
  const opfer = bestehendesKonto('Google Opfer');
  const invite = einladungAnlegen({ name: 'Anderer neuer Benutzer' });
  const vorher = kontenLesen();
  const response = await registrieren(invite.token, opfer.name);
  assert.equal(response.status, 409);
  assert.equal(response.headers.getSetCookie().length, 0);
  assert.deepEqual(kontenLesen(), vorher);
  assert.ok(einladungPruefen(invite.token));
  assert.equal(readFileSync(join(process.env.KOSTBAR_USER_ROOT, opfer.slug, 'bestand.txt'), 'utf8'), 'Persönliche Bestandsdaten');
});

test('auch gleichnamige Einladungen dürfen bestehende Google-Konten nicht mit einem Passwort verknüpfen', async () => {
  const opfer = bestehendesKonto('Gleichnamiges Googlekonto');
  const invite = einladungAnlegen({ name: opfer.name });
  const vorher = kontenLesen();
  const response = await registrieren(invite.token, opfer.name);
  assert.equal(response.status, 409);
  assert.equal(response.headers.getSetCookie().length, 0);
  assert.deepEqual(kontenLesen(), vorher);
  assert.ok(einladungPruefen(invite.token));
});

test('bestehende Passwortkonten behalten ihren Hash und einen fehlenden Ordner unverändert', async () => {
  const opfer = bestehendesKonto('Passwort Opfer', { hash: passwortHashen('Bisheriges Testpasswort'), ordner: false });
  const invite = einladungAnlegen();
  const vorher = kontenLesen();
  const response = await registrieren(invite.token, opfer.name);
  assert.equal(response.status, 409);
  assert.equal(response.headers.getSetCookie().length, 0);
  assert.deepEqual(kontenLesen(), vorher);
  assert.equal(existsSync(join(process.env.KOSTBAR_USER_ROOT, opfer.slug)), false);
  assert.ok(einladungPruefen(invite.token));
});

test('gesperrte Konten und alte Google-Platzhalter werden nicht übernommen', async () => {
  const legacy = bestehendesKonto('Altes Googlekonto');
  const db = oeffneKontenDb();
  try { db.prepare('UPDATE konten SET passwort_hash=? WHERE id=?').run('google:legacy-sub', legacy.id); }
  finally { db.close(); }
  const gesperrt = bestehendesKonto('Gesperrtes Konto', { gesperrt: true });
  for (const opfer of [legacy, gesperrt]) {
    const invite = einladungAnlegen();
    const vorher = kontenLesen();
    const response = await registrieren(invite.token, opfer.name);
    assert.equal(response.status, 409);
    assert.equal(response.headers.getSetCookie().length, 0);
    assert.deepEqual(kontenLesen(), vorher);
    assert.ok(einladungPruefen(invite.token));
  }
});

test('verwaiste Benutzerordner werden nicht mit einem fremden Konto verknüpft', async () => {
  const ordner = join(process.env.KOSTBAR_USER_ROOT, 'verwaister-bestand');
  mkdirSync(ordner);
  writeFileSync(join(ordner, 'bestand.txt'), 'Nicht übernehmen');
  const invite = einladungAnlegen();
  const vorher = kontenLesen();
  const response = await registrieren(invite.token, 'Verwaister Bestand');
  assert.equal(response.status, 409);
  assert.equal(response.headers.getSetCookie().length, 0);
  assert.deepEqual(kontenLesen(), vorher);
  assert.equal(readFileSync(join(ordner, 'bestand.txt'), 'utf8'), 'Nicht übernehmen');
  assert.ok(einladungPruefen(invite.token));
});

test('abgelaufene Einladungen erzeugen weder Konto noch Sitzung', async () => {
  const invite = einladungAnlegen();
  const db = oeffneKontenDb();
  try { db.prepare("UPDATE einladungen SET gueltig_bis='2000-01-01 00:00:00' WHERE token=?").run(invite.token); }
  finally { db.close(); }
  const vorher = kontenLesen();
  const response = await registrieren(invite.token, 'Abgelaufenes Konto');
  assert.equal(response.status, 400);
  assert.equal(response.headers.getSetCookie().length, 0);
  assert.deepEqual(kontenLesen(), vorher);
  assert.equal(existsSync(join(process.env.KOSTBAR_USER_ROOT, 'abgelaufenes-konto')), false);
});

test('parallele Registrierungen können dieselbe Einladung nur einmal benutzen', async () => {
  const invite = einladungAnlegen();
  const responses = await Promise.all(['Paralleles Konto Eins', 'Paralleles Konto Zwei']
    .map(name => registrieren(invite.token, name)));
  assert.deepEqual(responses.map(response => response.status).sort(), [201, 400]);
  assert.equal(kontenLesen().filter(row => row.slug.startsWith('paralleles-konto-')).length, 1);
});

test('Registrierung weist fremde Herkunft und einfache Text-POSTs vor dem Anlegen ab', async () => {
  const invite = einladungAnlegen();
  const vorher = kontenLesen();
  for (const [headers, erwartet] of [
    [{ origin: 'https://fremd.example' }, 403],
    [{ 'sec-fetch-site': 'cross-site' }, 403],
    [{ 'content-type': 'text/plain' }, 415],
  ]) {
    const response = await registrieren(invite.token, 'Fremde Herkunft', { headers });
    assert.equal(response.status, erwartet);
    assert.equal(response.headers.getSetCookie().length, 0);
    assert.deepEqual(kontenLesen(), vorher);
    assert.ok(einladungPruefen(invite.token));
  }
});
