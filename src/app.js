import { readFile, realpath } from 'node:fs/promises';
import { existsSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { openDb } from './db.js';
import { networkInterfaces } from 'node:os';
import { isIP } from 'node:net';
import { createHash, timingSafeEqual } from 'node:crypto';
import { join, normalize, resolve, extname, sep } from 'node:path';
import { HttpError, createRecipe, updateRecipe, deleteRecipe, searchRecipes, recipeCategories, kategorieListe, setRecipeFoto } from './recipes.js';
import { getPlan, generatePlan, getAlternatives, swapSlot, setFixedLunch, getDayExtras, addExtra, removeExtra } from './plans.js';
import { getShopping, setShoppingChecked } from './shopping.js';
import { QUICK_CHOICES } from './extras.js';
import { listIngredients, searchProducts, getProduct, saveOffProduct } from './katalog.js';
import { productCategoryOverview } from './product-categories.js';
import { OffError } from './off-client.js';
import { getOffSettings, putOffSettings, createCapturedProduct, retryUploads } from './off-share.js';
import { scanLabel, labelScanFromEnv } from './label-scan.js';
import { angemeldet as zugangOk, anmelden as zugangAnmelden, cookieKopf, abmeldeKopf, OFFEN as ZUGANG_OFFEN } from './zugang.js';
import { chatFromEnv } from './chat.js';
import { agentReply } from './agent/index.js';
import { MAX_CHAT_BILDER_BYTES } from '../public/chat-bilder.js';
import { profileResponse, putProfile, setRating, recipeForPerson, getTargets } from './person.js';
import { getWater, addWater, setWater, undoWater } from './water.js';
import { glucoseOverview, addReading, updateReading, deleteReading, listAdjustments, revokeAdjustment, getGlucoseSettings, putGlucoseSettings, exportCsv } from './tagebuch.js';
import { currentUserId, userContextResponse, setCurrentUser } from './user-context.js';
import { kontoAusRequest, kontoNachEmail, kontoNachGoogle, kontoNachBenutzer, kontoAnlegenDb, einladungPruefen, einladungVerbrauchen,
  googleStartUrl, googleStateLesen, googleCodeTauschen, googleNutzer, sitzungCookie, abmeldeCookie, googleKonfiguration,
  appCodeAnlegen, appCodeEinloesen,
  einladungenListe, einladungAnlegen, einladungLoeschen, EINLADUNG_STUNDEN,
  passwortHashen, passwortPruefen } from './konto.js';
import { oeffneKontenDb } from './konten.js';
import { USER_ROOT, benutzerAnlegen, benutzerSlug, kontoLoeschen } from './users.js';
import { pfadeFuer, benutzerPfade } from './profil-datei.js';
import { agentConfig, agentConfigSchreiben } from './agent/config.js';
import { einstellungenLesen, wertePruefen } from './einstellungen.js';
import { settingsLesen, settingsSchreiben, goalsLesen, goalsSchreiben } from './settings.js';
import { personaLesen, personaSchreiben, personaOeffentlich } from './persona.js';
import { limitReservieren, limitStand, limitSetzen } from './chat-limit.js';
import { chatVerlauf } from './chat-db.js';
import { addEntry, updateEntry, deleteEntry, searchFoods, createCustomFood, setEntryFoto } from './nutrition-diary.js';
import { medienSpeichern } from './medien.js';
import { nutritionStats } from './nutrition-stats.js';
import { getDayOverview } from './day-overview.js';
import { confirmPlannedMeal } from './meal-actions.js';
import { getSwipeDeck, setSwipeRating, PreferenceError, SWIPE_CATEGORIES } from './preferences.js';
import { getWeight, putWeight, deleteWeight } from './progress-store.js';
import { vorratText, listeErsetzen } from './vorrat.js';
import { ensureNotizen, getNotiz, putNotiz } from './notizen.js';
import { schritteListe, putSchritte, deleteSchritte } from './schritte.js';
import { getFastenPlan, setFastenPlan, deleteFastenPlan, fastenStatus } from './fasten.js';
import { injektionenListe, injektionAnlegen, injektionAendern, injektionLoeschen, setEinstellung, getEinstellung } from './injektionen.js';
import { ensureSupplements, supplementsListe, supplementAnlegen, supplementToggle, supplementLoeschen } from './supplements.js';
import { createPhotoDraft } from './photo-estimation.js';
import { getSuggestions } from './suggestions.js';
import { importAndroidRecord } from './android-import.js';
import { loadProductImage } from './product-image.js';
import { sprachAudio, sprachEingabe, stimmeAusEnv, stimmenAuswahl, SPRACH_AUDIO_TYP, VOICESTUDIO_AUDIO_TYP } from './sprache.js';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const IMAGE_MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const IMAGE_CACHE = 'public, max-age=86400';
const MAX_BODY = 1024 * 1024;
// 50 MiB Bilddaten plus Base64-Aufschlag (je Bild bis zu zwei Füllzeichen) und 1 MiB für Text/JSON.
const MAX_FOTO_BODY = Math.ceil(MAX_CHAT_BILDER_BYTES * 4 / 3) + 64 + MAX_BODY;
const MAX_EINZELFOTO_BODY = 10 * 1024 * 1024; // bestehende Grenze der übrigen Foto-Routen
const MAX_ANDROID_IMPORT_BODY = 17 * 1024 * 1024; // ein Alt-Foto bis 12 MB als data-URL
// Verwaltungskonto: die Umgebungsvariable gewinnt, sonst die Datei im Datenordner.
// Ohne lesbare, gefüllte Datei vergibt der Dateipfad keine Verwaltungsrechte.
function verwalterSlug(env = process.env) {
  const ausEnv = String(env.EINLADUNG_KONTO ?? '').trim();
  if (ausEnv) return ausEnv.toLowerCase();
  const datei = join(env.DATA_DIR || '/app/data', 'verwalter.txt');
  try {
    const inhalt = readFileSync(datei, 'utf8').trim();
    if (inhalt) return inhalt.toLowerCase();
    console.warn(`Kostbar: Verwaltungsdatei ${datei} ist leer; Verwaltungsrechte sind gesperrt.`);
  } catch (error) {
    console.warn(`Kostbar: Verwaltungsdatei ${datei} konnte nicht gelesen werden; Verwaltungsrechte sind gesperrt.`, error);
  }
  return null;
}

const asUser = (ctx) => String(ctx?.userId ?? 1);

function statsForView(db, q, ctx) {
  const period = q.period ?? 'week';
  const userId = ctx.userId;
  const stats = nutritionStats(db, { ...q, window: period, user_id: asUser(ctx) },
    { ...ctx, today: ctx.now.toISOString().slice(0, 10) });
  const targets = getTargets(db, userId);
  const days = stats.series.map(d => ({
    date: d.date, kcal: d.totals.kcal, carbs: d.totals.carbs, protein: d.totals.protein, fat: d.totals.fat,
    fiber: d.totals.fiber, sugar: d.totals.sugar, salt: d.totals.salt,
    entries: d.entry_count, target_kcal: targets.kcal, has_data: d.entry_count > 0,
  }));
  const withData = days.filter(d => d.has_data);
  const hits = withData.filter(d => Math.abs(d.kcal - d.target_kcal) <= d.target_kcal * 0.1).length;
  const avg = (key) => withData.length ? Math.round(withData.reduce((a, d) => a + d[key], 0) / withData.length * 10) / 10 : 0;
  return {
    period, from: stats.from, to: stats.to, days, targets,
    aggregate: {
      avg_kcal: avg('kcal'), avg_carbs: avg('carbs'), avg_protein: avg('protein'), avg_fat: avg('fat'),
      avg_fiber: avg('fiber'), avg_sugar: avg('sugar'), avg_salt: avg('salt'),
      days_with_data: withData.length, target_hits: hits, target_days: withData.length,
      target_rate: withData.length ? hits / withData.length : null,
    },
    trend: stats.trend, top_foods: stats.top_foods, macros_share: stats.macros_share, by_role: stats.by_role,
  };
}

const ROUTES = {
  '/api/plan': { GET: (db, q, ctx) => getPlan(db, q.weekStart, ctx) },
  '/api/plan/generate': { POST: generatePlan },
  '/api/plan/alternatives': { GET: getAlternatives },
  '/api/plan/swap': { POST: swapSlot },
  '/api/plan/fixed': { POST: setFixedLunch },
  // Freiwillige Ergänzungen (E1–E4)
  '/api/extras': { GET: getDayExtras, POST: addExtra },
  '/api/extras/quick': { GET: () => ({ choices: QUICK_CHOICES }) },
  // Einkaufsliste (Scheibe 3)
  '/api/shopping': { GET: (db, q, ctx) => getShopping(db, q.weekStart, ctx) },
  '/api/shopping/check': { POST: setShoppingChecked },
  '/api/products': { GET: searchProducts, POST: createCapturedProduct },
  // S-10: Etikett-Scan zählt in dasselbe Tageskontingent wie der Chat — vor dem Modellaufruf.
  '/api/chat/limit': { GET: (db, q, ctx) => limitStand(db, ctx.today) },
  // Verlauf aus der persönlichen chat.db — die letzten 60 Nachrichten (Tageskontingent).
  // Verlauf aus der persönlichen chat.db: 300 Nachrichten für den Kontext, angezeigt werden die letzten 60.
  '/api/chat/verlauf': { GET: (db, q, ctx) => ({ nachrichten: chatVerlauf(300, ctx.pfade) }) },
  // Produkterfassung: bewusst ohne Tageskontingent. Der Etikett-Scan ist reine Bilderkennung,
  // er kennt weder Chat noch Gedächtnis, schreibt nichts in die Datenbank und fängt bei jedem
  // Aufruf bei null an. Er teilt sich deshalb auch nicht die 60 Anfragen des Chats.
  '/api/products/label-scan': { POST: (db, b) => scanLabel(b, { provider: labelScanFromEnv() }) },
  '/api/chat': { POST: (db, b, ctx) => agentReply(db, b, { provider: chatFromEnv(), ctx }) },
  '/api/schritte': {
    GET: (db, q) => schritteListe(db, { von: q.von, bis: q.bis }),
    POST: (db, b) => putSchritte(db, b),
  },
  '/api/notizen': {
    GET: (db, q) => { ensureNotizen(db); return getNotiz(db, q.date); },
    PUT: (db, b) => { ensureNotizen(db); return putNotiz(db, b); },
  },
  '/api/fasten': {
    GET: (db) => ({ plan: getFastenPlan(db) }),
    PUT: (db, b) => setFastenPlan(db, b),
    POST: (db, b) => setFastenPlan(db, b),
    DELETE: (db) => deleteFastenPlan(db),
  },
  '/api/injektionen': {
    GET: (db) => injektionenListe(db),
    POST: (db, b) => injektionAnlegen(db, b),
    PUT: (db, b) => setEinstellung(db, b),
  },
  '/api/supplements': {
    GET: (db, q) => { ensureSupplements(db); return supplementsListe(db, q.date); },
    POST: (db, b) => { ensureSupplements(db); return supplementAnlegen(db, b); },
    PUT: (db, b) => { ensureSupplements(db); return supplementToggle(db, b); },
  },
  // Oberflächen-Einstellungen pro Konto (Widgets, Farben, Schalter) — nicht mehr im Browser.
  '/api/einstellungen': {
    GET: (db, q, ctx) => {
      const gespeichert = settingsLesen(db, 'ui', null);
      if (gespeichert && typeof gespeichert === 'object') return { werte: gespeichert };
      // Einmalige Übernahme der alten Datei; danach ist settings.ui die Quelle.
      const alt = einstellungenLesen(ctx.pfade);
      settingsSchreiben(db, 'ui', alt);
      return { werte: alt };
    },
    PUT: (db, b) => {
      const werte = wertePruefen(b?.werte);
      settingsSchreiben(db, 'ui', werte);
      return { werte };
    },
  },
  '/api/sprache/stimmen': { GET: (db, q, ctx) => stimmenAuswahl(ctx.stimmeStandard) },
  // Agenten-Einstellungen: Bilder, Verlauf, Vorrat, Einkauf, Web-Suche und Werkzeuge.
  '/api/agent': {
    GET: (db, q, ctx) => agentConfig(db, ctx.pfade),
    PUT: (db, b, ctx) => agentConfigSchreiben(db, ctx.pfade, b),
  },
  '/api/persona': {
    GET: (db) => personaOeffentlich(personaLesen(db)),
    PUT: (db, b) => {
      const neu = personaSchreiben(db, b);
      if (neu?.fehler) throw new HttpError(400, neu.fehler);
      return personaOeffentlich(neu);
    },
  },
  '/api/recipes/categories': { GET: (db) => ({ categories: recipeCategories(db) }) },
  '/api/recipes/kategorien': { GET: (db) => ({ categories: kategorieListe(db) }) },
  '/api/product-categories': { GET: (db, q) => {
    try { return productCategoryOverview(db, q.group || null); }
    catch (e) {
      if (e.message === 'unbekannte Produktkategorie') throw new HttpError(400, 'Ungültige Parameter', [{ field: 'group', message: e.message }]);
      throw e;
    }
  } },
  '/api/ingredients': { GET: (db) => listIngredients(db) },
  // Open Food Facts geben (O2–O6)
  '/api/off/settings': { GET: (db, q, ctx) => getOffSettings(db, ctx), PUT: putOffSettings },
  '/api/off/uploads/retry': { POST: retryUploads },
  '/api/suggestions': { GET: getSuggestions },
  '/api/profile': { GET: (db, q, ctx) => profileResponse(db, ctx.userId), PUT: putProfile },
  // Einzelne Ziele (Gewicht, Schritte, Blutzucker) getrennt setzen, ohne das Profil zu überschreiben.
  '/api/goals': {
    GET: (db) => ({ goals: goalsLesen(db) }),
    PUT: (db, b) => ({ goals: goalsSchreiben(db, b?.goals ?? b ?? {}) }),
  },
  '/api/konto': { DELETE: (db, q, ctx) => {
    // S-11: persönliche Daten, Ordner und Kontenzeile wirklich löschen.
    if (!ctx.konto?.slug) throw new HttpError(401, 'Anmeldung erforderlich');
    const ergebnis = kontoLoeschen(db, { userId: ctx.userId, slug: ctx.konto.slug, kontoId: ctx.konto.id });
    ctx.geloescht = ergebnis;
    return { geloescht: true };
  } },
  // S-13: In einer persönlichen Datenbank gibt es genau einen Nutzer; der Client kann ihn nicht umschalten.
  '/api/user-context': { GET: (db, q, ctx) => userContextResponse(db, ctx) },
  '/api/user-context/current': { PUT: (db, b, ctx) => setCurrentUser(db, b?.userId, ctx) },
  // Ernährungstagebuch V3
  '/api/diary': {
    GET: getDayOverview,
    POST: (db, b, ctx) => addEntry(db, { ...b, user_id: asUser(ctx) }, ctx),
  },
  '/api/foods': {
    GET: (db, q, ctx) => searchFoods(db, { ...q, limit: q.limit == null || q.limit === '' ? undefined : Number(q.limit) }, ctx),
    POST: createCustomFood,
  },
  '/api/stats': { GET: statsForView },
  '/api/meal/eat': { POST: confirmPlannedMeal },
  // Geschmack/Swipe
  '/api/discovery': { GET: (db, q, ctx) => ({ categories: SWIPE_CATEGORIES, cards: getSwipeDeck(db, {
    userId: asUser(ctx), category: q.category || null, limit: Number(q.limit ?? 20),
  }) }) },
  '/api/swipe': { GET: (db, q, ctx) => ({ categories: SWIPE_CATEGORIES, cards: getSwipeDeck(db, {
    userId: asUser(ctx), category: q.category || null, limit: Number(q.limit ?? 20),
  }) }) },
  // Optionales Gewicht
  '/api/progress/weight': {
    GET: getWeight,
    POST: putWeight,
  },
  // Foto-Entwurf als eigene Route wegen 10-MiB-Limit unten
  // S-10: Foto-Schätzung läuft im selben Kontingent wie Chat und Etikett-Scan.
  '/api/photo/draft': { POST: (db, body, ctx) => {
    limitReservieren(db, ctx.today);
    return createPhotoDraft(body, { estimator: ctx.photoEstimator });
  } },
  '/api/photo-estimation': { POST: (db, body, ctx) => {
    limitReservieren(db, ctx.today);
    return createPhotoDraft(body, { estimator: ctx.photoEstimator });
  } },
  // Blutzucker-Tagebuch (P4–P6)
  '/api/glucose': { GET: glucoseOverview, POST: addReading },
  '/api/glucose/adjustments': { GET: (db, q, ctx) => listAdjustments(db, ctx) },
  '/api/glucose/settings': { GET: (db, q, ctx) => getGlucoseSettings(db, ctx.userId), PUT: putGlucoseSettings },
  // Trinken
  '/api/water': { GET: getWater, POST: addWater, PUT: setWater, DELETE: undoWater },
  // Vorratskammer und manuelle Einkaufsliste: Tabellen in der persönlichen DB.
  '/api/vorrat': {
    GET: (db, q, ctx) => vorratText(db, ctx.pfade),
    PUT: (db, b, ctx) => listeErsetzen(db, b?.art === 'einkauf' ? 'einkauf' : 'vorrat', b?.eintraege, ctx.pfade),
  },
};
const CREATED = new Set(['POST /api/glucose', 'POST /api/extras', 'POST /api/products', 'POST /api/diary', 'POST /api/foods']);

async function readJson(req, max = MAX_BODY, zuGross = 'Anfrage zu groß') {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > max) throw new HttpError(413, zuGross); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { throw new HttpError(400, 'Kein gültiges JSON'); }
}

