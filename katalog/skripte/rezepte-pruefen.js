// Prüft katalog/rezepte.json: Pflichtfelder, Rollen-Verteilung, Slugs, Zutaten-Keys, Einheiten, Bilder, Lizenzen.
// Aufruf: node katalog/skripte/rezepte-pruefen.js   (Exit-Code 1 bei Fehlern)
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const KATALOG = path.join(__dirname, '..');
const daten = JSON.parse(fs.readFileSync(path.join(KATALOG, 'rezepte.json'), 'utf8'));
const rezepte = daten.rezepte;

const KEYS = new Set(`magerquark skyr huettenkaese naturjoghurt_15 ei haehnchenbrust putenbrust putenhack lachs thunfisch_saft hering
makrele garnelen forelle feta harzer koerniger_frischkaese mozzarella_light gouda_light vollkornbrot roggenbrot vollkornknaecke
kartoffeln haferflocken_kernig haferkleie linsen_rot linsen_dose kichererbsen_dose kidneybohnen_dose weisse_bohnen_dose
vollkornreis vollkornnudeln kopfsalat rucola feldsalat spinat gurke tomate cherrytomaten paprika radieschen zucchini aubergine
champignons brokkoli blumenkohl gruene_bohnen rosenkohl erbsen_tk moehren spargel kohlrabi lauch weisskohl sauerkraut zwiebel
knoblauch ingwer himbeeren_tk erdbeeren heidelbeeren_tk beerenmischung_tk apfel zitrone olivenoel rapsoel walnuesse mandeln
haselnuesse erdnuesse leinsamen chiasamen avocado butter milch_15 tomaten_passiert tomatenmark gemuesebruehe senf essig
sojasauce zimt erythrit paprikapulver currypulver kraeuter_tk`.split(/\s+/));

