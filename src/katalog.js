// Katalog-Import: katalog/zutaten.json, produkte.json, rezepte.json, extern/rezepte-extern.json → DB (Upsert, idempotent).
// Zutat nach key, Produkt nach Barcode, Rezept nach slug. Rezept-Nährwerte werden aus den Zutaten berechnet
// (nutrition_source „berechnet"). Ungültige Einträge werden mit Gründen übersprungen, nie halb importiert.
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';
import { ROLES, validateRecipe, normalizeImagePath, imageUrl, saveRecipe, findRecipeIdBySlug, tx, isHttpUrl } from './recipes.js';
import { calcRecipeNutrition } from './nutrition-calc.js';
import { HttpError } from './recipes.js';
import { hasProductFts } from './db.js';
import { hasProductVariants } from './product-variants.js';
import { openFoodFactsImage } from './product-image.js';
import { PRODUCT_CATEGORY_GROUPS, OTHER_GROUP, categoryMeta, createProductCategorySaver, productWriteTable } from './product-categories.js';
import { PRODUCT_FIELDS, mergeProductFields } from './product-merge.js';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isText = (v) => typeof v === 'string' && v.trim() !== '';
const optText = (v) => v == null || typeof v === 'string';
const KEY = /^[a-z0-9][a-z0-9_-]{0,99}$/;
const BARCODE = /^\d{6,14}$/;
const PACK_UNITS = ['g', 'ml', 'stk'];
const RECIPE_UNITS = ['g', 'ml', 'stk', 'el', 'tl', 'prise'];
export const UNIT_LABEL = { g: 'g', ml: 'ml', stk: 'Stück', el: 'EL', tl: 'TL', prise: 'Prise' };
const NUTR = [['kcal', 900], ['kh', 100], ['eiweiss', 100], ['fett', 100]];
const NUTR_OPT = [['zucker', 100], ['ballaststoffe', 100]];

// Liest eine Katalogdatei: entweder eine Liste oder ein Objekt mit der Liste unter `name` (z. B. {version, rezepte:[…]}).
export function readKatalogFile(file, name) {
  const datei = basename(file);
  if (!existsSync(file)) return { liste: null, meldung: `${datei} fehlt — übersprungen` };
  let data;
  try { data = JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, '')); }
  catch (e) { return { liste: null, meldung: `${datei}: kein gültiges JSON (${e.message}) — übersprungen` }; }
  if (Array.isArray(data)) return { liste: data, meldung: null };
  if (data && Array.isArray(data[name])) return { liste: data[name], meldung: null };
  return { liste: null, meldung: `${datei}: keine Liste „${name}" gefunden — übersprungen` };
}

function collect(fn) { const e = []; fn((field, message) => e.push(`${field}: ${message}`)); return e; }

function checkJe100g(add, j) {
  if (!j || typeof j !== 'object') return add('je100g', 'Objekt erwartet');
  for (const [f, max] of NUTR) if (!isNum(j[f]) || j[f] < 0 || j[f] > max) add(`je100g.${f}`, `Zahl 0 … ${max} erwartet`);
  for (const [f, max] of NUTR_OPT) if (j[f] != null && (!isNum(j[f]) || j[f] < 0 || j[f] > max)) add(`je100g.${f}`, `Zahl 0 … ${max} oder null erwartet`);
}

function checkPack(add, p, pflicht) {
  if (p == null) { if (pflicht) add('packung', 'Packungsgröße fehlt'); return; }
  if (typeof p !== 'object') return add('packung', 'Objekt erwartet');
  if (!isNum(p.menge) || p.menge <= 0) add('packung.menge', 'Zahl > 0 erwartet');
  if (!PACK_UNITS.includes(p.einheit)) add('packung.einheit', `eine von ${PACK_UNITS.join(', ')} erwartet`);
  if (!optText(p.bezeichnung)) add('packung.bezeichnung', 'Text erwartet');
}

