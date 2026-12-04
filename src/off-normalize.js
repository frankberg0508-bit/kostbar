// Browser- und serverseitig nutzbare OFF-Normalisierung. Bewusst ohne Node-Importe,
// damit derselbe Code im Service Worker, in Tests und im Android-WebView läuft.
export const OFF_LICENSE = 'Daten ODbL, Bild CC BY-SA 3.0, Open Food Facts';

const BARCODE = /^\d{6,14}$/;
const BILD = /^https:\/\/([a-z0-9-]+\.)*openfoodfacts\.org\//;

const UNIT = {
  g: ['g', 1], gr: ['g', 1], grs: ['g', 1], gramm: ['g', 1], gram: ['g', 1], grams: ['g', 1], kg: ['g', 1000], mg: ['g', 0.001],
  ml: ['ml', 1], cl: ['ml', 10], dl: ['ml', 100], l: ['ml', 1000], ltr: ['ml', 1000], liter: ['ml', 1000], litre: ['ml', 1000],
  'stück': ['stk', 1], stk: ['stk', 1], 'stk.': ['stk', 1], st: ['stk', 1], 'st.': ['stk', 1], pcs: ['stk', 1], 'pcs.': ['stk', 1], pc: ['stk', 1],
};
const NUM = String.raw`(\d+(?:[.,]\d+)?)`;
const EINZELN = new RegExp(`^${NUM}\\s*([a-zäöüß.]+)$`);
const MEHRFACH = new RegExp(`^(\\d+)\\s*[x×*]\\s*${NUM}\\s*([a-zäöüß.]+)$`);

function zahl(s) {
  if (/^[1-9]\d*[.,]\d{3}$/.test(s)) return null;
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function einfach(s) {
  let m = s.match(MEHRFACH), anzahl = 1, wert, einheit;
  if (m) { anzahl = Number(m[1]); wert = zahl(m[2]); einheit = m[3]; }
  else if ((m = s.match(EINZELN))) { wert = zahl(m[1]); einheit = m[2]; }
  else return null;
  const u = UNIT[einheit];
  if (!u || wert == null) return null;
  const amount = Math.round(anzahl * wert * u[1] * 100) / 100;
  return amount > 0 && amount < 1e6 ? { amount, unit: u[0] } : null;
}

export function parseQuantity(text) {
  if (typeof text !== 'string') return null;
  const s = text.toLowerCase().replace(/\s+/g, ' ').trim()
    .replace(/^(netto(füllmenge|gewicht)?|füllmenge|inhalt)\s*:?\s*/, '')
    .replace(/\s*(℮|\be)$/, '');
  const r = einfach(s);
  if (r) return r;
  const k = s.match(/^([^()]+?)\s*\([^()]*\)$/);
  return k ? einfach(k[1]) : null;
}

const fin = (v) => typeof v === 'number' && Number.isFinite(v);

export function checkNutrition({ kcal, carbs, protein, fat, fiber, polyols, alcohol }) {
  if (![kcal, carbs, protein, fat].every(fin)) return 'naehrwerte_fehlen';
  if ([kcal, carbs, protein, fat].some(v => v < 0) || carbs > 100 || protein > 100 || fat > 100 || kcal > 950) return 'unplausibel_bereich';
  if (carbs + protein + fat > 105) return 'unplausibel_summe';
  const pol = fin(polyols) && polyols > 0 ? Math.min(polyols, carbs) : 0;
  const bal = fin(fiber) && fiber > 0 && fiber <= 100 ? fiber : 0;
  const alk = fin(alcohol) && alcohol > 0 && alcohol <= 100 ? alcohol * 0.789 : 0;
  const erwartet = (carbs - pol) * 4 + pol * 2.4 + protein * 4 + fat * 9 + bal * 2 + alk * 7;
  if (Math.abs(erwartet - kcal) > Math.max(0.25 * kcal, 15)) return 'unplausibel_energie';
  return null;
}

const text = (v, max) => {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, max) : null;
};
const num = (v) => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const rund = (v, s = 100) => (v == null ? null : Math.round(v * s) / s);
const opt100 = (v) => (v != null && v >= 0 && v <= 100 ? rund(v) : null);
const todayIso = () => new Date().toISOString().slice(0, 10);

export function normalizeOffProduct(data, { today = todayIso(), allowIncomplete = false } = {}) {
  if (!data || data.status === 0 || !data.product) return null;
  const p = data.product;
  const barcode = String(p.code ?? data.code ?? '').trim();
  if (!BARCODE.test(barcode)) return null;
  const name = text(p.product_name_de, 200) ?? text(p.product_name, 200);
  if (!name) return null;

  const n = p.nutriments ?? {};
  const werte = {
    kcal: num(n['energy-kcal_100g']),
    carbs: num(n.carbohydrates_100g),
    protein: num(n.proteins_100g),
    fat: num(n.fat_100g),
    fiber: num(n.fiber_100g),
    polyols: num(n.polyols_100g),
    alcohol: num(n.alcohol_100g),
  };
  const nahrwertProblem = checkNutrition(werte);
  // Live-Treffer mit Name und Fotos dürfen auch ohne Nährwerte im Katalog erscheinen.
  // Unplausible Werte bleiben gesperrt; der eigene Etikett-Scan kann fehlende Werte ergänzen.
  if (nahrwertProblem && !(allowIncomplete && nahrwertProblem === 'naehrwerte_fehlen')) return null;

  const menge = parseQuantity(p.quantity);
  const bild = String(p.image_front_small_url || p.image_small_url || '').trim();
  const ns = String(p.nutriscore_grade ?? '').trim().toLowerCase();
  const kat = (Array.isArray(p.categories_tags) ? p.categories_tags : String(p.categories_tags ?? '').split(','))
    .map(s => String(s).trim()).filter(Boolean).slice(-5).join(',');
  const lm = num(p.last_modified_t);

  return {
    barcode,
    name,
    brand: text(String(p.brands ?? '').split(',')[0], 100) ?? '',
    store: null,
    pack_amount: menge?.amount ?? null,
    pack_unit: menge?.unit ?? null,
    kcal: rund(werte.kcal, 10),
    carbs: rund(werte.carbs),
    sugar: opt100(num(n.sugars_100g)),
    protein: rund(werte.protein),
    fat: rund(werte.fat),
    fiber: opt100(werte.fiber),
    salt: opt100(num(n.salt_100g)),
    image_url_remote: BILD.test(bild) ? bild.slice(0, 500) : null,
    image_source: `https://world.openfoodfacts.org/product/${barcode}`,
    license: OFF_LICENSE,
    source: 'off-export',
    as_of: today,
    nutriscore: /^[a-e]$/.test(ns) ? ns : null,
    categories: kat ? kat.slice(0, 300) : null,
    last_modified: lm == null ? null : Math.trunc(lm),
  };
}

export const OFF_BARCODE = BARCODE;