// G5-Review, zweite Runde: Kopfzeilen gegen Clickjacking, MIME-Raten und versehentliche Referrer. Die Oberfläche
// kommt ohne Inline-Skripte und Inline-Stile aus, deshalb genügt eine strikte CSP; data: braucht die Bildvorschau.
const SICHERHEITS_KOPF = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'geolocation=(), camera=(self), microphone=()',
  // S-14: Cloudflare reicht den Kopf durch; der Browser erzwingt danach HTTPS für ein Jahr.
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'content-security-policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob: https://*.openfoodfacts.org; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
};

function startseitenCsp(html) {
  let csp = SICHERHEITS_KOPF['content-security-policy'];
  const text = html.toString('utf8').replace(/\r\n?/g, '\n');
  for (const [directive, muster] of [
    ['style-src', /<style id="kostbar-startstil">([\s\S]*?)<\/style>/],
    ['script-src', /<script id="kostbar-startskript">([\s\S]*?)<\/script>/],
  ]) {
    const inhalt = text.match(muster)?.[1];
    if (inhalt == null) continue;
    const hash = createHash('sha256').update(inhalt).digest('base64');
    csp = csp.replace(`${directive} 'self'`, `${directive} 'self' 'sha256-${hash}'`);
  }
  return csp;
}

