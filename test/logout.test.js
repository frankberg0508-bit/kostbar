import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const temp = await mkdtemp(join(tmpdir(), 'kostbar-logout-'));
const previous = new Map(['KONTEN_DB', 'KONTO_SECRET'].map(key => [key, process.env[key]]));
process.env.KONTEN_DB = join(temp, 'konten.db');
process.env.KONTO_SECRET = 'logout-test-secret-mindestens-zweiunddreissig-zeichen';
const { createHandler } = await import('../src/app.js');
const { openDb } = await import('../src/db.js');
const { oeffneKontenDb } = await import('../src/konten.js');
const { kontoAnlegenDb, sitzungCookie } = await import('../src/konto.js');
const { anmelden, cookieKopf, abmeldeKopf } = await import('../src/zugang.js');
const logoutSource = (await readFile(new URL('../public/abmelden.js', import.meta.url), 'utf8')).replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
const gate = { benutzer: 'test', passwort: 'test-password', secret: 'test-gate-secret', tage: 30 };
let server, base, db, accountCookie;

before(async () => {
  const accounts = oeffneKontenDb();
  try {
    const account = kontoAnlegenDb(accounts, { name: 'Logout Testkonto' });
    const session = sitzungCookie(account.id);
    accountCookie = `${session.name}=${session.value}`;
  } finally { accounts.close(); }
  db = openDb(':memory:');
  server = createServer(createHandler(db, fileURLToPath(new URL('../public', import.meta.url)), { zugang: gate }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise(resolve => server.close(resolve));
  db.close();
  for (const [key, value] of previous) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await rm(temp, { recursive: true, force: true });
});

test('Logout entfernt Konto-, Tor- und OAuth-Cookie explizit und bleibt nach Cookie-Neuladen abgemeldet', async () => {
  const gateToken = anmelden({ benutzer: 'test', passwort: 'test-password' }, gate).token;
  for (const path of ['/api/konto/logout', '/api/zugang/logout']) {
    const jar = new Map([accountCookie.split('='), ['kostbar_zugang', gateToken], ['kostbar_oauth', 'nonce']]);
    const headers = () => ({ cookie: [...jar].map(([key, value]) => `${key}=${value}`).join('; ') });
    assert.equal((await (await fetch(base + '/api/konto/ich', { headers: headers() })).json()).angemeldet, true);
    const response = await fetch(base + path, { method: 'POST', headers: headers() });
    assert.equal(response.status, 200);
    const cookies = response.headers.getSetCookie();
    assert.equal(cookies.length, 3);
    for (const cookie of cookies) {
      assert.match(cookie, /Max-Age=0(?:;|$)/);
      assert.match(cookie, /Path=\//);
      assert.match(cookie, /HttpOnly/);
      jar.delete(cookie.slice(0, cookie.indexOf('=')));
    }
    const restarted = new Map(jar);
    const account = await fetch(base + '/api/konto/ich', { headers: { cookie: [...restarted].map(([k, v]) => `${k}=${v}`).join('; ') } });
    assert.equal((await account.json()).angemeldet, false);
    assert.equal((await fetch(base + '/')).status, 401);
  }
  const accounts = oeffneKontenDb();
  try { assert.equal(accounts.prepare('SELECT COUNT(*) AS n FROM konten').get().n, 1); }
  finally { accounts.close(); }
});

test('Logout-Cookies enthalten Max-Age null Tage und fremde Herkunft darf nicht abmelden', async () => {
  assert.match(abmeldeKopf(), /Max-Age=0/);
  assert.match(cookieKopf('test', 30), /Max-Age=2592000/);
  for (const path of ['/api/konto/logout', '/api/zugang/logout']) {
    const response = await fetch(base + path, { method: 'POST', headers: { cookie: accountCookie, origin: 'https://fremd.example' } });
    assert.equal(response.status, 403);
    assert.equal(response.headers.getSetCookie().length, 0);
  }
});

function browserLogout({ plugin, native = false, network = async () => Response.json({ ok: true }), initial = [],
  abstellen = async () => {} } = {}) {
  const storage = new Map(initial);
  const deleted = [];
  const warnings = [];
  const context = vm.createContext({
    window: { Capacitor: { isNativePlatform: () => native, Plugins: { Kostbar: plugin } } },
    navigator: {}, fetch: network, Error, Promise, AbortSignal,
    erinnerungen: { abstellen }, console: { warn: (...args) => warnings.push(args) },
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
    caches: { keys: async () => ['kostbar-api-1', 'kostbar-api-meta-1', 'kostbar-bilder-1', 'kostbar-shell-10'], delete: async key => deleted.push(key) },
  });
  vm.runInContext(logoutSource + '\nglobalThis.logout = { abmelden, istAbgemeldet };', context);
  return { ...context.logout, storage, deleted, warnings };
}

test('Erinnerungsfehler verhindern weder Web-Logout noch nativen Cookie-Logout und alten Cookie-Flush', async () => {
  for (const runtime of ['web', 'native', 'legacy']) {
    for (const synchron of [false, true]) {
      const order = [];
      const error = new Error('Erinnerungen nicht verfügbar');
      const browser = browserLogout({ native: runtime !== 'web',
        plugin: runtime === 'native' ? { abmelden: async () => order.push('cookies') }
          : { flushCookies: async () => order.push('flush') },
        abstellen: synchron ? () => { throw error; } : async () => { throw error; },
        network: async () => { order.push('server'); return Response.json({ ok: true }); },
      });
      await browser.abmelden();
      assert.deepEqual(order, runtime === 'native' ? ['cookies', 'server'] : runtime === 'legacy' ? ['server', 'flush'] : ['server']);
      assert.equal(browser.istAbgemeldet(), true);
      assert.deepEqual(browser.deleted, ['kostbar-api-1', 'kostbar-api-meta-1']);
      assert.equal(browser.warnings.length, 1);
      assert.equal(browser.warnings[0][1], error);
    }
  }
});

test('Ein Erinnerungsfehler verschluckt keinen fehlgeschlagenen Web-Logout', async () => {
  const browser = browserLogout({ abstellen: async () => { throw new Error('Erinnerungsfehler'); },
    network: async () => { throw new Error('offline'); },
  });
  await assert.rejects(browser.abmelden(), /Abmelden ist gerade nicht möglich/);
  assert.equal(browser.istAbgemeldet(), false);
});

test('Native Abmeldung wartet auf Cookiepersistenz und bleibt auch ohne Netz abgemeldet', async () => {
  let finish;
  const order = [];
  const nativeDone = new Promise(resolve => { finish = resolve; });
  let started;
  const nativeStarted = new Promise(resolve => { started = resolve; });
  const browser = browserLogout({ native: true,
    plugin: { abmelden: async () => { order.push('native'); started(); await nativeDone; } },
    network: async () => { order.push('network'); throw new Error('offline'); },
  });
  const result = browser.abmelden();
  assert.equal(browser.istAbgemeldet(), true, 'der Merker steht vor jedem asynchronen Schritt');
  await nativeStarted; // Erinnerungen werden vor dem nativen Logout abgestellt.
  assert.deepEqual(order, ['native']);
  finish();
  await result;
  assert.deepEqual(order, ['native', 'network']);
  assert.equal(browser.istAbgemeldet(), true);
  assert.deepEqual(browser.deleted, ['kostbar-api-1', 'kostbar-api-meta-1']);
  assert.equal(browser.storage.get('kostbar-abgemeldet'), '1');
});

test('Web-Logout ohne Serverbestaetigung meldet Fehler statt erfolgreichen Logout', async () => {
  for (const network of [
    async () => { throw new Error('offline'); },
    async () => Response.json({ error: 'Fehler' }, { status: 503 }),
    async () => new Response('<html>Anmelden</html>'),
  ]) {
    const browser = browserLogout({ network });
    await assert.rejects(browser.abmelden(), /Abmelden ist gerade nicht möglich/);
    assert.equal(browser.istAbgemeldet(), false);
    assert.deepEqual(browser.deleted, []);
  }
});

test('Native Cookiefehler stoppen den Ablauf und wiederholtes Abmelden teilt denselben Auftrag', async () => {
  let requests = 0;
  const failed = browserLogout({ native: true,
    plugin: { abmelden: async () => { throw new Error('flush failed'); } },
    network: async () => { requests++; return Response.json({ ok: true }); },
  });
  await assert.rejects(failed.abmelden(), /flush failed/);
  assert.equal(requests, 0);
  assert.equal(failed.istAbgemeldet(), false);
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const browser = browserLogout({ network: async () => { requests++; await pending; return Response.json({ ok: true }); } });
  const first = browser.abmelden();
  const second = browser.abmelden();
  finish();
  await Promise.all([first, second]);
  assert.equal(requests, 1);
});

test('Aeltere APKs bestaetigen den Serverlogout vor dem Cookie-Flush', async () => {
  const order = [];
  const browser = browserLogout({ native: true, plugin: { flushCookies: async () => { order.push('flush'); } },
    network: async () => { order.push('server'); return Response.json({ ok: true }); },
  });
  await browser.abmelden();
  assert.deepEqual(order, ['server', 'flush']);
  assert.equal(browser.istAbgemeldet(), true);
});

test('Native Logoutimplementierung loescht gezielt eigene Cookies und blockiert alte Auth-Rueckgaben persistent', async () => {
  const plugin = await readFile(new URL('../android/app/src/main/java/de/kostbar/app/KostbarPlugin.kt', import.meta.url), 'utf8');
  const activity = await readFile(new URL('../android/app/src/main/java/de/kostbar/app/MainActivity.java', import.meta.url), 'utf8');
  assert.match(plugin, /listOf\("kostbar_konto", "kostbar_zugang", "kostbar_oauth"\)/);
  assert.match(plugin, /manager\.setCookie\("https:\/\/beispiel\.de"/);
  assert.match(plugin, /Max-Age=0/);
  assert.match(plugin, /if \(offen == 0\)[\s\S]*manager\.flush\(\)[\s\S]*call\.resolve\(\)/);
  assert.doesNotMatch(plugin, /removeAllCookies|removeSessionCookies/);
  assert.match(activity, /putBoolean\("abgemeldet", true\)\.commit\(\)/);
  assert.match(activity, /getBoolean\("abgemeldet", false\)\) return/);
  assert.match(activity, /openGoogleLogin\(Uri url\)[\s\S]*putBoolean\("abgemeldet", false\)\.commit\(\)/);
});

test('Verspaetete App-Anmelde-Seite loest nach Logout keinen alten Code mehr ein', async () => {
  const source = await readFile(new URL('../public/app-anmelden.js', import.meta.url), 'utf8');
  let requests = 0;
  const elements = new Map(['text', 'weiter', 'ring'].map(id => [id, {}]));
  vm.runInNewContext(source, { URLSearchParams, location: { search: '?code=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
    document: { getElementById: id => elements.get(id) }, localStorage: { getItem: () => '1' },
    fetch: async () => { requests++; return Response.json({ ok: true }); },
  });
  assert.equal(requests, 0);
  assert.equal(elements.get('weiter').hidden, false);
});

test('Loginseite bleibt nach Prozessneustart abgemeldet bis ein neuer Login ausdrücklich gestartet wird', async () => {
  const source = await readFile(new URL('../public/login.js', import.meta.url), 'utf8');
  const storage = new Map([['kostbar-abgemeldet', '1']]);
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { value: '', listeners: new Map(),
      addEventListener(type, handler) {
        if (!this.listeners.has(type)) this.listeners.set(type, []);
        this.listeners.get(type).push(handler);
      },
    });
    return elements.get(id);
  };
  const navigations = [];
  let requests = 0;
  vm.runInNewContext(source, { URL, URLSearchParams, setTimeout,
    window: {}, location: { origin: 'https://kostbar.example', search: '', replace: path => navigations.push(path) },
    document: { getElementById: element, querySelector: () => element('google'), addEventListener() {} },
    localStorage: { getItem: key => storage.get(key) ?? null, removeItem: key => storage.delete(key) },
    fetch: async () => { requests++; return Response.json({ angemeldet: true }); },
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests, 0, 'ein alter Server- oder Offline-Sitzungsstand wird nicht automatisch übernommen');
  assert.deepEqual(navigations, []);
  for (const handler of element('google').listeners.get('click')) handler();
  assert.equal(storage.has('kostbar-abgemeldet'), false);
});
