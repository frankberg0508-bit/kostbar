// Nur noch die einmalige Übernahme der alten einstellungen.json in settings.ui.
// Neue Oberflächen-Einstellungen werden ausschließlich in der persönlichen DB gespeichert.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { benutzerPfade } from './profil-datei.js';

const DATEI = 'einstellungen.json';
const MAX_WERTE = 200;
const MAX_SCHLUESSEL = 64;
const MAX_WERT = 4096;
const MAX_GESAMT = 32 * 1024;

const dateiPfad = (pfade) => {
  const ziel = pfade ?? benutzerPfade();
  return ziel?.ordner ? join(ziel.ordner, DATEI) : null;
};

function dateiLesen(pfade) {
  const ziel = dateiPfad(pfade);
  if (!ziel || !existsSync(ziel)) return {};
  try {
    const roh = JSON.parse(readFileSync(ziel, 'utf8'));
    return roh && typeof roh === 'object' && !Array.isArray(roh) ? roh : {};
  } catch { return {}; }
}

// Nur flache Textpaare, damit eine Anfrage nicht beliebige Daten in die Datei schreiben kann.
export function wertePruefen(werte) {
  const sauber = {};
  if (!werte || typeof werte !== 'object' || Array.isArray(werte)) return sauber;
  let gesamt = 0;
  for (const [key, wert] of Object.entries(werte)) {
    if (Object.keys(sauber).length >= MAX_WERTE) break;
    if (!key || key.length > MAX_SCHLUESSEL) continue;
    if (typeof wert !== 'string' || wert.length > MAX_WERT) continue;
    gesamt += key.length + wert.length;
    if (gesamt > MAX_GESAMT) break;
    sauber[key] = wert;
  }
  return sauber;
}

export function einstellungenLesen(pfade) {
  const roh = dateiLesen(pfade);
  return wertePruefen(roh.ui);
}