export function validateIngredient(z) {
  return collect(add => {
    if (!z || typeof z !== 'object') return add('eintrag', 'Objekt erwartet');
    if (typeof z.key !== 'string' || !KEY.test(z.key)) add('key', 'Kleinbuchstaben, Ziffern, _ und - erwartet');
    if (!isText(z.name)) add('name', 'Name fehlt');
    if (!optText(z.abteilung)) add('abteilung', 'Text erwartet');
    checkJe100g(add, z.je100g);
    if (z.stueckGewicht_g != null && (!isNum(z.stueckGewicht_g) || z.stueckGewicht_g <= 0)) add('stueckGewicht_g', 'Zahl > 0 oder null erwartet');
    // Dichte in g/ml für die Einkaufsliste; ein Text wie "0,92" würde sonst still als unbrauchbar in der DB landen.
    if (z.dichte != null && (!isNum(z.dichte) || z.dichte <= 0)) add('dichte', 'Zahl > 0 oder null erwartet');
    checkPack(add, z.packung, false);
    for (const f of ['quelle', 'stand']) if (!optText(z[f])) add(f, 'Text erwartet');
  });
}

export function validateProduct(p) {
  return collect(add => {
    if (!p || typeof p !== 'object') return add('eintrag', 'Objekt erwartet');
    if (!BARCODE.test(String(p.barcode ?? ''))) add('barcode', '6–14 Ziffern erwartet');
    if (!isText(p.name)) add('name', 'Name fehlt');
    for (const f of ['marke', 'laden', 'bildQuelle', 'lizenz', 'quelle', 'stand']) if (!optText(p[f])) add(f, 'Text erwartet');
    if (p.zutatKey != null && (typeof p.zutatKey !== 'string' || !KEY.test(p.zutatKey))) add('zutatKey', 'Zutat-Key oder null erwartet');
    checkPack(add, p.packung, true);
    checkJe100g(add, p.je100g);
  });
}

export function validateCatalogRecipe(r) {
  return collect(add => {
    if (!r || typeof r !== 'object') return add('eintrag', 'Objekt erwartet');
    if (typeof r.slug !== 'string' || !KEY.test(r.slug)) add('slug', 'Kleinbuchstaben, Ziffern, _ und - erwartet');
    if (!isText(r.titel)) add('titel', 'Titel fehlt');
    if (!ROLES.includes(r.rolle)) add('rolle', `eine von ${ROLES.join(', ')} erwartet`);
    if (!optText(r.kategorie)) add('kategorie', 'Text erwartet');
    if (!isNum(r.zubereitung_min) || r.zubereitung_min < 0) add('zubereitung_min', 'Zahl ≥ 0 erwartet');
    if (!isNum(r.portionen) || r.portionen <= 0) add('portionen', 'Zahl > 0 erwartet');
    if (!Array.isArray(r.zutaten) || !r.zutaten.length) add('zutaten', 'Liste mit mindestens einer Zutat erwartet');
    else r.zutaten.forEach((z, i) => {
      if (!z || typeof z.key !== 'string') add(`zutaten[${i}].key`, 'Key fehlt');
      if (!isNum(z?.menge) || z.menge < 0) add(`zutaten[${i}].menge`, 'Zahl ≥ 0 erwartet');
      if (!RECIPE_UNITS.includes(z?.einheit)) add(`zutaten[${i}].einheit`, `eine von ${RECIPE_UNITS.join(', ')} erwartet`);
    });
    if (!Array.isArray(r.schritte) || r.schritte.some(s => typeof s !== 'string')) add('schritte', 'Liste von Texten erwartet');
    if (r.tags != null && (!Array.isArray(r.tags) || r.tags.some(t => typeof t !== 'string'))) add('tags', 'Liste von Texten erwartet');
    for (const f of ['hinweis', 'bildAutor', 'bildLizenz', 'bildQuelle']) if (!optText(r[f])) add(f, 'Text erwartet');
  });
}

