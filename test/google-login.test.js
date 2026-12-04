import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import vm from 'node:vm';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const temp = await mkdtemp(join(tmpdir(), 'kostbar-google-login-'));
const previous = new Map(['KONTEN_DB', 'KONTO_SECRET', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_CLIENT_JSON']
  .map(key => [key, process.env[key]]));
process.env.KONTEN_DB = join(temp, 'konten.db');
process.env.KONTO_SECRET = 'isolierter-testschluessel-mindestens-32-zeichen';
process.env.GOOGLE_CLIENT_ID = 'test-client';
process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
process.env.GOOGLE_CLIENT_JSON = '';

const { createHandler } = await import('../src/app.js');
const { openDb } = await import('../src/db.js');
const { oeffneKontenDb } = await import('../src/konten.js');
const { kontoAnlegenDb } = await import('../src/konto.js');
const publicDir = fileURLToPath(new URL('../public', import.meta.url));
const networkFetch = globalThis.fetch;
let db, server, base;

before(async () => {
  const konten = oeffneKontenDb();
  try {
    kontoAnlegenDb(konten, {
      name: 'OAuth Test', email: 'oauth@example.test', googleSub: 'test-google-sub',
    });
  } finally { konten.close(); }
  db = openDb(':memory:');
  server = createServer(createHandler(db, publicDir, {
    zugang: { benutzer: 'test', passwort: 'test-password', secret: 'test-gate-secret', tage: 30 },
  }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  globalThis.fetch = async (input, options) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    if (url.origin === base) return networkFetch(input, options);
    if (url.href === 'https://oauth2.googleapis.com/token') {
      return Response.json({ access_token: 'test-access-token' });
    }
    if (url.href === 'https://openidconnect.googleapis.com/v1/userinfo') {
      return Response.json({ sub: 'test-google-sub', email: 'oauth@example.test', email_verified: true });
    }
    throw new Error('Unerwarteter externer Aufruf im OAuth-Test');
  };
});

after(async () => {
  globalThis.fetch = networkFetch;
  await new Promise(resolve => server.close(resolve));
  db.close();
  for (const [key, value] of previous) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await rm(temp, { recursive: true, force: true });
});

const cookie = response => response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');

async function googleCallback(app = false, withCookie = true, auth = false) {
  const start = await fetch(`${base}/api/konto/google/start${app ? '?app=1' + (auth ? '&auth=1' : '') : ''}`, { redirect: 'manual' });
  assert.equal(start.status, 302);
  const google = new URL(start.headers.get('location'));
  assert.equal(google.origin, 'https://accounts.google.com');
  const state = google.searchParams.get('state');
  const callback = new URL('/api/konto/google/callback', base);
  callback.searchParams.set('state', state);
  callback.searchParams.set('code', 'test-google-code');
  return fetch(callback.href, { redirect: 'manual', headers: withCookie ? { cookie: cookie(start) } : {} });
}

test('Google-Anmeldung im Web und in der PWA setzt die Kontositzung', async () => {
  const callback = await googleCallback();
  assert.equal(callback.status, 302);
  assert.equal(callback.headers.get('location'), '/');
  const account = await fetch(base + '/api/konto/ich', { headers: { cookie: cookie(callback) } });
  assert.equal((await account.json()).angemeldet, true);
});

test('Google-Anmeldung verwirft einen Callback ohne Browser-Nonce', async () => {
  const callback = await googleCallback(false, false);
  assert.equal(callback.status, 302);
  assert.equal(callback.headers.get('location'), '/login.html?fehler=state');
  assert.doesNotMatch(cookie(callback), /kostbar_konto=/);
});

test('APK-Rueckkehrseite und ihr Skript sind vor der Anmeldung erreichbar', async () => {
  const page = await fetch(base + '/app-anmelden.html?code=testcode');
  assert.equal(page.status, 200);
  assert.match(await page.text(), /app-anmelden\.js/);
  const script = await fetch(base + '/app-anmelden.js?v=1');
  assert.equal(script.status, 200);
  assert.match(script.headers.get('content-type'), /javascript/);
  assert.match(await script.text(), /\/api\/konto\/app-anmelden/);
  assert.equal((await fetch(base + '/app.js')).status, 401);
  assert.equal((await fetch(base + '/api/diary')).status, 401);
});

test('APK tauscht den Browser-Einmalcode genau einmal gegen eine WebView-Sitzung', async () => {
  const callback = await googleCallback(true);
  assert.equal(callback.status, 200);
  const html = await callback.text();
  const code = /kostbar:\/\/anmelden\?code=([A-Za-z0-9_-]+)/.exec(html)?.[1];
  assert.ok(code);
  assert.doesNotMatch(cookie(callback), /kostbar_konto=/);
  const redeem = () => fetch(base + '/api/konto/app-anmelden', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }),
  });
  const session = await redeem();
  assert.equal(session.status, 200);
  assert.match(cookie(session), /kostbar_konto=/);
  const account = await fetch(base + '/api/konto/ich', { headers: { cookie: cookie(session) } });
  assert.equal((await account.json()).angemeldet, true);
  assert.equal((await redeem()).status, 401);
});

