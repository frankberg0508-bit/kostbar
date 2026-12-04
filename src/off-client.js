// Open-Food-Facts-Client (SPEC-2 O1/O3): Live-Abfrage eines Barcodes und Übersetzung der OFF-Antwort in die
// Felder der lokalen `products`-Tabelle. Nur erwartbare Netzfehler werden zu OffError; Programmierfehler fliegen weiter.
// Zugangsdaten (O3) kommen ausschließlich aus der Umgebung und werden nie Teil einer Antwort oder eines Protokolls.
import { OFF_LICENSE, normalizeOffProduct } from './off-normalize.js';

export const OFF_BASE = 'https://world.openfoodfacts.org';
export const OFF_USER_AGENT = 'Kostbar/0.1 (privates Projekt)';
export { OFF_LICENSE } from './off-normalize.js';
const BARCODE = /^\d{6,14}$/;
const FELDER = ['code', 'product_name', 'product_name_de', 'brands', 'quantity', 'nutriments', 'categories_tags',
  'nutriscore_grade', 'image_front_small_url', 'image_small_url', 'last_modified_t'];
const SUCH_FELDER = ['code', 'product_name', 'product_name_de', 'brands', 'quantity', 'nutriments', 'categories_tags',
  'nutriscore_grade', 'image_front_small_url', 'image_small_url', 'last_modified_t'];

export class OffError extends Error {
  constructor(message) { super(message); this.name = 'OffError'; }
}

export { normalizeOffProduct } from './off-normalize.js';

