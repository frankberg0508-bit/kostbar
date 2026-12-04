// Tagesziele aus Profil + aktuellem Gewicht. Rein, ohne DB.
// Gewicht ist kein Profilfeld mehr: Es kommt aus weight_entries und wird als
// zweiter Wert übergeben. Ziele/Schalter liegen in settings.goals.
// Grundumsatz nach Mifflin-St-Jeor × Aktivitätsfaktor − Defizit; nie unter 1500 kcal und nie unter dem Grundumsatz.
// Kohlenhydrate 40 % (mit Diabetes) bzw. 45 % (ohne), mindestens 130 g; Eiweiß 1,0 g/kg (halten) bzw. 1,2 g/kg (abnehmen) oder 1,6 g/kg (Muskelaufbau),
// bei BMI > 30 bezogen auf das Gewicht bei BMI 25; Fett ist der Rest.

// Fünf Alltagsstufen nach Schritten pro Tag (Mahlzeit-Vorlage). Die alten drei Schlüssel bleiben gültig.
export const ACTIVITY = { sehr_wenig: 1.2, wenig: 1.3, mittel: 1.5, viel: 1.7, sehr_viel: 1.9 };
// Beruf und Schritte ergeben zusammen einen Faktor (1,2 … 2,1). Die Stufe bleibt als grobe Einordnung.
export const BERUF_FAKTOR = { sitzend: 1.3, gehend: 1.5, koerperlich: 1.7, schwer: 1.9 };
export const SCHRITT_BONUS = { unter3000: 0, bis7500: 0.05, bis10000: 0.1, bis12500: 0.15, ueber12500: 0.2 };
export const BERUFE = Object.keys(BERUF_FAKTOR);
export const SCHRITTE = Object.keys(SCHRITT_BONUS);
export const AKTIVITAET_MIN = 1.2;
export const AKTIVITAET_MAX = 2.2;

// Aus einem vorhandenen Aktivitätsfaktor die passende Berufs-/Schritt-Kombination ableiten.
export function bewegungsdetail(faktor) {
  const f = Number(faktor);
  if (!Number.isFinite(f)) return null;
  let best = null;
  let abstand = Infinity;
  for (const [beruf, berufFaktor] of Object.entries(BERUF_FAKTOR)) {
    for (const [schritte, bonus] of Object.entries(SCHRITT_BONUS)) {
      const summe = Math.round((berufFaktor + bonus) * 100) / 100;
      const d = Math.abs(summe - f);
      if (d < abstand) { abstand = d; best = { beruf, schritte }; }
    }
  }
  return best;
}
// achten = nur Überblick behalten (kein Defizit), zunehmen = leichter Überschuss.
export const DEFICIT = { achten: 0, halten: 0, langsam: 500, abnehmen: 750, muskelaufbau: 0, zunehmen: -300 };
export const SEX = ['m', 'w', 'd'];
export const DIABETES = ['kein', 'typ2', 'typ2_tabletten', 'typ1_insulin'];
export const DIETS = ['alles', 'vegetarisch'];
export const COOKING_LEVELS = ['gern', 'einfach', 'selten'];
export const CONVENIENCE = ['ja', 'manchmal', 'nein'];
export const DEFAULT_SHARES = { fruehstueck: 0.25, mittag: 0.35, abend: 0.30, snack: 0.10 };
export const SUGAR_BUDGET = { min: 25, max: 50, standard: 25 };
export const FIBER_TARGET = 30;
export const MIN_KCAL = 1500;
export const PERSONAL_KCAL = 1800;
export const MIN_CARBS = 130;
// Grüner Bereich kcal ±5 % (Ampel siehe balance.js)
export const KCAL_GREEN = 0.05;

const MIFFLIN_SEX = { m: 5, w: -161, d: -78 }; // divers: Mittel aus Mann und Frau
export const ALLERGY_KEYS = [
  'gluten', 'krebstiere', 'eier', 'fisch', 'erdnuesse', 'soja', 'milch',
  'schalenfruechte', 'sellerie', 'senf', 'sesam', 'sulfite', 'lupinen', 'weichtiere',
];
const CONDITION_KEY = /^[a-z][a-z0-9_-]{0,49}$/;
const validList = (value, check) => Array.isArray(value) && value.length <= 50 && value.every(check);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const ceil10 = (x) => Math.ceil(x / 10 - 1e-9) * 10;

