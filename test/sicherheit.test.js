// Sicherheit der Schreibwege (G5-Review): Eine fremde Webseite im selben Browser darf keine Produkte anlegen,
// keine Blutzuckerwerte eintragen und keine OFF-Uploads auslösen. Schreibende Anfragen müssen JSON sein und
// dürfen nicht von einer fremden Herkunft kommen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as httpRequest } from 'node:http';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { openDb } from '../src/db.js';
import { createHandler } from '../src/app.js';

const pub = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
let srv, base, db;

before(async () => {
  db = openDb(':memory:');
  srv = createServer(createHandler(db, pub));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => srv.close());

const produkt = (barcode) => JSON.stringify({
  barcode, name: 'Sicherheitsprobe', pack_amount: 100, pack_unit: 'g',
  kcal: 100, carbs: 10, protein: 5, fat: 2,
});

const anlegen = (barcode, headers) => fetch(base + '/api/products', {
  method: 'POST', headers, body: produkt(barcode),
});

test('Fremde Herkunft mit einfachem text/plain-Rumpf wird abgewiesen, nichts wird angelegt', async () => {
  const r = await anlegen('4000000000801', { 'content-type': 'text/plain', origin: 'https://boese.example' });
  assert.ok([403, 415].includes(r.status), `Status ${r.status}`);
  assert.equal((await fetch(base + '/api/products/4000000000801')).status, 404, 'kein Produkt angelegt');
});

test('JSON von fremder Herkunft wird abgewiesen, JSON ohne Herkunft (Kommandozeile) erlaubt', async () => {
  const fremd = await anlegen('4000000000802', { 'content-type': 'application/json', origin: 'https://boese.example' });
  assert.equal(fremd.status, 403);
  assert.equal((await fetch(base + '/api/products/4000000000802')).status, 404);

  const eigen = await anlegen('4000000000803', { 'content-type': 'application/json', origin: base });
  assert.equal(eigen.status, 201);
  assert.equal((await fetch(base + '/api/products/4000000000803')).status, 200);

  const ohne = await anlegen('4000000000804', { 'content-type': 'application/json' });
  assert.equal(ohne.status, 201, 'ohne Origin ist ein CLI-Aufruf erlaubt');
});

test('Sec-Fetch-Site: cross-site wird abgewiesen, same-origin erlaubt', async () => {
  const fremd = await anlegen('4000000000805', { 'content-type': 'application/json', 'sec-fetch-site': 'cross-site' });
  assert.equal(fremd.status, 403);
  const eigen = await anlegen('4000000000806', { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' });
  assert.equal(eigen.status, 201);
});

// fetch darf den Host-Kopf nicht setzen; für die DNS-Rebinding-Probe braucht es node:http.
function roh(pfad, { host, method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const q = httpRequest({
      host: '127.0.0.1', port: srv.address().port, path: pfad, method,
      headers: { ...headers, ...(host ? { host } : {}) },
    }, (r) => {
      let text = '';
      r.on('data', d => { text += d; });
      r.on('end', () => resolve({ status: r.statusCode, text }));
    });
    q.on('error', reject);
    if (body) q.write(body);
    q.end();
  });
}

test('Fremder Host-Kopf wird abgewiesen (DNS-Rebinding), eigener Host bleibt erlaubt', async () => {
  // Beim DNS-Rebinding zeigt eine Angreifer-Domain auf 127.0.0.1; Origin und Host stimmen dann überein.
  const lesen = await roh('/api/profile', { host: 'boese.example' });
  assert.equal(lesen.status, 421, 'fremder Host darf nicht lesen');
  const schreiben = await roh('/api/products', {
    host: 'boese.example', method: 'POST',
    headers: { origin: 'http://boese.example', 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
    body: produkt('4000000000807'),
  });
  assert.equal(schreiben.status, 421, 'fremder Host darf nicht schreiben');
  assert.equal((await fetch(base + '/api/products/4000000000807')).status, 404, 'nichts angelegt');

  assert.equal((await roh('/api/profile', { host: `127.0.0.1:${srv.address().port}` })).status, 200);
  assert.equal((await roh('/api/profile', { host: `localhost:${srv.address().port}` })).status, 200);
});

test('Optionaler Passwortschutz: ohne/mit falschem Passwort 401, mit richtigem Passwort 200', async (t) => {
  const geschuetzt = createServer(createHandler(db, pub, { basicAuth: { user: 'mahlzeit', password: 'geheim' } }));
  await new Promise(r => geschuetzt.listen(0, '127.0.0.1', r));
  t.after(() => geschuetzt.close());
  const ziel = `http://127.0.0.1:${geschuetzt.address().port}/api/recipes`;
  const mit = (kopf) => fetch(ziel, { headers: kopf ? { authorization: kopf } : {} });
  const basis = 'Basic ' + Buffer.from('mahlzeit:geheim').toString('base64');

  const ohne = await mit();
  assert.equal(ohne.status, 401);
  assert.match(ohne.headers.get('www-authenticate'), /Basic/);
  assert.equal((await mit('Basic ' + Buffer.from('mahlzeit:falsch').toString('base64'))).status, 401);
  assert.equal((await mit('Basic ' + Buffer.from('boese:geheim').toString('base64'))).status, 401);
  assert.equal((await mit(basis)).status, 200);
});

test('Sicherheits-Kopfzeilen: keine Einbettung, keine Referrer, strikte CSP', async () => {
  const seite = await fetch(base + '/');
  assert.equal(seite.status, 200);
  assert.equal(seite.headers.get('x-frame-options'), 'DENY');
  assert.equal(seite.headers.get('referrer-policy'), 'no-referrer');
  assert.match(seite.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(seite.headers.get('content-security-policy'), /object-src 'none'/);
  assert.match(seite.headers.get('permissions-policy'), /camera=\(self\)/);
  assert.match(seite.headers.get('content-security-policy'), /img-src 'self' data: blob:/);
  const api = await fetch(base + '/api/recipes');
  assert.match(api.headers.get('content-security-policy'), /default-src 'self'/);
});

test('POST /api/recipes/0 wird nicht als Sammlung behandelt', async () => {
  const vorher = (await (await fetch(base + '/api/recipes')).json()).length;
  const r = await fetch(base + '/api/recipes/0', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'Falsch angelegt', role: 'abend', servings: 1, prep_min: 10, ingredients: [] }),
  });
  assert.equal(r.status, 404);
  assert.equal((await (await fetch(base + '/api/recipes')).json()).length, vorher, 'kein Rezept angelegt');
});

test('Lesen bleibt offen; Schreiben mit kaputtem JSON ergibt weiterhin 400', async () => {
  assert.equal((await fetch(base + '/api/recipes')).status, 200);
  const r = await fetch(base + '/api/products', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{kaputt',
  });
  assert.equal(r.status, 400);
});
