// Geschmack und Zucker (SPEC-Fassung 2, P2/P3). Rein, ohne DB.
import { UNIT_GRAMS } from './nutrition-calc.js';
import { ALLERGY_KEYS } from './targets.js';

// Freier Zucker nach WHO: zugesetzte Zucker sowie Zucker aus Honig, Sirup und Fruchtsaft — nicht der Milchzucker
// in Milchprodukten (Sahne, Quark), nicht der Zucker in ganzem Obst oder Gemüse. Wert = Anteil des Zuckers der Zutat,
// der als frei zählt (Zucker je 100 g aus der Zutatentabelle). Schokolade: ihr ganzer Zucker ist zugesetzt.
// Schlüssel, die es (noch) nicht im Katalog gibt, schaden nicht.
export const FREE_SUGAR_SHARE = {
  zucker: 1, brauner_zucker: 1, puderzucker: 1, vanillezucker: 1, honig: 1, ahornsirup: 1, agavendicksaft: 1, sirup: 1,
  marmelade: 1, konfituere: 1, zartbitterschokolade: 1, vollmilchschokolade: 1, apfelsaft: 1, orangensaft: 1,
};
// Startrezepte haben keine Zutatenschlüssel: Name als Rückfall (Zucker je 100 g).
const FREE_SUGAR_NAMES = [[/^(zucker|rohrzucker|puderzucker|brauner zucker)$/i, 100], [/^honig$/i, 75]];
export const SUGAR_LIMIT = { normal: 8, genuss: 18 };

const UNIT_KEY = { 'stück': 'stk', stk: 'stk', g: 'g', ml: 'ml', el: 'el', tl: 'tl', prise: 'prise' };
function grams(amount, unit, info) {
  const k = UNIT_KEY[String(unit ?? '').trim().toLowerCase()];
  if (k === 'stk') return info?.piece_weight_g > 0 ? amount * info.piece_weight_g : 0;
  return k && k in UNIT_GRAMS ? amount * UNIT_GRAMS[k] : 0;
}

// Freier Zucker je Portion in g (auf 0,1 g aufgerundet). info: Map ingredient_key → { sugar (je 100 g), piece_weight_g }.
export function freeSugarPerPortion(ingredients, servings, info = new Map()) {
  let sum = 0;
  for (const i of ingredients ?? []) {
    let per100 = null;
    if (i.ingredient_key) {
      const share = FREE_SUGAR_SHARE[i.ingredient_key] ?? 0;
      if (!share) continue;
      const s = info.get(i.ingredient_key)?.sugar;
      per100 = (Number.isFinite(s) ? s : i.ingredient_key.includes('zucker') ? 100 : 0) * share;
    } else {
      per100 = FREE_SUGAR_NAMES.find(([re]) => re.test(String(i.name ?? '').trim()))?.[1] ?? 0;
    }
    if (per100) sum += grams(i.amount, i.unit, info.get(i.ingredient_key)) * per100 / 100;
  }
  return Math.max(0, Math.ceil(sum / (servings > 0 ? servings : 1) * 10 - 1e-9) / 10) + 0;
}

export const isGenuss = (r) => (Array.isArray(r.tags) && r.tags.includes('genuss')) || r.category === 'Genuss';

// Abneigungen: Gruppe (Schlüssel + Namensmuster + Tags) oder einzelner Zutaten-Schlüssel.
export const DISLIKE_GROUPS = {
  fisch: { label: 'Fisch', keys: ['lachs', 'thunfisch_saft', 'hering', 'makrele', 'forelle', 'weissfisch'], tags: ['fisch'],
    re: /fisch|lachs|thunfisch|hering|makrele|forelle|kabeljau|seelachs|sardine|sardelle/i },
  meeresfruechte: { label: 'Meeresfrüchte', keys: ['garnelen'], re: /garnele|shrimp|krabbe|muschel|tintenfisch|scampi/i },
  fleisch: { label: 'Fleisch', keys: ['haehnchenbrust', 'putenbrust', 'putenhack', 'rinderhack', 'rind_mager', 'kochschinken', 'schinkenwuerfel',
    'haehnchenschenkel', 'lamm_mager', 'rinderbruehe'], re: /hähnchen|haehnchen|huhn|hühn|pute|rind|schwein|schinken|speck|lamm|hackfleisch|wurst|salami|steak|schnitzel|kalb/i },
  schwein: { label: 'Schweinefleisch', keys: ['kochschinken', 'schinkenwuerfel'], re: /schwein|schinken|speck|salami/i },
  pilze: { label: 'Pilze', keys: ['champignons'], re: /pilz|champignon/i },
  nuesse: { label: 'Nüsse', keys: ['walnuesse', 'mandeln', 'haselnuesse', 'erdnuesse'], re: /nuss|nüss|mandel/i },
  koriander: { label: 'Koriander', keys: [], re: /koriander/i },
  scharf: { label: 'Scharfes', keys: ['chili'], re: /chili|scharf/i },
  ei: { label: 'Eier', keys: ['ei', 'eigelb', 'eiklar'], re: /^(eier?|eigelb|eiklar|eiweiß)$/i },
};
const MEAT_FISH = ['fleisch', 'fisch', 'meeresfruechte'];

