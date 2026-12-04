import test from 'node:test';
import assert from 'node:assert/strict';
import { createMediaStore } from '../src/android/media.js';

function fakeFilesystem() {
  const dateien = new Map();
  let uhr = 0;
  const key = (directory, path) => `${directory}:${path}`;
  return {
    dateien,
    async writeFile({ path, data, directory }) {
      uhr += 1;
      const wert = String(data);
      dateien.set(key(directory, path), { data: wert, size: wert.length, mtime: uhr });
    },
    async readdir({ path, directory }) {
      const prefix = `${key(directory, path).replace(/\/$/, '')}/`;
      const gefunden = [...dateien.entries()]
        .filter(([name]) => name.startsWith(prefix) && !name.slice(prefix.length).includes('/'))
        .map(([name, wert]) => ({ name: name.slice(prefix.length), type: 'file', size: wert.size, mtime: wert.mtime }));
      if (!gefunden.length) {
        const fehler = new Error('Folder does not exist');
        fehler.code = 'NOT_FOUND';
        throw fehler;
      }
      return { files: gefunden };
    },
    async readFile({ path, directory }) {
      const wert = dateien.get(key(directory, path));
      if (!wert) {
        const fehler = new Error('File does not exist');
        fehler.code = 'NOT_FOUND';
        throw fehler;
      }
      return { data: wert.data };
    },
    async getUri({ path }) {
      return { uri: `file:///data/user/0/de.kostbar.app/files/${path}` };
    },
  };
}

const dataUrl = (inhalt = 'foto-inhalt') => `data:image/jpeg;base64,${Buffer.from(inhalt).toString('base64')}`;

test('Fotos: speichern, Vorschau laden und nach simuliertem Neustart wiederfinden', async () => {
  const filesystem = fakeFilesystem();
  const store = createMediaStore({ filesystem, directory: 'DATA' });
  const gespeichert = await store.speichern(dataUrl(), { prefix: 'kamera' });

  assert.match(gespeichert.name, /^kamera-[0-9]+-[a-z0-9]+\.jpg$/);
  assert.equal(gespeichert.path, `fotos/${gespeichert.name}`);
  assert.match(gespeichert.uri, /\/files\/fotos\/kamera-/);
  assert.equal(filesystem.dateien.size, 1);

  const vorschau = await store.lesen(gespeichert.name);
  assert.equal(vorschau.dataUrl, dataUrl());

  // Neue Instanz = neuer App-Start; der private Directory.Data-Speicher bleibt bestehen.
  const nachNeustart = createMediaStore({ filesystem, directory: 'DATA' });
  const liste = await nachNeustart.liste();
  assert.equal(liste.length, 1);
  assert.equal(liste[0].name, gespeichert.name);
  assert.equal(liste[0].path, gespeichert.path);
  assert.equal((await nachNeustart.lesen(liste[0].name)).dataUrl, dataUrl());
});

test('Fotos: leere Liste bei fehlendem Ordner, ungültige Formate werden nicht geschrieben', async () => {
  const filesystem = fakeFilesystem();
  const store = createMediaStore({ filesystem, directory: 'DATA' });
  assert.deepEqual(await store.liste(), []);
  await assert.rejects(store.speichern('data:text/plain;base64,QQ=='), /Bildformat/);
  assert.equal(filesystem.dateien.size, 0);
});
