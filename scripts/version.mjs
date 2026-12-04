import { randomUUID } from 'node:crypto';
import { chmodSync, chownSync, mkdirSync, readFileSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const versionPath = join(root, 'version.json');
const lockPath = join(root, '.version-lock.tmp');
const maxVersionCode = 2_100_000_000;

async function lock() {
  const deadline = Date.now() + 10_000;
  for (;;) {
    try {
      mkdirSync(lockPath);
      return;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (Date.now() >= deadline) throw new Error('Versionsdatei ist gesperrt (.version-lock.tmp).');
      await pause(50);
    }
  }
}

function readVersion() {
  const version = JSON.parse(readFileSync(versionPath, 'utf8'));
  if (typeof version?.versionName !== 'string' || !version.versionName.trim() || /[\x00-\x1f\x7f]/.test(version.versionName)) {
    throw new Error('version.json braucht einen nicht leeren versionName ohne Steuerzeichen.');
  }
  if (!Number.isInteger(version.versionCode) || version.versionCode < 1 || version.versionCode > maxVersionCode) {
    throw new Error(`versionCode muss zwischen 1 und ${maxVersionCode} liegen.`);
  }
  if (!Number.isSafeInteger(version.build) || version.build < 1) {
    throw new Error('build muss eine positive ganze Zahl sein.');
  }
  return version;
}

function writeIfChanged(path, before, after) {
  if (before === after) return;
  const { mode, uid, gid } = statSync(path);
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temp, after, { flag: 'wx', mode: 0o600 });
    if (process.getuid?.() === 0) chownSync(temp, uid, gid);
    chmodSync(temp, mode & 0o777);
    renameSync(temp, path);
  } catch (error) {
    if (error.code !== 'EEXIST') {
      try { unlinkSync(temp); } catch (cleanupError) {
        if (cleanupError.code !== 'ENOENT') throw cleanupError;
      }
    }
    throw error;
  }
}

function editsForWeb(version) {
  const { build, versionName } = version;
  const assetVersion = /\?v=(?:kostbar-)?\d+(?:-\d+)?(?=["'&#])/g;
  const stampAssets = source => source.replace(assetVersion, () => `?v=kostbar-${build}`);
  const stampConstant = (source, pattern, replacement) => {
    if ([...source.matchAll(pattern)].length !== 1) return null;
    return source.replace(pattern, () => replacement);
  };
  const edits = [
    ['public/app.js', source => {
      const mitAppVersion = stampConstant(source, /^const APP_VERSION = [^\r\n]+;(?=\r?$)/gm,
        `const APP_VERSION = ${JSON.stringify(`${versionName} · Build ${build}`)};`);
      if (mitAppVersion === null) return null;
      // Auch ANDROID_VERSION muss genau einmal vorkommen, sonst bricht der Lauf ab.
      return stampConstant(mitAppVersion, /^const ANDROID_VERSION = ['"][^'"]*['"];(?=\r?$)/gm,
        `const ANDROID_VERSION = ${JSON.stringify(versionName)};`);
    }],
    ['public/index.html', source => /src="\/app\.js\?v=/.test(source) ? stampAssets(source) : null],
    ['public/sw.js', source => stampConstant(stampAssets(source), /^const SHELL_CACHE = 'kostbar-shell-\d+';(?=\r?$)/gm,
      `const SHELL_CACHE = 'kostbar-shell-${build}';`)],
  ];
  return edits.map(([file, update]) => {
    const path = join(root, file);
    const before = readFileSync(path, 'utf8');
    const after = update(before);
    if (after === null) throw new Error(`Versionsstempel in ${file} fehlt oder ist mehrdeutig.`);
    return [path, before, after];
  });
}

async function main(mode) {
  if (!['sync', 'android', 'deploy'].includes(mode)) throw new Error('Aufruf: node scripts/version.mjs [sync|android|deploy]');
  await lock();
  try {
    const version = readVersion();
    if (mode === 'android') {
      if (version.versionCode === maxVersionCode) throw new Error('Android-versionCode hat seinen Höchstwert erreicht.');
      version.versionCode++;
    }
    if (mode === 'deploy') {
      if (version.build === Number.MAX_SAFE_INTEGER) throw new Error('Web-Buildnummer hat ihren Höchstwert erreicht.');
      version.build++;
    }

    const edits = mode === 'android' ? [] : editsForWeb(version);
    if (mode !== 'sync') {
      writeIfChanged(versionPath, readFileSync(versionPath, 'utf8'), `${JSON.stringify(version, null, 2)}\n`);
    }
    for (const edit of edits) writeIfChanged(...edit);
    console.log(JSON.stringify(version));
  } finally {
    rmdirSync(lockPath);
  }
}

try {
  await main(process.argv[2] ?? 'sync');
} catch (error) {
  console.error(`Kostbar-Version: ${error.message}`);
  process.exitCode = 1;
}
