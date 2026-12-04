import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';

test('Android-Webpaket lässt die verteilten APKs außerhalb der App', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kostbar-packaging-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = await readFile(new URL('../scripts/build-android-web.mjs', import.meta.url), 'utf8');
  const expression = /filter: (\(quelle\) => [^\n]+),/.exec(source)?.[1];
  assert.ok(expression);
  const filter = vm.runInNewContext('(' + expression + ')', { root, join });
  await mkdir(join(root, 'public', 'download'), { recursive: true });
  await writeFile(join(root, 'public', 'app.js'), 'App');
  await writeFile(join(root, 'public', 'download', 'kostbar.apk'), 'APK');
  await cp(join(root, 'public'), join(root, 'android-web'), { recursive: true, filter });
  assert.equal(await readFile(join(root, 'android-web', 'app.js'), 'utf8'), 'App');
  await assert.rejects(access(join(root, 'android-web', 'download')), { code: 'ENOENT' });
});
