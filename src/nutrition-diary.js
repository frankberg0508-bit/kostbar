// Ernährungstagebuch (Istansicht). Getrennt vom Blutzucker-Tagebuch in src/tagebuch.js.
// Ein Eintrag speichert einen vollständigen Nährwert-Snapshot. Spätere Katalogänderungen verändern
// gespeicherte Einträge nicht; Mengenänderungen rechnen ausschließlich aus dem Snapshot neu.
// Das produktive Schema und bestehende Daten werden in src/db.js migriert.
import { ROLES, HttpError, imageUrl } from './recipes.js';

export { ROLES };

// Migration 15 legt die Tabelle bereits an: user_id ist ein INTEGER-Verweis auf users(id),
// Rollen sind NOT NULL, preparation kennt zusätzlich 'unbekannt'. Die Modul-API nutzt diesen Vertrag.
export const ROLE_CHOICES = ['fruehstueck', 'mittag', 'abend', 'snack', 'getraenk', 'dessert'];
export const DEFAULT_USER = 1;
export const SOURCE_TYPES = ['ingredient', 'product', 'recipe', 'custom', 'manual'];
export const SEARCH_TYPES = ['ingredient', 'product', 'recipe', 'custom'];
export const ENTRY_STATUSES = ['eaten', 'planned'];
export const UNITS = ['g', 'ml', 'stk', 'portion'];
export const PREPARATIONS = ['unbekannt', 'roh', 'gekocht', 'verzehrfertig'];
export const MAX_AMOUNT = 10000;
export const MAX_GRAMS = 100000;
export const MAX_KCAL = 20000;
export const MAX_MACRO = 5000;
export const MAX_TITLE = 200;
export const MAX_USER = 2147483647;
export const MAX_HISTORY = 20;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const r1 = (x) => Math.round(x * 10 + Number.EPSILON) / 10;
// Projektregel: kcal, KH und Zucker nie abrunden.
const up1 = (x) => Math.max(0, Math.ceil(x * 10 - 1e-9) / 10);
const likeEsc = (s) => s.replace(/[\\%_]/g, '\\$&');
const numOr = (v, fallback = 0) => (isNum(v) ? v : fallback);
const numOrNull = (v) => (isNum(v) ? v : null);
const saltPer100 = (v) => (isNum(v) && v >= 0 && v <= 100 ? v : null);

// Vertrag aus der Aufgabenstellung; photo_ref ergänzt Migration 15 als optionales Feld.
export const CONTRACT_COLUMNS = [
  'id', 'user_id', 'date', 'time', 'role', 'source_type', 'source_id', 'title', 'amount', 'unit', 'grams',
  'preparation', 'nutrition_json', 'kcal', 'carbs', 'protein', 'fat', 'fiber', 'sugar', 'estimated',
  'plan_item_id', 'created_at', 'updated_at', 'status', 'salt',
];
export const NUTRITION_COLUMNS = [
  'id', 'user_id', 'date', 'time', 'role', 'source_type', 'source_id', 'title', 'amount', 'unit', 'grams',
  'preparation', 'nutrition_json', 'kcal', 'carbs', 'protein', 'fat', 'fiber', 'sugar', 'estimated',
  'plan_item_id', 'photo_ref', 'created_at', 'updated_at', 'status', 'salt',
];

export function ensureNutritionSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS nutrition_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL DEFAULT 1,
      date TEXT NOT NULL,
      time TEXT,
      role TEXT NOT NULL CHECK (role IN ('fruehstueck', 'mittag', 'abend', 'snack', 'getraenk', 'dessert')),
      source_type TEXT NOT NULL CHECK (source_type IN ('ingredient', 'product', 'recipe', 'custom', 'manual')),
      source_id TEXT,
      title TEXT NOT NULL,
      amount REAL NOT NULL CHECK (amount > 0),
      unit TEXT NOT NULL,
      grams REAL,
      preparation TEXT NOT NULL DEFAULT 'unbekannt' CHECK (preparation IN ('roh', 'gekocht', 'verzehrfertig', 'unbekannt')),
      nutrition_json TEXT NOT NULL DEFAULT '{}',
      kcal REAL NOT NULL DEFAULT 0 CHECK (kcal >= 0),
      carbs REAL NOT NULL DEFAULT 0 CHECK (carbs >= 0),
      protein REAL NOT NULL DEFAULT 0 CHECK (protein >= 0),
      fat REAL NOT NULL DEFAULT 0 CHECK (fat >= 0),
      fiber REAL,
      sugar REAL,
      estimated INTEGER NOT NULL DEFAULT 0 CHECK (estimated IN (0, 1)),
      plan_item_id INTEGER,
      photo_ref TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      status TEXT NOT NULL DEFAULT 'eaten' CHECK (status IN ('planned', 'eaten')),
      salt REAL CHECK (salt >= 0)
    );
    CREATE INDEX IF NOT EXISTS idx_nutrition_entries_user_date ON nutrition_entries(user_id, date, time);
    CREATE INDEX IF NOT EXISTS idx_nutrition_entries_plan ON nutrition_entries(user_id, plan_item_id);
  `);
  return db;
}

export function validDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

export const validTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

export function normalizeUserId(v) {
  if (v == null) return DEFAULT_USER;
  if (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= MAX_USER) return v;
  if (typeof v === 'string' && /^[1-9]\d*$/.test(v)) { const n = Number(v); if (n <= MAX_USER) return n; }
  return null;
}

const pad = (x) => String(x).padStart(2, '0');
function clock(ctx) {
  const raw = ctx?.now;
  const d = raw instanceof Date ? raw : raw ? new Date(raw) : new Date();
  if (Number.isNaN(d.getTime())) return clock();
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
    stamp: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`,
  };
}

const fail = (errors) => { if (errors.length) throw new HttpError(400, 'Ungültige Eingabe', errors); };

function parseSnapshot(row) {
  try {
    const s = JSON.parse(row?.nutrition_json ?? '{}');
    return s && typeof s === 'object' ? s : {};
  } catch { return {}; }
}

