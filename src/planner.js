// Wochenplaner: rein, ohne DB. Zufallsquelle wird injiziert (rng: () => [0, 1)).
// Fassung 2: Portionen auf den Mahlzeit-Anteil skaliert (P1), 👍/👎, Abneigungen, Ernährungsform (P2), freier Zucker je Tag
// im Budget und 1–2 Genussmomente pro Woche (P3), dasselbe Rezept höchstens 2× pro Woche (R2).
import { ROLES } from './recipes.js';
import { dayBalance } from './balance.js';
import { DEFAULT_TARGETS, MIN_CARBS } from './targets.js';
import { portionFactor, slotKcal, scaleItem, trimItem, FACTOR_MIN } from './portion.js';
import { excludeReason, isGenuss, recipeRating, SUGAR_LIMIT } from './taste.js';
import { GERICHT_HINT } from './glucose.js';

export { DEFAULT_TARGETS };
export const ROLE_LABELS = { fruehstueck: 'Frühstück', mittag: 'Mittag', abend: 'Abend', snack: 'Zwischendurch' };
export const DAYS = 7;
export const CANDIDATES = 24;
// 👍: dreifache Ziehungswahrscheinlichkeit und ein kleiner Bonus in der Bewertung (sonst verwischt die Zielsuche den Vorzug).
export const LIKE_WEIGHT = 3;
export const LIKE_BONUS = 0.03;
export const MAX_PER_WEEK = 2;
// Eine dritte Wiederholung in der Woche kostet so viel wie eine sehr schlechte Tagesbilanz: sie gewinnt nur, wenn die frischen
// Rezepte den Tag deutlich verfehlen würden (z. B. nur noch ein unpassendes Rezept übrig) oder keins mehr da ist.
export const REPEAT_PENALTY = 1;
// Blutzucker (P5): Gericht „seltener"/„kleiner" kostet etwas in der Bewertung (zusätzlich zum kleineren Ziehungsgewicht).
export const GLUCOSE_PENALTY = 0.05;
export const GENUSS_HINT = 'Genussmoment – am besten direkt nach dem Mittag- oder Abendessen, nicht auf nüchternen Magen.';

// Seedbarer PRNG (mulberry32): gleicher Startwert → gleiche Folge.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Gewichtete Abweichung vom Tagesziel, relativ zum Zielwert: KH × 3, Eiweiß × 2, kcal × 1.
// kcal zählen nur außerhalb des Korridors kcal_min–kcal_max (grüner Bereich ±5 %).
export function dayScore(totals, t = DEFAULT_TARGETS) {
  const kcalOff = totals.kcal < t.kcal_min ? t.kcal_min - totals.kcal : totals.kcal > t.kcal_max ? totals.kcal - t.kcal_max : 0;
  return 3 * Math.abs(totals.carbs - t.carbs) / t.carbs
    + 2 * Math.abs(totals.protein - t.protein) / t.protein
    + kcalOff / ((t.kcal_min + t.kcal_max) / 2);
}

// Fester Mittagseintrag (Freitext, z. B. Kantine): Werte sind immer Schätzungen, nicht skaliert.
export const fixedEntry = (f) => ({ fixed: true, role: 'mittag', title: f.title, kcal: f.kcal, carbs: f.carbs, protein: f.protein, fat: f.fat, estimated: true });

const sameRecipe = (a, b) => !!(a && b && !a.fixed && !b.fixed && a.id === b.id);

// Bilanz und Hinweise eines Tages (A2.6): leere Slots mit Grund, verfehltes Ziel mit Zahlen.
// extras: freiwillige Ergänzungen („zusätzlich"), die zur Bilanz dazukommen (E3).
export function describeDay(items, { recipes, prev = null, targets = DEFAULT_TARGETS, extras = [] }) {
  const balance = dayBalance([...ROLES.map(r => items[r]), ...extras], targets);
  const issues = [];
  for (const role of ROLES) {
    if (items[role]) continue;
    const pool = recipes.filter(r => r.role === role);
    const label = ROLE_LABELS[role];
    if (!pool.length) issues.push(`Keine Rezepte für ${label} vorhanden`);
    else if (prev?.[role] && pool.every(r => sameRecipe(r, prev[role]))) issues.push(`${label} leer: das einzige Rezept gab es schon am Vortag – weitere ${label}-Rezepte anlegen`);
    else issues.push(`${label} leer – über „Tauschen" ein Rezept wählen`);
  }
  const { ampel, totals } = balance;
  if (ampel.gesamt !== 'gruen') {
    const z = totals.estimated ? '≈ ' : '';
    const teile = [];
    if (ampel.kcal !== 'gruen') teile.push(`${z}${Math.round(totals.kcal)} kcal (Ziel ${targets.kcal})`);
    if (ampel.carbs !== 'gruen') teile.push(`${z}${Math.round(totals.carbs)} g KH (Ziel ${targets.carbs})`);
    if (ampel.protein !== 'gruen') teile.push(`${z}${Math.round(totals.protein)} g Eiweiß (Ziel ${targets.protein})`);
    issues.push((ampel.gesamt === 'rot' ? 'Tagesziel mit den vorhandenen Rezepten nicht erreichbar: ' : 'Tagesziel knapp verfehlt: ') + teile.join(', '));
  }
  return { items, balance, issues };
}