const send = (res, status, body, type = 'application/json', kopf = {}) => {
  res.writeHead(status, { ...SICHERHEITS_KOPF, 'content-type': type, 'cache-control': 'no-store', ...kopf });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};

// Symlinks folgen: Ein Link im Bildordner könnte sonst auf die Datenbank oder eine Datei außerhalb zeigen.
// Nach dem Auflösen wird deshalb erneut gegen den echten Ordner geprüft.
async function echterPfad(datei) {
  try { return await realpath(datei); } catch { throw new HttpError(404, 'Nicht gefunden'); }
}
async function liegtImOrdner(echt, ordner) {
  let echterOrdner;
  try { echterOrdner = await realpath(ordner); } catch { throw new HttpError(404, 'Nicht gefunden'); }
  if (echt !== echterOrdner && !echt.startsWith(echterOrdner + sep)) throw new HttpError(403, 'Verboten');
  return echt;
}

// Katalogbilder: URL-Präfix → Ordner im Katalog. Nur diese Ordner, nur Bildformate, Pfade gegen Ausbruch geprüft
// (externe Rezepte: /extern/bilder/… aus <katalogDir>/extern/bilder; der Rest von extern/ wird nie ausgeliefert).
// KI-Bilder (R1): /ki-bilder/… aus <katalogDir>/ki-bilder (nur Bildformate; ki-bilder.json und README.md nie).
const IMAGE_ROOTS = [['/bilder/', ['bilder']], ['/extern/bilder/', ['extern', 'bilder']], ['/ki-bilder/', ['ki-bilder']]];
// S-12: bilder/produkte enthält selbst erfasste, persönliche Produktfotos. Sie werden ausschließlich
// über /fotos/ mit no-store ausgeliefert, nie über den öffentlichen Katalogpfad. Der Vergleich läuft
// auf dem dekodierten Pfad, damit %70rodukte die Sperre nicht umgeht.
const imageRoot = (p) => {
  let s = p;
  try { s = decodeURIComponent(p); } catch { return null; }
  if (s === '/bilder/produkte' || s.startsWith('/bilder/produkte/')) return null;
  return IMAGE_ROOTS.find(([prefix]) => p.startsWith(prefix));
};

async function sendImage(req, res, katalogDir, p, [prefix, sub]) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Methode nicht erlaubt');
  if (!katalogDir) throw new HttpError(404, 'Nicht gefunden');
  let rel;
  try { rel = decodeURIComponent(p.slice(prefix.length)); } catch { throw new HttpError(400, 'Ungültiger Pfad'); }
  if (rel.includes('\0')) throw new HttpError(400, 'Ungültiger Pfad');
  const dir = resolve(katalogDir, ...sub);
  const file = resolve(dir, rel);
  if (!file.startsWith(dir + sep)) throw new HttpError(403, 'Verboten');
  const type = IMAGE_MIME[extname(file).toLowerCase()];
  if (!type) throw new HttpError(404, 'Nicht gefunden');
  const ziel = await liegtImOrdner(await echterPfad(file), dir);
  let data;
  try { data = await readFile(ziel); } catch { throw new HttpError(404, 'Nicht gefunden'); }
  res.writeHead(200, { ...SICHERHEITS_KOPF, 'content-type': type, 'cache-control': IMAGE_CACHE, 'content-length': data.length });
  res.end(data);
}

// Bilder aus dem Chat: liegen in User/<slug>/medien/ und gehören genau einem Konto.
// Nur der Namenssatz, den medienSpeichern erzeugt — keine Pfade, keine Textdateien.
const MEDIEN_NAME = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-[0-9a-f]{6}\.(jpg|png|webp)$/;
async function sendMedium(req, res, ordner, p) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Methode nicht erlaubt');
  if (!ordner) throw new HttpError(404, 'Nicht gefunden');
  let rel;
  try { rel = decodeURIComponent(p.slice('/medien/'.length)); } catch { throw new HttpError(400, 'Ungültiger Pfad'); }
  if (!MEDIEN_NAME.test(rel)) throw new HttpError(404, 'Nicht gefunden');
  const type = IMAGE_MIME[extname(rel).toLowerCase()];
  if (!type) throw new HttpError(404, 'Nicht gefunden');
  const ziel = await liegtImOrdner(await echterPfad(resolve(ordner, rel)), resolve(ordner));
  let data;
  try { data = await readFile(ziel); } catch { throw new HttpError(404, 'Nicht gefunden'); }
  // Persönliche Bilder: nicht im Browser-Zwischenspeicher oder Proxy ablegen.
  res.writeHead(200, { ...SICHERHEITS_KOPF, 'content-type': type, 'cache-control': 'private, no-store', 'content-length': data.length });
  res.end(data);
}

// Selbst erfasste Produktfotos (O2): nur der feste Namenssatz, nur aus dem Fotoordner.
const FOTO_NAME = /^(?:naehrwerte\/)?(?:N-)?\d{6,14}\.(jpg|jpeg|png|webp)$/;
async function sendFoto(req, res, photoDir, p) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Methode nicht erlaubt');
  if (!photoDir) throw new HttpError(404, 'Nicht gefunden');
  let rel;
  try { rel = decodeURIComponent(p.slice('/fotos/'.length)); } catch { throw new HttpError(400, 'Ungültiger Pfad'); }
  if (!FOTO_NAME.test(rel)) throw new HttpError(404, 'Nicht gefunden');
  const file = resolve(photoDir, rel);
  if (!file.startsWith(resolve(photoDir) + sep)) throw new HttpError(403, 'Verboten');
  const type = IMAGE_MIME[extname(file).toLowerCase()];
  const ziel = await liegtImOrdner(await echterPfad(file), resolve(photoDir));
  let data;
  try { data = await readFile(ziel); } catch { throw new HttpError(404, 'Nicht gefunden'); }
  // Selbst erfasste Fotos sind persönliche Daten: nicht im Browser-Zwischenspeicher oder Proxy ablegen.
  res.writeHead(200, { ...SICHERHEITS_KOPF, 'content-type': type, 'cache-control': 'private, no-store', 'content-length': data.length });
  res.end(data);
}

// Schreibende Anfragen (G5-Review): Eine fremde Webseite im selben Browser könnte sonst per „einfachem" POST
// mit text/plain Produkte anlegen, Blutzuckerwerte eintragen oder OFF-Uploads auslösen (CSRF). Deshalb:
// JSON-Pflicht für Rümpfe und Ablehnung fremder Herkunft. CLI-Aufrufe ohne Origin bleiben erlaubt.
const JSON_SCHREIBEN = new Set(['POST', 'PUT', 'PATCH']);
function pruefeSchreibzugriff(req, { json = true } = {}) {
  const fremd = 'Fremde Herkunft ist nicht erlaubt';
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') throw new HttpError(403, fremd);
  const origin = req.headers.origin;
  if (origin) {
    let host;
    try { host = new URL(origin).host; } catch { throw new HttpError(403, fremd); }
    if (host !== req.headers.host) throw new HttpError(403, fremd);
  }
  if (json && JSON_SCHREIBEN.has(req.method)) {
    const typ = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (typ !== 'application/json') throw new HttpError(415, 'Content-Type application/json erwartet');
  }
}

