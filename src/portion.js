// Portionen nach Person (SPEC-Fassung 2, P1). Rein, ohne DB.
// Faktor je Slot = Zielanteil kcal / Rezept-kcal je Portion, begrenzt auf 0,75 … 1,5.
// Zutaten in Alltagsmaß: Stück ganz (halbe Stück bleiben halbe), Gramm/ml auf 5 (unter 5 auf 1), Löffel auf ½, Prise bleibt.
// Verschiebt die Rundung die Kohlenhydrate einer Portion um mehr als 5 g, wird über die KH-reichste Gramm-Zutat ausgeglichen.
import { UNIT_GRAMS } from './nutrition-calc.js';

export const FACTOR_MIN = 0.75;
export const FACTOR_MAX = 1.5;
export const MAX_CARB_SHIFT = 5;

const r1 = (x) => Math.round(x * 10) / 10;
const up1 = (x) => Math.ceil(x * 10 - 1e-6) / 10; // kcal, KH und Zucker nie abrunden (Projektregel)

export const slotKcal = (targets, role) => targets.kcal * (targets.shares?.[role] ?? 0);

export function portionFactor(recipeKcal, targetKcal) {
  if (!(recipeKcal > 0) || !(targetKcal > 0)) return 1;
  return Math.min(FACTOR_MAX, Math.max(FACTOR_MIN, targetKcal / recipeKcal));
}

// Einheitenklassen (Einheiten stehen als Anzeigetext in der DB: „Stück", „EL", „g" … bzw. bei Startrezepten „Scheiben", „Dose").
const COUNT = new Set(['stück', 'stk', 'scheibe', 'scheiben', 'dose', 'dosen', 'bund', 'zehe', 'zehen', 'packung']);
const SPOON = new Set(['el', 'tl']);
const MASS = new Set(['g', 'ml']);
export const unitClass = (unit) => {
  const u = String(unit ?? '').trim().toLowerCase();
  return COUNT.has(u) ? 'count' : SPOON.has(u) ? 'spoon' : MASS.has(u) ? 'mass' : 'other';
};
const UNIT_KEY = { 'stück': 'stk', stk: 'stk', g: 'g', ml: 'ml', el: 'el', tl: 'tl', prise: 'prise' };

const roundTo = (x, step) => Math.round(x / step + 1e-9) * step;

// amount = bereits skalierte Menge, original = Menge im Rezept (bestimmt, ob halbe Stück erlaubt sind).
export function roundAmount(amount, unit, original = amount) {
  switch (unitClass(unit)) {
    case 'count': {
      const step = Number.isInteger(original) ? 1 : 0.5;
      return original > 0 ? Math.max(step, roundTo(amount, step)) : 0;
    }
    case 'spoon': return original > 0 ? Math.max(0.5, roundTo(amount, 0.5)) : 0;
    case 'mass': return amount < 5 ? (original > 0 ? Math.max(1, Math.round(amount)) : 0) : roundTo(amount, 5);
    default: return original; // Prise, „etwas" … bleiben
  }
}

// Gramm einer Menge (für die KH-Prüfung); null = nicht umrechenbar (dann zählt die Zutat nicht zur Verschiebung).
function grams(amount, unit, info) {
  const k = UNIT_KEY[String(unit ?? '').trim().toLowerCase()];
  if (k === 'stk') return info?.piece_weight_g > 0 ? amount * info.piece_weight_g : null;
  return k && k in UNIT_GRAMS ? amount * UNIT_GRAMS[k] : null;
}

