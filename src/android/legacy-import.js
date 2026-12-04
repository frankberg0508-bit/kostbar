import initSqlJs from 'sql.js';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { registerPlugin } from '@capacitor/core';
import { createDbAdapter } from './db.js';
import { RECIPES } from './seed.generated.js';

const exportPlugin = registerPlugin('LegacyExport');
const backupPath = 'android-import/backup.json';
const directory = Directory.Data;
const text = { directory, encoding: Encoding.UTF8 };
const tables = ['users', 'user_profiles', 'settings', 'custom_foods', 'nutrition_entries', 'weight_entries', 'water_entries',
  'day_notes', 'steps', 'recipes', 'recipe_ingredients', 'recipe_steps', 'recipe_ratings', 'ingredients', 'products'];
const photoTypes = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const missing = (error) => /does not exist|not found|no such file/i.test(error?.message ?? '');

async function read(path, options = { directory }) {
  try { return (await Filesystem.readFile({ path, ...options })).data; }
  catch (error) { if (missing(error)) return null; throw error; }
}

function photoName(value) {
  if (typeof value !== 'string' || !value) return null;
  const name = value.split('/').at(-1);
  return /^[a-zA-Z0-9._-]+\.(?:jpe?g|png|webp)$/i.test(name) ? name : null;
}

async function copyLegacyData() {
  const bytes = await read('kostbar.sqlite');
  if (bytes === null) return null;
  const SQL = await initSqlJs({ locateFile: (name) => `/android/${name}` });
  const db = createDbAdapter(SQL, Uint8Array.from(atob(bytes), (character) => character.charCodeAt(0)));
  let data;
  try {
    db.exec('PRAGMA query_only = ON');
    const names = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(({ name }) => name));
    if (!names.has('users') || !names.has('nutrition_entries')) throw new Error('Die frühere Android-Datenbank hat ein unbekanntes Format.');
    data = Object.fromEntries(tables.map(table => [table, names.has(table) ? db.prepare(`SELECT * FROM ${table}`).all() : []]));
  } finally { db.close(); }

  let list = [];
  try { list = (await Filesystem.readdir({ path: 'fotos', directory })).files; }
  catch (error) { if (!missing(error)) throw error; }
  const photos = {};
  for (const entry of list) {
    const name = photoName(entry.name);
    if (!name || entry.type !== 'file') continue;
    const base64 = await read(`fotos/${name}`);
    if (base64 == null) throw new Error('Eine Fotodatei konnte nicht gesichert werden.');
    photos[name] = `data:${photoTypes[name.split('.').at(-1).toLowerCase()]};base64,${base64}`;
  }
  return { version: 1, device: crypto.randomUUID(), created: new Date().toISOString(), tables: data, photos };
}

export async function legacyBackup() {
  const saved = await read(backupPath, text);
  if (saved !== null) return JSON.parse(saved);
  const backup = await copyLegacyData();
  if (!backup) return null;
  const staging = `android-import/backup-${backup.device}.json`;
  await Filesystem.writeFile({ ...text, path: staging, data: JSON.stringify(backup), recursive: true });
  await Filesystem.rename({ from: staging, to: backupPath, directory });
  return backup;
}

export function exportLegacyBackup() {
  return exportPlugin.save();
}

function progressPath(userId) { return `android-import/progress-${userId}.jsonl`; }

export async function legacyProgress(userId) {
  const raw = await read(progressPath(userId), text);
  if (raw === null) return { account: null, confirmed: 0, finished: false };
  const [first, ...rest] = raw.trim().split('\n');
  const { account } = JSON.parse(first);
  const completed = rest.map(line => Number(line)).filter(Number.isSafeInteger);
  return { account, confirmed: Math.max(0, ...completed), finished: rest.includes('done') };
}

function legacyPhoto(value, backup, required = false) {
  const name = photoName(value);
  if (name && Object.hasOwn(backup.photos, name)) return name;
  if (required && value) throw new Error('Ein referenziertes Tagebuchfoto fehlt in der Sicherung.');
  return null;
}