// Externe Rezepte (SPEC Entscheidung 20): Format wie rezepte.json plus Quellenangabe.
export const EXTERN_QUELLEN = ['wikibooks', 'themealdb'];
export function validateExternalRecipe(r) {
  const e = validateCatalogRecipe(r);
  if (!r || typeof r !== 'object') return e;
  return e.concat(collect(add => {
    if (!EXTERN_QUELLEN.includes(r.quelle)) add('quelle', `eine von ${EXTERN_QUELLEN.join(', ')} erwartet`);
    if (!isHttpUrl(r.quelleUrl)) add('quelleUrl', 'Link mit http:// oder https:// erwartet');
    if (!isText(r.textLizenz)) add('textLizenz', 'Lizenzangabe fehlt');
    if (!optText(r.textAutoren)) add('textAutoren', 'Text erwartet');
    if (r.angepasst != null && typeof r.angepasst !== 'boolean') add('angepasst', 'true/false erwartet');
  }));
}

// Bildpfad prüfen: normalisieren und Datei im gelesenen Katalog suchen. Fehlt sie → null + Hinweis (UI zeigt Platzhalter).
function resolveImage(dir, bild, hinweis) {
  let p;
  try { p = normalizeImagePath(bild); } catch (e) { hinweis(`Bild „${bild}" verworfen: ${e.message}`); return null; }
  if (!p) return null;
  const file = join(dir, ...p.split('/'));
  if (!existsSync(file) || !statSync(file).isFile()) { hinweis(`Bild „${bild}" fehlt im Katalog — ohne Bild importiert`); return null; }
  return p;
}

const section = (datei) => ({ datei, gelesen: false, meldung: null, neu: 0, aktualisiert: 0, uebersprungen: [], hinweise: [] });

function eachEntry(sec, liste, idOf, fn) {
  const seen = new Set();
  liste.forEach((x, i) => {
    const id = String(idOf(x) ?? `#${i + 1}`);
    if (seen.has(id)) { sec.uebersprungen.push({ id, gruende: ['doppelt in der Datei — nur der erste Eintrag zählt'] }); return; }
    seen.add(id);
    fn(x, id, (text) => sec.hinweise.push({ id, text }));
  });
}

const n = (v) => (v == null ? null : v);

function importIngredients(db, dir, liste, sec) {
  const exists = db.prepare('SELECT 1 FROM ingredients WHERE key=?');
  const Z = db.katalogAngehaengt ? 'katalog.' : '';
  const up = db.prepare(`INSERT INTO ${Z}ingredients(key,name,department,kcal,carbs,sugar,protein,fat,fiber,piece_weight_g,pack_amount,pack_unit,pack_label,image,source,as_of,density_g_ml)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET name=excluded.name, department=excluded.department, kcal=excluded.kcal,
    carbs=excluded.carbs, sugar=excluded.sugar, protein=excluded.protein, fat=excluded.fat, fiber=excluded.fiber, piece_weight_g=excluded.piece_weight_g,
    pack_amount=excluded.pack_amount, pack_unit=excluded.pack_unit, pack_label=excluded.pack_label, image=excluded.image, source=excluded.source, as_of=excluded.as_of,
    density_g_ml=excluded.density_g_ml`);
  eachEntry(sec, liste, z => z?.key, (z, id, hinweis) => {
    const gruende = validateIngredient(z);
    if (gruende.length) return sec.uebersprungen.push({ id, gruende });
    const j = z.je100g, pk = z.packung ?? {};
    const alt = !!exists.get(z.key);
    up.run(z.key, z.name.trim(), (z.abteilung ?? '').trim(), j.kcal, j.kh, n(j.zucker), j.eiweiss, j.fett, n(j.ballaststoffe), n(z.stueckGewicht_g),
      n(pk.menge), n(pk.einheit), n(pk.bezeichnung), resolveImage(dir, z.bild, hinweis), n(z.quelle), n(z.stand), n(z.dichte));
    sec[alt ? 'aktualisiert' : 'neu']++;
  });
}