// ingredients: [{name, amount, unit, ingredient_key}] für das ganze Rezept (servings Portionen).
// info: Map ingredient_key → {carbs (je 100 g), piece_weight_g}. Ergebnis: Mengen für das ganze Rezept, skaliert.
export function scaleIngredients(ingredients, factor, { info = new Map(), servings = 1 } = {}) {
  const rows = ingredients.map(i => {
    const exact = i.amount * factor;
    const inf = i.ingredient_key ? info.get(i.ingredient_key) : null;
    const carbs100 = inf && Number.isFinite(inf.carbs) ? inf.carbs : null;
    return { ...i, exact, amount: roundAmount(exact, i.unit, i.amount), inf, carbs100 };
  });
  const carbsOf = (row, amount) => {
    if (row.carbs100 == null) return 0;
    const g = grams(amount, row.unit, row.inf);
    return g == null ? 0 : g * row.carbs100 / 100;
  };
  const shift = () => rows.reduce((s, row) => s + carbsOf(row, row.amount) - carbsOf(row, row.exact), 0) / servings;
  let carbs_shift = shift(), adjusted = null;
  // Zeilen, deren Menge absichtlich von „exakt × Faktor" abweicht (KH-Ausgleich). Für Summen (Einkaufsliste)
  // zählt diese Menge, nicht die ungerundete Rechnung.
  const absichtlich = new Set();
  if (Math.abs(carbs_shift) > MAX_CARB_SHIFT) {
    // Ausgleich über die Gramm-Zutat mit den meisten KH je 100 g: das 5-g-Vielfache (≥ 5 g), das die Verschiebung am kleinsten macht.
    const kandidat = rows.filter(row => unitClass(row.unit) === 'mass' && row.carbs100 > 0 && row.amount >= 5)
      .sort((a, b) => b.carbs100 - a.carbs100)[0];
    if (kandidat) {
      const ideal = kandidat.amount - carbs_shift * servings * 100 / kandidat.carbs100;
      let best = kandidat.amount, bestAbs = Math.abs(carbs_shift);
      for (const m of [Math.floor(ideal / 5) * 5, Math.ceil(ideal / 5) * 5]) {
        if (m < 5) continue;
        const alt = kandidat.amount; kandidat.amount = m;
        const s = Math.abs(shift());
        kandidat.amount = alt;
        if (s < bestAbs - 1e-9) { best = m; bestAbs = s; }
      }
      if (best !== kandidat.amount) {
        kandidat.amount = best; absichtlich.add(kandidat); adjusted = kandidat.ingredient_key; carbs_shift = shift();
      }
    }
  }
  if (Math.abs(carbs_shift) > MAX_CARB_SHIFT) {
    // Keine passende Gramm-Zutat: die KH-reichste Stückzutat darf dann in halben Stück stehen (z. B. 3½ Kartoffeln).
    const stueck = rows.filter(row => unitClass(row.unit) === 'count' && row.carbs100 > 0)
      .sort((a, b) => carbsOf(b, b.exact) - carbsOf(a, a.exact))[0];
    if (stueck) {
      const alt = stueck.amount;
      let best = alt, bestAbs = Math.abs(carbs_shift);
      for (const m of [Math.floor(stueck.exact * 2) / 2, Math.ceil(stueck.exact * 2) / 2]) {
        if (m < 0.5) continue;
        stueck.amount = m;
        const s = Math.abs(shift());
        if (s < bestAbs - 1e-9) { best = m; bestAbs = s; }
      }
      stueck.amount = best;
      if (best !== alt) { absichtlich.add(stueck); adjusted = stueck.ingredient_key; carbs_shift = shift(); }
    }
  }
  return {
    ingredients: rows.map(row => {
      const { exact, inf, carbs100, ...i } = row;
      // exact = Rechnung ohne Anzeige-Rundung; bei bewusstem KH-Ausgleich die ausgeglichene Menge.
      return { ...i, exact: Math.round((absichtlich.has(row) ? row.amount : exact) * 100) / 100 };
    }),
    carbs_shift: Math.round(carbs_shift * 100) / 100, adjusted,
  };
}

// Plan-Element: Nährwerte je Portion × Faktor; Grundwerte unter base.
export function scaleItem(recipe, factor) {
  const base = { kcal: recipe.kcal, carbs: recipe.carbs, protein: recipe.protein, fat: recipe.fat, sugar_free: recipe.sugar_free ?? 0 };
  return { ...recipe, factor, base,
    kcal: up1(base.kcal * factor), carbs: up1(base.carbs * factor), protein: r1(base.protein * factor), fat: r1(base.fat * factor),
    sugar_free: up1(base.sugar_free * factor) };
}

