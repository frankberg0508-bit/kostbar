// G3: Der beworbene Eine-Befehl-Start. Kein Test hat bisher server.js selbst ausgeführt — ein Fehler in der
// Verdrahtung (Import, DATA_DIR, KATALOG_DIR, Port) wäre unbemerkt geblieben. Der Test startet den echten Prozess
// mit PORT=0, wartet auf die Bereitschaftszeile und fragt die App ab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { todayIso } from '../public/nutrition-view.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIX = join(root, 'test', 'fixtures', 'katalog');

test('G3 npm start: server.js startet, legt DB und Startrezepte an und liefert die App', async (t) => {
  const daten = mkdtempSync(join(tmpdir(), 'mahlzeit-start-'));
  const kind = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...process.env, PORT: '0', HOST: '127.0.0.1', DATA_DIR: daten, KATALOG_DIR: FIX,
      USER_DB: join(daten, 'daten.db'), KATALOG_DB: join(root, 'data', 'katalog.db'),
      KONTEN_DB: join(daten, 'user.db'), FOTO_DIR: join(daten, 'fotos'),
      OFF_USER: '', OFF_PASSWORD: '',
      APP_USER: 'test', APP_PASSWORD: 'test-passwort',
      KONTO_SECRET: '0'.repeat(64) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    try { kind.kill('SIGKILL'); } catch { /* schon weg */ }
    if (kind.exitCode === null && kind.signalCode === null) await new Promise(r => kind.once('exit', r));
    rmSync(daten, { recursive: true, force: true });
  });

  const basis = await new Promise((fertig, scheitern) => {
    let ausgabe = '';
    const frist = setTimeout(() => scheitern(new Error('Server meldet sich nicht: ' + ausgabe)), 90000);
    kind.stdout.on('data', (d) => {
      ausgabe += d;
      const m = /Kostbar läuft auf (http:\/\/\S+)/.exec(ausgabe);
      if (m) { clearTimeout(frist); fertig(m[1]); }
    });
    kind.stderr.on('data', (d) => { ausgabe += d; });
    kind.on('exit', (code) => {
      clearTimeout(frist);
      scheitern(new Error(`Server endete vorzeitig (${code}): ${ausgabe}`));
    });
  });

  const kopf = { authorization: 'Basic ' + Buffer.from('test:test-passwort').toString('base64') };
  const holen = (pfad) => fetch(basis + pfad, { headers: kopf });
  const seite = await holen('/');
  assert.equal(seite.status, 200);
  assert.match(await seite.text(), /<html/i);

  const datum = todayIso();
  const heute = await holen('/api/diary?date=' + datum);
  assert.equal(heute.status, 200, 'Startansicht Heute lädt das Tagebuch');
  const tagesansicht = await heute.json();
  assert.equal(tagesansicht.date, datum);
  assert.ok(tagesansicht.targets.kcal > 0, 'Startansicht erhält ein Kalorienziel');

  const rezepte = await (await holen('/api/recipes')).json();
  assert.ok(rezepte.length >= 20, `Startrezepte: ${rezepte.length}`);
  const zutaten = await (await holen('/api/ingredients')).json();
  assert.ok(zutaten.length > 0, 'Katalog wurde importiert');
  assert.ok(existsSync(join(daten, 'daten.db')), 'DB liegt im Datenordner');
});