function importProducts(db, dir, liste, sec) {
  const exists = db.prepare('SELECT 1 FROM products WHERE barcode=?');
  const saveCategory = createProductCategorySaver(db);
  const tabelle = productWriteTable(db);
  const up = db.prepare(`INSERT INTO ${tabelle}(barcode,name,brand,store,ingredient_key,pack_amount,pack_unit,kcal,carbs,sugar,protein,fat,fiber,image,image_source,license,source,as_of)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(barcode) DO UPDATE SET name=excluded.name, brand=excluded.brand, store=excluded.store,
    ingredient_key=excluded.ingredient_key, pack_amount=excluded.pack_amount, pack_unit=excluded.pack_unit, kcal=excluded.kcal, carbs=excluded.carbs,
    sugar=excluded.sugar, protein=excluded.protein, fat=excluded.fat, fiber=excluded.fiber, image=excluded.image, image_source=excluded.image_source,
    license=excluded.license, source=excluded.source, as_of=excluded.as_of`);
  eachEntry(sec, liste, p => p?.barcode, (p, id, hinweis) => {
    const gruende = validateProduct(p);
    if (gruende.length) return sec.uebersprungen.push({ id, gruende });
    const j = p.je100g, barcode = String(p.barcode);
    const alt = !!exists.get(barcode);
    up.run(barcode, p.name.trim(), (p.marke ?? '').trim(), n(p.laden), n(p.zutatKey), p.packung.menge, p.packung.einheit,
      j.kcal, j.kh, n(j.zucker), j.eiweiss, j.fett, n(j.ballaststoffe), resolveImage(dir, p.bild, hinweis), n(p.bildQuelle), n(p.lizenz), n(p.quelle), n(p.stand));
    saveCategory({ barcode, name: p.name, brand: p.marke, ingredient_key: p.zutatKey, categories: null });
    sec[alt ? 'aktualisiert' : 'neu']++;
  });
}

// Zutaten aus der DB (nicht nur aus der Datei): so rechnen Rezepte auch, wenn zutaten.json diesmal fehlt.
function ingredientMap(db) {
  return new Map(db.prepare('SELECT * FROM ingredients').all().map(r => [r.key,
    { name: r.name, stueckGewicht_g: r.piece_weight_g, je100g: { kcal: r.kcal, kh: r.carbs, eiweiss: r.protein, fett: r.fat } }]));
}

const EIGEN = { validate: validateCatalogRecipe,
  quelle: () => ({ source_name: 'eigen', source_url: null, text_license: null, text_authors: null, adapted: false }) };
const EXTERN = { validate: validateExternalRecipe, extern: true,
  quelle: (r) => ({ source_name: r.quelle, source_url: r.quelleUrl, text_license: r.textLizenz.trim(), text_authors: n(r.textAutoren)?.trim() || null,
    adapted: r.angepasst === true }) };
// slug gehört schon einem Rezept, das nicht aus extern/ stammt (rezepte.json, Seed, in der App angelegt)?
const slugFremd = (db, slug) => {
  const row = db.prepare('SELECT source_name FROM recipes WHERE slug=?').get(slug);
  return row != null && !EXTERN_QUELLEN.includes(row.source_name);
};

function importRecipes(db, dir, liste, sec, art = EIGEN) {
  const zutaten = ingredientMap(db);
  eachEntry(sec, liste, r => r?.slug, (r, id, hinweis) => {
    let gruende = art.validate(r);
    if (gruende.length) return sec.uebersprungen.push({ id, gruende });
    if (art.extern && slugFremd(db, r.slug)) return sec.uebersprungen.push({ id, gruende: ['slug: schon von einem eigenen Rezept belegt'] });
    const calc = calcRecipeNutrition(r, zutaten);
    if (calc.errors.length) return sec.uebersprungen.push({ id, gruende: calc.errors.map(e => `${e.key}: ${e.message}`) });
    const image = resolveImage(dir, r.bild, hinweis);
    const rezept = {
      slug: r.slug, title: r.titel.trim(), category: r.kategorie ?? '', role: r.rolle, prep_min: r.zubereitung_min, servings: r.portionen,
      kcal: calc.perServing.kcal, carbs: calc.perServing.kh, protein: calc.perServing.eiweiss, fat: calc.perServing.fett,
      nutrition_source: 'berechnet', tolerance_note: r.hinweis ?? '',
      ingredients: r.zutaten.map(z => ({ name: zutaten.get(z.key).name, amount: z.menge, unit: UNIT_LABEL[z.einheit], ingredient_key: z.key })),
      steps: r.schritte, tags: r.tags ?? [], image,
      // Bildnachweis nur zusammen mit Bild
      image_author: image ? n(r.bildAutor) : null, image_license: image ? n(r.bildLizenz) : null, image_source: image ? n(r.bildQuelle) : null,
      ...art.quelle(r),
    };
    gruende = validateRecipe(rezept).map(e => `${e.field}: ${e.message}`);
    if (gruende.length) return sec.uebersprungen.push({ id, gruende });
    const vorhanden = findRecipeIdBySlug(db, r.slug);
    // Ohne Katalogbild bleibt ein schon gesetztes KI-Bild samt Nachweis (der KI-Teil setzt es danach ohnehin wieder).
    if (!image && vorhanden != null) {
      const alt = db.prepare('SELECT image, image_ai, image_author, image_license FROM recipes WHERE id=?').get(vorhanden);
      if (alt.image_ai) Object.assign(rezept, { image: alt.image, image_author: alt.image_author, image_license: alt.image_license, image_source: null });
    }
    saveRecipe(db, vorhanden, rezept);
    sec[vorhanden != null ? 'aktualisiert' : 'neu']++;
  });
}

