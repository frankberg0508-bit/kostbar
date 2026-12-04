// R1: KI-Bilder als Rückfall (katalog/ki-bilder/ki-bilder.json), Kennzeichnung image_ai, sichere Bildroute /ki-bilder/….
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, cpSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { openDb } from '../src/db.js';
import { createHandler } from '../src/app.js';
import { seedRecipes } from '../src/seed.js';
import { importKatalog, formatReport, seedSlug } from '../src/katalog.js';
import { normalizeImagePath, imageUrl, findRecipeIdBySlug, getRecipe } from '../src/recipes.js';
import { serviceWorker, IMAGE_CACHE } from './helpers/service-worker.js';

const here = dirname(fileURLToPath(import.meta.url));
const FIX = join(here, 'fixtures', 'katalog');
const pub = join(here, '..', 'public');
const JPG = readFileSync(join(FIX, 'bilder', 'rezepte', 'quark-beeren.jpg'));
const eintrag = (slug, bild) => ({ slug, quelle: 'eigen', titel: slug, bild, prompt: 'Foto', seed: 1, modell: 'FLUX.1 [schnell] fp8', lizenz: 'Apache-2.0 (Modell); KI-generiert' });

// Katalog-Kopie mit ki-bilder/: Rührei (Katalogbild fehlt) bekommt ein KI-Bild, Quark hat ein echtes Foto (bleibt),
// ein Startrezept (seed-…), ein Eintrag mit fehlender Datei, einer mit Pfadausbruch, einer ohne Rezept.
function katalogMitKi() {
  const kat = mkdtempSync(join(tmpdir(), 'mahlzeit-ki-'));
  cpSync(FIX, kat, { recursive: true });
  mkdirSync(join(kat, 'ki-bilder'));
  for (const f of ['ruehrei-hafer.jpg', 'quark-beeren.jpg', 'seed-walnuesse-eine-handvoll.png']) writeFileSync(join(kat, 'ki-bilder', f), JPG);
  writeFileSync(join(kat, 'ki-bilder', 'README.md'), 'nicht ausliefern');
  writeFileSync(join(kat, 'ki-bilder', 'ki-bilder.json'), JSON.stringify([
    eintrag('ruehrei-hafer', 'ki-bilder/ruehrei-hafer.jpg'),
    eintrag('quark-beeren', 'ki-bilder/quark-beeren.jpg'),
    eintrag('seed-walnuesse-eine-handvoll', 'ki-bilder/seed-walnuesse-eine-handvoll.png'),
    eintrag('seed-ruehrei-mit-vollkornbrot', 'ki-bilder/fehlt.jpg'),
    eintrag('extern-quark', 'ki-bilder/../zutaten.json'),
    eintrag('gibt-es-nicht', 'ki-bilder/ruehrei-hafer.jpg'),
  ]));
  return kat;
}

test('R1 Bildpfade: ki-bilder/… ist erlaubt (auch mit Präfix katalog/), Ausbruch und Nicht-Bilder nicht', () => {
  assert.equal(normalizeImagePath('ki-bilder/x.jpg'), 'ki-bilder/x.jpg');
  assert.equal(normalizeImagePath('katalog/ki-bilder/x.png'), 'ki-bilder/x.png');
  for (const bad of ['ki-bilder/', 'ki-bilder/../zutaten.json', 'ki-bilder/../bilder/x.jpg', 'ki-bilder/ki-bilder.json', 'ki-bilder/README.md', 'ki/x.jpg'])
    assert.throws(() => normalizeImagePath(bad), undefined, bad);
  assert.equal(imageUrl('ki-bilder/a b.jpg'), '/ki-bilder/a%20b.jpg');
});

test('R1 Startrezepte: slug = seed- + Titel ohne Umlaute', () => {
  assert.equal(seedSlug('Walnüsse (eine Handvoll)'), 'seed-walnuesse-eine-handvoll');
  assert.equal(seedSlug('Mittagstisch: Hacksteaks in Pfefferrahmsauce, Bohnen, Salzkartoffeln'), 'seed-mittagstisch-hacksteaks-in-pfefferrahmsauce-bohnen-salzkartoffeln');
  assert.equal(seedSlug('Salat mit Eiern, Hüttenkäse und Kartoffeln'), 'seed-salat-mit-eiern-huettenkaese-und-kartoffeln');
  assert.equal(seedSlug('Süß & sauer: Straße'), 'seed-suess-sauer-strasse');
});

