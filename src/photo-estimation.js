// Foto-Erfassung als prüfbarer Entwurf (CAPABILITY-MAP: photo-estimation). Rein plus ein austauschbarer
// Provider-Adapter. Dieses Modul schreibt nie in die Datenbank, trägt nie automatisch ein und kennt keinen
// festen Anbieter. Ohne konfigurierten Endpoint bleibt der manuelle Prüfmodus übrig: Foto nur im Request,
// Lebensmittel und Portion wählt der Nutzer über die gemeinsame Produktsuche.
//
// Integration (bewusst noch nicht in app.js verdrahtet):
//   const estimator = photoEstimatorFromEnv(process.env);       // null = manuell
//   POST /api/photo-estimation { photo: 'data:image/jpeg;base64,…' }
//   → createPhotoDraft(body, { estimator })
// Der Request-Rumpf braucht mindestens 6 MiB (4-MiB-Foto als Data-URL); der bestehende MAX_BODY von 1 MiB
// reicht dafür nicht. Zugangsdaten kommen ausschließlich aus PHOTO_ESTIMATION_TOKEN und werden nie geloggt,
// in Antworten ausgegeben oder in Fehlermeldungen eingebaut.
import { HttpError } from './recipes.js';

export const PHOTO_MIME = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_PROVIDER_ITEMS = 12;
export const MAX_PROVIDER_RESPONSE_BYTES = 512 * 1024;
export const PROVIDER_TIMEOUT_MS = 15000;
export const PHOTO_ENDPOINT_ENV = 'PHOTO_ESTIMATION_URL';
export const PHOTO_TOKEN_ENV = 'PHOTO_ESTIMATION_TOKEN';
export const PRODUCT_SEARCH_ENDPOINT = '/api/products';

const DATA_URL = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isPlainObject = (v) => v != null && typeof v === 'object' && !Array.isArray(v)
  && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : undefined);
const round1 = (v) => Math.round(v * 10 + 1e-9) / 10;
const round2 = (v) => Math.round(v * 100 + 1e-9) / 100;

const invalidPhoto = (message, status = 400) => new HttpError(status, 'Foto ist ungültig', [{ field: 'photo', message }]);
const invalidProvider = (message) => new HttpError(502, 'Antwort des Foto-Dienstes ist ungültig', [{ field: 'provider', message }]);

// Bildformat aus dem Inhalt, nicht nur aus dem behaupteten MIME-Typ. Verhindert beliebige Nutzlasten,
// die als Foto deklariert werden.
function magicMatches(mime, buf) {
  if (mime === 'image/jpeg') return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (mime === 'image/png') return buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mime === 'image/webp') return buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
  return false;
}

// Geprüfte Bildbytes (für einen späteren Blob-/Multipart-Weg). Keine Annahme über den Dateinamen.
export function parsePhotoBytes(bytes, mime, { maxBytes = MAX_PHOTO_BYTES } = {}) {
  const typ = String(mime ?? '').trim().toLowerCase();
  if (!PHOTO_MIME.includes(typ)) throw invalidPhoto('Nur JPEG, PNG oder WebP sind erlaubt');
  if (!Number.isInteger(maxBytes) || maxBytes < 1) throw new Error('maxBytes muss eine positive ganze Zahl sein');
  let buf;
  try { buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes); }
  catch { throw invalidPhoto('Bilddaten konnten nicht gelesen werden'); }
  if (!buf.length) throw invalidPhoto('Die Bilddatei ist leer');
  if (buf.length > maxBytes) throw invalidPhoto(`Das Foto ist zu groß (max. ${Math.floor(maxBytes / 1024 / 1024)} MiB)`, 413);
  if (!magicMatches(typ, buf)) throw invalidPhoto('Dateiinhalt passt nicht zum Bildformat');
  return { mime: typ, bytes: buf.length, buffer: buf };
}

// Data-URL streng prüfen: erlaubter MIME-Typ, kanonisches Base64, Größe und echte Signatur.
export function parsePhotoDataUrl(value, { maxBytes = MAX_PHOTO_BYTES } = {}) {
  if (typeof value !== 'string' || !value.trim()) throw invalidPhoto('Daten-URL erwartet');
  const maxChars = Math.ceil(maxBytes * 4 / 3) + 32;
  if (value.length > maxChars) throw invalidPhoto(`Das Foto ist zu groß (max. ${Math.floor(maxBytes / 1024 / 1024)} MiB)`, 413);
  const m = DATA_URL.exec(value);
  if (!m) throw invalidPhoto('Nur data:image/(jpeg|png|webp);base64,… ist erlaubt');
  const [, mime, base64] = m;
  if (base64.length % 4 !== 0 || !BASE64.test(base64)) throw invalidPhoto('Base64 ist ungültig');
  const buf = Buffer.from(base64, 'base64');
  // Buffer.from verwirft unbekannte Zeichen still; der Vergleich stellt kanonisches Base64 sicher.
  if (buf.toString('base64').replace(/=+$/, '') !== base64.replace(/=+$/, '')) throw invalidPhoto('Base64 ist ungültig');
  const photo = parsePhotoBytes(buf, mime, { maxBytes });
  return { ...photo, base64 };
}