// Startrezepte (src/seed-data.js) haben keinen slug; die KI-Bilder nennen sie „seed-" + Titel (klein, ohne Umlaute).
export const seedSlug = (title) => 'seed-' + String(title).toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

// R1: KI-Bilder (ki-bilder/ki-bilder.json, [{slug, bild, modell, lizenz, …}]) als Rückfall für Rezepte ohne (vorhandenes) Bild.
// Echte Fotos haben Vorrang. Nachweis: image_author = Modell, image_license = Lizenz, image_ai = 1 (Oberfläche: „KI-Bild").
function importKiBilder(db, dir, liste, sec) {
  const rows = db.prepare('SELECT id, slug, title, image, image_ai FROM recipes').all();
  const bySlug = new Map();
  for (const r of rows) bySlug.set(r.slug ?? seedSlug(r.title), r);
  const set = db.prepare(`UPDATE recipes SET image=?, image_ai=1, image_author=?, image_license=?, image_source=NULL, updated_at=datetime('now') WHERE id=?`);
  eachEntry(sec, liste, e => e?.slug, (e, id, hinweis) => {
    const gruende = collect(add => {
      if (!e || typeof e !== 'object') return add('eintrag', 'Objekt erwartet');
      if (typeof e.slug !== 'string' || !KEY.test(e.slug)) add('slug', 'Kleinbuchstaben, Ziffern, _ und - erwartet');
      try {
        const p = normalizeImagePath(e.bild);
        if (p == null) add('bild', 'Pfad fehlt');
        else if (!p.startsWith('ki-bilder/')) add('bild', 'KI-Bilder liegen unter ki-bilder/');
      } catch (x) { add('bild', x.message); }
      for (const f of ['modell', 'lizenz']) if (!isText(e[f])) add(f, 'Angabe fehlt');
    });
    if (gruende.length) return sec.uebersprungen.push({ id, gruende });
    const r = bySlug.get(e.slug);
    if (!r) return hinweis('kein Rezept mit diesem slug — übergangen');
    if (r.image && !r.image_ai) return; // echtes Foto hat Vorrang
    const image = resolveImage(dir, e.bild, hinweis);
    if (!image) return;
    const gleich = r.image === image && r.image_ai;
    set.run(image, e.modell.trim(), e.lizenz.trim(), r.id);
    sec[gleich ? 'aktualisiert' : 'neu']++;
  });
}

// [Teil im Bericht, Datei relativ zum Katalog, Listenname in der Datei, Importfunktion]
const PARTS = [['zutaten', 'zutaten.json', 'zutaten', importIngredients], ['produkte', 'produkte.json', 'produkte', importProducts],
  ['rezepte', 'rezepte.json', 'rezepte', importRecipes],
  ['extern', 'extern/rezepte-extern.json', 'rezepte', (db, dir, liste, sec) => importRecipes(db, dir, liste, sec, EXTERN)],
  ['kibilder', 'ki-bilder/ki-bilder.json', 'bilder', importKiBilder]];

