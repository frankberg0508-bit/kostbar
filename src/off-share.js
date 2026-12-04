// Open Food Facts geben (SPEC-2 O2–O6): selbst erfasstes Produkt prüfen, lokal speichern, Fotos ablegen und — nur
// wenn ausdrücklich eingeschaltet und ein Konto hinterlegt ist — an OFF übertragen. Fehlversuche bleiben in
// off_uploads und werden später erneut versucht. Vor jedem Upload wird geprüft, ob OFF das Produkt schon kennt:
// dann wird nichts überschrieben (Status „exists").
import { mkdirSync, writeFileSync, rmSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { HttpError } from './recipes.js';
import { checkNutrition } from './off-import.js';
import { forgetProductCounts } from './product-categories.js';
import { getProduct, saveOffProduct } from './katalog.js';
import { OffError } from './off-client.js';
import { mergeProductFields, productNeedsCompletion, productNutritionConflict } from './product-merge.js';

export const OFF_NOTICE = 'Wenn du teilst, werden Produktdaten und Produktfotos an Open Food Facts hochgeladen – '
  + 'keine persönlichen Daten. Open Food Facts veröffentlicht die Daten unter ODbL und die Fotos unter CC BY-SA.';

const BARCODE = /^\d{6,14}$/;
const PACK_UNITS = ['g', 'kg', 'ml', 'l', 'stk'];
const FOTO = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/;
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_FOTO = 3_000_000;
const ARTEN = ['front', 'nutrition'];
// Produktbild = <EAN>.jpg neben den Katalogbildern, Nährwerte im Unterordner naehrwerte/ als N-<EAN>.jpg.
const dateiPfad = (barcode, art, ext) => (art === 'nutrition' ? `naehrwerte/N-${barcode}.${ext}` : `${barcode}.${ext}`);

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const optNum = (v) => v == null || (isNum(v) && v >= 0 && v <= 100);
const heute = (ctx) => (ctx?.now ?? new Date()).toISOString().slice(0, 10);
const jetzt = (ctx) => (ctx?.now ?? new Date()).toISOString();

// ---------- Einstellungen (O6) ----------
// OFF wird für jedes in Kostbar gespeicherte Produkt automatisch gepflegt. Es gibt keinen Nutzerschalter.

export function listUploads(db) {
  return db.prepare(`SELECT u.barcode, p.name, u.status, u.attempts, u.last_error, u.shared_at, u.updated_at
    FROM off_uploads u LEFT JOIN products p ON p.barcode = u.barcode ORDER BY u.updated_at DESC, u.barcode`).all()
    .map(u => ({ ...u, attempts: Number(u.attempts) }));
}

export function getOffSettings(db, ctx = {}) {
  return { enabled: true, account: Boolean(ctx.offClient?.hasCredentials), notice: OFF_NOTICE, uploads: listUploads(db) };
}

export function putOffSettings() {
  // Kompatibilitätsroute für ältere App-Fassungen: OFF bleibt serverseitig immer aktiv.
  return { enabled: true };
}

// ---------- Produkt erfassen (O2) ----------
function validateCaptured(b) {
  const e = [];
  const add = (field, message) => e.push({ field, message });
  if (typeof b.barcode !== 'string' || !BARCODE.test(b.barcode.trim())) add('barcode', '6–14 Ziffern erwartet');
  if (typeof b.name !== 'string' || !b.name.trim()) add('name', 'Name fehlt');
  else if (b.name.trim().length > 200) add('name', 'Name zu lang');
  if (b.brand != null && (typeof b.brand !== 'string' || b.brand.length > 100)) add('brand', 'Text bis 100 Zeichen erwartet');
  // Packung und Nährwerte sind freiwillig: Was das Etikett nicht hergibt, bleibt leer.
  if (b.pack_amount != null && (!isNum(b.pack_amount) || b.pack_amount <= 0 || b.pack_amount > 100_000)) add('pack_amount', 'Füllmenge größer 0 erwartet');
  if (b.pack_unit != null && !PACK_UNITS.includes(b.pack_unit)) add('pack_unit', 'g, kg, ml, l oder Stück erwartet');
  for (const [f, max] of [['kcal', 950], ['carbs', 100], ['protein', 100], ['fat', 100]]) {
    if (b[f] != null && (!isNum(b[f]) || b[f] < 0 || b[f] > max)) add(f, `Zahl 0 … ${max} oder leer erwartet`);
  }
  for (const f of ['sugar', 'fiber', 'salt']) if (!optNum(b[f])) add(f, 'Zahl 0 … 100 oder leer erwartet');
  if (!e.length && ['kcal', 'carbs', 'protein', 'fat'].every((f) => isNum(b[f]))) {
    const grund = checkNutrition({ kcal: b.kcal, carbs: b.carbs, protein: b.protein, fat: b.fat, fiber: b.fiber });
    if (grund) add('kcal', 'Nährwerte passen nicht zusammen (Energieprüfung)');
  }
  return e;
}

// Metadaten entfernen (G5-Review, zweite Runde): Ein Handyfoto trägt oft GPS-Koordinaten, Gerätenamen und
// Aufnahmezeit. Sie gehören weder in die eigene Datenbank noch zu Open Food Facts. Ohne Bildbibliothek werden
// die Metadatenblöcke der drei erlaubten Formate herausgeschnitten; die Bilddaten selbst bleiben unverändert.
function jpegOhneMetadaten(data) {
  const teile = [data.subarray(0, 2)];
  let i = 2;
  while (i + 1 < data.length) {
    if (data[i] !== 0xff) break;
    const marker = data[i + 1];
    if (marker === 0xda) break; // ab hier folgen die Bilddaten
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    if (i + 3 >= data.length) break;
    const laenge = data.readUInt16BE(i + 2);
    const ende = i + 2 + laenge;
    if (laenge < 2 || ende > data.length) break;
    // APP1 … APP15 (Exif, XMP, IPTC) und Kommentare fliegen raus; JFIF (APP0) bleibt.
    if (!((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe)) teile.push(data.subarray(i, ende));
    i = ende;
  }
  teile.push(data.subarray(i));
  return Buffer.concat(teile);
}

function pngOhneMetadaten(data) {
  const METADATEN = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);
  const teile = [data.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= data.length) {
    const laenge = data.readUInt32BE(i);
    const typ = data.subarray(i + 4, i + 8).toString('latin1');
    const ende = i + 12 + laenge;
    if (ende > data.length) break;
    if (!METADATEN.has(typ)) teile.push(data.subarray(i, ende));
    i = ende;
    if (typ === 'IEND') break;
  }
  teile.push(data.subarray(i));
  return Buffer.concat(teile);
}

function webpOhneMetadaten(data) {
  const teile = [data.subarray(0, 12)];
  let i = 12;
  while (i + 8 <= data.length) {
    const vier = data.subarray(i, i + 4).toString('latin1');
    const laenge = data.readUInt32LE(i + 4);
    const ende = i + 8 + laenge + (laenge % 2); // Chunks sind auf gerade Längen aufgefüllt
    if (ende > data.length) break;
    if (vier !== 'EXIF' && vier !== 'XMP ') teile.push(data.subarray(i, ende));
    i = ende;
  }
  teile.push(data.subarray(i));
  const out = Buffer.concat(teile);
  out.writeUInt32LE(out.length - 8, 4); // RIFF-Länge neu setzen
  return out;
}

const ohneMetadaten = (data, mime) =>
  mime === 'image/jpeg' ? jpegOhneMetadaten(data) : mime === 'image/png' ? pngOhneMetadaten(data) : webpOhneMetadaten(data);

// Foto aus einer data-URL: Format, Größe und echte Dateiköpfe prüfen (ein GIF mit .png-Endung wird nicht gespeichert).
function parseFoto(wert, feld, errors) {
  if (wert == null) return null;
  if (typeof wert !== 'string') { errors.push({ field: feld, message: 'Bild als data-URL erwartet' }); return null; }
  const m = FOTO.exec(wert);
  if (!m) { errors.push({ field: feld, message: 'Nur JPEG, PNG oder WebP erwartet' }); return null; }
  const data = Buffer.from(m[2].replace(/\s/g, ''), 'base64');
  if (data.length < 8 || data.length > MAX_FOTO) { errors.push({ field: feld, message: 'Bild muss zwischen 8 Byte und 3 MB groß sein' }); return null; }
  const art = m[1];
  const kopf = data.subarray(0, 12);
  const passt = art === 'image/png' ? kopf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    : art === 'image/jpeg' ? kopf[0] === 0xff && kopf[1] === 0xd8 && kopf[2] === 0xff
      : kopf.subarray(0, 4).toString('latin1') === 'RIFF' && kopf.subarray(8, 12).toString('latin1') === 'WEBP';
  if (!passt) { errors.push({ field: feld, message: 'Dateiinhalt passt nicht zum Bildformat' }); return null; }
  return { mime: art, ext: EXT[art], data: ohneMetadaten(data, art) };
}

function fotosPruefen(photos, errors) {
  if (photos == null) return {};
  if (typeof photos !== 'object' || Array.isArray(photos)) { errors.push({ field: 'photos', message: 'Objekt erwartet' }); return {}; }
  const out = {};
  for (const art of ARTEN) {
    const f = parseFoto(photos[art], `photos.${art}`, errors);
    if (f) out[art] = f;
  }
  return out;
}

// Dateien erst schreiben, wenn alle Prüfungen bestanden sind; bei einem DB-Fehler wieder entfernen.
function fotosSpeichern(barcode, fotos, photoDir) {
  if (!photoDir || !Object.keys(fotos).length) return {};
  mkdirSync(photoDir, { recursive: true });
  const out = {};
  try {
    for (const [art, f] of Object.entries(fotos)) {
      const name = dateiPfad(barcode, art, f.ext);
      const datei = join(photoDir, name);
      mkdirSync(dirname(datei), { recursive: true });
      const vorher = existsSync(datei) ? readFileSync(datei) : null;
      out[art] = { ...f, datei, vorher, pfad: `fotos/${name}` };
      writeFileSync(datei, f.data);
    }
  } catch (e) {
    // Auch bei einem halb geschriebenen Satz darf keine Datei ohne Produkt zurückbleiben.
    fotosEntfernen(out);
    throw e;
  }
  return out;
}
const fotosEntfernen = (gespeichert) => {
  for (const f of Object.values(gespeichert)) {
    try {
      if (f.vorher) writeFileSync(f.datei, f.vorher);
      else rmSync(f.datei, { force: true });
    } catch { /* Der ursprüngliche Speicherfehler bleibt erhalten. */ }
  }
};

// Für den späteren erneuten Versuch: Fotos liegen unter data/fotos/<barcode>-<art>.<ext> und werden wiedergefunden.
const MIME_ZU_EXT = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
function fotosVonPlatte(barcode, photoDir, frontBild) {
  if (!photoDir) return null;
  const out = {};
  for (const art of ARTEN) {
    let auswahl = null;
    for (const [ext, mime] of Object.entries(MIME_ZU_EXT)) {
      const name = dateiPfad(barcode, art, ext);
      const datei = join(photoDir, name);
      if (!existsSync(datei)) continue;
      const bild = { datei, mime, ext, geaendert: statSync(datei, { bigint: true }).mtimeNs };
      if (art === 'front' && String(frontBild ?? '').replace(/^\//, '') === `fotos/${name}`) {
        auswahl = bild;
        break;
      }
      if (!auswahl || bild.geaendert > auswahl.geaendert) auswahl = bild;
    }
    if (auswahl) out[art] = { data: readFileSync(auswahl.datei), mime: auswahl.mime, ext: auswahl.ext };
  }
  return Object.keys(out).length ? out : null;
}

export async function createCapturedProduct(db, body, ctx = {}) {
  const b = body ?? {};
  const errors = validateCaptured(b);
  const fotos = fotosPruefen(b.photos, errors);
  if (errors.length) throw new HttpError(400, 'Ungültige Eingabe', errors);
  const barcode = b.barcode.trim();
  const vorhanden = getProduct(db, barcode);
  // Unvollständige OFF-Einträge werden mit dem gescannten Etikett ergänzt; eigene Produkte bleiben geschützt.
  if (vorhanden && !['off-export', 'off-live'].includes(vorhanden.source) && !productNeedsCompletion(vorhanden)) {
    throw new HttpError(409, 'Dieses Produkt gibt es schon');
  }

  const zusammengefuehrt = vorhanden ? mergeProductFields(vorhanden, { ...b, source: 'eigen' }) ?? vorhanden : b;
  if (productNutritionConflict(zusammengefuehrt)) {
    throw new HttpError(400, 'Die ergänzten Nährwerte passen nicht zusammen (Energieprüfung).');
  }
  const gespeichert = fotosSpeichern(barcode, fotos, ctx.photoDir);
  try {
    db.exec('SAVEPOINT captured_product_request');
    const ok = saveOffProduct(db, {
      barcode, name: b.name.trim(), brand: b.brand == null ? null : b.brand.trim(), pack_amount: b.pack_amount, pack_unit: b.pack_unit,
      kcal: b.kcal, carbs: b.carbs, sugar: b.sugar ?? null, protein: b.protein, fat: b.fat, fiber: b.fiber ?? null,
      salt: b.salt ?? null, image: gespeichert.front?.pfad ?? null, source: 'eigen', as_of: heute(ctx),
    });
    if (!ok) throw new HttpError(409, 'Dieses Produkt gibt es schon');
    db.prepare(`INSERT INTO off_uploads(barcode, status, updated_at) VALUES (?, 'waiting', ?)
      ON CONFLICT(barcode) DO UPDATE SET status='waiting', attempts=0, product_done=0, shared_at=NULL,
        last_error=NULL, updated_at=excluded.updated_at`).run(barcode, jetzt(ctx));
    db.exec('RELEASE captured_product_request');
  } catch (error) {
    try {
      db.exec('ROLLBACK TO captured_product_request');
      db.exec('RELEASE captured_product_request');
    } catch { /* SQLite kann die Transaktion bei einem Speicherfehler bereits zurückgerollt haben. */ }
    fotosEntfernen(gespeichert);
    throw error;
  }
  forgetProductCounts();
  const share = await processUpload(db, barcode, { ...ctx, fotos: gespeichert });
  return { product: getProduct(db, barcode), share };
}

// ---------- Warteschlange (O4) ----------
function status(db, barcode, status, { fehler = null, sharedAt = null, ctx = {} } = {}) {
  db.prepare(`UPDATE off_uploads SET status=?, attempts=attempts+1, last_error=?, shared_at=COALESCE(?, shared_at), updated_at=?
    WHERE barcode=?`).run(status, fehler, sharedAt, jetzt(ctx), barcode);
  return listUploads(db).find(u => u.barcode === barcode) ?? null;
}

const kurz = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) || 'Unbekannter Fehler';

// Einen Eintrag bearbeiten. Netzfehler werden zu „error" (später erneut); Programmierfehler fliegen weiter.
// Derselbe Barcode wird nie gleichzeitig bearbeitet: Der Sofort-Upload nach dem Erfassen und ein laufender
// Warteschlangenlauf dürfen nicht beide dieselben Daten senden.
const inArbeit = new Set();
export async function processUpload(db, barcode, ctx = {}) {
  const eintrag = db.prepare('SELECT * FROM off_uploads WHERE barcode=?').get(barcode);
  if (!eintrag) return null;
  const zeige = () => listUploads(db).find(u => u.barcode === barcode) ?? null;
  // Schon fertig oder bei OFF vorhanden: nichts mehr senden (auch wenn der Aufruf doppelt kommt).
  if (eintrag.status === 'shared' || eintrag.status === 'exists') return zeige();
  if (inArbeit.has(barcode)) return zeige();
  inArbeit.add(barcode);
  try {
    return await sendeEintrag(db, barcode, ctx);
  } finally {
    inArbeit.delete(barcode);
  }
}

async function sendeEintrag(db, barcode, ctx) {
  const eintrag = db.prepare('SELECT * FROM off_uploads WHERE barcode=?').get(barcode);
  if (!eintrag) return null;
  const p = db.prepare('SELECT * FROM products WHERE barcode=?').get(barcode);
  if (!p) return status(db, barcode, 'error', { fehler: 'Produkt nicht mehr vorhanden', ctx });
  if (checkNutrition({ kcal: p.kcal, carbs: p.carbs, protein: p.protein, fat: p.fat, fiber: p.fiber })) {
    return status(db, barcode, 'error', { fehler: 'Nährwerte sind unvollständig oder unplausibel', ctx });
  }
  const client = ctx.offClient;
  if (!client?.hasCredentials) {
    return status(db, barcode, 'error', { fehler: 'Kein Open-Food-Facts-Konto hinterlegt', ctx });
  }
  try {
    if (!eintrag.product_done) {
      // Vollständige OFF-Daten werden nie überschrieben. Ein vorhandener Eintrag ohne strukturierte
      // Nährwerte wird dagegen mit den geprüften Scanwerten ergänzt, damit ein Nährwertfoto allein
      // nicht dauerhaft einen unvollständigen Datensatz hinterlässt.
      if (await client.exists(barcode)) {
        const vorhanden = await client.lookup(barcode);
        if (!vorhanden) {
          // Bekannt, aber nicht verlässlich lesbar. Solche fremden oder unplausiblen Daten bleiben unangetastet.
          return status(db, barcode, 'exists', { ctx });
        }
        const kernwerteFehlen = [vorhanden.kcal, vorhanden.carbs, vorhanden.protein, vorhanden.fat]
          .some((wert) => wert == null);
        if (!kernwerteFehlen) return status(db, barcode, 'exists', { ctx });
      }
      // Nur die Produktdaten senden. Die Fotos folgen getrennt, damit ein Foto-Fehlversuch sie später nachholen
      // kann, ohne die Daten erneut zu senden.
      await client.uploadProduct(p);
      db.prepare('UPDATE off_uploads SET product_done=1 WHERE barcode=?').run(barcode);
    }
    await client.uploadPhotos(barcode, { ...fotosVonPlatte(barcode, ctx.photoDir, p.image), ...ctx.fotos });
    return status(db, barcode, 'shared', { sharedAt: jetzt(ctx), ctx });
  } catch (e) {
    if (!(e instanceof OffError)) throw e;
    return status(db, barcode, 'error', { fehler: kurz(e.message), ctx });
  }
}

// Alle offenen Einträge nacheinander. Ohne Konto bleibt alles unangetastet (kein sinnloser Netzverkehr).
// Läufe werden in diesem Prozess aneinandergereiht: Zwei gleichzeitige Aufrufe (Start und Intervall) dürfen
// denselben Eintrag nicht doppelt hochladen.
let warteschlange = Promise.resolve();
export function processQueue(db, ctx = {}) {
  const lauf = warteschlange.then(() => queueLauf(db, ctx));
  warteschlange = lauf.then(() => {}, () => {});
  return lauf;
}

// Nach 10 vergeblichen Versuchen (rund 2,5 Stunden im 15-Minuten-Takt) hält der Automatismus an. Sonst
// würde ein dauerhafter Fehler endlos Netzverkehr und Protokollzeilen erzeugen. „Erneut versuchen" setzt zurück.
export const MAX_VERSUCHE = 10;

async function queueLauf(db, ctx = {}) {
  if (!ctx.offClient?.hasCredentials) return [];
  const rows = db.prepare(`SELECT barcode FROM off_uploads
    WHERE status='waiting' OR (status='error' AND attempts < ?) ORDER BY updated_at, barcode`).all(MAX_VERSUCHE);
  const out = [];
  for (const row of rows) {
    try {
      const r = await processUpload(db, row.barcode, ctx);
      if (r) out.push(r);
    } catch (e) {
      // Ein unerwarteter Fehler darf die übrigen Einträge nicht blockieren.
      out.push(status(db, row.barcode, 'error', { fehler: kurz(e.message), ctx }));
    }
  }
  return out;
}

// Routen-Signatur: (db, body, ctx) — der Rumpf wird hier nicht gebraucht.
// Der Knopf „Erneut versuchen" ist eine bewusste Handlung: Er setzt das Versuchskonto zurück, damit auch
// Einträge, die der Automatismus aufgegeben hat, wieder bearbeitet werden.
export function retryUploads(db, _body, ctx = {}) {
  db.prepare(`UPDATE off_uploads SET attempts=0 WHERE status IN ('waiting','error')`).run();
  return processQueue(db, ctx).then(() => ({ uploads: listUploads(db) }));
}