test('R1 Import: Rezept ohne Bild bekommt das KI-Bild (image_ai = 1); echtes Foto hat Vorrang; idempotent', () => {
  const kat = katalogMitKi();
  try {
    const db = openDb(':memory:');
    seedRecipes(db);
    const b = importKatalog(db, kat);
    const ei = getRecipe(db, findRecipeIdBySlug(db, 'ruehrei-hafer'));
    assert.deepEqual([ei.image, ei.image_url, ei.image_ai, ei.image_author, ei.image_license, ei.image_source],
      ['ki-bilder/ruehrei-hafer.jpg', '/ki-bilder/ruehrei-hafer.jpg', true, 'FLUX.1 [schnell] fp8', 'Apache-2.0 (Modell); KI-generiert', null]);
    const quark = getRecipe(db, findRecipeIdBySlug(db, 'quark-beeren'));
    assert.deepEqual([quark.image, quark.image_ai], ['bilder/rezepte/quark-beeren.jpg', false]);
    const nuss = db.prepare(`SELECT image, image_ai FROM recipes WHERE title='Walnüsse (eine Handvoll)'`).get();
    assert.deepEqual({ ...nuss }, { image: 'ki-bilder/seed-walnuesse-eine-handvoll.png', image_ai: 1 });
    assert.equal(b.kibilder.neu, 2);
    const hinweise = b.kibilder.hinweise.map(h => `${h.id}: ${h.text}`).join('\n');
    assert.match(hinweise, /seed-ruehrei-mit-vollkornbrot: .*fehlt/);
    assert.match(hinweise, /gibt-es-nicht: .*kein Rezept/);
    assert.deepEqual(b.kibilder.uebersprungen.map(u => u.id), ['extern-quark']);
    assert.match(formatReport(b), /^KI-Bilder: 2 neu, 0 aktualisiert, 1 übersprungen$/m);
    // zweiter Lauf: gleiche Bilder, nichts neu
    const b2 = importKatalog(db, kat);
    assert.deepEqual([b2.kibilder.neu, b2.kibilder.aktualisiert], [0, 2]);
    assert.equal(getRecipe(db, ei.id).image_ai, true);
    assert.equal(getRecipe(db, ei.id).image_author, 'FLUX.1 [schnell] fp8');
    // Bekommt das Rezept später ein echtes Foto im Katalog, gewinnt das Foto
    const rz = JSON.parse(readFileSync(join(kat, 'rezepte.json'), 'utf8'));
    rz.rezepte.find(r => r.slug === 'ruehrei-hafer').bild = 'bilder/rezepte/quark-beeren.jpg';
    writeFileSync(join(kat, 'rezepte.json'), JSON.stringify(rz));
    importKatalog(db, kat);
    const echt = getRecipe(db, ei.id);
    assert.deepEqual([echt.image, echt.image_ai, echt.image_author], ['bilder/rezepte/quark-beeren.jpg', false, 'Niemand']);
  } finally { rmSync(kat, { recursive: true, force: true }); }
});

test('R1 Fehlt ki-bilder.json, wird der Teil mit Meldung übersprungen', () => {
  const db = openDb(':memory:');
  const b = importKatalog(db, FIX);
  assert.equal(b.kibilder.gelesen, false);
  assert.match(formatReport(b), /^KI-Bilder: ki-bilder\.json fehlt — übersprungen$/m);
});

// ---------- Bildroute und API ----------
let srv, base, db, kat;
before(async () => {
  kat = katalogMitKi();
  db = openDb(':memory:');
  seedRecipes(db);
  importKatalog(db, kat);
  srv = createServer(createHandler(db, pub, { katalogDir: kat }));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => { srv.close(); rmSync(kat, { recursive: true, force: true }); });
const roh = (path) => new Promise((res) => {
  const s = net.connect(srv.address().port, '127.0.0.1', () => s.write(`GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${srv.address().port}\r\nConnection: close\r\n\r\n`));
  let d = ''; s.on('data', c => d += c); s.on('end', () => res(d));
});

test('R1 GET /ki-bilder/… liefert nur Bilder aus <KATALOG_DIR>/ki-bilder', async () => {
  const r = await fetch(base + '/ki-bilder/ruehrei-hafer.jpg');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/jpeg');
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), JPG);
  assert.equal((await fetch(base + '/ki-bilder/seed-walnuesse-eine-handvoll.png')).headers.get('content-type'), 'image/png');
  for (const p of ['/ki-bilder/ki-bilder.json', '/ki-bilder/README.md', '/ki-bilder/gibtsnicht.jpg']) assert.equal((await fetch(base + p)).status, 404, p);
  assert.equal((await fetch(base + '/ki-bilder/ruehrei-hafer.jpg', { method: 'POST' })).status, 405);
});

test('R1 GET /ki-bilder/… wehrt Pfadausbruch ab (.., %2e%2e, %2f, %5c, %00)', async () => {
  for (const p of ['/ki-bilder/..%2fzutaten.json', '/ki-bilder/%2e%2e%2fzutaten.json', '/ki-bilder/..%5czutaten.json', '/ki-bilder/../zutaten.json',
    '/ki-bilder/..%2fbilder%2frezepte%2fquark-beeren.jpg', '/ki-bilder/..%5c..%5c..%5cpackage.json', '/ki-bilder/%00.jpg', '/ki-bilder/%2e%2e/%2e%2e/server.js']) {
    const antwort = await roh(p);
    const status = Number(antwort.split(' ')[1]);
    assert.ok([400, 403, 404].includes(status), `${p} → ${status}`);
    assert.doesNotMatch(antwort, /"zutaten"|createServer|\xff\xd8/, p);
  }
});

test('R1 API: image_ai am Rezept und im Plan; UI zeigt „KI-Bild" und SW cacht /ki-bilder/', async () => {
  const id = findRecipeIdBySlug(db, 'ruehrei-hafer');
  const r = await (await fetch(base + `/api/recipes/${id}`)).json();
  assert.equal(r.image_ai, true);
  const liste = await (await fetch(base + '/api/recipes')).json();
  assert.equal(liste.find(x => x.id === id).image_ai, true);
  const p = await (await fetch(base + '/api/plan/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ weekStart: '2026-11-16', seed: 1 }) })).json();
  for (const d of p.days) for (const it of Object.values(d.items)) if (it && !it.fixed) assert.equal(typeof it.image_ai, 'boolean');
  const js = await (await fetch(base + '/app.js')).text();
  assert.match(js, /KI-Bild/);
  const sw = serviceWorker(async () => new Response('jpg', { headers: { 'content-type': 'image/jpeg' } }));
  await sw.anfrage('/ki-bilder/ruehrei-hafer.jpg');
  assert.deepEqual(await sw.eintraege(IMAGE_CACHE), ['/ki-bilder/ruehrei-hafer.jpg']);
});