// Plan-Element eines Rezepts: auf den Mahlzeit-Anteil skaliert; der freie Zucker bleibt dabei unter der Grenze je Portion
// (8 g, Genuss 18 g) — notfalls wird weniger hochskaliert (nie unter 0,75). factor: gespeicherter Faktor (Plan aus der DB).
// Blutzucker (P5): glucose = { recipes: Map id → {level, weight, hint}, cuts: { rolle: g } }. Beim Neuplanen wird die
// KH-Beilage um das Budget-Minus der Mahlzeit (plus ⅓ der Beilage bei „kleiner") gekürzt, höchstens um die Hälfte der Beilage;
// was die Beilage nicht hergibt, macht eine kleinere Portion (nie unter 0,75). Mit gespeichertem Faktor gilt die gespeicherte
// Kürzung trim (nicht rückwirkend); glucose liefert dann nur den Hinweis.
export function planItem(r, targets = DEFAULT_TARGETS, factor = null, { trim = null, glucose = null } = {}) {
  const genuss = isGenuss(r);
  let f = factor ?? portionFactor(r.kcal, slotKcal(targets, r.role));
  const limit = genuss ? SUGAR_LIMIT.genuss : SUGAR_LIMIT.normal, s = r.sugar_free ?? 0;
  if (factor == null && s > 0 && s * f > limit) f = Math.max(FACTOR_MIN, Math.floor(limit / s * 1000) / 1000);
  const g = glucose?.recipes?.get(r.id) ?? null;
  const side = r.side ?? null;
  let cut = 0, smaller = false;
  if (factor != null) cut = Math.max(0, Math.min(Number(trim ?? 0) || 0, side ? side.carbs * f : r.carbs * f));
  else if (glucose) {
    const want = (glucose.cuts?.[r.role] ?? 0) + (g?.level === 'kleiner' && side ? side.carbs * f / 3 : 0);
    if (want > 0) {
      cut = side ? Math.round(Math.min(want, side.carbs * f / 2) * 10) / 10 : 0;
      const rest = want - cut, c = r.carbs * f;
      if (rest > 0.05 && c > 0 && f > FACTOR_MIN) { f = Math.max(FACTOR_MIN, f * (c - rest) / c); smaller = true; }
    }
  }
  let it = scaleItem(r, f);
  if (cut > 0) it = trimItem(it, cut);
  const hints = [];
  if (g) hints.push(g.level === 'kleiner' && side ? `bei dir eher hoch — hier mit weniger ${side.label} geplant` : g.hint);
  if (cut > 0 && side && g?.level !== 'kleiner') hints.push(`${Math.round(cut)} g Kohlenhydrate weniger: etwas weniger ${side.label}, dafür mehr Gemüse oder Eiweiß`);
  if (smaller) hints.push('etwas kleinere Portion, dafür mehr Gemüse oder Eiweiß dazu');
  if (hints.length) it.glucose_hint = hints.join(' · ');
  if (genuss) it.genuss = true;
  return it;
}

// Tagesziel für die Bewertung beim Planen: KH-Kürzungen gehen von den KH ab (nie unter 130 g) und zum Eiweiß.
export function glucoseTargets(targets, cuts = {}) {
  const sum = Object.values(cuts ?? {}).reduce((a, b) => a + b, 0);
  if (!sum) return targets;
  const carbs = Math.max(MIN_CARBS, targets.carbs - sum);
  return { ...targets, carbs, protein: targets.protein + (targets.carbs - carbs) };
}
const glucoseLevel = (glucose, id) => glucose?.recipes?.get(id)?.level ?? null;
const paused = (glucose, id) => glucose?.recipes?.get(id)?.weight === 0;
const glucoseCount = (items, glucose) => ROLES.filter(r => items[r] && !items[r].fixed && ['seltener', 'kleiner'].includes(glucoseLevel(glucose, items[r].id))).length;

