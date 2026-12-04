#!/usr/bin/env node
// Holt Markenprodukte deutscher Maerkte aus Open Food Facts, laedt Frontbilder und baut
//   katalog/produkte.json  (echte Produkte)
//   katalog/zutaten.json   (generische Zutaten, Naehrwerte = OFF-Median oder bls-orientierte Basis)
//
// Aufruf:  node katalog/skripte/hole-produkte.js [--neu] [--nur-suche] [--nur key1,key2]
//   --neu        Suchergebnisse neu abrufen (sonst Cache in katalog/cache/suche/)
//   --nur-suche  keine Bilder laden, keine Dateien schreiben, nur Bericht ausgeben
//   --nur        nur bestimmte Zutaten-Keys (Bericht/Test)
//
// Idempotent: Suchergebnisse werden gecacht, vorhandene Bilder (> 1 KB) nicht neu geladen.
// Hoeflich: eigener User-Agent ohne persoenliche Daten, max. ~1 Anfrage/Sekunde, Retry bei 429/5xx.

'use strict';
const fs = require('fs');
const path = require('path');

const KATALOG = path.resolve(__dirname, '..');
const CACHE = path.join(KATALOG, 'cache', 'suche');
const BILDER = path.join(KATALOG, 'bilder', 'produkte');
const STAND = '2026-11-18';
const UA = 'Mahlzeit/0.1 (private Hobby-App)';
const LIZENZ = 'Daten ODbL, Bild CC BY-SA 3.0, Open Food Facts';
const MAX_PRO_ZUTAT = 4;
const MIN_FUER_MEDIAN = 3;
const PAUSE_MS = 1100;

const args = process.argv.slice(2);
const NEU = args.includes('--neu');
const NUR_SUCHE = args.includes('--nur-suche');
const nurIdx = args.indexOf('--nur');
const NUR = nurIdx >= 0 ? new Set(args[nurIdx + 1].split(',')) : null;

const ZUTATEN = require('./zutaten-basis.js');
// Zutaten, die nur in zutaten.json stehen (z. B. nachträglich ergänzt), bleiben erhalten.
// Für sie kann produkt-suche.js eine OFF-Suche liefern; ohne Eintrag bleiben sie unverändert.
const ZUTATEN_DATEI = path.join(KATALOG, 'zutaten.json');
const BESTAND = fs.existsSync(ZUTATEN_DATEI) ? JSON.parse(fs.readFileSync(ZUTATEN_DATEI, 'utf8')) : [];
{
  const basisKeys = new Set(ZUTATEN.map(z => z.key));
  let zusatz = {};
  try { zusatz = require('./produkt-suche.js'); } catch { /* optional */ }
  for (const z of ZUTATEN) if (zusatz[z.key]) z.suche = zusatz[z.key];
  for (const z of BESTAND) if (!basisKeys.has(z.key) && zusatz[z.key]) ZUTATEN.push({ ...z, suche: zusatz[z.key] });
}

fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(BILDER, { recursive: true });

// ---------------------------------------------------------------- Netz
let letzteAnfrage = 0;
const schlafe = ms => new Promise(r => setTimeout(r, ms));
async function hoeflichFetch(url) {
  for (let versuch = 1; versuch <= 5; versuch++) {
    const warte = letzteAnfrage + PAUSE_MS - Date.now();
    if (warte > 0) await schlafe(warte);
    letzteAnfrage = Date.now();
    let r;
    try {
      r = await fetch(url, { headers: { 'User-Agent': UA } });
    } catch (e) {
      console.warn(`  Netzfehler (${e.message}), Versuch ${versuch}`);
      await schlafe(5000 * versuch);
      continue;
    }
    if (r.status === 500 && versuch >= 2) return r; // 500 ist bei dieser API meist eine nicht verarbeitbare Anfrage
    if (r.status === 429 || r.status >= 500) {
      console.warn(`  HTTP ${r.status}, warte und wiederhole (Versuch ${versuch})`);
      await schlafe(5000 * versuch * versuch);
      continue;
    }
    return r;
  }
  throw new Error('Abbruch nach 5 Versuchen: ' + url);
}

