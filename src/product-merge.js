import { checkNutrition } from './off-normalize.js';

// Gemeinsame Übernahmeregel für neue Scans und ältere persönliche Produktdaten.
export const PRODUCT_FIELDS = [
  'barcode', 'name', 'brand', 'store', 'ingredient_key', 'pack_amount', 'pack_unit', 'kcal', 'carbs', 'sugar',
  'protein', 'fat', 'fiber', 'salt', 'image', 'image_source', 'image_url_remote', 'license', 'source', 'as_of',
  'nutriscore', 'categories', 'last_modified', 'allergens_json',
];

export const productNutritionIncomplete = (product) =>
  ['kcal', 'carbs', 'protein', 'fat'].some(field => !Number.isFinite(product?.[field]));

export const productNutritionConflict = (product) =>
  !productNutritionIncomplete(product) && Boolean(checkNutrition(product));

export const productNeedsCompletion = (product) => Boolean(checkNutrition(product));

export function mergeProductFields(existing, incoming) {
  const merged = { ...existing };
  const replaceProvided = incoming.source === 'eigen' && productNeedsCompletion(existing);
  let changed = false;
  for (const field of PRODUCT_FIELDS) {
    if (['barcode', 'source', 'as_of'].includes(field)) continue;
    const value = incoming[field];
    if (value == null || value === '') continue;
    const missing = existing[field] == null || existing[field] === '';
    if ((replaceProvided || missing) && value !== existing[field]) {
      merged[field] = value;
      changed = true;
    }
  }
  if (!changed) return null;
  if (incoming.source === 'eigen') merged.source = 'eigen';
  merged.as_of = incoming.as_of ?? existing.as_of;
  return merged;
}
