import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const script = await readFile(new URL('../public/dialog-viewport.js', import.meta.url), 'utf8');

function umgebung({ hoehe = 800, breite = 400, viewport = null } = {}) {
  const werte = new Map();
  const window = Object.assign(new EventTarget(), {
    innerHeight: hoehe,
    innerWidth: breite,
    visualViewport: viewport && Object.assign(new EventTarget(), viewport),
  });
  const document = { documentElement: { style: { setProperty: (name, wert) => werte.set(name, wert) } } };
  runInNewContext(script, { window, document });
  return { window, werte };
}

test('Dialogrechteck folgt dem Fenster auch ohne VisualViewport', () => {
  const { window, werte } = umgebung();
  assert.equal(werte.get('--dialog-hoehe'), '800px');
  assert.equal(werte.get('--dialog-unten'), '0px');
  window.innerHeight = 480;
  window.dispatchEvent(new Event('resize'));
  assert.equal(werte.get('--dialog-hoehe'), '480px');
  assert.equal(werte.get('--dialog-unten'), '0px');
});

test('Überlagernde Tastatur begrenzt das sichtbare Rechteck einmalig', () => {
  const { window, werte } = umgebung({ viewport: { height: 800, width: 400, offsetTop: 0, offsetLeft: 0 } });
  window.visualViewport.height = 480;
  window.visualViewport.dispatchEvent(new Event('resize'));
  assert.equal(werte.get('--dialog-hoehe'), '480px');
  assert.equal(werte.get('--dialog-unten'), '320px');
  window.visualViewport.height = 800;
  window.visualViewport.dispatchEvent(new Event('resize'));
  assert.equal(werte.get('--dialog-hoehe'), '800px');
  assert.equal(werte.get('--dialog-unten'), '0px');
});

test('Android adjustResize zieht die Tastaturhöhe kein zweites Mal ab', () => {
  const { window, werte } = umgebung({
    hoehe: 480,
    viewport: { height: 480, width: 400, offsetTop: 0, offsetLeft: 0 },
  });
  assert.equal(werte.get('--dialog-hoehe'), '480px');
  assert.equal(werte.get('--dialog-unten'), '0px');
  window.innerHeight = 800;
  window.visualViewport.height = 800;
  window.dispatchEvent(new Event('resize'));
  assert.equal(werte.get('--dialog-hoehe'), '800px');
});

test('Verschobener sichtbarer Viewport wird bei Scroll und Zoom nachgeführt', () => {
  const { window, werte } = umgebung({
    viewport: { height: 450, width: 360, offsetTop: 24, offsetLeft: 20 },
  });
  assert.equal(werte.get('--dialog-oben'), '24px');
  assert.equal(werte.get('--dialog-unten'), '326px');
  assert.equal(werte.get('--dialog-links'), '20px');
  assert.equal(werte.get('--dialog-rechts'), '20px');
  window.visualViewport.offsetTop = 40;
  window.visualViewport.dispatchEvent(new Event('scroll'));
  assert.equal(werte.get('--dialog-oben'), '40px');
  assert.equal(werte.get('--dialog-unten'), '310px');
});

test('Hauptseite lädt die Dialogregeln nach den bestehenden Themen', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.ok(html.indexOf('/dialog-viewport.css') > html.indexOf('/kospa/darstellung.css'));
  assert.ok(html.indexOf('/dialog-viewport.js') < html.indexOf('src="/app.js'));
  const css = await readFile(new URL('../public/dialog-viewport.css', import.meta.url), 'utf8');
  assert.match(css, /body\.heute-theme dialog\[open\]/);
  assert.match(css, /max-height: calc\(var\(--dialog-hoehe, 100dvh\) - 1rem\)/);
  assert.match(css, /margin: auto/);
  assert.doesNotMatch(css, /--tastatur/);
});

test('Chat begrenzt den Verlauf und hält die Eingabeleiste im sichtbaren Rechteck', async () => {
  const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /chatDlg\.classList\.add\('ki-chat-dialog'\)/);
  const css = await readFile(new URL('../public/dialog-viewport.css', import.meta.url), 'utf8');
  assert.match(css, /dialog\.ki-chat-dialog\[open\]\s*\{[^}]*height: calc\(var\(--dialog-hoehe, 100dvh\) - 1rem\)/);
  assert.match(css, /\.ki-chat-dialog \.ki-chat\s*\{[^}]*height: 100%;[^}]*min-height: 0/);
  assert.match(css, /\.ki-chat-dialog \.ki-chat-verlauf\s*\{[^}]*min-height: 0;[^}]*max-height: none/);
  assert.match(css, /\.ki-chat-dialog \.ki-chat-fuss\s*\{[^}]*margin-top: auto/);
});

test('Android berücksichtigt IME-Inset zusammen mit Systemleisten im WebView-Rechteck', async () => {
  const native = new URL('../android/app/src/main/', import.meta.url);
  const manifest = await readFile(new URL('AndroidManifest.xml', native), 'utf8');
  assert.match(manifest, /android:windowSoftInputMode="adjustResize"/);
  const activity = await readFile(new URL('java/de/kostbar/app/MainActivity.java', native), 'utf8');
  assert.match(activity, /KeyboardInsets\.einrichten\(this, getBridge\(\)\.getWebView\(\)\)/);
  const insets = await readFile(new URL('java/de/kostbar/app/KeyboardInsets.java', native), 'utf8');
  assert.match(insets, /WindowCompat\.setDecorFitsSystemWindows\(activity\.getWindow\(\), false\)/);
  assert.match(insets, /getInsets\([\s\S]*Type\.systemBars\(\)[\s\S]*\| WindowInsetsCompat\.Type\.displayCutout\(\)[\s\S]*\| WindowInsetsCompat\.Type\.ime\(\)/);
  assert.match(insets, /margins\.bottomMargin = insets\.bottom/);
  assert.match(insets, /ViewCompat\.requestApplyInsets\(web\)/);
});