// ---------- KH-Beilage (Blutzucker, P5) ----------
// Sättigungsbeilage eines Rezepts: die Zutat aus Hafer, Brot, Kartoffeln, Reis oder Nudeln mit den meisten KH je Portion.
// Über sie wird gekürzt, wenn ein Gericht bei der Person eher hoch geht oder das KH-Budget einer Mahlzeit sinkt.
// Startrezepte ohne Zutaten-Schlüssel: Erkennung über den Namen mit Faustwerten (KH je 100 g, Stückgewicht).
export const SIDES = [
  { label: 'Hafer', keys: ['haferflocken_kernig', 'haferkleie'], re: /hafer/i, carbs100: 59 },
  { label: 'Brot', keys: ['vollkornbrot', 'roggenbrot', 'vollkornknaecke'], re: /brot|brötchen|knäcke/i, carbs100: 40, piece_g: 50 },
  { label: 'Kartoffeln', keys: ['kartoffeln'], re: /kartoffel/i, carbs100: 15, piece_g: 100 },
  { label: 'Reis', keys: ['vollkornreis'], re: /reis\b/i, carbs100: 73 },
  { label: 'Nudeln', keys: ['vollkornnudeln'], re: /nudel|spaghetti|pasta|penne/i, carbs100: 67 },
];
const SIDE_MIN_CARBS = 5; // g KH je Portion, sonst ist es keine Beilage
const sideOf = (i) => (i.ingredient_key ? SIDES.find(s => s.keys.includes(i.ingredient_key)) : SIDES.find(s => s.re.test(i.name ?? '')));
function sideGrams(i, s, inf) {
  const c = unitClass(i.unit);
  if (c === 'mass') return i.amount;
  if (c === 'count') { const w = inf?.piece_weight_g > 0 ? inf.piece_weight_g : s.piece_g; return w ? i.amount * w : null; }
  return null;
}

// → { label, name, key, carbs (g KH je Portion), carbs100, piece_g } oder null
export function carbSide(ingredients, servings = 1, info = new Map()) {
  let best = null;
  for (const i of ingredients ?? []) {
    const s = sideOf(i);
    if (!s) continue;
    const inf = i.ingredient_key ? info.get(i.ingredient_key) : null;
    const g = sideGrams(i, s, inf);
    if (g == null) continue;
    const carbs100 = Number.isFinite(inf?.carbs) ? inf.carbs : s.carbs100;
    const carbs = Math.round(g * carbs100 / 100 / (servings > 0 ? servings : 1) * 10) / 10;
    if (carbs >= SIDE_MIN_CARBS && (!best || carbs > best.carbs))
      best = { label: s.label, name: i.name, key: i.ingredient_key ?? null, carbs, carbs100, piece_g: inf?.piece_weight_g > 0 ? inf.piece_weight_g : s.piece_g ?? null };
  }
  return best;
}

// Zutaten (ganzes Rezept, schon skaliert): die Beilage um cut g KH je Portion kürzen, in Alltagsmaß (5 g bzw. ½ Stück).
export function trimSide(ingredients, servings, side, cut) {
  if (!side || !(cut > 0)) return { ingredients, trimmed: null };
  let trimmed = null;
  const out = ingredients.map(i => {
    if (trimmed || i.name !== side.name) return i;
    const weg = cut * (servings > 0 ? servings : 1) * 100 / side.carbs100; // g
    const c = unitClass(i.unit);
    let to;
    if (c === 'mass') to = Math.max(5, roundTo(i.amount - weg, 5));
    else if (c === 'count' && side.piece_g) to = Math.max(0.5, roundTo(i.amount - weg / side.piece_g, 0.5));
    else return i;
    if (to >= i.amount) return i;
    trimmed = { name: i.name, from: i.amount, to, unit: i.unit };
    return { ...i, amount: to };
  });
  return { ingredients: out, trimmed };
}

// Plan-Element um cut g KH je Portion kürzen (Beilage weniger): KH − cut, kcal − 4 × cut.
export function trimItem(item, cut) {
  if (!(cut > 0)) return item;
  const carbs = up1(item.base.carbs * item.factor - cut);
  return { ...item, carbs: carbs === 0 ? 0 : carbs, kcal: up1(item.base.kcal * item.factor - 4 * cut), carb_trim: cut };
}