export function importKatalog(db, dir) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`Katalog-Ordner nicht gefunden: ${dir}`);
  const bericht = { katalog: dir };
  tx(db, () => {
    for (const [name, datei, listName, fn] of PARTS) {
      const sec = bericht[name] = section(datei);
      const { liste, meldung } = readKatalogFile(join(dir, ...datei.split('/')), listName);
      sec.meldung = meldung;
      if (!liste) continue;
      sec.gelesen = true;
      fn(db, dir, liste, sec);
    }
  });
  return bericht;
}

const TITEL = { zutaten: 'Zutaten', produkte: 'Produkte', rezepte: 'Rezepte', extern: 'Externe Rezepte', kibilder: 'KI-Bilder' };

export function formatReport(b) {
  const z = [`Katalog: ${b.katalog}`];
  for (const name of Object.keys(TITEL)) {
    const s = b[name];
    if (!s.gelesen) { z.push(`${TITEL[name]}: ${s.meldung}`); continue; }
    z.push(`${TITEL[name]}: ${s.neu} neu, ${s.aktualisiert} aktualisiert, ${s.uebersprungen.length} übersprungen`);
    for (const u of s.uebersprungen) z.push(`  ✗ ${u.id}: ${u.gruende.join('; ')}`);
    for (const h of s.hinweise) z.push(`  ! ${h.id}: ${h.text}`);
  }
  return z.join('\n');
}

// ---------- Abfragen für die API ----------
const likeEsc = (s) => s.replace(/[\\%_]/g, '\\$&');
const withImage = (row) => ({ ...row, image_url: imageUrl(row.image) });

export function listIngredients(db) {
  return db.prepare('SELECT * FROM ingredients ORDER BY name COLLATE NOCASE').all().map(withImage);
}

// Produkte: lokales Katalogbild vor Remote-Bild (OFF, nur URL); curated = handverlesen (source ≠ „off-export").
const OFF = `(p.source IS 'off-export')`;

// Kompatibilitätsname für bestehende Aufrufer. Die eigentliche Taxonomie steht in product-categories.js.
export const PRODUCT_GROUPS = PRODUCT_CATEGORY_GROUPS;
const withProduct = (row) => {
  const meta = categoryMeta(row.category_group, row.category_subgroup);
  return { ...row, category_group: meta.key, category_label: meta.label, category_subgroup: meta.subKey,
    category_subgroup_label: meta.subLabel, image_url: imageUrl(row.image) ?? (openFoodFactsImage(row.image_url_remote)
      ? `/bilder/produkt/${encodeURIComponent(row.barcode)}` : row.image_url_remote ?? null),
    curated: row.source !== 'off-export' };
};
const SEITE = 24, MAX_SEITE = 100;

function ganzzahl(v, name, def) {
  if (v == null || v === '') return def;
  const n = Number(v);
  if (!Number.isInteger(n)) throw new HttpError(400, 'Ungültige Parameter', [{ field: name, message: 'ganze Zahl erwartet' }]);
  return n;
}

function categoryFilter(group, subgroup, where, args) {
  const groupDef = group === OTHER_GROUP.key ? OTHER_GROUP : PRODUCT_CATEGORY_GROUPS[group];
  if (group && !groupDef) {
    throw new HttpError(400, 'Ungültige Parameter', [{ field: 'group', message: 'unbekannte Produktkategorie' }]);
  }
  if (subgroup) {
    if (!group) throw new HttpError(400, 'Ungültige Parameter', [{ field: 'group', message: 'Hauptkategorie fehlt' }]);
    const sub = (groupDef?.subs ?? []).find(s => s.key === subgroup);
    if (!sub) throw new HttpError(400, 'Ungültige Parameter', [{ field: 'subgroup', message: 'unbekannte Unterkategorie' }]);
  }
  if (group) { where.push('pc.group_key = ?'); args.push(group); }
  if (subgroup) { where.push('pc.sub_key = ?'); args.push(subgroup); }
}