// Standard ohne Profil oder ohne Gewicht: neutrale Werte, kein Bezug zu einer Person.
export const STANDARD_TARGETS = { kcal: 2000, carbs: 200, protein: 90 };
const standardMitHinweis = (hinweis = 'Profil einrichten: Mit Größe, Gewicht, Alter und Bewegung rechnet die App deine eigenen Tagesziele aus.') => {
  const { kcal, carbs, protein } = STANDARD_TARGETS;
  return { kcal, carbs, protein, fat: fatRest(kcal, carbs, protein), fiber: FIBER_TARGET, ...band(kcal),
    sugar_free_max: SUGAR_BUDGET.standard, shares: { ...DEFAULT_SHARES }, source: 'standard', rechnung: null,
    hinweise: [hinweis] };
};

export function bmr({ weight_kg, height_cm, age, sex }) {
  const w = Number(weight_kg);
  const h = Number(height_cm);
  const a = Number(age);
  if (![w, h, a].every(Number.isFinite)) return NaN;
  return 10 * w + 6.25 * h - 5 * a + (MIFFLIN_SEX[sex] ?? MIFFLIN_SEX.d);
}

export function allowsPersonalKcal(profile, weightKg = null) {
  const weight = Number(weightKg ?? profile?.weight_kg);
  if (!Number.isFinite(weight)) return false;
  return ['langsam', 'abnehmen'].includes(profile?.goal)
    && PERSONAL_KCAL >= Math.max(MIN_KCAL, bmr({ ...profile, weight_kg: weight }));
}

export const carbTarget = (kcal, pct) => Math.max(MIN_CARBS, Math.round(kcal * pct / 4));
const fatRest = (kcal, carbs, protein) => Math.max(0, Math.round((kcal - 4 * carbs - 4 * protein) / 9));
const band = (kcal) => ({ kcal_min: Math.ceil(kcal * (1 - KCAL_GREEN) - 1e-9), kcal_max: Math.floor(kcal * (1 + KCAL_GREEN) + 1e-9) });

export function computeTargets(profile, options = {}) {
  const p = profile;
  const weight = Number(options?.weight ?? p?.weight_kg);
  if (!p || !Number.isFinite(weight) || weight <= 0) {
    return standardMitHinweis(p
      ? 'Gewicht eintragen: Für persönliche Tagesziele fehlt noch ein Gewichtseintrag.'
      : undefined);
  }
  const grund = bmr({ ...p, weight_kg: weight });
  if (!Number.isFinite(grund)) return standardMitHinweis();
  const fein = Number(p.activity_factor);
  const basisFaktor = Number.isFinite(fein) && fein >= AKTIVITAET_MIN && fein <= AKTIVITAET_MAX
    ? fein : (ACTIVITY[p.activity] ?? 1.4);
  // Der Schalter „Aktivität ins Kalorienziel einrechnen“ muss die Rechnung
  // wirklich ändern; ausgeschaltet zählt nur der Grundumsatz-nahe Sitzfaktor.
  const aktivitaetImBudget = options?.activity_in_budget !== false;
  const faktor = aktivitaetImBudget ? basisFaktor : ACTIVITY.sehr_wenig;
  const gesamt = grund * faktor;
  const defizit = DEFICIT[p.goal] ?? 0;
  const roh = gesamt - defizit;
  const personal = Number(options?.target_kcal ?? p.target_kcal) === PERSONAL_KCAL && allowsPersonalKcal(p, weight);
  const grenze = personal || roh >= MIN_KCAL && roh >= grund ? null : grund > MIN_KCAL ? 'grundumsatz' : '1500';
  const kcal = personal ? PERSONAL_KCAL : ceil10(Math.max(roh, MIN_KCAL, grund));
  const carbPct = p.diabetes && p.diabetes !== 'kein' ? 0.40 : 0.45;
  const carbs = carbTarget(kcal, carbPct);
  const h = Number(p.height_cm) / 100;
  const bmi = h > 0 ? weight / (h * h) : 0;
  const ref = bmi > 30 && h > 0 ? 25 * h * h : weight;
  const proteinPerKg = p.goal === 'muskelaufbau' ? 1.6 : p.goal === 'halten' || p.goal === 'achten' ? 1.0 : p.goal === 'zunehmen' ? 1.4 : 1.2;
  const protein = Math.round(ref * proteinPerKg);
  const hinweise = [];
  if (p.diabetes === 'typ1_insulin')
    hinweise.push('Bei Typ-1-Diabetes oder Insulin: Die App macht keine Insulindosierung und gibt keine Medikamenten-Empfehlungen. Sprich die Mengen mit deinem Diabetes-Team ab.');
  return {
    kcal, carbs, protein, fat: fatRest(kcal, carbs, protein), fiber: FIBER_TARGET, ...band(kcal),
    sugar_free_max: isNum(p.sugar_budget) ? p.sugar_budget : SUGAR_BUDGET.standard,
    shares: p.shares ? { ...p.shares } : { ...DEFAULT_SHARES },
    source: 'profil', hinweise,
    rechnung: {
      grundumsatz: Math.round(grund), gesamtumsatz: Math.round(gesamt), aktivitaet: ACTIVITY[p.activity] ?? null,
      aktivitaet_im_budget: aktivitaetImBudget, defizit: personal ? Math.round(gesamt - kcal) : defizit, grenze,
      ...(personal ? { zielart: 'persoenlich' } : {}),
      kh_anteil: carbPct, bmi: Math.round(bmi * 10) / 10, referenzgewicht_kg: Math.round(ref * 10) / 10, eiweiss_je_kg: proteinPerKg,
    },
  };
}

