// Einkaufsliste aus dem Wochenplan (SPEC, Scheibe 3, A3.1–A3.4).
// Zutaten × geplante Portionen, gleiche Zutaten summiert, Einheiten zusammengefasst, nach Abteilung sortiert,
// bei hinterlegter Packungsgröße auf ganze Packungen aufgerundet. Abhaken liegt je Woche in shopping_checks.
import { HttpError } from './recipes.js';
import { weekStartError } from './plans.js';
import { getTargets, ingredientInfo } from './person.js';
import { scaleIngredients, carbSide, trimSide, portionFactor, slotKcal, unitClass } from './portion.js';
import { currentUserId } from './user-context.js';

// Reihenfolge wie in der SPEC; alles außerhalb dieser Abteilungen landet unter „Sonstiges".
export const ABTEILUNGEN = ['Gemüse', 'Fleisch/Fisch/Eier', 'Milchprodukte', 'Trockenware', 'Getränke', 'Sonstiges'];
const ABTEILUNG = {
  'Gemüse/Obst': 'Gemüse',
  'Fleisch/Fisch/Eier': 'Fleisch/Fisch/Eier',
  Milchprodukte: 'Milchprodukte',
  Trockenware: 'Trockenware',
  Getränke: 'Getränke',
};
export const departmentOf = (d) => ABTEILUNG[d] ?? 'Sonstiges';

// Einheiten vereinheitlichen (Groß/Klein, Einzahl/Mehrzahl, ausgeschriebene Formen). g und ml bleiben getrennt,
// Stück und Scheibe lassen sich ohne Stückgewicht nicht ineinander umrechnen.
const UNIT_CANON = new Map([
  ['g', 'g'], ['gramm', 'g'], ['ml', 'ml'], ['milliliter', 'ml'],
  ['stück', 'Stück'], ['stk', 'Stück'], ['stueck', 'Stück'],
  ['scheibe', 'Scheibe'], ['scheiben', 'Scheibe'],
  ['dose', 'Dose'], ['dosen', 'Dose'],
  ['zehe', 'Zehe'], ['zehen', 'Zehe'],
  ['packung', 'Packung'], ['packungen', 'Packung'],
  ['prise', 'Prise'], ['prisen', 'Prise'],
  ['el', 'EL'], ['esslöffel', 'EL'], ['tl', 'TL'], ['teelöffel', 'TL'],
  ['bund', 'Bund'],
]);
export const unitOf = (u) => {
  const s = String(u ?? '').trim();
  return UNIT_CANON.get(s.toLowerCase()) ?? s;
};

// Für die Einkaufsliste zählt ein EL als 15 ml und ein TL als 5 ml (Volumen; die Nährwertrechnung schätzt
// Löffel dagegen in Gramm). Umgerechnet wird nur, wenn dieselbe Zutat auch in ml vorkommt oder flüssig ist.
const LOEFFEL_ML = { EL: 15, TL: 5 };
const alsMl = (x) => (x.unit === 'ml' ? x.exact : x.exact * LOEFFEL_ML[x.unit]);
// Zähl-Einheiten, die über ein Stückgewicht in Gramm umgerechnet werden können (Brot je Scheibe, Gemüse je Stück).
const STUECK_EINHEITEN = ['Stück', 'Scheibe'];

const PLURAL = {
  packung: 'Packungen', vakuumpackung: 'Vakuumpackungen', becher: 'Becher', beutel: 'Beutel', schale: 'Schalen',
  netz: 'Netze', flasche: 'Flaschen', glas: 'Gläser', dose: 'Dosen', rolle: 'Rollen', tube: 'Tuben',
  streuer: 'Streuer', tafel: 'Tafeln', kopf: 'Köpfe', knolle: 'Knollen', staude: 'Stauden', stange: 'Stangen',
  bund: 'Bund', döschen: 'Döschen', stück: 'Stück', '10er-karton': '10er-Kartons', '3er-pack': '3er-Packs',
};

const zahl = (x) => (Number.isInteger(x) ? String(x) : String(Math.round(x * 100) / 100).replace('.', ','));
// „1 Packung 500 g" statt „1 Packung 500 gs": nur das erste Wort beugt sich, wenn es bekannt ist.
export function packText(n, label) {
  const m = /^(\S+)([\s\S]*)$/.exec(String(label ?? '').trim());
  if (!m) return `${n} ×`;
  const plural = PLURAL[m[1].toLowerCase()];
  return `${n} ${n === 1 ? m[1] : (plural ?? m[1])}${m[2]}`;
}