// G5-Review, zweite Runde: DNS-Rebinding. Eine Angreifer-Domain kann auf 127.0.0.1 zeigen; der Browser schickt
// dann Host und Origin mit derselben fremden Domain, die CSRF-Prüfung vergleicht nur diese beiden. Deshalb wird
// der Host-Kopf aller Anfragen (auch GET) gegen eine Allowlist geprüft. Erlaubt sind Loopback und die eigenen
// Netzwerkadressen; hinter einem Reverse-Proxy kommt der öffentliche Name über APP_HOSTS dazu.
const LOKALE_HOSTS = ['localhost', '127.0.0.1', '::1'];

// 'beispiel.de:8787' → 'beispiel.de', '[::1]:8787' → '::1', 'fe80::1' bleibt.
export function hostTeil(wert) {
  const s = String(wert ?? '').trim().toLowerCase();
  if (s.startsWith('[')) {
    const ende = s.indexOf(']');
    return ende === -1 ? s.slice(1) : s.slice(1, ende);
  }
  if ((s.match(/:/g) ?? []).length > 1) return s;
  const doppelpunkt = s.indexOf(':');
  return doppelpunkt === -1 ? s : s.slice(0, doppelpunkt);
}

// Namen aus dem eigenen Netz brauchen keinen Eintrag in APP_HOSTS: Einzelnamen ohne Punkt (server, kostbar),
// *.local/*.lan/*.home und echte IP-Literale. Präfixe wie "192.0.2." reichen nicht: "192.0.2.10.angreifer.tld"
// ist eine gültige öffentliche Domain und würde eine solche Prüfung umgehen.
const LAN_SUFFIXE = ['.local', '.lan', '.home', '.fritz.box', '.internal', '.home.arpa'];

export function istLokalerHost(wert) {
  const h = hostTeil(wert);
  if (!h) return false;
  if (h === 'localhost') return true;
  // S-07: Nur echte IP-Literale, keine Präfix-Regexe.
  if (isIP(h)) return true;
  if (!h.includes('.')) return true;
  return LAN_SUFFIXE.some(suffix => h.endsWith(suffix));
}

function hostListe(zusatz) {
  const out = new Set(LOKALE_HOSTS);
  for (const liste of Object.values(networkInterfaces())) {
    for (const adresse of liste ?? []) out.add(hostTeil(adresse.address));
  }
  for (const h of zusatz) {
    const t = hostTeil(h);
    if (t) out.add(t);
  }
  return out;
}

// Optionaler Passwortschutz (G5-Review, zweite Runde): Ist APP_PASSWORD gesetzt, verlangt jede Anfrage
// HTTP-Basic. Das ist kein Ersatz für einen TLS-Proxy (das Passwort ginge sonst im Klartext durchs LAN),
// aber es schützt den LAN-Betrieb vor jedem mitlesenden Gerät.
const gleich = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};
function angemeldet(req, auth) {
  const kopf = String(req.headers.authorization ?? '');
  if (!kopf.startsWith('Basic ')) return false;
  const text = Buffer.from(kopf.slice(6), 'base64').toString('utf8');
  const doppelpunkt = text.indexOf(':');
  if (doppelpunkt === -1) return false;
  return gleich(text.slice(0, doppelpunkt), auth.user) && gleich(text.slice(doppelpunkt + 1), auth.password);
}

// S-09: Der OAuth-Zustand hängt zusätzlich an einem kurzlebigen HttpOnly-Cookie im selben Browser.
// Der Wert ist der signierte State selbst; der Callback vergleicht ihn mit dem Cookie (Double-Submit).
const OAUTH_COOKIE = 'kostbar_oauth';

