import test, { before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const temp = mkdtempSync(join(tmpdir(), 'kostbar-einladungen-limit-'));
const envKeys = ['KOSTBAR_USER_ROOT', 'KONTEN_DB', 'KONTO_SECRET', 'EINLADUNG_KONTO', 'CHAT_LIMIT', 'DATA_DIR'];
const previous = new Map(envKeys.map(key => [key, process.env[key]]));
process.env.KOSTBAR_USER_ROOT = join(temp, 'User');
process.env.KONTEN_DB = join(temp, 'konten.db');
process.env.KONTO_SECRET = 'einladungen-limit-test-secret-mindestens-32-zeichen';
process.env.CHAT_LIMIT = '120';
process.env.DATA_DIR = temp;
writeFileSync(join(temp, 'verwalter.txt'), 'admin\n');
delete process.env.EINLADUNG_KONTO;

// Die Pfade werden beim Modulimport festgelegt und müssen vorher isoliert sein.
const { createHandler } = await import('../src/app.js');
const { openDb } = await import('../src/db.js');
const { oeffneKontenDb } = await import('../src/konten.js');
const { sitzungCookie } = await import('../src/konto.js');
const { CHAT_LIMIT } = await import('../src/chat-limit.js');
const HEUTE = '2026-11-30';
const konten = [
  { id: 17, name: 'Verwaltung', slug: 'admin', benutzt: 1 },
  { id: 42, name: 'Alex', slug: 'alex-eins', benutzt: 2 },
  { id: 84, name: 'Alex', slug: 'alex-zwei', benutzt: 0 },
  { id: 105, name: 'Gesperrt', slug: 'gesperrt', benutzt: 0, gesperrt: 1 },
];
const [admin, ziel, gleichnamig, gesperrt] = konten;
const cookies = new Map();
let server, base, standardDb;
const datenPfad = konto => join(process.env.KOSTBAR_USER_ROOT, konto.slug, 'daten.db');
const limitPfad = konto => `/api/einladungen/konten/${konto.id}/ki-limit`;

async function req(method, path, konto = admin, body, extraHeaders = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(konto ? { cookie: cookies.get(konto.id) } : {}),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...extraHeaders,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, text, body: text ? JSON.parse(text) : null };
}

async function stand(konto) {
  const response = await req('GET', '/api/chat/limit', konto);
  assert.equal(response.status, 200, response.text);
  return response.body;
}