// body.photo ist bewusst eine Zeichenkette (Data-URL), damit der bestehende JSON-Weg genügt.
export function photoFromRequest(body) {
  if (!isPlainObject(body)) throw invalidPhoto('JSON-Objekt mit photo erwartet');
  return parsePhotoDataUrl(own(body, 'photo'));
}

function providerText(value, max, field) {
  if (value == null) return null;
  if (typeof value !== 'string') throw invalidProvider(`${field} muss Text sein`);
  const s = value.replace(/\s+/g, ' ').trim();
  if (!s) return null;
  if (s.length > max) throw invalidProvider(`${field} ist zu lang`);
  return s;
}

function providerNumber(value, min, max, field) {
  if (!isNum(value) || value < min || value > max) throw invalidProvider(`${field} muss eine Zahl zwischen ${min} und ${max} sein`);
  return value;
}

function providerNutrition(value) {
  if (value == null) return null;
  if (!isPlainObject(value)) throw invalidProvider('nutrition muss ein Objekt sein');
  const kcal = providerNumber(own(value, 'kcal'), 0, 5000, 'nutrition.kcal');
  const carbs = providerNumber(own(value, 'carbs'), 0, 1000, 'nutrition.carbs');
  const protein = providerNumber(own(value, 'protein'), 0, 1000, 'nutrition.protein');
  const fat = providerNumber(own(value, 'fat'), 0, 1000, 'nutrition.fat');
  // Vollständig oder gar nicht: fehlende Felder werden nicht mit 0 aufgefüllt.
  return { kcal: round1(kcal), carbs: round1(carbs), protein: round1(protein), fat: round1(fat) };
}

function providerItem(value, index) {
  if (!isPlainObject(value)) throw invalidProvider(`Eintrag ${index + 1} muss ein Objekt sein`);
  const name = providerText(own(value, 'name'), 200, `Eintrag ${index + 1}: name`);
  if (!name) throw invalidProvider(`Eintrag ${index + 1}: name fehlt`);
  const portion = providerText(own(value, 'portion'), 120, `Eintrag ${index + 1}: portion`);
  const gramWert = own(value, 'grams');
  const grams = gramWert == null ? null : round1(providerNumber(gramWert, 0.1, 5000, `Eintrag ${index + 1}: grams`));
  const konfidenz = own(value, 'confidence');
  const confidence = konfidenz == null ? null : round2(providerNumber(konfidenz, 0, 1, `Eintrag ${index + 1}: confidence`));
  const nutrition = providerNutrition(own(value, 'nutrition'));
  return {
    name, portion, grams, confidence, nutrition,
    // Auch mit Werten bleibt es ein unbestätigter Schätzentwurf.
    estimated: true, source: 'provider', confirmed: false,
    needsCatalogMatch: nutrition == null,
  };
}

// Providerantwort: nur die erwartete Form, nur endliche Zahlen in plausiblen Grenzen. Unbekannte Felder
// werden ignoriert; ungültige bekannte Felder führen zu 502. Es wird nie stillschweigend ergänzt.
export function validateProviderResponse(value, { maxItems = MAX_PROVIDER_ITEMS } = {}) {
  if (!isPlainObject(value)) throw invalidProvider('Antwort muss ein Objekt sein');
  const roh = own(value, 'items');
  if (!Array.isArray(roh)) throw invalidProvider('items muss eine Liste sein');
  if (roh.length > maxItems) throw invalidProvider(`höchstens ${maxItems} Einträge erlaubt`);
  const items = roh.map(providerItem);
  const notes = providerText(own(value, 'notes'), 1000, 'notes');
  return { items, notes };
}

function providerUrl(endpoint) {
  if (typeof endpoint !== 'string' || !endpoint.trim()) throw new Error('Foto-Endpoint fehlt');
  let ziel;
  try { ziel = new URL(endpoint); } catch { throw new Error('Foto-Endpoint ist keine gültige Adresse'); }
  const lokal = ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(ziel.hostname);
  if (ziel.protocol !== 'https:' && !(ziel.protocol === 'http:' && lokal)) {
    throw new Error('Foto-Endpoint muss https sein (http nur lokal zum Testen)');
  }
  // Keine Geheimnisse in der URL: die Adresse darf weder Zugangsdaten noch Query/Hash tragen.
  if (ziel.username || ziel.password || ziel.search || ziel.hash) {
    throw new Error('Foto-Endpoint darf keine Zugangsdaten, Parameter oder Fragmente enthalten');
  }
  return ziel.toString();
}

// Liest die Providerantwort nur bis zur Grenze. Ein fehlerhafter Dienst kann so nicht erst mehrere
// hundert Megabyte in den Prozess ziehen, bevor die Größenprüfung greift.
async function readResponseLimited(res, maxBytes) {
  const body = res?.body;
  if (!body || typeof body.getReader !== 'function') return Buffer.alloc(0);
  const reader = body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        try { await reader.cancel('Antwort zu groß'); } catch { /* Stream ist bereits geschlossen. */ }
        throw invalidProvider('Antwort ist zu groß');
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    try { reader.releaseLock(); } catch { /* Ein abgebrochener Stream darf den Fehler nicht überdecken. */ }
  }
  return Buffer.concat(chunks, size);
}

