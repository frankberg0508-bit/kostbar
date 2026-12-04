import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { openDb } from '../src/db.js';
import { createHandler } from '../src/app.js';
import { seedRecipes } from '../src/seed.js';
import { SEED } from '../src/seed-data.js';
import { validateRecipe } from '../src/recipes.js';

const pub = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
let srv, base, db;
before(async () => {
  db = openDb(':memory:');
  srv = createServer(createHandler(db, pub));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => srv.close());
const j = (path, opt) => fetch(base + path, opt);
const body = (o) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(o) });

test('A1.8 Seed ist idempotent und alle Startrezepte sind gültig', () => {
  for (const r of SEED) assert.deepEqual(validateRecipe(r), [], r.title);
  const a = seedRecipes(db), b = seedRecipes(db);
  assert.equal(a.added, SEED.length);
  assert.equal(b.added, 0);
  assert.equal(b.total, SEED.length);
});

test('API: Liste, Anlegen (201), Lesen, Ändern, Löschen, 404/400', async () => {
  const list = await (await j('/api/recipes')).json();
  assert.equal(list.length, SEED.length);
  const neu = { title: 'Test', role: 'snack', category: 'X', prep_min: 1, servings: 1, kcal: 100, carbs: 5, protein: 5, fat: 5, nutrition_source: 'schaetzung', ingredients: [], steps: [] };
  const c = await j('/api/recipes', body(neu));
  assert.equal(c.status, 201);
  const made = await c.json();
  assert.equal(made.estimated, true);
  const put = await j(`/api/recipes/${made.id}`, { ...body({ ...neu, title: 'Test2' }), method: 'PUT' });
  assert.equal((await put.json()).title, 'Test2');
  assert.equal((await j(`/api/recipes/${made.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await j(`/api/recipes/${made.id}`)).status, 404);
  const bad = await j('/api/recipes', body({ ...neu, title: '' }));
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).errors[0].field, 'title');
  assert.equal((await j('/api/recipes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{kaputt' })).status, 400);
});

test('API: Suche per Query-String', async () => {
  const r = await (await j('/api/recipes?q=lachs')).json();
  assert.equal(r.length, 1);
  assert.equal((await (await j('/api/recipes?role=mittag')).json()).length, 4);
});

test('A1.7 PWA-Dateien und Oberfläche werden ausgeliefert, Pfadausbruch wird abgewehrt', async () => {
  const idx = await j('/');
  assert.equal(idx.status, 200);
  assert.match(await idx.text(), /<title>Kostbar<\/title>/);
  const man = await j('/manifest.webmanifest');
  assert.equal(man.status, 200);
  const m = await man.json();
  assert.equal(m.display, 'standalone'); assert.equal(m.lang, 'de');
  assert.equal(m.name, 'Kostbar'); assert.equal(m.short_name, 'Kostbar');
  assert.equal((await j('/sw.js')).status, 200);
  assert.equal((await j('/app.js')).status, 200);
  // rohe Anfrage, damit der Client den Pfad nicht vorher normalisiert
  const roh = (path) => new Promise((res) => {
    const s = net.connect(srv.address().port, '127.0.0.1', () => s.write(`GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${srv.address().port}\r\nConnection: close\r\n\r\n`));
    let d = ''; s.on('data', c => d += c); s.on('end', () => res(d));
  });
  for (const p of ['/..%2fpackage.json', '/..%2f..%2fserver.js', '/%2e%2e%2fpackage.json']) {
    const a = await roh(p);
    assert.match(a, /^HTTP\/1\.1 (403|404)/, p);
    assert.doesNotMatch(a, /"name": "mahlzeit"|createServer/, p);
  }
});
