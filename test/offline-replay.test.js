import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = (await readFile(new URL('../public/offline-warteschlange.js', import.meta.url), 'utf8')).replace(/^export /gm, '');
const diary = { date: '2026-11-29', role: 'snack', title: 'Apfel', amount: 1, unit: 'portion' };
const intent = (id, konto = '1') => ({ id, konto, zeit: id, art: 'tagebuch', methode: 'POST', pfad: '/api/diary', rumpf: { ...diary } });

function setup(initial, network) {
  const records = new Map(initial.map(record => [record.id, structuredClone(record)]));
  let nextId = Math.max(0, ...records.keys()) + 1;
  const events = [];
  const listeners = [];
  const db = {
    transaction() {
      let pending = 0;
      const tx = {};
      const request = work => {
        const result = {};
        pending++;
        queueMicrotask(() => {
          try { result.result = work(); result.onsuccess?.(); }
          catch (error) { tx.error = error; tx.onerror?.(); }
          pending--;
          queueMicrotask(() => { if (!pending) tx.oncomplete?.(); });
        });
        return result;
      };
      tx.objectStore = () => ({
        getAll: () => request(() => [...records.values()].map(record => structuredClone(record))),
        get: id => request(() => structuredClone(records.get(id))),
        add: record => request(() => {
          const id = record.id ?? nextId++;
          records.set(id, structuredClone({ ...record, id }));
          return id;
        }),
        put: record => request(() => records.set(record.id, structuredClone(record))),
        delete: id => request(() => records.delete(id)),
      });
      return tx;
    },
  };
  const context = vm.createContext({
    Date, Math, JSON, Map, Response, Headers, Event,
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail; } },
    indexedDB: { open() { const request = { result: db }; queueMicrotask(() => request.onsuccess()); return request; } },
    fetch: network,
    window: { dispatchEvent: event => events.push(event), addEventListener: name => listeners.push(name) },
    document: { hidden: false, addEventListener: name => listeners.push(name) },
  });
  vm.runInContext(source + '\nglobalThis.queue = { warteschlange, abspielen, autostart };', context);
  return { ...context.queue, records, events, listeners };
}
const json = (body, account = '1', status = 200) => Response.json(body, { status, headers: { 'X-Kostbar-Account': account } });
const isSession = url => url.startsWith('/api/konto/ich?');
const ids = rows => Array.from(rows, row => row.id);

test('Offline-Auftraege bleiben bei abgelaufener Sitzung und Login-HTML erhalten', async () => {
  for (const response of [
    new Response('', { status: 401 }),
    new Response('', { status: 403 }),
    new Response('<html>Anmelden</html>', { headers: { 'content-type': 'text/html; charset=utf-8' } }),
    { status: 200, ok: true, redirected: true, headers: new Headers() },
  ]) {
    let calls = 0;
    const queue = setup([intent(1), intent(2)], async url => {
      calls++;
      return isSession(url) ? json({ accountKey: '1' }) : response;
    });
    await queue.warteschlange.kontoSetzen('1');
    assert.equal(await queue.abspielen(), 0);
    assert.equal(queue.records.size, 2);
    assert.equal(calls, 2, 'nach Sitzungspruefung wird nur ein Schreibversuch gestartet');
  }
  const queue = setup([intent(1), intent(2)], async url => isSession(url) ? json({ accountKey: '1' }) : json({ ok: true }, '1', 201));
  await queue.warteschlange.kontoSetzen('1');
  assert.equal(await queue.abspielen(), 2);
  assert.equal(queue.records.size, 0);
});

test('Offline-Lesen, Aendern, Loeschen und Tagesanzeige bleiben beim aktiven Konto', async () => {
  const queue = setup([intent(1), intent(2, '2'), intent(3, undefined)], async () => { throw new Error('offline'); });
  delete queue.records.get(3).konto;
  await queue.warteschlange.kontoSetzen('1');
  assert.deepEqual(ids(await queue.warteschlange.offene()), [1]);
  assert.equal(await queue.warteschlange.nachId(2), null);
  assert.equal(await queue.warteschlange.aendern(2, { rumpf: { title: 'Fremd' } }), null);
  assert.equal(await queue.warteschlange.entfernen(2), false);
  assert.equal((await queue.warteschlange.eintraegeFuerTag(diary.date)).length, 1);
  await queue.warteschlange.aendern(1, { id: 2, konto: '2', rumpf: { title: 'Birne' } });
  assert.equal(queue.records.get(1).konto, '1');
  assert.equal(queue.records.get(1).rumpf.title, 'Birne');
  assert.equal(queue.records.get(2).rumpf.title, 'Apfel');
  await queue.warteschlange.kontoSetzen('2');
  assert.deepEqual(ids(await queue.warteschlange.offene()), [2]);
  await queue.warteschlange.leeren();
  assert.deepEqual([...queue.records.keys()], [1, 3]);
  await queue.warteschlange.kontoSetzen(null);
  assert.deepEqual(ids(await queue.warteschlange.offene()), []);
  await assert.rejects(queue.warteschlange.anhaengen(intent(4)), /Konto/);
});