// Zusätzliche Keys aus REZEPTE-QUELLEN.md (Abschnitt „Zusätzliche Zutaten-Keys", Zeilen „- `key`")
const ZUSATZ = new Set();
const quellen = path.join(KATALOG, 'REZEPTE-QUELLEN.md');
if (fs.existsSync(quellen)) {
  const md = fs.readFileSync(quellen, 'utf8');
  const ab = md.split(/^## /m).find(s => s.startsWith('Zusätzliche Zutaten-Keys'));
  if (ab) for (const m of ab.matchAll(/^- `([a-z0-9_]+)`/gm)) ZUSATZ.add(m[1]);
}

const ROLLEN = { fruehstueck: 18, mittag: 8, abend: 22, snack: 12 };
const EINHEITEN = new Set(['g', 'ml', 'stk', 'el', 'tl', 'prise']);
const STK_ERLAUBT = new Set(['ei', 'zwiebel', 'knoblauch', 'paprika', 'gurke', 'tomate', 'apfel', 'zitrone', 'avocado']);
// erlaubt: CC0, Public Domain, CC BY, CC BY-SA (jede Version, auch portiert wie „3.0 de"); nicht NC/ND/GFDL-only
const LIZENZ = /^(CC0( 1\.0)?|Public domain|CC BY(-SA)? \d\.\d( [a-z]{2,3})?)$/i;
const PFLICHT = ['slug', 'titel', 'rolle', 'kategorie', 'zubereitung_min', 'portionen', 'zutaten', 'schritte', 'hinweis', 'tags'];
const BILDFELDER = ['bild', 'bildAutor', 'bildLizenz', 'bildQuelle'];

const fehler = []; const warnungen = [];
const F = (slug, msg) => fehler.push(`${slug}: ${msg}`);
const slugs = new Set(); const anzahl = {}; let mitBild = 0; const genutzt = new Set();

for (const r of rezepte) {
  const s = r.slug || '(ohne slug)';
  for (const f of PFLICHT) if (r[f] === undefined || r[f] === null || r[f] === '') F(s, `Pflichtfeld ${f} fehlt`);
  for (const f of BILDFELDER) if (!(f in r)) F(s, `Feld ${f} fehlt (darf null sein)`);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(s)) F(s, 'Slug-Format ungültig');
  if (slugs.has(s)) F(s, 'Slug doppelt'); slugs.add(s);
  if (!(r.rolle in ROLLEN)) F(s, `unbekannte Rolle ${r.rolle}`); else anzahl[r.rolle] = (anzahl[r.rolle] || 0) + 1;
  if (!Number.isFinite(r.zubereitung_min) || r.zubereitung_min <= 0) F(s, 'zubereitung_min keine positive Zahl');
  if (!Number.isInteger(r.portionen) || r.portionen <= 0) F(s, 'portionen keine positive ganze Zahl');
  if (!Array.isArray(r.schritte) || r.schritte.length === 0 || r.schritte.some(x => typeof x !== 'string' || !x.trim())) F(s, 'schritte leer/ungültig');
  if (!Array.isArray(r.tags)) F(s, 'tags keine Liste');
  if (!Array.isArray(r.zutaten) || r.zutaten.length === 0) F(s, 'zutaten leer');
  else for (const z of r.zutaten) {
    genutzt.add(z.key);
    if (!KEYS.has(z.key) && !ZUSATZ.has(z.key)) F(s, `unbekannter Zutaten-Key ${z.key}`);
    if (!EINHEITEN.has(z.einheit)) F(s, `Einheit ${z.einheit} nicht erlaubt (${z.key})`);
    if (!(typeof z.menge === 'number' && z.menge > 0)) F(s, `Menge ungültig (${z.key})`);
    if (z.einheit === 'stk' && !STK_ERLAUBT.has(z.key)) F(s, `stk bei ${z.key} nicht vorgesehen`);
  }
  if (r.bild) {
    const datei = path.join(KATALOG, r.bild);
    if (!fs.existsSync(datei)) F(s, `Bilddatei fehlt: ${r.bild}`);
    else if (fs.statSync(datei).size <= 5 * 1024) F(s, `Bilddatei zu klein (${fs.statSync(datei).size} B)`);
    if (!LIZENZ.test(r.bildLizenz || '')) F(s, `Lizenz nicht erlaubt: ${r.bildLizenz}`);
    if (!r.bildAutor) F(s, 'bildAutor fehlt');
    else {
      if (r.bildAutor.length > 100) F(s, `bildAutor zu lang (${r.bildAutor.length} Zeichen)`);
      if (r.bildAutor.includes('@')) F(s, 'bildAutor enthält „@" (E-Mail?)');
      if (/http/i.test(r.bildAutor)) F(s, 'bildAutor enthält „http"');
      if (/[<>]/.test(r.bildAutor)) F(s, 'bildAutor enthält HTML');
    }
    if (!/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/.test(r.bildQuelle || '')) F(s, `bildQuelle keine Commons-Dateiseite: ${r.bildQuelle}`);
    mitBild++;
  } else if (r.bildAutor || r.bildLizenz || r.bildQuelle) warnungen.push(`${s}: Bildangaben ohne Bild`);
}
for (const [rolle, min] of Object.entries(ROLLEN)) if ((anzahl[rolle] || 0) < min) fehler.push(`Rolle ${rolle}: ${anzahl[rolle] || 0} < ${min}`);
if (rezepte.length < 60) fehler.push(`nur ${rezepte.length} Rezepte (< 60)`);
for (const z of ZUSATZ) if (!genutzt.has(z)) warnungen.push(`Zusatz-Key ${z} wird nicht verwendet`);
// verwaiste Bilddateien
const bildDir = path.join(KATALOG, 'bilder', 'rezepte');
if (fs.existsSync(bildDir)) {
  const referenziert = new Set(rezepte.filter(r => r.bild).map(r => path.basename(r.bild)));
  for (const f of fs.readdirSync(bildDir)) if (!referenziert.has(f)) warnungen.push(`Bilddatei ohne Rezept: ${f}`);
}

for (const w of warnungen) console.log('WARNUNG', w);
for (const f of fehler) console.log('FEHLER ', f);
const quote = Math.round(100 * mitBild / rezepte.length);
console.log(`Rezepte: ${rezepte.length} (Frühstück ${anzahl.fruehstueck || 0}, Mittag ${anzahl.mittag || 0}, Abend ${anzahl.abend || 0}, Snack ${anzahl.snack || 0})`);
console.log(`Mit Bild: ${mitBild} von ${rezepte.length} (${quote} %)${quote < 70 ? ' — unter Ziel 70 %' : ''}`);
console.log(`Zusatz-Keys: ${[...ZUSATZ].join(', ') || 'keine'}`);
console.log(fehler.length ? `ERGEBNIS: ${fehler.length} Fehler` : 'ERGEBNIS: OK — keine Fehler');
process.exit(fehler.length ? 1 : 0);