before(async () => {
  const zentral = oeffneKontenDb();
  try {
    const insert = zentral.prepare('INSERT INTO konten(id,name,slug,passwort_hash,gesperrt) VALUES (?,?,?,?,?)');
    for (const konto of konten) {
      insert.run(konto.id, konto.name, konto.slug, '', konto.gesperrt ?? 0);
      const cookie = sitzungCookie(konto.id);
      cookies.set(konto.id, `${cookie.name}=${cookie.value}`);
      const db = openDb(datenPfad(konto));
      db.close();
    }
  } finally { zentral.close(); }
  standardDb = openDb(':memory:');
  server = createServer(createHandler(standardDb, fileURLToPath(new URL('../public', import.meta.url)), {
    kontoPflicht: true, clock: () => new Date(`${HEUTE}T10:00:00Z`),
  }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(() => {
  delete process.env.EINLADUNG_KONTO;
  for (const konto of konten) {
    const db = openDb(datenPfad(konto));
    try {
      db.prepare("DELETE FROM settings WHERE key='chat.limit'").run();
      db.exec('DELETE FROM chat_nutzung');
      db.prepare('INSERT INTO chat_nutzung(datum,anzahl) VALUES (?,?)').run(HEUTE, konto.benutzt);
    } finally { db.close(); }
  }
});

after(async () => {
  try {
    if (base) {
      // Der Handler hält persönliche Datenbanken offen. Die reguläre Kontolöschung
      // schließt diese Verbindungen auch unter Windows vor dem Temp-Verzeichnisabbau.
      const zentral = oeffneKontenDb();
      try { zentral.exec('UPDATE konten SET gesperrt=0'); }
      finally { zentral.close(); }
      for (const konto of konten) await req('DELETE', '/api/konto', konto, {});
    }
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    standardDb?.close();
    try { rmSync(temp, { recursive: true, force: true }); }
    finally {
      for (const [key, value] of previous) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  }
});

test('Einladungsverlauf bleibt erhalten und nennt aktive Konten mit eindeutiger ID und Slug', async () => {
  const leer = await req('GET', '/api/einladungen');
  assert.equal(leer.status, 200, leer.text);
  assert.deepEqual(leer.body.einladungen, []);
  assert.equal(leer.body.konten.length, 3);
  const neu = await req('POST', '/api/einladungen', admin, { name: 'Neue Einladung' });
  assert.equal(neu.status, 201, neu.text);
  const response = await req('GET', '/api/einladungen');
  assert.equal(response.status, 200, response.text);
  assert.equal(response.body.stunden, 24);
  const einladung = response.body.einladungen.find(e => e.token === neu.body.token);
  assert.equal(einladung.name, 'Neue Einladung');
  assert.equal(einladung.status, 'offen');
  assert.ok(einladung.gueltig_bis);
  assert.deepEqual(response.body.konten.map(k => ({ id: k.id, name: k.name, slug: k.slug, ki_limit: k.ki_limit }))
    .sort((a, b) => a.id - b.id), konten.filter(k => !k.gesperrt)
    .map(k => ({ id: k.id, name: k.name, slug: k.slug, ki_limit: CHAT_LIMIT })));
  const weg = await req('DELETE', `/api/einladungen/${neu.body.token}`, admin, {});
  assert.equal(weg.status, 200, weg.text);
});

test('Anonyme und normale Konten dürfen weder Limits lesen noch ändern', async () => {
  for (const [konto, erwartet] of [[null, 401], [ziel, 403], [gleichnamig, 403]]) {
    assert.equal((await req('GET', '/api/einladungen', konto)).status, erwartet);
    assert.equal((await req('PUT', limitPfad(ziel), konto, { limit: 3 })).status, erwartet);
    assert.equal((await req('PUT', limitPfad(admin), konto, { limit: 3 })).status, erwartet);
  }
  assert.deepEqual(await stand(ziel), { limit: CHAT_LIMIT, benutzt: 2, rest: CHAT_LIMIT - 2 });
});

test('EINLADUNG_KONTO bestimmt weiterhin das Verwaltungskonto', async () => {
  process.env.EINLADUNG_KONTO = gleichnamig.slug;
  try {
    assert.equal((await req('GET', '/api/einladungen', admin)).status, 403);
    assert.equal((await req('PUT', limitPfad(ziel), admin, { limit: 4 })).status, 403);
    assert.equal((await req('GET', '/api/einladungen', gleichnamig)).status, 200);
    const response = await req('PUT', limitPfad(ziel), gleichnamig, { limit: 4 });
    assert.equal(response.status, 200, response.text);
    assert.deepEqual(response.body, { konto_id: ziel.id, limit: 4, benutzt: 2, rest: 2 });
  } finally { delete process.env.EINLADUNG_KONTO; }
});

test('Admin ändert das eigene Limit in seiner persönlichen Datenbank', async () => {
  const response = await req('PUT', limitPfad(admin), admin, { limit: 7 });
  assert.equal(response.status, 200, response.text);
  assert.deepEqual(response.body, { konto_id: admin.id, limit: 7, benutzt: 1, rest: 6 });
  assert.deepEqual(await stand(admin), { limit: 7, benutzt: 1, rest: 6 });
  assert.equal((await stand(ziel)).limit, CHAT_LIMIT);
  assert.equal(standardDb.prepare("SELECT value FROM settings WHERE key='chat.limit'").get(), undefined);
});

test('Fremdes Konto wird über die kanonische ID getroffen und gleiche Anzeigenamen bleiben getrennt', async () => {
  const response = await req('PUT', limitPfad(gleichnamig), admin, {
    limit: 13, konto_id: ziel.id, slug: ziel.slug, name: ziel.name,
  });
  assert.equal(response.status, 200, response.text);
  assert.deepEqual(response.body, { konto_id: gleichnamig.id, limit: 13, benutzt: 0, rest: 13 });
  assert.deepEqual(await stand(gleichnamig), { limit: 13, benutzt: 0, rest: 13 });
  assert.deepEqual(await stand(ziel), { limit: CHAT_LIMIT, benutzt: 2, rest: CHAT_LIMIT - 2 });
  assert.equal((await stand(admin)).limit, CHAT_LIMIT);
  const db = openDb(datenPfad(gleichnamig));
  try { assert.equal(db.prepare("SELECT value FROM settings WHERE key='chat.limit'").get().value, '13'); }
  finally { db.close(); }
  const liste = await req('GET', '/api/einladungen');
  assert.equal(liste.body.konten.find(k => k.id === gleichnamig.id).ki_limit, 13);
  assert.equal(liste.body.konten.find(k => k.id === ziel.id).ki_limit, CHAT_LIMIT);
});

test('Senken, Null und Erhöhen erhalten den Tagesverbrauch des Zielkontos', async () => {
  for (const [limit, rest] of [[1, 0], [0, 0], [9, 7], [100000, 99998]]) {
    const response = await req('PUT', limitPfad(ziel), admin, { limit });
    assert.equal(response.status, 200, response.text);
    assert.deepEqual(response.body, { konto_id: ziel.id, limit, benutzt: 2, rest });
    assert.deepEqual(await stand(ziel), { limit, benutzt: 2, rest });
    assert.deepEqual(await stand(gleichnamig), { limit: CHAT_LIMIT, benutzt: 0, rest: CHAT_LIMIT });
    assert.deepEqual(await stand(admin), { limit: CHAT_LIMIT, benutzt: 1, rest: CHAT_LIMIT - 1 });
  }
});

test('Ungültige Eingaben werden mit 400 abgelehnt und ändern keinen gespeicherten Wert', async () => {
  assert.equal((await req('PUT', limitPfad(ziel), admin, { limit: 8 })).status, 200);
  for (const body of [{}, null, [], { limit: null }, { limit: '5' }, { limit: true },
    { limit: false }, { limit: -1 }, { limit: 1.5 }, { limit: 100001 }, { limit: [] }, { limit: {} }]) {
    const response = await req('PUT', limitPfad(ziel), admin, body);
    assert.equal(response.status, 400, JSON.stringify({ body, response }));
    assert.deepEqual(await stand(ziel), { limit: 8, benutzt: 2, rest: 6 });
  }
});

test('Fehlende und gesperrte Zielkonten liefern 404', async () => {
  for (const id of [999999, gesperrt.id]) {
    const response = await req('PUT', `/api/einladungen/konten/${id}/ki-limit`, admin, { limit: 4 });
    assert.equal(response.status, 404, response.text);
  }
  assert.equal((await stand(admin)).limit, CHAT_LIMIT);
  assert.equal((await stand(ziel)).limit, CHAT_LIMIT);
});

test('Limitroute akzeptiert ausschließlich PUT', async () => {
  for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) {
    const response = await req(method, limitPfad(ziel), admin, method === 'GET' ? undefined : { limit: 4 });
    assert.equal(response.status, 405, `${method} ${response.text}`);
  }
  assert.equal((await stand(ziel)).limit, CHAT_LIMIT);
});

test('Fremde Herkunft und Cross-Site-Aufrufe werden vor dem Schreiben abgewehrt', async () => {
  for (const headers of [{ origin: 'https://fremd.example' }, { 'sec-fetch-site': 'cross-site' }]) {
    const response = await req('PUT', limitPfad(ziel), admin, { limit: 4 }, headers);
    assert.equal(response.status, 403, response.text);
    assert.deepEqual(await stand(ziel), { limit: CHAT_LIMIT, benutzt: 2, rest: CHAT_LIMIT - 2 });
  }
});
