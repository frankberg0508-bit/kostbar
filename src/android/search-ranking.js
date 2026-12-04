// Lokale Suche für den Android-Produktcache. Bewusst ohne SQLite-FTS:
// sql.js bringt kein FTS5 mit. Normalisierung, Ranking und Tippfehlerprüfung
// liegen hier getrennt von der Persistenz, damit sie ohne WebView testbar sind.

export const normalizeSearchText = (value) => String(value ?? '')
  .toLowerCase()
  .replace(/ß/g, 'ss')
  .normalize('NFKD')
  .replace(/\p{M}/gu, '')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

export const searchTokens = (value) => normalizeSearchText(value).split(/\s+/).filter(Boolean);

function levenshtein(a, b, max = 2) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (cur[j] < best) best = cur[j];
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

const words = (value) => normalizeSearchText(value).split(/\s+/).filter(Boolean);

function scoreOne(product, query, tokens) {
  const name = normalizeSearchText(product.name);
  const brand = normalizeSearchText(product.brand);
  const nameWords = words(product.name);
  const brandWords = words(product.brand);
  if (!name && !brand) return Infinity;
  if (name === query) return 0;
  if (brand === query) return 1;
  if (name.startsWith(query)) return 2;
  if (nameWords.some((word) => word.startsWith(query))) return 3;
  if (tokens.every((token) => nameWords.some((word) => word.startsWith(token)))) return 4;
  if (name.includes(query)) return 5;
  if (brandWords.some((word) => word.startsWith(query))) return 6;
  if (brand.includes(query)) return 7;
  if (tokens.every((token) => name.includes(token))) return 8;

  // Tippfehler nur für kurze, eindeutige Suchwörter: hohe Trefferquote,
  // ohne bei langen Freitexten beliebige Ergebnisse einzusortieren.
  if (tokens.length <= 3) {
    for (const token of tokens) {
      if (token.length < 4) continue;
      if (nameWords.some((word) => Math.abs(word.length - token.length) <= 2 && levenshtein(token, word, 1) <= 1)) return 12;
      if (brandWords.some((word) => Math.abs(word.length - token.length) <= 2 && levenshtein(token, word, 1) <= 1)) return 13;
    }
  }
  return Infinity;
}

export function rankProducts(products, text, { limit = 24, offset = 0 } = {}) {
  const query = normalizeSearchText(text);
  const tokens = searchTokens(text);
  if (!query) return { total: 0, items: [], source: 'cache' };
  const ranked = [];
  for (const product of products) {
    const score = scoreOne(product, query, tokens);
    if (!Number.isFinite(score)) continue;
    ranked.push({ product, score });
  }
  ranked.sort((a, b) => a.score - b.score
    || String(a.product.name ?? '').localeCompare(String(b.product.name ?? ''), 'de', { sensitivity: 'base' })
    || String(a.product.barcode ?? '').localeCompare(String(b.product.barcode ?? '')));
  return {
    total: ranked.length,
    items: ranked.slice(offset, offset + limit).map(({ product }) => product),
  };
}

export function mergeProducts(...listen) {
  const byBarcode = new Map();
  for (const liste of listen) {
    for (const product of Array.isArray(liste) ? liste : []) {
      const barcode = String(product?.barcode ?? '');
      if (!barcode) continue;
      const alt = byBarcode.get(barcode);
      if (!alt || Number(product.last_modified ?? 0) > Number(alt.last_modified ?? 0)) byBarcode.set(barcode, product);
    }
  }
  return [...byBarcode.values()];
}

export function productFromOff(item, today = new Date().toISOString().slice(0, 10)) {
  if (!item?.barcode || !item?.name) return null;
  return {
    barcode: String(item.barcode),
    name: String(item.name).slice(0, 200),
    brand: String(item.brand ?? '').slice(0, 100),
    store: item.store ?? null,
    pack_amount: item.pack_amount ?? null,
    pack_unit: item.pack_unit ?? null,
    kcal: item.kcal ?? null,
    carbs: item.carbs ?? null,
    sugar: item.sugar ?? null,
    protein: item.protein ?? null,
    fat: item.fat ?? null,
    fiber: item.fiber ?? null,
    salt: item.salt ?? null,
    image_url_remote: item.image_url_remote ?? null,
    image_source: item.image_source ?? null,
    license: item.license ?? null,
    source: item.source ?? 'off-live',
    as_of: item.as_of ?? today,
    nutriscore: item.nutriscore ?? null,
    categories: item.categories ?? null,
    last_modified: item.last_modified ?? null,
  };
}