const ingr = (r) => r.ingredients ?? [];
function matchesGroup(r, g) {
  // Nie über die Prototypenkette stolpern (constructor, toString …): Nur echte Gruppen haben einen Ausdruck.
  if (!g || !(g.re instanceof RegExp)) return false;
  if (g.tags?.some(t => r.tags?.includes(t))) return true;
  if (g.re.test(r.title ?? '')) return true;
  return ingr(r).some(i => (i.ingredient_key && g.keys.includes(i.ingredient_key)) || g.re.test(i.name ?? ''));
}

export function matchesDislike(r, dislikes = []) {
  for (const d of dislikes) {
    const g = Object.hasOwn(DISLIKE_GROUPS, d) ? DISLIKE_GROUPS[d] : null;
    if (g ? matchesGroup(r, g) : ingr(r).some(i => i.ingredient_key === d)) return true;
  }
  return false;
}

// Vegetarisch: als vegetarisch markiert, oder Zutaten bekannt und keine aus Fleisch/Fisch/Meeresfrüchte.
export function isVegetarian(r) {
  if (r.tags?.includes('vegetarisch')) return true;
  if (!ingr(r).length) return false;
  return !MEAT_FISH.some(k => matchesGroup(r, DISLIKE_GROUPS[k]));
}

const ratingOf = (ratings, id) => (ratings instanceof Map ? ratings.get(id) : ratings?.[id]) ?? 0;
export const recipeRating = ratingOf;

// Allergien sind harte Ausschlüsse, keine Vorlieben. Deklarierte Allergene sind
// maßgeblich; fehlen sie, wird bei bekannten Schlüsseln sicherheitshalber
// ausgeschlossen. Zusätzlich greifen Namensmuster für Karten/eigene Gerichte.
const ALLERGY_GROUPS = {
  schalenfruechte: 'nuesse',
  erdnuesse: 'nuesse',
  eier: 'ei',
  fisch: 'fisch',
  krebstiere: 'meeresfruechte',
  weichtiere: 'meeresfruechte',
};
const ALLERGY_TEXT = {
  gluten: /weizen|mehl|brot|nudel|teig|paniermehl|gerste|roggen/i,
  eier: /\bei\b|eier|eigelb|eiklar|omelett|rührei|pfannkuchen|mayonnaise/i,
  milch: /milch|sahne|butter|käse|quark|joghurt|molk/i,
  soja: /soja|tofu|edamame/i,
  sellerie: /sellerie/i,
  senf: /senf/i,
  sesam: /sesam|tahini/i,
  sulfite: /sulfit|schwefel/i,
  lupinen: /lupine/i,
};

function deklariert(r) {
  if (r?.allergens_json === undefined) return undefined;
  try {
    const keys = JSON.parse(r.allergens_json);
    return Array.isArray(keys) ? keys : null;
  } catch { return null; }
}

export function matchesAllergy(r, allergies = []) {
  const liste = Array.isArray(allergies) ? allergies.map((a) => String(a).trim().toLowerCase()).filter(Boolean) : [];
  if (!liste.length) return false;
  const keys = liste.filter((key) => ALLERGY_KEYS.includes(key));
  const terms = liste.filter((key) => !ALLERGY_KEYS.includes(key));
  const text = [r.title ?? r.name ?? '', ...ingr(r).map((i) => i.name ?? '')].join(' ').toLowerCase();
  const declared = deklariert(r);
  if (declared !== undefined && keys.length && (!declared || keys.some((key) => declared.includes(key)))) return true;
  if (keys.some((key) => {
    const group = ALLERGY_GROUPS[key];
    if (group && matchesGroup(r, DISLIKE_GROUPS[group])) return true;
    const re = ALLERGY_TEXT[key];
    return re ? re.test(text) : false;
  })) return true;
  return terms.some((term) => text.includes(term));
}

// Grund, warum ein Rezept nicht geplant wird, oder null. prefs: { ratings, dislikes, allergies, diet }.
export function excludeReason(r, prefs = {}) {
  if (ratingOf(prefs.ratings, r.id) === -1) return 'abgelehnt';
  if (prefs.dislikes?.length && matchesDislike(r, prefs.dislikes)) return 'abneigung';
  if (prefs.allergies?.length && matchesAllergy(r, prefs.allergies)) return 'allergie';
  if (prefs.diet === 'vegetarisch' && !isVegetarian(r)) return 'ernaehrung';
  if ((r.sugar_free ?? 0) > (isGenuss(r) ? SUGAR_LIMIT.genuss : SUGAR_LIMIT.normal)) return 'zucker';
  return null;
}
