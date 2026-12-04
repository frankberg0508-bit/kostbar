// Freiwillige Ergänzungen (SPEC-Fassung 2, E1–E4): was jemand statt einer geplanten Mahlzeit oder zusätzlich
// gegessen/getrunken hat. Mengen in Alltagsmaß (Glas, Tasse, Stück, Handvoll) oder Gramm aus der Produktsuche.
// Die Tagesbilanz rechnet Ergänzungen mit; Schätzungen tragen estimated = 1 (UI zeigt ≈).
import { HttpError, ROLES } from './recipes.js';
import { getProduct } from './katalog.js';
import { currentUserId } from './user-context.js';

// Schnellwahl (E1): feste Alltagsmaß-Portionen mit plausiblen Werten. sugar_free = freier Zucker in Gramm.
export const QUICK_CHOICES = [
  { key: 'kaffee_milch', title: 'Kaffee mit Milch', portion: '1 Tasse (200 ml)', kcal: 20, carbs: 2, protein: 1, fat: 1, sugar_free: 2 },
  { key: 'cola', title: 'Glas Cola', portion: '1 Glas (200 ml)', kcal: 84, carbs: 21, protein: 0, fat: 0, sugar_free: 21 },
  { key: 'kuchen', title: 'Stück Kuchen', portion: '1 Stück (100 g)', kcal: 350, carbs: 45, protein: 5, fat: 15, sugar_free: 25 },
  { key: 'bier', title: 'Bier', portion: '1 Glas (300 ml)', kcal: 129, carbs: 9, protein: 1, fat: 0, sugar_free: 0 },
  { key: 'apfel', title: 'Apfel', portion: '1 mittelgroßer Apfel (150 g)', kcal: 80, carbs: 14, protein: 0, fat: 0, sugar_free: 11 },
  { key: 'nuesse', title: 'Handvoll Nüsse', portion: '1 Handvoll (30 g)', kcal: 180, carbs: 5, protein: 5, fat: 16, sugar_free: 1 },
];

export const EXTRA_SOURCES = ['schnellwahl', 'produkt'];
const MAX_AMOUNT_G = 5000;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const dateOk = (s) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  // Ungültige Monate/Tage (2026-13-01) ergeben Invalid Date; toISOString() würde dann werfen.
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

// Baut aus der Eingabe die zu speichernde Ergänzung; wirft HttpError mit Feldern bei ungültigen Angaben.
// Produktwerte kommen aus der lokalen DB (nicht aus der Anfrage), damit die Menge nur den Faktor bestimmt.
export function buildExtra(db, body) {
  const b = body ?? {};
  const errors = [];
  const add = (field, message) => errors.push({ field, message });
  if (!dateOk(b.date)) add('date', 'Datum im Format JJJJ-MM-TT erwartet');
  if (b.mode !== 'statt' && b.mode !== 'zusaetzlich') add('mode', '„statt" oder „zusaetzlich" erwartet');
  if (b.mode === 'statt' && !ROLES.includes(b.role)) add('role', `Mahlzeit muss eine von ${ROLES.join(', ')} sein`);
  if (!EXTRA_SOURCES.includes(b.source)) add('source', `eine von ${EXTRA_SOURCES.join(', ')} erwartet`);
  if (b.source === 'schnellwahl' && !QUICK_CHOICES.some(c => c.key === b.key)) add('key', 'Unbekannte Schnellwahl');
  if (b.source === 'produkt') {
    if (typeof b.barcode !== 'string' || !/^\d{6,14}$/.test(b.barcode)) add('barcode', '6–14 Ziffern erwartet');
    if (!isNum(b.amount_g) || b.amount_g <= 0 || b.amount_g > MAX_AMOUNT_G) add('amount_g', `Zahl > 0 bis ${MAX_AMOUNT_G} erwartet`);
  }
  if (errors.length) throw new HttpError(400, 'Ungültige Eingabe', errors);

  const base = { date: b.date, mode: b.mode, role: b.mode === 'statt' ? b.role : null, source: b.source };
  if (b.source === 'schnellwahl') {
    const c = QUICK_CHOICES.find(x => x.key === b.key);
    return { ...base, key: c.key, title: c.title, portion: c.portion, barcode: null,
      kcal: c.kcal, carbs: c.carbs, protein: c.protein, fat: c.fat, sugar_free: c.sugar_free, estimated: 1 };
  }
  const p = getProduct(db, b.barcode);
  if (!p) throw new HttpError(404, 'Produkt nicht gefunden');
  const f = b.amount_g / 100;
  return { ...base, key: null, title: p.name, portion: `${b.amount_g} g`, barcode: p.barcode,
    kcal: p.kcal * f, carbs: p.carbs * f, protein: p.protein * f, fat: p.fat * f, sugar_free: (p.sugar ?? 0) * f, estimated: 0 };
}

const SELECT = `SELECT id, date, mode, role, source, title, portion, barcode, kcal, carbs, protein, fat, sugar_free,
  estimated, created_at FROM day_extras`;

const shape = (r) => ({ ...r, estimated: !!r.estimated });

export function insertExtra(db, e, userId = currentUserId(db)) {
  const r = db.prepare(`INSERT INTO day_extras(user_id, date, mode, role, source, title, portion, barcode, kcal, carbs, protein, fat, sugar_free, estimated)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(userId, e.date, e.mode, e.role, e.source, e.title, e.portion, e.barcode,
    e.kcal, e.carbs, e.protein, e.fat, e.sugar_free, e.estimated);
  return shape(db.prepare(`${SELECT} WHERE id=? AND user_id=?`).get(Number(r.lastInsertRowid), userId));
}

export function listExtras(db, date, userId = currentUserId(db)) {
  return db.prepare(`${SELECT} WHERE user_id=? AND date=? ORDER BY id`).all(userId, date).map(shape);
}

export function getExtra(db, id, userId = currentUserId(db)) {
  const r = db.prepare(`${SELECT} WHERE id=? AND user_id=?`).get(id, userId);
  return r ? shape(r) : null;
}

export function deleteExtra(db, id, userId = currentUserId(db)) {
  return db.prepare('DELETE FROM day_extras WHERE id=? AND user_id=?').run(id, userId).changes > 0;
}

// Ein Ergänzungs-Eintrag als Tageselement (ersetzt bei „statt" die geplante Mahlzeit in der Bilanz).
export const extraItem = (e) => ({ extra: true, extra_id: e.id, role: e.role, title: e.title, portion: e.portion,
  kcal: e.kcal, carbs: e.carbs, protein: e.protein, fat: e.fat, sugar_free: e.sugar_free, estimated: e.estimated,
  prep_min: null, image_url: null, image_ai: false, rating: 0, genuss: false, carb_trim: 0, factor: null, fixed: false });

export const extraTotals = (e) => ({ kcal: e.kcal, carbs: e.carbs, protein: e.protein, fat: e.fat, sugar_free: e.sugar_free });
