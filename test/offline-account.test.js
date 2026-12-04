import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';

const temp = await mkdtemp(join(tmpdir(), 'kostbar-offline-account-'));
const previous = new Map(['KONTEN_DB', 'KONTO_SECRET'].map(key => [key, process.env[key]]));
process.env.KONTEN_DB = join(temp, 'konten.db');
process.env.KONTO_SECRET = 'offline-account-test-secret-mindestens-32-zeichen';
const { createHandler } = await import('../src/app.js');
const { openDb } = await import('../src/db.js');
const { oeffneKontenDb } = await import('../src/konten.js');
const { kontoAnlegenDb, sitzungCookie } = await import('../src/konto.js');
const publicDir = fileURLToPath(new URL('../public', import.meta.url));
let db, localServer, accountServer, localBase, accountBase, cookies;

before(async () => {
  db = openDb(':memory:');
  db.prepare("INSERT INTO users(id,name) VALUES (2,'Zweites Testprofil')").run();
  const konten = oeffneKontenDb();
  try {
    cookies = ['Erstes Testkonto', 'Zweites Testkonto'].map(name => {
      const account = kontoAnlegenDb(konten, { name });
      const session = sitzungCookie(account.id);
      return `${session.name}=${session.value}`;
    });
  } finally { konten.close(); }
  localServer = createServer(createHandler(db, publicDir));
  accountServer = createServer(createHandler(db, publicDir, {
    zugang: { benutzer: 'test', passwort: 'test-password', secret: 'test-gate-secret', tage: 30 },
  }));
  await Promise.all([localServer, accountServer].map(server => new Promise(resolve => server.listen(0, '127.0.0.1', resolve))));
  localBase = `http://127.0.0.1:${localServer.address().port}`;
  accountBase = `http://127.0.0.1:${accountServer.address().port}`;
});

after(async () => {
  await Promise.all([localServer, accountServer].map(server => new Promise(resolve => server.close(resolve))));
  db.close();
  for (const [key, value] of previous) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await rm(temp, { recursive: true, force: true });
});

const entry = { date: '2026-11-29', role: 'snack', source_type: 'manual', title: 'Offline-Test', amount: 1, unit: 'portion', nutrition: { kcal: 100, carbs: 20, protein: 1, fat: 1 } };
const write = (account, cookie) => ({
  method: 'POST', headers: { 'content-type': 'application/json', 'X-Kostbar-Expected-Account': account, ...(cookie ? { cookie } : {}) },
  body: JSON.stringify(entry),
});

test('Backend weist Offline-Schreiben und Duplikatlesen unter anderem Konto vor DB-Zugriff ab', async () => {
  const headers = { cookie: cookies[1], 'X-Kostbar-Expected-Account': '1' };
  for (const path of ['/api/konto/ich', '/api/diary?date=2026-11-29']) {
    const response = await fetch(accountBase + path, { headers });
    assert.equal(response.status, 403);
    assert.equal(response.headers.get('X-Kostbar-Account'), '2');
  }
  const response = await fetch(accountBase + '/api/diary', write('1', cookies[1]));
  assert.equal(response.status, 403);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM nutrition_entries').get().n, 0);
  const own = await fetch(accountBase + '/api/konto/ich', { headers: { cookie: cookies[0], 'X-Kostbar-Expected-Account': '1' } });
  assert.equal(own.status, 200);
  assert.equal((await own.json()).accountKey, '1');
  const expired = await fetch(accountBase + '/api/konto/ich', { headers: { 'X-Kostbar-Expected-Account': '1' } });
  assert.equal(expired.status, 403);
});

test('Einzelplatzbetrieb trennt auch lokale Nutzer beim Offline-Replay', async () => {
  const identity = await fetch(localBase + '/api/konto/ich');
  assert.equal((await identity.json()).accountKey, 'lokal:1');
  const changed = await fetch(localBase + '/api/user-context/current', {
    method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ userId: 2 }),
  });
  assert.equal(changed.status, 200);
  assert.equal((await fetch(localBase + '/api/diary', write('lokal:1'))).status, 403);
  const saved = await fetch(localBase + '/api/diary', write('lokal:2'));
  assert.equal(saved.status, 201, await saved.clone().text());
  assert.equal(db.prepare('SELECT user_id FROM nutrition_entries').get().user_id, 2);
});
