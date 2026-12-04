import { dirname, join } from 'node:path';
import { existsSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createProductCategorySaver, rebuildProductCategories } from './product-categories.js';
import { ensureVariantTable } from './product-variants.js';
import { werteSchema } from './werte.js';
import { PRODUCT_FIELDS, mergeProductFields, productNutritionConflict } from './product-merge.js';

// Migrationen: Index+1 = user_version nach Ausführung. Nur anhängen, nie ändern.
const EIGENE_REZEPTE_DDL = `CREATE TABLE IF NOT EXISTS eigene_rezepte (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL, category TEXT, role TEXT, prep_min INTEGER, servings REAL,
      kcal REAL, carbs REAL, protein REAL, fat REAL, nutrition_source TEXT NOT NULL DEFAULT 'eigen',
      tolerance_note TEXT, slug TEXT, image TEXT, image_author TEXT, image_license TEXT, image_source TEXT,
      tags TEXT NOT NULL DEFAULT '[]', source_name TEXT, source_url TEXT, text_license TEXT, text_authors TEXT,
      adapted INTEGER NOT NULL DEFAULT 0, image_ai INTEGER NOT NULL DEFAULT 0, schwierigkeit TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS eigene_rezept_zutaten (
      recipe_id INTEGER NOT NULL, pos INTEGER NOT NULL, name TEXT NOT NULL,
      amount REAL, unit TEXT, ingredient_key TEXT
    );
    CREATE TABLE IF NOT EXISTS eigene_rezept_schritte (
      recipe_id INTEGER NOT NULL, pos INTEGER NOT NULL, text TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_eigene_zutaten ON eigene_rezept_zutaten(recipe_id, pos);
    CREATE INDEX IF NOT EXISTS idx_eigene_schritte ON eigene_rezept_schritte(recipe_id, pos);`;

