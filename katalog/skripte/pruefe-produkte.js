#!/usr/bin/env node
// Prueft katalog/zutaten.json und katalog/produkte.json.
// Aufruf: node katalog/skripte/pruefe-produkte.js   (Exit-Code 1 bei Fehlern)
'use strict';
const fs = require('fs');
const path = require('path');

const KATALOG = path.resolve(__dirname, '..');
const PFLICHT = `magerquark skyr huettenkaese naturjoghurt_15 ei haehnchenbrust putenbrust putenhack lachs thunfisch_saft
hering makrele garnelen forelle feta harzer koerniger_frischkaese mozzarella_light gouda_light vollkornbrot roggenbrot
vollkornknaecke kartoffeln haferflocken_kernig haferkleie linsen_rot linsen_dose kichererbsen_dose kidneybohnen_dose
weisse_bohnen_dose vollkornreis vollkornnudeln kopfsalat rucola feldsalat spinat gurke tomate cherrytomaten paprika
radieschen zucchini aubergine champignons brokkoli blumenkohl gruene_bohnen rosenkohl erbsen_tk moehren spargel kohlrabi
lauch weisskohl sauerkraut zwiebel knoblauch ingwer himbeeren_tk erdbeeren heidelbeeren_tk beerenmischung_tk apfel zitrone
olivenoel rapsoel walnuesse mandeln haselnuesse erdnuesse leinsamen chiasamen avocado butter milch_15 tomaten_passiert
tomatenmark gemuesebruehe senf essig sojasauce zimt erythrit paprikapulver currypulver kraeuter_tk`.split(/\s+/);
const ABTEILUNGEN = ['Gemüse/Obst', 'Fleisch/Fisch/Eier', 'Milchprodukte', 'Trockenware', 'Konserven', 'Tiefkühl', 'Öle/Gewürze', 'Getränke'];
const NW = ['kcal', 'kh', 'zucker', 'eiweiss', 'fett', 'ballaststoffe'];

const fehler = [];
const warnungen = [];
const F = m => fehler.push(m);
const W = m => warnungen.push(m);

function lies(datei) {
  try { return JSON.parse(fs.readFileSync(path.join(KATALOG, datei), 'utf8')); }
  catch (e) { F(`${datei}: nicht lesbar (${e.message})`); return []; }
}
function bildOk(rel, wer) {
  const p = path.join(KATALOG, rel);
  if (!fs.existsSync(p)) return F(`${wer}: Bild fehlt (${rel})`), false;
  const g = fs.statSync(p).size;
  if (g <= 1024) return F(`${wer}: Bild zu klein (${g} B)`), false;
  return true;
}
function energie(w, regel) {
  if (regel === 'saeure') return null;
  const kh = regel === 'polyol' ? 0 : w.kh;
  const mitBal = kh * 4 + w.eiweiss * 4 + w.fett * 9 + (w.ballaststoffe || 0) * 2;
  const ohneBal = kh * 4 + w.eiweiss * 4 + w.fett * 9;
  const tol = Math.max(0.2 * w.kcal, 8);
  return (Math.abs(mitBal - w.kcal) <= tol || Math.abs(ohneBal - w.kcal) <= tol) ? null : Math.round(mitBal);
}

const zutaten = lies('zutaten.json');
const produkte = lies('produkte.json');
const zMap = new Map();

// ---- Zutaten
for (const z of zutaten) {
  const wer = `Zutat ${z.key}`;
  if (!/^[a-z0-9_]+$/.test(z.key || '')) F(`${wer}: key nicht snake_case`);
  if (zMap.has(z.key)) F(`${wer}: doppelt`);
  zMap.set(z.key, z);
  if (!z.name) F(`${wer}: name fehlt`);
  if (!ABTEILUNGEN.includes(z.abteilung)) F(`${wer}: Abteilung ungültig (${z.abteilung})`);
  if (!z.je100g || NW.some(f => typeof z.je100g[f] !== 'number')) F(`${wer}: je100g unvollständig`);
  else {
    const e = energie(z.je100g, z.energieRegel);
    if (e !== null) W(`${wer}: Energie ${z.je100g.kcal} kcal vs. berechnet ${e}`);
  }
  const p = z.packung;
  if (!p || !(p.menge > 0) || !['g', 'ml', 'stk'].includes(p.einheit) || !p.bezeichnung) F(`${wer}: Packung unvollständig`);
  if (p && p.einheit === 'stk' && !(z.stueckGewicht_g > 0)) F(`${wer}: Packung in Stück, aber kein stueckGewicht_g`);
  if (!z.quelle) F(`${wer}: quelle fehlt`);
  if (z.stand !== '2026-11-18') F(`${wer}: stand fehlt/abweichend`);
  if (z.bild === undefined) F(`${wer}: Feld bild fehlt`);
  else if (z.bild !== null) bildOk(z.bild, wer);
}
for (const k of PFLICHT) if (!zMap.has(k)) F(`Pflicht-Key fehlt: ${k}`);

