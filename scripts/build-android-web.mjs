import { copyFile, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { SEED } from '../src/seed-data.js';
import { calcRecipeNutrition } from '../src/nutrition-calc.js';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const zutatenDatei = join(root, 'katalog', 'zutaten.json');
const rezepteDatei = join(root, 'katalog', 'rezepte.json');
const ziel = join(root, 'src', 'android', 'seed.generated.js');
const outDir = join(root, 'public', 'android');
const webDir = join(root, 'android-web');

const roh = JSON.parse((await readFile(zutatenDatei, 'utf8')).replace(/^\uFEFF/, ''));
const zutaten = Array.isArray(roh) ? roh : roh.zutaten;
const normalize = (value) => String(value ?? '').trim().toLowerCase()
  .replace(/ß/g, 'ss').normalize('NFKD').replace(/\p{M}/gu, '');
const nachName = new Map();
for (const zutat of zutaten) {
  if (zutat?.name && !nachName.has(normalize(zutat.name))) nachName.set(normalize(zutat.name), zutat.key);
}
const zutatenNachKey = new Map(zutaten.map((zutat) => [zutat.key, zutat]));

const ingredients = zutaten.map((zutat) => ({
  key: zutat.key,
  name: zutat.name,
  department: zutat.abteilung ?? '',
  kcal: Number(zutat.je100g?.kcal) || 0,
  carbs: Number(zutat.je100g?.kh) || 0,
  sugar: zutat.je100g?.zucker == null ? null : Number(zutat.je100g.zucker),
  protein: Number(zutat.je100g?.eiweiss) || 0,
  fat: Number(zutat.je100g?.fett) || 0,
  fiber: zutat.je100g?.ballaststoffe == null ? null : Number(zutat.je100g.ballaststoffe),
  piece_weight_g: zutat.stueckGewicht_g == null ? null : Number(zutat.stueckGewicht_g),
  pack_amount: zutat.packung?.menge == null ? null : Number(zutat.packung.menge),
  pack_unit: zutat.packung?.einheit ?? null,
  pack_label: zutat.packung?.bezeichnung ?? null,
  image: null,
  source: zutat.quelle ?? null,
  as_of: zutat.stand ?? null,
  allergens_json: Array.isArray(zutat.allergene) ? JSON.stringify(zutat.allergene) : null,
}));

const katalogRoh = JSON.parse((await readFile(rezepteDatei, 'utf8')).replace(/^\uFEFF/, ''));
const katalogRezepte = (Array.isArray(katalogRoh) ? katalogRoh : katalogRoh.rezepte ?? []);
const recipes = [];
for (const rezept of katalogRezepte) {
  const rezeptZutaten = (rezept.zutaten ?? []).map((zutat) => ({
    key: zutat.key,
    menge: Number(zutat.menge),
    einheit: zutat.einheit,
  }));
  const berechnet = calcRecipeNutrition({ portionen: Number(rezept.portionen), zutaten: rezeptZutaten }, zutatenNachKey);
  if (!berechnet.perServing) continue;
  const nameFuer = (key) => zutatenNachKey.get(key)?.name ?? key;
  recipes.push({
    title: rezept.titel,
    role: rezept.rolle,
    category: rezept.kategorie,
    prep_min: Number(rezept.zubereitung_min) || 0,
    servings: Number(rezept.portionen) || 1,
    kcal: berechnet.perServing.kcal,
    carbs: berechnet.perServing.kh,
    protein: berechnet.perServing.eiweiss,
    fat: berechnet.perServing.fett,
    nutrition_source: 'berechnet',
    tolerance_note: rezept.hinweis ?? '',
    slug: rezept.slug,
    tags: Array.isArray(rezept.tags) ? rezept.tags : [],
    source_name: 'katalog',
    allergens_json: null,
    ingredients: rezeptZutaten.map((zutat) => ({
      name: nameFuer(zutat.key),
      amount: zutat.menge,
      unit: zutat.einheit,
      ingredient_key: zutat.key,
    })),
    steps: Array.isArray(rezept.schritte) ? rezept.schritte : [],
  });
}
for (const rezept of SEED) {
  if (recipes.some((vorhanden) => vorhanden.title === rezept.title)) continue;
  recipes.push({
  ...rezept,
  source_name: 'eigen',
  allergens_json: null,
  ingredients: rezept.ingredients.map((zutat) => ({
    ...zutat,
    ingredient_key: nachName.get(normalize(zutat.name)) ?? null,
  })),
  });
}

await writeFile(ziel, `// Automatisch erzeugt von scripts/build-android-web.mjs.\n`
  + `export const INGREDIENTS = ${JSON.stringify(ingredients)};\n`
  + `export const RECIPES = ${JSON.stringify(recipes)};\n`, 'utf8');

await mkdir(outDir, { recursive: true });
await build({
  entryPoints: [join(root, 'src', 'android', 'bridge.js')],
  outfile: join(outDir, 'bridge.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['chrome90'],
  sourcemap: false,
  minify: true,
  legalComments: 'none',
});
await build({
  entryPoints: [join(root, 'src', 'android', 'legacy-import.js')],
  outfile: join(outDir, 'legacy-import.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['chrome90'],
  minify: true,
  legalComments: 'none',
});
await copyFile(join(root, 'node_modules', 'sql.js', 'dist', 'sql-wasm-browser.wasm'), join(outDir, 'sql-wasm-browser.wasm'));

await rm(webDir, { recursive: true, force: true });
await cp(join(root, 'public'), webDir, {
  recursive: true,
  filter: (quelle) => quelle !== join(root, 'public', 'download') && !quelle.endsWith('/assets/plate-background.png'),
});
console.log(`Android-Webadapter gebaut: ${ingredients.length} Zutaten, ${recipes.length} Startrezepte.`);
