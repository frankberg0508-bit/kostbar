import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const source = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
const origin = 'https://kostbar.example';

function worker(network) {
  const cacheNames = new Map();
  const handlers = new Map();
  function cache() {
    const entries = new Map();
    const url = key => new URL(key.url ?? key, origin).href;
    return {
      match: async key => entries.get(url(key))?.clone(),
      put: async (key, value) => { entries.set(url(key), value.clone()); },
      delete: async key => entries.delete(url(key)),
      keys: async () => [...entries.keys()].map(key => new Request(key)),
    };
  }
  const caches = {
    open: async (name) => {
      if (!cacheNames.has(name)) cacheNames.set(name, cache());
      return cacheNames.get(name);
    },
    delete: async name => cacheNames.delete(name),
    keys: async () => [...cacheNames.keys()],
  };
  vm.runInNewContext(source, { caches, Request, Response, Headers, URL, AbortSignal, fetch: network,
    self: { location: { origin }, clients: { matchAll: async () => [] },
      addEventListener: (type, handler) => handlers.set(type, handler) } });
  return async (path, method = 'GET', options = {}) => {
    let awaited = [];
    let answer;
    const request = new Request(new URL(path, origin), { method, ...options });
    handlers.get('fetch')({ request, waitUntil: work => awaited.push(work), respondWith: work => { answer = work; } });
    try { return await answer; }
    finally { await Promise.all(awaited); }
  };
}

test('Offline-Tagebuch bleibt beim Kontowechsel getrennt und Schreibzugriffe leeren nur ihre Familie', async () => {
  let konto = '1';
  let online = true;
  const workerFetch = worker(async request => {
    const path = new URL(request.url).pathname;
    if (!online) throw new TypeError('Offline');
    if (path === '/api/zugang/login') { konto = '2'; return Response.json({ ok: true }); }
    return Response.json({ konto }, { headers: { 'X-Kostbar-Account': konto } });
  });
  const path = '/api/diary?date=2026-11-27';
  await workerFetch('/api/konto/ich');
  assert.equal((await (await workerFetch(path)).json()).konto, '1');
  online = false;
  const cached = await workerFetch(path);
  assert.equal((await cached.json()).konto, '1');
  assert.equal(cached.headers.get('X-Kostbar-Cache'), 'hit');
  assert.ok(cached.headers.get('X-Kostbar-Cached-At'));

  online = true;
  await workerFetch('/api/zugang/login', 'POST');
  await workerFetch('/api/konto/ich');
  online = false;
  await assert.rejects(workerFetch(path), /Offline/);
  online = true;
  assert.equal((await (await workerFetch(path)).json()).konto, '2');
  online = false;
  assert.equal((await (await workerFetch(path)).json()).konto, '2');

  for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
    online = true;
    await workerFetch(path);
    await workerFetch('/api/diary', method);
    online = false;
    await assert.rejects(workerFetch(path), /Offline/);
  }

  // Gezielt statt pauschal: ein Schreibzugriff räumt nur seine eigene Familie weg.
  online = true;
  await workerFetch(path);
  await workerFetch('/api/supplements', 'PUT');
  online = false;
  assert.equal((await (await workerFetch(path)).json()).konto, '2');
});

test('Identitaetsabrufe waehrend Logout melden abgemeldet und hinterlassen keinen Offline-Login', async () => {
  let online = true;
  let release;
  let started;
  let identityRequests = 0;
  const writing = new Promise(resolve => { started = resolve; });
  const logoutResponse = new Promise(resolve => { release = resolve; });
  const workerFetch = worker(async request => {
    if (!online) throw new Error('Offline');
    const path = new URL(request.url).pathname;
    if (path === '/api/konto/logout') { started(); return logoutResponse; }
    if (path === '/api/konto/ich') identityRequests++;
    return Response.json({ angemeldet: true }, { headers: { 'X-Kostbar-Account': '1' } });
  });
  await workerFetch('/api/konto/ich');
  const logout = workerFetch('/api/konto/logout', 'POST');
  await writing;
  assert.equal((await (await workerFetch('/api/konto/ich')).json()).angemeldet, false);
  assert.equal(identityRequests, 1, 'waehrend Logout wird keine alte Serversitzung abgefragt');
  release(Response.json({ ok: true }));
  await logout;
  online = false;
  await assert.rejects(workerFetch('/api/konto/ich'), /Offline/);
});

