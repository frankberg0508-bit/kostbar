// A6.1: Sicherung im laufenden Betrieb. Die DB läuft im WAL-Modus; ein einfaches Kopieren der Datei kann eine
// unvollständige Sicherung ergeben. `scripts/backup.js` zieht deshalb eine konsistente Kopie (VACUUM INTO) und
// nimmt die selbst erfassten Fotos mit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.js';

const SKRIPT = fileURLToPath(new URL('../scripts/backup.js', import.meta.url));
const PRAEFIX = /^kostbar-\d{4}-\d{2}-\d{2}t\d{2}-\d{2}-\d{2}$/;

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'mz-backup-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function lauf(dataDir, env = {}) {
  return spawnSync(process.execPath, [SKRIPT], {
    encoding: 'utf8',
    env: { ...process.env, DATA_DIR: dataDir, USER_DB: join(dataDir, 'mahlzeit.db'), ...env },
  });
}

function sicherungen(backupDir) {
  if (!existsSync(backupDir)) return [];
  return readdirSync(backupDir).filter(n => PRAEFIX.test(n)).sort();
}

test('Sicherung enthält alle Daten aus dem WAL und die Fotos', (t) => {
  const data = tempDir(t);
  const backup = join(data, 'sicherungen');
  const fotos = join(data, 'fotos');
  mkdirSync(fotos, { recursive: true });
  const bild = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]);
  writeFileSync(join(fotos, '4000000000012-front.jpg'), bild);

  // Zeile schreiben, Verbindung offen lassen: Sie steht dann nur im WAL und nicht in der Hauptdatei.
  openDb(join(data, 'katalog.db')).close();
  const db = openDb(join(data, 'mahlzeit.db'));
  db.prepare(`INSERT INTO settings(key, value) VALUES ('backup_probe', 'im-wal')`).run();
  const r = lauf(data);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Sicherung: /);
  db.close();

  const [name] = sicherungen(backup);
  assert.ok(name, 'keine Sicherung angelegt');
  const ziel = join(backup, name);
  assert.ok(existsSync(join(ziel, 'daten.db')), 'Datenbank fehlt in der Sicherung');
  assert.deepEqual(readFileSync(join(ziel, 'fotos', '4000000000012-front.jpg')), bild);

  // Die Kopie muss ohne die WAL-Dateien der Quelle vollständig sein.
  const kopie = new DatabaseSync(join(ziel, 'daten.db'));
  try {
    assert.equal(kopie.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.equal(kopie.prepare(`SELECT value FROM settings WHERE key='backup_probe'`).get().value, 'im-wal');
    assert.ok(kopie.prepare('PRAGMA user_version').get().user_version >= 1);
  } finally {
    // Vor dem Aufräumen schließen: Eine offene Verbindung lässt rmSync auf diesem Dateisystem hängen.
    kopie.close();
  }
});

test('alte Sicherungen werden nach BACKUP_KEEP entfernt, fremde Ordner nicht', (t) => {
  const data = tempDir(t);
  const backup = join(data, 'sicherungen');
  mkdirSync(backup, { recursive: true });
  for (const alt of ['kostbar-2020-01-01t00-00-00', 'kostbar-2020-01-02t00-00-00', 'kostbar-2020-01-03t00-00-00']) {
    mkdirSync(join(backup, alt));
    writeFileSync(join(backup, alt, 'daten.db'), 'alt');
  }
  mkdirSync(join(backup, 'wichtig'));
  openDb(join(data, 'katalog.db')).close();
  openDb(join(data, 'mahlzeit.db')).close();

  const r = lauf(data, { BACKUP_KEEP: '2' });
  assert.equal(r.status, 0, r.stderr);
  const namen = sicherungen(backup);
  assert.equal(namen.length, 2, 'älteste Sicherungen nicht aufgeräumt: ' + namen.join(', '));
  assert.ok(!namen.includes('mahlzeit-2020-01-01T00-00-00'));
  assert.ok(existsSync(join(backup, 'wichtig')), 'fremder Ordner wurde gelöscht');
});

test('ohne Datenbank bricht die Sicherung mit einer klaren Meldung ab', (t) => {
  const data = tempDir(t);
  const r = lauf(data);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Keine Datenbank/);
  assert.deepEqual(sicherungen(join(data, 'sicherungen')), []);
});
