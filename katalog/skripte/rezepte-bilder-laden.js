// Lädt die in rezepte-bilder-auswahl.js gewählten Commons-Dateien als 640-px-Thumbnail
// nach katalog/bilder/rezepte/<slug>.jpg und trägt Autor, Lizenz und Dateiseite in rezepte.json ein.
// Rezepte ohne Auswahl bekommen bild: null.
// Aufruf: node katalog/skripte/rezepte-bilder-laden.js [--neu]   (--neu lädt auch vorhandene Dateien erneut)
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { AUSWAHL } = require('./rezepte-bilder-auswahl.js');
const { lizenzOk } = require('./rezepte-bilder-suche.js');

const HIER = __dirname;
const KATALOG = path.join(HIER, '..');
const DATEI = path.join(KATALOG, 'rezepte.json');
const BILDDIR = path.join(KATALOG, 'bilder', 'rezepte');
const API = 'https://commons.wikimedia.org/w/api.php';
const UA = 'Mahlzeit/0.1 (private Hobby-App)';
const NEU = process.argv.includes('--neu');

const schlaf = ms => new Promise(r => setTimeout(r, ms));
const ohneHtml = s => (s || '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/\s+/g, ' ').trim();

// Nur der Urheber-Name: kein Lizenztext, keine E-Mail, keine URL, max. 100 Zeichen
function autorKurz(roh) {
  let s = ohneHtml(roh);
  s = s.replace(/\S+@\S+/g, '').replace(/https?:\/\/\S+/g, '').replace(/\((talk|diskussion|contribs)\)/gi, '');
  s = s.split(/\s+\(|\s+[–|]\s+|;\s|\s+I'd\s|\s+Please\s/i)[0];   // erste Angabe vor Klammer/Zusatztext
  s = s.replace(/\s+/g, ' ').replace(/[,:\s]+$/, '').trim();
  if (/^(own work|eigenes werk|unknown|unbekannt)$/i.test(s)) s = '';     // kein Name
  // Hinweis: Benutzernamen wie „IMG 4512" sind echte Commons-Konten und bleiben stehen.
  if (s.length > 100) s = s.slice(0, 100).replace(/\s+\S*$/, '');
  return s;
}

async function info(titel) {
  const out = {};
  for (let i = 0; i < titel.length; i += 40) {
    const p = new URLSearchParams({
      action: 'query', format: 'json', titles: titel.slice(i, i + 40).join('|'),
      prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: '640'
    });
    const res = await fetch(`${API}?${p}`, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = await res.json();
    const norm = Object.fromEntries((j.query.normalized || []).map(n => [n.to, n.from]));
    for (const s of Object.values(j.query.pages)) {
      const ii = s.imageinfo?.[0]; if (!ii) continue;
      const m = ii.extmetadata || {};
      out[norm[s.title] || s.title] = {
        thumb: ii.thumburl, seite: ii.descriptionurl,
        lizenz: m.LicenseShortName?.value?.trim(),
        autor: autorKurz(m.Artist?.value) || autorKurz(m.Credit?.value) || 'unbekannt (siehe Dateiseite)'
      };
    }
    await schlaf(1100);
  }
  return out;
}

async function main() {
  fs.mkdirSync(BILDDIR, { recursive: true });
  const daten = JSON.parse(fs.readFileSync(DATEI, 'utf8'));
  const titel = [...new Set(Object.values(AUSWAHL))];
  const meta = await info(titel);
  let ok = 0;
  for (const r of daten.rezepte) {
    const t = AUSWAHL[r.slug];
    const m = t && meta[t];
    if (!m || !lizenzOk(m.lizenz)) {
      if (t) console.warn(`${r.slug}: ${t} nicht verwendbar (${m ? m.lizenz : 'nicht gefunden'})`);
      Object.assign(r, { bild: null, bildAutor: null, bildLizenz: null, bildQuelle: null });
      continue;
    }
    const ziel = path.join(BILDDIR, `${r.slug}.jpg`);
    if (NEU || !fs.existsSync(ziel) || r.bildQuelle !== m.seite) {
      let res;
      for (let versuch = 0; versuch < 4; versuch++) {
        res = await fetch(m.thumb, { headers: { 'User-Agent': UA } });
        if (res.status !== 429) break;
        await schlaf((Number(res.headers.get('retry-after')) || 20 * (versuch + 1)) * 1000);
      }
      if (!res.ok) { console.warn(`${r.slug}: Download HTTP ${res.status}`); Object.assign(r, { bild: null, bildAutor: null, bildLizenz: null, bildQuelle: null }); await schlaf(1100); continue; }
      fs.writeFileSync(ziel, Buffer.from(await res.arrayBuffer()));
      await schlaf(1100);
    }
    Object.assign(r, { bild: `bilder/rezepte/${r.slug}.jpg`, bildAutor: m.autor, bildLizenz: m.lizenz, bildQuelle: m.seite });
    ok++;
  }
  fs.writeFileSync(DATEI, JSON.stringify(daten, null, 2) + '\n', 'utf8');
  console.log(`${ok} von ${daten.rezepte.length} Rezepten mit Bild.`);
}
main();
