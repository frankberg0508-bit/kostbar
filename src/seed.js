import { SEED } from './seed-data.js';
import { createRecipe } from './recipes.js';

// Idempotent: ein Rezept mit gleichem Titel wird nicht doppelt angelegt.
export function seedRecipes(db) {
  let added = 0, skipped = 0;
  for (const r of SEED) {
    if (db.prepare('SELECT 1 FROM recipes WHERE title=?').get(r.title)) { skipped++; continue; }
    createRecipe(db, { ...r, source_name: r.source_name ?? 'eigen' }); added++; // Startrezepte sind eigene Rezepte
  }
  return { added, skipped, total: db.prepare('SELECT COUNT(*) c FROM recipes').get().c };
}