export function entryOut(row) {
  if (!row) return null;
  const snapshot = parseSnapshot(row);
  const salt = row.salt ?? null;
  return {
    id: row.id, user_id: row.user_id, date: row.date, time: row.time, role: row.role, status: row.status ?? 'eaten',
    source_type: row.source_type, source_id: row.source_id, title: row.title,
    amount: row.amount, unit: row.unit, grams: row.grams, preparation: row.preparation,
    nutrition: { kcal: row.kcal, carbs: row.carbs, protein: row.protein, fat: row.fat, fiber: row.fiber, sugar: row.sugar, salt },
    kcal: row.kcal, carbs: row.carbs, protein: row.protein, fat: row.fat, fiber: row.fiber, sugar: row.sugar, salt,
    estimated: !!row.estimated, plan_item_id: row.plan_item_id,
    created_at: row.created_at, updated_at: row.updated_at,
    snapshot, history: Array.isArray(snapshot.history) ? snapshot.history : [],
    ingredients: Array.isArray(snapshot.ingredients) ? snapshot.ingredients : [],
    steps: Array.isArray(snapshot.steps) ? snapshot.steps : [],
    prep_min: Number.isInteger(snapshot.prep_min) ? snapshot.prep_min : null,
    portionen: Number.isInteger(snapshot.portionen) ? snapshot.portionen : null,
    schwierigkeit: typeof snapshot.schwierigkeit === 'string' ? snapshot.schwierigkeit : null,
    foto: typeof snapshot.foto === 'string' && snapshot.foto ? snapshot.foto : null,
    foto_url: typeof snapshot.foto === 'string' && snapshot.foto ? `/medien/${snapshot.foto}` : null,
  };
}

export function skaliereRezeptZutaten(zutaten, portionen, servings) {
  const p = Number(portionen) > 0 ? Number(portionen) : 1;
  const s = Number(servings) > 0 ? Number(servings) : 1;
  const faktor = p / s;
  return zutaten.map(z => ({ ...z, amount: z.amount == null ? z.amount : Math.round(Number(z.amount) * faktor * 100) / 100 }));
}

// Rezepteinträge ohne eigene Zutaten bekommen die Zutaten aus dem Katalog nachgereicht.
// Ohne angehängten Katalog bleibt der Eintrag unverändert.
function zutatenErgaenzen(db, entries) {
  for (const eintrag of entries) {
    const typ = eintrag.source_type;
    if ((typ !== 'recipe' && typ !== 'product') || eintrag.source_id == null) continue;
    try {
      if (typ === 'recipe') {
        const id = Number(eintrag.source_id);
        const zutatenFest = eintrag.snapshot?.zutaten_manuell === true;
        const schritteFest = eintrag.snapshot?.schritte_manuell === true;
        if (!zutatenFest && !eintrag.ingredients?.length) {
          const rezept = db.prepare('SELECT servings FROM katalog.recipes WHERE id=?').get(id);
          const servings = Number(rezept?.servings) > 0 ? Number(rezept.servings) : 1;
          const zutaten = skaliereRezeptZutaten(
            db.prepare('SELECT name, amount, unit FROM katalog.recipe_ingredients WHERE recipe_id=? ORDER BY pos, id').all(id),
            eintrag.amount, servings);
          if (zutaten.length) eintrag.ingredients = zutaten;
        }
        if (!schritteFest && !eintrag.steps?.length) {
          const schritte = db.prepare('SELECT text FROM katalog.recipe_steps WHERE recipe_id=? ORDER BY pos, id').all(id)
            .map(z => String(z.text ?? '').trim()).filter(Boolean);
          if (schritte.length) eintrag.steps = schritte;
        }
        if (!eintrag.image_url) {
          const bild = db.prepare('SELECT image FROM katalog.recipes WHERE id=?').get(id);
          const url = imageUrl(bild?.image);
          if (url) eintrag.image_url = url;
        }
      } else if (!eintrag.image_url) {
        const row = db.prepare('SELECT image, image_url_remote FROM katalog.products WHERE barcode=?').get(String(eintrag.source_id));
        const url = imageUrl(row?.image) ?? row?.image_url_remote ?? null;
        if (url) eintrag.image_url = url;
      }
    } catch { /* kein Katalog angehängt */ }
  }
  return entries;
}

function validateFields(v, add) {
  if (!Number.isInteger(v.user_id) || v.user_id < 1) add('user_id', 'positive Nutzer-ID erwartet');
  if (!validDate(v.date)) add('date', 'Datum im Format JJJJ-MM-TT erwartet');
  if (!ENTRY_STATUSES.includes(v.status)) add('status', 'eaten oder planned erwartet');
  if (!validTime(v.time)) add('time', 'Uhrzeit im Format HH:MM erwartet');
  if (!ROLE_CHOICES.includes(v.role)) add('role', `Rolle muss eine von ${ROLE_CHOICES.join(', ')} sein`);
  if (!SOURCE_TYPES.includes(v.source_type)) add('source_type', `eine von ${SOURCE_TYPES.join(', ')} erwartet`);
  if (v.source_type !== 'manual' && (typeof v.source_id !== 'string' || !v.source_id.trim() || v.source_id.length > 100))
    add('source_id', 'stabile Quelle (1 … 100 Zeichen) erwartet');
  if (v.title != null && (typeof v.title !== 'string' || !v.title.trim() || v.title.length > MAX_TITLE)) add('title', `Titel: Text 1 … ${MAX_TITLE} Zeichen`);
  if (!isNum(v.amount) || v.amount <= 0 || v.amount > MAX_AMOUNT) add('amount', `Zahl > 0 bis ${MAX_AMOUNT} erwartet`);
  if (!UNITS.includes(v.unit)) add('unit', `eine von ${UNITS.join(', ')} erwartet`);
  if (v.source_type === 'recipe' && v.unit !== 'portion') add('unit', 'Rezepte werden in Portionen erfasst');
  if (v.unit === 'portion' && v.source_type === 'ingredient') add('unit', 'Zutaten werden in g, ml oder Stück erfasst');
  if (v.unit === 'portion' && v.source_type === 'product') add('unit', 'Produkte werden in g, ml oder Stück erfasst');
  if (v.grams != null && (!isNum(v.grams) || v.grams <= 0 || v.grams > MAX_GRAMS)) add('grams', `Gramm: Zahl > 0 bis ${MAX_GRAMS} oder leer`);
  if (!PREPARATIONS.includes(v.preparation)) add('preparation', `eine von ${PREPARATIONS.filter(Boolean).join(', ')} oder leer erwartet`);
  if (typeof v.estimated !== 'boolean') add('estimated', 'true/false erwartet');
  if (v.plan_item_id != null && (!Number.isInteger(v.plan_item_id) || v.plan_item_id < 1)) add('plan_item_id', 'positive ganze Zahl oder leer erwartet');
}