// Immer aufrunden: im Laden gibt es keine halben Packungen, und zu wenig ist schlimmer als etwas übrig.
function aufrunden(x, cls) {
  const eps = 1e-9;
  if (cls === 'mass') return Math.max(1, Math.ceil(x / 5 - eps) * 5); // 5-g-Schritte (auch ml)
  if (cls === 'spoon') return Math.max(0.5, Math.ceil(x * 2 - eps) / 2);
  return Math.max(1, Math.ceil(x - eps)); // Stück, Prise, „etwas"
}

const normName = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

// Startrezepte und ältere Einträge haben oft keinen Zutatenschlüssel. Über den Namen lässt sich die Stammzutat
// trotzdem finden, damit dieselbe Zutat nicht zweimal auf der Liste steht. Ein paar Namen weichen ab.
const NAME_ALIAS = new Map(Object.entries({
  haferflocken: 'haferflocken_kernig',
  'beeren tiefgekühlt': 'beerenmischung_tk',
  zimt: 'zimt',
  blattsalat: 'kopfsalat',
  gurke: 'gurke',
  olivenöl: 'olivenoel',
  essig: 'essig',
  eier: 'ei',
  'thunfisch im eigenen saft': 'thunfisch_saft',
  vollkornbrot: 'vollkornbrot',
  // Startrezepte (ohne Zutatenschlüssel) nennen dieselbe Sache anders als der Katalog.
  skyr: 'skyr',
  walnüsse: 'walnuesse',
  paprika: 'paprika',
  putenstreifen: 'putenbrust',
  hähnchenbrust: 'haehnchenbrust',
  naturjoghurt: 'naturjoghurt_15',
}));
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const DAY_MS = 86400000;
const dateOf = (ws, day) => new Date(Date.parse(ws + 'T00:00:00Z') + day * DAY_MS).toISOString().slice(0, 10);

function requireWeek(ws) {
  const e = weekStartError(ws);
  if (e) throw new HttpError(400, 'Ungültige Eingabe', [{ field: 'weekStart', message: e }]);
}

function loadPlanItems(db, planId) {
  const recipes = new Map();
  const rows = db.prepare(`SELECT day, role, recipe_id, factor, carb_trim, fixed_title FROM plan_items WHERE plan_id=?`).all(planId);
  for (const row of rows) {
    if (row.fixed_title != null || row.recipe_id == null || recipes.has(row.recipe_id)) continue;
    const r = db.prepare('SELECT id, title, servings, kcal, carbs, protein, fat FROM recipes WHERE id=?').get(row.recipe_id);
    if (!r) continue;
    r.ingredients = db.prepare('SELECT name, amount, unit, ingredient_key FROM recipe_ingredients WHERE recipe_id=? ORDER BY pos').all(r.id);
    recipes.set(r.id, r);
  }
  return { rows, recipes };
}

// Zutaten einer geplanten Portion, in derselben Skalierung wie die Rezeptansicht (Faktor und KH-Kürzung).
// exact ist die Rechnung ohne Anzeige-Rundung; nur eine bewusste KH-Kürzung zählt mit ihrer gerundeten Menge.
function portionIngredients(recipe, factor, trim, info) {
  const s = scaleIngredients(recipe.ingredients, factor, { info, servings: recipe.servings });
  const vorher = s.ingredients.map(i => i.amount);
  const side = trim > 0 ? carbSide(s.ingredients, recipe.servings, info) : null;
  const cut = Math.min(trim, Math.max(0, side ? side.carbs : recipe.carbs * factor));
  const t = trimSide(s.ingredients, recipe.servings, side, cut);
  const servings = recipe.servings > 0 ? recipe.servings : 1;
  return t.ingredients.map((i, idx) => {
    const genau = i.amount !== vorher[idx] ? i.amount : i.exact;
    return { ...i, amount: i.amount / servings, exact: genau / servings };
  });
}