// Adapter für genau einen konfigurierten Provider. fetchImpl ist injizierbar; Tests sprechen nie mit dem Netz.
// Nach außen gehen nur estimate() und hasCredentials – weder Endpoint noch Token.
export function createPhotoEstimator({
  endpoint,
  token = null,
  fetchImpl = globalThis.fetch,
  timeoutMs = PROVIDER_TIMEOUT_MS,
  maxItems = MAX_PROVIDER_ITEMS,
  maxResponseBytes = MAX_PROVIDER_RESPONSE_BYTES,
} = {}) {
  const ziel = providerUrl(endpoint);
  if (typeof fetchImpl !== 'function') throw new Error('fetch fehlt');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1) throw new Error('timeoutMs muss eine positive ganze Zahl sein');
  const geheimnis = typeof token === 'string' && token.trim() ? token.trim() : null;

  async function estimate(photo) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(ziel, {
        method: 'POST', redirect: 'error', signal: ctrl.signal,
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          ...(geheimnis ? { authorization: `Bearer ${geheimnis}` } : {}),
        },
        body: JSON.stringify({
          version: 1, purpose: 'meal-draft', locale: 'de-DE',
          image: { mime: photo.mime, base64: photo.base64 },
        }),
      });
      const declared = Number(res.headers?.get?.('content-length'));
      if (Number.isFinite(declared) && declared > maxResponseBytes) throw invalidProvider('Antwort ist zu groß');
      const roh = await readResponseLimited(res, maxResponseBytes);
      if (!res.ok) throw new HttpError(502, `Foto-Dienst hat die Anfrage abgelehnt (HTTP ${res.status})`);
      let daten;
      try { daten = JSON.parse(roh.toString('utf8')); }
      catch { throw invalidProvider('Antwort ist kein gültiges JSON'); }
      return validateProviderResponse(daten, { maxItems });
    } catch (e) {
      if (e instanceof HttpError) throw e;
      // Keine Fehlermeldung des Providers und keine Zugangsdaten weitergeben.
      if (e?.name === 'AbortError') throw new HttpError(503, 'Foto-Dienst hat nicht rechtzeitig geantwortet');
      throw new HttpError(503, 'Foto-Dienst ist nicht erreichbar');
    } finally {
      clearTimeout(timer);
    }
  }

  return Object.freeze({ estimate, hasCredentials: Boolean(geheimnis) });
}

// Ohne PHOTO_ESTIMATION_URL gibt es keinen Provider und damit bewusst den manuellen Prüfmodus.
export function photoEstimatorFromEnv(env = process.env) {
  const endpoint = typeof env?.[PHOTO_ENDPOINT_ENV] === 'string' ? env[PHOTO_ENDPOINT_ENV].trim() : '';
  if (!endpoint) return null;
  const token = typeof env?.[PHOTO_TOKEN_ENV] === 'string' ? env[PHOTO_TOKEN_ENV].trim() : '';
  const timeout = Number(env?.PHOTO_ESTIMATION_TIMEOUT_MS);
  return createPhotoEstimator({
    endpoint, token: token || null,
    timeoutMs: Number.isInteger(timeout) && timeout > 0 ? timeout : PROVIDER_TIMEOUT_MS,
  });
}

const photoMeta = (photo) => ({ keptInRequest: true, persisted: false, mime: photo.mime, bytes: photo.bytes });
const searchContract = Object.freeze({
  method: 'GET', endpoint: PRODUCT_SEARCH_ENDPOINT, query: 'q', limit: 8,
  selection: 'barcode + amount_g', autoLogged: false,
});

export function manualPhotoDraft(photo) {
  return {
    status: 'review', mode: 'manual', autoLogged: false, requiresConfirmation: true,
    photo: photoMeta(photo), items: [],
    message: 'Kein Foto-Dienst eingerichtet. Das Foto wird nicht gespeichert. Bitte Lebensmittel und Portion über die gemeinsame Suche wählen; Nährwerte kommen aus dem lokalen Katalog.',
    search: searchContract,
  };
}

export function providerPhotoDraft(photo, answer) {
  return {
    status: 'review', mode: 'provider', autoLogged: false, requiresConfirmation: true,
    photo: photoMeta(photo), items: answer.items, notes: answer.notes,
    message: 'Entwurf vom Foto-Dienst. Bitte jedes Lebensmittel und jede Portion prüfen; ohne Bestätigung wird nichts eingetragen.',
    search: searchContract,
  };
}

// Einziger Einstiegspunkt für die spätere Route. Validiert das Foto immer, schreibt nichts und bestätigt nichts.
export async function createPhotoDraft(body, { estimator = null } = {}) {
  const photo = photoFromRequest(body);
  if (!estimator) return manualPhotoDraft(photo);
  const answer = await estimator.estimate(photo);
  return providerPhotoDraft(photo, answer);
}
