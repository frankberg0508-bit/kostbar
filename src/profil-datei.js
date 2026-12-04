// Pfade eines Benutzerordners für Chat, Medien, Eingang und die einmalige
// Übernahme alter Vorrats-/Einkaufs-Markdown-Dateien. Profil, Einstellungen,
// Agent-Flags und Vorrat liegen inzwischen in der Datenbank.
//
// Mehrkontenbetrieb: Die Pfade gehören zur Anfrage, nicht zum Prozess.
// `pfadeFuer(ordner)` liefert nur Pfade, öffnet nichts.
import { dirname, join } from 'node:path';

let benutzerOrdner = null;

// Wird einmal beim Start mit dem Pfad der persönlichen Datenbank aufgerufen.
export function setBenutzerDatenbank(pfad) {
  benutzerOrdner = pfad ? dirname(String(pfad)) : null;
}

// Pfade eines Benutzerordners: nichts wird angelegt oder geöffnet.
export function pfadeFuer(ordner) {
  if (!ordner) return null;
  const ziel = String(ordner);
  return {
    ordner: ziel,
    chatDb: join(ziel, 'agent', 'chat.db'),
    medien: join(ziel, 'medien'),
    vorrat: join(ziel, 'agent', 'vorratskammer.md'),
    vorratAlt: join(ziel, 'vorratskammer.md'),
    einkauf: join(ziel, 'agent', 'einkaufsliste.md'),
    einkaufAlt: join(ziel, 'einkaufsliste.md'),
    agent: join(ziel, 'agent'),
    eingang: join(ziel, 'eingang'),
  };
}

// Erlaubt sowohl ein Pfad-Objekt als auch einen Ordnerpfad als Kurzform.
const alsPfade = (pfade) => {
  if (!pfade) return null;
  return typeof pfade === 'string' ? pfadeFuer(pfade) : pfade;
};

const standardPfade = () => (benutzerOrdner ? pfadeFuer(benutzerOrdner) : null);
// Einzelkonto ohne Anmeldung: der beim Start gesetzte Benutzerordner.
export const benutzerPfade = () => standardPfade();

export const chatDbPfad = (pfade = null) => (alsPfade(pfade)?.chatDb ?? standardPfade()?.chatDb ?? null);
export const medienOrdner = (pfade = null) => (alsPfade(pfade)?.medien ?? standardPfade()?.medien ?? null);
export const vorratPfad = (pfade = null) => (alsPfade(pfade)?.vorrat ?? standardPfade()?.vorrat ?? null);
export const einkaufPfad = (pfade = null) => (alsPfade(pfade)?.einkauf ?? standardPfade()?.einkauf ?? null);
export const agentOrdner = (pfade = null) => (alsPfade(pfade)?.agent ?? standardPfade()?.agent ?? null);
