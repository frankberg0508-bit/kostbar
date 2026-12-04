// Platzhalterdaten für ein Konto: 90 Tage Verlauf für Statistik und Widgets.
// Aufruf: node scripts/demo-90-tage.mjs [--konto admin] [--tage 90]
//         node scripts/demo-90-tage.mjs --konto admin --entfernen
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const konto = arg('konto', 'admin');
const tage = Number(arg('tage', '90'));
const entfernen = args.includes('--entfernen');
const pfad = 'User/' + konto + '/daten.db';
if (!existsSync(pfad)) { console.error('Kein Konto-Ordner: ' + pfad); process.exit(1); }

const db = new DatabaseSync(pfad);
// Rezepte liegen in der globalen Katalog-DB; die Platzhalter brauchen keine
// Fremdschlüsselprüfung gegen Tabellen, die in der Konto-DB nicht existieren.
db.exec('PRAGMA foreign_keys = OFF');
const p2 = (n) => String(n).padStart(2, '0');
const iso = (d) => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
const heute = new Date(); heute.setHours(12, 0, 0, 0);
const tageListe = [];
for (let i = tage - 1; i >= 0; i -= 1) {
  const d = new Date(heute); d.setDate(d.getDate() - i);
  tageListe.push({ iso: iso(d), wochentag: d.getDay() });
}
let seed = 20261129;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const zwischen = (a, b) => a + rnd() * (b - a);

const raeumen = () => {
  db.prepare("DELETE FROM nutrition_entries WHERE source_type='custom' AND source_id='platzhalter'").run();
  db.prepare("DELETE FROM weight_entries WHERE note='Platzhalter'").run();
  db.prepare("DELETE FROM glucose_readings WHERE note='Platzhalter'").run();
  db.prepare("DELETE FROM steps WHERE note='Platzhalter'").run();
  db.prepare("DELETE FROM injections WHERE note='Platzhalter'").run();
  db.prepare("DELETE FROM day_notes WHERE text LIKE '%(Platzhalter)%'").run();
  db.prepare('DELETE FROM water_entries').run();
};

db.exec('BEGIN');
raeumen();
if (entfernen) {
  db.exec('COMMIT');
  console.log('Platzhalter aus ' + konto + ' entfernt.');
  process.exit(0);
}

const speisen = [
  ['Haferflocken mit Beeren', 380, 58, 14, 8],
  ['Vollkornbrot mit Käse', 420, 44, 20, 16],
  ['Rührei mit Tomaten', 340, 6, 24, 24],
  ['Joghurt mit Nüssen', 290, 18, 15, 17],
  ['Hähnchen mit Reis und Brokkoli', 640, 62, 45, 20],
  ['Linsensuppe mit Brot', 520, 58, 24, 18],
  ['Putengeschnetzeltes mit Kartoffeln', 590, 48, 44, 22],
  ['Vollkornnudeln mit Gemüse', 560, 72, 22, 18],
  ['Lachs mit Ofengemüse', 610, 24, 42, 36],
  ['Gemüsecurry mit Reis', 540, 66, 16, 22],
  ['Abendbrot mit Aufschnitt', 460, 40, 22, 22],
  ['Salat mit Feta und Ei', 380, 14, 20, 26],
  ['Kürbissuppe mit Brötchen', 410, 46, 12, 17],
  ['Quark mit Obst', 300, 30, 22, 8],
  ['Nudelauflauf', 620, 58, 28, 28],
];
const rollen = ['fruehstueck', 'mittag', 'abend', 'snack'];
const zeiten = ['08:10', '12:40', '18:30', '16:00'];
const essenEinfuegen = db.prepare(`INSERT INTO nutrition_entries
  (user_id, date, time, role, source_type, source_id, title, amount, unit, grams, preparation, nutrition_json,
   kcal, carbs, protein, fat, fiber, sugar, estimated, status)
  VALUES (1, ?, ?, ?, 'custom', 'platzhalter', ?, ?, 'g', ?, 'verzehrfertig', '{}', ?, ?, ?, ?, ?, ?, 1, 'eaten')`);

const gewichtEinfuegen = db.prepare('INSERT OR REPLACE INTO weight_entries (user_id, date, weight_kg, note) VALUES (1, ?, ?, ?)');
const glucoseEinfuegen = db.prepare(`INSERT INTO glucose_readings
  (user_id, measured_at, mg_dl, unit, occasion, note) VALUES (1, ?, ?, 'mg/dl', ?, 'Platzhalter')`);
const schritteEinfuegen = db.prepare('INSERT OR REPLACE INTO steps (date, steps, note) VALUES (?, ?, ?)');
const wasserEinfuegen = db.prepare('INSERT INTO water_entries (user_id, date, ml) VALUES (1, ?, ?)');
const spritzeEinfuegen = db.prepare('INSERT INTO injections (date, time, product, dose, unit, note) VALUES (?, ?, ?, ?, ?, ?)');
const notizEinfuegen = db.prepare('INSERT OR REPLACE INTO day_notes (date, text) VALUES (?, ?)');

