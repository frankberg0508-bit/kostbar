// Verwerfbarer Open-Food-Facts-Cache der Android-App. Er liegt bewusst in
// einer eigenen SQLite-Datei (Directory.Data/off-cache.sqlite), damit ein
// defekter oder veralteter Cache nicht die persönliche Kostbar-Datenbank trifft.
import { createDbAdapter } from './db.js';
import { mergeProducts, normalizeSearchText, rankProducts } from './search-ranking.js';

export const OFF_CACHE_DATEI = 'off-cache.sqlite';
export const OFF_CACHE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS products (
    barcode TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    name_norm TEXT NOT NULL DEFAULT '',
    brand TEXT NOT NULL DEFAULT '',
    brand_norm TEXT NOT NULL DEFAULT '',
    store TEXT,
    pack_amount REAL,
    pack_unit TEXT,
    kcal REAL,
    carbs REAL,
    sugar REAL,
    protein REAL,
    fat REAL,
    fiber REAL,
    salt REAL,
    image_url_remote TEXT,
    image_source TEXT,
    license TEXT,
    source TEXT,
    as_of TEXT,
    nutriscore TEXT,
    categories TEXT,
    last_modified INTEGER,
    cached_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_off_cache_name ON products(name_norm);
  CREATE INDEX IF NOT EXISTS idx_off_cache_brand ON products(brand_norm);
`;

const OFF_PRODUCT_COLUMNS = ['barcode', 'name', 'brand', 'store', 'pack_amount', 'pack_unit', 'kcal', 'carbs', 'sugar',
  'protein', 'fat', 'fiber', 'salt', 'image_url_remote', 'image_source', 'license', 'source', 'as_of', 'nutriscore',
  'categories', 'last_modified'];

function productAusZeile(row) {
  if (!row) return null;
  return {
    ...row,
    image_url: row.image_url_remote ?? null,
    category_label: null,
    category_subgroup_label: null,
    curated: false,
    variant_count: 0,
  };
}

export function createOffCache(SQL, bytes = null) {
  const db = createDbAdapter(SQL, bytes);
  db.exec(OFF_CACHE_SCHEMA);
  let geaendert = !bytes;
  return {
    db,
    get changed() { return geaendert; },
    markSaved() { geaendert = false; },
    count() {
      return Number(db.prepare('SELECT COUNT(*) AS c FROM products').get()?.c ?? 0);
    },
    get(barcode) {
      return productAusZeile(db.prepare('SELECT * FROM products WHERE barcode = ?').get(String(barcode)));
    },
    allForSearch(text, max = 5000) {
      const token = normalizeSearchText(text).split(/\s+/).filter(Boolean);
      if (!token.length) return [];
      const where = token.map(() => '(name_norm LIKE ? OR brand_norm LIKE ?)').join(' AND ');
      const args = token.flatMap((t) => [`%${t}%`, `%${t}%`]);
      const exakt = db.prepare(`SELECT * FROM products WHERE ${where} LIMIT ?`).all(...args, max).map(productAusZeile);
      if (exakt.length) return exakt;
      // Der LIKE-Vorfilter kennt keine Tippfehler. Erst wenn er nichts findet,
      // prüft rankProducts den begrenzten Cache vollständig (max. 5000 Zeilen).
      // So bleibt die normale Suche indexgestützt und die Tippfehlerhilfe wirksam.
      return db.prepare('SELECT * FROM products LIMIT ?').all(max).map(productAusZeile);
    },
    search(text, options = {}) {
      const limit = Math.max(1, Math.min(100, Number(options.limit) || 24));
      const page = Math.max(1, Number(options.page) || 1);
      const offset = (options.offset == null ? (page - 1) * limit : Math.max(0, Number(options.offset) || 0));
      const gefunden = rankProducts(this.allForSearch(text), text, { limit, offset });
      return { ...gefunden, source: 'cache', page: Math.floor(offset / limit) + 1, pages: Math.ceil(gefunden.total / limit) };
    },
    putMany(products) {
      const eingefuegt = mergeProducts(products).filter((p) => p?.barcode && p?.name);
      if (!eingefuegt.length) return 0;
      const sql = `INSERT INTO products (${OFF_PRODUCT_COLUMNS.join(',')}, name_norm, brand_norm)
        VALUES (${OFF_PRODUCT_COLUMNS.map(() => '?').join(',')}, ?, ?)
        ON CONFLICT(barcode) DO UPDATE SET
          name=excluded.name, name_norm=excluded.name_norm, brand=excluded.brand, brand_norm=excluded.brand_norm,
          store=excluded.store, pack_amount=excluded.pack_amount, pack_unit=excluded.pack_unit, kcal=excluded.kcal,
          carbs=excluded.carbs, sugar=excluded.sugar, protein=excluded.protein, fat=excluded.fat, fiber=excluded.fiber,
          salt=excluded.salt, image_url_remote=excluded.image_url_remote, image_source=excluded.image_source,
          license=excluded.license, source=excluded.source, as_of=excluded.as_of, nutriscore=excluded.nutriscore,
          categories=excluded.categories, last_modified=excluded.last_modified, cached_at=datetime('now')`;
      const stmt = db.prepare(sql);
      for (const p of eingefuegt) {
        stmt.run(...OFF_PRODUCT_COLUMNS.map((key) => p[key] ?? null),
          normalizeSearchText(p.name), normalizeSearchText(p.brand));
      }
      geaendert = true;
      return eingefuegt.length;
    },
    export() { return db.export(); },
  };
}