// Gewichtete Ziehung: 👍 zählt LIKE_WEIGHT-fach, Blutzucker „seltener" mit seinem Gewicht (0,3). Ohne beides gleich verteilt.
function pick(pool, ratings, rng, glucose) {
  if (!pool.length) return null;
  const w = pool.map(r => (recipeRating(ratings, r.id) === 1 ? LIKE_WEIGHT : 1) * (glucose?.recipes?.get(r.id)?.weight ?? 1));
  let x = rng() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < pool.length; i++) { x -= w[i]; if (x < 0) return pool[i]; }
  return pool[pool.length - 1];
}

// Genusstage: 1 oder 2, nie zwei Tage hintereinander.
function chooseGenussDays(rng, days) {
  const n = rng() < 0.5 ? 1 : 2;
  const first = Math.floor(rng() * days);
  const out = [first];
  if (n === 2) {
    const ok = Array.from({ length: days }, (_, d) => d).filter(d => Math.abs(d - first) > 1);
    if (ok.length) out.push(ok[Math.floor(rng() * ok.length)]);
  }
  return new Set(out);
}

const likedCount = (items, ratings) => ROLES.filter(r => items[r] && !items[r].fixed && recipeRating(ratings, items[r].id) === 1).length;

// fixed: { [tag]: { title, kcal, carbs, protein, fat } } – fester Mittag je Tag (A2.7).
// prefs: { ratings: Map|Objekt id → 1|-1, dislikes: [...], diet: 'alles'|'vegetarisch' }. Zuckerbudget: targets.sugar_free_max.
export function planWeek({ recipes, targets = DEFAULT_TARGETS, rng = Math.random, fixed = {}, candidates = CANDIDATES, days = DAYS, prefs = {} }) {
  const budget = targets.sugar_free_max ?? Infinity;
  const glucose = prefs.glucose ?? null;
  const scoreTargets = glucoseTargets(targets, glucose?.cuts);
  const usable = recipes.filter(r => !excludeReason(r, prefs) && !paused(glucose, r.id)).map(r => planItem(r, targets, null, { glucose }));
  const byRole = Object.fromEntries(ROLES.map(role => [role, usable.filter(r => r.role === role && !r.genuss)]));
  const genussPool = usable.filter(r => r.genuss && r.role === 'snack' && r.sugar_free <= budget);
  const notices = [];
  let genussDays = new Set();
  if (genussPool.length) genussDays = chooseGenussDays(rng, days);
  else notices.push('Diese Woche ohne Genussmoment: Kein Genuss-Rezept passt gerade (Zuckerbudget, Abneigungen oder 👎).');
  const count = new Map();
  const out = [];
  for (let d = 0; d < days; d++) {
    const prev = out[d - 1]?.items ?? null;
    const isG = genussDays.has(d);
    // A2.2: Rezept vom Vortag in derselben Rolle ist ausgeschlossen. R2: höchstens 2× pro Woche — Kandidaten kommen zuerst
    // nur aus frischen Rezepten; reicht das nicht oder trifft es den Tag sehr schlecht, darf ein Rezept mit Aufschlag
    // (REPEAT_PENALTY) ein drittes Mal kommen (mit Hinweis) statt eines leeren Slots.
    const notPrev = Object.fromEntries(ROLES.map(role =>
      [role, (role === 'snack' && isG ? genussPool : byRole[role]).filter(r => !sameRecipe(r, prev?.[role]))]));
    const fresh = Object.fromEntries(ROLES.map(role => {
      const f = notPrev[role].filter(r => (count.get(r.id) ?? 0) < MAX_PER_WEEK);
      return [role, f.length ? f : notPrev[role]];
    }));
    const tight = ROLES.some(role => fresh[role].length < notPrev[role].length);
    const over = (items) => ROLES.filter(r => items[r] && !items[r].fixed && (count.get(items[r].id) ?? 0) >= MAX_PER_WEEK).length;
    // Genusstag: Snack zuerst, damit sein Zucker im Tagesbudget Platz hat.
    const order = isG ? ['snack', ...ROLES.filter(r => r !== 'snack')] : ROLES;
    let best = null;
    const runs = Math.max(1, candidates);
    for (let k = 0; k < runs * (tight ? 2 : 1); k++) {
      const pools = k < runs ? fresh : notPrev;
      const chosen = {};
      let rest = budget;
      for (const role of order) {
        if (role === 'mittag' && fixed[d]) { chosen[role] = fixedEntry(fixed[d]); continue; }
        const it = pick(pools[role].filter(r => r.sugar_free <= rest + 1e-9), prefs.ratings, rng, glucose);
        chosen[role] = it;
        rest -= it?.sugar_free ?? 0;
      }
      const items = Object.fromEntries(ROLES.map(r => [r, chosen[r] ?? null]));
      const score = dayScore(dayBalance(ROLES.map(r => items[r]), targets).totals, scoreTargets)
        - LIKE_BONUS * likedCount(items, prefs.ratings) + REPEAT_PENALTY * over(items) + GLUCOSE_PENALTY * glucoseCount(items, glucose);
      if (!best || score < best.score) best = { items, score };
    }
    for (const role of ROLES) {
      const it = best.items[role];
      if (!it || it.fixed) continue;
      count.set(it.id, (count.get(it.id) ?? 0) + 1);
      if (count.get(it.id) > MAX_PER_WEEK)
        notices.push(`„${it.title}" kommt diese Woche öfter als zweimal vor – es gibt zu wenig passende Rezepte für ${ROLE_LABELS[role]}.`);
    }
    out.push({ ...describeDay(best.items, { recipes: usable, prev, targets }), genuss: isG });
  }
  return { days: out, notices: [...new Set(notices)] };
}