const FELDER = 'code,product_name,product_name_de,brands,quantity,nutriments,image_front_small_url,image_front_url,categories_tags';
// search-a-licious verarbeitet OR/Klammern unzuverlaessig -> jede Alternative einzeln abfragen,
// Woerter mit AND verknuepfen, Treffer nach Barcode zusammenfuehren (Reihenfolge = Beliebtheit).
function teilAnfragen(q) {
  return q.split(/\s+OR\s+/).map(t => t.trim()).filter(Boolean).map(t => {
    if (t.includes(':')) return t; // Feldfilter wie categories_tags:"en:..."
    return t.replace(/"/g, '').split(/\s+/).filter(Boolean).join(' AND ');
  }).map(t => `${t} AND countries_tags:"en:germany"`);
}
async function suche(z) {
  const datei = path.join(CACHE, z.key + '.json');
  const anfragen = teilAnfragen(z.suche.q);
  if (!NEU && fs.existsSync(datei)) {
    const alt = JSON.parse(fs.readFileSync(datei, 'utf8'));
    if (JSON.stringify(alt.anfragen) === JSON.stringify(anfragen)) return alt; // Cache nur bei gleicher Anfrage
  }
  const hits = [];
  const gesehen = new Set();
  let count = 0;
  let fehler = 0;
  for (const q of anfragen) {
    const url = 'https://search.openfoodfacts.org/search?q=' + encodeURIComponent(q) +
      '&langs=de&page_size=100&sort_by=-unique_scans_n&fields=' + FELDER;
    console.log(`  Suche ${z.key}: ${q}`);
    let r;
    try { r = await hoeflichFetch(url); } catch (e) { console.warn('  ' + e.message); fehler++; continue; }
    if (!r.ok) { console.warn(`  HTTP ${r.status}, Teilanfrage übersprungen`); fehler++; continue; }
    const j = await r.json();
    count += j.count || 0;
    for (const h of j.hits || []) if (!gesehen.has(h.code)) { gesehen.add(h.code); hits.push(h); }
  }
  const daten = { abgerufen: new Date().toISOString(), anfragen, count, hits };
  if (!fehler) fs.writeFileSync(datei, JSON.stringify(daten)); // nur vollstaendige Ergebnisse cachen
  return daten;
}

// ---------------------------------------------------------------- Normalisierung
const LAEDEN = [
  ['Penny', /\b(penny|naturgut)\b/i],
  ['Rewe', /\brewe\b|(^|[\s,;])ja!/i],
  ['Edeka/Netto', /gut\s*(&|und)\s*g(ü|u)nstig/i],
  ['Netto', /\b(netto|biobio|bio bio|gutes land)\b/i],
  ['Edeka', /\bedeka\b/i],
  ['Kaufland', /\b(kaufland|purland|k-classic|k classic|k-bio|k-favourites|k-purland|k-take it veggie|k-to go|k-free)\b/i],
  ['Lidl', /\b(lidl|campo largo|golden sun|1001 delights|oaklands|landjunker|milbona|ocean sea|pilos|freshona|crownfield|combino|vitasia|kania|vita d'?or|alesto|chef select|eridanous|linessa|baresa|dulano|solevita|belbake|vemondo|nautica|grafschafter|sondey|fin carr[ée]|trattoria alfredo|deluxe|primadonna|gelatelli|snack day|bio organic|duc de coeur|mcennedy|favorina|bellarom|fairglobe|italiamo|sol & mar|lord nelson|harvest basket|tastino)\b/i],
  ['Aldi', /\b(aldi|milsani|natur lieblinge|hofburger|golden seafood|almare|gut bio|lyttos|cucina nobile|asia green garden|bellasan|meine metzgerei|goldähren|knusperone|desira|gartenkrone|trader joe'?s|moser roth|rio d'?oro|le gusto|nur nur natur|fit & active|dairy fine|happy harvest|ofenkrusten|choceur|westminster|sweet valley|delikato|gourmet finest cuisine|biscotto|enjoy free|mein veggie tag|farmer'?s snack|wonnemeyer)\b/i],
];
function ladenAusMarke(brands) {
  // nur die erste (Haupt-)Marke zaehlt; spaetere Eintraege sind in OFF oft Haendler-Tags
  const s = brands[0] || '';
  for (const [laden, re] of LAEDEN) if (re.test(s)) return laden;
  return null;
}

function parseMenge(q, erlaubeStk) {
  if (!q) return null;
  const s = String(q).toLowerCase().replace(/(\d),(\d)/g, '$1.$2');
  const faktor = { kg: [1000, 'g'], g: [1, 'g'], gr: [1, 'g'], gramm: [1, 'g'], ml: [1, 'ml'], cl: [10, 'ml'], dl: [100, 'ml'], l: [1000, 'ml'], liter: [1000, 'ml'], ltr: [1000, 'ml'] };
  let m = s.match(/(\d+)\s*[x×*]\s*(\d+(?:\.\d+)?)\s*(kg|gramm|gr|g|ml|cl|dl|liter|ltr|l)\b/);
  if (m) { const [f, e] = faktor[m[3]]; return { menge: Math.round(+m[1] * +m[2] * f), einheit: e }; }
  m = s.match(/(\d+(?:\.\d+)?)\s*(kg|gramm|gr|g|ml|cl|dl|liter|ltr|l)\b/);
  if (m) { const [f, e] = faktor[m[2]]; const v = Math.round(+m[1] * f); return v > 0 && v <= 25000 ? { menge: v, einheit: e } : null; }
  if (erlaubeStk) {
    m = s.match(/(\d+)\s*(er\b|stück|stk|st\b|st\.|eier|pcs|pc\b|pieces|x\b)/);
    if (m && +m[1] > 0 && +m[1] <= 60) return { menge: +m[1], einheit: 'stk' };
  }
  return null;
}

const zahl = v => (v === undefined || v === null || v === '' || isNaN(+v)) ? null : +v;
const r1 = v => v === null ? null : Math.round(v * 10) / 10;

function naehrwerte(n) {
  if (!n) return null;
  let kcal = zahl(n['energy-kcal_100g']);
  if (kcal === null && zahl(n['energy-kj_100g']) !== null) kcal = n['energy-kj_100g'] / 4.184;
  if (kcal === null && zahl(n['energy_100g']) !== null) kcal = n['energy_100g'] / 4.184; // energy_100g ist in kJ
  return {
    kcal: kcal === null ? null : Math.round(kcal),
    kh: r1(zahl(n.carbohydrates_100g)),
    zucker: r1(zahl(n.sugars_100g)),
    eiweiss: r1(zahl(n.proteins_100g)),
    fett: r1(zahl(n.fat_100g)),
    ballaststoffe: r1(zahl(n.fiber_100g)),
  };
}

// Energie-Plausibilitaet: kh*4 + eiweiss*4 + fett*9 (+ ballaststoffe*2, EU-Faktor)
// Toleranz: 20 % (bei sehr energiearmen Lebensmitteln mind. 8 kcal absolut).
function energieCheck(w, regel = 'standard') {
  if (regel === 'saeure') return { ok: w.kcal <= 60, berechnet: null };
  const khAnteil = regel === 'polyol' ? 0 : w.kh;
  const berechnet = khAnteil * 4 + w.eiweiss * 4 + w.fett * 9 + (w.ballaststoffe || 0) * 2;
  const ohneBal = khAnteil * 4 + w.eiweiss * 4 + w.fett * 9;
  const tol = Math.max(0.2 * w.kcal, 8);
  // Manche Hersteller rechnen Ballaststoffe nicht ein -> beide Varianten zulassen
  const ok = Math.abs(berechnet - w.kcal) <= tol || Math.abs(ohneBal - w.kcal) <= tol;
  return { ok, berechnet: Math.round(berechnet) };
}

function passt(re, name) {
  if (!re) return true;
  return Array.isArray(re) ? re.every(r => r.test(name)) : re.test(name);
}

function kandidaten(z, hits) {
  const s = z.suche;
  const out = [];
  const gruende = {};
  const verwirf = g => { gruende[g] = (gruende[g] || 0) + 1; };
  hits.forEach((h, idx) => {
    const name = String(h.product_name_de || h.product_name || '').replace(/\s+/g, ' ').trim();
    if (!name) return verwirf('kein Name');
    if (/€|\beur\b/i.test(name) || name.length > 90) return verwirf('Name unbrauchbar');
    if (!/^\d{8,14}$/.test(String(h.code || ''))) return verwirf('Barcode');
    if (!passt(s.inc, name)) return verwirf('Name passt nicht');
    if (s.exc && s.exc.test(name)) return verwirf('Name ausgeschlossen');
    const kats = h.categories_tags || [];
    if (s.kat && !kats.some(t => s.kat.test(t))) return verwirf('Kategorie passt nicht');
    if (s.excKat && kats.some(t => s.excKat.test(t))) return verwirf('Kategorie ausgeschlossen');
    const w = naehrwerte(h.nutriments);
    if (!w || [w.kcal, w.kh, w.eiweiss, w.fett].some(v => v === null)) return verwirf('Nährwerte unvollständig');
    if (w.kcal < s.kcal[0] || w.kcal > s.kcal[1]) return verwirf('kcal außerhalb Bereich');
    if (s.fett && (w.fett < s.fett[0] || w.fett > s.fett[1])) return verwirf('Fett außerhalb Bereich');
    if (s.kh && (w.kh < s.kh[0] || w.kh > s.kh[1])) return verwirf('KH außerhalb Bereich');
    if (w.kh > 100 || w.eiweiss > 100 || w.fett > 100 || w.kh < 0 || w.eiweiss < 0 || w.fett < 0) return verwirf('Werte unmöglich');
    if (w.zucker !== null && w.zucker > w.kh + 0.5) w.zucker = null; // widerspruechlich -> weglassen
    const e = energieCheck(w, z.energieRegel);
    if (!e.ok) return verwirf('Energie unplausibel');
    const packung = parseMenge(h.quantity, z.packung.einheit === 'stk');
    if (!packung || (packung.einheit !== 'stk' && packung.menge < 15)) return verwirf('Füllmenge unlesbar');
    if (s.minMenge && packung.menge < s.minMenge) return verwirf('Packung zu klein');
    if (!h.image_front_small_url) return verwirf('kein Frontbild');
    const brands = (Array.isArray(h.brands) ? h.brands : String(h.brands || '').split(',')).map(b => b.trim()).filter(Boolean);
    const marke = brands[0] || null;
    if (s.excMarke && s.excMarke.test(brands.join(', '))) return verwirf('Marke ausgeschlossen');
    const laden = ladenAusMarke(brands);
    let score = (laden ? 10 : 0) + (s.bevorzugt && s.bevorzugt.test(name) ? 3 : 0) +
      (w.ballaststoffe !== null ? 0.5 : 0) + (w.zucker !== null ? 0.5 : 0) - idx / 100;
    out.push({ h, name, marke, laden, w, packung, score, idx });
  });
  out.sort((a, b) => b.score - a.score);
  return { liste: out, gruende };
}

function auswahl(liste, vergeben) {
  const frei = liste.filter(k => !vergeben.has(k.h.code));
  const gewaehlt = [];
  const laeden = new Set();
  const namen = new Set();
  const nameKey = k => k.name.toLowerCase().replace(/\s+/g, ' ') + '|' + (k.marke || '');
  // erst je Laden das beste Produkt (Vielfalt), dann auffuellen; gleiche Produkte nicht doppelt
  for (const k of frei) {
    if (gewaehlt.length >= MAX_PRO_ZUTAT) break;
    const nk = nameKey(k);
    if (namen.has(nk)) continue;
    if (k.laden && !laeden.has(k.laden)) { gewaehlt.push(k); laeden.add(k.laden); namen.add(nk); }
  }
  for (const k of frei) {
    if (gewaehlt.length >= MAX_PRO_ZUTAT) break;
    if (gewaehlt.includes(k)) continue;
    const nk = nameKey(k);
    if (namen.has(nk)) continue;
    gewaehlt.push(k); namen.add(nk);
  }
  gewaehlt.sort((a, b) => b.score - a.score);
  return gewaehlt;
}

const median = arr => {
  const a = arr.filter(v => v !== null && v !== undefined).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

function formatMenge(menge, einheit) {
  if (einheit === 'g' && menge >= 1000) return (menge / 1000).toString().replace('.', ',') + ' kg';
  if (einheit === 'ml' && menge >= 1000) return (menge / 1000).toString().replace('.', ',') + ' l';
  return `${menge} ${einheit === 'stk' ? 'Stück' : einheit}`;
}

function packungFuer(z, liste) {
  const d = z.packung;
  let { menge, einheit } = d;
  const behaelter = d.behaelter || d.bezeichnung || '';
  let ausOff = false;
  if (einheit !== 'stk' && !behaelter.includes('(')) {
    const zaehler = {};
    for (const k of liste.slice(0, 20)) {
      if (!k.laden || k.packung.einheit !== einheit) continue;
      const key = k.packung.menge;
      zaehler[key] = (zaehler[key] || 0) + 1;
    }
    const best = Object.entries(zaehler).sort((a, b) => b[1] - a[1] || Math.abs(a[0] - menge) - Math.abs(b[0] - menge))[0];
    // nur uebernehmen, wenn die haeufigste Groesse nicht voellig von der ueblichen Haushaltsgroesse abweicht
    if (best && best[1] >= 2 && +best[0] >= menge * 0.5 && +best[0] <= menge * 2.5) { ausOff = +best[0] !== menge; menge = +best[0]; }
  }
  let bezeichnung;
  if (einheit === 'stk') bezeichnung = behaelter;
  else {
    const [basis, ...rest] = behaelter.split(' (');
    bezeichnung = `${basis} ${formatMenge(menge, einheit)}` + (rest.length ? ' (' + rest.join(' (') : '');
  }
  return { packung: { menge, einheit, bezeichnung }, ausOff };
}

// ---------------------------------------------------------------- Bilder
async function ladeBild(k) {
  const datei = path.join(BILDER, k.h.code + '.jpg');
  if (fs.existsSync(datei) && fs.statSync(datei).size > 1024) return true;
  const klein = k.h.image_front_small_url;
  const mittel = klein.replace(/\.200\.jpg$/, '.400.jpg');
  for (const url of mittel !== klein ? [mittel, klein] : [klein]) {
    const r = await hoeflichFetch(url);
    if (!r.ok) continue;
    const typ = r.headers.get('content-type') || '';
    if (!typ.startsWith('image/')) continue;
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length <= 1024) continue;
    fs.writeFileSync(datei, buf);
    k.bildUrl = url;
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- Hauptlauf
(async () => {
  const vergeben = new Set();
  const produkte = [];
  const zutaten = [];
  const bericht = [];
  // alte Bild-URLs merken (fuer Idempotenz: bildQuelle bleibt beim Neulauf erhalten)
  let alteProdukte = {};
  const altePfad = path.join(KATALOG, 'produkte.json');
  if (fs.existsSync(altePfad)) for (const p of JSON.parse(fs.readFileSync(altePfad, 'utf8'))) alteProdukte[p.barcode] = p;

  for (const z of ZUTATEN) {
    if (NUR && !NUR.has(z.key)) continue;
    const daten = await suche(z);
    const { liste, gruende } = kandidaten(z, daten.hits);
    const gewaehlt = auswahl(liste, vergeben);

    if (NUR_SUCHE) {
      console.log(`\n== ${z.key}: ${daten.count} Treffer, ${daten.hits.length} geladen, ${liste.length} gültig, Auswahl ${gewaehlt.length}`);
      console.log('   verworfen:', JSON.stringify(gruende));
      for (const k of liste.slice(0, 8)) console.log(`   ${gewaehlt.includes(k) ? '*' : ' '} ${k.h.code} | ${k.name} | ${k.marke} | ${k.laden || '-'} | ${k.packung.menge}${k.packung.einheit} | ${k.w.kcal}kcal kh${k.w.kh} ew${k.w.eiweiss} f${k.w.fett}`);
      continue;
    }

    const mitBild = [];
    for (const k of gewaehlt) {
      if (await ladeBild(k)) mitBild.push(k);
      else console.warn(`  Bild fehlt für ${k.h.code}, Produkt übersprungen`);
    }
    for (const k of mitBild) {
      vergeben.add(k.h.code);
      const alt = alteProdukte[k.h.code];
      produkte.push({
        barcode: k.h.code,
        name: k.name,
        marke: k.marke,
        laden: k.laden,
        zutatKey: z.key,
        packung: k.packung,
        je100g: k.w,
        bild: `bilder/produkte/${k.h.code}.jpg`,
        bildQuelle: k.bildUrl || (alt && alt.bildQuelle) || k.h.image_front_small_url.replace(/\.200\.jpg$/, '.400.jpg'),
        lizenz: LIZENZ,
        quelle: `off:${k.h.code}`,
        stand: STAND,
      });
    }

    // Naehrwerte der Zutat: Median ueber gueltige OFF-Kandidaten (max. 15 bestbewertete)
    const basis = liste.slice(0, 15);
    let je100g = { ...z.je100g };
    let quelle = 'bls-orientiert';
    let quelleDetail = 'Schätzwert, an BLS/DGE-Tabellenwerten orientiert';
    if (!z.basisErzwingen && basis.length >= MIN_FUER_MEDIAN) {
      const felder = ['kcal', 'kh', 'zucker', 'eiweiss', 'fett', 'ballaststoffe'];
      const ersatz = [];
      for (const f of felder) {
        const werte = basis.map(k => k.w[f]).filter(v => v !== null);
        const minAnzahl = (f === 'zucker' || f === 'ballaststoffe') ? 2 : MIN_FUER_MEDIAN;
        if (werte.length >= minAnzahl) je100g[f] = f === 'kcal' ? Math.round(median(werte)) : r1(median(werte));
        else ersatz.push(f);
      }
      quelle = 'off-median:' + basis.slice(0, 10).map(k => k.h.code).join(',');
      quelleDetail = `Median aus ${basis.length} Open-Food-Facts-Produkten (Deutschland)` +
        (ersatz.length ? `; ${ersatz.join(', ')} bls-orientiert geschätzt` : '');
    } else if (z.basisErzwingen) {
      quelleDetail += '; bewusst nicht aus OFF übernommen (OFF-Angaben bei Ölen meist je 100 ml statt je 100 g)';
    } else if (basis.length) {
      quelleDetail += `; nur ${basis.length} passende(s) OFF-Produkt(e), zu wenig für Median`;
    }
    const { packung, ausOff } = packungFuer(z, liste);
    const erstes = produkte.find(p => p.zutatKey === z.key);
    // Handgepflegte Felder aus dem bisherigen Katalog übernehmen (Basis-Konfigs kennen sie nicht):
    // Dichte und Stückgewicht sind für die Einkaufsliste wichtig und dürfen beim Neuaufbau nicht verloren gehen.
    const alt = BESTAND.find(b => b.key === z.key);
    const stueckGewicht = z.stueckGewicht_g || alt?.stueckGewicht_g;
    const dichte = z.dichte || alt?.dichte;
    const essbarAnteil = z.essbarAnteil || alt?.essbarAnteil;
    const eintrag = {
      key: z.key,
      name: z.name,
      abteilung: z.abteilung,
      je100g,
      ...(stueckGewicht ? { stueckGewicht_g: stueckGewicht } : {}),
      ...(dichte ? { dichte } : {}),
      ...(essbarAnteil ? { essbarAnteil } : {}),
      packung,
      packungQuelle: ausOff ? 'häufigste Füllmenge der OFF-Discounter-Treffer' : 'haushaltsübliche Größe (Schätzung)',
      bild: erstes ? erstes.bild : null,
      quelle,
      quelleDetail,
      ...(z.hinweis ? { hinweis: z.hinweis } : {}),
      ...(z.energieRegel && z.energieRegel !== 'standard' ? { energieRegel: z.energieRegel } : {}),
      stand: STAND,
    };
    zutaten.push(eintrag);
    bericht.push(`${z.key.padEnd(22)} gültig ${String(liste.length).padStart(3)}  Produkte ${mitBild.length}  ${quelle.startsWith('off') ? 'OFF-Median' : 'bls-orientiert'}`);
    console.log(bericht[bericht.length - 1]);
  }

  // Zutaten ohne Suche (nur in zutaten.json vorhanden) unverändert übernehmen
  const bearbeitet = new Set(zutaten.map(z => z.key));
  for (const z of BESTAND) if (!bearbeitet.has(z.key)) zutaten.push(z);

  if (NUR_SUCHE || NUR) { if (NUR && !NUR_SUCHE) console.log('(--nur: Dateien nicht geschrieben)'); return; }
  fs.writeFileSync(path.join(KATALOG, 'produkte.json'), JSON.stringify(produkte, null, 2) + '\n');
  fs.writeFileSync(path.join(KATALOG, 'zutaten.json'), JSON.stringify(zutaten, null, 2) + '\n');
  // Bilder von Produkten, die nicht mehr im Katalog stehen, aufraeumen (nur eigene <barcode>.jpg)
  const benutzt = new Set(produkte.map(p => p.barcode + '.jpg'));
  let entfernt = 0;
  for (const d of fs.readdirSync(BILDER)) if (/^\d+\.jpg$/.test(d) && !benutzt.has(d)) { fs.unlinkSync(path.join(BILDER, d)); entfernt++; }
  console.log(`\nGeschrieben: ${zutaten.length} Zutaten, ${produkte.length} Produkte.` + (entfernt ? ` ${entfernt} verwaiste Bilder entfernt.` : ''));
})().catch(e => { console.error(e); process.exit(1); });