function cleanNutrition(n, add, field = 'nutrition') {
  if (!n || typeof n !== 'object' || Array.isArray(n)) { add(field, 'Objekt mit Nährwerten erwartet'); return null; }
  const out = {};
  for (const k of ['kcal', 'carbs', 'protein', 'fat']) {
    if (!isNum(n[k]) || n[k] < 0 || n[k] > MAX_MACRO) add(`${field}.${k}`, `Zahl 0 … ${MAX_MACRO} erwartet`);
    else out[k] = n[k];
  }
  if (out.kcal != null && out.kcal > MAX_KCAL) add(`${field}.kcal`, `höchstens ${MAX_KCAL} kcal je Eintrag`);
  for (const k of ['fiber', 'sugar', 'salt']) {
    if (n[k] == null) out[k] = null;
    else if (!isNum(n[k]) || n[k] < 0 || n[k] > MAX_MACRO) add(`${field}.${k}`, `Zahl 0 … ${MAX_MACRO} oder leer erwartet`);
    else out[k] = n[k];
  }
  return out;
}

// Katalogtreffer in die einheitliche Form bringen. Der Snapshot wird aus diesen Werten gebaut.
function catalogFood(db, sourceType, sourceId, userId) {
  if (sourceType === 'custom') {
    const row = db.prepare('SELECT * FROM custom_foods WHERE id=? AND user_id=?').get(sourceId, userId);
    return row ? customFood(row) : null;
  }
  if (sourceType === 'ingredient') {
    const row = db.prepare(`SELECT key, name, department, kcal, carbs, sugar, protein, fat, fiber, piece_weight_g, image, source, as_of
      FROM ingredients WHERE key = ?`).get(sourceId);
    if (!row) return null;
    return {
      title: row.name, basis: '100g',
      per: { kcal: numOr(row.kcal), carbs: numOr(row.carbs), protein: numOr(row.protein), fat: numOr(row.fat), fiber: numOrNull(row.fiber), sugar: numOrNull(row.sugar) },
      piece_grams: isNum(row.piece_weight_g) && row.piece_weight_g > 0 ? row.piece_weight_g : null,
      estimated: false,
      source_info: { catalog: 'ingredients', key: row.key, department: row.department || null, source: row.source ?? null, as_of: row.as_of ?? null, license: null },
      image_url: imageUrl(row.image),
    };
  }
  if (sourceType === 'product') {
    const row = db.prepare(`SELECT barcode, name, brand, store, pack_amount, pack_unit, kcal, carbs, sugar, protein, fat, fiber, salt,
      image, image_url_remote, license, source, as_of FROM products WHERE barcode = ?`).get(sourceId);
    if (!row) return null;
    return {
      title: row.name, basis: '100g',
      per: { kcal: numOr(row.kcal), carbs: numOr(row.carbs), protein: numOr(row.protein), fat: numOr(row.fat), fiber: numOrNull(row.fiber), sugar: numOrNull(row.sugar), salt: saltPer100(row.salt) },
      piece_grams: null,
      estimated: false,
      source_info: { catalog: 'products', barcode: row.barcode, brand: row.brand || null, store: row.store ?? null, source: row.source ?? null, as_of: row.as_of ?? null, license: row.license ?? null },
      image_url: imageUrl(row.image) ?? row.image_url_remote ?? null,
    };
  }
  if (sourceType === 'recipe') {
    const row = db.prepare(`SELECT id, slug, title, category, role, servings, kcal, carbs, protein, fat, nutrition_source,
      image, source_name, source_url, text_license, text_authors, adapted FROM recipes WHERE id = ?`).get(sourceId);
    if (!row) return null;
    return {
      title: row.title, basis: 'portion',
      per: { kcal: numOr(row.kcal), carbs: numOr(row.carbs), protein: numOr(row.protein), fat: numOr(row.fat), fiber: null, sugar: null },
      piece_grams: null,
      estimated: row.nutrition_source === 'schaetzung',
      source_info: { catalog: 'recipes', id: row.id, slug: row.slug ?? null, category: row.category || null, source: row.source_name ?? null,
        source_url: row.source_url ?? null, license: row.text_license ?? null, authors: row.text_authors ?? null, adapted: !!row.adapted },
      image_url: imageUrl(row.image),
      servings: row.servings,
    };
  }
  return null;
}

function deriveGrams(unit, amount, explicit, pieceGrams) {
  if (explicit != null) return explicit;
  if (unit === 'g' || unit === 'ml') return amount;
  if (unit === 'stk') return pieceGrams ? amount * pieceGrams : null;
  return null;
}

function totalsFrom(basis, per, amount, grams, baseGrams, baseAmount) {
  let factor = 1;
  if (basis === '100g') factor = grams / 100;
  else if (basis === 'portion') factor = amount;
  else if (basis === 'entry') {
    if (grams != null && baseGrams != null && baseGrams > 0) factor = grams / baseGrams;
    else if (baseAmount > 0) factor = amount / baseAmount;
  }
  return {
    kcal: up1(numOr(per.kcal) * factor), carbs: up1(numOr(per.carbs) * factor),
    protein: r1(numOr(per.protein) * factor), fat: r1(numOr(per.fat) * factor),
    fiber: per.fiber == null ? null : r1(per.fiber * factor),
    sugar: per.sugar == null ? null : up1(per.sugar * factor),
    salt: per.salt == null ? null : per.salt * factor,
  };
}