export function shoppingList(db, ws, { mitQuellen = false, userId = currentUserId(db) } = {}) {
  requireWeek(ws);
  const plan = db.prepare('SELECT id FROM plans WHERE user_id=? AND week_start=?').get(userId, ws);
  if (!plan) throw new HttpError(404, 'Kein Plan für diese Woche');
  const targets = getTargets(db, userId);
  const info = ingredientInfo(db);
  const stamm = db.prepare('SELECT key, name, department, pack_amount, pack_unit, pack_label, piece_weight_g, density_g_ml FROM ingredients').all();
  const zutaten = new Map(stamm.map(z => [z.key, z]));
  const zutatenNachName = new Map(stamm.map(z => [normName(z.name), z]));
  const { rows, recipes } = loadPlanItems(db, plan.id);
  // Eine per „statt" ersetzte Mahlzeit wird nicht gekocht — ihre Zutaten gehören nicht auf die Liste.
  // „zusaetzlich" ist bereits gegessen und braucht ebenfalls nichts.
  const ersetzt = new Set(db.prepare(`SELECT date, role FROM day_extras WHERE user_id=? AND mode='statt' AND date BETWEEN ? AND ?`)
    .all(userId, ws, dateOf(ws, 6)).map(e => `${e.date}|${e.role}`));
  const summen = new Map();

  for (const row of rows) {
    if (row.fixed_title != null) continue;
    if (ersetzt.has(`${dateOf(ws, row.day)}|${row.role}`)) continue;
    const r = recipes.get(row.recipe_id);
    if (!r) continue;
    const factor = isNum(row.factor) ? row.factor : portionFactor(r.kcal, slotKcal(targets, row.role));
    const trim = isNum(row.carb_trim) && row.carb_trim > 0 ? row.carb_trim : 0;
    for (const i of portionIngredients(r, factor, trim, info)) {
      if (!(i.amount > 0)) continue;
      const nk = normName(i.name);
      const master = (i.ingredient_key ? zutaten.get(i.ingredient_key) : null)
        ?? zutaten.get(NAME_ALIAS.get(nk)) ?? zutatenNachName.get(nk) ?? null;
      const name = master?.name ?? i.name;
      const unit = unitOf(i.unit);
      const id = master ? 'k:' + master.key : 'n:' + nk;
      const key = `${id}|${unit}`;
      if (!summen.has(key)) summen.set(key, { id, key, name, unit, department: departmentOf(master?.department), exact: 0, master });
      summen.get(key).exact += i.exact;
    }
  }

  // Löffel und Milliliter derselben Zutat zusammenfassen: EL = 15 ml, TL = 5 ml. Nur wenn die Zutat in der Woche
  // auch in ml vorkommt oder ihre Stammzutat flüssig ist (Packung in ml). Ist eine Dichte hinterlegt, werden auch
  // Gramm und Volumen umgerechnet; die Zeile zeigt dann die Einheit der Packung (g oder ml). Ohne Dichte bleibt
  // Gramm getrennt, und ein Gewürz, das nur in Löffeln vorkommt, bleibt in Löffeln.
  const hatMl = new Set([...summen.values()].filter(x => x.unit === 'ml').map(x => x.id));
  const einheiten = new Map();
  for (const x of summen.values()) {
    if (!einheiten.has(x.id)) einheiten.set(x.id, new Set());
    einheiten.get(x.id).add(x.unit);
  }
  const summenMitVolumen = new Map();
  for (const x of summen.values()) {
    const dichte = Number(x.master?.density_g_ml) > 0 ? Number(x.master.density_g_ml) : null;
    const stueckGewicht = Number(x.master?.piece_weight_g) > 0 ? Number(x.master.piece_weight_g) : null;
    const packEinheit = unitOf(x.master?.pack_unit);
    const masse = x.unit === 'g';
    const volumen = masse ? false : x.unit === 'ml' || Object.hasOwn(LOEFFEL_ML, x.unit);
    // Stück bzw. Scheibe und Gramm derselben Zutat: nur wenn beides in der Woche vorkommt und ein Stückgewicht
    // hinterlegt ist. Ein Brot kann sein Gewicht je Scheibe tragen, ein Gemüse je Stück.
    const stueckEinheit = STUECK_EINHEITEN.find(u => einheiten.get(x.id)?.has(u) && einheiten.get(x.id)?.has('g'));
    if (stueckGewicht && stueckEinheit && (x.unit === stueckEinheit || masse)) {
      const ziel = packEinheit === stueckEinheit ? stueckEinheit : 'g';
      const menge = ziel === 'g'
        ? (x.unit === stueckEinheit ? x.exact * stueckGewicht : x.exact)
        : (x.unit === stueckEinheit ? x.exact : x.exact / stueckGewicht);
      const gkey = `${x.id}|${ziel}`;
      if (!summenMitVolumen.has(gkey)) summenMitVolumen.set(gkey, { ...x, key: gkey, unit: ziel, exact: 0, srcKeys: new Set() });
      const zeile = summenMitVolumen.get(gkey);
      zeile.srcKeys.add(x.key);
      zeile.exact += menge;
      continue;
    }
    if (dichte && (masse || volumen)) {
      const ziel = packEinheit === 'g' ? 'g' : 'ml';
      const menge = ziel === 'g' ? (masse ? x.exact : alsMl(x) * dichte) : (masse ? x.exact / dichte : alsMl(x));
      const gkey = `${x.id}|${ziel}`;
      if (!summenMitVolumen.has(gkey)) {
        summenMitVolumen.set(gkey, { ...x, key: gkey, unit: ziel, exact: 0, srcKeys: new Set() });
      }
      const zeile = summenMitVolumen.get(gkey);
      zeile.srcKeys.add(x.key);
      zeile.exact += menge;
      continue;
    }
    const zusammen = volumen && (hatMl.has(x.id) || packEinheit === 'ml');
    const gkey = zusammen ? `${x.id}|ml` : x.key;
    if (!summenMitVolumen.has(gkey)) {
      summenMitVolumen.set(gkey, { ...x, key: gkey, unit: zusammen ? 'ml' : x.unit, exact: 0, srcKeys: new Set() });
    }
    const zeile = summenMitVolumen.get(gkey);
    zeile.srcKeys.add(x.key);
    zeile.exact += zusammen ? alsMl(x) : x.exact;
  }

  const items = [...summenMitVolumen.values()].map(x => {
    const cls = unitClass(x.unit);
    const amount = aufrunden(x.exact, cls);
    const pm = x.master;
    let packs = null, pack_label = null;
    if (pm && pm.pack_amount > 0 && unitOf(pm.pack_unit) === x.unit) {
      packs = Math.max(1, Math.ceil(x.exact / pm.pack_amount - 1e-9));
      pack_label = pm.pack_label || `${pm.pack_amount} ${unitOf(pm.pack_unit)}`;
    }
    const display = packs != null ? packText(packs, pack_label) : `${zahl(amount)} ${x.unit}`.trim();
    return { key: x.key, name: x.name, department: x.department, amount, unit: x.unit, packs, pack_label, display,
      srcKeys: [...x.srcKeys] };
  }).sort((a, b) => ABTEILUNGEN.indexOf(a.department) - ABTEILUNGEN.indexOf(b.department)
    || a.name.localeCompare(b.name, 'de'));

  // Ein Haken hängt an der Zutat, nicht am Schlüssel: Beim Zusammenfassen wechselt die Zeile den Schlüssel
  // (z. B. k:zwiebel|Stück → k:zwiebel|g), ein alter Haken unter einem Quell-Schlüssel zählt weiter.
  const checks = new Map(db.prepare('SELECT item_key, checked FROM shopping_checks WHERE user_id=? AND week_start=?').all(userId, ws)
    .map(c => [c.item_key, !!c.checked]));
  return { weekStart: ws, items: items.map(i => {
    const checked = i.srcKeys.some(k => checks.get(k));
    if (mitQuellen) return { ...i, checked };
    const { srcKeys, ...ohneQuellen } = i;
    return { ...ohneQuellen, checked };
  }) };
}

