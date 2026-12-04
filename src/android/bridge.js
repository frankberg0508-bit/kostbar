import initSqlJs from 'sql.js';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { LocalNotifications } from '@capacitor/local-notifications';
import { createDbAdapter } from './db.js';
import { SCHEMA_SQL } from './schema.js';
import { dayOverview } from './day-overview.js';
import { seedLokal } from './seed-local.js';
import { INGREDIENTS, RECIPES } from './seed.generated.js';
import { HttpError, createRecipe, deleteRecipe, recipeCategories, searchRecipes, updateRecipe } from '../recipes.js';
import { getTargets, profileResponse, putProfile, recipeForPerson, setRating } from '../person.js';
import { addEntry, createCustomFood, deleteEntry, searchFoods, updateEntry } from '../nutrition-diary.js';
import { nutritionStats } from '../nutrition-stats.js';
import { getSuggestions } from '../suggestions.js';
import { getWeight, putWeight, deleteWeight } from '../progress-store.js';
import { addWater, getWater, setWater, undoWater } from '../water.js';
import { getNotiz, putNotiz } from '../notizen.js';
import { deleteSchritte, putSchritte, schritteListe } from '../schritte.js';
import { settingsLesen, settingsSchreiben } from '../settings.js';
import { OffError, createOffClient, OFF_LICENSE } from '../off-client.js';
import { createOffCache, OFF_CACHE_DATEI } from './off-cache.js';
import { mergeProducts, normalizeSearchText, productFromOff, rankProducts } from './search-ranking.js';
import { validiereKarten } from './ai-drafts.js';
import { health as nativeHealth, ollama as nativeOllama } from './native-health.js';
import {
  barcodeScannen, fotoAufnehmen, fotoAusGalerie, ladeFoto, listeFotos, persistiereFoto,
} from './media.js';

const DB_DATEI = 'kostbar.sqlite';
const USER_ID = 1;

let SQL = null;
let db = null;
let offCache = null;
let start = null;
let writeChain = Promise.resolve();
let offCacheWriteChain = Promise.resolve();
let offClient = null;
let offSearchChain = Promise.resolve();
let offNextAt = 0;

const isoHeute = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