// Client für genau einen OFF-Zielserver. fetchImpl ist injizierbar; Tests sprechen nie mit dem Netz.
export function createOffClient({ base = OFF_BASE, fetchImpl = globalThis.fetch, timeoutMs = 5000,
  userAgent = OFF_USER_AGENT, user = null, password = null } = {}) {
  const root = String(base ?? OFF_BASE).replace(/\/+$/, '');
  // G5-Review, zweite Runde: Zugangsdaten dürfen nur über TLS gehen. http ist allein für lokale Testdoubles da.
  let ziel;
  try { ziel = new URL(root); } catch { throw new Error('OFF_BASE ist keine gültige Adresse'); }
  const lokal = ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(ziel.hostname);
  if (ziel.protocol !== 'https:' && !(ziel.protocol === 'http:' && lokal)) {
    throw new Error('OFF_BASE muss https sein (http nur lokal zum Testen)');
  }
  // Zugangsdaten bleiben in dieser Closure; nach außen geht nur „vorhanden oder nicht" (O3).
  const konto = Boolean(user && password);
  const menge = (p) => `${p.pack_amount} ${p.pack_unit === 'stk' ? 'Stück' : p.pack_unit}`;

  async function anfrage(url, { method = 'GET', body, headers = {} } = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      // Umleitungen nicht folgen: Ein 307/308 auf einen fremden Host würde die Zugangsdaten erneut senden.
      const res = await fetchImpl(url, { method, body, signal: ctrl.signal, redirect: 'error',
        headers: { 'user-agent': userAgent, accept: 'application/json', ...headers } });
      // Der Rumpf gehört zum Zeitlimit: OFF kann die Kopfzeilen sofort senden und den Rumpf hängen lassen.
      // Ohne dieses Lesen im geschützten Bereich würde der Aufruf die zugesagte Zeitgrenze überschreiten.
      const text = await res.text();
      return { status: res.status, ok: res.ok, text, retryAfter: res.headers?.get?.('retry-after') ?? null };
    } catch (e) {
      const grund = e?.name === 'AbortError' ? 'Zeitüberschreitung' : 'nicht erreichbar';
      throw new OffError(`Open Food Facts ist gerade nicht erreichbar (${grund})`);
    } finally {
      clearTimeout(timer);
    }
  }

  function alsJson(antwort) {
    try { return JSON.parse(antwort.text); } catch { throw new OffError('Open Food Facts liefert keine gültige Antwort'); }
  }

  const warte = (ms) => new Promise((fertig) => setTimeout(fertig, ms));
  const retryMs = (antwort, versuch) => {
    const sekunden = Number(antwort.retryAfter);
    if (Number.isFinite(sekunden) && sekunden > 0) return Math.min(8000, Math.ceil(sekunden * 1000));
    return Math.min(8000, 600 * 2 ** versuch);
  };

  // Textsuche über den OFF-Suchdienst. Die API ist rate-limitiert; 429/503 werden mit
  // Retry-After bzw. exponentiellem Backoff erneut versucht. Der Aufrufer kann zusätzlich
  // eine eigene Warteschlange (max. eine Anfrage, Mindestabstand) davorlegen.
  async function suche(text, { limit = 24, page = 1, versuche = 2 } = {}) {
    const begriff = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (begriff.length < 2) return { total: 0, page: 1, pages: 0, items: [] };
    const menge = Math.max(1, Math.min(50, Number(limit) || 24));
    const seite = Math.max(1, Math.min(100, Number(page) || 1));
    const url = `${root}/cgi/search.pl?search_terms=${encodeURIComponent(begriff)}&search_simple=1&action=process&json=1`
      + `&page_size=${menge}&page=${seite}&fields=${SUCH_FELDER.join(',')}`;
    let antwort = null;
    for (let versuch = 0; versuch <= versuche; versuch += 1) {
      antwort = await anfrage(url);
      if (antwort.ok || (antwort.status !== 429 && antwort.status !== 503)) break;
      if (versuch === versuche) break;
      await warte(retryMs(antwort, versuch));
    }
    if (!antwort.ok) throw new OffError(`Open Food Facts Suche antwortet mit ${antwort.status}`);
    const daten = alsJson(antwort);
    const liste = Array.isArray(daten?.products) ? daten.products : [];
    const items = liste.map((p) => normalizeOffProduct({ status: 1, product: p }, { today: new Date().toISOString().slice(0, 10) }))
      .filter(Boolean);
    const total = Math.max(0, Number(daten?.count) || items.length);
    const pages = Math.max(1, Math.ceil(total / menge));
    return { total, page: seite, pages, items, source: 'off-search', license: OFF_LICENSE };
  }

  async function fotosHochladen(barcode, fotos = null) {
    if (!konto) throw new OffError('Kein Open-Food-Facts-Konto hinterlegt');
    for (const art of ['front', 'nutrition']) {
      const foto = fotos?.[art];
      if (!foto) continue;
      const fd = new FormData();
      fd.set('code', barcode);
      fd.set('user_id', user);
      fd.set('password', password);
      fd.set('imagefield', art);
      fd.set(`imgupload_${art}`, new Blob([foto.data], { type: foto.mime }), `${barcode}-${art}.${foto.ext}`);
      const r = await anfrage(`${root}/cgi/product_image_upload.pl`, { method: 'POST', body: fd });
      if (!r.ok) throw new OffError(`Open Food Facts hat das Foto nicht angenommen (${r.status})`);
      // Wie beim Produkt-Upload kann OFF mit 200 und {"status":0} ablehnen.
      let antwort = null;
      try { antwort = JSON.parse(r.text); } catch { /* z. B. HTML */ }
      if (antwort && antwort.status === 0) throw new OffError('Open Food Facts hat das Foto nicht angenommen');
    }
  }

  return {
    base: root,
    hasCredentials: konto,
    search: suche,
    // O1: Produkt anhand des Barcodes holen. null = OFF kennt es nicht oder die Daten taugen nicht.
    async lookup(barcode, { today } = {}) {
      if (!BARCODE.test(String(barcode))) return null;
      const url = `${root}/api/v2/product/${encodeURIComponent(barcode)}.json?fields=${FELDER.join(',')}`;
      const res = await anfrage(url);
      if (res.status === 404) return null;
      if (!res.ok) throw new OffError(`Open Food Facts antwortet mit ${res.status}`);
      return normalizeOffProduct(alsJson(res), { ...(today ? { today } : {}), allowIncomplete: true });
    },

    // O5: Kennt OFF den Barcode überhaupt? Das ist bewusst unabhängig davon, ob die Daten für uns brauchbar sind —
    // ein vorhandenes Produkt mit unvollständigen Angaben darf trotzdem nicht überschrieben werden.
    async exists(barcode) {
      if (!BARCODE.test(String(barcode))) return false;
      const url = `${root}/api/v2/product/${encodeURIComponent(barcode)}.json?fields=code`;
      const res = await anfrage(url);
      if (res.status === 404) return false;
      if (!res.ok) throw new OffError(`Open Food Facts antwortet mit ${res.status}`);
      const data = alsJson(res);
      return data?.status !== 0 && Boolean(data?.product);
    },

    // O2: Produktdaten und Fotos hochladen. Der Aufrufer prüft vorher, ob OFF das Produkt schon kennt (O5).
    async uploadProduct(p, fotos = null) {
      if (!konto) throw new OffError('Kein Open-Food-Facts-Konto hinterlegt');
      const form = new URLSearchParams({
        code: p.barcode, user_id: user, password,
        lang: 'de', product_name: p.name, product_name_de: p.name,
        brands: p.brand ?? '', quantity: menge(p), nutrition_data_per: '100g',
        'energy-kcal_100g': String(p.kcal), carbohydrates_100g: String(p.carbs),
        proteins_100g: String(p.protein), fat_100g: String(p.fat),
        categories: 'Kostbar', comment: 'Erfasst mit Kostbar',
      });
      for (const [feld, wert] of [['sugars_100g', p.sugar], ['fiber_100g', p.fiber], ['salt_100g', p.salt]]) {
        if (wert != null) form.set(feld, String(wert));
      }
      // Die aktuelle OFF-Schreib-API speichert Nährstoffe über `nutriment_<id>` und eine eigene Einheit.
      // Die alten `*_100g`-Felder bleiben zusätzlich gesetzt, werden von OFF aber beim Schreiben ignoriert.
      for (const [id, wert, einheit] of [
        ['energy-kcal', p.kcal, 'kcal'], ['carbohydrates', p.carbs, 'g'], ['proteins', p.protein, 'g'],
        ['fat', p.fat, 'g'], ['sugars', p.sugar, 'g'], ['fiber', p.fiber, 'g'], ['salt', p.salt, 'g'],
      ]) {
        if (wert == null) continue;
        form.set(`nutriment_${id}`, String(wert));
        form.set(`nutriment_${id}_unit`, einheit);
      }
      const res = await anfrage(`${root}/cgi/product_jqm2.pl`, { method: 'POST', body: form.toString(),
        headers: { 'content-type': 'application/x-www-form-urlencoded' } });
      if (!res.ok) throw new OffError(`Open Food Facts antwortet mit ${res.status}`);
      let antwort = null;
      try { antwort = JSON.parse(res.text); } catch { /* OFF antwortet je nach Fehler auch mit HTML */ }
      if (antwort && antwort.status === 0) throw new OffError('Open Food Facts hat das Produkt nicht angenommen');
      await fotosHochladen(p.barcode, fotos);
    },

    // O4: Fotos getrennt hochladen, damit ein Fehlversuch später nachgeholt werden kann, ohne die Produktdaten
    // ein zweites Mal zu senden.
    uploadPhotos: fotosHochladen,
  };
}

// Konfiguration aus der Umgebung (O3): OFF_BASE überschreibt den Zielserver, Standard ist die Produktion.
// OFF_USER/OFF_PASSWORD werden nur hier gelesen und nie zurückgegeben.
export function offClientFromEnv(env = process.env, opts = {}) {
  return createOffClient({ base: env.OFF_BASE || OFF_BASE, user: env.OFF_USER || null,
    password: env.OFF_PASSWORD || null, ...opts });
}