export function getShopping(db, ws, ctx = null) {
  return shoppingList(db, ws, { userId: ctx?.userId ?? currentUserId(db) });
}

// Abhaken einer Zeile. Nur Zutaten der aktuellen Liste dürfen abgehakt werden (kein Müll in der Tabelle).
export function setShoppingChecked(db, body, ctx = null) {
  const b = body ?? {};
  const userId = ctx?.userId ?? currentUserId(db);
  const errors = [];
  const we = weekStartError(b.weekStart);
  if (we) errors.push({ field: 'weekStart', message: we });
  if (typeof b.key !== 'string' || !b.key.trim() || b.key.length > 500)
    errors.push({ field: 'key', message: 'Schlüssel der Zutat erwartet' });
  if (typeof b.checked !== 'boolean') errors.push({ field: 'checked', message: 'true oder false erwartet' });
  if (errors.length) throw new HttpError(400, 'Ungültige Eingabe', errors);

  const liste = shoppingList(db, b.weekStart, { mitQuellen: true, userId });
  const zeile = liste.items.find(i => i.key === b.key);
  if (!zeile) throw new HttpError(404, 'Eintrag nicht in dieser Einkaufsliste');
  // Alte Haken unter Quell-Schlüsseln mit aufräumen, sonst wäre die Zeile nach dem Zusammenfassen dauerhaft abgehakt.
  const betroffen = new Set([b.key, ...zeile.srcKeys]);
  const loeschen = db.prepare('DELETE FROM shopping_checks WHERE user_id=? AND week_start=? AND item_key=?');
  db.exec('BEGIN');
  try {
    for (const k of betroffen) loeschen.run(userId, b.weekStart, k);
    if (b.checked) {
      db.prepare(`INSERT INTO shopping_checks(user_id,week_start,item_key,checked,updated_at) VALUES (?,?,?,1,datetime('now'))`)
        .run(userId, b.weekStart, b.key);
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return { ok: true, ...shoppingList(db, b.weekStart, { userId }) };
}
