import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS, openDb } from '../src/db.js';
import { createHandler } from '../src/app.js';

const profile = { height_cm: 180, weight_kg: 80, age: 40, sex: 'm', activity: 'wenig', goal: 'halten', diabetes: 'kein' };

async function api(t, db, dataDir, now = new Date(2026, 10, 21, 12)) {
  const server = createServer(createHandler(db, fileURLToPath(new URL('../public', import.meta.url)), {
    clock: () => now,
  }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
    if (dataDir) rmSync(dataDir, { recursive: true, force: true });
  });
  return async (path, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, body === undefined ? {} : {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
}

test('Migration 17 erhält vorhandene Präferenzen und ergänzt Listen und unbekannte Allergenangaben', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kostbar-profile-'));
  try {
    const path = join(dir, 'old.db');
    let db = new DatabaseSync(path);
    for (const migration of MIGRATIONS.slice(0, 16)) {
      if (typeof migration === 'function') migration(db);
      else db.exec(migration);
    }
    db.exec(`PRAGMA user_version = 16;
             INSERT INTO recipes(title) VALUES ('Altbestand');
             INSERT INTO users(id,name) VALUES (2,'Altprofil');
             INSERT INTO user_profiles(user_id,data_json) VALUES (2,'{}');`);
    db.prepare('UPDATE user_profiles SET data_json=? WHERE user_id=1').run(JSON.stringify({ ...profile, dislikes: ['fisch'] }));
    db.close();

    db = openDb(path);
    try {
      assert.equal(db.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
      const saved = db.prepare('SELECT data_json FROM user_profiles WHERE user_id=1').get();
      const { weight_kg, ...ohneGewicht } = profile;
      assert.deepEqual(JSON.parse(saved.data_json), { ...ohneGewicht, dislikes: ['fisch'], allergies: [], conditions: [] });
      assert.deepEqual(JSON.parse(db.prepare('SELECT data_json FROM user_profiles WHERE user_id=2').get().data_json),
        { allergies: [], dislikes: [], conditions: [] });
      assert.equal(db.prepare('SELECT allergens_json FROM recipes').get().allergens_json, null);
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Profil liefert Standardlisten, speichert Freitext und Schlüssel und lehnt ungültige Listen ab', async t => {
  const request = await api(t, openDb());
  const first = (await request('/api/profile')).body;
  assert.equal(first.profile, null);
  assert.deepEqual([first.allergies, first.dislikes, first.conditions], [[], [], []]);
  const invalid = await request('/api/profile', { ...profile, allergies: ['banane'], dislikes: [42], conditions: ['Diabetes Typ 2'] });
  assert.equal(invalid.status, 400);
  assert.deepEqual(invalid.body.errors.map(error => error.field), ['dislikes', 'conditions']);

  const saved = await request('/api/profile', {
    ...profile, allergies: ['milch', 'milch'], dislikes: [' Rote Paprika '], conditions: ['diabetes'],
  });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.profile.allergies, ['milch']);
  assert.deepEqual(saved.body.profile.dislikes, ['Rote Paprika']);
  assert.deepEqual(saved.body.profile.conditions, ['diabetes']);
  assert.deepEqual((await request('/api/profile')).body.profile, saved.body.profile);
  assert.deepEqual((await request('/api/profile', profile)).body.profile.allergies, ['milch']);
  assert.deepEqual((await request('/api/profile', { ...profile, allergies: [] })).body.profile.allergies, []);
});

test('Vorschläge verwenden den ausgewählten Tag, begrenzen Treffer und filtern Allergene', async t => {
  const { db, dataDir } = temporaryDatabase();
  db.exec(`INSERT INTO users(id,name) VALUES (2,'Andere Person');
    INSERT INTO nutrition_entries(user_id,date,role,source_type,title,amount,unit,kcal,carbs,protein,fat,fiber) VALUES
      (1,'2026-11-21','mittag','manual','Tagesverzehr',1,'portion',1700,150,60,50,12),
      (1,'2026-11-20','mittag','manual','Anderer Tag',1,'portion',2001,10,1,0,1),
      (2,'2026-11-21','mittag','manual','Andere Person',1,'portion',300,10,1,0,1);
    INSERT INTO recipes(id,title,kcal,carbs,protein,fat,allergens_json) VALUES
      (1,'Linsensalat',220,25,20,5,'[]'),
      (2,'Gemüsepfanne',200,15,15,8,'[]'),
      (3,'Milchsuppe',240,20,20,8,'["milch"]'),
      (4,'Große Portion',500,70,20,15,'[]');
    INSERT INTO recipe_ingredients(recipe_id,pos,name) VALUES (2,0,'Rote Paprika');
    INSERT INTO products(barcode,name,kcal,carbs,protein,fat,fiber,allergens_json) VALUES
      ('12345678','Kichererbsen',140,14,8,4,6,'[]'),
      ('12345679','Fertigprodukt',250,20,15,9,2,NULL),
      ('12345680','Altprodukt',230,20,15,9,2,'ungültig');`);
  const request = await api(t, db, dataDir);
  const result = await request('/api/suggestions?date=2026-11-21');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.remaining, { kcal: 300, carbs: 50, protein: 30, fat: 43, fiber: 18 });
  assert.equal(result.body.date, '2026-11-21');
  assert.ok(result.body.items.some(item => item.name === 'Fertigprodukt' && /Allergenangaben fehlen/.test(item.reason)));
  assert.ok(result.body.items.every(item => item.kcal <= 300));
  assert.equal((await request('/api/suggestions?limit=1')).body.items.length, 1);
  const exhausted = await request('/api/suggestions?date=2026-11-20');
  assert.equal(exhausted.body.remaining.kcal, -1);
  assert.deepEqual(exhausted.body.items, []);
  assert.equal(exhausted.body.empty_reason, 'budget');
  for (const query of ['time=', 'time=8:00', 'time=24:00', 'time=12:60', 'date=', 'date=2026-2-03', 'date=2026-02-30', 'limit=', 'limit=0', 'limit=1.5', 'limit=1e1', 'limit=51']) {
    const response = await request('/api/suggestions?' + query);
    assert.equal(response.status, 400, query);
    assert.equal(response.body.errors[0].field, query.split('=')[0]);
  }
  assert.equal((await request('/api/suggestions?date=2028-02-29&limit=50')).status, 200);

  assert.equal((await request('/api/profile', { ...profile, allergies: ['milch'], dislikes: ['rote paprika'] })).status, 200);
  db.prepare('UPDATE recipes SET kcal=9999 WHERE id=4').run();
  const filtered = (await request('/api/suggestions?date=2026-11-21&limit=6')).body.items;
  assert.deepEqual(filtered.map(item => item.name), ['Linsensalat', 'Kichererbsen', 'Gemüsepfanne']);
  assert.match(filtered.at(-1).reason, /Abneigungen/);
  assert.deepEqual(filtered.find(item => item.source === 'product'), {
    name: 'Kichererbsen', kcal: 140, carbs: 14, protein: 8, fat: 4, fiber: 6,
    source: 'product', source_id: '12345678', meal: 'abend', reason: '100 g · Passt ins Kalorienbudget',
  });
});

function temporaryDatabase() {
  const dataDir = mkdtempSync(join(tmpdir(), 'kostbar-suggestions-'));
  const db = openDb(join(dataDir, 'mahlzeit.db'));
  return { db, dataDir };
}

test('Leeres Tagebuch und leerer Katalog liefern das volle Standardbudget', async t => {
  const { db, dataDir } = temporaryDatabase();
  const request = await api(t, db, dataDir);
  assert.deepEqual(await request('/api/suggestions'), {
    status: 200,
    body: {
      date: '2026-11-21',
      meal: 'mittag',
      meals: ['fruehstueck', 'mittag', 'abend'].map(role => ({ role, status: 'open' })),
      remaining: { kcal: 2000, carbs: 200, protein: 90, fat: 93, fiber: 30 },
      items: [],
      empty_reason: 'no_match',
    },
  });
});

test('Lokaler Nutzerwechsel trennt Profile und Tagebuch trotz user_id in der Query', async t => {
  const { db, dataDir } = temporaryDatabase();
  db.exec(`INSERT INTO users(id,name) VALUES (2,'Andere Person');
    INSERT INTO recipes(title,role,kcal,allergens_json) VALUES
      ('Milchsuppe','abend',200,'["milch"]'), ('Milchsuppe','mittag',200,'["milch"]');
    INSERT INTO nutrition_entries(user_id,date,role,source_type,title,amount,unit,kcal)
      VALUES (1,'2026-11-21','mittag','manual','Mittagessen',1,'portion',300);`);
  const request = await api(t, db, dataDir);
  const saved = await request('/api/profile', { ...profile, allergies: ['milch'] });
  assert.equal(saved.status, 200);
  const first = await request('/api/suggestions?user_id=2');
  assert.equal(first.status, 200);
  assert.equal(first.body.remaining.kcal, saved.body.targets.kcal - 300);
  assert.deepEqual(first.body.items, []);
  assert.equal(first.body.empty_reason, 'allergens');

  assert.equal((await request('/api/user-context/current', { userId: 2 })).status, 200);
  const second = await request('/api/suggestions?user_id=1');
  assert.equal(second.status, 200);
  assert.equal(second.body.remaining.kcal, 2000);
  assert.deepEqual(second.body.items.map(item => item.name), ['Milchsuppe']);
});

test('Abneigungen werden nachrangig angezeigt und „ei“ trifft kein Teilwort in „Reis“', async t => {
  const { db, dataDir } = temporaryDatabase();
  db.exec(`INSERT INTO recipes(title,role,kcal,tags,allergens_json) VALUES
    ('Bowl','mittag',300,'["fisch"]','[]'),
    ('Reis mit Gemüse','mittag',250,'[]','[]'),
    ('Omelett','mittag',200,'[]','[]');
    INSERT INTO recipe_ingredients(recipe_id,pos,name) VALUES (3,0,'Eier');`);
  const request = await api(t, db, dataDir);
  assert.equal((await request('/api/profile', { ...profile, dislikes: ['Fisch', 'ei'] })).status, 200);
  const result = await request('/api/suggestions');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.items.map(item => item.name), ['Reis mit Gemüse', 'Bowl', 'Omelett']);
  assert.equal(result.body.items[0].reason, '1 Portion · Passt ins Kalorienbudget');
  assert.ok(result.body.items.slice(1).every(item => /Abneigungen/.test(item.reason)));
  assert.deepEqual((await request('/api/suggestions?limit=1')).body.items.map(item => item.name), ['Reis mit Gemüse']);
});

test('Lokale Testuhr und Anzeigezeit wählen passende Rezepte vor allgemeinen Produkten', async t => {
  const { db, dataDir } = temporaryDatabase();
  db.exec(`INSERT INTO recipes(id,title,role,kcal) VALUES
    (10,'Frühstücksrezept','fruehstueck',180), (20,'Mittagsrezept','mittag',200),
    (30,'Abendrezept','abend',240);
    INSERT INTO products(id,barcode,name,ingredient_key,kcal,salt) VALUES
    (40,'12345678','Kernige Flocken','haferflocken_kernig',360,0),
    (50,'12345679','Allgemeines Produkt',NULL,600,NULL);`);
  const request = await api(t, db, dataDir, new Date(2026, 10, 22, 8, 15));
  const morning = (await request('/api/suggestions')).body;
  assert.equal(morning.date, '2026-11-22');
  assert.equal(morning.meal, 'fruehstueck');
  assert.deepEqual(morning.items.map(({ source_id, meal }) => [source_id, meal]), [
    [10, 'fruehstueck'], ['12345678', 'fruehstueck'], ['12345679', 'fruehstueck'],
  ]);
  assert.equal(morning.items[1].salt, 0);
  assert.ok(!Object.hasOwn(morning.items[0], 'salt') && !Object.hasOwn(morning.items[2], 'salt'));

  for (const [time, meal, ids] of [
    ['10:59', 'fruehstueck', [10, '12345678', '12345679']],
    ['11:00', 'mittag', [20, '12345679']],
    ['15:00', 'abend', [30, '12345679']],
    ['21:00', 'snack', ['12345679']],
  ]) {
    const { body } = await request(`/api/suggestions?date=2026-11-21&time=${time}&limit=6`);
    assert.equal(body.date, '2026-11-21');
    assert.equal(body.meal, meal);
    assert.deepEqual(body.items.map(item => item.source_id), ids);
    assert.ok(body.items.every(item => item.meal === meal));
    assert.ok(body.meals.every(entry => entry.status === 'open'));
  }
  const dinner = (await request('/api/suggestions?date=2026-11-21&time=09:00&meal=abend')).body;
  assert.equal(dinner.meal, 'abend');
  assert.equal(dinner.items[0].source_id, 30);
});

test('Tagebuchrollen und eindeutige Bezeichnungen belegen nur die zugehörige Mahlzeit', async t => {
  const { db, dataDir } = temporaryDatabase();
  db.exec(`INSERT INTO nutrition_entries(user_id,date,time,role,status,source_type,title,amount,unit,kcal) VALUES
    (1,'2026-11-21','08:00','snack','eaten','manual','Haferflocken (kernig)',1,'portion',200),
    (1,'2026-11-21','12:15','snack','planned','manual','Mittagessen: Linsensuppe',1,'portion',400),
    (1,'2026-11-21','17:00','snack','eaten','manual','Reste vom Abendessen',1,'portion',80),
    (1,'2026-11-21','07:30','getraenk','eaten','manual','Frühstück',1,'portion',10),
    (1,'2026-11-21','09:00','fruehstueck','planned','manual','Brötchen',1,'portion',150);
    INSERT INTO recipes(id,title,role,kcal) VALUES (1,'Abendrezept','abend',300);`);
  const request = await api(t, db, dataDir);
  const { body } = await request('/api/suggestions?time=08:30');
  assert.equal(body.meal, 'abend');
  assert.deepEqual(body.meals, [
    { role: 'fruehstueck', status: 'eaten' },
    { role: 'mittag', status: 'planned' },
    { role: 'abend', status: 'open' },
  ]);
  assert.equal(body.remaining.kcal, 1710);
  assert.deepEqual(body.items.map(item => item.meal), ['abend']);

  db.exec('DROP TABLE recipe_ingredients');
  assert.deepEqual(await request('/api/suggestions?time=08:30&status_only=1'), {
    status: 200, body: { ...body, items: [] },
  });
});