// Suche (SPEC Entscheidung 19): Name oder Marke, Teilwörter, ohne Groß/Klein und Umlaute (FTS5-Trigramm); Wörter < 3 Zeichen
// und SQLite ohne FTS5 per LIKE. 8–14 Ziffern = Barcode. Kategorien filtern über die indizierte Zuordnungstabelle.
// Antwort: { total, limit, offset, page, pages, items }.
export function searchProducts(db, { q, ingredient, group, subgroup, page, limit, offset } = {}) {
  limit = ganzzahl(limit, 'limit', SEITE);
  const rohOffset = ganzzahl(offset, 'offset', null);
  const seite = ganzzahl(page, 'page', 1);
  if (limit < 1) throw new HttpError(400, 'Ungültige Parameter', [{ field: 'limit', message: 'mindestens 1' }]);
  if (rohOffset != null && rohOffset < 0) throw new HttpError(400, 'Ungültige Parameter', [{ field: 'offset', message: 'mindestens 0' }]);
  if (seite < 1) throw new HttpError(400, 'Ungültige Parameter', [{ field: 'page', message: 'mindestens 1' }]);
  limit = Math.min(limit, MAX_SEITE);
  const effOffset = rohOffset ?? (seite - 1) * limit;
  const text = (q ?? '').replace(/\s+/g, ' ').trim();
  // Ohne Suchtext: Reihenfolge genau wie idx_products_list (+ rowid) → deckender Index, kein Sortieren.
  let from = 'products p', order = `${OFF}, p.name COLLATE NOCASE, p.id`;
  const where = [], args = [], orderArgs = [];
  if (/^\d{6,14}$/.test(text)) { where.push('p.barcode = ?'); args.push(text); }
  else if (text) {
    // NOT INDEXED verhindert, dass der Planer für jede Suche die ganze Tabelle in Namensreihenfolge liest.
    from = 'products p NOT INDEXED';
    const woerter = text.toLowerCase().split(' ');
    const lang = hasProductFts(db) ? woerter.filter(w => [...w].length >= 3) : [];
    const kurz = woerter.filter(w => !lang.includes(w));
    if (lang.length) {
      from = 'products_fts f JOIN products p NOT INDEXED ON p.id = f.rowid';
      where.push('products_fts MATCH ?');
      args.push(lang.map(w => `"${w.replace(/"/g, '""')}"`).join(' AND '));
    }
    // LIKE faltet nur ASCII-Groß/Klein: „öl" soll auch „Öl" finden → klein und mit großem Anfangsbuchstaben prüfen.
    for (const w of kurz) {
      const varianten = [...new Set([w, w.charAt(0).toUpperCase() + w.slice(1)])].map(v => `%${likeEsc(v)}%`);
      where.push('(' + varianten.map(() => `p.name LIKE ? ESCAPE '\\' OR p.brand LIKE ? ESCAPE '\\'`).join(' OR ') + ')');
      for (const v of varianten) args.push(v, v);
    }
    order = `${OFF}, (p.name LIKE ? ESCAPE '\\') DESC, ${lang.length ? 'f.rank, ' : ''}length(p.name), p.name COLLATE NOCASE`;
    orderArgs.push(`${likeEsc(text)}%`);
  }
  if (ingredient) { where.push('p.ingredient_key = ?'); args.push(ingredient); }
  // Gleiche Ware mit mehreren Etiketten: in der Liste steht nur der Chef,
  // die übrigen Barcodes hängen daran (variant_count). Eine Barcode-Suche bleibt exakt.
  if (!/^\d{6,14}$/.test(text) && hasProductVariants(db)) {
    where.push('NOT EXISTS (SELECT 1 FROM product_variants pv WHERE pv.barcode = p.barcode AND pv.lead_barcode <> p.barcode)');
  }
  categoryFilter(group, subgroup, where, args);
  if (group || subgroup) from += ' JOIN product_categories pc ON pc.barcode = p.barcode';
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  // Zählung und Seite in einem Durchlauf, solange Treffer vorhanden sind. Bei offset hinter dem Ende wird nachgezählt.
  let total, rowsSeite;
  if (text && !/^\d{8,14}$/.test(text)) {
    rowsSeite = db.prepare(`SELECT p.id, COUNT(*) OVER () AS total FROM ${from} ${w} ORDER BY ${order} LIMIT ? OFFSET ?`)
      .all(...args, ...orderArgs, limit, effOffset);
    total = rowsSeite.length ? Number(rowsSeite[0].total) : db.prepare(`SELECT COUNT(*) c FROM ${from} ${w}`).get(...args).c;
  } else {
    total = db.prepare(`SELECT COUNT(*) c FROM ${from} ${w}`).get(...args).c;
    rowsSeite = total <= effOffset ? [] : db.prepare(`SELECT p.id FROM ${from} ${w} ORDER BY ${order} LIMIT ? OFFSET ?`)
      .all(...args, ...orderArgs, limit, effOffset);
  }
  const ids = rowsSeite.map(r => r.id);
  if (total <= effOffset || !ids.length) return { total, limit, offset: effOffset, page: Math.floor(effOffset / limit) + 1, pages: Math.ceil(total / limit), items: [] };
  const rows = new Map(db.prepare(`SELECT p.*, i.name AS ingredient_name, i.department AS ingredient_department,
      pc.group_key AS category_group, pc.sub_key AS category_subgroup,
      (SELECT COUNT(*) FROM product_variants v WHERE v.lead_barcode = p.barcode) AS variant_count
    FROM products p LEFT JOIN ingredients i ON i.key = p.ingredient_key
    LEFT JOIN product_categories pc ON pc.barcode = p.barcode
    WHERE p.id IN (${ids.map(() => '?').join(',')})`).all(...ids).map(r => [r.id, r]));
  return { total, limit, offset: effOffset, page: Math.floor(effOffset / limit) + 1, pages: Math.ceil(total / limit),
    items: ids.map(id => withProduct(rows.get(id))) };
}

