#!/usr/bin/env node
// Dubletten-Verdacht im Produktkatalog auflisten.
// Nur lesend: öffnet die Datenbank mit readOnly, schreibt nichts.
//
//   node scripts/dubletten.mjs                 # Zusammenfassung
//   node scripts/dubletten.mjs --liste         # zusätzlich alle Verdachtsfälle
//   node scripts/dubletten.mjs --db /pfad/x.db
//
// Ein Barcode ist eindeutig (UNIQUE) — echte Doppel-Einträge kann es also nicht geben.
// Verdächtig sind Produkte mit gleichem Namen, gleicher Marke, gleicher Packung und
// identischen Nährwerten, die unter verschiedenen Barcodes liegen. Das ist meistens
// ein anderer Handelsartikel (andere Charge, andere Größe), kann aber auch ein
// doppelt erfasstes Produkt sein — deshalb nur Verdacht, keine Löschung.

import { DatabaseSync } from 'node:sqlite';

const args = process.argv.slice(2);
const liste = args.includes('--liste');
const dbPfad = args.includes('--db') ? args[args.indexOf('--db') + 1] : new URL('../data/kostbar-alt.db', import.meta.url).pathname;

const norm = (s) => String(s ?? '').toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .replace(/[^a-z0-9]+/g, ' ').trim();

const db = new DatabaseSync(dbPfad, { readOnly: true });
const zeilen = db.prepare(`SELECT barcode, name, brand, pack_amount, pack_unit,
    kcal, carbs, protein, fat, source FROM products`).all();

const nachBarcode = new Map();
for (const p of zeilen) nachBarcode.set(p.barcode, (nachBarcode.get(p.barcode) ?? 0) + 1);
const doppelteBarcodes = [...nachBarcode].filter(([, n]) => n > 1);

const gruppen = new Map();
for (const p of zeilen) {
  const schluessel = [norm(p.name), norm(p.brand), p.pack_amount ?? '', p.pack_unit ?? ''].join('|');
  if (!gruppen.has(schluessel)) gruppen.set(schluessel, []);
  gruppen.get(schluessel).push(p);
}

const signatur = (p) => [p.kcal, p.carbs, p.protein, p.fat]
  .map((v) => (v == null ? '-' : Number(v).toFixed(1))).join('/');

const verdacht = [...gruppen.values()]
  .filter((g) => g.length > 1 && new Set(g.map(signatur)).size === 1)
  .sort((a, b) => b.length - a.length);

console.log(`Datenbank: ${dbPfad}`);
console.log(`Produkte: ${zeilen.length}`);
console.log(`Gleicher Barcode mehrfach: ${doppelteBarcodes.length} (muss 0 sein, Barcode ist UNIQUE)`);
console.log(`Verdachtsgruppen (Name + Marke + Packung + Nährwerte gleich): ${verdacht.length}`);
console.log(`Produkte in diesen Gruppen: ${verdacht.reduce((s, g) => s + g.length, 0)}`);

if (liste) {
  console.log('');
  for (const g of verdacht) {
    console.log(`${g.length}×  ${g[0].name}${g[0].brand ? ' · ' + g[0].brand : ''}  [${signatur(g[0])}]`);
    for (const p of g) console.log(`     ${p.barcode}  ${p.pack_amount ?? '?'} ${p.pack_unit ?? ''}  ${p.source ?? ''}`);
  }
}