export function getEntry(db, id, opts = {}) {
  const row = db.prepare('SELECT * FROM nutrition_entries WHERE id = ?').get(id);
  if (!row || (opts.user_id != null && Number(row.user_id) !== Number(opts.user_id))) return null;
  return entryOut(row);
}

export function addEntry(db, body, ctx = {}) {
  ensureNutritionSchema(db);
  const b = body ?? {};
  const now = clock(ctx);
  // Nur interne Aufrufer dürfen einen bereits berechneten, geplanten Portions-Snapshot übergeben.
  // Der Wert kommt aus dem Serverkontext und wird nie aus dem HTTP-Body übernommen.
  const catalogSnapshot = ctx?.trustedCatalogSnapshot ?? null;
  const errors = [];
  const add = (field, message) => errors.push({ field, message });

  // Ohne Quellenangabe, aber mit Nährwerten: manueller Eintrag.
  const sourceType = b.source_type ?? (b.nutrition ? 'manual' : undefined);
  if (!SOURCE_TYPES.includes(sourceType)) add('source_type', `eine von ${SOURCE_TYPES.join(', ')} erwartet`);
  if (sourceType === 'manual' && b.source_id != null) add('source_id', 'manuelle Einträge haben keine Katalogquelle');
  if (sourceType === 'manual' && !b.nutrition) add('nutrition', 'Nährwerte für den manuellen Eintrag fehlen');
  if (sourceType !== 'manual' && b.nutrition != null) add('nutrition', 'Nährwerte stammen aus dem Katalog-Snapshot');

  const fields = {
    user_id: normalizeUserId(b.user_id),
    date: b.date ?? now.date,
    status: b.status === undefined ? 'eaten' : b.status,
    time: b.time ?? now.time,
    role: b.role ?? 'snack',
    source_type: sourceType,
    source_id: sourceType === 'manual' ? null : b.source_id,
    title: b.title,
    amount: b.amount,
    unit: b.unit,
    grams: b.grams ?? null,
    preparation: b.preparation ?? 'unbekannt',
    estimated: b.estimated == null ? (sourceType === 'manual') : b.estimated,
    plan_item_id: b.plan_item_id ?? null,
  };
  validateFields(fields, add);

  fail(errors);
  let food = null, nutrition = null, missingSource = false;
  if (sourceType && sourceType !== 'manual') {
    food = catalogFood(db, sourceType, fields.source_id, fields.user_id);
    if (!food) missingSource = true;
    else {
      if (b.title == null) fields.title = food.title;
      if (b.estimated == null) fields.estimated = food.estimated;
    }
  }
  if (sourceType === 'manual') nutrition = cleanNutrition(b.nutrition, add);
  else if (catalogSnapshot != null) nutrition = cleanNutrition(catalogSnapshot, add, 'catalogSnapshot');
  // Zutaten sind Beiwerk: Sie werden angezeigt, fließen aber nicht in die Nährwerte ein.
  const ingredients = (Array.isArray(b.ingredients) ? b.ingredients : []).slice(0, 30)
    .map((z) => ({
      name: String(z?.name ?? '').trim().slice(0, 120),
      amount: isNum(z?.amount) ? z.amount : isNum(z?.menge) ? z.menge : null,
      unit: String(z?.unit ?? z?.einheit ?? '').trim().slice(0, 20) || null,
    }))
    .filter((z) => z.name);
  if (errors.length) fail(errors);
  if (missingSource) throw new HttpError(404, 'Lebensmittel nicht gefunden', [{ field: 'source_id', message: 'Quelle nicht gefunden' }]);

  const basis = catalogSnapshot != null ? 'portion' : (food ? food.basis : 'entry');
  const per = catalogSnapshot ?? (food ? food.per : nutrition);
  if (food?.portion) {
    if (fields.unit !== food.portion.unit) add('unit', 'Einheit des eigenen Lebensmittels erwartet');
    if (fields.grams == null && food.portion.grams != null)
      fields.grams = food.portion.grams * fields.amount / food.portion.amount;
  } else {
    fields.grams = deriveGrams(fields.unit, fields.amount, fields.grams, food?.piece_grams);
  }
  if (fields.grams > MAX_GRAMS) add('grams', `höchstens ${MAX_GRAMS} Gramm erwartet`);
  if (basis === '100g' && fields.grams == null) add('grams', 'Gramm fehlt und ist aus der Einheit nicht ableitbar');
  if (basis === 'portion' && fields.unit !== 'portion') add('unit', 'Rezepte werden in Portionen erfasst');
  if (typeof fields.title !== 'string' || !fields.title.trim() || fields.title.length > MAX_TITLE) add('title', `Titel: Text 1 … ${MAX_TITLE} Zeichen`);
  if (errors.length) fail(errors);

  const baseAmount = food?.portion?.amount ?? fields.amount;
  const baseGrams = basis === 'entry' ? (food?.portion ? null : fields.grams) : null;
  const totals = totalsFrom(basis, per, fields.amount, fields.grams, baseGrams, baseAmount);
  const snapshot = {
    version: 1, basis, per, amount: fields.amount, unit: fields.unit, grams: fields.grams,
    base_grams: baseGrams, base_amount: baseAmount,
    captured_at: now.stamp, title: fields.title.trim(),
    source: food ? food.source_info : { catalog: null, source: 'manual' }, history: [],
    ...(ingredients.length ? { ingredients } : {}),
    ...(Array.isArray(b.steps) && b.steps.length
      ? { steps: b.steps.map((x) => String(x ?? '').trim().slice(0, 700)).filter(Boolean).slice(0, 12) } : {}),
    ...(isNum(b.prep_min) && b.prep_min >= 0 ? { prep_min: Math.round(b.prep_min) } : {}),
    ...(isNum(b.portionen) && b.portionen > 0 ? { portionen: Math.round(b.portionen) } : {}),
    ...(typeof b.schwierigkeit === 'string' && b.schwierigkeit ? { schwierigkeit: b.schwierigkeit.slice(0, 20) } : {}),
    ...(b.ki === true ? { ki: true } : {}),
  };

  const info = db.prepare(`INSERT INTO nutrition_entries(user_id, date, time, role, source_type, source_id, title, amount, unit, grams,
      preparation, nutrition_json, kcal, carbs, protein, fat, fiber, sugar, estimated, plan_item_id, status, created_at, updated_at, salt)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    fields.user_id, fields.date, fields.time, fields.role, fields.source_type, fields.source_id, fields.title.trim(),
    fields.amount, fields.unit, fields.grams, fields.preparation, JSON.stringify(snapshot),
    totals.kcal, totals.carbs, totals.protein, totals.fat, totals.fiber, totals.sugar,
    fields.estimated ? 1 : 0, fields.plan_item_id, fields.status, now.stamp, now.stamp, totals.salt,
  );
  return getEntry(db, Number(info.lastInsertRowid));
}

export function updateEntry(db, id, patch, ctx = {}) {
  ensureNutritionSchema(db);
  const p = patch ?? {};
  const row = db.prepare('SELECT * FROM nutrition_entries WHERE id = ?').get(id);
  if (!row || (ctx.user_id != null && Number(row.user_id) !== Number(ctx.user_id))) throw new HttpError(404, 'Eintrag nicht gefunden');
  const errors = [];
  const add = (field, message) => errors.push({ field, message });

  if (p.user_id != null && normalizeUserId(p.user_id) !== row.user_id) add('user_id', 'Nutzerkennung ist unveränderlich');
  if (p.source_type != null && p.source_type !== row.source_type) add('source_type', 'Quelle ist unveränderlich');
  if (p.source_id != null && p.source_id !== row.source_id) add('source_id', 'Quelle ist unveränderlich');
  if (p.nutrition != null && row.source_type !== 'manual') add('nutrition', 'Nährwerte von Katalogquellen sind unveränderlich');

  const fields = {
    user_id: row.user_id,
    date: p.date ?? row.date,
    status: p.status === undefined ? row.status : p.status,
    time: p.time ?? row.time,
    role: p.role === undefined ? row.role : p.role,
    source_type: row.source_type,
    source_id: row.source_id,
    title: p.title ?? row.title,
    amount: p.amount ?? row.amount,
    unit: p.unit ?? row.unit,
    grams: p.grams === undefined ? row.grams : p.grams,
    preparation: p.preparation ?? row.preparation,
    estimated: p.estimated === undefined ? !!row.estimated : p.estimated,
    plan_item_id: p.plan_item_id === undefined ? row.plan_item_id : p.plan_item_id,
  };
  validateFields(fields, add);
  if (row.source_type === 'custom' && fields.unit !== row.unit) add('unit', 'Einheit des eigenen Lebensmittels erwartet');

  const snapshot = parseSnapshot(row);
  const basis = snapshot.basis ?? ((row.source_type === 'manual') ? 'entry' : '100g');
  let per = snapshot.per ?? { kcal: row.kcal, carbs: row.carbs, protein: row.protein, fat: row.fat, fiber: row.fiber, sugar: row.sugar };
  // Mengenwechsel ohne explizite Grammangabe: bei Stück aus altem Verhältnis ableiten, sonst neu rechnen.
  if (p.grams === undefined && p.amount !== undefined && p.amount !== row.amount) {
    if (row.source_type === 'custom' && row.grams != null)
      fields.grams = row.grams * fields.amount / row.amount;
    else if (row.source_type === 'product' && fields.unit === 'ml' && row.unit === 'ml' && row.grams != null)
      fields.grams = row.grams * fields.amount / row.amount;
    else if (fields.unit === 'g' || fields.unit === 'ml') fields.grams = fields.amount;
    else if (row.grams != null && row.amount > 0) fields.grams = row.grams * fields.amount / row.amount;
  }
  if (p.unit != null && p.unit !== row.unit && p.grams === undefined) {
    if (fields.unit === 'g' || fields.unit === 'ml') fields.grams = fields.amount;
  }
  if (fields.grams > MAX_GRAMS) add('grams', `höchstens ${MAX_GRAMS} Gramm erwartet`);
  if (basis === '100g' && fields.grams == null) add('grams', 'Gramm fehlt');
  if (p.nutrition != null) {
    const cleaned = cleanNutrition(p.nutrition, add);
    if (cleaned) {
      per = cleaned;
      snapshot.base_grams = fields.grams;
      snapshot.base_amount = fields.amount;
    }
  }
  // Ballaststoffe, Zucker und Salz dürfen auch bei Katalogeinträgen nachgetragen werden —
  // sie fehlen dort oft. Die übrigen Nährwerte bleiben unverändert.
  if (p.zusatz != null && typeof p.zusatz === 'object' && !Array.isArray(p.zusatz)) {
    for (const k of ['fiber', 'sugar', 'salt']) {
      if (!Object.hasOwn(p.zusatz, k)) continue;
      const wert = p.zusatz[k];
      if (wert == null || wert === '') { per = { ...per, [k]: null }; continue; }
      if (!isNum(wert) || wert < 0 || wert > MAX_MACRO) { add(`zusatz.${k}`, `Zahl 0 … ${MAX_MACRO} oder leer erwartet`); continue; }
      per = { ...per, [k]: wert };
    }
  }
  // Zutaten und Zubereitung hängen am Eintrag, nicht am Katalogrezept: Der Nutzer darf
  // beides direkt nachtragen oder korrigieren, das Rezept bleibt unverändert.
  if (p.ingredients != null) {
    if (!Array.isArray(p.ingredients)) add('ingredients', 'Liste erwartet');
    else if (p.ingredients.length > 40) add('ingredients', 'höchstens 40 Zutaten erwartet');
    else {
      const liste = [];
      for (const [i, z] of p.ingredients.entries()) {
        if (!z || typeof z !== 'object') { add(`ingredients.${i}`, 'Objekt erwartet'); continue; }
        const name = String(z.name ?? '').trim().slice(0, 120);
        if (!name) { add(`ingredients.${i}.name`, 'Name fehlt'); continue; }
        const menge = z.amount == null || z.amount === '' ? null : Number(z.amount);
        if (menge != null && (!Number.isFinite(menge) || menge < 0 || menge > 100000)) {
          add(`ingredients.${i}.amount`, 'Zahl oder leer erwartet'); continue;
        }
        liste.push({ name, amount: menge, unit: z.unit == null || z.unit === '' ? null : String(z.unit).slice(0, 20) });
      }
      snapshot.ingredients = liste;
      snapshot.zutaten_manuell = true;
    }
  }
  if (p.steps != null) {
    if (!Array.isArray(p.steps)) add('steps', 'Liste erwartet');
    else {
      snapshot.steps = p.steps.map((t) => String(t ?? '').trim().slice(0, 700)).filter(Boolean).slice(0, 30);
      snapshot.schritte_manuell = true;
    }
  }
  if (errors.length) fail(errors);

  const now = clock(ctx);
  const baseGrams = Object.hasOwn(snapshot, 'base_grams') ? snapshot.base_grams : row.grams;
  const totals = totalsFrom(basis, per, fields.amount, fields.grams, baseGrams, snapshot.base_amount ?? row.amount);
  const coreChanged = totals.kcal !== row.kcal || totals.carbs !== row.carbs || totals.protein !== row.protein
    || totals.fat !== row.fat || totals.salt !== row.salt || fields.amount !== row.amount || fields.grams !== row.grams;
  const history = Array.isArray(snapshot.history) ? [...snapshot.history] : [];
  if (coreChanged) {
    history.push({ at: row.updated_at, amount: row.amount, unit: row.unit, grams: row.grams,
      totals: { kcal: row.kcal, carbs: row.carbs, protein: row.protein, fat: row.fat, fiber: row.fiber, sugar: row.sugar, salt: row.salt ?? null } });
    while (history.length > MAX_HISTORY) history.shift();
  }
  const nextSnapshot = {
    ...snapshot, version: 1, basis, per, amount: fields.amount, unit: fields.unit, grams: fields.grams,
    base_grams: basis === 'entry' ? baseGrams : null,
    base_amount: snapshot.base_amount ?? fields.amount, title: fields.title.trim(), history,
  };

  db.prepare(`UPDATE nutrition_entries SET date=?, time=?, role=?, title=?, amount=?, unit=?, grams=?, preparation=?,
      nutrition_json=?, kcal=?, carbs=?, protein=?, fat=?, fiber=?, sugar=?, estimated=?, plan_item_id=?, status=?, updated_at=?, salt=? WHERE id=?`)
    .run(fields.date, fields.time, fields.role, fields.title.trim(), fields.amount, fields.unit, fields.grams,
      fields.preparation, JSON.stringify(nextSnapshot), totals.kcal, totals.carbs, totals.protein, totals.fat,
      totals.fiber, totals.sugar, fields.estimated ? 1 : 0, fields.plan_item_id, fields.status, now.stamp, totals.salt, id);
  return getEntry(db, id);
}

// Eigenes Foto am Eintrag ablegen: Dateiname im Snapshot, ausgeliefert über /medien/.
export function setEntryFoto(db, id, dateiname, opts = {}) {
  ensureNutritionSchema(db);
  const row = db.prepare('SELECT * FROM nutrition_entries WHERE id = ?').get(id);
  if (!row || (opts.user_id != null && Number(row.user_id) !== Number(opts.user_id))) throw new HttpError(404, 'Eintrag nicht gefunden');
  const snapshot = parseSnapshot(row);
  const next = { ...snapshot, foto: dateiname || null };
  db.prepare('UPDATE nutrition_entries SET nutrition_json=?, updated_at=? WHERE id=?')
    .run(JSON.stringify(next), clock(opts).stamp, id);
  return getEntry(db, id);
}

export function deleteEntry(db, id, opts = {}) {
  ensureNutritionSchema(db);
  const row = db.prepare('SELECT id, user_id FROM nutrition_entries WHERE id = ?').get(id);
  if (!row || (opts.user_id != null && Number(row.user_id) !== Number(opts.user_id))) throw new HttpError(404, 'Eintrag nicht gefunden');
  db.prepare('DELETE FROM nutrition_entries WHERE id = ?').run(id);
  return { ok: true };
}

export function listEntries(db, query = {}) {
  ensureNutritionSchema(db);
  const q = typeof query === 'string' ? { date: query } : (query ?? {});
  const errors = [];
  const add = (field, message) => errors.push({ field, message });
  const userId = normalizeUserId(q.user_id);
  if (!Number.isInteger(userId) || userId < 1) add('user_id', 'positive Nutzer-ID erwartet');
  for (const f of ['date', 'from', 'to']) if (q[f] != null && !validDate(q[f])) add(f, 'Datum im Format JJJJ-MM-TT erwartet');
  if (q.from && q.to && q.from > q.to) add('from', 'Zeitraum beginnt nach seinem Ende');
  if (q.role != null && !ROLE_CHOICES.includes(q.role)) add('role', `Rolle muss eine von ${ROLE_CHOICES.join(', ')} sein`);
  const limit = q.limit == null ? 500 : q.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > 2000) add('limit', 'ganze Zahl 1 … 2000 erwartet');
  fail(errors);

  const where = ['user_id = ?'];
  const args = [userId];
  if (q.date) { where.push('date = ?'); args.push(q.date); }
  if (q.from) { where.push('date >= ?'); args.push(q.from); }
  if (q.to) { where.push('date <= ?'); args.push(q.to); }
  if (q.role) { where.push('role = ?'); args.push(q.role); }
  const entries = db.prepare(`SELECT * FROM nutrition_entries WHERE ${where.join(' AND ')} ORDER BY date, time, id LIMIT ?`)
    .all(...args, limit).map(entryOut);
  return zutatenErgaenzen(db, entries);
}

const zeroTotals = () => ({ kcal: 0, carbs: 0, protein: 0, fat: 0, fiber: 0, sugar: 0 });
const addTotals = (sum, row) => {
  for (const k of ['kcal', 'carbs', 'protein', 'fat', 'fiber', 'sugar']) sum[k] += numOr(row[k]);
  return sum;
};
const roundTotals = (t) => ({
  kcal: r1(t.kcal), carbs: r1(t.carbs), protein: r1(t.protein), fat: r1(t.fat), fiber: r1(t.fiber), sugar: r1(t.sugar),
});

// salt_incomplete gilt genau dann, wenn ein gegessener Eintrag keinen Salz-Snapshotwert hat.
// Geplante Einträge zählen weder für das Flag noch für die Ist-Summe.
export function dayTotals(db, dateOrQuery, ctx = {}) {
  const q = typeof dateOrQuery === 'string' ? { date: dateOrQuery } : (dateOrQuery ?? {});
  const date = q.date ?? clock(ctx).date;
  const userId = normalizeUserId(q.user_id);
  const entries = [], plannedEntries = [];
  const totals = zeroTotals(), plannedTotals = zeroTotals();
  const byRole = Object.fromEntries(ROLE_CHOICES.map(r => [r, zeroTotals()]));
  ensureNutritionSchema(db);
  const errors = [];
  if (!validDate(date)) errors.push({ field: 'date', message: 'Datum im Format JJJJ-MM-TT erwartet' });
  if (userId == null) errors.push({ field: 'user_id', message: 'positive Nutzer-ID erwartet' });
  fail(errors);
  const rows = db.prepare('SELECT * FROM nutrition_entries WHERE user_id=? AND date=? ORDER BY time, id').iterate(userId, date);
  let salt = null;
  let saltIncomplete = false;
  for (const row of rows) {
    const e = entryOut(row);
    if (e.status === 'planned') {
      plannedEntries.push(e);
      addTotals(plannedTotals, e);
      continue;
    }
    entries.push(e);
    addTotals(totals, e);
    if (e.salt == null) saltIncomplete = true;
    else salt = (salt ?? 0) + e.salt;
    if (byRole[e.role]) addTotals(byRole[e.role], e);
  }
  zutatenErgaenzen(db, entries);
  return {
    date, user_id: userId, entry_count: entries.length,
    // Gramm aus den bekannten Ist-Einträgen. Ein leerer Tag ergibt 0, nur unbekannte Einträge ergeben null.
    totals: { ...roundTotals(totals), salt: salt == null ? (saltIncomplete ? null : 0) : Number(salt.toFixed(6)) },
    salt_incomplete: saltIncomplete,
    by_role: Object.fromEntries(Object.entries(byRole).map(([k, v]) => [k, roundTotals(v)])),
    entries, planned_entries: plannedEntries, planned_totals: roundTotals(plannedTotals),
  };
}

// ---------- gemeinsame Lebensmittelsuche (Zutaten, Produkte, Rezepte) ----------
function hit(type, sourceId, title, subtitle, nutrition, portions, estimated, sourceInfo, image, extra = {}) {
  return {
    type, source: sourceInfo.catalog, source_id: String(sourceId), title,
    subtitle: subtitle || null, image_url: image ?? null,
    nutrition: { ...nutrition, estimated }, estimated,
    portions, source_info: sourceInfo, license: sourceInfo.license ?? null,
    ...extra,
  };
}

function customFood(row) {
  const { kcal, carbs, protein, fat, fiber, sugar, salt } = row;
  const portion = {
    key: 'serving', label: `${row.serving_amount} ${row.serving_unit}`,
    amount: row.serving_amount, unit: row.serving_unit,
    grams: deriveGrams(row.serving_unit, row.serving_amount, row.serving_grams),
  };
  return {
    title: row.name, basis: 'entry', per: { kcal, carbs, protein, fat, fiber, sugar, salt }, portion,
    estimated: false, source_info: { catalog: 'custom_foods', id: row.id, brand: row.brand || null },
  };
}

function customHit(row) {
  const food = customFood(row);
  return hit('custom', row.id, row.name, row.brand, { ...food.per, basis: food.basis },
    [food.portion], food.estimated, food.source_info);
}

export function createCustomFood(db, body, ctx = {}) {
  const b = body ?? {};
  const errors = [];
  const add = (field, message) => errors.push({ field, message });
  const nutrition = cleanNutrition(b.nutrition, add);
  const brand = b.brand ?? '';
  const amount = b.serving_amount ?? 100;
  const unit = b.serving_unit ?? 'g';
  const grams = b.serving_grams ?? null;
  if (typeof b.name !== 'string' || !b.name.trim() || b.name.length > MAX_TITLE) add('name', `Name: Text 1 … ${MAX_TITLE} Zeichen`);
  if (typeof brand !== 'string' || brand.length > MAX_TITLE) add('brand', `Text bis ${MAX_TITLE} Zeichen erwartet`);
  if (!isNum(amount) || amount <= 0 || amount > MAX_AMOUNT) add('serving_amount', `Zahl > 0 bis ${MAX_AMOUNT} erwartet`);
  if (!UNITS.includes(unit)) add('serving_unit', `eine von ${UNITS.join(', ')} erwartet`);
  if (grams != null && (!isNum(grams) || grams <= 0 || grams > MAX_GRAMS)) add('serving_grams', `Zahl > 0 bis ${MAX_GRAMS} erwartet`);
  fail(errors);
  const { kcal, carbs, protein, fat, fiber, sugar, salt } = nutrition;
  const row = db.prepare(`INSERT INTO custom_foods(user_id, name, brand, kcal, carbs, protein, fat, fiber, sugar, salt,
    serving_amount, serving_unit, serving_grams) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING *`)
    .get(ctx.userId ?? DEFAULT_USER, b.name.trim(), brand.trim(), kcal, carbs, protein, fat, fiber, sugar, salt, amount, unit, grams);
  return customHit(row);
}

export function searchFoods(db, query = {}, ctx = {}) {
  ensureNutritionSchema(db);
  const q = query ?? {};
  const errors = [];
  const add = (field, message) => errors.push({ field, message });
  const text = q.q == null ? '' : q.q;
  if (typeof text !== 'string' || text.length > 100) add('q', 'Suchtext bis 100 Zeichen erwartet');
  const type = q.type ?? null;
  if (type != null && !SEARCH_TYPES.includes(type)) add('type', `eine von ${SEARCH_TYPES.join(', ')} oder leer erwartet`);
  let limit = q.limit == null ? 20 : q.limit;
  if (!Number.isInteger(limit) || limit < 1) add('limit', 'positive ganze Zahl erwartet');
  limit = Math.min(limit, 50);
  fail(errors);

  const needle = text.trim().toLowerCase();
  const pattern = `%${likeEsc(needle)}%`;
  const out = [];
  const limitFor = (t) => (type == null || type === t ? limit : 0);

  if (limitFor('ingredient') > 0) {
    const rows = db.prepare(`SELECT key, name, department, kcal, carbs, sugar, protein, fat, fiber, piece_weight_g, image, source, as_of
      FROM ingredients WHERE ? = '' OR lower(name) LIKE ? ESCAPE '\\' ORDER BY name COLLATE NOCASE LIMIT ?`)
      .all(needle, pattern, limitFor('ingredient'));
    for (const r of rows) {
      const portions = [{ key: '100g', label: '100 g', amount: 100, unit: 'g', grams: 100 }];
      if (isNum(r.piece_weight_g) && r.piece_weight_g > 0)
        portions.push({ key: 'piece', label: '1 Stück', amount: 1, unit: 'stk', grams: r.piece_weight_g });
      out.push(hit('ingredient', r.key, r.name, r.department, {
        basis: '100g', kcal: numOr(r.kcal), carbs: numOr(r.carbs), protein: numOr(r.protein), fat: numOr(r.fat),
        fiber: numOrNull(r.fiber), sugar: numOrNull(r.sugar),
      }, portions, false, { catalog: 'ingredients', key: r.key, department: r.department || null, source: r.source ?? null, as_of: r.as_of ?? null, license: null },
      imageUrl(r.image), { piece_weight_g: numOrNull(r.piece_weight_g) }));
    }
  }

  if (limitFor('product') > 0) {
    const rows = db.prepare(`SELECT barcode, name, brand, store, pack_amount, pack_unit, kcal, carbs, sugar, protein, fat, fiber, salt,
        image, image_url_remote, license, source, as_of FROM products
      WHERE ? = '' OR lower(name) LIKE ? ESCAPE '\\' OR lower(brand) LIKE ? ESCAPE '\\'
      ORDER BY name COLLATE NOCASE LIMIT ?`).all(needle, pattern, pattern, limitFor('product'));
    for (const r of rows) {
      const portions = [{ key: '100g', label: r.pack_unit === 'ml' ? '100 ml' : '100 g', amount: 100, unit: r.pack_unit === 'ml' ? 'ml' : 'g', grams: 100 }];
      if (isNum(r.pack_amount) && r.pack_amount > 0 && (r.pack_unit === 'g' || r.pack_unit === 'ml'))
        portions.push({ key: 'pack', label: `${r.pack_amount} ${r.pack_unit}`, amount: r.pack_amount, unit: r.pack_unit, grams: r.pack_amount });
      out.push(hit('product', r.barcode, r.name, r.brand || r.store, {
        basis: '100g', kcal: numOr(r.kcal), carbs: numOr(r.carbs), protein: numOr(r.protein), fat: numOr(r.fat),
        fiber: numOrNull(r.fiber), sugar: numOrNull(r.sugar), salt: saltPer100(r.salt),
      }, portions, false, { catalog: 'products', barcode: r.barcode, brand: r.brand || null, store: r.store ?? null, source: r.source ?? null, as_of: r.as_of ?? null, license: r.license ?? null },
      imageUrl(r.image) ?? r.image_url_remote ?? null, { pack: r.pack_amount == null ? null : { amount: r.pack_amount, unit: r.pack_unit } }));
    }
  }

  if (limitFor('recipe') > 0) {
    const rows = db.prepare(`SELECT id, slug, title, category, role, servings, kcal, carbs, protein, fat, nutrition_source,
        image, source_name, source_url, text_license, text_authors, adapted FROM recipes
      WHERE ? = '' OR lower(title) LIKE ? ESCAPE '\\' ORDER BY title COLLATE NOCASE LIMIT ?`)
      .all(needle, pattern, limitFor('recipe'));
    for (const r of rows) {
      out.push(hit('recipe', r.id, r.title, r.category, {
        basis: 'portion', kcal: numOr(r.kcal), carbs: numOr(r.carbs), protein: numOr(r.protein), fat: numOr(r.fat), fiber: null, sugar: null,
      }, [{ key: 'portion', label: '1 Portion', amount: 1, unit: 'portion', grams: null }], r.nutrition_source === 'schaetzung', {
        catalog: 'recipes', id: r.id, slug: r.slug ?? null, category: r.category || null, source: r.source_name ?? null,
        source_url: r.source_url ?? null, license: r.text_license ?? null, authors: r.text_authors ?? null, adapted: !!r.adapted,
      }, imageUrl(r.image), { servings: numOr(r.servings, 1) }));
    }
  }

  if (limitFor('custom') > 0) {
    const rows = db.prepare(`SELECT * FROM custom_foods WHERE user_id = ?
      AND (? = '' OR lower(name) LIKE ? ESCAPE '\\' OR lower(brand) LIKE ? ESCAPE '\\')
      ORDER BY name COLLATE NOCASE LIMIT ?`).all(ctx.userId ?? DEFAULT_USER, needle, pattern, pattern, limitFor('custom'));
    out.push(...rows.map(customHit));
  }

  const rank = (t) => (needle && t.title.toLowerCase().startsWith(needle) ? 0 : 1);
  out.sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title, 'de') || a.type.localeCompare(b.type));
  return { q: text.trim(), type, count: out.length, items: out.slice(0, limit) };
}