const gStart = 85.2;
tageListe.forEach((t, i) => {
  if (i !== tageListe.length - 1 && i % 2 !== 0) return;
  const trend = gStart - (i / Math.max(1, tageListe.length - 1)) * 3.1;
  const wert = Math.round((trend + zwischen(-0.35, 0.35)) * 10) / 10;
  gewichtEinfuegen.run(t.iso, Math.min(400, Math.max(25, wert)), 'Platzhalter');
});

for (const t of tageListe) {
  const anzahl = 3 + (rnd() > 0.4 ? 1 : 0);
  const genutzt = new Set();
  for (let i = 0; i < anzahl; i += 1) {
    let index = Math.floor(rnd() * speisen.length);
    while (genutzt.has(index)) index = (index + 1) % speisen.length;
    genutzt.add(index);
    const [titel, kcal, kh, eiweiss, fett] = speisen[index];
    const faktor = zwischen(0.85, 1.25);
    const wert = (n) => Math.round(n * faktor);
    essenEinfuegen.run(t.iso, zeiten[i], rollen[i], titel, Math.round(180 * faktor), Math.round(180 * faktor),
      wert(kcal), wert(kh), wert(eiweiss), wert(fett), Math.round(wert(kh) * 0.12), Math.round(wert(kh) * 0.18));
  }

  const nuechtern = Math.round(zwischen(88, 112));
  glucoseEinfuegen.run(t.iso + 'T07:30', nuechtern, 'nuechtern');
  if (rnd() > 0.25) glucoseEinfuegen.run(t.iso + 'T14:10', Math.round(zwischen(125, 168)), 'nach_mittag');

  const basis = t.wochentag === 0 || t.wochentag === 6 ? zwischen(2200, 6500) : zwischen(4200, 11500);
  schritteEinfuegen.run(t.iso, Math.round(basis / 10) * 10, 'Platzhalter');

  let rest = Math.round(zwischen(1600, 2600) / 50) * 50;
  while (rest > 0) {
    const menge = Math.min(rest, [250, 300, 400, 500][Math.floor(rnd() * 4)]);
    wasserEinfuegen.run(t.iso, menge);
    rest -= menge;
  }
}

// Spritze: wöchentlich, Dosis steigt über die Wochen.
const dosen = [0.25, 0.25, 0.25, 0.5, 0.5, 0.5, 0.5, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0];
for (let i = 0; i < tageListe.length; i += 7) {
  const t = tageListe[i];
  const dosis = dosen[Math.min(dosen.length - 1, Math.floor(i / 7))];
  spritzeEinfuegen.run(t.iso, '08:00', 'semaglutid', dosis, 'mg', 'Platzhalter');
}

// Ein paar Notizen, damit das Tagesjournal nicht leer wirkt.
const notizen = [
  'Ruhiger Tag, abends noch eine Runde spazieren.',
  'Neues Rezept ausprobiert – bleibt in der Sammlung.',
  'Schlecht geschlafen, dafür früh wach.',
  'Lange Sitzung, wenig Bewegung. Morgen wieder mehr.',
  'Wasser vergessen, abends nachgeholt.',
  'Guter Lauf, Beine fühlen sich leicht an.',
  'Wochenplanung gemacht, Einkauf steht.',
  'Kopfschmerzen am Nachmittag, danach besser.',
  'Sonntagsspaziergang mit der Familie.',
];
notizen.forEach((text, i) => {
  const t = tageListe[Math.min(tageListe.length - 1, i * 10)];
  notizEinfuegen.run(t.iso, text + ' (Platzhalter)');
});

// Ziele setzen, damit Ziel-Chips und Diagramme etwas anzeigen.
const ziel = { target_kcal: 2200, target_steps: 8000, target_glucose: 110, target_weight_kg: 82, weight_direction: 'halten' };
db.prepare("INSERT INTO settings (key, value) VALUES ('goals', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
  .run(JSON.stringify(ziel));
db.prepare("INSERT INTO settings (key, value) VALUES ('spritze', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
  .run(JSON.stringify({ product: 'semaglutid', rhythmus: 'woechentlich', dose: 1, unit: 'mg', dosen: 1, intervall: 4 }));

db.exec('COMMIT');

for (const tabelle of ['nutrition_entries', 'weight_entries', 'glucose_readings', 'steps', 'water_entries', 'injections', 'day_notes']) {
  const bedingung = tabelle === 'nutrition_entries' ? " WHERE source_id='platzhalter'"
    : ['weight_entries', 'glucose_readings', 'steps', 'injections'].includes(tabelle) ? " WHERE note='Platzhalter'"
      : tabelle === 'day_notes' ? " WHERE text LIKE '%(Platzhalter)%'" : '';
  console.log(tabelle + ': ' + db.prepare('SELECT count(*) c FROM ' + tabelle + bedingung).get().c);
}
