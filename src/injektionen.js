// Spritze: Einträge mit Datum, Präparat, Dosis. Rhythmus und Präparat sind Voreinstellungen.
import { HttpError } from './recipes.js';

const EINSTELLUNG_KEY = 'spritze';
const MAX_DOSIS = 1000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;

export const PRAEPARATE = [
  { key: 'semaglutid', name: 'Semaglutid (GLP-1)', einheit: 'mg', rhythmus: 'woechentlich' },
  { key: 'tirzepatid', name: 'Tirzepatid (GLP-1)', einheit: 'mg', rhythmus: 'woechentlich' },
  { key: 'insulin', name: 'Insulin', einheit: 'IE', rhythmus: 'taeglich' },
  { key: 'anderes', name: 'Anderes Präparat', einheit: 'IE', rhythmus: 'taeglich' },
];
export const RHYTHMEN = [{ key: 'taeglich', tage: 1, name: 'täglich' }, { key: 'woechentlich', tage: 7, name: 'wöchentlich' }, { key: 'manuell', tage: 0, name: 'manuell' }];

const praeparat = (key) => PRAEPARATE.find((p) => p.key === key) ?? PRAEPARATE[0];
const rhythmus = (key) => RHYTHMEN.find((r) => r.key === key) ?? RHYTHMEN[0];

export function ensureInjektionen(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS injections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      time TEXT NOT NULL DEFAULT '08:00',
      product TEXT NOT NULL DEFAULT 'anderes',
      dose REAL NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT 'IE',
      note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);
  // Manuelle Dosis zwischendurch (z. B. beim Essen) zählt nicht zu den Tagesdosen.
  const spalten = db.prepare('PRAGMA table_info(injections)').all().map((c) => c.name);
  if (!spalten.includes('manual')) db.exec('ALTER TABLE injections ADD COLUMN manual INTEGER NOT NULL DEFAULT 0');
}

const ganzeZahl = (v, min, max, ersatz) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : ersatz;
};

export function getEinstellung(db) {
  try {
    const row = db.prepare('SELECT value FROM settings WHERE key=?').get(EINSTELLUNG_KEY);
    const p = JSON.parse(row?.value ?? 'null');
    const produkt = praeparat(p?.product).key;
    const takt = rhythmus(p?.rhythmus).key;
    const dose = Number(p?.dose);
    const unit = p?.unit === 'mg' || p?.unit === 'IE' ? p.unit : null;
    return {
      product: produkt, rhythmus: takt, dose: Number.isFinite(dose) && dose > 0 ? dose : null, unit,
      dosen: ganzeZahl(p?.dosen, 1, 12, 1), intervall: ganzeZahl(p?.intervall, 1, 24, 4),
    };
  } catch { return { product: 'semaglutid', rhythmus: 'woechentlich', dose: null, unit: null, dosen: 1, intervall: 4 }; }
}

