import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { openDb } from '../src/db.js';
import { createHandler } from '../src/app.js';

let db, srv, base;
before(async () => {
  db = openDb(':memory:');
  db.prepare(`INSERT INTO products(barcode,name,brand,kcal,carbs,sugar,protein,fat,fiber,salt,source) VALUES
    ('12345678','Testquark','Testmarke',67,4,3,12,0.2,1,0.12,'test')`).run();
  db.prepare(`INSERT INTO recipes(title,role,servings,kcal,carbs,protein,fat,nutrition_source) VALUES
    ('Testgericht','mittag',1,500,50,30,18,'eigen')`).run();
  const recipe = db.prepare("SELECT id FROM recipes WHERE title='Testgericht'").get();
  db.prepare(`INSERT INTO plans(user_id,week_start,seed) VALUES (1,'2026-11-16',1)`).run();
  const plan = db.prepare("SELECT id FROM plans WHERE week_start='2026-11-16'").get();
  db.prepare(`INSERT INTO plan_items(plan_id,day,role,recipe_id,factor,carb_trim) VALUES (?,?,?,?,1.25,0)`).run(plan.id, 4, 'mittag', recipe.id);
  srv = createServer(createHandler(db, new URL('../public', import.meta.url).pathname, {
    clock: () => new Date('2026-11-20T10:20:00Z'),
  }));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => { srv?.close(); db?.close(); });

const request = async (method, path, body) => {
  const res = await fetch(base + path, {
    method, headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};

test('V3 API: Aktivität unterscheidet fehlende Schritte von einem erfassten Nullwert', async () => {
  const date = '2026-11-18';
  const path = `/api/diary?date=${date}`;
  const ohneEintrag = await request('GET', path);
  assert.equal(ohneEintrag.status, 200);
  assert.equal(ohneEintrag.body.bewegung.schritte, 0);
  assert.equal(ohneEintrag.body.bewegung.hatEintrag, false);

  db.prepare('INSERT INTO steps(date, steps) VALUES (?, 0)').run(date);
  const nullErfasst = await request('GET', path);
  assert.equal(nullErfasst.status, 200);
  assert.equal(nullErfasst.body.bewegung.schritte, 0);
  assert.equal(nullErfasst.body.bewegung.hatEintrag, true);

  db.prepare('UPDATE steps SET steps=3210 WHERE date=?').run(date);
  const mitSchritten = await request('GET', path);
  assert.equal(mitSchritten.status, 200);
  assert.equal(mitSchritten.body.bewegung.schritte, 3210);
  assert.equal(mitSchritten.body.bewegung.hatEintrag, true);
});

test('V3 API: lokaler Nutzer, gemeinsame Suche und Tagebuch-Snapshot', async () => {
  const ctx = await request('GET', '/api/user-context');
  assert.equal(ctx.status, 200);
  assert.equal(ctx.body.userId, 1);

  const foods = await request('GET', '/api/foods?q=Test');
  assert.equal(foods.status, 200);
  assert.ok(foods.body.items.some(x => x.type === 'product' && x.source_id === '12345678'));
  assert.ok(foods.body.items.some(x => x.type === 'recipe' && x.title === 'Testgericht'));

  const created = await request('POST', '/api/diary', {
    date: '2026-11-20', role: 'fruehstueck', source_type: 'product', source_id: '12345678',
    amount: 150, unit: 'g', preparation: 'verzehrfertig',
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.kcal, 100.5);
  assert.equal(created.body.nutrition.salt, 0.18);

  db.prepare("UPDATE products SET kcal=999, salt=9 WHERE barcode='12345678'").run();
  const day = await request('GET', '/api/diary?date=2026-11-20');
  assert.equal(day.status, 200);
  assert.equal(day.body.entries[0].kcal, 100.5, 'Snapshot bleibt nach Katalogänderung unverändert');
  assert.equal(day.body.totals.salt, 0.18);
  assert.equal(day.body.salt_incomplete, false);
  const configured = Number(process.env.KOSTBAR_SALT_GUIDE_G);
  assert.equal(day.body.targets.salt, Number.isFinite(configured) && configured > 0 ? configured : 6);

  const stats = await request('GET', '/api/stats?period=week&end=2026-11-20');
  assert.equal(stats.status, 200);
  assert.equal(stats.body.days.length, 7);
  assert.equal(stats.body.days.at(-1).kcal, 100.5);
  assert.equal(stats.body.days.at(-1).fiber, 1.5);
  assert.equal(stats.body.days.at(-1).sugar, 4.5);
  assert.equal(stats.body.targets.fiber, 30);
  assert.equal(stats.body.targets.sugar_free_max, 25);
  const statsPast = await request('GET', '/api/stats?period=day&end=2026-11-19');
  assert.equal(statsPast.body.from, '2026-11-19');
  assert.equal(statsPast.body.to, '2026-11-19');
  assert.equal(statsPast.body.days[0].kcal, 0);

  const unknown = await request('POST', '/api/diary', {
    date: '2026-11-20', title: 'Manueller Eintrag', amount: 100, unit: 'g',
    nutrition: { kcal: 100, carbs: 10, protein: 5, fat: 4 },
  });
  assert.equal(unknown.status, 201);
  assert.equal(unknown.body.salt, null);
  const partial = await request('GET', '/api/diary?date=2026-11-20');
  assert.equal(partial.body.totals.salt, 0.18);
  assert.equal(partial.body.salt_incomplete, true);
  assert.equal((await request('DELETE', `/api/diary/${unknown.body.id}`)).status, 200);

  const updated = await request('PATCH', `/api/diary/${created.body.id}`, { amount: 200 });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.kcal, 134);
  const deleted = await request('DELETE', `/api/diary/${created.body.id}`);
  assert.equal(deleted.status, 200);
  assert.equal((await request('GET', '/api/diary?date=2026-11-20')).body.entry_count, 0);
});

test('V3 API: Swipe ist nur Präferenz und erzeugt keinen Tagebucheintrag', async () => {
  const recipe = db.prepare("SELECT id FROM recipes WHERE title='Testgericht'").get();
  const vorher = db.prepare('SELECT COUNT(*) n FROM nutrition_entries').get().n;
  const deck = await request('GET', '/api/swipe?category=mittagessen&limit=5');
  assert.equal(deck.status, 200);
  assert.ok(deck.body.cards.some(x => x.id === recipe.id));
  const like = await request('POST', `/api/swipe/${recipe.id}`, { rating: 1 });
  assert.equal(like.status, 200);
  assert.equal(like.body.previous_rating, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM nutrition_entries').get().n, vorher);
  const afterLike = await request('GET', '/api/swipe?category=mittagessen&limit=5');
  assert.ok(!afterLike.body.cards.some(x => x.id === recipe.id));
});

test('V3 API: geplante Mahlzeit genau einmal übernehmen und Gewicht speichern', async () => {
  const recipe = db.prepare("SELECT id FROM recipes WHERE title='Testgericht'").get();
  const first = await request('POST', '/api/meal/eat', { weekStart: '2026-11-16', day: 4, role: 'mittag' });
  assert.equal(first.status, 200);
  assert.equal(first.body.created, true);
  assert.equal(first.body.entry.kcal, 625, 'Portionsfaktor aus dem Tagesplan wird übernommen');
  assert.equal(first.body.entry.title, 'Testgericht');
  assert.equal(first.body.entry.source_type, 'recipe');
  assert.equal(first.body.entry.source_id, String(recipe.id));
  assert.equal(first.body.entry.sugar, null, 'freier Zucker wird nicht als Gesamtzucker ausgegeben');
  const heute = await request('GET', '/api/diary?date=2026-11-20');
  assert.equal(heute.body.planned.find(x => x.role === 'mittag').kcal, 625, 'geplante Tageswerte sind skaliert');
  const second = await request('POST', '/api/meal/eat', { weekStart: '2026-11-16', day: 4, role: 'mittag' });
  assert.equal(second.status, 200);
  assert.equal(second.body.created, false);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM nutrition_entries WHERE plan_item_id IS NOT NULL").get().n, 1);

  const weight = await request('POST', '/api/progress/weight', { date: '2026-11-20', weight_kg: 82.4 });
  assert.equal(weight.status, 200);
  assert.equal(weight.body.summary.latest.weight_kg, 82.4);
});

test('V3 API: Foto ohne Provider bleibt manueller, nicht gespeicherter Entwurf', async () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64');
  const draft = await request('POST', '/api/photo-estimation', { photo: `data:image/jpeg;base64,${jpeg}` });
  assert.equal(draft.status, 200);
  assert.equal(draft.body.mode, 'manual');
  assert.equal(draft.body.autoLogged, false);
  assert.equal(draft.body.photo.persisted, false);
});

test('V3 API: eigenes Lebensmittel planen, Menge ändern und denselben Eintrag bestätigen', async () => {
  const food = await request('POST', '/api/foods', {
    name: 'Mein Haferdrink', serving_amount: 250, serving_unit: 'ml',
    nutrition: { kcal: 100, carbs: 10, protein: 4, fat: 4, fiber: 2 },
  });
  assert.equal(food.status, 201);
  assert.equal(food.body.type, 'custom');
  const search = await request('GET', '/api/foods?type=custom&q=Haferdrink');
  assert.deepEqual(search.body.items, [food.body]);
  const date = '2026-11-22';
  const planned = await request('POST', '/api/diary', {
    date, status: 'planned', source_type: 'custom', source_id: food.body.source_id, amount: 125, unit: 'ml',
  });
  assert.equal(planned.status, 201);
  assert.equal(planned.body.kcal, 50);
  const path = '/api/diary/' + planned.body.id;
  const dayPath = '/api/diary?date=' + date;
  const statsPath = '/api/stats?period=day&end=' + date;
  let day = (await request('GET', dayPath)).body;
  assert.equal(day.planned_entries[0].id, planned.body.id);
  assert.equal(day.planned_totals.kcal, 50);
  assert.equal(day.entry_count, 0);
  assert.equal(day.totals.kcal, 0);
  assert.equal((await request('GET', statsPath)).body.days[0].kcal, 0);

  db.prepare('UPDATE custom_foods SET kcal=999 WHERE id=?').run(food.body.source_id);
  assert.equal((await request('PATCH', path, { amount: 375 })).body.kcal, 150);
  assert.equal((await request('PATCH', path, { status: 'invalid' })).status, 400);
  for (let attempt = 0; attempt < 2; attempt++) {
    const confirmed = await request('PATCH', path, { status: 'eaten' });
    assert.equal(confirmed.body.id, planned.body.id);
    assert.equal(confirmed.body.kcal, 150);
  }
  day = (await request('GET', dayPath)).body;
  assert.equal(day.planned_entries.length, 0);
  assert.equal(day.entry_count, 1);
  assert.equal(day.totals.kcal, 150);
  assert.equal(day.remaining.fiber, 27);
  assert.equal((await request('GET', statsPath)).body.days[0].kcal, 150);
  assert.equal((await request('DELETE', path)).status, 200);
});

test('V3 API: Muskelaufbau bleibt beim Profilladen erhalten und ändert das Eiweißziel', async () => {
  const profile = { height_cm: 180, weight_kg: 75, age: 35, sex: 'm', activity: 'mittel', diabetes: 'kein' };
  const maintenance = await request('PUT', '/api/profile', { ...profile, goal: 'halten' });
  assert.equal(maintenance.status, 200);
  const muscle = await request('PUT', '/api/profile', { ...profile, goal: 'muskelaufbau' });
  assert.equal(muscle.status, 200);
  assert.equal(muscle.body.targets.kcal, maintenance.body.targets.kcal);
  assert.equal(muscle.body.targets.protein, 132); // letzter Gewichtseintrag 82,4 kg × 1,6
  assert.equal((await request('GET', '/api/profile')).body.profile.goal, 'muskelaufbau');
});
