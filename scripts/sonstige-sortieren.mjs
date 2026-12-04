#!/usr/bin/env node
// Sortiert Produkte aus „Sonstiges" per KI in die vorhandenen Gruppen ein.
// Läuft einmalig über den Rest; das Ergebnis steht danach fest in product_categories.
// Aufruf (aus dem Projektordner):
//   OLLAMA_KEY=$(cat unraid/ollama.key) node scripts/sonstige-sortieren.mjs
//   … --limit 500     nur 500 Produkte (zum Testen)
//   … --trocken       nichts schreiben, nur zeigen
import { DatabaseSync } from 'node:sqlite';
import { PRODUCT_CATEGORY_GROUPS } from '../src/product-categories.js';

const KEY = process.env.OLLAMA_KEY;
if (!KEY) { console.error('OLLAMA_KEY fehlt'); process.exit(2); }
const args = process.argv.slice(2);
const trocken = args.includes('--trocken');
const limit = args.includes('--limit') ? Number(args[args.indexOf('--limit') + 1]) : Infinity;
const MODELL = process.env.MODELL ?? 'beam';
const BLOCK = 50;

const GRUPPEN = {
  baby: 'Babynahrung (Säuglingsmilch, Breie, Gläschen)',
  supplements: 'Sportnahrung & Supplemente (Proteinpulver, Vitamine, Proteinriegel)',
  dairy: 'Milchprodukte & Eier (Milch, Joghurt, Quark, Käse, Butter, Sahne, Margarine, Eier)',
  beverages: 'Getränke (Wasser, Saft, Limonade, Kaffee, Tee, Bier, Wein, Spirituosen)',
  produce: 'Obst & Gemüse (frisch, Kräuter, Pilze, Kartoffeln, Tiefkühlgemüse)',
  meat_fish: 'Fleisch, Wurst & Fisch (auch Fleischersatz wie Tofu, Veggie-Würstchen)',
  bakery: 'Brot & Backwaren (Brot, Brötchen, Toast, Croissant, Zwieback)',
  grains: 'Getreide, Nudeln & Reis (Haferflocken, Müsli, Mehl, Backmischung)',
  ready: 'Fertiggerichte & Tiefkühl (Pizza, Suppen, Aufläufe, Falafel, Fertigmahlzeit)',
  pantry: 'Vorrat, Saucen & Öle (Konserven, Saucen, Senf, Ketchup, Gewürze, Öl, Essig, Zucker, Nüsse, Trockenobst)',
  sweets: 'Süßes & Snacks (Schokolade, Bonbons, Kekse, Chips, Eis, Konfitüre, Aufstrich)',
  other: 'Sonstiges (passt nichts davon, oder Nicht-Lebensmittel)',
};
const SYSTEM = `Du sortierst Lebensmittelprodukte in feste Gruppen. Antowrte ausschließlich mit JSON, ohne Erklärung.
Erlaubte Gruppen: ${Object.keys(GRUPPEN).join(', ')}.
Format: {"1":"beverages","2":"other"} — Schlüssel ist die laufende Nummer, Wert die Gruppe.
Wenn du unsicher bist, nimm "other".`;

const db = new DatabaseSync(process.env.KOSTBAR_DB || 'data/kostbar-alt.db');
db.exec('PRAGMA busy_timeout = 30000');
db.exec('PRAGMA synchronous = NORMAL');

const offen = db.prepare(`SELECT p.barcode, p.name, p.brand FROM products p
  JOIN product_categories pc ON pc.barcode = p.barcode
  WHERE pc.group_key = 'other' ORDER BY p.id`).all().slice(0, limit);
console.log(`${offen.length} Produkte in Sonstiges, Modell ${MODELL}, ${trocken ? 'nur anzeigen' : 'wird geschrieben'}`);

const setze = db.prepare(`UPDATE product_categories SET group_key=?, sub_key=?, source='ki', confidence=? WHERE barcode=?`);
const untergruppe = (g) => (PRODUCT_CATEGORY_GROUPS[g]?.defaultSub) ?? 'other';

async function block(produkte) {
  const liste = produkte.map((p, i) => `${i + 1}. ${p.name}${p.brand ? ' (' + p.brand + ')' : ''}`).join('\n');
  const res = await fetch('https://ollama.com/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ model: MODELL, stream: false, format: 'json', think: false,
      messages: [{ role: 'system', content: SYSTEM },
        { role: 'user', content: `Gruppen:\n${Object.entries(GRUPPEN).map(([k, v]) => k + ' = ' + v).join('\n')}\n\nProdukte:\n${liste}` }] }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  const roh = (j?.message?.content ?? '').replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim();
  try { return JSON.parse(roh); } catch { return {}; }
}

let geaendert = 0, offenGeblieben = 0, fehler = 0, erledigt = 0;
const t0 = Date.now();
const bloecke = [];
for (let i = 0; i < offen.length; i += BLOCK) bloecke.push(offen.slice(i, i + BLOCK));
let naechster = 0;
// Mehrere Blöcke gleichzeitig: Die Antwortzeit je Block liegt bei rund sechs Sekunden,
// nacheinander würde der ganze Katalog über eine Stunde dauern.
const PARALLEL = Number(process.env.PARALLEL ?? 3);

async function arbeiter() {
  while (naechster < bloecke.length) {
    const nr = naechster++;
    const teil = bloecke[nr];
    let map;
    try { map = await block(teil); }
    catch (e) {
      fehler++;
      console.error(`Block ${nr + 1}: ${e.message}`);
      await new Promise(r => setTimeout(r, 2000));
      continue;
    }
    db.exec('BEGIN IMMEDIATE');
    try {
      teil.forEach((p, k) => {
        const g = String(map[String(k + 1)] ?? '').trim().toLowerCase();
        if (!Object.hasOwn(GRUPPEN, g) || g === 'other') { offenGeblieben++; return; }
        if (!trocken) setze.run(g, untergruppe(g), 90, p.barcode);
        geaendert++;
      });
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    erledigt += teil.length;
    if ((nr + 1) % 5 === 0) {
      const mins = (Date.now() - t0) / 60000;
      console.log(`${erledigt}/${offen.length} · eingeordnet ${geaendert} · bleibt ${offenGeblieben} · Fehler ${fehler} · ${mins.toFixed(1)} min · Rest ca. ${(mins / erledigt * (offen.length - erledigt)).toFixed(0)} min`);
    }
  }
}

await Promise.all(Array.from({ length: PARALLEL }, arbeiter));
console.log('fertig:', geaendert, 'eingeordnet,', offenGeblieben, 'in Sonstiges,', fehler, 'Blockfehler');