export function legacyRecords(backup, userId) {
  const data = backup.tables;
  const selected = data.users.find(row => row.id === userId);
  if (!selected) throw new Error('Das lokale Profil fehlt.');
  const globalOwner = Number(data.settings.find(row => row.key === 'current_user_id')?.value ?? data.users[0]?.id);
  const global = userId === globalOwner;
  const records = [];
  const photos = new Set();
  function add(table, id, row) { records.push({ table, localId: String(id), row }); }
  function addPhoto(photo) {
    if (!photo || photos.has(photo)) return;
    photos.add(photo);
    add('photos', photo, { data: backup.photos[photo] });
  }
  const entries = data.nutrition_entries.filter(row => row.user_id === userId);
  const rated = data.recipe_ratings.filter(row => row.user_id === userId);
  const catalogSlugs = new Set(RECIPES.filter(row => row.source_name === 'katalog').map(row => row.slug));
  const recipeLinks = new Set([...entries.filter(row => row.source_type === 'recipe').map(row => Number(row.source_id)),
    ...rated.map(row => row.recipe_id)]);
  const importedRecipeIds = new Set();
  const catalogueIds = new Set();
  add('users', selected.id, selected);
  for (const row of data.user_profiles) if (row.user_id === userId) add('user_profiles', row.user_id, row);
  for (const row of data.custom_foods) if (row.user_id === userId) add('custom_foods', row.id, row);
  if (global) {
    for (const row of data.settings) if (['current_user_id', 'goals', 'ui'].includes(row.key)) add('settings', row.key, row);
    for (const row of data.day_notes) add('day_notes', row.date, row);
    for (const row of data.steps) add('steps', row.id, row);
  }
  for (const row of data.recipes) {
    const catalogue = row.source_name === 'katalog' && catalogSlugs.has(row.slug) && row.created_at === row.updated_at;
    if (catalogue ? !recipeLinks.has(row.id) : !global && !recipeLinks.has(row.id)) continue;
    const photo = legacyPhoto(row.image, backup);
    addPhoto(photo);
    add('recipes', row.id, { ...row, catalogue, photo });
    importedRecipeIds.add(row.id);
    if (catalogue) catalogueIds.add(row.id);
  }
  for (const table of ['recipe_ingredients', 'recipe_steps']) {
    for (const row of data[table]) if (importedRecipeIds.has(row.recipe_id)) {
      add(table, row.id, { ...row, catalogue: catalogueIds.has(row.recipe_id) });
    }
  }
  for (const row of rated) add('recipe_ratings', `${row.user_id}:${row.recipe_id}`, row);
  for (const row of entries) {
    const value = row.photo_ref || JSON.parse(row.nutrition_json || '{}')?.foto;
    const photo = legacyPhoto(value, backup, true);
    addPhoto(photo);
    add('nutrition_entries', row.id, { ...row, photo });
  }
  for (const table of ['weight_entries', 'water_entries']) {
    for (const row of data[table]) if (row.user_id === userId) add(table, row.id, row);
  }
  return records;
}

export async function migrateLegacy(backup, userId, account, onProgress) {
  const records = legacyRecords(backup, userId);
  const progress = await legacyProgress(userId);
  if (progress.account && progress.account !== account) throw new Error('Dieses lokale Profil ist bereits einem anderen Konto zugeordnet.');
  if (progress.finished) return;
  const path = progressPath(userId);
  if (!progress.account) await Filesystem.writeFile({ ...text, path, data: `${JSON.stringify({ account })}\n` });
  onProgress(progress.confirmed, records.length);
  for (let index = progress.confirmed; index < records.length; index++) {
    const record = records[index];
    const response = await fetch('/api/android/import', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...record, account, device: backup.device }),
    });
    const reply = await response.json().catch(() => ({}));
    if (!response.ok || !reply.confirmed || reply.localId !== record.localId) {
      throw new Error(reply.error ?? 'Der Server hat den Datensatz noch nicht bestätigt.');
    }
    await Filesystem.appendFile({ ...text, path, data: `${index + 1}\n` });
    onProgress(index + 1, records.length);
  }
  await Filesystem.appendFile({ ...text, path, data: 'done\n' });
}
