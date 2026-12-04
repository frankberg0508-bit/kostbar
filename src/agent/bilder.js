import { chatBildFehler, MAX_CHAT_BILDER, MAX_CHAT_BILD_BYTES } from '../../public/chat-bilder.js';
import { parsePhotoBytes } from '../photo-estimation.js';

// bilder hat Vorrang; alte Clients dürfen weiterhin genau ein bild senden.
export function chatBilderLesen(body) {
  // Ein leeres altes Feld zählt wie „kein Upload", damit der Eingangs-Rückfall
  // genau wie bisher greift.
  const einzeln = typeof body.bild === 'string' && body.bild ? [body.bild] : [];
  const roh = body.bilder != null ? body.bilder : einzeln;
  // Anwesenheit des Feldes zählt, nicht die Länge: `bilder: []` heißt ausdrücklich
  // „keine Fotos" und darf den alten Eingangs-Rückfall nicht auslösen.
  const explizit = body.bilder != null || einzeln.length > 0;
  const bilder = [], hinweise = [];
  if (!Array.isArray(roh)) return { bilder, hinweise: ['Die Bilder müssen als Liste gesendet werden.'], explizit };
  let gesamtBytes = 0;
  for (const [index, daten] of roh.entries()) {
    const name = `Bild ${index + 1}`;
    if (index >= MAX_CHAT_BILDER) {
      hinweise.push(`${name} wird nicht mitgesendet: Höchstens zehn Bilder je Nachricht.`);
      break;
    }
    const treffer = typeof daten === 'string' && /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(daten);
    if (!treffer) { hinweise.push(`${name} ist ungültig — bitte JPG, PNG oder WebP verwenden.`); continue; }
    const base64 = treffer[2];
    // Vor dem Dekodieren prüfen; große Puffer abgewiesener Bilder vermeiden.
    const bytes = Math.floor(base64.length * 3 / 4) - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0);
    const fehler = chatBildFehler({ type: treffer[1], size: bytes }, bilder.length, gesamtBytes, name);
    if (fehler) { hinweise.push(fehler); continue; }
    const puffer = Buffer.from(base64, 'base64');
    if (puffer.toString('base64') !== base64) { hinweise.push(`${name} enthält ungültige Bilddaten und wird nicht mitgesendet.`); continue; }
    try { parsePhotoBytes(puffer, treffer[1], { maxBytes: MAX_CHAT_BILD_BYTES }); }
    catch { hinweise.push(`${name} enthält keine gültige JPG-, PNG- oder WebP-Datei und wird nicht mitgesendet.`); continue; }
    bilder.push({ base64, typ: treffer[1], bytes, puffer });
    gesamtBytes += bytes;
  }
  return { bilder, hinweise, explizit };
}