export function getProduct(db, barcode) {
  const row = db.prepare(`SELECT p.*, i.name AS ingredient_name, i.department AS ingredient_department,
      pc.group_key AS category_group, pc.sub_key AS category_subgroup,
      (SELECT COUNT(*) FROM product_variants v WHERE v.lead_barcode = p.barcode) AS variant_count
    FROM products p LEFT JOIN ingredients i ON i.key = p.ingredient_key
    LEFT JOIN product_categories pc ON pc.barcode = p.barcode WHERE p.barcode = ?`).get(barcode);
  return row ? withProduct(row) : null;
}

// O1: OFF-Treffer im gemeinsamen Katalog ablegen. Ein vollständiger eigener Etikett-Scan darf
// einen unvollständigen OFF-Eintrag ergänzen; vorhandene eigene oder geprüfte Daten bleiben unangetastet.
export function saveOffProduct(db, p) {
  if (!p || !/^\d{6,14}$/.test(String(p.barcode ?? '')) || typeof p.name !== 'string' || !p.name.trim()) return false;
  const tabelle = productWriteTable(db);
  const incoming = { ...p, barcode: String(p.barcode), source: p.source ?? 'off-export' };
  const stored = db.prepare(`SELECT * FROM ${tabelle} WHERE barcode=?`).get(incoming.barcode);
  const existing = stored ?? (db.katalogModus ? getProduct(db, incoming.barcode) : null);
  if (existing && incoming.source !== 'eigen') return false;
  const product = existing ? mergeProductFields(existing, incoming) : incoming;
  if (!product) return false;
  const values = PRODUCT_FIELDS.map(field => field === 'brand' ? (product[field] ?? '') : (product[field] ?? null));
  db.exec('SAVEPOINT captured_product');
  try {
    let result;
    if (stored) {
      result = db.prepare(`UPDATE ${tabelle} SET ${PRODUCT_FIELDS.slice(1).map(field => `${field}=?`).join(', ')}
        WHERE barcode=?`).run(...values.slice(1), incoming.barcode);
    } else {
      result = db.prepare(`INSERT INTO ${tabelle} (${PRODUCT_FIELDS.join(', ')})
        VALUES (${PRODUCT_FIELDS.map(() => '?').join(', ')}) ON CONFLICT(barcode) DO NOTHING`).run(...values);
    }
    if (result.changes > 0) createProductCategorySaver(db)(product);
    db.exec('RELEASE captured_product');
    return result.changes > 0;
  } catch (error) {
    try {
      db.exec('ROLLBACK TO captured_product');
      db.exec('RELEASE captured_product');
    } catch { /* SQLite kann die Transaktion bei einem Speicherfehler bereits zurückgerollt haben. */ }
    throw error;
  }
}