export function setEinstellung(db, body = {}) {
  const aktuell = getEinstellung(db);
  const produkt = body?.product ? praeparat(body.product).key : aktuell.product;
  const takt = body?.rhythmus ? rhythmus(body.rhythmus).key : aktuell.rhythmus;
  const roheDosis = body?.dose == null ? aktuell.dose : Number(String(body.dose).replace(',', '.'));
  const dose = Number.isFinite(roheDosis) && roheDosis > 0 && roheDosis <= MAX_DOSIS ? roheDosis : aktuell.dose;
  const unit = body?.unit === 'mg' || body?.unit === 'IE' ? body.unit : aktuell.unit;
  const dosen = body?.dosen == null ? aktuell.dosen : ganzeZahl(body.dosen, 1, 12, aktuell.dosen);
  const intervall = body?.intervall == null ? aktuell.intervall : ganzeZahl(body.intervall, 1, 24, aktuell.intervall);
  db.prepare(`INSERT INTO settings(key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
    .run(EINSTELLUNG_KEY, JSON.stringify({ product: produkt, rhythmus: takt, dose: dose ?? null, unit: unit ?? null, dosen, intervall }));
  return { product: produkt, rhythmus: takt, dose: dose ?? null, unit: unit ?? null, dosen, intervall };
}

const ausgeben = (r) => ({ id: r.id, date: r.date, time: r.time, product: praeparat(r.product).key, product_name: praeparat(r.product).name,
  dose: r.dose, unit: r.unit, note: r.note ?? null, manual: Boolean(r.manual) });

export function injektionenListe(db) {
  ensureInjektionen(db);
  const rows = db.prepare('SELECT * FROM injections ORDER BY date DESC, time DESC, id DESC LIMIT 60').all();
  return { einstellung: getEinstellung(db), liste: rows.map(ausgeben), praeparate: PRAEPARATE, rhythmen: RHYTHMEN };
}

export function injektionAnlegen(db, body = {}) {
  ensureInjektionen(db);
  const errors = [];
  const date = body?.date;
  if (typeof date !== 'string' || !DATE.test(date)) errors.push({ field: 'date', message: 'Datum JJJJ-MM-TT erwartet' });
  const time = typeof body?.time === 'string' && TIME.test(body.time) ? body.time : '08:00';
  const dose = Number(body?.dose);
  if (!Number.isFinite(dose) || dose <= 0 || dose > MAX_DOSIS) errors.push({ field: 'dose', message: `Dosis 0 … ${MAX_DOSIS} erwartet` });
  const produkt = praeparat(body?.product);
  if (errors.length) throw new HttpError(400, 'Ungültige Eingabe', errors);
  const einheit = body?.unit === 'mg' || body?.unit === 'IE' ? body.unit : produkt.einheit;
  const note = body?.note == null ? null : String(body.note).trim().slice(0, 200) || null;
  const manual = body?.manual ? 1 : 0;
  // Mehrere Dosen pro Tag sind erlaubt (z. B. Insulin viermal täglich).
  const tx = db.prepare('INSERT INTO injections(date, time, product, dose, unit, note, manual) VALUES (?,?,?,?,?,?,?)')
    .run(date, time, produkt.key, dose, einheit, note, manual);
  return ausgeben(db.prepare('SELECT * FROM injections WHERE id=?').get(Number(tx.lastInsertRowid)));
}

export function injektionAendern(db, id, body = {}) {
  ensureInjektionen(db);
  const n = Number(id);
  const row = db.prepare('SELECT * FROM injections WHERE id=?').get(n);
  if (!row) throw new HttpError(404, 'Eintrag nicht gefunden');
  const date = typeof body?.date === 'string' && DATE.test(body.date) ? body.date : row.date;
  const time = typeof body?.time === 'string' && TIME.test(body.time) ? body.time : row.time;
  const roheDosis = body?.dose == null ? row.dose : Number(String(body.dose).replace(',', '.'));
  if (!Number.isFinite(roheDosis) || roheDosis <= 0 || roheDosis > MAX_DOSIS) {
    throw new HttpError(400, 'Ungültige Eingabe', [{ field: 'dose', message: `Dosis 0 … ${MAX_DOSIS} erwartet` }]);
  }
  const produkt = body?.product ? praeparat(body.product) : praeparat(row.product);
  const einheit = body?.unit === 'mg' || body?.unit === 'IE' ? body.unit : row.unit;
  const note = body?.note == null ? row.note : String(body.note).trim().slice(0, 200) || null;
  const manual = body?.manual == null ? (row.manual ? 1 : 0) : (body.manual ? 1 : 0);
  db.prepare('UPDATE injections SET date=?, time=?, product=?, dose=?, unit=?, note=?, manual=? WHERE id=?')
    .run(date, time, produkt.key, roheDosis, einheit, note, manual, n);
  return ausgeben(db.prepare('SELECT * FROM injections WHERE id=?').get(n));
}

export function injektionLoeschen(db, id) {
  ensureInjektionen(db);
  const n = Number(id);
  if (!Number.isInteger(n) || !db.prepare('DELETE FROM injections WHERE id=?').run(n).changes) throw new HttpError(404, 'Eintrag nicht gefunden');
  return { ok: true };
}