test('Neue Absichten bekommen das aktive Konto und Altbestand braucht explizite Zuordnung', async () => {
  const legacy = intent(3);
  delete legacy.konto;
  const queue = setup([legacy, intent(4, '2')], async () => { throw new Error('offline'); });
  await queue.warteschlange.kontoSetzen('1');
  assert.equal((await queue.warteschlange.offene()).length, 0);
  assert.deepEqual(ids(await queue.warteschlange.unzugeordnete()), [3]);
  assert.equal(queue.events.at(-1).detail.unzugeordnet, 1);
  await queue.warteschlange.anhaengen({ ...intent(5, '2'), id: undefined });
  assert.equal(queue.records.get(5).konto, '1');
  assert.equal(await queue.warteschlange.zuordnen(4), null, 'andere Konten lassen sich nicht uebernehmen');
  await queue.warteschlange.zuordnen(3);
  assert.equal(queue.records.get(3).konto, '1');
  assert.equal((await queue.warteschlange.unzugeordnete()).length, 0);
});

test('Replay prueft das Serverkonto frisch und behaelt Auftraege bei anderem Konto', async () => {
  const calls = [];
  const queue = setup([intent(1)], async (url, options) => {
    calls.push({ url, options });
    return json({ accountKey: '2' }, '2');
  });
  await queue.warteschlange.kontoSetzen('1');
  assert.equal(await queue.abspielen(), 0);
  assert.equal(queue.records.size, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.cache, 'no-store');
  assert.equal(calls[0].options.headers['X-Kostbar-Expected-Account'], '1');
});

test('Kontowechsel zwischen Sitzungspruefung und Schreiben bewahrt die Absicht', async () => {
  const queue = setup([intent(1)], async (url, options) => {
    assert.equal(options.headers['X-Kostbar-Expected-Account'], '1');
    if (isSession(url)) return json({ accountKey: '1' });
    return json({ error: 'Konto gewechselt' }, '2', 403);
  });
  await queue.warteschlange.kontoSetzen('1');
  assert.equal(await queue.abspielen(), 0);
  assert.equal(queue.records.size, 1);
});

test('Duplikatabgleich verwendet nur den bestaetigten Kontostand', async () => {
  for (const account of ['1', '2']) {
    let writes = 0;
    const queue = setup([{ ...intent(1), ungewiss: true }], async (url, options) => {
      assert.equal(options.headers['X-Kostbar-Expected-Account'], '1');
      if (isSession(url)) return json({ accountKey: '1' });
      if (options.method === 'POST') { writes++; return json({ error: 'Konto gewechselt' }, '2', 403); }
      assert.equal(options.cache, 'no-store');
      return json({ entries: [{ ...diary, id: 8 }] }, account);
    });
    await queue.warteschlange.kontoSetzen('1');
    assert.equal(await queue.abspielen(), account === '1' ? 1 : 0);
    assert.equal(queue.records.size, account === '1' ? 0 : 1);
    assert.equal(writes, account === '1' ? 0 : 1);
  }
});

test('Wiederholte Initialisierung installiert den Autostart nur einmal', async () => {
  const queue = setup([], async () => json({ accountKey: '1' }));
  await queue.warteschlange.kontoSetzen('1');
  queue.autostart();
  queue.autostart();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(queue.listeners, ['online', 'visibilitychange']);
});

test('Bearbeiten und Verwerfen warten auf eine laufende Uebertragung und veraendern keine bestaetigten Daten', async () => {
  let release;
  let started;
  const writing = new Promise(resolve => { started = resolve; });
  const response = new Promise(resolve => { release = resolve; });
  const queue = setup([intent(1)], async url => {
    if (isSession(url)) return json({ accountKey: '1' });
    started();
    return response;
  });
  await queue.warteschlange.kontoSetzen('1');
  const replay = queue.abspielen();
  await writing;
  await assert.rejects(queue.warteschlange.aendern(1, { rumpf: { title: 'Birne' } }), /gerade übertragen/);
  await assert.rejects(queue.warteschlange.entfernen(1), /gerade übertragen/);
  assert.equal(queue.records.get(1).rumpf.title, 'Apfel');
  release(json({ id: 4 }, '1', 201));
  assert.equal(await replay, 1);
  assert.equal(queue.records.size, 0);
});

test('Snapshotvergleich bewahrt eine gleichzeitig ausserhalb des Moduls veraenderte Absicht', async () => {
  let queue;
  queue = setup([intent(1)], async url => {
    if (isSession(url)) return json({ accountKey: '1' });
    queue.records.get(1).rumpf.title = 'Birne';
    return json({ id: 4 }, '1', 201);
  });
  await queue.warteschlange.kontoSetzen('1');
  assert.equal(await queue.abspielen(), 0);
  assert.equal(queue.records.get(1).rumpf.title, 'Birne');
});

test('Lokale Nutzer haben getrennte Offline-Absichten', async () => {
  const queue = setup([intent(1, 'lokal:1'), intent(2, 'lokal:2')], async () => json({ accountKey: 'lokal:1' }, 'lokal:1'));
  await queue.warteschlange.kontoSetzen('lokal:1');
  assert.deepEqual(ids(await queue.warteschlange.offene()), [1]);
  await queue.warteschlange.kontoSetzen('lokal:2');
  assert.deepEqual(ids(await queue.warteschlange.offene()), [2]);
});
