// Eigene Rezepte liegen in der persönlichen Datenbank; ihre IDs sind um diesen Wert verschoben.
export const EIGENE_REZEPTE_AB = 1000000;
export const ROLES = ['fruehstueck', 'mittag', 'abend', 'snack'];
// berechnet = aus Katalog-Zutaten (je 100 g) × Menge ermittelt (Entscheidung 15), keine Schätzung.
export const SOURCES = ['eigen', 'off', 'schaetzung', 'berechnet'];
export const IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.webp'];

export class HttpError extends Error {
  constructor(status, message, errors = []) { super(message); this.status = status; this.errors = errors; }
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const SLUG = /^[a-z0-9][a-z0-9_-]{0,99}$/;
const TEXT_EXTRA = ['image_author', 'image_license', 'image_source'];
// Quellenangabe (Migration 5): source_url nur http(s), weil die Oberfläche sie verlinkt.
const SOURCE_TEXT = ['source_name', 'source_url', 'text_license', 'text_authors'];
export const isHttpUrl = (s) => typeof s === 'string' && /^https?:\/\/[^\s]+$/i.test(s);

// Bildpfad aus dem Katalog: relativ zu katalog/ („bilder/…", „extern/bilder/…" oder KI-Bilder „ki-bilder/…"), auch mit
// Präfix „katalog/". Ergebnis: normalisierter Pfad oder null.
// Wirft bei Ausbruch (..), fremder Wurzel, URL oder nicht erlaubter Endung.
export function normalizeImagePath(p) {
  if (p == null || p === '') return null;
  if (typeof p !== 'string') throw new Error('Bildpfad muss Text sein');
  let s = p.trim().replace(/\\/g, '/');
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) throw new Error('Nur Pfade im Katalog erlaubt, keine URL');
  for (;;) {
    const n = s.replace(/^\.\//, '').replace(/^\/+/, '').replace(/^katalog\//, '');
    if (n === s) break;
    s = n;
  }
  const seg = s.split('/');
  const wurzel = seg[0] === 'bilder' || seg[0] === 'ki-bilder' ? 1 : seg[0] === 'extern' && seg[1] === 'bilder' ? 2 : 0;
  if (!wurzel || seg.length <= wurzel || seg.some(x => x === '' || x === '.' || x === '..' || x.includes('\0')))
    throw new Error('Bildpfad muss unter bilder/, extern/bilder/ oder ki-bilder/ liegen');
  const ext = s.slice(s.lastIndexOf('.')).toLowerCase();
  if (!IMAGE_EXT.includes(ext)) throw new Error(`Bildformat muss ${IMAGE_EXT.join(', ')} sein`);
  return s;
}

export const imageUrl = (p) => (p ? '/' + p.split('/').map(encodeURIComponent).join('/') : null);

export function validateRecipe(r) {
  const e = [];
  const add = (field, message) => e.push({ field, message });
  if (!r || typeof r !== 'object') return [{ field: 'body', message: 'Objekt erwartet' }];
  if (typeof r.title !== 'string' || !r.title.trim()) add('title', 'Titel fehlt');
  else if (r.title.length > 200) add('title', 'Titel zu lang');
  if (r.category != null && typeof r.category !== 'string') add('category', 'Text erwartet');
  if (!ROLES.includes(r.role)) add('role', `Rolle muss eine von ${ROLES.join(', ')} sein`);
  if (!isNum(r.prep_min) || r.prep_min < 0) add('prep_min', 'Zubereitungszeit muss eine Zahl ≥ 0 sein');
  if (!isNum(r.servings) || r.servings <= 0) add('servings', 'Portionen müssen > 0 sein');
  for (const f of ['kcal', 'carbs', 'protein', 'fat']) {
    if (!isNum(r[f]) || r[f] < 0) add(f, 'Nährwert muss eine Zahl ≥ 0 sein');
  }
  if (!SOURCES.includes(r.nutrition_source ?? 'eigen')) add('nutrition_source', `Quelle muss eine von ${SOURCES.join(', ')} sein`);
  if (r.tolerance_note != null && typeof r.tolerance_note !== 'string') add('tolerance_note', 'Text erwartet');
  if (!Array.isArray(r.ingredients)) add('ingredients', 'Liste erwartet');
  else if (r.ingredients.some(i => !i || typeof i.name !== 'string' || !i.name.trim() || !isNum(Number(i.amount)) || Number(i.amount) < 0 || (i.unit != null && typeof i.unit !== 'string')
    || (i.ingredient_key != null && typeof i.ingredient_key !== 'string')))
    add('ingredients', 'Jede Zutat braucht Name und Menge ≥ 0');
  if (!Array.isArray(r.steps)) add('steps', 'Liste erwartet');
  else if (r.steps.some(s => typeof s !== 'string')) add('steps', 'Schritte sind Text');
  // Plausibilität: Kohlenhydrate liefern 4 kcal/g — mehr als kcal/4 (+1 g Rundung) geht nicht
  if (isNum(r.kcal) && isNum(r.carbs) && r.carbs > r.kcal / 4 + 1) add('carbs', 'Unplausibel: Kohlenhydrate × 4 übersteigen die Kalorien');
  // Optionale Katalogfelder (fehlen sie beim Bearbeiten, bleibt der gespeicherte Wert)
  if (r.slug != null && (typeof r.slug !== 'string' || !SLUG.test(r.slug))) add('slug', 'slug: Kleinbuchstaben, Ziffern, - und _ (max. 100)');
  if (r.tags != null && (!Array.isArray(r.tags) || r.tags.some(t => typeof t !== 'string' || t.length > 50))) add('tags', 'Liste von Texten erwartet');
  if (r.image != null) { try { normalizeImagePath(r.image); } catch (x) { add('image', x.message); } }
  if (r.schwierigkeit != null && r.schwierigkeit !== '' && !['einfach', 'mittel', 'anspruchsvoll'].includes(r.schwierigkeit)) {
    add('schwierigkeit', 'einfach, mittel oder anspruchsvoll erwartet');
  }
  for (const f of TEXT_EXTRA) if (r[f] != null && (typeof r[f] !== 'string' || r[f].length > 500)) add(f, 'Text erwartet');
  for (const f of SOURCE_TEXT) if (r[f] != null && (typeof r[f] !== 'string' || r[f].length > 500)) add(f, 'Text erwartet');
  if (r.source_url != null && r.source_url !== '' && !isHttpUrl(r.source_url)) add('source_url', 'Link muss mit http:// oder https:// beginnen');
  if (r.adapted != null && typeof r.adapted !== 'boolean' && r.adapted !== 0 && r.adapted !== 1) add('adapted', 'true/false erwartet');
  return e;
}

const parseTags = (t) => { try { const a = JSON.parse(t ?? '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };

// API-Darstellung einer Rezeptzeile: tags als Liste, Bild als URL unter /bilder/….
export const present = (row) => ({ ...row, tags: parseTags(row.tags), image_url: imageUrl(row.image), estimated: row.nutrition_source === 'schaetzung',
  adapted: !!row.adapted, image_ai: !!row.image_ai, schwierigkeit: row.schwierigkeit ?? null });

function load(db, row) {
  if (!row) return null;
  const ingredients = db.prepare('SELECT name, amount, unit, ingredient_key FROM recipe_ingredients WHERE recipe_id=? ORDER BY pos').all(row.id);
  const steps = db.prepare('SELECT text FROM recipe_steps WHERE recipe_id=? ORDER BY pos').all(row.id).map(s => s.text);
  const rating = db.prepare('SELECT rating FROM recipe_ratings WHERE recipe_id=?').get(row.id)?.rating ?? 0;
  return { ...present(row), ingredients, steps, rating };
}

export function getRecipe(db, id) {
  return load(db, db.prepare('SELECT * FROM recipes WHERE id=?').get(id));
}

// Beim angehängten Katalog liegen recipes/recipe_* als Views vor; geschrieben wird ins Schema.
const katalogZiel = (db) => (db.katalogAngehaengt ? 'katalog.' : '');

function writeChildren(db, id, r) {
  const Z = katalogZiel(db);
  db.prepare(`DELETE FROM ${Z}recipe_ingredients WHERE recipe_id=?`).run(id);
  db.prepare(`DELETE FROM ${Z}recipe_steps WHERE recipe_id=?`).run(id);
  const ins = db.prepare(`INSERT INTO ${Z}recipe_ingredients(recipe_id,pos,name,amount,unit,ingredient_key) VALUES (?,?,?,?,?,?)`);
  r.ingredients.forEach((i, n) => ins.run(id, n, i.name.trim(), Number(i.amount), (i.unit ?? '').trim(), i.ingredient_key ?? null));
  const st = db.prepare(`INSERT INTO ${Z}recipe_steps(recipe_id,pos,text) VALUES (?,?,?)`);
  r.steps.filter(s => s.trim()).forEach((s, n) => st.run(id, n, s.trim()));
}

export function tx(db, fn) {
  db.exec('BEGIN');
  try { const v = fn(); db.exec('COMMIT'); return v; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

const COLS = (r) => [r.title.trim(), (r.category ?? '').trim(), r.role, r.prep_min, r.servings, r.kcal, r.carbs, r.protein, r.fat, r.nutrition_source ?? 'eigen', (r.tolerance_note ?? '').trim()];
// Katalogfelder; undefined = gespeicherten Wert behalten (die Oberfläche schickt sie beim Bearbeiten nicht mit).
const EXTRA_COLS = (r, old = {}) => {
  const v = (k) => (r[k] === undefined ? old[k] ?? null : r[k]);
  return [v('slug') || null, normalizeImagePath(v('image')), ...TEXT_EXTRA.map(v),
    r.tags === undefined ? old.tags ?? '[]' : JSON.stringify(r.tags ?? []),
    ...SOURCE_TEXT.map(k => v(k) || null), r.adapted === undefined ? old.adapted ?? 0 : (r.adapted ? 1 : 0),
    v('schwierigkeit') || null];
};

export const findRecipeIdBySlug = (db, slug) => db.prepare('SELECT id FROM recipes WHERE slug=?').get(slug)?.id ?? null;

function checkSlug(db, r, id) {
  if (r.slug == null) return;
  const other = findRecipeIdBySlug(db, r.slug);
  if (other != null && other !== id) throw new HttpError(400, 'Ungültiges Rezept', [{ field: 'slug', message: 'slug ist bereits vergeben' }]);
}

// Im Katalogbetrieb liegen eigene Rezepte in der persönlichen Datenbank, der Katalog bleibt lesend.
const persoenlich = (db) => Boolean(db.katalogModus);

function eigeneId(db, id) {
  const real = Number(id) - EIGENE_REZEPTE_AB;
  if (!Number.isInteger(real) || real <= 0) throw new HttpError(403, 'Katalogrezepte sind unveränderlich');
  return real;
}

function writeEigeneChildren(db, realId, r) {
  db.prepare('DELETE FROM eigene_rezept_zutaten WHERE recipe_id=?').run(realId);
  db.prepare('DELETE FROM eigene_rezept_schritte WHERE recipe_id=?').run(realId);
  const ins = db.prepare('INSERT INTO eigene_rezept_zutaten(recipe_id,pos,name,amount,unit,ingredient_key) VALUES (?,?,?,?,?,?)');
  r.ingredients.forEach((i, n) => ins.run(realId, n, i.name.trim(), Number(i.amount), (i.unit ?? '').trim(), i.ingredient_key ?? null));
  const st = db.prepare('INSERT INTO eigene_rezept_schritte(recipe_id,pos,text) VALUES (?,?,?)');
  r.steps.filter(x => x.trim()).forEach((x, n) => st.run(realId, n, x.trim()));
}

// Schreibt ein bereits validiertes Rezept, ohne eigene Transaktion (Katalog-Import). id = null → neu. Liefert die ID.
export function saveRecipe(db, id, r) {
  if (persoenlich(db)) {
    const werte = [...COLS(r), ...EXTRA_COLS(r)];
    if (id == null) {
      const res = db.prepare(`INSERT INTO eigene_rezepte(title,category,role,prep_min,servings,kcal,carbs,protein,fat,nutrition_source,tolerance_note,
        slug,image,image_author,image_license,image_source,tags,source_name,source_url,text_license,text_authors,adapted,schwierigkeit)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(...werte);
      const realId = Number(res.lastInsertRowid);
      writeEigeneChildren(db, realId, r);
      return realId + EIGENE_REZEPTE_AB;
    }
    const realId = eigeneId(db, id);
    const old = db.prepare('SELECT * FROM recipes WHERE id=?').get(id);
    const extra = EXTRA_COLS(r, old);
    const imageAi = extra[1] === old?.image ? old?.image_ai ?? 0 : 0;
    db.prepare(`UPDATE eigene_rezepte SET title=?,category=?,role=?,prep_min=?,servings=?,kcal=?,carbs=?,protein=?,fat=?,nutrition_source=?,tolerance_note=?,
      slug=?,image=?,image_author=?,image_license=?,image_source=?,tags=?,
      source_name=?,source_url=?,text_license=?,text_authors=?,adapted=?,schwierigkeit=?,image_ai=?,updated_at=datetime('now') WHERE id=?`)
      .run(...COLS(r), ...extra, imageAi, realId);
    writeEigeneChildren(db, realId, r);
    return id;
  }
  const Z = katalogZiel(db);
  if (id == null) {
    const res = db.prepare(`INSERT INTO ${Z}recipes(title,category,role,prep_min,servings,kcal,carbs,protein,fat,nutrition_source,tolerance_note,
      slug,image,image_author,image_license,image_source,tags,source_name,source_url,text_license,text_authors,adapted,schwierigkeit)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(...COLS(r), ...EXTRA_COLS(r));
    id = Number(res.lastInsertRowid);
  } else {
    const old = db.prepare('SELECT * FROM recipes WHERE id=?').get(id);
    const extra = EXTRA_COLS(r, old);
    // KI-Bild-Kennzeichen (R1) bleibt nur, solange das Bild dasselbe bleibt
    const imageAi = extra[1] === old.image ? old.image_ai ?? 0 : 0;
    db.prepare(`UPDATE ${Z}recipes SET title=?,category=?,role=?,prep_min=?,servings=?,kcal=?,carbs=?,protein=?,fat=?,nutrition_source=?,tolerance_note=?,
      slug=?,image=?,image_author=?,image_license=?,image_source=?,tags=?,
      source_name=?,source_url=?,text_license=?,text_authors=?,adapted=?,schwierigkeit=?,image_ai=?,updated_at=datetime('now') WHERE id=?`).run(...COLS(r), ...extra, imageAi, id);
  }
  writeChildren(db, id, r);
  return id;
}

// Eigenes Foto für ein eigenes Rezept: der Dateiname liegt in User/<slug>/medien/.
export function setRecipeFoto(db, id, dateiname) {
  const realId = eigeneId(db, id);
  if (!db.prepare('SELECT 1 FROM eigene_rezepte WHERE id=?').get(realId)) throw new HttpError(404, 'Rezept nicht gefunden');
  // imageUrl() setzt nur einen Schrägstrich davor — der Pfad muss also ab Wurzel stimmen.
  db.prepare("UPDATE eigene_rezepte SET image=?, updated_at=datetime('now') WHERE id=?").run(dateiname ? 'medien/' + dateiname : null, realId);
  return { foto_url: dateiname ? '/medien/' + dateiname : null };
}

export function createRecipe(db, r) {
  const errors = validateRecipe(r);
  if (errors.length) throw new HttpError(400, 'Ungültiges Rezept', errors);
  checkSlug(db, r, null);
  return tx(db, () => getRecipe(db, saveRecipe(db, null, r)));
}

export function updateRecipe(db, id, r) {
  if (!db.prepare('SELECT 1 FROM recipes WHERE id=?').get(id)) throw new HttpError(404, 'Rezept nicht gefunden');
  const errors = validateRecipe(r);
  if (errors.length) throw new HttpError(400, 'Ungültiges Rezept', errors);
  checkSlug(db, r, id);
  return tx(db, () => getRecipe(db, saveRecipe(db, id, r)));
}

export function deleteRecipe(db, id) {
  if (persoenlich(db)) {
    const realId = eigeneId(db, id);
    db.prepare('DELETE FROM eigene_rezept_zutaten WHERE recipe_id=?').run(realId);
    db.prepare('DELETE FROM eigene_rezept_schritte WHERE recipe_id=?').run(realId);
    return db.prepare('DELETE FROM eigene_rezepte WHERE id=?').run(realId).changes > 0;
  }
  return db.prepare(`DELETE FROM ${katalogZiel(db)}recipes WHERE id=?`).run(id).changes > 0;
}

const esc = (s) => s.replace(/[\\%_]/g, '\\$&');

export function searchRecipes(db, { q, category, role, maxMin, kategorie } = {}) {
  const where = [], args = [];
  if (q && q.trim()) {
    const like = `%${esc(q.trim().toLowerCase())}%`;
    where.push(`(lower(title) LIKE ? ESCAPE '\\' OR id IN (SELECT recipe_id FROM recipe_ingredients WHERE lower(name) LIKE ? ESCAPE '\\'))`);
    args.push(like, like);
  }
  // Kategorie ist der erste Begriff, tags traegt alle. Beides zaehlt beim Filtern.
  if (category) { where.push(`(category = ? OR tags LIKE ?)`); args.push(category, `%${JSON.stringify(category).slice(1, -1)}%`); }
  if (role === 'dessert') {
    where.push(`role = 'snack' AND (category = 'Genuss' OR tags LIKE '%\"suess\"%' OR tags LIKE '%\"dessert\"%')`);
  } else if (role) { where.push('role = ?'); args.push(role); }
  if (maxMin != null && maxMin !== '') { where.push('prep_min <= ?'); args.push(Number(maxMin)); }
  const sql = `SELECT recipes.*, COALESCE((SELECT rating FROM recipe_ratings WHERE recipe_id = recipes.id), 0) AS rating FROM recipes
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY title COLLATE NOCASE`;
  const treffer = db.prepare(sql).all(...args).map(present);
  // Kategorie aus der Übersicht (fruehstueck, dessert, suppen …) zusätzlich anwenden. Das läuft in JavaScript,
  // weil die Einteilung an Titel und Tags hängt und nicht in einer Spalte steht.
  const gewaehlt = kategorie ? kategorieByKey(kategorie) : null;
  return gewaehlt ? treffer.filter(gewaehlt.passt) : treffer;
}

// Kategorien für die Rezeptübersicht: dieselbe Einteilung wie in der Oberfläche, aber einmal auf dem Server
// gerechnet. Vorher lud der Browser alle Rezepte und zählte sechsmal — bei 1.392 Rezepten unnötig.
const istGetraenk = (r) => /milkshake|\bshake\b|smoothie|lemonade|kompot|spiced hot cocoa|kakao korzenne|\bdrink\b/i.test(r.title ?? '');
const istDessert = (r) => r.category === 'Genuss' || (r.tags ?? []).includes('suess') || (r.tags ?? []).includes('dessert');
const istSuppe = (r) => r.category === 'Suppe' || r.category === 'Eintopf' || /suppe|soup|eintopf|borsch|borscht|czorba|chorba/i.test(r.title ?? '');
const istSalatBeilage = (r) => r.category === 'Salat' || r.category === 'Dip' || r.category === 'Vorspeise'
  || /sauce|dressing|pesto|chutney|\bdip\b|salsa|relish|pickle|eingelegt|beilage/i.test(r.title ?? '');
const istBrotBackware = (r) => !istDessert(r) && (r.category === 'Brot' || /\bbread\b|\bbrot\b|brötchen|baguette|rusk/i.test(r.title ?? ''));

export const REZEPTKATEGORIEN = [
  { key: 'fruehstueck', label: 'Frühstück', passt: (r) => r.category === 'Frühstück' },
  { key: 'mittag', label: 'Mittagessen', passt: (r) => r.category === 'Mittagessen' },
  { key: 'abend', label: 'Abendessen', passt: (r) => r.category === 'Abendessen' },
  { key: 'dessert', label: 'Desserts', passt: (r) => r.category === 'Dessert' },
  { key: 'suppen', label: 'Suppen & Eintöpfe', passt: (r) => r.category === 'Suppe' || r.category === 'Eintöpfe' },
  { key: 'salate', label: 'Salate', passt: (r) => r.category === 'Salat' },
  { key: 'beilagen', label: 'Beilagen', passt: (r) => r.category === 'Beilagen' },
  { key: 'brot', label: 'Brot & Backwaren', passt: (r) => r.category === 'Brot' || r.category === 'Backwaren' },
  { key: 'snack', label: 'Zwischendurch', passt: (r) => r.category === 'Zwischendurch' },
  { key: 'drinks', label: 'Getränke & Cocktails', passt: (r) => r.category === 'Getränke' || r.category === 'Getränke & Cocktails' || r.category === 'Cocktails' },
];

export const kategorieByKey = (key) => REZEPTKATEGORIEN.find((k) => k.key === key) ?? null;

// Eine Zeile je Kategorie mit Anzahl und einem festen Bild. Für das Bild wird das erste passende Rezept
// genommen, dessen Bild es wirklich gibt — damit springt die Optik nicht bei jedem Aufruf.
// Festes Bild je Kategorie. Das erste passende Rezept ist nicht immer das passende Motiv (unter „Salate"
// landen auch Beilagen), deshalb ist hier ausgesucht, was die Kategorie auf einen Blick zeigt.
export const KATEGORIE_BILDER = {
  fruehstueck: 'ki-bilder/wb-nudelomelette.jpg',
  mittag: 'ki-bilder/wb-afrikanisches-huhn.jpg',
  abend: 'ki-bilder/seed-salat-mit-thunfisch-und-vollkornbrot.jpg',
  dessert: 'ki-bilder/wb-erdbeertorte.jpg',
  suppen: 'ki-bilder/wb-brokkolisuppe.jpg',
  salate: 'ki-bilder/wb-gurkensalat.jpg',
  brot: 'ki-bilder/wb-brotlaibchen.jpg',
  beilagen: 'ki-bilder/wb-gurkensalat.jpg',
  snack: 'ki-bilder/wb-brownies.jpg',
  drinks: 'ki-bilder/wb-cocktails.jpg',
};

export function recipeCategories(db) {
  const rows = db.prepare(`SELECT id, title, role, category, tags, image FROM recipes
    WHERE kcal IS NOT NULL ORDER BY id`).all()
    .map((r) => ({ ...r, tags: parseTags(r.tags) }));
  return REZEPTKATEGORIEN.map((k) => {
    const treffer = rows.filter(k.passt);
    const mitBild = treffer.find((r) => r.image);
    const bild = k.key in KATEGORIE_BILDER ? KATEGORIE_BILDER[k.key] : (mitBild?.image ?? null);
    return {
      key: k.key, label: k.label, count: treffer.length,
      image_url: bild ? imageUrl(bild) : null,
    };
  }).filter((k) => k.count > 0 || k.key === 'drinks');
}

// Alle vergebenen Kategorien fuer das Auswahlfeld im Rezept-Editor.
export function kategorieListe(db) {
  return db.prepare(`SELECT DISTINCT category FROM recipes WHERE category IS NOT NULL AND category <> '' ORDER BY category COLLATE NOCASE`)
    .all().map(r => r.category);
}
