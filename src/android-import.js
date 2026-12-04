import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { HttpError } from './recipes.js';
import { EIGENE_REZEPTE_AB } from './db.js';
import { ensureNotizen } from './notizen.js';
import { ensureSchritte } from './schritte.js';

const TABLES = {
  custom_foods: 'name brand kcal carbs protein fat fiber sugar salt serving_amount serving_unit serving_grams created_at updated_at',
  nutrition_entries: 'date time role source_type source_id title amount unit grams preparation nutrition_json kcal carbs protein fat fiber sugar salt estimated photo_ref created_at updated_at status',
  weight_entries: 'date weight_kg body_fat_pct note created_at',
  water_entries: 'date ml created_at',
  day_notes: 'date text updated_at',
  steps: 'date steps note created_at updated_at',
  recipes: 'title category role prep_min servings kcal carbs protein fat nutrition_source tolerance_note slug image image_author image_license image_source tags source_name source_url text_license text_authors adapted image_ai schwierigkeit created_at updated_at',
  recipe_ingredients: 'pos name amount unit ingredient_key',
  recipe_steps: 'pos text',
};

const importError = (status, text) => { throw new HttpError(status, text); };
const hash = (value) => createHash('sha256').update(value).digest('hex');
const recordId = (value) => Number.isSafeInteger(value) && value > 0;
const key = (value) => typeof value === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(value);
const object = (value) => value && !Array.isArray(value) && typeof value === 'object';
const populated = (value) => value != null && value !== '' && (typeof value !== 'object' || Object.keys(value).length > 0);