function isNotFound(error) {
  return error?.code === 'NOT_FOUND' || /not found|no such file|does not exist/i.test(String(error?.message ?? ''));
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(String(value ?? ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function dateiLesen(path = DB_DATEI) {
  try {
    const result = await Filesystem.readFile({ path, directory: Directory.Data });
    if (typeof result.data !== 'string') throw new Error('Ungültiges SQLite-Dateiformat');
    return base64ToBytes(result.data);
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

async function offCacheLesen() {
  const bytes = await dateiLesen(OFF_CACHE_DATEI);
  return createOffCache(SQL, bytes);
}

function persistNow() {
  const bytes = db.export();
  writeChain = writeChain.then(() => Filesystem.writeFile({
    path: DB_DATEI,
    data: bytesToBase64(bytes),
    directory: Directory.Data,
    recursive: true,
  }));
  return writeChain;
}

function persistOffCacheNow() {
  if (!offCache?.changed) return offCacheWriteChain;
  const bytes = offCache.export();
  offCache.markSaved();
  offCacheWriteChain = offCacheWriteChain.then(() => Filesystem.writeFile({
    path: OFF_CACHE_DATEI,
    data: bytesToBase64(bytes),
    directory: Directory.Data,
    recursive: true,
  }));
  return offCacheWriteChain;
}

async function initialisieren() {
  if (start) return start;
  start = (async () => {
    SQL = await initSqlJs({ locateFile: (datei) => `/android/${datei}` });
    const bytes = await dateiLesen();
    db = createDbAdapter(SQL, bytes);
    db.exec(SCHEMA_SQL);
    offCache = await offCacheLesen();
    offClient = createOffClient({ timeoutMs: 7000 });
    let geaendert = !bytes;
    const zutaten = db.prepare('SELECT COUNT(*) AS c FROM ingredients').get()?.c ?? 0;
    const recipes = db.prepare('SELECT COUNT(*) AS c FROM recipes').get()?.c ?? 0;
    if (!zutaten || !recipes) {
      seedLokal(db, INGREDIENTS, RECIPES);
      geaendert = true;
    } else {
      // Ältere Fassungen haben den Bildpfad nicht mitgeseedet. Bestehende Rezepte
      // bekommen ihn hier nachgezogen, ohne die Datenbank neu aufzubauen.
      const bildNachziehen = db.prepare(`UPDATE recipes SET image=?, image_author=?, image_license=?, image_source=?
        WHERE slug=? AND (image IS NULL OR image='')`);
      for (const rezept of RECIPES) {
        if (!rezept.image || !rezept.slug) continue;
        const info = bildNachziehen.run(rezept.image, rezept.image_author ?? null, rezept.image_license ?? null,
          rezept.image_source ?? null, rezept.slug);
        if (info.changes) geaendert = true;
      }
    }
    if (!settingsLesen(db, 'android_seed_done', false)) {
      settingsSchreiben(db, 'android_seed_done', true);
      geaendert = true;
    }
    if (geaendert) await persistNow();
    if (offCache.changed) await persistOffCacheNow();
  })();
  return start;
}

function kontext() {
  return { userId: USER_ID, today: isoHeute(), now: new Date() };
}

function statsForView(params = {}) {
  const ctx = kontext();
  const period = params.period ?? 'week';
  const stats = nutritionStats(db, {
    ...params,
    window: period,
    user_id: String(USER_ID),
    end: params.end ?? params.end_date ?? ctx.today,
  }, { ...ctx, userId: USER_ID, today: ctx.today });
  const targets = getTargets(db, USER_ID);
  const days = stats.series.map((day) => ({
    date: day.date,
    kcal: day.totals.kcal,
    carbs: day.totals.carbs,
    protein: day.totals.protein,
    fat: day.totals.fat,
    fiber: day.totals.fiber,
    sugar: day.totals.sugar,
    salt: day.totals.salt,
    entries: day.entry_count,
    target_kcal: targets.kcal,
    has_data: day.entry_count > 0,
  }));
  const withData = days.filter((day) => day.has_data);
  const hits = withData.filter((day) => Math.abs(day.kcal - day.target_kcal) <= day.target_kcal * 0.1).length;
  const avg = (key) => withData.length
    ? Math.round(withData.reduce((sum, day) => sum + day[key], 0) / withData.length * 10) / 10
    : 0;
  return {
    period,
    from: stats.from,
    to: stats.to,
    days,
    targets,
    aggregate: {
      avg_kcal: avg('kcal'), avg_carbs: avg('carbs'), avg_protein: avg('protein'), avg_fat: avg('fat'),
      avg_fiber: avg('fiber'), avg_sugar: avg('sugar'), avg_salt: avg('salt'),
      days_with_data: withData.length,
      target_hits: hits,
      target_days: withData.length,
      target_rate: withData.length ? hits / withData.length : null,
    },
    trend: stats.trend,
    top_foods: stats.top_foods,
    macros_share: stats.macros_share,
    by_role: stats.by_role,
  };
}

function uiWertePruefen(werte) {
  const sauber = {};
  if (!werte || typeof werte !== 'object' || Array.isArray(werte)) return sauber;
  for (const [key, wert] of Object.entries(werte)) {
    if (Object.keys(sauber).length >= 200 || !key || key.length > 64) break;
    if (typeof wert !== 'string' || wert.length > 4096) continue;
    sauber[key] = wert;
  }
  return sauber;
}

const OFF_OFFLINE_TEXT = 'Open Food Facts ist gerade nicht erreichbar. Es werden nur bereits gespeicherte Produkte gezeigt.';
const OFF_QUEUE_ABSTAND_MS = 1100;

function primaereProdukte() {
  return db.prepare(`SELECT barcode, name, brand, store, pack_amount, pack_unit, kcal, carbs, sugar, protein, fat, fiber, salt,
      image, image_url_remote, license, source, as_of, allergens_json FROM products`).all()
    .map((p) => ({ ...p, image_url: p.image_url_remote ?? null, category_label: null, category_subgroup_label: null, curated: p.source !== 'off-live', variant_count: 0 }));
}

function primaeresProdukt(barcode) {
  const p = db.prepare(`SELECT barcode, name, brand, store, pack_amount, pack_unit, kcal, carbs, sugar, protein, fat, fiber, salt,
      image, image_url_remote, license, source, as_of, allergens_json FROM products WHERE barcode = ?`).get(String(barcode));
  return p ? { ...p, image_url: p.image_url_remote ?? null, category_label: null, category_subgroup_label: null, curated: p.source !== 'off-live', variant_count: 0 } : null;
}

function produktInPrimaerCache(p) {
  const produkt = productFromOff(p);
  if (!produkt) return null;
  const vorhanden = primaeresProdukt(produkt.barcode);
  if (vorhanden) return vorhanden;
  db.prepare(`INSERT INTO products(barcode,name,brand,store,pack_amount,pack_unit,kcal,carbs,sugar,protein,fat,fiber,salt,
      image,image_url_remote,license,source,as_of,allergens_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(barcode) DO NOTHING`)
    .run(produkt.barcode, produkt.name, produkt.brand ?? '', produkt.store ?? null, produkt.pack_amount ?? null, produkt.pack_unit ?? null,
      produkt.kcal ?? null, produkt.carbs ?? null, produkt.sugar ?? null, produkt.protein ?? null, produkt.fat ?? null,
      produkt.fiber ?? null, produkt.salt ?? null, null, produkt.image_url_remote ?? null, produkt.license ?? OFF_LICENSE,
      produkt.source ?? 'off-live', produkt.as_of ?? isoHeute(), null);
  return primaeresProdukt(produkt.barcode);
}

function offProdukteCachen(items) {
  const sauber = (Array.isArray(items) ? items : []).map((p) => productFromOff(p)).filter(Boolean);
  if (sauber.length) offCache.putMany(sauber);
  return sauber;
}

async function offWarten(ms) {
  if (ms <= 0) return;
  await new Promise((fertig) => setTimeout(fertig, ms));
}

// Alle OFF-Aufrufe laufen nacheinander mit Mindestabstand. So entsteht bei
// schnellem Tippen keine unkontrollierte Parallelwelle gegen die ratenlimitierte API.
function offSuche(text, { limit = 24, page = 1 } = {}) {
  const lauf = async () => {
    await offWarten(offNextAt - Date.now());
    try {
      return await offClient.search(text, { limit, page, versuche: 2 });
    } finally {
      offNextAt = Date.now() + OFF_QUEUE_ABSTAND_MS;
    }
  };
  const ergebnis = offSearchChain.then(lauf, lauf);
  offSearchChain = ergebnis.catch(() => {});
  return ergebnis;
}

function offOnlineBereit() {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

async function produktPerBarcode(code, { today = isoHeute() } = {}) {
  const treffer = /^\d{4,20}$/.test(String(code ?? '')) ? String(code) : '';
  if (!treffer) throw new HttpError(404, 'Produkt nicht gefunden');
  const lokal = primaeresProdukt(treffer);
  if (lokal) return { ...lokal, source: lokal.source ?? 'lokal' };
  const gecacht = offCache.get(treffer);
  if (gecacht) {
    produktInPrimaerCache(gecacht);
    return { ...gecacht, source: 'off-cache' };
  }
  if (!/^\d{6,14}$/.test(treffer) || !offOnlineBereit()) throw new HttpError(404, 'Produkt nicht gefunden');
  let live;
  try {
    live = await offClient.lookup(treffer, { today });
  } catch (error) {
    if (error instanceof OffError) throw new HttpError(503, OFF_OFFLINE_TEXT);
    throw error;
  }
  if (!live?.barcode) throw new HttpError(404, 'Produkt nicht gefunden');
  offProdukteCachen([live]);
  produktInPrimaerCache(live);
  return { ...offCache.get(live.barcode), source: 'off-live' };
}

async function produktsucheAndroid(params = {}) {
  const text = String(params.q ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const limit = Math.max(1, Math.min(100, Number(params.limit) || 24));
  const page = Math.max(1, Number(params.page) || 1);
  if (!text) return { q: text, total: 0, limit, offset: 0, page: 1, pages: 0, items: [], source: 'cache' };
  if (/^\d{6,14}$/.test(text)) {
    try {
      const p = await produktPerBarcode(text);
      return { q: text, total: 1, limit, offset: 0, page: 1, pages: 1, items: [p], source: p.source };
    } catch (error) {
      if (error?.status === 404) return { q: text, total: 0, limit, offset: 0, page: 1, pages: 0, items: [], source: 'cache' };
      throw error;
    }
  }

  const lokal = mergeProducts(offCache.allForSearch(text), primaereProdukte());
  const lokalSortiert = rankProducts(lokal, text, { limit: 5000, offset: 0 });
  if (lokalSortiert.total >= Math.min(8, limit) || !offOnlineBereit()) {
    const offset = (page - 1) * limit;
    return {
      q: text, total: lokalSortiert.total, limit, offset, page, pages: Math.ceil(lokalSortiert.total / limit),
      items: lokalSortiert.items.slice(offset, offset + limit), source: 'cache',
      ...(offOnlineBereit() ? {} : { offline: true, notice: OFF_OFFLINE_TEXT }),
    };
  }

  try {
    const off = await offSuche(text, { limit: 50, page });
    const frisch = offProdukteCachen(off.items);
    const zusammen = page === 1 ? rankProducts(mergeProducts(lokal, frisch), text, { limit, offset: 0 }) : null;
    const offset = (page - 1) * limit;
    const items = page === 1 ? zusammen.items : off.items;
    const total = Math.max(off.total, zusammen?.total ?? 0);
    return {
      q: text, total, limit, offset, page, pages: Math.max(off.pages, Math.ceil(total / limit)),
      items, source: 'off-live', license: off.license ?? OFF_LICENSE,
    };
  } catch (error) {
    if (!(error instanceof OffError)) throw error;
    const offset = (page - 1) * limit;
    return {
      q: text, total: lokalSortiert.total, limit, offset, page, pages: Math.ceil(lokalSortiert.total / limit),
      items: lokalSortiert.items.slice(offset, offset + limit), source: 'cache', offline: true, notice: OFF_OFFLINE_TEXT,
    };
  }
}

async function dispatch(method, pfad, params, body) {
  const ctx = kontext();
  const diaryMatch = pfad.match(/^\/api\/diary\/(\d+)(\/foto)?$/);
  const recipeMatch = pfad.match(/^\/api\/recipes\/(\d+)(\/rating)?$/);
  const weightDelete = pfad.match(/^\/api\/progress\/weight\/(\d{4}-\d{2}-\d{2})$/);
  const productMatch = pfad.match(/^\/api\/products\/([^/]+)$/);

  if (pfad === '/api/profile') {
    if (method === 'GET') return profileResponse(db, USER_ID);
    if (method === 'PUT') return putProfile(db, body, { ...ctx, userId: USER_ID });
  }

  if (pfad === '/api/diary') {
    if (method === 'GET') return dayOverview(db, USER_ID, params.date ?? ctx.today, ctx);
    if (method === 'POST') return addEntry(db, { ...body, user_id: USER_ID }, ctx);
  }
  if (diaryMatch) {
    const id = Number(diaryMatch[1]);
    if (diaryMatch[2]) throw new HttpError(503, 'Fotos sind in dieser Offline-Fassung noch nicht verfügbar.');
    if (method === 'DELETE') return deleteEntry(db, id, { user_id: USER_ID });
    if (method === 'PATCH' || method === 'PUT') return updateEntry(db, id, body, { ...ctx, user_id: USER_ID });
  }

  if (pfad === '/api/foods') {
    if (method === 'GET') return searchFoods(db, { ...params, limit: params.limit == null || params.limit === '' ? undefined : Number(params.limit) }, ctx);
    if (method === 'POST') return createCustomFood(db, body, ctx);
  }

  if (pfad === '/api/stats' && method === 'GET') return statsForView(params);
  if (pfad === '/api/suggestions' && method === 'GET') return getSuggestions(db, params, ctx);

  if (pfad === '/api/recipes/categories' && method === 'GET') return { categories: recipeCategories(db) };
  if (pfad === '/api/recipes') {
    if (method === 'GET') return searchRecipes(db, params);
    if (method === 'POST') return createRecipe(db, body);
  }
  if (recipeMatch) {
    const id = Number(recipeMatch[1]);
    if (recipeMatch[2]) {
      if (method === 'POST') return setRating(db, id, body, USER_ID);
    } else if (method === 'GET') return recipeForPerson(db, id, params, USER_ID);
    else if (method === 'PUT') return updateRecipe(db, id, body);
    else if (method === 'DELETE') {
      if (!deleteRecipe(db, id)) throw new HttpError(404, 'Rezept nicht gefunden');
      return { ok: true };
    }
  }

  if (pfad === '/api/einstellungen') {
    if (method === 'GET') return { werte: settingsLesen(db, 'ui', {}) };
    if (method === 'PUT') {
      const werte = uiWertePruefen(body?.werte);
      settingsSchreiben(db, 'ui', werte);
      return { werte };
    }
  }

  if (pfad === '/api/progress/weight') {
    if (method === 'GET') return getWeight(db, params, { ...ctx, userId: USER_ID });
    if (method === 'POST') return putWeight(db, body, { ...ctx, userId: USER_ID });
  }
  if (weightDelete && method === 'DELETE') return deleteWeight(db, weightDelete[1], { ...ctx, userId: USER_ID });

  if (pfad === '/api/water') {
    if (method === 'GET') return getWater(db, params, ctx);
    if (method === 'POST') return addWater(db, body, ctx);
    if (method === 'PUT') return setWater(db, body, ctx);
    if (method === 'DELETE') return undoWater(db, params, ctx);
  }

  if (pfad === '/api/notizen') {
    if (method === 'GET') return getNotiz(db, params.date);
    if (method === 'PUT') return putNotiz(db, body);
  }

  if (pfad === '/api/schritte') {
    if (method === 'GET') return schritteListe(db, { von: params.von, bis: params.bis });
    if (method === 'PUT' || method === 'POST') return putSchritte(db, body);
    if (method === 'DELETE') return deleteSchritte(db, params.date);
  }

  if (pfad === '/api/konto/ich' && method === 'GET') return { email: null, aeltestes: false, konto: null };
  if (pfad === '/api/user-context' && method === 'GET') return { userId: USER_ID, users: [{ id: USER_ID, name: 'Lokal', active: true }], multiUser: false };
  if (pfad === '/api/chat/limit' && method === 'GET') return { rest: null, limit: null };
  if (pfad === '/api/chat/verlauf' && method === 'GET') return { nachrichten: [] };
  if (pfad === '/api/chat' && method === 'POST') {
    const nachrichten = (Array.isArray(body?.messages) ? body.messages : [])
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .slice(-20)
      .map((m) => ({ role: m.role, content: m.content.trim().slice(0, 4000) }))
      .filter((m) => m.content);
    if (!nachrichten.length) throw new HttpError(400, 'Bitte zuerst eine Nachricht schreiben.');
    let antwort;
    try {
      antwort = await nativeOllama.chat(nachrichten, body?.model);
    } catch (error) {
      const text = String(error?.message ?? '');
      if (/schlüssel|key|nicht hinterlegt/i.test(text)) throw new HttpError(503, 'Kein KI-Schlüssel hinterlegt. Bitte im Profil unter KI-Zugang eintragen.');
      throw new HttpError(503, 'Ollama Cloud ist nicht erreichbar. Bitte später erneut versuchen.');
    }
    const text = String(antwort?.text ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, 20000);
    if (!text.trim()) throw new HttpError(502, 'Ollama Cloud hat keine Textantwort geliefert.');
    return { antwort: text, karten: validiereKarten(text), rest: null, limit: null, source: 'ollama-cloud' };
  }
  if (pfad === '/api/off/settings') {
    if (method === 'GET') return { enabled: false, account: false, notice: 'Produkte werden in der Android-Fassung nur lokal gespeichert.' };
    if (method === 'PUT') return { enabled: false, account: false, notice: 'Teilen ist in der Android-Fassung nicht eingerichtet.' };
  }
  if (pfad === '/api/vorrat' && method === 'GET') return { vorrat: [], einkauf: [] };
  if (pfad === '/api/fasten' && method === 'GET') return { plan: null };
  if (pfad === '/api/injektionen' && method === 'GET') return { liste: [] };
  if (pfad === '/api/supplements' && method === 'GET') return [];
  if (pfad === '/api/glucose' && method === 'GET') return { woche: [], settings: null, adjustments: [] };
  if (pfad === '/api/persona' && method === 'GET') return { aktiv: 'locker', profile: {} };
  if (pfad === '/api/agent' && method === 'GET') return {};
  if (pfad === '/api/ingredients' && method === 'GET') {
    return db.prepare('SELECT * FROM ingredients ORDER BY name COLLATE NOCASE').all();
  }
  if (pfad === '/api/product-categories' && method === 'GET') {
    const total = Number(db.prepare('SELECT COUNT(*) AS c FROM products').get()?.c ?? 0) + offCache.count();
    return { total, groups: [] };
  }
  if (pfad === '/api/products' && method === 'GET') return produktsucheAndroid(params);
  if (pfad === '/api/products' && method === 'POST') {
    const b = body ?? {};
    const barcode = String(b.barcode ?? '').trim();
    const name = String(b.name ?? '').trim().slice(0, 200);
    if (!/^\d{6,14}$/.test(barcode)) throw new HttpError(400, 'Barcode mit 6 bis 14 Ziffern erwartet.');
    if (!name) throw new HttpError(400, 'Produktname fehlt.');
    if (primaeresProdukt(barcode)) throw new HttpError(409, 'Dieses Produkt gibt es schon.');
    const zahl = (v) => (v == null || v === '' ? null : Number(v));
    const produkt = {
      barcode, name, brand: String(b.brand ?? '').trim().slice(0, 100), pack_amount: zahl(b.pack_amount), pack_unit: b.pack_unit ?? null,
      kcal: zahl(b.kcal), carbs: zahl(b.carbs), sugar: zahl(b.sugar), protein: zahl(b.protein), fat: zahl(b.fat),
      fiber: zahl(b.fiber), salt: zahl(b.salt), source: 'eigen', as_of: isoHeute(), license: null,
    };
    if (![produkt.kcal, produkt.carbs, produkt.protein, produkt.fat].every((v) => Number.isFinite(v) && v >= 0)) {
      throw new HttpError(400, 'Kalorien, Kohlenhydrate, Eiweiß und Fett werden als Zahl benötigt.');
    }
    db.prepare(`INSERT INTO products(barcode,name,brand,store,pack_amount,pack_unit,kcal,carbs,sugar,protein,fat,fiber,salt,
        image_url_remote,license,source,as_of) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(produkt.barcode, produkt.name, produkt.brand, null, produkt.pack_amount, produkt.pack_unit, produkt.kcal, produkt.carbs,
        produkt.sugar, produkt.protein, produkt.fat, produkt.fiber, produkt.salt, null, null, 'eigen', produkt.as_of);
    offCache.putMany([{ ...produkt, source: 'eigen' }]);
    return { product: primaeresProdukt(barcode) };
  }
  if (productMatch && method === 'GET') return produktPerBarcode(decodeURIComponent(productMatch[1]), { today: ctx.today });

  throw new HttpError(503, 'Diese Funktion ist in der Offline-Fassung noch nicht verfügbar.');
}

function parameter(url) {
  const out = {};
  for (const [key, value] of url.searchParams.entries()) {
    if (Object.hasOwn(out, key)) {
      if (!Array.isArray(out[key])) out[key] = [out[key]];
      out[key].push(value);
    } else out[key] = value;
  }
  return out;
}

export async function init() {
  await initialisieren();
}

export const media = {
  fotoAufnehmen,
  fotoAusGalerie,
  barcodeScannen,
  persistiereFoto,
  listeFotos,
  ladeFoto,
};

export const notifications = LocalNotifications;
export const health = nativeHealth;
export const ollama = nativeOllama;

export async function request(pfad, init = {}) {
  await initialisieren();
  const method = String(init.method ?? 'GET').toUpperCase();
  const url = new URL(pfad, 'https://kostbar.local');
  let body = null;
  if (typeof init.body === 'string' && init.body) {
    try { body = JSON.parse(init.body); }
    catch { return json({ error: 'Ungültiger JSON-Inhalt.' }, 400); }
  } else if (init.body && typeof init.body === 'object') {
    body = init.body;
  }
  try {
    const result = await dispatch(method, url.pathname, parameter(url), body);
    if (method !== 'GET') await persistNow();
    if (offCache?.changed) await persistOffCacheNow();
    return json(result ?? { ok: true }, 200);
  } catch (error) {
    const status = Number(error?.status) || 500;
    if (status === 500) console.error('Kostbar Android-API:', error);
    return json({
      error: error?.message || 'Interner Fehler',
      ...(Array.isArray(error?.errors) ? { errors: error.errors } : {}),
    }, status);
  }
}

function json(value, status) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}
