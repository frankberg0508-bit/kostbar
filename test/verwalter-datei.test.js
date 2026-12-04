import test, { before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const temp = mkdtempSync(join(tmpdir(), 'kostbar-verwalter-'));
const envKeys = ['KOSTBAR_USER_ROOT', 'KONTEN_DB', 'KONTO_SECRET', 'DATA_DIR', 'EINLADUNG_KONTO'];
const previous = new Map(envKeys.map(key => [key, process.env[key]]));
process.env.KOSTBAR_USER_ROOT = join(temp, 'User');
process.env.KONTEN_DB = join(temp, 'konten.db');
process.env.KONTO_SECRET = 'isolierter-verwaltertest-mindestens-32-zeichen';
process.env.DATA_DIR = temp;
delete process.env.EINLADUNG_KONTO;
const { createHandler } = await import('../src/app.js');
const { openDb } = await import('../src/db.js');
const { oeffneKontenDb } = await import('../src/konten.js');
const { kontoAnlegenDb, sitzungCookie } = await import('../src/konto.js');
const verwalterDatei = join(temp, 'verwalter.txt');
const cookies = new Map();
let server, base, db;

before(async () => {
  const konten = oeffneKontenDb();
  try {
    for (const name of ['admin', 'Testperson', 'test1']) {
      const konto = kontoAnlegenDb(konten, { name });
      const cookie = sitzungCookie(konto.id);
      cookies.set(konto.slug, `${cookie.name}=${cookie.value}`);
      const personal = openDb(join(process.env.KOSTBAR_USER_ROOT, konto.slug, 'daten.db'));
      personal.close();
    }
  } finally { konten.close(); }
  db = openDb(':memory:');
  server = createServer(createHandler(db, fileURLToPath(new URL('../public', import.meta.url)), { kontoPflicht: true }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(() => {
  delete process.env.EINLADUNG_KONTO;
  rmSync(verwalterDatei, { recursive: true, force: true });
});
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  db?.close();
  for (const [key, value] of previous) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  rmSync(temp, { recursive: true, force: true });
});

const req = (slug, path, options = {}) => fetch(base + path, { ...options, headers: { cookie: cookies.get(slug), ...options.headers } });
const istVerwalter = async slug => (await (await req(slug, '/api/konto/ich')).json()).verwalter;

test('Verwaltungsdatei vergibt Rechte ausschließlich an den konfigurierten Slug', async () => {
  writeFileSync(verwalterDatei, '  Testperson\n');
  assert.equal(await istVerwalter('testperson'), true);
  assert.equal((await req('testperson', '/api/einladungen')).status, 200);
  for (const slug of ['admin', 'test1']) {
    assert.equal(await istVerwalter(slug), false);
    assert.equal((await req(slug, '/api/einladungen')).status, 403);
  }
});

for (const zustand of ['fehlt', 'unlesbar', 'leer']) {
  test(`Verwaltungsdatei ${zustand}: niemand bekommt Rechte und der Server warnt`, async t => {
    if (zustand === 'unlesbar') mkdirSync(verwalterDatei); // EISDIR auch als root reproduzierbar.
    if (zustand === 'leer') writeFileSync(verwalterDatei, ' \n');
    const warn = t.mock.method(console, 'warn', () => {});
    for (const slug of cookies.keys()) {
      assert.equal(await istVerwalter(slug), false, slug);
      assert.equal((await req(slug, '/api/einladungen')).status, 403, slug);
      const create = await req(slug, '/api/einladungen', { method: 'POST',
        headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Nicht anlegen' }) });
      assert.equal(create.status, 403, slug);
    }
    assert.ok(warn.mock.callCount() > 0);
    assert.match(warn.mock.calls[0].arguments.join(' '), /Verwaltungsdatei.*verwalter\.txt.*gesperrt/);
  });
}

test('Explizite Verwaltungsumgebung hat weiterhin Vorrang vor einer fehlerhaften Datei', async t => {
  mkdirSync(verwalterDatei);
  process.env.EINLADUNG_KONTO = '  Testperson  ';
  const warn = t.mock.method(console, 'warn', () => {});
  assert.equal(await istVerwalter('testperson'), true);
  assert.equal((await req('testperson', '/api/einladungen')).status, 200);
  assert.equal(await istVerwalter('admin'), false);
  assert.equal((await req('admin', '/api/einladungen')).status, 403);
  assert.equal(warn.mock.callCount(), 0);
});
