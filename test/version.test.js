import assert from 'node:assert/strict';
import { execFile as execFileCallback } from 'node:child_process';
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';

const execFile = promisify(execFileCallback);
const webFiles = ['public/app.js', 'public/index.html', 'public/sw.js'];
const initial = { versionName: '2.0.0-beta.1', versionCode: 41, build: 111 };

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'kostbar-version-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const file of ['scripts/version.mjs', ...webFiles]) {
    const target = join(root, file);
    await mkdir(dirname(target), { recursive: true });
    await copyFile(new URL(`../${file}`, import.meta.url), target);
  }
  await writeFile(join(root, 'version.json'), JSON.stringify(initial));
  const read = file => readFile(join(root, file), 'utf8');
  const run = async (...args) => {
    const { stdout } = await execFile(process.execPath, [join(root, 'scripts/version.mjs'), ...args]);
    return JSON.parse(stdout);
  };
  return { root, read, run };
}

test('Android reserviert auch bei gleichzeitigen Builds monoton steigende Codes und übernimmt versionName', async t => {
  const { read, run } = await setup(t);
  const originalApp = await read('public/app.js');
  assert.deepEqual(await run('android'), { ...initial, versionCode: 42 });
  const parallel = await Promise.all([run('android'), run('android')]);
  assert.deepEqual(parallel.sort((a, b) => a.versionCode - b.versionCode), [
    { ...initial, versionCode: 43 }, { ...initial, versionCode: 44 },
  ]);
  assert.deepEqual(JSON.parse(await read('version.json')), { ...initial, versionCode: 44 });
  assert.equal(await read('public/app.js'), originalApp);
});

test('sync übernimmt die Versionsquelle in die Web-Dateien und ist bei Wiederholung idempotent', async t => {
  const { read, run } = await setup(t);
  const tracked = ['version.json', ...webFiles];
  assert.deepEqual(await run(), initial);
  const first = await Promise.all(tracked.map(read));
  assert.match(first[1], /^const APP_VERSION = "2\.0\.0-beta\.1 · Build 111";$/m);
  assert.match(first[1], /^const ANDROID_VERSION = "2\.0\.0-beta\.1";$/m);
  assert.match(first[2], /src="\/app\.js\?v=kostbar-111"/);
  assert.match(first[3], /^const SHELL_CACHE = 'kostbar-shell-111';$/m);
  assert.deepEqual(await run('sync'), initial);
  assert.deepEqual(await Promise.all(tracked.map(read)), first);
});

test('Deploy erhöht nur den Web-Build und erzeugt bei jedem Aufruf passende Cache-Stempel', async t => {
  const { root, read, run } = await setup(t);
  const app = join(root, 'public/app.js');
  await chmod(app, 0o664);
  const { mode } = await stat(app);
  for (const build of [112, 113]) {
    assert.deepEqual(await run('deploy'), { ...initial, build });
    assert.deepEqual(JSON.parse(await read('version.json')), { ...initial, build });
    assert.ok((await read('public/app.js')).includes(`"2.0.0-beta.1 · Build ${build}";`));
    assert.equal((await stat(app)).mode, mode);
    const html = await read('public/index.html');
    assert.ok(html.includes(`/app.js?v=kostbar-${build}"`));
    assert.deepEqual([...new Set(html.match(/\?v=[^"']+/g))], [`?v=kostbar-${build}`]);
    assert.ok((await read('public/sw.js')).startsWith(`const SHELL_CACHE = 'kostbar-shell-${build}';`));
  }
});

test('fehlender Versionsstempel bricht vor dem Schreiben ab und lässt den nächsten Lauf zu', async t => {
  const { root, read, run } = await setup(t);
  const worker = await read('public/sw.js');
  const tracked = ['version.json', 'public/app.js', 'public/index.html'];
  const before = await Promise.all(tracked.map(read));
  await writeFile(join(root, 'public/sw.js'), 'const closed = true;\n');
  await assert.rejects(run('deploy'), /Versionsstempel in public\/sw\.js fehlt/);
  assert.deepEqual(await Promise.all(tracked.map(read)), before);
  await writeFile(join(root, 'public/sw.js'), worker);
  assert.deepEqual(await run('deploy'), { ...initial, build: 112 });
});
