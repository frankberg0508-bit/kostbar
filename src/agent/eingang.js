// Bilder aus dem Eingang-Ordner des Agenten: User/<name>/eingang/.
// Solange dort ein Bild liegt, geht das neueste bei jeder Chat-Runde mit — so bleiben
// Rückfragen möglich. Der Nutzer entfernt oder ersetzt die Datei, wenn er fertig ist.
import { lstatSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { agentOrdner } from '../profil-datei.js';

// Dieselben Formate, die auch der Chat-Upload annimmt.
const TYPEN = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const MAX_BILD = 8 * 1024 * 1024;

export function eingangOrdner(pfade = null) {
  const ordner = pfade?.eingang;
  if (ordner) return ordner;
  const agent = agentOrdner(pfade);
  return agent ? join(dirname(agent), 'eingang') : null;
}

// Neuestes Bild im Eingang, das höchstens maxBytes groß ist. null, wenn keins passt.
export function eingangBild(pfade = null, maxBytes = MAX_BILD) {
  const ordner = eingangOrdner(pfade);
  if (!ordner) return null;
  try { mkdirSync(ordner, { recursive: true }); } catch { return null; }
  let eintraege;
  try { eintraege = readdirSync(ordner, { withFileTypes: true }); } catch { return null; }
  const kandidaten = [];
  for (const eintrag of eintraege) {
    if (!eintrag.isFile()) continue; // keine Unterordner, keine Symlinks
    const endung = eintrag.name.split('.').pop()?.toLowerCase();
    const typ = TYPEN[endung];
    if (!typ) continue;
    const pfad = join(ordner, eintrag.name);
    try {
      const info = lstatSync(pfad);
      if (!info.isFile() || info.size > maxBytes) continue;
      kandidaten.push({ pfad, name: eintrag.name, typ, groesse: info.size, zeit: info.mtimeMs });
    } catch { /* Datei ist gerade verschwunden */ }
  }
  if (!kandidaten.length) return null;
  kandidaten.sort((a, b) => b.zeit - a.zeit || a.name.localeCompare(b.name));
  const neueste = kandidaten[0];
  try {
    return {
      base64: readFileSync(neueste.pfad).toString('base64'),
      typ: neueste.typ,
      bytes: neueste.groesse,
      datei: neueste.name,
      pfad: neueste.pfad,
    };
  } catch {
    return null;
  }
}