export const MIGRATIONS = [
  `CREATE TABLE recipes (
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
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE TABLE recipe_ingredients (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
     pos INTEGER NOT NULL,
     name TEXT NOT NULL,
     amount REAL NOT NULL DEFAULT 0,
     unit TEXT NOT NULL DEFAULT ''
   );
   CREATE TABLE recipe_steps (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
     pos INTEGER NOT NULL,
     text TEXT NOT NULL
   );
   CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
   CREATE INDEX idx_ing_recipe ON recipe_ingredients(recipe_id);
   CREATE INDEX idx_step_recipe ON recipe_steps(recipe_id);`,
  // 2: Wochenplan. Ein Slot ist entweder ein Rezept (recipe_id) oder ein fester Freitext-Eintrag
  // mit Schätzwerten (fixed_*), z. B. Mittagstisch. Fehlende Zeile = leerer Slot.
  `CREATE TABLE plans (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     week_start TEXT NOT NULL UNIQUE,
     seed INTEGER NOT NULL,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE TABLE plan_items (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
     day INTEGER NOT NULL CHECK (day BETWEEN 0 AND 6),
     role TEXT NOT NULL,
     recipe_id INTEGER REFERENCES recipes(id) ON DELETE SET NULL,
     fixed_title TEXT,
     fixed_kcal REAL,
     fixed_carbs REAL,
     fixed_protein REAL,
     fixed_fat REAL,
     UNIQUE (plan_id, day, role)
   );`,
  // 3: Katalog-Import. Zutaten (je 100 g, Schlüssel = key), Produkte (je 100 g, Schlüssel = Barcode),
  // Rezepte bekommen slug (eindeutig, NULL für alte Seeds), Bild mit Nachweis und tags (JSON-Text).
  // Bildpfade sind relativ zum Katalog (bilder/…), ausgeliefert unter /bilder/….
  `CREATE TABLE ingredients (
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
     as_of TEXT
   );
   CREATE TABLE products (
     barcode TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     brand TEXT NOT NULL DEFAULT '',
     store TEXT,
     ingredient_key TEXT,
     pack_amount REAL NOT NULL,
     pack_unit TEXT NOT NULL,
     kcal REAL NOT NULL DEFAULT 0,
     carbs REAL NOT NULL DEFAULT 0,
     sugar REAL,
     protein REAL NOT NULL DEFAULT 0,
     fat REAL NOT NULL DEFAULT 0,
     fiber REAL,
     image TEXT,
     image_source TEXT,
     license TEXT,
     source TEXT,
     as_of TEXT
   );
   CREATE INDEX idx_products_ingredient ON products(ingredient_key);
   ALTER TABLE recipes ADD COLUMN slug TEXT;
   ALTER TABLE recipes ADD COLUMN image TEXT;
   ALTER TABLE recipes ADD COLUMN image_author TEXT;
   ALTER TABLE recipes ADD COLUMN image_license TEXT;
   ALTER TABLE recipes ADD COLUMN image_source TEXT;
   ALTER TABLE recipes ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
   CREATE UNIQUE INDEX idx_recipes_slug ON recipes(slug);
   ALTER TABLE recipe_ingredients ADD COLUMN ingredient_key TEXT;`,
  // 4: Open-Food-Facts-Massenimport (SPEC Entscheidung 18). products wird neu aufgebaut: id als stabiler rowid für den
  // FTS-Index (implizite rowids dürfen sich bei VACUUM ändern), Barcode UNIQUE, Packung optional (OFF-Mengen sind oft
  // nicht lesbar), neue Spalten für OFF. Handverlesene Zeilen werden 1:1 übernommen.
  (db) => {
    db.exec(`CREATE TABLE products_neu (
       id INTEGER PRIMARY KEY,
       barcode TEXT NOT NULL UNIQUE,
       name TEXT NOT NULL,
       brand TEXT NOT NULL DEFAULT '',
       store TEXT,
       ingredient_key TEXT,
       pack_amount REAL,
       pack_unit TEXT,
       kcal REAL NOT NULL DEFAULT 0,
       carbs REAL NOT NULL DEFAULT 0,
       sugar REAL,
       protein REAL NOT NULL DEFAULT 0,
       fat REAL NOT NULL DEFAULT 0,
       fiber REAL,
       salt REAL,
       image TEXT,
       image_source TEXT,
       image_url_remote TEXT,
       license TEXT,
       source TEXT,
       as_of TEXT,
       nutriscore TEXT,
       categories TEXT,
       last_modified INTEGER
     );
     INSERT INTO products_neu(barcode,name,brand,store,ingredient_key,pack_amount,pack_unit,kcal,carbs,sugar,protein,fat,fiber,image,image_source,license,source,as_of)
       SELECT barcode,name,brand,store,ingredient_key,pack_amount,pack_unit,kcal,carbs,sugar,protein,fat,fiber,image,image_source,license,source,as_of
       FROM products ORDER BY name;
     DROP TABLE products;
     ALTER TABLE products_neu RENAME TO products;
     CREATE INDEX idx_products_ingredient ON products(ingredient_key);
     CREATE INDEX idx_products_list ON products((source IS 'off-export'), name COLLATE NOCASE);`);
    // Volltextsuche: FTS5 mit Trigramm (Teilwörter: „quark" findet „Magerquark"), ohne Umlaute/Groß-Klein.
    // node:sqlite bringt FTS5 mit (Node 22.18: SQLite 3.50.2, Node 24: 3.51). Fehlt es doch, sucht die App per LIKE.
    try {
      db.exec(`CREATE VIRTUAL TABLE products_fts USING fts5(name, brand, content='products', content_rowid='id',
         tokenize='trigram remove_diacritics 1')`);
    } catch { return; }
    db.exec(`CREATE TRIGGER products_fts_ai AFTER INSERT ON products BEGIN
         INSERT INTO products_fts(rowid, name, brand) VALUES (new.id, new.name, new.brand); END;
       CREATE TRIGGER products_fts_ad AFTER DELETE ON products BEGIN
         INSERT INTO products_fts(products_fts, rowid, name, brand) VALUES ('delete', old.id, old.name, old.brand); END;
       CREATE TRIGGER products_fts_au AFTER UPDATE OF name, brand ON products BEGIN
         INSERT INTO products_fts(products_fts, rowid, name, brand) VALUES ('delete', old.id, old.name, old.brand);
         INSERT INTO products_fts(rowid, name, brand) VALUES (new.id, new.name, new.brand); END;
       INSERT INTO products_fts(products_fts) VALUES ('rebuild');`);
  },
  // 5: Externe Rezepte (Scheibe 1d, SPEC Entscheidung 20). Quelle je Rezept: source_name ('eigen' für katalog/rezepte.json,
  // 'wikibooks' | 'themealdb' für katalog/extern/, NULL für in der App angelegte; Seeds seit Migration 6 'eigen'), Link, Textlizenz, Autoren,
  // adapted = 1, wenn für Diabetes angepasst (Hinweistext steht in tolerance_note).
  `ALTER TABLE recipes ADD COLUMN source_name TEXT;
   ALTER TABLE recipes ADD COLUMN source_url TEXT;
   ALTER TABLE recipes ADD COLUMN text_license TEXT;
   ALTER TABLE recipes ADD COLUMN text_authors TEXT;
   ALTER TABLE recipes ADD COLUMN adapted INTEGER NOT NULL DEFAULT 0;`,
  // 6: Startrezepte aus src/seed-data.js (ohne Quelle und ohne Slug) gelten als eigene Rezepte; neue DBs bekommen
  // 'eigen' schon beim Seeden (src/seed.js).
  `UPDATE recipes SET source_name = 'eigen' WHERE source_name IS NULL AND slug IS NULL;`,
  // 7: Zuschnitt auf die Person (SPEC-Fassung 2). Skalierungsfaktor je Plan-Slot (NULL = fester Eintrag bzw. alter Plan →
  // wird beim Lesen aus dem Profil berechnet), KI-Bild-Kennzeichen (R1), 👍/👎 je Rezept (P2). Das Profil steht als JSON in
  // settings (Schlüssel „profile").
  `ALTER TABLE plan_items ADD COLUMN factor REAL;
   ALTER TABLE recipes ADD COLUMN image_ai INTEGER NOT NULL DEFAULT 0;
   CREATE TABLE recipe_ratings (
     recipe_id INTEGER PRIMARY KEY REFERENCES recipes(id) ON DELETE CASCADE,
     rating INTEGER NOT NULL CHECK (rating IN (-1, 1)),
     updated_at TEXT NOT NULL DEFAULT (datetime('now'))
   );`,
  // 8: Blutzucker-Tagebuch (SPEC-Fassung 2, P4–P6). Messwerte in mg/dl (Eingabe auch mmol/l, unit = eingegebene Einheit),
  // Zeitpunkt lokal „JJJJ-MM-TTTHH:MM". Zuordnung zur Mahlzeit als Schnappschuss (meal_*), weil Pläne neu erzeugt werden
  // können; plan_item_id ist nur ein Verweis. Anpassungen: Ebene gericht (Ziel recipe_id, Werte = Ziehungsgewicht 1/0,3/0) oder
  // mahlzeit (Ziel role, Werte = KH-Budget in g), mit Begründungssatz; revoked_at = zurückgenommen. plan_items.carb_trim:
  // beim Planen gekürzte KH je Portion (Beilage), gilt fest für diesen Slot (nicht rückwirkend). Einstellungen in settings „glucose".
  `CREATE TABLE glucose_readings (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     measured_at TEXT NOT NULL,
     mg_dl REAL NOT NULL CHECK (mg_dl BETWEEN 20 AND 600),
     unit TEXT NOT NULL DEFAULT 'mg/dl' CHECK (unit IN ('mg/dl', 'mmol/l')),
     occasion TEXT NOT NULL CHECK (occasion IN ('nuechtern', 'vor_mahlzeit', 'nach_fruehstueck', 'nach_mittag', 'nach_abend', 'nach_snack', 'sonst')),
     note TEXT,
     meal_role TEXT,
     plan_item_id INTEGER REFERENCES plan_items(id) ON DELETE SET NULL,
     recipe_id INTEGER REFERENCES recipes(id) ON DELETE SET NULL,
     meal_title TEXT,
     meal_source TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE INDEX idx_glucose_time ON glucose_readings(measured_at);
   CREATE TABLE glucose_adjustments (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     level TEXT NOT NULL CHECK (level IN ('gericht', 'mahlzeit')),
     kind TEXT NOT NULL,
     recipe_id INTEGER REFERENCES recipes(id) ON DELETE CASCADE,
     role TEXT,
     old_value REAL NOT NULL,
     new_value REAL NOT NULL,
     reason TEXT NOT NULL,
     created_at TEXT NOT NULL,
     until TEXT,
     revoked_at TEXT
   );
   ALTER TABLE plan_items ADD COLUMN carb_trim REAL;
   INSERT OR IGNORE INTO settings(key, value) VALUES ('glucose', '{"post_meal_max":180,"fasting_min":80,"fasting_max":130,"unit":"mg/dl"}');`,
  // 9: Freiwillige Ergänzungen (SPEC-Fassung 2, E1–E4). Datum statt Plan-Slot, damit auch ohne Plan gültig;
  // bei „statt" ersetzt role die geplante Mahlzeit, bei „zusaetzlich" kommt der Eintrag zur Tagesbilanz dazu.
  `CREATE TABLE day_extras (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     date TEXT NOT NULL,
     mode TEXT NOT NULL CHECK (mode IN ('statt', 'zusaetzlich')),
     role TEXT,
     source TEXT NOT NULL CHECK (source IN ('schnellwahl', 'produkt')),
     title TEXT NOT NULL,
     portion TEXT NOT NULL,
     barcode TEXT,
     kcal REAL NOT NULL DEFAULT 0,
     carbs REAL NOT NULL DEFAULT 0,
     protein REAL NOT NULL DEFAULT 0,
     fat REAL NOT NULL DEFAULT 0,
     sugar_free REAL NOT NULL DEFAULT 0,
     estimated INTEGER NOT NULL DEFAULT 1 CHECK (estimated IN (0, 1)),
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE INDEX idx_day_extras_date ON day_extras(date);`,
  // 10: Einkaufsliste (Scheibe 3). Abgehakte Zutaten je Woche; der Schlüssel bleibt stabil, wenn sich Mengen
  // oder Rezepte innerhalb der Woche ändern. Nur die aktuelle Liste wird gespeichert, keine Vorratsverwaltung.
  `CREATE TABLE shopping_checks (
     week_start TEXT NOT NULL,
     item_key TEXT NOT NULL,
     checked INTEGER NOT NULL DEFAULT 0 CHECK (checked IN (0, 1)),
     updated_at TEXT NOT NULL DEFAULT (datetime('now')),
     PRIMARY KEY (week_start, item_key)
   );`,
  // 11: Open Food Facts geben (O2–O5). Je selbst erfasstem Produkt ein Eintrag; „exists" heißt: OFF hatte es schon,
  // es wurde nichts überschrieben. last_error ist eine kurze, für die Oberfläche gedachte Meldung ohne Zugangsdaten.
  `CREATE TABLE off_uploads (
     barcode TEXT PRIMARY KEY,
     status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'shared', 'exists', 'error')),
     attempts INTEGER NOT NULL DEFAULT 0,
     last_error TEXT,
     shared_at TEXT,
     updated_at TEXT NOT NULL DEFAULT (datetime('now'))
   );`,
  // O4: Nach einem erfolgreichen Produkt-Upload merken, dass nur noch die Fotos fehlen. Sonst hielte der nächste
  // Versuch das eigene, gerade angelegte Produkt für ein fremdes (Status „exists") und das Foto ginge verloren.
  `ALTER TABLE off_uploads ADD COLUMN product_done INTEGER NOT NULL DEFAULT 0;`,
  // Einkaufsliste: Dichte in g/ml, damit Gramm und Volumen derselben Zutat zusammengefasst werden können.
  // Nur für Flüssigkeiten gesetzt (Öl, Milch, Honig …); NULL heißt: keine Umrechnung.
  `ALTER TABLE ingredients ADD COLUMN density_g_ml REAL;`,
  // Produktnavigation: eine kompakte, indizierte Haupt-/Unterkategorie je Produkt. Die OFF-Texte bleiben
  // unverändert in products.categories und dienen als Herkunft; die Navigation wird nur einmal bzw. beim Import neu berechnet.
  (db) => {
    db.exec(`CREATE TABLE product_categories (
      barcode TEXT PRIMARY KEY REFERENCES products(barcode) ON DELETE CASCADE,
      group_key TEXT NOT NULL,
      sub_key TEXT NOT NULL,
      source TEXT NOT NULL,
      confidence REAL NOT NULL DEFAULT 0
    );
    CREATE INDEX idx_product_categories_group ON product_categories(group_key, sub_key, barcode);`);
    rebuildProductCategories(db);
  },
  // 15: Ernährungs-App V3. Ein lokaler Nutzer wird angelegt, persönliche Tabellen werden nutzerbezogen.
  // Bestehende Daten gehören dem lokalen Nutzer 1. Profile werden in user_profiles überführt; die alte
  // settings-Zeile bleibt als Kompatibilitätsquelle für bestehende Tests und ältere Aufrufer erhalten.
  (db) => {
    db.exec(`CREATE TABLE users (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       name TEXT NOT NULL,
       created_at TEXT NOT NULL DEFAULT (datetime('now')),
       archived_at TEXT
     );
     INSERT INTO users(id, name) VALUES (1, 'Lokal');
     CREATE TABLE user_profiles (
       user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
       data_json TEXT NOT NULL DEFAULT '{}',
       diabetes_enabled INTEGER NOT NULL DEFAULT 0 CHECK (diabetes_enabled IN (0,1)),
       created_at TEXT NOT NULL DEFAULT (datetime('now')),
       updated_at TEXT NOT NULL DEFAULT (datetime('now'))
     );
     INSERT INTO user_profiles(user_id, data_json)
       SELECT 1, value FROM settings WHERE key='profile';
     INSERT OR IGNORE INTO user_profiles(user_id, data_json) VALUES (1, '{}');
     INSERT OR IGNORE INTO settings(key,value) VALUES ('current_user_id','1');

     CREATE TABLE custom_foods (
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
       serving_amount REAL NOT NULL DEFAULT 100 CHECK (serving_amount > 0),
       serving_unit TEXT NOT NULL DEFAULT 'g',
       serving_grams REAL,
       created_at TEXT NOT NULL DEFAULT (datetime('now')),
       updated_at TEXT NOT NULL DEFAULT (datetime('now'))
     );
     CREATE INDEX idx_custom_foods_user ON custom_foods(user_id, name COLLATE NOCASE);

     CREATE TABLE nutrition_entries (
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
       updated_at TEXT NOT NULL DEFAULT (datetime('now'))
     );
     CREATE INDEX idx_nutrition_entries_user_date ON nutrition_entries(user_id, date, time);
     CREATE INDEX idx_nutrition_entries_plan ON nutrition_entries(user_id, plan_item_id);

     CREATE TABLE weight_entries (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
       date TEXT NOT NULL,
       weight_kg REAL NOT NULL CHECK (weight_kg BETWEEN 25 AND 400),
       body_fat_pct REAL CHECK (body_fat_pct IS NULL OR body_fat_pct BETWEEN 3 AND 70),
       note TEXT,
       created_at TEXT NOT NULL DEFAULT (datetime('now')),
       UNIQUE(user_id, date)
     );

     CREATE TABLE day_extras_neu (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       user_id INTEGER NOT NULL DEFAULT 1 REFERENCES users(id) ON DELETE CASCADE,
       date TEXT NOT NULL,
       mode TEXT NOT NULL CHECK (mode IN ('statt', 'zusaetzlich')),
       role TEXT,
       source TEXT NOT NULL CHECK (source IN ('schnellwahl', 'produkt')),
       title TEXT NOT NULL,
       portion TEXT NOT NULL,
       barcode TEXT,
       kcal REAL NOT NULL DEFAULT 0,
       carbs REAL NOT NULL DEFAULT 0,
       protein REAL NOT NULL DEFAULT 0,
       fat REAL NOT NULL DEFAULT 0,
       sugar_free REAL NOT NULL DEFAULT 0,
       estimated INTEGER NOT NULL DEFAULT 1 CHECK (estimated IN (0, 1)),
       created_at TEXT NOT NULL DEFAULT (datetime('now'))
     );
     INSERT INTO day_extras_neu(id,user_id,date,mode,role,source,title,portion,barcode,kcal,carbs,protein,fat,sugar_free,estimated,created_at)
       SELECT id,1,date,mode,role,source,title,portion,barcode,kcal,carbs,protein,fat,sugar_free,estimated,created_at FROM day_extras;
     DROP TABLE day_extras;
     ALTER TABLE day_extras_neu RENAME TO day_extras;
     CREATE INDEX idx_day_extras_user_date ON day_extras(user_id, date);

     CREATE TABLE glucose_adjustments_neu (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       user_id INTEGER NOT NULL DEFAULT 1 REFERENCES users(id) ON DELETE CASCADE,
       level TEXT NOT NULL CHECK (level IN ('gericht', 'mahlzeit')),
       kind TEXT NOT NULL,
       recipe_id INTEGER REFERENCES recipes(id) ON DELETE CASCADE,
       role TEXT,
       old_value REAL NOT NULL,
       new_value REAL NOT NULL,
       reason TEXT NOT NULL,
       created_at TEXT NOT NULL,
       until TEXT,
       revoked_at TEXT
     );
     INSERT INTO glucose_adjustments_neu(id,user_id,level,kind,recipe_id,role,old_value,new_value,reason,created_at,until,revoked_at)
       SELECT id,1,level,kind,recipe_id,role,old_value,new_value,reason,created_at,until,revoked_at FROM glucose_adjustments;
     DROP TABLE glucose_adjustments;
     ALTER TABLE glucose_adjustments_neu RENAME TO glucose_adjustments;
     CREATE INDEX idx_glucose_adjustments_user_created ON glucose_adjustments(user_id, created_at);

     CREATE TABLE recipe_ratings_neu (
       user_id INTEGER NOT NULL DEFAULT 1 REFERENCES users(id) ON DELETE CASCADE,
       recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
       rating INTEGER NOT NULL CHECK (rating IN (-1,1)),
       updated_at TEXT NOT NULL DEFAULT (datetime('now')),
       PRIMARY KEY(user_id, recipe_id)
     );
     INSERT INTO recipe_ratings_neu(user_id,recipe_id,rating,updated_at)
       SELECT 1,recipe_id,rating,updated_at FROM recipe_ratings;
     DROP TABLE recipe_ratings;
     ALTER TABLE recipe_ratings_neu RENAME TO recipe_ratings;

     ALTER TABLE plan_items RENAME TO plan_items_alt;
     ALTER TABLE plans RENAME TO plans_alt;
     CREATE TABLE plans (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       user_id INTEGER NOT NULL DEFAULT 1 REFERENCES users(id) ON DELETE CASCADE,
       week_start TEXT NOT NULL,
       seed INTEGER NOT NULL,
       created_at TEXT NOT NULL DEFAULT (datetime('now')),
       updated_at TEXT NOT NULL DEFAULT (datetime('now')),
       UNIQUE(user_id, week_start)
     );
     INSERT INTO plans(id,user_id,week_start,seed,created_at,updated_at)
       SELECT id,1,week_start,seed,created_at,updated_at FROM plans_alt;
     CREATE TABLE plan_items (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       plan_id INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
       day INTEGER NOT NULL CHECK (day BETWEEN 0 AND 6),
       role TEXT NOT NULL,
       recipe_id INTEGER REFERENCES recipes(id) ON DELETE SET NULL,
       fixed_title TEXT,
       fixed_kcal REAL,
       fixed_carbs REAL,
       fixed_protein REAL,
       fixed_fat REAL,
       factor REAL,
       carb_trim REAL,
       UNIQUE (plan_id, day, role)
     );
     INSERT INTO plan_items(id,plan_id,day,role,recipe_id,fixed_title,fixed_kcal,fixed_carbs,fixed_protein,fixed_fat,factor,carb_trim)
       SELECT id,plan_id,day,role,recipe_id,fixed_title,fixed_kcal,fixed_carbs,fixed_protein,fixed_fat,factor,carb_trim FROM plan_items_alt;
     CREATE TABLE glucose_readings_neu (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       user_id INTEGER NOT NULL DEFAULT 1 REFERENCES users(id),
       measured_at TEXT NOT NULL,
       mg_dl REAL NOT NULL CHECK (mg_dl BETWEEN 20 AND 600),
       unit TEXT NOT NULL DEFAULT 'mg/dl' CHECK (unit IN ('mg/dl', 'mmol/l')),
       occasion TEXT NOT NULL CHECK (occasion IN ('nuechtern', 'vor_mahlzeit', 'nach_fruehstueck', 'nach_mittag', 'nach_abend', 'nach_snack', 'sonst')),
       note TEXT,
       meal_role TEXT,
       plan_item_id INTEGER REFERENCES plan_items(id) ON DELETE SET NULL,
       recipe_id INTEGER REFERENCES recipes(id) ON DELETE SET NULL,
       meal_title TEXT,
       meal_source TEXT,
       created_at TEXT NOT NULL DEFAULT (datetime('now'))
     );
     INSERT INTO glucose_readings_neu(id,user_id,measured_at,mg_dl,unit,occasion,note,meal_role,plan_item_id,recipe_id,meal_title,meal_source,created_at)
       SELECT id,1,measured_at,mg_dl,unit,occasion,note,meal_role,plan_item_id,recipe_id,meal_title,meal_source,created_at FROM glucose_readings;
     DROP TABLE glucose_readings;
     ALTER TABLE glucose_readings_neu RENAME TO glucose_readings;
     CREATE INDEX idx_glucose_user_time ON glucose_readings(user_id, measured_at);
     DROP TABLE plan_items_alt;
     DROP TABLE plans_alt;
     CREATE INDEX idx_plans_user_week ON plans(user_id, week_start);

     CREATE TABLE shopping_checks_neu (
       user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
       week_start TEXT NOT NULL,
       item_key TEXT NOT NULL,
       checked INTEGER NOT NULL DEFAULT 0 CHECK (checked IN (0,1)),
       updated_at TEXT NOT NULL DEFAULT (datetime('now')),
       PRIMARY KEY (user_id, week_start, item_key)
     );
     INSERT INTO shopping_checks_neu(user_id,week_start,item_key,checked,updated_at)
       SELECT 1,week_start,item_key,checked,updated_at FROM shopping_checks;
     DROP TABLE shopping_checks;
     ALTER TABLE shopping_checks_neu RENAME TO shopping_checks;`);
  },
  // 16: Indizes für die Nutzertrennung, die bereits mit V3 eingeführte Tabellen nachziehen können.
  `CREATE INDEX IF NOT EXISTS idx_day_extras_user_date ON day_extras(user_id, date);
   CREATE INDEX IF NOT EXISTS idx_glucose_user_time ON glucose_readings(user_id, measured_at);
   CREATE INDEX IF NOT EXISTS idx_glucose_adjustments_user_created ON glucose_adjustments(user_id, created_at);`,
  // 17: Profilpräferenzen ergänzen. NULL im Katalog steht für fehlende Allergenangaben.
  `UPDATE user_profiles
     SET data_json = json_insert(data_json, '$.allergies', json('[]'), '$.dislikes', json('[]'), '$.conditions', json('[]'))
     WHERE CASE WHEN json_valid(data_json) THEN json_type(data_json) = 'object' ELSE 0 END;
   ALTER TABLE recipes ADD COLUMN allergens_json TEXT;
   ALTER TABLE products ADD COLUMN allergens_json TEXT;`,
  // 18: Bestehende Tagebucheinträge gelten weiterhin als gegessen.
  `ALTER TABLE nutrition_entries ADD COLUMN status TEXT NOT NULL DEFAULT 'eaten'
     CHECK (status IN ('planned', 'eaten'));`,
  // 19: Salz in Gramm je Eintrag. Altbestände haben keinen historischen Salz-Snapshot.
  `ALTER TABLE nutrition_entries ADD COLUMN salt REAL CHECK (salt >= 0);
   ALTER TABLE custom_foods ADD COLUMN salt REAL CHECK (salt >= 0);`,
  // 20: Trinken. Eine Zeile je Zugabe, der Tagesstand ist die Summe.
  `CREATE TABLE water_entries (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     date TEXT NOT NULL,
     ml INTEGER NOT NULL CHECK (ml > 0 AND ml <= 5000),
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE INDEX idx_water_user_date ON water_entries(user_id, date);`,
  // 21: Trinken darf auch wieder abgezogen werden; negative Zeilen sind Korrekturen.
  `DROP INDEX IF EXISTS idx_water_user_date;
   ALTER TABLE water_entries RENAME TO water_entries_alt;
   CREATE TABLE water_entries (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     date TEXT NOT NULL,
     ml INTEGER NOT NULL CHECK (ml <> 0 AND ml BETWEEN -5000 AND 5000),
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   INSERT INTO water_entries(id, user_id, date, ml, created_at)
     SELECT id, user_id, date, ml, created_at FROM water_entries_alt;
   DROP TABLE water_entries_alt;
   CREATE INDEX idx_water_user_date ON water_entries(user_id, date);`,
  // 22: Nährwerte dürfen fehlen. Was das Etikett nicht hergibt, bleibt NULL statt 0 — sonst
  // stünde ein fehlender Wert als „0 kcal" in Listen und Summen.
  (db) => {
    db.exec(`CREATE TABLE products_neu (
       id INTEGER PRIMARY KEY,
       barcode TEXT NOT NULL UNIQUE,
       name TEXT NOT NULL,
       brand TEXT NOT NULL DEFAULT '',
       store TEXT,
       ingredient_key TEXT,
       pack_amount REAL,
       pack_unit TEXT,
       kcal REAL,
       carbs REAL,
       sugar REAL,
       protein REAL,
       fat REAL,
       fiber REAL,
       salt REAL,
       image TEXT,
       image_source TEXT,
       image_url_remote TEXT,
       license TEXT,
       source TEXT,
       as_of TEXT,
       nutriscore TEXT,
       categories TEXT,
       last_modified INTEGER,
       allergens_json TEXT
     );
     INSERT INTO products_neu(id,barcode,name,brand,store,ingredient_key,pack_amount,pack_unit,kcal,carbs,sugar,protein,fat,fiber,salt,
        image,image_source,image_url_remote,license,source,as_of,nutriscore,categories,last_modified,allergens_json)
       SELECT id,barcode,name,brand,store,ingredient_key,pack_amount,pack_unit,kcal,carbs,sugar,protein,fat,fiber,salt,
        image,image_source,image_url_remote,license,source,as_of,nutriscore,categories,last_modified,allergens_json
       FROM products ORDER BY id;
     DROP TABLE products;
     ALTER TABLE products_neu RENAME TO products;
     CREATE INDEX idx_products_ingredient ON products(ingredient_key);
     CREATE INDEX idx_products_list ON products((source IS 'off-export'), name COLLATE NOCASE);`);
    // Die Volltext-Trigger verschwanden mit der alten Tabelle: neu anlegen und Index neu aufbauen.
    if (!db.prepare(`SELECT 1 FROM sqlite_master WHERE name = 'products_fts'`).get()) return;
    db.exec(`CREATE TRIGGER products_fts_ai AFTER INSERT ON products BEGIN
         INSERT INTO products_fts(rowid, name, brand) VALUES (new.id, new.name, new.brand); END;
       CREATE TRIGGER products_fts_ad AFTER DELETE ON products BEGIN
         INSERT INTO products_fts(products_fts, rowid, name, brand) VALUES ('delete', old.id, old.name, old.brand); END;
       CREATE TRIGGER products_fts_au AFTER UPDATE OF name, brand ON products BEGIN
         INSERT INTO products_fts(products_fts, rowid, name, brand) VALUES ('delete', old.id, old.name, old.brand);
         INSERT INTO products_fts(rowid, name, brand) VALUES (new.id, new.name, new.brand); END;`);
    db.exec(`INSERT INTO products_fts(products_fts) VALUES ('rebuild')`);
  },
  // Migration 5: Familien für gleiche Ware mit mehreren Etiketten (Waagencodes, zweite EAN).
  (db) => ensureVariantTable(db),
  // Migration 6: KI-Gedächtnis — weiche Notizen, die der Chat sich über den Benutzer merkt.
  `CREATE TABLE IF NOT EXISTS ai_memory (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     text TEXT NOT NULL,
     art TEXT NOT NULL DEFAULT 'notiz',
     quelle TEXT NOT NULL DEFAULT 'selbst',
     aktiv INTEGER NOT NULL DEFAULT 1,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE INDEX IF NOT EXISTS idx_ai_memory_aktiv ON ai_memory(aktiv);`,
  // Migration 7: Tageszähler für Chat-Anfragen. Eine Zeile je Datum, Reset um Mitternacht.
  `CREATE TABLE IF NOT EXISTS chat_nutzung (
     datum TEXT PRIMARY KEY,
     anzahl INTEGER NOT NULL DEFAULT 0
   );`,
  // Migration 8: Eigene Rezepte liegen in der persönlichen Datenbank, der Katalog bleibt lesend.
  // Die Rezept-IDs der eigenen Rezepte bekommen einen festen Versatz, damit sie nicht mit Katalog-IDs kollidieren.
  (db) => db.exec(EIGENE_REZEPTE_DDL),
  // 27: Rezept-Schwierigkeit. In Katalogdatenbanken ist `recipes` nur eine TEMP VIEW;
  // dort wird die Spalte vom Katalog geliefert. In einer eigenständigen Test-/Alt-DB
  // fehlte sie bisher, obwohl saveRecipe sie schreibt.
  (db) => {
    const tabelle = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='recipes'").get();
    if (!tabelle) return;
    const spalten = db.prepare('PRAGMA table_info(recipes)').all().map((c) => String(c.name));
    if (!spalten.includes('schwierigkeit')) db.exec('ALTER TABLE recipes ADD COLUMN schwierigkeit TEXT');
  },
  // 28: Einheitliche Werte-Listen für `werte_lesen`: Kategorien-Registry plus
  // generischer Speicher für neue einfache Listen.
  (db) => werteSchema(db),
  // 29: Gewicht aus dem Profil in weight_entries überführen, Ziele/Tracking nach
  // settings.goals verschieben und die Altfelder aus dem Profil entfernen.
  // Bestehende Gewichtseinträge werden nie überschrieben.
  (db) => {
    const tabelle = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='user_profiles'").get();
    if (!tabelle) return;
    const legacy = db.prepare("SELECT value FROM settings WHERE key='profile'").get()?.value;
    const rows = db.prepare('SELECT user_id, data_json, updated_at FROM user_profiles').all();
    const goalsRow = db.prepare("SELECT value FROM settings WHERE key='goals'").get();
    let goals = {};
    try { goals = JSON.parse(goalsRow?.value ?? '{}') || {}; } catch { goals = {}; }
    const heute = new Date().toISOString().slice(0, 10);
    for (const row of rows) {
      let p = {};
      try { const roh = JSON.parse(row.data_json); if (roh && typeof roh === 'object' && !Array.isArray(roh)) p = roh; } catch { p = {}; }
      if (!Object.keys(p).length && Number(row.user_id) === 1 && legacy) {
        try { const roh = JSON.parse(legacy); if (roh && typeof roh === 'object' && !Array.isArray(roh)) p = roh; } catch { p = {}; }
      }
      const gewicht = Number(p.weight_kg);
      if (Number.isFinite(gewicht) && gewicht >= 25 && gewicht <= 400) {
        const rohDatum = typeof row.updated_at === 'string' ? row.updated_at.slice(0, 10) : heute;
        const datum = /^\d{4}-\d{2}-\d{2}$/.test(rohDatum) ? rohDatum : heute;
        db.prepare(`INSERT OR IGNORE INTO weight_entries(user_id,date,weight_kg,created_at)
          VALUES (?,?,?,datetime('now'))`).run(Number(row.user_id), datum, gewicht);
      }
      if (!goals.target_weight_kg && Number.isFinite(Number(p.target_weight_kg))) goals.target_weight_kg = Number(p.target_weight_kg);
      if (!goals.target_kcal && Number(p.target_kcal) === 1800) goals.target_kcal = 1800;
      if (goals.weight_tracking == null && typeof p.weight_tracking === 'boolean') goals.weight_tracking = p.weight_tracking;
      if (goals.activity_in_budget == null && typeof p.activity_in_budget === 'boolean') goals.activity_in_budget = p.activity_in_budget;
      for (const key of ['weight_kg', 'target_weight_kg', 'target_kcal', 'weight_tracking', 'activity_in_budget', 'schritte', 'tonfall']) delete p[key];
      db.prepare('UPDATE user_profiles SET data_json=? WHERE user_id=?').run(JSON.stringify(p), Number(row.user_id));
    }
    db.prepare(`INSERT INTO settings(key,value) VALUES ('goals',?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(JSON.stringify(goals));
    // Die alte Profilzeile war nur noch Kompatibilitätsquelle; jetzt gibt es user_profiles.
    db.prepare("DELETE FROM settings WHERE key='profile'").run();
  },
  // 30: Vorrat und manuelle Einkaufsliste in der persönlichen Datenbank.
  // Die plan-abgeleitete Einkaufsliste samt Häkchen bleibt in shopping_checks.
  (db) => db.exec(`
    CREATE TABLE IF NOT EXISTS pantry_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      amount REAL,
      unit TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS shopping_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      amount REAL,
      unit TEXT,
      checked INTEGER NOT NULL DEFAULT 0 CHECK (checked IN (0,1)),
      source TEXT NOT NULL DEFAULT 'manuell',
      plan_item_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_shopping_items_checked ON shopping_items(checked);
  `),
  `CREATE TABLE android_import (
    device TEXT NOT NULL,
    source_table TEXT NOT NULL,
    local_id TEXT NOT NULL,
    server_id TEXT NOT NULL,
    checksum TEXT NOT NULL,
    PRIMARY KEY (device, source_table, local_id)
  ) WITHOUT ROWID;`,
  // 30: Tageszeit-Slot für Blutzucker (morgens/mittags/abends/spaet), unabhängig von der Uhrzeit.
  (db) => {
    const spalten = db.prepare('PRAGMA table_info(glucose_readings)').all().map((c) => String(c.name));
    if (!spalten.includes('slot')) db.exec('ALTER TABLE glucose_readings ADD COLUMN slot TEXT');
    db.exec(`UPDATE glucose_readings SET slot = CASE
      WHEN CAST(substr(measured_at,12,2) AS INTEGER) < 11 THEN 'morgens'
      WHEN CAST(substr(measured_at,12,2) AS INTEGER) < 15 THEN 'mittags'
      WHEN CAST(substr(measured_at,12,2) AS INTEGER) < 22 THEN 'abends'
      ELSE 'spaet' END
      WHERE slot IS NULL AND length(measured_at) >= 13`);
  },
];

const ANDROID_IMPORT_VERSION = MIGRATIONS.length;

const ftsCache = new WeakMap();
// Gibt es den FTS5-Index für Produkte? (Fallback LIKE, falls SQLite ohne FTS5 gebaut ist.)
export function hasProductFts(db) {
  if (!ftsCache.has(db)) {
    let nutzbar = false;
    try {
      // Entscheidend ist, dass die FTS-Tabelle abfragbar ist, nicht ob sie
      // schon Zeilen enthält: Eine frische DB ist leer und soll nach dem
      // Import trotzdem die FTS-Suche nutzen.
      db.prepare('SELECT COUNT(*) AS n FROM products_fts').get();
      nutzbar = true;
    } catch { nutzbar = false; }
    ftsCache.set(db, nutzbar);
  }
  return ftsCache.get(db);
}

export const KATALOG_TABELLEN = ['recipes', 'recipe_ingredients', 'recipe_steps', 'ingredients', 'products', 'product_categories'];
// Eigene Rezepte bekommen diese ID-Verschiebung, damit sie neben den Katalog-Rezepten eindeutig bleiben.
export const EIGENE_REZEPTE_AB = 1000000;
export const FTS_TABELLEN = ['products_fts', 'products_fts_config', 'products_fts_data', 'products_fts_docsize', 'products_fts_idx'];

// Frühere Fassungen speicherten Scanprodukte je Konto. Einmalig in den gemeinsamen Katalog
// übernehmen und erst nach erfolgreicher Übernahme aus dem Konto entfernen. Eigene Scanwerte
// ergänzen dabei unvollständige OFF-Daten, überschreiben aber keine bereits geprüften Katalogdaten.
function lokaleProdukteInKatalogUebernehmen(db) {
  const produkte = db.prepare(`SELECT ${PRODUCT_FIELDS.join(', ')} FROM main.products_local`).all();
  const kategorien = db.prepare(`SELECT barcode, group_key, sub_key, source, confidence FROM main.product_categories_local`).all();
  if (!produkte.length && !kategorien.length) return;

  const vorhanden = db.prepare('SELECT * FROM katalog.products WHERE barcode=?');
  const einfuegen = db.prepare(`INSERT INTO katalog.products (${PRODUCT_FIELDS.join(', ')})
    VALUES (${PRODUCT_FIELDS.map(() => '?').join(', ')}) ON CONFLICT(barcode) DO NOTHING`);
  const ersetzen = db.prepare(`UPDATE katalog.products SET
    ${PRODUCT_FIELDS.slice(1).map(feld => `${feld}=?`).join(', ')} WHERE barcode=?`);
  const kategorieVorhanden = db.prepare('SELECT 1 FROM katalog.product_categories WHERE barcode=?');
  const kategorieEinfuegen = db.prepare(`INSERT INTO katalog.product_categories
    (barcode, group_key, sub_key, source, confidence) VALUES (?,?,?,?,?)
    ON CONFLICT(barcode) DO NOTHING`);
  const produktLoeschen = db.prepare('DELETE FROM main.products_local WHERE barcode=?');
  const kategorieLoeschen = db.prepare('DELETE FROM main.product_categories_local WHERE barcode=?');
  const saveKategorie = createProductCategorySaver(db);

  db.exec('BEGIN IMMEDIATE');
  try {
    const produktNachBarcode = new Map();
    const uebernommen = [];
    for (const produkt of produkte) {
      const barcode = String(produkt.barcode ?? '');
      if (!/^\d{6,14}$/.test(barcode) || !String(produkt.name ?? '').trim()) continue;
      const werte = PRODUCT_FIELDS.map((feld) => feld === 'brand' ? (produkt[feld] ?? '') : produkt[feld]);
      let alt = vorhanden.get(barcode);
      if (!alt) {
        einfuegen.run(...werte);
        alt = vorhanden.get(barcode);
      }
      if (alt) {
        const merged = mergeProductFields(alt, produkt);
        if (merged && productNutritionConflict(merged)) continue;
        if (merged) ersetzen.run(...PRODUCT_FIELDS.slice(1).map(feld => merged[feld] ?? null), barcode);
      }
      produktNachBarcode.set(barcode, vorhanden.get(barcode));
      uebernommen.push(barcode);
    }

    const uebernommenSet = new Set(uebernommen);
    for (const kategorie of kategorien) {
      if (!uebernommenSet.has(String(kategorie.barcode))) continue;
      if (!kategorieVorhanden.get(String(kategorie.barcode))) {
        kategorieEinfuegen.run(String(kategorie.barcode), kategorie.group_key, kategorie.sub_key,
          kategorie.source, kategorie.confidence);
      }
      kategorieLoeschen.run(String(kategorie.barcode));
    }
    for (const barcode of uebernommen) {
      if (!kategorieVorhanden.get(barcode)) saveKategorie(produktNachBarcode.get(barcode));
      produktLoeschen.run(barcode);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function openDb(path = ':memory:', optionen = {}) {
  const bestehend = path !== ':memory:' && existsSync(path);
  // Fehlt der Ordner (z. B. weil ein Konto geloescht wurde), legen wir ihn an,
  // statt mit "unable to open database file" abzubrechen.
  if (optionen.existingOnly && !bestehend) throw new Error('Die vorhandene Datenbank fehlt.');
  if (path !== ':memory:' && !optionen.existingOnly) mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA foreign_keys = ON');
    // Import und Server können gleichzeitig laufen: kurz warten statt sofort „database is locked".
    db.exec('PRAGMA busy_timeout = 5000');
    if (path !== ':memory:') {
      db.exec('PRAGMA journal_mode = WAL');
      // Speicherabbild statt Leseaufrufen je Seite: Die Produktsuche läuft bei kurzen Wörtern (< 3 Zeichen) einmal
      // über die ganze Tabelle. Mit mmap misst das auf demselben Rechner 30–40 ms statt 170–200 ms (150 000 Produkte,
      // Dateisystem ohne schnellen Seitenpuffer). 256 MiB genügen für die jetzige DB (131 MB) und wachsen nicht mit.
      db.exec('PRAGMA mmap_size = 268435456');
    }
    let v = db.prepare('PRAGMA user_version').get().user_version;
    for (; v < MIGRATIONS.length; v++) {
      if (bestehend && v + 1 === ANDROID_IMPORT_VERSION) {
        const ordner = mkdtempSync(join(dirname(path), 'vor-android-import-'));
        db.prepare('VACUUM INTO ?').run(join(ordner, 'daten.db'));
      }
      db.exec('BEGIN');
      try {
        const m = MIGRATIONS[v];
        if (typeof m === 'function') m(db); else db.exec(m);
        db.exec(`PRAGMA user_version = ${v + 1}`);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    }
    // Legacy-Tabellen bleiben für die einmalige Übernahme vorhandener Scanprodukte erhalten.
    // Neue Produkte werden ausschließlich im gemeinsamen Katalog gespeichert.
    db.exec(`
      CREATE TABLE IF NOT EXISTS main.products_local (
        id INTEGER PRIMARY KEY AUTOINCREMENT, barcode TEXT UNIQUE, name TEXT, brand TEXT, store TEXT,
        ingredient_key TEXT, pack_amount REAL, pack_unit TEXT, kcal REAL, carbs REAL, sugar REAL, protein REAL,
        fat REAL, fiber REAL, salt REAL, image TEXT, image_source TEXT, image_url_remote TEXT, license TEXT,
        source TEXT, as_of TEXT, nutriscore TEXT, categories TEXT, last_modified TEXT, allergens_json TEXT
      );
      CREATE TABLE IF NOT EXISTS main.product_categories_local (
        barcode TEXT PRIMARY KEY, group_key TEXT, sub_key TEXT, source TEXT, confidence REAL
      );
    `);
    db.exec(EIGENE_REZEPTE_DDL);

    if (optionen.katalog) {
      // Produktdaten sind kontenübergreifend. Der Katalog wird deshalb schreibbar angehängt;
      // persönliche Tagebuch-, Einstellungs- und Uploaddaten bleiben in der jeweiligen Kontodatenbank.
      const katalogPfad = String(optionen.katalog);
      // Ein frischer Klon hat keinen Katalog. Ohne ihn würde SQLite mit einer kryptischen Meldung
      // abbrechen, deshalb hier eine klare Ansage mit dem Befehl, der ihn erzeugt.
      let katalogIstDatei = false;
      try { katalogIstDatei = statSync(katalogPfad).isFile(); } catch { katalogIstDatei = false; }
      if (!katalogIstDatei) {
        // Erster Start ohne Katalogdatei: leeres Schema anlegen, der Import füllt sie danach.
        try { mkdirSync(dirname(katalogPfad), { recursive: true }); } catch { /* vorhanden */ }
        const leer = openDb(katalogPfad);
        leer.close();
      }
      const katalog = ('file:' + katalogPfad + '?mode=rw').replace(/'/g, "''");
      db.exec('PRAGMA foreign_keys = OFF');
      db.exec(`ATTACH DATABASE '${katalog}' AS katalog`);
      // Schreibzugriffe auf Katalogtabellen müssen das Schema nennen; die Views sind schreibgeschützt.
      db.katalogAngehaengt = true;
      // Ausdrücklich nur in main aufräumen: ohne Schema-Präfix sucht SQLite auch im angehängten
      // Katalog und würde dort die echten Tabellen löschen.
      for (const tabelle of FTS_TABELLEN) {
        try { db.exec(`DROP TABLE IF EXISTS main."${tabelle}"`); } catch { /* FTS-Modul im Container nicht verfügbar */ }
      }
      for (const tabelle of KATALOG_TABELLEN) {
        db.exec(`DROP TABLE IF EXISTS main."${tabelle}"`);
      }
      for (const tabelle of KATALOG_TABELLEN) {
        if (tabelle === 'recipes' || tabelle === 'recipe_ingredients' || tabelle === 'recipe_steps') continue;
        if (tabelle === 'products' || tabelle === 'product_categories') {
          db.exec(`CREATE TEMP VIEW ${tabelle} AS
            SELECT * FROM main.${tabelle}_local lokal WHERE NOT EXISTS
              (SELECT 1 FROM katalog.${tabelle} gemeinsam WHERE gemeinsam.barcode=lokal.barcode)
            UNION ALL SELECT * FROM katalog.${tabelle}`);
          continue;
        }
        db.exec(`CREATE TEMP VIEW ${tabelle} AS SELECT * FROM katalog.${tabelle}`);
      }
      // Altbestände aus der Zeit der Kontotrennung jetzt sicher in den gemeinsamen Katalog übernehmen.
      lokaleProdukteInKatalogUebernehmen(db);

      // Rezepte: Katalog plus eigene Rezepte, nach außen eine gemeinsame Sicht mit ID-Versatz.
      const spalten = (schema, name) => db.prepare(`pragma ${schema}.table_info(${name})`).all().map((c) => String(c.name));
      const katalogSpalten = spalten('katalog', 'recipes');
      const eigeneSpalten = new Set(spalten('main', 'eigene_rezepte'));
      // Die Sicht muss alle Katalogspalten führen. Eigene Rezepte haben nicht jede davon
      // (z. B. allergens_json) — fehlende kommen als NULL mit, sonst bricht jede Abfrage darauf.
      const katalogTeil = katalogSpalten.map((c) => `"${c}"`).join(', ');
      const eigenTeil = katalogSpalten.map((c) => {
        if (c === 'id') return `id + ${EIGENE_REZEPTE_AB} AS id`;
        return eigeneSpalten.has(c) ? `"${c}"` : `NULL AS "${c}"`;
      }).join(', ');
      db.exec(`CREATE TEMP VIEW recipes AS SELECT ${katalogTeil} FROM katalog.recipes
        UNION ALL SELECT ${eigenTeil} FROM main.eigene_rezepte`);
      const zutatenSpalten = spalten('katalog', 'recipe_ingredients');
      const eigeneZutaten = new Set(spalten('main', 'eigene_rezept_zutaten'));
      db.exec(`CREATE TEMP VIEW recipe_ingredients AS
        SELECT ${zutatenSpalten.map((c) => `"${c}"`).join(', ')} FROM katalog.recipe_ingredients
        UNION ALL SELECT ${zutatenSpalten.map((c) => {
          if (c === 'recipe_id') return `recipe_id + ${EIGENE_REZEPTE_AB} AS recipe_id`;
          return eigeneZutaten.has(c) ? `"${c}"` : `NULL AS "${c}"`;
        }).join(', ')}
        FROM main.eigene_rezept_zutaten`);
      const schrittSpalten = spalten('katalog', 'recipe_steps');
      const eigeneSchritte = new Set(spalten('main', 'eigene_rezept_schritte'));
      db.exec(`CREATE TEMP VIEW recipe_steps AS
        SELECT ${schrittSpalten.map((c) => `"${c}"`).join(', ')} FROM katalog.recipe_steps
        UNION ALL SELECT ${schrittSpalten.map((c) => {
          if (c === 'recipe_id') return `recipe_id + ${EIGENE_REZEPTE_AB} AS recipe_id`;
          return eigeneSchritte.has(c) ? `"${c}"` : `NULL AS "${c}"`;
        }).join(', ')}
        FROM main.eigene_rezept_schritte`);
      db.katalogModus = true;
      // Fremdschlüssel bleiben aus: Sie zeigen teils auf Katalogtabellen (z. B. recipes),
      // die nur noch als angehängte Lese-Datenbank und TEMP-View existieren. SQLite löst
      // Fremdschlüssel im Schema von main auf und würde jedes INSERT dort abbrechen.
      db.exec('PRAGMA foreign_keys = OFF');
    }
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
