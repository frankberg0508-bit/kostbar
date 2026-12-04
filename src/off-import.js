// Open-Food-Facts-Massenimport (Scheibe 1c): CSV-Export (TSV, gzip) streamend lesen, deutsche Produkte mit vollständigen,
// plausiblen Nährwerten je 100 g in `products` übernehmen (source „off-export"). Handverlesene Katalog-Produkte
// (source ≠ „off-export") werden nie überschrieben. Bilder nur als Remote-URL — nichts wird heruntergeladen.
import { createReadStream } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { Readable } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { hasProductFts } from './db.js';
import { createProductCategorySaver } from './product-categories.js';
import { checkNutrition, parseQuantity } from './off-normalize.js';

export { checkNutrition, parseQuantity } from './off-normalize.js';

// ---------- Import ----------
export const OFF_URL = 'https://static.openfoodfacts.org/data/en.openfoodfacts.org.products.csv.gz';
export const USER_AGENT = 'Kostbar/0.1 (privates Projekt)';
export const SOURCE = 'off-export';
const LIZENZ = 'Daten ODbL, Bild CC BY-SA 3.0, Open Food Facts';
const PFLICHT = ['code', 'product_name', 'countries_tags', 'energy-kcal_100g', 'carbohydrates_100g', 'proteins_100g', 'fat_100g'];
const GRUENDE = ['barcode', 'name', 'naehrwerte_fehlen', 'unplausibel_bereich', 'unplausibel_summe', 'unplausibel_energie', 'kaputte_zeile'];
const BARCODE = /^\d{8,14}$/;
const BILD = /^https:\/\/([a-z0-9-]+\.)*openfoodfacts\.org\//;

