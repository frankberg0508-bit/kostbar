// Bilder, die der Benutzer selbst schickt, gehören in seinen Ordner: User/<name>/medien/.
// Produktbilder bleiben davon getrennt in data/fotos/ — sie gehören zum Katalog, nicht zur Person.
// Der Ordner kann je Aufruf übergeben werden (`pfade`); ohne Angabe gilt der globale Benutzerordner.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { medienOrdner } from './profil-datei.js';

const ENDUNG = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export function medienSpeichern(daten, typ = 'image/jpeg', pfade = null) {
  const ordner = medienOrdner(pfade);
  if (!ordner) return null;
  const endung = ENDUNG[String(typ).toLowerCase()] ?? 'jpg';
  const stempel = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const name = `${stempel}-${randomBytes(3).toString('hex')}.${endung}`;
  try {
    mkdirSync(ordner, { recursive: true });
    writeFileSync(join(ordner, name), daten);
    return name;
  } catch {
    return null;
  }
}