// A2.4: Alternativen für einen Slot – gleiche Rolle, nicht das aktuelle Rezept, nicht das Rezept des Vor- oder Folgetags in
// derselben Rolle, keins, das schon 2× in der Woche steht; ohne 👎/Abneigungen; das Zuckerbudget des Tages bleibt.
// Am Genusstag bietet der Snack Genuss-Rezepte an, sonst nie. Bestes zuerst.
export function alternatives({ recipes, days, day, role, targets = DEFAULT_TARGETS, prefs = {} }) {
  const near = [days[day - 1], days[day], days[day + 1]].map(x => x?.items?.[role]).filter(Boolean);
  const count = weekCounts(days, { day, role });
  const genussSlot = role === 'snack' && !!days[day].items.snack?.genuss;
  const rest = (targets.sugar_free_max ?? Infinity) - ROLES.filter(r => r !== role).reduce((a, r) => a + (days[day].items[r]?.sugar_free ?? 0), 0);
  const glucose = prefs.glucose ?? null;
  const scoreTargets = glucoseTargets(targets, glucose?.cuts);
  return recipes
    .filter(r => r.role === role && !excludeReason(r, prefs) && !paused(glucose, r.id) && isGenuss(r) === genussSlot && !near.some(n => sameRecipe(r, n))
      && (count.get(r.id) ?? 0) < MAX_PER_WEEK)
    .map(r => planItem(r, targets, null, { glucose }))
    .filter(it => it.sugar_free <= rest + 1e-9)
    .map(recipe => {
      const items = { ...days[day].items, [role]: recipe };
      const balance = dayBalance(ROLES.map(r => items[r]), targets);
      return { recipe, balance, score: dayScore(balance.totals, scoreTargets) + (['seltener', 'kleiner'].includes(glucoseLevel(glucose, recipe.id)) ? GLUCOSE_PENALTY : 0) };
    })
    .sort((a, b) => a.score - b.score);
}

// Wie oft steht jedes Rezept in der Woche? skip: { day, role } – dieser Slot zählt nicht (wird gerade getauscht).
export function weekCounts(days, skip = null) {
  const count = new Map();
  days.forEach((d, i) => {
    for (const r of ROLES) {
      const it = d?.items?.[r];
      if (it && !it.fixed && !it.extra && !(skip && i === skip.day && r === skip.role)) count.set(it.id, (count.get(it.id) ?? 0) + 1);
    }
  });
  return count;
}

export const isNeighbourRepeat = (days, day, role, recipeId) =>
  [days[day - 1], days[day + 1]].some(x => { const i = x?.items?.[role]; return i && !i.fixed && i.id === recipeId; });