function insert(db, table, fields) {
  const columns = Object.keys(fields);
  return Number(db.prepare(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`)
    .run(...Object.values(fields)).lastInsertRowid);
}

function rowFields(table, row) {
  return Object.fromEntries(TABLES[table].split(' ').filter(column => Object.hasOwn(row, column))
    .map(column => {
      const value = row[column];
      if (value !== null && typeof value !== 'string' && !Number.isFinite(value)) importError(400, 'Ungültiger Feldwert');
      return [column, value];
    }));
}

function readJson(value) {
  try { return JSON.parse(value ?? '{}'); }
  catch { return importError(400, 'Ungültige JSON-Daten im Altbestand'); }
}

function photoRecord(payload, pfade) {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(payload.data ?? '');
  if (!match) importError(400, 'Ungültige Fotodatei');
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > 12 * 1024 * 1024) importError(413, 'Ungültige Fotogröße');
  const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[match[1]];
  const name = `android-${hash(buffer)}.${extension}`;
  mkdirSync(pfade.medien, { recursive: true });
  const file = join(pfade.medien, name);
  if (!existsSync(file)) {
    const temporary = join(pfade.medien, `.android-${randomUUID()}.part`);
    writeFileSync(temporary, buffer, { flag: 'wx' });
    renameSync(temporary, file);
  }
  if (hash(readFileSync(file)) !== hash(buffer)) importError(409, 'Die Fotodatei stimmt nicht mit der Sicherung überein');
  return name;
}

function target(db, table, row, ctx, lookup, keyPrefix) {
  const user = ctx.userId;
  if (table === 'photos') return photoRecord(row, ctx.pfade);
  if (table === 'users') return user;
  if (table === 'user_profiles') {
    const parsed = readJson(row.data_json);
    if (!object(parsed)) importError(400, 'Ungültige Profildaten');
    const diabetes = Number(row.diabetes_enabled === 1);
    const previous = db.prepare('SELECT data_json, diabetes_enabled FROM user_profiles WHERE user_id = ?').get(user);
    const existing = readJson(previous?.data_json);
    const values = new Map(Object.entries(existing));
    for (const [field, value] of Object.entries(parsed)) {
      const current = values.get(field);
      if (populated(value) && populated(current) && !isDeepStrictEqual(value, current)) {
        importError(409, 'Das Konto hat bereits andere Profildaten');
      }
      if (populated(value) || !values.has(field)) values.set(field, value);
    }
    db.prepare('INSERT INTO user_profiles(user_id, data_json, diabetes_enabled) VALUES (?, ?, ?) '
      + 'ON CONFLICT(user_id) DO UPDATE SET data_json = excluded.data_json, diabetes_enabled = excluded.diabetes_enabled')
      .run(user, JSON.stringify(Object.fromEntries(values)), Math.max(diabetes, previous?.diabetes_enabled ?? 0));
    return user;
  }
  if (table === 'settings') {
    if (!['goals', 'ui', 'current_user_id'].includes(row.key) || typeof row.value !== 'string') importError(400, 'Ungültige Einstellung');
    // Kontozuordnungen aus dem Altbestand dürfen die Serveranmeldung nicht ändern.
    if (row.key !== 'current_user_id') {
      const existing = db.prepare('SELECT value FROM settings WHERE key = ?').get(row.key)?.value;
      if (existing == null || existing === '{}') {
        db.prepare('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
          .run(row.key, row.value);
      } else if (row.value !== '{}' && existing !== row.value) importError(409, 'Das Konto hat bereits andere Einstellungen');
    }
    return row.key;
  }
  if (table === 'recipe_ratings') {
    const recipe = lookup('recipes', row.recipe_id);
    if (row.rating !== 1 && row.rating !== -1) importError(400, 'Ungültige Rezeptbewertung');
    const previous = db.prepare('SELECT rating FROM recipe_ratings WHERE user_id = ? AND recipe_id = ?').get(user, Number(recipe));
    if (previous && previous.rating !== row.rating) importError(409, 'Das Konto hat das Rezept bereits anders bewertet');
    db.prepare('INSERT INTO recipe_ratings(user_id, recipe_id, rating) VALUES (?, ?, ?) ON CONFLICT DO NOTHING')
      .run(user, Number(recipe), row.rating);
    return recipe;
  }

  const fields = rowFields(table, row);
  if (table === 'recipes') {
    if (row.catalogue === true && typeof fields.slug === 'string') {
      const catalogue = db.katalogModus && db.prepare('SELECT id FROM katalog.recipes WHERE slug = ?').get(fields.slug);
      if (catalogue) return catalogue.id;
    }
    if (fields.slug) fields.slug = `${keyPrefix}-${row.id}`;
    if (row.photo) fields.image = `/medien/${lookup('photos', row.photo)}`;
    const id = insert(db, db.katalogModus ? 'eigene_rezepte' : 'recipes', fields);
    return db.katalogModus ? id + EIGENE_REZEPTE_AB : id;
  }
  if (table === 'recipe_ingredients' || table === 'recipe_steps') {
    const recipe = Number(lookup('recipes', row.recipe_id));
    if (row.catalogue === true && recipe < EIGENE_REZEPTE_AB && db.katalogModus) return recipe;
    const ownTable = table === 'recipe_ingredients' ? 'eigene_rezept_zutaten' : 'eigene_rezept_schritte';
    return insert(db, db.katalogModus ? ownTable : table, {
      ...fields, recipe_id: db.katalogModus ? recipe - EIGENE_REZEPTE_AB : recipe,
    });
  }
  if (['custom_foods', 'nutrition_entries', 'weight_entries', 'water_entries'].includes(table)) fields.user_id = user;
  if (table === 'nutrition_entries') {
    if (fields.source_type === 'custom' || fields.source_type === 'recipe') {
      fields.source_id = lookup(fields.source_type === 'custom' ? 'custom_foods' : 'recipes', Number(fields.source_id), false);
    }
    const snapshot = readJson(fields.nutrition_json);
    if (!object(snapshot)) importError(400, 'Ungültiger Nährwert-Snapshot');
    if (row.photo) snapshot.foto = lookup('photos', row.photo);
    fields.nutrition_json = JSON.stringify(snapshot);
  }
  if (table === 'day_notes') ensureNotizen(db);
  if (table === 'steps') ensureSchritte(db);
  if (table === 'day_notes' || table === 'steps' || table === 'weight_entries') {
    const previous = table === 'weight_entries'
      ? db.prepare('SELECT * FROM weight_entries WHERE date = ? AND user_id = ?').get(fields.date, user)
      : db.prepare(`SELECT * FROM ${table} WHERE date = ?`).get(fields.date);
    if (previous) {
      if (Object.entries(fields).every(([column, value]) => /_at$/.test(column) || previous[column] === value)) {
        return previous.id ?? fields.date;
      }
      importError(409, 'Das Konto enthält für dieses Datum bereits einen anderen Eintrag');
    }
  }
  return insert(db, table, fields);
}

export function importAndroidRecord(db, body, ctx) {
  if (!ctx.konto || !ctx.pfade || body?.account !== String(ctx.konto.id)) importError(403, 'Bitte zuerst am Zielkonto anmelden');
  const { device, table, localId, row } = body;
  const known = Object.hasOwn(TABLES, table) || ['users', 'user_profiles', 'settings', 'photos', 'recipe_ratings'].includes(table);
  if (!key(device) || !key(localId) || !known || !object(row)) importError(400, 'Ungültiger Android-Import');

  const checksum = hash(JSON.stringify(row));
  db.exec('BEGIN IMMEDIATE');
  try {
    const receipt = db.prepare('SELECT server_id, checksum FROM android_import WHERE device = ? AND source_table = ? AND local_id = ?');
    const previous = receipt.get(device, table, localId);
    if (previous && previous.checksum !== checksum) importError(409, 'Ein Datensatz mit dieser Kennung wurde bereits übernommen');
    const lookup = (source, id, required = true) => {
      const linked = (source === 'photos' ? key(id) : recordId(id)) && receipt.get(device, source, String(id));
      if (!linked && required) importError(409, 'Eine referenzierte Zeile fehlt in der Sicherung');
      return linked ? linked.server_id : null;
    };
    if (!previous) {
      const serverId = target(db, table, row, ctx, lookup, `android-${hash(device).slice(0, 12)}`);
      db.prepare('INSERT INTO android_import(device, source_table, local_id, server_id, checksum) VALUES (?, ?, ?, ?, ?)')
        .run(device, table, localId, String(serverId), checksum);
    }
    db.exec('COMMIT');
    return { confirmed: true, localId };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