// Der Export enthält Texte teils HTML-kodiert („&quot;Metzgerfrisch&quot;"). Nur gängige Entities, einmalig dekodiert.
const ENT = { quot: '"', amp: '&', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
const entities = (s) => s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,6});/gi, (m, e) => {
  if (e[0] !== '#') return ENT[e.toLowerCase()] ?? m;
  const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return cp > 31 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
});
const text = (v, max) => { const s = entities(v ?? '').replace(/\s+/g, ' ').trim(); return s ? s.slice(0, max) : null; };
const num = (v) => { if (v == null || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const rund = (v, s = 100) => (v == null ? null : Math.round(v * s) / s);
const opt100 = (v) => (v != null && v >= 0 && v <= 100 ? rund(v) : null);

// Spalten über die Kopfzeile auflösen (nie über feste Indizes): OFF ändert die Spaltenfolge gelegentlich.
function spalten(kopf) {
  const namen = kopf.split('\t');
  const idx = Object.fromEntries(namen.map((n, i) => [n.trim(), i]));
  for (const p of PFLICHT) if (!(p in idx)) throw new Error(`Spalte fehlt: ${p}`);
  return { anzahl: namen.length, idx };
}

// Eine Zeile → { produkt } | { grund } | { fremd: true } (nicht deutsch)
function zeileLesen(f, { idx }, today) {
  const g = (n) => (idx[n] == null ? null : f[idx[n]]);
  if (!(g('countries_tags') ?? '').split(',').includes('en:germany')) return { fremd: true };
  const barcode = (g('code') ?? '').trim();
  if (!BARCODE.test(barcode)) return { grund: 'barcode' };
  const name = text(g('product_name_de'), 200) ?? text(g('product_name'), 200);
  if (!name) return { grund: 'name' };
  const n = { kcal: num(g('energy-kcal_100g')), carbs: num(g('carbohydrates_100g')), protein: num(g('proteins_100g')), fat: num(g('fat_100g')),
    fiber: num(g('fiber_100g')), polyols: num(g('polyols_100g')), alcohol: num(g('alcohol_100g')) };
  const grund = checkNutrition(n);
  if (grund) return { grund, nurKj: n.kcal == null && num(g('energy-kj_100g')) != null };
  const menge = parseQuantity(g('quantity'));
  const bild = (g('image_front_small_url') || g('image_small_url') || '').trim();
  const ns = (g('nutriscore_grade') ?? '').trim().toLowerCase();
  // categories_tags: die letzten (spezifischsten) 5
  // Eltern- und Blattkategorien behalten: die ersten drei sind die allgemeinen Ebenen
  // (en:beverages, en:plant-based-foods …), die letzten fünf die spezifischen.
  const alleKat = (g('categories_tags') ?? '').split(',').map(s => s.trim()).filter(Boolean);
  const kat = [...new Set([...alleKat.slice(0, 3), ...alleKat.slice(-5)])].join(',');
  const lm = num(g('last_modified_t'));
  return { produkt: {
    barcode, name, brand: text((g('brands') ?? '').split(',')[0], 100) ?? '', store: text(g('stores'), 200),
    pack_amount: menge?.amount ?? null, pack_unit: menge?.unit ?? null,
    kcal: rund(n.kcal, 10), carbs: rund(n.carbs), sugar: opt100(num(g('sugars_100g'))), protein: rund(n.protein), fat: rund(n.fat),
    fiber: opt100(n.fiber), salt: opt100(num(g('salt_100g'))),
    image_url_remote: BILD.test(bild) ? bild.slice(0, 500) : null, image_source: `https://world.openfoodfacts.org/product/${barcode}`,
    license: LIZENZ, source: SOURCE, as_of: today, nutriscore: /^[a-e]$/.test(ns) ? ns : null,
    categories: kat ? kat.slice(0, 300) : null, last_modified: lm == null ? null : Math.trunc(lm),
  } };
}

const FELDER = ['barcode', 'name', 'brand', 'store', 'pack_amount', 'pack_unit', 'kcal', 'carbs', 'sugar', 'protein', 'fat', 'fiber', 'salt',
  'image_url_remote', 'image_source', 'license', 'source', 'as_of', 'nutriscore', 'categories', 'last_modified'];

function neuerBericht(quelle) {
  return { quelle, gelesen: 0, deutsch: 0, aufgenommen: 0, neu: 0, aktualisiert: 0, unveraendert: 0, geschuetzt: 0,
    verworfen: Object.fromEntries(GRUENDE.map(g => [g, 0])), kcal_nur_kj: 0, ohne_packung: 0, limit_erreicht: false, dauer_s: 0 };
}

// input: async iterierbare, bereits entpackte Daten (Buffer oder Strings). Zeilen werden selbst an \n getrennt
// (readline würde auch an einzelnen \r in Feldern trennen). Synchrones SQLite, eine Transaktion je batchSize Schreibvorgänge.
export async function importOff(db, input, { limit = Infinity, batchSize = 5000, progressEvery = 100000, onProgress, force = false,
  today = new Date().toISOString().slice(0, 10), quelle = '' } = {}) {
  const start = Date.now();
  const b = neuerBericht(quelle);
  const vorhanden = db.prepare('SELECT source, last_modified FROM products WHERE barcode = ?');
  const saveCategory = createProductCategorySaver(db);
  // Das WHERE schützt handverlesene Produkte zusätzlich zur Vorprüfung.
  const up = db.prepare(`INSERT INTO products(${FELDER.join(',')}) VALUES (${FELDER.map(() => '?').join(',')})
    ON CONFLICT(barcode) DO UPDATE SET ${FELDER.slice(1).map(f => `${f}=excluded.${f}`).join(', ')} WHERE products.source IS '${SOURCE}'`);
  let kopf = null, imBatch = 0, offen = false;

  const speichern = (p) => {
    const alt = vorhanden.get(p.barcode);
    if (alt && alt.source !== SOURCE) { b.geschuetzt++; return; }
    b.aufgenommen++;
    if (p.pack_amount == null) b.ohne_packung++;
    if (alt && !force && alt.last_modified === p.last_modified) { b.unveraendert++; return; }
    if (!offen) { db.exec('BEGIN'); offen = true; }
    up.run(...FELDER.map(f => p[f]));
    saveCategory(p);
    b[alt ? 'aktualisiert' : 'neu']++;
    if (++imBatch >= batchSize) { db.exec('COMMIT'); offen = false; imBatch = 0; }
  };

  const zeile = (roh) => {
    const line = roh.endsWith('\r') ? roh.slice(0, -1) : roh;
    if (!kopf) { kopf = spalten(line); return; }
    if (!line) return;
    b.gelesen++;
    if (line.includes('en:germany')) { // schneller Vorfilter: der Großteil der Weltzeilen fällt hier ohne split heraus
      const f = line.split('\t');
      if (f.length !== kopf.anzahl) b.verworfen.kaputte_zeile++;
      else {
        const r = zeileLesen(f, kopf, today);
        if (!r.fremd) {
          b.deutsch++;
          if (r.grund) { b.verworfen[r.grund]++; if (r.nurKj) b.kcal_nur_kj++; }
          else speichern(r.produkt);
        }
      }
    }
    if (onProgress && b.gelesen % progressEvery === 0) onProgress(b);
  };

  const dec = new StringDecoder('utf8');
  let rest = '';
  try {
    outer: for await (const chunk of input) {
      const s = rest + (typeof chunk === 'string' ? chunk : dec.write(chunk));
      let a = 0, i;
      while ((i = s.indexOf('\n', a)) !== -1) {
        zeile(s.slice(a, i)); a = i + 1;
        if (b.gelesen >= limit) { b.limit_erreicht = true; break outer; }
      }
      rest = s.slice(a);
    }
    if (!b.limit_erreicht) { rest += dec.end(); if (rest) zeile(rest); }
    if (!kopf) throw new Error('Leere Datei: keine Kopfzeile');
    if (offen) { db.exec('COMMIT'); offen = false; }
  } catch (e) {
    if (offen) db.exec('ROLLBACK'); // nur der laufende Batch; frühere sind gespeichert, ein neuer Lauf setzt fort
    throw e;
  }
  if (b.neu + b.aktualisiert > 0 && hasProductFts(db)) db.exec(`INSERT INTO products_fts(products_fts) VALUES ('optimize')`);
  b.dauer_s = Math.round((Date.now() - start) / 100) / 10;
  return b;
}

// Quelle öffnen: lokale Datei (.csv.gz oder .csv) oder URL (gestreamt, nichts wird gespeichert).
export async function openOffSource({ datei, url = OFF_URL } = {}) {
  const ac = new AbortController();
  let roh;
  if (datei) roh = createReadStream(datei);
  else {
    const res = await fetch(url, { headers: { 'user-agent': USER_AGENT }, signal: ac.signal });
    if (!res.ok) throw new Error(`Download fehlgeschlagen: HTTP ${res.status} ${url}`);
    roh = Readable.fromWeb(res.body);
  }
  const gz = datei && !datei.endsWith('.gz') ? null : createGunzip();
  const stream = gz ? roh.pipe(gz) : roh;
  if (gz) roh.on('error', (e) => gz.destroy(e));
  return {
    stream, quelle: datei ?? url,
    close() { const still = () => {}; roh.on('error', still); gz?.on('error', still); ac.abort(); roh.destroy(); gz?.destroy(); },
  };
}

const de = (n) => n.toLocaleString('de-DE');
export function formatOffReport(b) {
  return [
    `Quelle: ${b.quelle}${b.limit_erreicht ? ' (abgebrochen nach --limit)' : ''}`,
    `gelesen: ${de(b.gelesen)} Zeilen · deutsch: ${de(b.deutsch)} · Dauer: ${de(b.dauer_s)} s`,
    `aufgenommen: ${de(b.aufgenommen)} (neu: ${de(b.neu)}, aktualisiert: ${de(b.aktualisiert)}, unverändert: ${de(b.unveraendert)})`,
    `geschützt (handverlesen, nicht überschrieben): ${de(b.geschuetzt)}`,
    `verworfen: ${de(Object.values(b.verworfen).reduce((s, v) => s + v, 0))}`,
    ...GRUENDE.map(g => `  ${g}: ${de(b.verworfen[g])}`),
    `Hinweise: ohne lesbare Packungsgröße ${de(b.ohne_packung)} · nur kJ statt kcal (verworfen) ${de(b.kcal_nur_kj)}`,
  ].join('\n');
}