function anmeldungSeite(source, { native = false, token = '', openExternal } = {}) {
  const elements = new Map();
  const element = (id) => {
    if (!elements.has(id)) elements.set(id, {
      value: '', hidden: false, textContent: '', listeners: new Map(),
      addEventListener(type, callback) { this.listeners.set(type, callback); },
    });
    return elements.get(id);
  };
  const location = { origin: 'https://kostbar.example', search: token ? '?token=' + encodeURIComponent(token) : '', href: '/login.html', replace() {} };
  const context = {
    URL, URLSearchParams, location, setTimeout,
    window: { Capacitor: { isNativePlatform: () => native, Plugins: { Kostbar: openExternal ? { openExternal } : undefined } } },
    document: { getElementById: element, querySelector: () => element('google'), addEventListener() {} },
    fetch: async () => Response.json({ angemeldet: false }),
  };
  vm.runInNewContext(source, context);
  return { elements, location, click: () => element('google').listeners.get('click')?.({ preventDefault() {} }) };
}

test('Google-Registrierung in der APK bewahrt Einladung und verwendet den Systembrowser', async () => {
  const source = await readFile(new URL('../public/registrieren.js', import.meta.url), 'utf8');
  const urls = [];
  const page = anmeldungSeite(source, {
    native: true, token: 'einladung & ?=123', openExternal: async ({ url }) => { urls.push(url); },
  });
  page.click();
  assert.equal(urls.length, 1);
  const url = new URL(urls[0]);
  assert.equal(url.origin, 'https://kostbar.example');
  assert.equal(url.searchParams.get('token'), 'einladung & ?=123');
  assert.equal(url.searchParams.get('app'), '1');
  assert.equal(page.location.href, '/login.html');

  const web = anmeldungSeite(source, { token: 'web-einladung' });
  const webUrl = new URL(web.elements.get('google').href, web.location.origin);
  assert.equal(webUrl.searchParams.get('token'), 'web-einladung');
  assert.equal(webUrl.searchParams.has('app'), false);
  assert.equal(web.elements.get('google').listeners.has('click'), true, 'expliziter Login hebt den Logout-Merker auf');
});

test('Fehlgeschlagener APK-Browserstart zeigt einen Fehler und bleibt auf der Anmeldung', async () => {
  const source = await readFile(new URL('../public/login.js', import.meta.url), 'utf8');
  for (const openExternal of [undefined, async () => { throw new Error('kein Browser'); }]) {
    const page = anmeldungSeite(source, { native: true, openExternal });
    page.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(page.location.href, '/login.html');
    assert.equal(page.elements.get('fehler').hidden, false);
    assert.match(page.elements.get('fehler').textContent, /Browser/);
  }
});


test('Auth Tab erhält nach Google einen direkten Rücksprung und eine einlösbare Sitzung', async () => {
  const callback = await googleCallback(true, true, true);
  assert.equal(callback.status, 302);
  const target = new URL(callback.headers.get('location'));
  assert.equal(target.protocol, 'kostbar:');
  assert.equal(target.hostname, 'anmelden');
  const code = target.searchParams.get('code');
  assert.match(code, /^[A-Za-z0-9_-]{32}$/);
  const session = await fetch(base + '/api/konto/app-anmelden', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }),
  });
  assert.equal(session.status, 200);
  assert.match(cookie(session), /kostbar_konto=/);
});

test('Bestehende APK erhält automatischen Rücksprungversuch und anklickbaren Android-Intent', async () => {
  const callback = await googleCallback(true);
  assert.equal(callback.status, 200);
  const html = await callback.text();
  assert.match(html, /href="intent:\/\/anmelden\?code=[A-Za-z0-9_-]+#Intent;scheme=kostbar;package=de\.kostbar\.app;end"/);
  assert.match(html, /src="\/app-rueckkehr\.js\?v=1"/);
  assert.doesNotMatch(html, /<style>|<script>/);
  for (const path of ['/app-rueckkehr.js', '/app-rueckkehr.css']) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200, path + ' bleibt vor der Anmeldung erreichbar');
  }
});

test('Automatischer Rücksprung akzeptiert ausschließlich den Kostbar-Einmalcode', async () => {
  const source = await readFile(new URL('../public/app-rueckkehr.js', import.meta.url), 'utf8');
  for (const [target, count] of [
    ['kostbar://anmelden?code=' + 'a'.repeat(32), 1],
    ['https://example.test', 0],
    ['kostbar://anmelden?code=kurz', 0],
    [undefined, 0],
  ]) {
    const navigations = [];
    vm.runInNewContext(source, {
      document: { getElementById: () => target ? { dataset: { ziel: target } } : null },
      location: { replace: url => navigations.push(url) },
    });
    assert.equal(navigations.length, count);
  }
  assert.doesNotThrow(() => vm.runInNewContext(source, {
    document: { getElementById: () => ({ dataset: { ziel: 'kostbar://anmelden?code=' + 'a'.repeat(32) } }) },
    location: { replace() { throw new Error('Browser verlangt einen Klick'); } },
  }));
});
