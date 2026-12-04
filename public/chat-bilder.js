// Gemeinsame Grenzen für Chat-Anhänge im Browser und auf dem Server (Binärgrößen).
export const MAX_CHAT_BILDER = 10;
export const MAX_CHAT_BILD_BYTES = 8 * 1024 * 1024;
export const MAX_CHAT_BILDER_BYTES = 50 * 1024 * 1024;
const BILD_TYPEN = new Set(['image/jpeg', 'image/png', 'image/webp']);
const DATEN_URL = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/;

// size == null prüft nur Typ und Anzahl (Anhängen); die Byte-Grenzen gelten für die
// tatsächlich gesendete Daten-URL, weil alsDatenUrl große Fotos vorher verkleinert.
export function chatBildFehler({ type, size }, anzahl, gesamtBytes, name) {
  if (anzahl >= MAX_CHAT_BILDER) return 'Höchstens zehn Bilder je Nachricht.';
  if (!BILD_TYPEN.has(String(type ?? '').toLowerCase())) return `${name} ist kein Bild — nur JPG, PNG oder WebP.`;
  if (size == null) return null;
  if (!Number.isSafeInteger(size) || size <= 0) return `${name} ist leer oder nicht lesbar.`;
  if (size > MAX_CHAT_BILD_BYTES) return `${name} ist zu groß (höchstens 8 MiB je Bild).`;
  if (gesamtBytes + size > MAX_CHAT_BILDER_BYTES) return `${name} überschreitet die Gesamtgrenze von 50 MiB je Nachricht und wird nicht mitgesendet.`;
  return null;
}

export const chatBildName = (datei, index) => `Bild ${index + 1}${datei?.name ? ` („${datei.name}“)` : ''}`;

// Dieselbe Rechnung wie der Server: Base64-Länge minus Füllzeichen.
function datenUrlGroesse(daten) {
  if (typeof daten !== 'string') return null;
  const treffer = DATEN_URL.exec(daten);
  if (!treffer) return null;
  const base64 = treffer[2];
  const bytes = Math.floor(base64.length * 3 / 4) - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0);
  return { typ: treffer[1], bytes };
}

// Ein Lesefehler darf Text und die übrigen Fotos nicht verwerfen.
export async function chatBilderVorbereiten(dateien, lesen) {
  const bilder = [], akzeptiert = [], hinweise = [];
  let gesamtBytes = 0;
  for (const [index, datei] of dateien.entries()) {
    const name = chatBildName(datei, index);
    // Anzahl und Typ vor dem Kodieren prüfen, damit ein elftes oder falsches Bild
    // nicht erst durch die teure Umwandlung läuft.
    const vorab = chatBildFehler({ type: datei?.type, size: null }, bilder.length, gesamtBytes, name);
    if (vorab) { hinweise.push(vorab); continue; }
    let daten;
    try { daten = await lesen(datei); }
    catch { hinweise.push(`${name} konnte nicht gelesen werden und wird nicht mitgesendet.`); continue; }
    // Die tatsächlich gesendeten Bytes zählen: alsDatenUrl verkleinert große Fotos.
    const gemessen = datenUrlGroesse(daten);
    if (!gemessen) { hinweise.push(`${name} konnte nicht gelesen werden und wird nicht mitgesendet.`); continue; }
    const fehler = chatBildFehler({ type: gemessen.typ, size: gemessen.bytes }, bilder.length, gesamtBytes, name);
    if (fehler) { hinweise.push(fehler); continue; }
    bilder.push(daten);
    akzeptiert.push(datei);
    gesamtBytes += gemessen.bytes;
  }
  return { bilder, dateien: akzeptiert, hinweise };
}
