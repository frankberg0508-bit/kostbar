import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const java = await readFile(new URL('../android/app/src/main/java/de/kostbar/app/MainActivity.java', import.meta.url), 'utf8');
const kotlin = await readFile(new URL('../android/app/src/main/java/de/kostbar/app/KostbarPlugin.kt', import.meta.url), 'utf8');
const manifest = await readFile(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
const gradle = await readFile(new URL('../android/app/build.gradle', import.meta.url), 'utf8');

test('Google-Login startet AuthTab mit registriertem Rueckruf und passender Bibliothek', () => {
  assert.match(gradle, /implementation "androidx\.browser:browser:1\.9\.0"/);
  const registration = java.indexOf('AuthTabIntent.registerActivityResultLauncher');
  assert.ok(registration >= 0 && registration < java.indexOf('public void onCreate'));
  assert.match(java, /ergebnis\.resultCode == AuthTabIntent\.RESULT_OK && ergebnis\.resultUri != null/);
  assert.match(java, /anmeldungPruefen\(new Intent\(Intent\.ACTION_VIEW, ergebnis\.resultUri\)\)/);
  assert.match(java, /\.appendQueryParameter\("app", "1"\)/);
  assert.match(java, /\.appendQueryParameter\("auth", "1"\)/);
  assert.match(java, /getQueryParameter\("token"\)[\s\S]*appendQueryParameter\("token", token\)/);
  assert.match(java, /\.launch\(googleAnmeldung, ziel\.build\(\), "kostbar"\)/);
});

test('Native Plugin delegiert nur den internen Google-Start an AuthTab auf dem UI-Thread', () => {
  assert.match(kotlin, /uri\.scheme == "https" && uri\.host == "beispiel\.de" && uri\.path == "\/api\/konto\/google\/start"/);
  assert.match(kotlin, /hauptfenster\.runOnUiThread[\s\S]*hauptfenster\.openGoogleLogin\(uri\)/);
  assert.match(kotlin, /Intent\(Intent\.ACTION_VIEW, uri\)/, 'andere externe Links verwenden weiterhin den Systemhandler');
});

test('Fallback-Deep-Link bleibt registriert und wird nur einmal pro Intent verarbeitet', () => {
  assert.match(manifest, /android:launchMode="singleTask"/);
  assert.match(manifest, /android:scheme="kostbar" android:host="anmelden"/);
  assert.match(java, /protected void onNewIntent\(Intent intent\)[\s\S]*super\.onNewIntent\(intent\);[\s\S]*anmeldungPruefen\(intent\)/);
  assert.doesNotMatch(java, /anmeldungPruefen\(getIntent\(\)\)/, 'Capacitor liefert den Start-Intent bereits ueber onNewIntent');
  assert.match(java, /code\.matches\("\[A-Za-z0-9_-\]\{16,64\}"\)/);
  assert.match(java, /catch \(IllegalArgumentException \| UnsupportedOperationException/);
  assert.match(java, /intent\.setData\(null\);[\s\S]*web\.loadUrl\(ziel\)/);
});
