import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const android = join(import.meta.dirname, '..', 'android');

test('Android-Manifest: kein Backup, Kamera, Health Connect und FileProvider', async () => {
  const manifest = await readFile(join(android, 'app/src/main/AndroidManifest.xml'), 'utf8');
  assert.match(manifest, /android:allowBackup="false"/);
  assert.match(manifest, /android:fullBackupContent="false"/);
  assert.match(manifest, /android:dataExtractionRules="@xml\/data_extraction_rules"/);
  assert.match(manifest, /android:name="android.permission.CAMERA"/);
  for (const recht of ['READ_STEPS', 'READ_ACTIVE_CALORIES_BURNED', 'READ_WEIGHT', 'WRITE_WEIGHT', 'READ_EXERCISE']) {
    assert.match(manifest, new RegExp(`android\\.permission\\.health\\.${recht}`));
  }
  assert.match(manifest, /androidx\.core\.content\.FileProvider/);
  assert.match(manifest, /@xml\/file_paths/);
});

test('Android-Backup-Regeln schließen App-Daten vollständig aus', async () => {
  const regeln = await readFile(join(android, 'app/src/main/res/xml/data_extraction_rules.xml'), 'utf8');
  assert.match(regeln, /<cloud-backup[\s\S]*<exclude domain="database" path="\."\s*\/>/);
  assert.match(regeln, /<device-transfer[\s\S]*<exclude domain="sharedpref" path="\."\s*\/>/);
});

test('Capacitor-Plugins: Kamera, Barcode und Filesystem sind registriert', async (t) => {
  // capacitor.plugins.json entsteht erst bei `npx cap sync` und ist deshalb bewusst nicht im Repo.
  const datei = join(android, 'app/src/main/assets/capacitor.plugins.json');
  if (!existsSync(datei)) {
    t.skip('capacitor.plugins.json fehlt – erst nach `npm run android:sync` vorhanden.');
    return;
  }
  const plugins = JSON.parse(await readFile(datei, 'utf8'));
  const pakete = plugins.map((plugin) => plugin.pkg);
  assert.ok(pakete.includes('@capacitor/camera'));
  assert.ok(pakete.includes('@capacitor-mlkit/barcode-scanning'));
  assert.ok(pakete.includes('@capacitor/filesystem'));
});