function cookieAus(req, name) {
  for (const teil of String(req.headers.cookie ?? '').split(';')) {
    const [key, ...rest] = teil.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return null;
}

// S-05: Abmelden löscht Konto- und Tor-Cookie. Max-Age=0 und derselbe Pfad wie beim Setzen.
const kontoCookieText = (c) => `${c.name}=${c.value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.round((c.tage ?? 0) * 86400)}`;
const oauthCookieText = (wert, maxAge = 600) => `${OAUTH_COOKIE}=${wert}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

// S-08: Zähler pro Client. x-forwarded-for nur, wenn ausdrücklich ein Proxy davorsteht.
function ipAusRequest(req) {
  if (String(process.env.TRUST_PROXY ?? '') === '1') {
    const xf = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
    if (xf) return xf;
  }
  return String(req.socket?.remoteAddress ?? 'unbekannt');
}

// clock: Uhr für Zeitstempel (Tests stellen sie ein). offClient: OFF-Live-Abfrage (O1); null = nur lokale Daten.
export function createHandler(standardDb, publicDir, { katalogDir = null, katalogDb = null, clock = () => new Date(), offClient = null, photoDir = null,
  allowedHosts = [], basicAuth = null, zugang = null, photoEstimator = null, kontoPflicht = Boolean(zugang), impressum = null,
  tts = sprachAudio } = {}) {
  const erlaubteHosts = hostListe(Array.isArray(allowedHosts) ? allowedHosts : String(allowedHosts).split(','));
  // Stimme: SPRACH_STIMME aus der Umgebung gewinnt, sonst de-DE-KatjaNeural.
  const stimmeStandard = stimmeAusEnv();

  // S-02/S-03: Im Mehrkontenbetrieb (Tor gesetzt) gibt es persönliche Daten nur mit Konto-Cookie.
  // Ohne Tor bleibt die Standarddatenbank für Einzelplatz, Tests und lokale Entwicklung.
  const offeneDbs = new Map();
  const kontoFuer = (req) => {
    try { return kontoAusRequest(req); }
    catch { return null; }
  };
  // Direkter Login mit dem Zugangspasswort: Ist genau ein Konto aktiv (oder ist ZUGANG_KONTO gesetzt),
  // wird dieses Konto gleich mit angemeldet. Sonst bleibt der Kontoweg über Google nötig.
  const kontoFuerZugang = () => {
    const wahl = String(process.env.ZUGANG_KONTO ?? '').trim().toLowerCase();
    const kontenDb = oeffneKontenDb();
    try {
      if (wahl) {
        const direkt = kontenDb.prepare('SELECT * FROM konten WHERE gesperrt=0 AND (lower(email)=? OR lower(slug)=?)').get(wahl, wahl);
        if (direkt) return direkt;
        console.error(`ZUGANG_KONTO "${wahl}" passt zu keinem aktiven Konto`);
      }
      const alle = kontenDb.prepare('SELECT * FROM konten WHERE gesperrt=0 ORDER BY id').all();
      return alle.length === 1 ? alle[0] : null;
    } catch (e) {
      console.error(`Konto für den direkten Login nicht lesbar: ${e.message}`);
      return null;
    } finally { kontenDb.close(); }
  };
  const dbFuer = (konto) => {
    if (!konto?.slug) return standardDb;
    const slug = String(konto.slug);
    // Der Slug kommt aus unserer Konten-Datenbank, wird aber trotzdem streng geprüft: kein Pfadanteil.
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      console.error(`Konto-Datenbank: ungültiger Slug "${slug}"`);
      throw new HttpError(503, 'Die persönliche Datenbank ist nicht verfügbar. Bitte den Support informieren.');
    }
    const pfad = join(USER_ROOT, slug, 'daten.db');
    if (!existsSync(pfad)) {
      // S-03: fehlt die Datei, wird nichts angelegt und nichts ersetzt.
      console.error(`Konto-Datenbank fehlt: ${slug} (${pfad})`);
      throw new HttpError(503, 'Die persönliche Datenbank ist nicht verfügbar. Bitte den Support informieren.');
    }
    if (!offeneDbs.has(slug)) {
      let db;
      try { db = openDb(pfad, katalogDb ? { katalog: katalogDb } : {}); }
      catch (e) {
        // S-03: kein stiller Rückfall auf die Standarddatenbank.
        console.error(`Konto-Datenbank nicht verfügbar: ${slug} (${pfad}): ${e.message}`);
        throw new HttpError(503, 'Die persönliche Datenbank ist nicht verfügbar. Bitte den Support informieren.');
      }
      offeneDbs.set(slug, db);
    }
    return offeneDbs.get(slug);
  };
  // Lokaler Katalog zuerst, danach bei einer unbekannten EAN genau einmal live bei OFF fragen.
  const produktNachCode = async (db, code, ctx) => {
    const produkt = /^\d{4,20}$/.test(code) ? getProduct(db, code) : null;
    if (produkt || !offClient || !/^\d{6,14}$/.test(code)) return produkt;
    let live;
    try {
      live = await offClient.lookup(code, { today: ctx.now.toISOString().slice(0, 10) });
    } catch (error) {
      if (error instanceof OffError) {
        throw new HttpError(503, 'Open Food Facts ist gerade nicht erreichbar — bitte später noch einmal.');
      }
      throw error;
    }
    if (!live || live.barcode !== code) return null;
    saveOffProduct(db, live);
    return getProduct(db, code);
  };

  // S-08: Login-Backoff pro IP und global. Ab dem fünften Fehlversuch 30 s, danach jeweils doppelt bis 15 Minuten.
  const LOGIN_FREI = 5;
  const LOGIN_BASIS_MS = 30 * 1000;
  const LOGIN_MAX_MS = 15 * 60 * 1000;
  const loginZaehler = new Map();
  const loginGlobal = { fehler: 0, bis: 0 };
  const sperrDauer = (fehler) => (fehler < LOGIN_FREI ? 0
    : Math.min(LOGIN_BASIS_MS * 2 ** (fehler - LOGIN_FREI), LOGIN_MAX_MS));
  const loginPruefen = (ip) => {
    const jetzt = Date.now();
    const eintrag = loginZaehler.get(ip);
    const bis = Math.max(Number(eintrag?.bis) || 0, Number(loginGlobal.bis) || 0);
    if (bis > jetzt) {
      const sekunden = Math.ceil((bis - jetzt) / 1000);
      throw new HttpError(429, `Zu viele Fehlversuche. Bitte in ${sekunden} Sekunden erneut versuchen.`);
    }
  };
  const loginFehlschlag = (ip) => {
    const eintrag = loginZaehler.get(ip) ?? { fehler: 0, bis: 0 };
    eintrag.fehler += 1;
    eintrag.zuletzt = Date.now();
    const ms = sperrDauer(eintrag.fehler);
    if (ms) eintrag.bis = Date.now() + ms;
    loginZaehler.set(ip, eintrag);
    loginGlobal.fehler += 1;
    const globalMs = sperrDauer(loginGlobal.fehler);
    if (globalMs) loginGlobal.bis = Date.now() + globalMs;
    if (loginZaehler.size > 1000) {
      const jetzt = Date.now();
      for (const [key, wert] of loginZaehler) if ((wert.zuletzt ?? 0) < jetzt - 60 * 60 * 1000) loginZaehler.delete(key);
    }
  };
  const loginErfolg = (ip) => {
    loginZaehler.delete(ip);
    loginGlobal.fehler = 0;
    loginGlobal.bis = 0;
  };

  // Der aktive Nutzer einer persönlichen Datenbank ist die eine Zeile in `users`, nicht ein Schalter in `settings`.
  const kontoNutzerId = (db) => {
    try {
      const id = Number(db.prepare('SELECT id FROM users WHERE archived_at IS NULL ORDER BY id LIMIT 1').get()?.id);
      return Number.isInteger(id) && id > 0 ? id : 1;
    } catch { return 1; }
  };

  return async (req, res) => {
    try {
      const host = hostTeil(req.headers.host);
      if (!erlaubteHosts.has(host) && !istLokalerHost(host)) throw new HttpError(421, 'Unbekannter Host');
      if (basicAuth) {
        // S-08 gilt genauso für Basic Auth.
        const ip = ipAusRequest(req);
        loginPruefen(ip);
        if (!angemeldet(req, basicAuth)) {
          loginFehlschlag(ip);
          res.writeHead(401, { ...SICHERHEITS_KOPF, 'www-authenticate': 'Basic realm="Kostbar", charset="UTF-8"',
            'content-type': 'application/json', 'cache-control': 'no-store' });
          return res.end(JSON.stringify({ error: 'Anmeldung erforderlich' }));
        }
        loginErfolg(ip);
      }
      const url = new URL(req.url, 'http://x');
      const p = url.pathname;
      if (p === '/impressum.js' && (req.method === 'GET' || req.method === 'HEAD')) {
        const name = String(impressum?.name ?? '').trim();
        const mail = String(impressum?.mail ?? '').trim();
        const platzhalter = !name || !mail;
        const daten = {
          name: platzhalter ? 'der Betreiber' : name,
          mail: platzhalter ? 'betreiber@example.org' : mail,
          platzhalter,
        };
        res.writeHead(200, { ...SICHERHEITS_KOPF, 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' });
        return res.end(`window.__KOSTBAR_IMPRESSUM = ${JSON.stringify(daten)};\n`);
      }
      const produktBild = /^\/bilder\/produkt\/(\d{6,14})$/.exec(p);
      const konto = kontoFuer(req);
      let kontoKennung = konto ? String(konto.id) : null;
      if (p.startsWith('/api/')) {
        if (!kontoKennung && !kontoPflicht) kontoKennung = `lokal:${currentUserId(standardDb)}`;
        if (kontoKennung) res.setHeader('X-Kostbar-Account', kontoKennung);
        const erwartet = req.headers['x-kostbar-expected-account'];
        if (erwartet !== undefined && (!kontoKennung || erwartet !== kontoKennung)) {
          return send(res, 403, { error: 'Das aktive Konto hat sich geändert. Der Offline-Auftrag bleibt erhalten.' });
        }
      }
      // S-02: Alle API-Routen außer Zugang/Konto sind persönlich und brauchen im Mehrkontenbetrieb ein Konto.
      const brauchtKonto = kontoPflicht && p.startsWith('/api/')
        && !p.startsWith('/api/zugang/') && !p.startsWith('/api/konto/');
      if (brauchtKonto && !konto) return send(res, 401, { error: 'Anmeldung erforderlich' });
      // Statische Seiten und die Konto-/Zugangsrouten brauchen keine persönliche Datenbank. Nur dort
      // wird sie geöffnet, damit ein defekter Konto-Ordner nicht auch die Anmeldeseite blockiert.
      const brauchtDb = produktBild || (p.startsWith('/api/') && !p.startsWith('/api/konto/') && !p.startsWith('/api/zugang/'));
      const db = brauchtDb ? dbFuer(konto) : standardDb;

      // ---------- Konto: Registrierung mit Einladung + Passwort ----------
      if (p === '/api/konto/registrieren') {
        if (req.method !== 'POST') throw new HttpError(405, 'Methode nicht erlaubt');
        pruefeSchreibzugriff(req);
        const b = await readJson(req);
        const token = String(b?.token ?? '').trim();
        const name = String(b?.name ?? '').trim();
        const passwort = String(b?.passwort ?? '');
        const wiederholung = b?.wiederholung == null ? passwort : String(b.wiederholung);
        const einladung = einladungPruefen(token);
        if (!einladung) throw new HttpError(400, 'Einladung ungültig, abgelaufen oder bereits benutzt.');
        if (name.length < 2 || name.length > 60) throw new HttpError(400, 'Name mit 2 bis 60 Zeichen erwartet.');
        if (passwort.length < 8 || passwort.length > 200) throw new HttpError(400, 'Passwort mit 8 bis 200 Zeichen erwartet.');
        if (passwort !== wiederholung) throw new HttpError(400, 'Die Passwörter stimmen nicht überein.');
        let konto;
        const hash = passwortHashen(passwort);
        const slug = benutzerSlug(name);
        const kontenDb = oeffneKontenDb();
        try {
          const bestand = kontenDb.prepare('SELECT 1 FROM konten WHERE slug=?').get(slug);
          // Eine Einladung erstellt ausschließlich ein neues Konto. Bestehende Google-Konten,
          // gesperrte Konten und verwaiste Benutzerordner brauchen einen verifizierten Inhaber.
          if (bestand || existsSync(join(USER_ROOT, slug))) {
            throw new HttpError(409, 'Benutzername ist bereits vergeben. Bitte anmelden oder den Administrator kontaktieren.');
          }
          try { benutzerAnlegen(name); }
          catch (e) { throw new HttpError(409, String(e?.message ?? 'Benutzername ist bereits vergeben.')); }
          konto = kontoAnlegenDb(kontenDb, { name, email: null, passwortHash: hash, googleSub: null });
        } catch (e) {
          if (e instanceof HttpError) throw e;
          throw new HttpError(409, String(e?.message ?? 'Konto konnte nicht angelegt werden.'));
        } finally { kontenDb.close(); }
        einladungVerbrauchen(token, konto?.name ?? null);
        res.setHeader('set-cookie', kontoCookieText(sitzungCookie(konto.id)));
        return send(res, 201, { ok: true, name: konto.name });
      }

      // ---------- Konto: Google-Anmeldung ----------
      if (p === '/api/konto/google/start') {
        // app=1 heißt: Der Flow startet in einem Chrome-Custom-Tab, nicht in der WebView.
        const ziel = googleStartUrl(url.searchParams.get('token') || '', url.searchParams.get('app') === '1',
          url.searchParams.get('auth') === '1');
        if (!ziel) return send(res, 500, { error: 'Google ist nicht eingerichtet' });
        const state = new URL(ziel).searchParams.get('state') ?? '';
        const stateDaten = state ? googleStateLesen(state) : null;
        if (!stateDaten?.n) return send(res, 500, { error: 'Google ist nicht eingerichtet' });
        // S-09: Das Nonce steckt signiert im State und zusätzlich in einem HttpOnly-Cookie dieses Browsers.
        res.setHeader('set-cookie', oauthCookieText(String(stateDaten.n)));
        res.writeHead(302, { ...SICHERHEITS_KOPF, location: ziel, 'cache-control': 'no-store' });
        return res.end();
      }
      if (p === '/api/konto/google/callback') {
        const zurueck = (fehler) => {
          res.setHeader('set-cookie', oauthCookieText('', 0));
          res.writeHead(302, { ...SICHERHEITS_KOPF, location: `/login.html?fehler=${encodeURIComponent(fehler)}`, 'cache-control': 'no-store' });
          return res.end();
        };
        const stateRoh = url.searchParams.get('state');
        const oauthCookie = cookieAus(req, OAUTH_COOKIE);
        const code = url.searchParams.get('code');
        if (!stateRoh || !code) return zurueck('abgebrochen');
        const state = googleStateLesen(stateRoh);
        if (!state) return zurueck('state');
        // S-09: Ohne das Nonce-Cookie aus demselben Browser ist der State wertlos.
        const nonce = String(state.n ?? '');
        if (!nonce || !oauthCookie || !gleich(oauthCookie, nonce)) return zurueck('state');
        try {
          const tokens = await googleCodeTauschen(code);
          const nutzer = await googleNutzer(tokens.access_token);
          const email = String(nutzer?.email ?? '').toLowerCase();
          if (!email) return zurueck('keine-mail');
          let konto = kontoNachGoogle(nutzer?.sub, email);
          if (!konto) {
            const einladung = state.t ? einladungPruefen(state.t) : null;
            if (!einladung) return zurueck('kein-konto');
            // Platz für den Zusatz " (2)" lassen, sonst würde ein 60-Zeichen-Name
            // beim Kürzen immer wieder denselben Slug ergeben.
            const basis = String(nutzer.name || einladung.name || email.split('@')[0]).trim().slice(0, 48);
            const kontenDb = oeffneKontenDb();
            try {
              // Zwei Google-Konten dürfen denselben Anzeigenamen haben (z. B. beide "Max").
              // Der Ordner-Slug muss eindeutig bleiben, sonst würde benutzerAnlegen abbrechen.
              let name = basis;
              let slug = benutzerSlug(name);
              let nummer = 2;
              const belegt = (wert) => Boolean(kontenDb.prepare('SELECT 1 FROM konten WHERE slug=?').get(wert))
                || existsSync(join(USER_ROOT, wert));
              while (slug && belegt(slug)) {
                name = `${basis} (${nummer++})`.slice(0, 60);
                slug = benutzerSlug(name);
              }
              if (!slug) throw new Error('Aus dem Google-Namen lässt sich kein Ordnername bilden');
              benutzerAnlegen(name, { slug });
              konto = kontoAnlegenDb(kontenDb, {
                name, slug, email,
                passwortHash: `google:${nutzer.sub ?? ''}`,
                googleSub: nutzer.sub ?? null,
              });
            } finally { kontenDb.close(); }
            einladungVerbrauchen(state.t, konto?.name ?? null);
          }
          // App-Flow: Der Browser kann die WebView-Sitzung nicht setzen. Deshalb ein Einmal-Code
          // zurück an die App, die ihn gegen ein Konto-Cookie tauscht.
          if (state.app) {
            const appCode = appCodeAnlegen(konto.id);
            const ziel = `kostbar://anmelden?code=${encodeURIComponent(appCode)}`;
            res.setHeader('set-cookie', oauthCookieText('', 0));
            // Auth Tab übergibt das Ziel direkt an den registrierten Android-Callback.
            if (state.auth) {
              res.writeHead(302, { ...SICHERHEITS_KOPF, location: ziel, 'cache-control': 'no-store' });
              return res.end();
            }
            // Bestehende APKs erhalten einen sofortigen Rücksprungversuch und einen
            // anklickbaren Android-Intent, falls der Browser eine Nutzergeste verlangt.
            const intent = `intent://anmelden?code=${encodeURIComponent(appCode)}#Intent;scheme=kostbar;package=de.kostbar.app;end`;
            res.writeHead(200, { ...SICHERHEITS_KOPF, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
            return res.end(`<!doctype html><html lang="de"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Kostbar</title>
<link rel="stylesheet" href="/app-rueckkehr.css?v=1">
<main><h1>Angemeldet</h1><p>Kostbar wird geöffnet. Falls du hier bleibst, tippe auf den Knopf.</p>
<a id="app-oeffnen" href="${intent}" data-ziel="${ziel}">Zurück zu Kostbar</a></main>
<script src="/app-rueckkehr.js?v=1"></script></html>`);
          }
          // Beim Erfolg wird das Nonce-Cookie gelöscht und die Konto-Sitzung gesetzt.
          res.setHeader('set-cookie', [oauthCookieText('', 0), kontoCookieText(sitzungCookie(konto.id))]);
          res.writeHead(302, { ...SICHERHEITS_KOPF, location: '/', 'cache-control': 'no-store' });
          return res.end();
        } catch (e) {
          return zurueck('google-fehler');
        }
      }
      // Einmal-Code aus dem App-Flow einlösen. Setzt nur das Konto-Cookie; das genügt,
      // weil die Tor-Prüfung eine gültige Kontositzung bereits durchlässt.
      if (p === '/api/konto/app-anmelden' && req.method === 'POST') {
        pruefeSchreibzugriff(req);
        const body = await readJson(req);
        const appKonto = appCodeEinloesen(body?.code);
        if (!appKonto) return send(res, 401, { error: 'Code ungueltig oder abgelaufen' });
        res.setHeader('set-cookie', kontoCookieText(sitzungCookie(appKonto.id)));
        return send(res, 200, { ok: true, name: appKonto.name });
      }
      if (p === '/api/konto/ich') {
        // aeltestes = ältester Zugang dieses Servers. Nur er übernimmt einmalig die alten,
        // browserweiten Oberflächen-Einstellungen; alle anderen starten mit Standardwerten.
        return send(res, 200, { angemeldet: Boolean(konto), name: konto?.name ?? null, email: konto?.email ?? null,
          slug: konto?.slug ?? null,
          verwalter: Boolean(konto) && String(konto.slug ?? '').toLowerCase() === verwalterSlug(),
          accountKey: kontoKennung,
          aeltestes: Boolean(konto) && Number(konto.id) === 1 });
      }
      if (p === '/api/konto/logout') {
        // S-05: nur POST, Herkunft prüfen, beide Cookies löschen.
        if (req.method !== 'POST') throw new HttpError(405, 'Methode nicht erlaubt');
        // Abmelden hat keinen Rumpf: Herkunft prüfen, aber kein JSON verlangen.
        pruefeSchreibzugriff(req, { json: false });
        res.setHeader('set-cookie', [kontoCookieText(abmeldeCookie()), abmeldeKopf(), oauthCookieText('', 0)]);
        return send(res, 200, { ok: true });
      }
      // Eigener Zugang: ohne gültiges Cookie gibt es weder Seite noch API. Login und Logout bleiben offen,
      // sonst käme niemand an das Passwortfeld.
      if (zugang) {
        if (p === '/api/zugang/login' && req.method === 'POST') {
          pruefeSchreibzugriff(req);
          const ip = ipAusRequest(req);
          loginPruefen(ip);
          const body = await readJson(req);
          // Zuerst das persönliche Konto (Name/Slug/E-Mail + Passwort), dann der globale Zugang.
          const kontoLogin = kontoNachBenutzer(body?.benutzer);
          if (kontoLogin && passwortPruefen(kontoLogin.passwort_hash, body?.passwort)) {
            loginErfolg(ip);
            res.setHeader('set-cookie', kontoCookieText(sitzungCookie(kontoLogin.id)));
            return send(res, 200, { ok: true });
          }
          const daten = zugangAnmelden(body, zugang);
          if (!daten) { loginFehlschlag(ip); return send(res, 401, { error: 'Benutzer oder Passwort falsch' }); }
          loginErfolg(ip);
          // S-02 bleibt gewahrt: persönliche Daten gibt es nur mit Kontositzung. Der direkte Login
          // setzt sie mit, damit die Seite nicht sofort wieder auf /login.html zurückfällt.
          const kontoGlobal = kontoFuerZugang();
          const kopf = [cookieKopf(daten.token, daten.tage)];
          if (kontoGlobal) kopf.push(kontoCookieText(sitzungCookie(kontoGlobal.id)));
          res.setHeader('set-cookie', kopf);
          return send(res, 200, { ok: true });
        }
        if (p === '/api/zugang/logout' && req.method === 'POST') {
          pruefeSchreibzugriff(req, { json: false });
          res.setHeader('set-cookie', [abmeldeKopf(), kontoCookieText(abmeldeCookie()), oauthCookieText('', 0)]);
          return send(res, 200, { ok: true });
        }
        // Entwürfe unter /_vorschau/ sind statische Mockups ohne Daten und dürfen ohne Anmeldung geladen werden.
        if (!ZUGANG_OFFEN.has(p) && !p.startsWith('/_vorschau/') && !zugangOk(req, zugang) && !konto) {
          if (p.startsWith('/api/')) return send(res, 401, { error: 'Anmeldung erforderlich' });
          let seite;
          try { seite = await readFile(join(publicDir, 'login.html')); } catch { throw new HttpError(404, 'Nicht gefunden'); }
          return send(res, 401, seite, 'text/html; charset=utf-8');
        }
      }
      if (p.startsWith('/api/') && req.method !== 'GET' && req.method !== 'HEAD') pruefeSchreibzugriff(req);
      if (p.startsWith('/api/')) {
        const jetzt = clock();
        const ctx = {
          now: jetzt,
          today: jetzt.toISOString().slice(0, 10),
          offClient, photoDir, photoEstimator, stimmeStandard,
          konto: konto ?? null,
          pfade: konto?.slug ? pfadeFuer(join(USER_ROOT, konto.slug)) : null,
          userId: konto ? kontoNutzerId(db) : currentUserId(db),
        };
        // Einladungen: nur das konfigurierte Verwaltungskonto darf Links für neue Konten
        // erzeugen, auflisten und wieder zurücknehmen.
        if (p === '/api/einladungen' || p.startsWith('/api/einladungen/')) {
          const verwalter = verwalterSlug();
          if (!ctx.konto || String(ctx.konto.slug ?? '').toLowerCase() !== verwalter) {
            throw new HttpError(403, 'Nur das Verwaltungskonto darf Einladungen verwalten.');
          }
          if (p === '/api/einladungen') {
            if (req.method === 'GET') {
              const kontenDb = oeffneKontenDb();
              let konten;
              try { konten = kontenDb.prepare('SELECT id, name, slug FROM konten WHERE gesperrt=0 ORDER BY name, id').all(); }
              finally { kontenDb.close(); }
              return send(res, 200, { einladungen: einladungenListe(), stunden: EINLADUNG_STUNDEN,
                konten: konten.map(k => ({ ...k, ki_limit: limitStand(dbFuer(k), ctx.today).limit })),
              });
            }
            if (req.method === 'POST') {
              const body = await readJson(req, MAX_BODY);
              return send(res, 201, einladungAnlegen({ name: body?.name ?? null, stunden: body?.stunden }));
            }
            throw new HttpError(405, 'Methode nicht erlaubt');
          }
          const limitRoute = p.match(/^\/api\/einladungen\/konten\/([1-9][0-9]*)\/ki-limit$/);
          if (limitRoute) {
            if (req.method !== 'PUT') throw new HttpError(405, 'Methode nicht erlaubt');
            const id = Number(limitRoute[1]);
            if (!Number.isSafeInteger(id)) throw new HttpError(400, 'Ungültiges Konto');
            const body = await readJson(req, MAX_BODY);
            const kontenDb = oeffneKontenDb();
            let ziel;
            try { ziel = kontenDb.prepare('SELECT id, slug FROM konten WHERE id=? AND gesperrt=0').get(id); }
            finally { kontenDb.close(); }
            if (!ziel) throw new HttpError(404, 'Konto nicht gefunden');
            const zielDb = dbFuer(ziel);
            limitSetzen(zielDb, body?.limit);
            return send(res, 200, { konto_id: id, ...limitStand(zielDb, ctx.today) });
          }
          const treffer = p.match(/^\/api\/einladungen\/([A-Za-z0-9_-]{10,})$/)
            ?? p.match(/^\/api\/einladungen\/(.+)$/);
          if (treffer && req.method === 'DELETE') {
            const weg = einladungLoeschen(decodeURIComponent(treffer[1]));
            if (!weg) throw new HttpError(404, 'Einladung nicht gefunden');
            return send(res, 200, { geloescht: true });
          }
          throw new HttpError(405, 'Methode nicht erlaubt');
        }
        if (p === '/api/android/import') {
          if (req.method !== 'POST') throw new HttpError(405, 'Methode nicht erlaubt');
          if (!ctx.konto) throw new HttpError(403, 'Bitte zuerst am Zielkonto anmelden');
          return send(res, 200, importAndroidRecord(db, await readJson(req, MAX_ANDROID_IMPORT_BODY), ctx));
        }
        // Auch eine direkt eingegebene EAN in der normalen Produktsuche wird mit OFF abgeglichen.
        if (p === '/api/products' && req.method === 'GET') {
          const q = Object.fromEntries(url.searchParams);
          let antwort = searchProducts(db, q);
          const code = String(q.q ?? '').trim();
          if (antwort.total === 0 && /^\d{6,14}$/.test(code)) {
            const produkt = await produktNachCode(db, code, ctx);
            if (produkt) antwort = searchProducts(db, q);
          }
          return send(res, 200, antwort);
        }
        // Sprache: Edge liefert MP3, VoiceStudio liefert WAV. Die Antwort ist Audio, deshalb nicht über
        // ROUTES/send; Fehler bleiben JSON. Textlänge und Stimmenauswahl prüft sprachEingabe.
        if (p === '/api/sprache') {
          if (req.method !== 'POST') throw new HttpError(405, 'Methode nicht erlaubt');
          const { text, anbieter, stimme } = sprachEingabe(await readJson(req, MAX_BODY), { standardStimme: stimmeStandard });
          const audio = await tts(text, { anbieter, stimme });
          const audioTyp = anbieter === 'voicestudio' ? VOICESTUDIO_AUDIO_TYP : SPRACH_AUDIO_TYP;
          res.writeHead(200, { ...SICHERHEITS_KOPF, 'content-type': audioTyp,
            'content-length': audio.length, 'cache-control': 'no-store' });
          return res.end(audio);
        }
        const route = ROUTES[p];
        if (route) {
          const fn = route[req.method];
          if (!fn) throw new HttpError(405, 'Methode nicht erlaubt');
          const gross = p === '/api/products' || p === '/api/products/label-scan' || p === '/api/photo/draft' || p === '/api/photo-estimation' || p === '/api/chat';
          const input = req.method === 'GET' ? Object.fromEntries(url.searchParams)
            : await readJson(req, p === '/api/chat' ? MAX_FOTO_BODY : gross ? MAX_EINZELFOTO_BODY : MAX_BODY,
              p === '/api/chat' ? 'Die Chat-Anhänge sind zu groß. Bitte höchstens zehn Bilder mit je 8 MiB und insgesamt 50 MiB senden.' : undefined);
          const antwort = await fn(db, input, ctx);
          if (p === '/api/konto' && req.method === 'DELETE') {
            // S-11: Sitzungscookie löschen und die offene Verbindung zur gelöschten Datenbank schließen.
            res.setHeader('set-cookie', kontoCookieText(abmeldeCookie()));
            const slug = ctx.konto?.slug;
            const offen = slug ? offeneDbs.get(slug) : null;
            if (offen) {
              offeneDbs.delete(slug);
              try { offen.close(); } catch { /* schon zu */ }
            }
            // Unter shfs gelingt das Löschen des Ordners erst, wenn keine Datei mehr offen ist.
            if (ctx.geloescht && !ctx.geloescht.ordnerGeloescht && ctx.geloescht.ordner && existsSync(ctx.geloescht.ordner)) {
              try { rmSync(ctx.geloescht.ordner, { recursive: true, force: true }); }
              catch (e) {
                // Unter shfs scheitert das Loeschen oft an offenen Handles. Dann wenigstens
                // umbenennen, damit der Ordner nicht als aktives Konto stehen bleibt.
                try { renameSync(ctx.geloescht.ordner, `${ctx.geloescht.ordner}.geloescht-${Date.now()}`); }
                catch { console.error(`Konto-Ordner nicht gelöscht: ${ctx.geloescht.ordner}: ${e.message}`); }
              }
            }
            return send(res, 200, { geloescht: true });
          }
          return send(res, CREATED.has(`${req.method} ${p}`) ? 201 : 200, antwort);
        }
        const df = p.match(/^\/api\/diary\/(\d+)\/foto$/);
        if (df) {
          if (req.method !== 'POST') throw new HttpError(405, 'Methode nicht erlaubt');
          const daten = String((await readJson(req))?.daten ?? '');
          const treffer = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(daten);
          if (!treffer) throw new HttpError(400, 'Bild als data-URL erwartet');
          const puffer = Buffer.from(treffer[2], 'base64');
          if (!puffer.length) throw new HttpError(400, 'Bild ist leer');
          if (puffer.length > 8 * 1024 * 1024) throw new HttpError(413, 'Bild ist zu groß (höchstens 8 MB)');
          const name = medienSpeichern(puffer, treffer[1], ctx.pfade);
          if (!name) throw new HttpError(503, 'Bild konnte nicht gespeichert werden');
          setEntryFoto(db, Number(df[1]), name, { ...ctx, user_id: asUser(ctx) });
          return send(res, 200, { foto_url: '/medien/' + name });
        }
        const rf = p.match(/^\/api\/recipes\/(\d+)\/foto$/);
        if (rf) {
          if (req.method !== 'POST') throw new HttpError(405, 'Methode nicht erlaubt');
          const daten = String((await readJson(req))?.daten ?? '');
          const treffer = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(daten);
          if (!treffer) throw new HttpError(400, 'Bild als data-URL erwartet');
          const puffer = Buffer.from(treffer[2], 'base64');
          if (!puffer.length) throw new HttpError(400, 'Bild ist leer');
          if (puffer.length > 8 * 1024 * 1024) throw new HttpError(413, 'Bild ist zu groß (höchstens 8 MB)');
          const name = medienSpeichern(puffer, treffer[1], ctx.pfade);
          if (!name) throw new HttpError(503, 'Bild konnte nicht gespeichert werden');
          return send(res, 200, setRecipeFoto(db, Number(rf[1]), name));
        }
        const dm = p.match(/^\/api\/diary\/(\d+)$/);
        if (dm) {
          const id = Number(dm[1]);
          if (req.method === 'PATCH') return send(res, 200, updateEntry(db, id, await readJson(req), { ...ctx, user_id: asUser(ctx) }));
          if (req.method === 'DELETE') return send(res, 200, deleteEntry(db, id, { user_id: asUser(ctx) }));
          throw new HttpError(405, 'Methode nicht erlaubt');
        }
        const sw = p.match(/^\/api\/(?:discovery|swipe)\/(\d+)$/);
        if (sw) {
          if (req.method !== 'POST') throw new HttpError(405, 'Methode nicht erlaubt');
          const body = await readJson(req);
          return send(res, 200, setSwipeRating(db, asUser(ctx), Number(sw[1]), body?.rating));
        }
        const sup = p.match(/^\/api\/supplements\/(\d+)$/);
        if (sup) {
          if (req.method !== 'DELETE') throw new HttpError(405, 'Methode nicht erlaubt');
          return send(res, 200, supplementLoeschen(db, Number(sup[1])));
        }
        const im = p.match(/^\/api\/injektionen\/(\d+)$/);
        if (im) {
          if (req.method === 'DELETE') return send(res, 200, injektionLoeschen(db, Number(im[1])));
          if (req.method === 'PUT') {
            const body = await readJson(req);
            return send(res, 200, injektionAendern(db, Number(im[1]), body));
          }
          throw new HttpError(405, 'Methode nicht erlaubt');
        }
        const stm = p.match(/^\/api\/schritte\/(\d{4}-\d{2}-\d{2})$/);
        if (stm) {
          if (req.method !== 'DELETE') throw new HttpError(405, 'Methode nicht erlaubt');
          return send(res, 200, deleteSchritte(db, stm[1]));
        }
        const wm = p.match(/^\/api\/progress\/weight\/(\d{4}-\d{2}-\d{2})$/);
        if (wm) {
          if (req.method !== 'DELETE') throw new HttpError(405, 'Methode nicht erlaubt');
          return send(res, 200, deleteWeight(db, wm[1], ctx));
        }
        if (p === '/api/glucose/export.csv') {
          if (req.method !== 'GET') throw new HttpError(405, 'Methode nicht erlaubt');
          const { body, filename } = exportCsv(db, ctx);
          res.writeHead(200, { ...SICHERHEITS_KOPF, 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${filename}"`,
            'cache-control': 'no-store' });
          return res.end(body);
        }
        const gm = p.match(/^\/api\/glucose\/(\d+)$/);
        if (gm) {
          if (req.method === 'PUT') return send(res, 200, updateReading(db, Number(gm[1]), await readJson(req), ctx));
          if (req.method !== 'DELETE') throw new HttpError(405, 'Methode nicht erlaubt');
          return send(res, 200, deleteReading(db, Number(gm[1]), ctx));
        }
        const am = p.match(/^\/api\/glucose\/adjustments\/(\d+)\/revoke$/);
        if (am) {
          if (req.method !== 'POST') throw new HttpError(405, 'Methode nicht erlaubt');
          return send(res, 200, revokeAdjustment(db, Number(am[1]), ctx));
        }
        const em = p.match(/^\/api\/extras\/(\d+)$/);
        if (em) {
          if (req.method !== 'DELETE') throw new HttpError(405, 'Methode nicht erlaubt');
          return send(res, 200, removeExtra(db, Number(em[1]), ctx));
        }
        const pm = p.match(/^\/api\/products\/([^/]+)$/);
        if (pm) {
          if (req.method !== 'GET') throw new HttpError(405, 'Methode nicht erlaubt');
          const prod = await produktNachCode(db, pm[1], ctx);
          if (prod) return send(res, 200, prod);
          throw new HttpError(404, 'Produkt nicht gefunden');
        }
        const rm = p.match(/^\/api\/recipes\/(\d+)\/rating$/);
        if (rm) {
          if (req.method !== 'POST') throw new HttpError(405, 'Methode nicht erlaubt');
          return send(res, 200, setRating(db, Number(rm[1]), await readJson(req), ctx.userId));
        }
        const m = p.match(/^\/api\/recipes(?:\/(\d+))?$/);
        if (!m) throw new HttpError(404, 'Unbekannter Pfad');
        // „0" ist keine Sammlung: m[1] kann „0" sein, und Number('0') ist falsch — deshalb ausdrücklich prüfen.
        const id = m[1] === undefined ? null : Number(m[1]);
        if (id !== null && id <= 0) throw new HttpError(404, 'Rezept nicht gefunden');
        if (id === null) {
          if (req.method === 'GET') return send(res, 200, searchRecipes(db, Object.fromEntries(url.searchParams)));
          if (req.method === 'POST') return send(res, 201, createRecipe(db, await readJson(req)));
        } else {
          if (req.method === 'GET') return send(res, 200, recipeForPerson(db, id, Object.fromEntries(url.searchParams), ctx.userId));
          if (req.method === 'PUT') return send(res, 200, updateRecipe(db, id, await readJson(req)));
          if (req.method === 'DELETE') { if (!deleteRecipe(db, id)) throw new HttpError(404, 'Rezept nicht gefunden'); return send(res, 200, { ok: true }); }
        }
        throw new HttpError(405, 'Methode nicht erlaubt');
      }
      if (p.startsWith('/medien/')) {
        // Chat-Bilder hängen am Konto, nicht am geteilten Tor-Passwort.
        if (kontoPflicht && !konto) throw new HttpError(401, 'Anmeldung erforderlich');
        const ordner = konto?.slug ? pfadeFuer(join(USER_ROOT, konto.slug)).medien : benutzerPfade()?.medien ?? null;
        return await sendMedium(req, res, ordner, p);
      }
      if (p.startsWith('/fotos/')) return await sendFoto(req, res, photoDir, p);
      if (produktBild) {
        if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Methode nicht erlaubt');
        if (kontoPflicht && !konto) throw new HttpError(401, 'Anmeldung erforderlich');
        const { body, type } = await loadProductImage(getProduct(db, produktBild[1]));
        res.writeHead(200, { ...SICHERHEITS_KOPF, 'content-type': type, 'content-length': body.length,
          'cache-control': IMAGE_CACHE, 'x-kostbar-image-source': 'Open Food Facts' });
        return res.end(req.method === 'HEAD' ? undefined : body);
      }
      const root = imageRoot(p);
      if (root) return await sendImage(req, res, katalogDir, p, root);
      if (req.method !== 'GET') throw new HttpError(405, 'Methode nicht erlaubt');
      let rel;
      try { rel = decodeURIComponent(p); } catch { throw new HttpError(400, 'Ungültiger Pfad'); }
      if (rel.includes('\0')) throw new HttpError(400, 'Ungültiger Pfad');
      if (rel.endsWith('/')) rel += 'index.html';
      const file = normalize(join(publicDir, rel));
      if (file !== publicDir && !file.startsWith(publicDir + sep)) throw new HttpError(403, 'Verboten');
      const ziel = file === publicDir ? file : await liegtImOrdner(await echterPfad(file), publicDir);
      let data;
      try { data = await readFile(ziel); } catch { throw new HttpError(404, 'Nicht gefunden'); }
      // Service Worker und Startseite nie aus dem HTTP-Cache bedienen, sonst bleibt eine alte
      // app.js haengen und neue Versionen kommen beim Nutzer nicht an.
      const startseite = p === '/' || p === '/index.html';
      const kopf = p === '/sw.js' || startseite ? { 'cache-control': 'no-cache, must-revalidate' } : {};
      if (startseite) kopf['content-security-policy'] = startseitenCsp(data);
      return send(res, 200, data, MIME[extname(ziel)] ?? 'application/octet-stream', kopf);
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message, errors: e.errors });
      if (e instanceof PreferenceError) {
        const status = e.code === 'RECIPE_NOT_FOUND' ? 404 : 400;
        return send(res, status, { error: e.message, errors: [{ field: 'rating', message: e.message }] });
      }
      console.error(e.message);
      return send(res, 500, { error: 'Interner Fehler' });
    }
  };
}
