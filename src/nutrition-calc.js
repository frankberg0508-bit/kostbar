// Nährwerte je Portion aus Zutaten (je 100 g) × Menge. Rein, ohne DB.
// Eingabe im Katalogformat: rezept { portionen, zutaten:[{key, menge, einheit}] },
// zutaten: Map key → { je100g:{kcal,kh,eiweiss,fett}, stueckGewicht_g }.
// Nichts wird stillschweigend 0: unbekannte Keys, fehlende Umrechnung oder Werte landen in der Fehlerliste.

// Gramm je Einheit; ml ≈ g. EL/TL als Faustwert (Öl: 1 EL ≈ 10 g), Prise zählt nicht.
export const UNIT_GRAMS = { g: 1, ml: 1, el: 10, tl: 4, prise: 0 };
const FIELDS = ['kcal', 'kh', 'eiweiss', 'fett'];
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export function toGrams(menge, einheit, zutat) {
  if (einheit === 'stk') {
    const w = zutat?.stueckGewicht_g;
    if (!isNum(w) || w <= 0) throw new Error('kein Stückgewicht hinterlegt, „stk" nicht umrechenbar');
    return menge * w;
  }
  if (!Object.hasOwn(UNIT_GRAMS, einheit)) throw new Error(`Einheit „${einheit}" nicht umrechenbar`);
  return menge * UNIT_GRAMS[einheit];
}

// Projektregel: kcal und KH nie abrunden. Kleiner Abzug, damit Gleitkomma-Reste (46,000…01) nicht aufrunden.
const up = (x) => Math.max(0, Math.ceil(x - 1e-9));

export function calcRecipeNutrition(rezept, zutaten) {
  const errors = [];
  const err = (key, message) => errors.push({ key, message });
  const portionen = rezept?.portionen;
  if (!isNum(portionen) || portionen <= 0) err('portionen', 'Portionen müssen > 0 sein');
  const liste = Array.isArray(rezept?.zutaten) ? rezept.zutaten : [];
  if (!liste.length) err('zutaten', 'Keine Zutaten');
  const sum = { kcal: 0, kh: 0, eiweiss: 0, fett: 0 };
  for (const z of liste) {
    const key = z?.key;
    const zutat = typeof key === 'string' ? zutaten.get(key) : undefined;
    if (!zutat) { err(String(key), `Zutat „${key}" unbekannt`); continue; }
    if (!isNum(z.menge) || z.menge < 0) { err(key, 'Menge muss eine Zahl ≥ 0 sein'); continue; }
    const fehlt = FIELDS.filter(f => !isNum(zutat.je100g?.[f]) || zutat.je100g[f] < 0);
    if (fehlt.length) { err(key, `Nährwerte je 100 g fehlen: ${fehlt.join(', ')}`); continue; }
    let g;
    try { g = toGrams(z.menge, z.einheit, zutat); } catch (e) { err(key, e.message); continue; }
    for (const f of FIELDS) sum[f] += g * zutat.je100g[f] / 100;
  }
  if (errors.length) return { perServing: null, errors };
  const p = (f) => sum[f] / portionen;
  return { perServing: { kcal: up(p('kcal')), kh: up(p('kh')), eiweiss: Math.round(p('eiweiss')), fett: Math.round(p('fett')) }, errors };
}