// ---- Produkte
const codes = new Set();
let bilder = 0;
for (const p of produkte) {
  const wer = `Produkt ${p.barcode}`;
  if (!/^\d{8,14}$/.test(p.barcode || '')) F(`${wer}: Barcode ungültig`);
  if (codes.has(p.barcode)) F(`${wer}: doppelt`);
  codes.add(p.barcode);
  if (!p.name) F(`${wer}: name fehlt`);
  if (!zMap.has(p.zutatKey)) F(`${wer}: zutatKey "${p.zutatKey}" existiert nicht`);
  if (!p.packung || !(p.packung.menge > 0) || !['g', 'ml', 'stk'].includes(p.packung.einheit)) F(`${wer}: Packung unvollständig`);
  const w = p.je100g;
  if (!w || ['kcal', 'kh', 'eiweiss', 'fett'].some(f => typeof w[f] !== 'number')) F(`${wer}: Nährwerte unvollständig`);
  else {
    const z = zMap.get(p.zutatKey);
    const e = energie(w, z && z.energieRegel);
    if (e !== null) F(`${wer}: Energie unplausibel (${w.kcal} kcal vs. berechnet ${e})`);
  }
  if (!p.bild || !bildOk(p.bild, wer)) { if (!p.bild) F(`${wer}: bild fehlt`); } else bilder++;
  if (!/^https:\/\/images\.openfoodfacts\.org\//.test(p.bildQuelle || '')) F(`${wer}: bildQuelle keine OFF-URL`);
  if (p.quelle !== `off:${p.barcode}`) F(`${wer}: quelle falsch`);
  if (!p.lizenz || !/ODbL/.test(p.lizenz) || !/CC BY-SA/.test(p.lizenz)) F(`${wer}: lizenz fehlt`);
  if (p.stand !== '2026-11-18') F(`${wer}: stand fehlt/abweichend`);
}

// ---- Abdeckung
const ohneProdukt = [...zMap.keys()].filter(k => !produkte.some(p => p.zutatKey === k));
const ohneOff = zutaten.filter(z => !String(z.quelle).startsWith('off')).map(z => z.key);
const laeden = {};
for (const p of produkte) laeden[p.laden || 'ohne Zuordnung'] = (laeden[p.laden || 'ohne Zuordnung'] || 0) + 1;

console.log(`Zutaten: ${zutaten.length} (Pflicht-Keys: ${PFLICHT.filter(k => zMap.has(k)).length}/${PFLICHT.length})`);
console.log(`Zutaten mit Bild: ${zutaten.filter(z => z.bild).length}`);
console.log(`Produkte: ${produkte.length}, Bilder geprüft: ${bilder}`);
console.log(`Produkte je Laden: ${Object.entries(laeden).sort((a, b) => b[1] - a[1]).map(([l, n]) => `${l} ${n}`).join(', ')}`);
console.log(`Zutaten ohne Produkt (${ohneProdukt.length}): ${ohneProdukt.join(', ') || '-'}`);
console.log(`Zutaten-Nährwerte ohne OFF-Median (${ohneOff.length}): ${ohneOff.join(', ') || '-'}`);
for (const w of warnungen) console.log('WARNUNG ' + w);
for (const f of fehler) console.log('FEHLER  ' + f);
console.log(fehler.length ? `ERGEBNIS: ${fehler.length} Fehler, ${warnungen.length} Warnungen` : `ERGEBNIS: OK (0 Fehler, ${warnungen.length} Warnungen)`);
process.exit(fehler.length ? 1 : 0);
