// Schlankes Android-Schema für Phase 1. Es enthält nur die Tabellen, die die
// wiederverwendeten Domänenmodule aus src/ für Tagebuch, Lebensmittel, Profil,
// Statistik und lokale Vorschläge brauchen.
export const SCHEMA_VERSION = 1;

export const SCHEMA_SQL = `
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    archived_at TEXT
  );

  CREATE TABLE IF NOT EXISTS user_profiles (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    data_json TEXT NOT NULL DEFAULT '{}',
    diabetes_enabled INTEGER NOT NULL DEFAULT 0 CHECK (diabetes_enabled IN (0,1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS custom_foods (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    brand TEXT NOT NULL DEFAULT '',
    kcal REAL NOT NULL DEFAULT 0 CHECK (kcal >= 0),
    carbs REAL NOT NULL DEFAULT 0 CHECK (carbs >= 0),
    protein REAL NOT NULL DEFAULT 0 CHECK (protein >= 0),
    fat REAL NOT NULL DEFAULT 0 CHECK (fat >= 0),
    fiber REAL,
    sugar REAL,
    salt REAL,
    serving_amount REAL NOT NULL DEFAULT 100 CHECK (serving_amount > 0),
    serving_unit TEXT NOT NULL DEFAULT 'g',
    serving_grams REAL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_custom_foods_user ON custom_foods(user_id, name COLLATE NOCASE);

  CREATE TABLE IF NOT EXISTS nutrition_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    time TEXT,
    role TEXT NOT NULL CHECK (role IN ('fruehstueck','mittag','abend','snack','getraenk','dessert')),
    source_type TEXT NOT NULL CHECK (source_type IN ('ingredient','product','recipe','custom','manual')),
    source_id TEXT,
    title TEXT NOT NULL,
    amount REAL NOT NULL CHECK (amount > 0),
    unit TEXT NOT NULL,
    grams REAL,
    preparation TEXT NOT NULL DEFAULT 'unbekannt' CHECK (preparation IN ('roh','gekocht','verzehrfertig','unbekannt')),
    nutrition_json TEXT NOT NULL DEFAULT '{}',
    kcal REAL NOT NULL DEFAULT 0 CHECK (kcal >= 0),
    carbs REAL NOT NULL DEFAULT 0 CHECK (carbs >= 0),
    protein REAL NOT NULL DEFAULT 0 CHECK (protein >= 0),
    fat REAL NOT NULL DEFAULT 0 CHECK (fat >= 0),
    fiber REAL,
    sugar REAL,
    estimated INTEGER NOT NULL DEFAULT 0 CHECK (estimated IN (0,1)),
    plan_item_id INTEGER,
    photo_ref TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    status TEXT NOT NULL DEFAULT 'eaten' CHECK (status IN ('planned','eaten')),
    salt REAL CHECK (salt >= 0)
  );
  CREATE INDEX IF NOT EXISTS idx_nutrition_entries_user_date ON nutrition_entries(user_id, date, time);
  CREATE INDEX IF NOT EXISTS idx_nutrition_entries_plan ON nutrition_entries(user_id, plan_item_id);

  CREATE TABLE IF NOT EXISTS weight_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    weight_kg REAL NOT NULL CHECK (weight_kg BETWEEN 25 AND 400),
    body_fat_pct REAL CHECK (body_fat_pct IS NULL OR body_fat_pct BETWEEN 3 AND 70),
    note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, date)
  );

  CREATE TABLE IF NOT EXISTS water_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    ml INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_water_user_date ON water_entries(user_id, date);

  CREATE TABLE IF NOT EXISTS day_notes (
    date TEXT PRIMARY KEY,
    text TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS steps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL UNIQUE,
    steps INTEGER NOT NULL DEFAULT 0 CHECK (steps >= 0),
    note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS recipes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'abend',
    prep_min INTEGER NOT NULL DEFAULT 0,
    servings REAL NOT NULL DEFAULT 1,
    kcal REAL NOT NULL DEFAULT 0,
    carbs REAL NOT NULL DEFAULT 0,
    protein REAL NOT NULL DEFAULT 0,
    fat REAL NOT NULL DEFAULT 0,
    nutrition_source TEXT NOT NULL DEFAULT 'eigen',
    tolerance_note TEXT NOT NULL DEFAULT '',
    slug TEXT,
    image TEXT,
    image_author TEXT,
    image_license TEXT,
    image_source TEXT,
    tags TEXT NOT NULL DEFAULT '[]',
    source_name TEXT,
    source_url TEXT,
    text_license TEXT,
    text_authors TEXT,
    adapted INTEGER NOT NULL DEFAULT 0,
    image_ai INTEGER NOT NULL DEFAULT 0,
    schwierigkeit TEXT,
    allergens_json TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_recipes_slug ON recipes(slug);

  CREATE TABLE IF NOT EXISTS recipe_ingredients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    pos INTEGER NOT NULL,
    name TEXT NOT NULL,
    amount REAL NOT NULL DEFAULT 0,
    unit TEXT NOT NULL DEFAULT '',
    ingredient_key TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_ing_recipe ON recipe_ingredients(recipe_id);

  CREATE TABLE IF NOT EXISTS recipe_steps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    pos INTEGER NOT NULL,
    text TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_step_recipe ON recipe_steps(recipe_id);

  CREATE TABLE IF NOT EXISTS recipe_ratings (
    user_id INTEGER NOT NULL DEFAULT 1 REFERENCES users(id) ON DELETE CASCADE,
    recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
    rating INTEGER NOT NULL CHECK (rating IN (-1,1)),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY(user_id, recipe_id)
  );

  CREATE TABLE IF NOT EXISTS ingredients (
    key TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    department TEXT NOT NULL DEFAULT '',
    kcal REAL NOT NULL DEFAULT 0,
    carbs REAL NOT NULL DEFAULT 0,
    sugar REAL,
    protein REAL NOT NULL DEFAULT 0,
    fat REAL NOT NULL DEFAULT 0,
    fiber REAL,
    piece_weight_g REAL,
    pack_amount REAL,
    pack_unit TEXT,
    pack_label TEXT,
    image TEXT,
    source TEXT,
    as_of TEXT,
    allergens_json TEXT
  );

  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    barcode TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    brand TEXT NOT NULL DEFAULT '',
    store TEXT,
    ingredient_key TEXT,
    pack_amount REAL NOT NULL DEFAULT 100,
    pack_unit TEXT NOT NULL DEFAULT 'g',
    kcal REAL NOT NULL DEFAULT 0,
    carbs REAL NOT NULL DEFAULT 0,
    sugar REAL,
    protein REAL NOT NULL DEFAULT 0,
    fat REAL NOT NULL DEFAULT 0,
    fiber REAL,
    salt REAL,
    image TEXT,
    image_url_remote TEXT,
    license TEXT,
    source TEXT,
    as_of TEXT,
    allergens_json TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_products_ingredient ON products(ingredient_key);
  CREATE INDEX IF NOT EXISTS idx_products_name ON products(name COLLATE NOCASE);

  INSERT OR IGNORE INTO users(id, name) VALUES (1, 'Lokal');
  INSERT OR IGNORE INTO user_profiles(user_id, data_json) VALUES (1, '{}');
  INSERT OR IGNORE INTO settings(key, value) VALUES ('current_user_id', '1');
  INSERT OR IGNORE INTO settings(key, value) VALUES ('goals', '{}');
  INSERT OR IGNORE INTO settings(key, value) VALUES ('ui', '{}');
  PRAGMA user_version = ${SCHEMA_VERSION};
`;
