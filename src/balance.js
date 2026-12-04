// Tagesbilanz und Ampel. Rein, ohne DB.
// Fassung 2 (G2): Grenzen relativ zum persönlichen Tagesziel (früher feste Werte nach SPEC-Entscheidung 2).
// Grün: kcal ±5 %, KH ±10 %, Eiweiß ≥ 90 %. Gelb: kcal ±15 %, KH ±20 %, Eiweiß ≥ 75 %. Sonst rot.
// Gesamtampel = schlechteste der drei Einzelampeln (kcal, KH, Eiweiß).
import { DEFAULT_TARGETS } from './targets.js';

export const AMPEL = ['gruen', 'gelb', 'rot'];
export const BANDS = { kcal: { green: 0.05, yellow: 0.15 }, carbs: { green: 0.10, yellow: 0.20 }, protein: { green: 0.90, yellow: 0.75 } };

// Kleiner Puffer gegen Gleitkomma-Reste (2400 × 0,95 = 2279,999…).
const EPS = 1e-9;
const relBand = (v, ziel, { green, yellow }) => {
  const abw = Math.abs(v - ziel) / ziel;
  return abw <= green + EPS ? 'gruen' : abw <= yellow + EPS ? 'gelb' : 'rot';
};

export const ampelKcal = (kcal, t = DEFAULT_TARGETS) => relBand(kcal, t.kcal, BANDS.kcal);
export const ampelCarbs = (carbs, t = DEFAULT_TARGETS) => relBand(carbs, t.carbs, BANDS.carbs);
export const ampelProtein = (protein, t = DEFAULT_TARGETS) =>
  (protein >= t.protein * BANDS.protein.green - EPS ? 'gruen' : protein >= t.protein * BANDS.protein.yellow - EPS ? 'gelb' : 'rot');

export const worst = (...a) => AMPEL[Math.max(...a.map(x => AMPEL.indexOf(x)))];

// items: Slots eines Tages (Rezept, fester Eintrag oder null); Werte je (skalierter) Portion.
export function dayTotals(items) {
  const t = { kcal: 0, carbs: 0, protein: 0, fat: 0, sugar_free: 0, estimated: false };
  for (const i of items) {
    if (!i) continue;
    t.kcal += i.kcal; t.carbs += i.carbs; t.protein += i.protein; t.fat += i.fat; t.sugar_free += i.sugar_free ?? 0;
    if (i.estimated) t.estimated = true;
  }
  return t;
}

export function dayBalance(items, targets = DEFAULT_TARGETS) {
  const totals = dayTotals(items);
  const kcal = ampelKcal(totals.kcal, targets), carbs = ampelCarbs(totals.carbs, targets), protein = ampelProtein(totals.protein, targets);
  return { totals, ampel: { kcal, carbs, protein, gesamt: worst(kcal, carbs, protein) } };
}