// Prüft ein Profil; Rückgabe [{field, message}] (leer = gültig). Gewicht, Ziele,
// Tracking und Tonfall sind keine Profilfelder mehr.
export function validateProfile(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return [{ field: 'body', message: 'Objekt erwartet' }];
  const e = [];
  const add = (field, message) => e.push({ field, message });
  const range = (f, lo, hi, text) => { if (!isNum(p[f]) || p[f] < lo || p[f] > hi) add(f, `${text} ${lo} … ${hi} erwartet`); };
  range('height_cm', 120, 230, 'Größe in cm:');
  if (!Number.isInteger(p.age) || p.age < 18 || p.age > 100) add('age', 'Alter 18 … 100 Jahre erwartet');
  if (!SEX.includes(p.sex)) add('sex', `eins von ${SEX.join(', ')} erwartet`);
  // Object.hasOwn statt `in`: Sonst gelten geerbte Namen wie constructor oder __proto__ als Auswahlwert.
  if (!Object.hasOwn(ACTIVITY, p.activity)) add('activity', `eins von ${Object.keys(ACTIVITY).join(', ')} erwartet`);
  if (p.beruf != null && !BERUFE.includes(p.beruf)) add('beruf', `eins von ${BERUFE.join(', ')} erwartet`);
  if (p.activity_factor !== undefined && p.activity_factor !== null) {
    const f = Number(p.activity_factor);
    if (!Number.isFinite(f) || f < AKTIVITAET_MIN || f > AKTIVITAET_MAX) add('activity_factor', `Faktor ${AKTIVITAET_MIN} … ${AKTIVITAET_MAX} erwartet`);
  }
  if (!Object.hasOwn(DEFICIT, p.goal)) add('goal', `eins von ${Object.keys(DEFICIT).join(', ')} erwartet`);
  if (!DIABETES.includes(p.diabetes)) add('diabetes', `eins von ${DIABETES.join(', ')} erwartet`);
  if (p.diet != null && !DIETS.includes(p.diet)) add('diet', `eins von ${DIETS.join(', ')} erwartet`);
  if (p.name != null && (typeof p.name !== 'string' || p.name.trim().length > 60))
    add('name', 'Name mit 1 bis 60 Zeichen erwartet');
  if (p.cooking_level != null && !COOKING_LEVELS.includes(p.cooking_level))
    add('cooking_level', `eins von ${COOKING_LEVELS.join(', ')} erwartet`);
  if (p.convenience != null && !CONVENIENCE.includes(p.convenience))
    add('convenience', `eins von ${CONVENIENCE.join(', ')} erwartet`);
  if (p.favorites !== undefined && !validList(p.favorites, term =>
    typeof term === 'string' && term.trim().length > 0 && term.trim().length <= 100 && !/[\p{Cc}]/u.test(term)))
    add('favorites', 'Liste von Lieblingsgerichten mit bis zu 100 Zeichen erwartet');
  if (p.diabetes_enabled != null && typeof p.diabetes_enabled !== 'boolean') add('diabetes_enabled', 'true oder false erwartet');
  // target_kcal ist ein Settings-Wert, wird aber im Profil-Payload alter Clients geprüft.
  if (p.target_kcal != null) {
    if (Number(p.target_kcal) !== PERSONAL_KCAL) add('target_kcal', '1800 kcal oder null erwartet');
    else if (!allowsPersonalKcal(p, p.weight_kg)) add('target_kcal', '1.800 kcal sind nur beim Abnehmen und ab deiner persönlichen Untergrenze wählbar.');
  }
  if (p.allergies !== undefined && !validList(p.allergies, key => ALLERGY_KEYS.includes(key) ||
    (typeof key === 'string' && key.trim().length > 0 && key.trim().length <= 100 && !/[\p{Cc}]/u.test(key))))
    add('allergies', 'Liste von EU-14-Allergenschlüsseln oder freien Begriffen erwartet');
  if (p.dislikes !== undefined && !validList(p.dislikes, term =>
    typeof term === 'string' && term.trim().length <= 100 && /[\p{L}\p{N}]/u.test(term) && !/[\p{Cc}]/u.test(term)))
    add('dislikes', 'Liste freier Begriffe mit bis zu 100 Zeichen erwartet');
  if (p.conditions !== undefined && !validList(p.conditions, key => typeof key === 'string' && CONDITION_KEY.test(key)))
    add('conditions', 'Liste von Bedingungsschlüsseln (z. B. diabetes) erwartet');
  if (p.sugar_budget != null) range('sugar_budget', SUGAR_BUDGET.min, SUGAR_BUDGET.max, 'Zuckerbudget in g:');
  if (p.shares != null) {
    const s = p.shares, keys = Object.keys(DEFAULT_SHARES);
    const ok = s && typeof s === 'object' && keys.every(k => isNum(s[k]) && s[k] >= 0.05 && s[k] <= 0.6)
      && Object.keys(s).length === keys.length && Math.abs(keys.reduce((a, k) => a + s[k], 0) - 1) < 0.011;
    if (!ok) add('shares', 'Anteile für Frühstück, Mittag, Abend, Snack (je 5–60 %), zusammen 100 % erwartet');
  }
  return e;
}

// Nur bekannte Felder übernehmen (keine Fremdfelder in die Datenbank).
export const PROFILE_FIELDS = ['name', 'height_cm', 'age', 'sex', 'activity', 'activity_factor', 'beruf', 'goal', 'diabetes', 'diabetes_enabled', 'diet', 'dislikes', 'allergies', 'conditions', 'favorites', 'cooking_level', 'convenience', 'sugar_budget', 'shares'];
export function cleanProfile(p) {
  const out = {};
  for (const f of PROFILE_FIELDS) if (p[f] !== undefined && p[f] !== null) out[f] = p[f];
  for (const field of ['allergies', 'dislikes', 'conditions', 'favorites']) {
    out[field] = [...new Set((out[field] ?? []).map(value => value.trim()).filter(Boolean))];
  }
  if (typeof out.name === 'string') out.name = out.name.trim();
  out.diet ??= 'alles'; out.sugar_budget ??= SUGAR_BUDGET.standard;
  out.diabetes_enabled ??= false;
  return out;
}

// Ziele ohne Profil (Standardwerte) — Vorgabe für Planer und Ampel.
export const DEFAULT_TARGETS = Object.freeze(computeTargets(null));
