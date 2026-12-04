import { createRecipe } from '../recipes.js';

export function seedLokal(db, ingredients, recipes) {
  const insertZutat = db.prepare(`INSERT OR IGNORE INTO ingredients
    (key,name,department,kcal,carbs,sugar,protein,fat,fiber,piece_weight_g,pack_amount,pack_unit,pack_label,image,source,as_of,allergens_json)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  db.exec('BEGIN');
  try {
    for (const z of ingredients) {
      insertZutat.run(z.key, z.name, z.department, z.kcal, z.carbs, z.sugar, z.protein, z.fat, z.fiber,
        z.piece_weight_g, z.pack_amount, z.pack_unit, z.pack_label, z.image, z.source, z.as_of, z.allergens_json);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  let added = 0;
  for (const rezept of recipes) {
    if (db.prepare('SELECT 1 FROM recipes WHERE title=?').get(rezept.title)) continue;
    createRecipe(db, rezept);
    added += 1;
  }
  return { ingredients: ingredients.length, recipes: added };
}
