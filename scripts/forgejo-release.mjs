// Lädt eine APK als Release-Asset zu kostbar hoch (Token aus dem Tresor-Env).
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';

const [tag, datei, titel] = process.argv.slice(2);
const token = process.env.REPO_TOKEN;
if (!tag || !datei || !token) {
  console.error('Aufruf: REPO_TOKEN=... node scripts/forgejo-release.mjs <tag> <apk> [titel]');
  process.exit(1);
}
const api = (process.env.FORGEJO_API || 'https://repo.beispiel.de/api/v1/repos/beispiel/kostbar').replace(/\/$/, '');
const kopf = { authorization: 'token ' + token };

const releases = await (await fetch(api + '/releases', { headers: kopf })).json();
let rel = releases.find((r) => r.tag_name === tag);
if (!rel) {
  rel = await (await fetch(api + '/releases', {
    method: 'POST', headers: { ...kopf, 'content-type': 'application/json' },
    body: JSON.stringify({ tag_name: tag, name: `Kostbar ${tag.replace(/^v/, '')}`, body: titel ?? `Android-Fassung ${tag.replace(/^v/, '')}.` }),
  })).json();
}
for (const asset of rel.assets ?? []) {
  await fetch(`${api}/releases/${rel.id}/assets/${asset.id}`, { method: 'DELETE', headers: kopf });
}
const daten = await readFile(datei);
const grenze = '----kostbarupload';
const körper = Buffer.concat([
  Buffer.from(`--${grenze}\r\nContent-Disposition: form-data; name="attachment"; filename="${basename(datei)}"\r\nContent-Type: application/vnd.android.package-archive\r\n\r\n`),
  daten,
  Buffer.from(`\r\n--${grenze}--\r\n`),
]);
const neu = await (await fetch(`${api}/releases/${rel.id}/assets?name=${encodeURIComponent(basename(datei))}`, {
  method: 'POST', headers: { ...kopf, 'content-type': `multipart/form-data; boundary=${grenze}` }, body: körper,
})).json();
console.log('Release', rel.tag_name, '→', neu.name, neu.size, 'Bytes');