test('Verspaetete Identitaetsantwort vor Logout kann nach Logout keinen Sitzungscache wiederherstellen', async () => {
  let online = true;
  let delay = false;
  let release;
  let started;
  const reading = new Promise(resolve => { started = resolve; });
  const oldIdentity = new Promise(resolve => { release = resolve; });
  const workerFetch = worker(async request => {
    if (!online) throw new Error('Offline');
    const path = new URL(request.url).pathname;
    if (path === '/api/konto/logout') return Response.json({ ok: true });
    if (path === '/api/konto/ich' && delay) { started(); return oldIdentity; }
    return Response.json({ angemeldet: true }, { headers: { 'X-Kostbar-Account': '1' } });
  });
  await workerFetch('/api/konto/ich');
  delay = true;
  const pending = workerFetch('/api/konto/ich');
  await reading;
  await workerFetch('/api/konto/logout', 'POST');
  release(Response.json({ angemeldet: true }, { headers: { 'X-Kostbar-Account': '1' } }));
  await pending;
  online = false;
  await assert.rejects(workerFetch('/api/konto/ich'), /Offline/);
});


test('no-store liest trotz frischem Cache den aktuellen Serverstand und speichert ihn nicht offline', async () => {
  let online = true;
  let weight = 82;
  const workerFetch = worker(async request => {
    if (!online) throw new TypeError('Offline');
    return Response.json({ weight }, { headers: { 'X-Kostbar-Account': '1' } });
  });
  const path = '/api/progress/weight?from=2026-11-30&end=2026-11-30';
  await workerFetch('/api/konto/ich');
  assert.equal((await (await workerFetch(path)).json()).weight, 82);
  weight = 83;
  const fresh = await workerFetch(path, 'GET', { cache: 'no-store' });
  assert.equal((await fresh.json()).weight, 83);
  assert.equal(fresh.headers.get('X-Kostbar-Cached-At'), null);
  weight = 84;
  assert.equal((await (await workerFetch(path, 'GET', { cache: 'no-store' })).json()).weight, 84);
  online = false;
  assert.equal((await (await workerFetch(path)).json()).weight, 82,
    'explizites no-store ersetzt den vorhandenen Offline-Stand nicht');
});

test('no-store verwirft bei Netzfehlern auch einen frischen Cachetreffer', async () => {
  let online = true;
  const workerFetch = worker(async () => {
    if (!online) throw new TypeError('Offline');
    return Response.json({ weight: 82 }, { headers: { 'X-Kostbar-Account': '1' } });
  });
  const path = '/api/progress/weight?from=2026-11-30&end=2026-11-30';
  await workerFetch('/api/konto/ich');
  await workerFetch(path);
  online = false;
  await assert.rejects(workerFetch(path, 'GET', { cache: 'no-store' }), /Offline/);
  assert.equal((await (await workerFetch(path)).json()).weight, 82);
});

test('no-store reicht Serverfehler durch und benutzt keinen alten Gewichtswert als Erfolg', async () => {
  let status = 200;
  const workerFetch = worker(async () => Response.json(status === 200 ? { weight: 82 } : { error: 'Serverfehler' }, {
    status, headers: { 'X-Kostbar-Account': '1' },
  }));
  const path = '/api/progress/weight?from=2026-11-30&end=2026-11-30';
  await workerFetch('/api/konto/ich');
  await workerFetch(path);
  status = 500;
  const fresh = await workerFetch(path, 'GET', { cache: 'no-store' });
  assert.equal(fresh.status, 500);
  assert.deepEqual(await fresh.json(), { error: 'Serverfehler' });
  const normal = await workerFetch(path);
  assert.equal(normal.status, 200);
  assert.equal((await normal.json()).weight, 82);
});
