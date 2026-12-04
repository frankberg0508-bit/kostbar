import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { openDb } from '../src/db.js';
import { createHandler } from '../src/app.js';

const pub = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
let db, srv, base;

before(async () => {
  db = openDb(':memory:');
  db.prepare("INSERT INTO users(id,name) VALUES (2,'Zweiter lokaler Nutzer')").run();
  srv = createServer(createHandler(db, pub, { clock: () => new Date('2026-11-20T10:00:00Z') }));
  await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${srv.address().port}`;
});

after(() => { srv?.close(); db?.close(); });

async function req(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, text, body: res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null };
}

const switchUser = async (userId) => {
  const res = await req('PUT', '/api/user-context/current', { userId });
  assert.equal(res.status, 200);
  assert.equal(res.body.find(user => user.active).id, userId);
};

test('V3: Ergänzungen, Blutzucker, Einstellungen und Export bleiben je Nutzer getrennt', async () => {
  await switchUser(2);
  const extra = await req('POST', '/api/extras', {
    date: '2026-11-20', mode: 'zusaetzlich', source: 'schnellwahl', key: 'cola',
  });
  assert.equal(extra.status, 201, extra.text);
  const reading = await req('POST', '/api/glucose', {
    value: 120, unit: 'mg/dl', occasion: 'sonst', measured_at: '2026-11-20T09:30',
  });
  assert.equal(reading.status, 201, reading.text);
  const settings = await req('PUT', '/api/glucose/settings', {
    post_meal_max: 160, fasting_min: 80, fasting_max: 120, unit: 'mmol/l',
  });
  assert.equal(settings.status, 200, settings.text);

  await switchUser(1);
  assert.deepEqual((await req('GET', '/api/extras?date=2026-11-20')).body.extras, []);
  assert.equal((await req('DELETE', `/api/extras/${extra.body.extra.id}`)).status, 404);
  assert.deepEqual((await req('GET', '/api/glucose')).body.letzte, []);
  assert.equal((await req('DELETE', `/api/glucose/${reading.body.reading.id}`)).status, 404);
  assert.equal((await req('GET', '/api/glucose/settings')).body.post_meal_max, 180);
  const csv = await req('GET', '/api/glucose/export.csv');
  assert.equal(csv.status, 200);
  assert.doesNotMatch(csv.text, /20\.11\.2026;09:30/);

  await switchUser(2);
  assert.equal((await req('GET', '/api/extras?date=2026-11-20')).body.extras[0].title, 'Glas Cola');
  assert.equal((await req('GET', '/api/glucose')).body.letzte[0].measured_at, '2026-11-20T09:30');
  assert.equal((await req('GET', '/api/glucose/settings')).body.post_meal_max, 160);
  assert.match((await req('GET', '/api/glucose/export.csv')).text, /20\.11\.2026;09:30/);
});

test('V3: eigene Lebensmittel und geplante Einträge bleiben beim aktiven lokalen Nutzer', async () => {
  await switchUser(2);
  const food = await req('POST', '/api/foods', {
    name: 'Eigene Probe', nutrition: { kcal: 30, carbs: 5, fat: 0, protein: 1 },
    user_id: 1,
  });
  assert.equal(food.status, 201, food.text);
  const payload = { date: '2026-11-22', status: 'planned', source_type: 'custom', source_id: food.body.source_id, amount: 100, unit: 'g' };
  const entry = await req('POST', '/api/diary', payload);
  assert.equal(entry.status, 201, entry.text);

  await switchUser(1);
  assert.deepEqual((await req('GET', '/api/foods?type=custom')).body.items, []);
  assert.deepEqual((await req('GET', '/api/diary?date=2026-11-22')).body.planned_entries, []);
  assert.equal((await req('POST', '/api/diary', payload)).status, 404);
  assert.equal((await req('PATCH', '/api/diary/' + entry.body.id, { status: 'eaten' })).status, 404);
});
