// Blutzucker-Tagebuch mit langsamer Anpassung (SPEC-Fassung 2, P4–P6). Rein, ohne DB.
// Leitsatz: Die App schlägt vor, das Tagebuch ist freiwillig. Nicht „messen und dann essen" — das Essen passt sich langsam an.
// Keine Medikamenten- oder Insulinempfehlungen.
//
// Zeiten sind lokale Zeitstempel ohne Zone: Messung „JJJJ-MM-TTTHH:MM", Anpassung „JJJJ-MM-TTTHH:MM:SS". Gerechnet wird mit
// ihnen, als wären sie UTC (nur Abstände zählen; Sommerzeit verschiebt höchstens um eine Stunde).

export const MMOL_FACTOR = 18.016;
export const UNITS = ['mg/dl', 'mmol/l'];
export const RANGE = { 'mg/dl': [20, 600], 'mmol/l': [1.1, 33.3] };
export const OCCASIONS = ['nuechtern', 'vor_mahlzeit', 'nach_fruehstueck', 'nach_mittag', 'nach_abend', 'nach_snack', 'sonst'];
export const OCCASION_LABELS = {
  nuechtern: 'nüchtern', vor_mahlzeit: 'vor einer Mahlzeit', nach_fruehstueck: 'nach dem Frühstück', nach_mittag: 'nach dem Mittagessen',
  nach_abend: 'nach dem Abendessen', nach_snack: 'nach der Zwischenmahlzeit', sonst: 'sonst',
};
export const AFTER_ROLE = { nach_fruehstueck: 'fruehstueck', nach_mittag: 'mittag', nach_abend: 'abend', nach_snack: 'snack' };
export const TAGESZEITEN = ['morgens', 'mittags', 'abends', 'spaet'];
export const SLOT_LABELS = { morgens: 'morgens', mittags: 'mittags', abends: 'abends', spaet: 'spät' };
// Tageszeit aus der Uhrzeit: morgens bis 11, mittags bis 15, abends bis 22, spät danach.
export function slotFor(iso) {
  const stunde = Number(String(iso ?? '').slice(11, 13));
  if (!Number.isFinite(stunde)) return null;
  return stunde < 11 ? 'morgens' : stunde < 15 ? 'mittags' : stunde < 22 ? 'abends' : 'spaet';
}

const ROLES = ['fruehstueck', 'mittag', 'abend', 'snack'];
export const DEFAULT_SETTINGS = Object.freeze({ post_meal_max: 180, fasting_min: 80, fasting_max: 130, unit: 'mg/dl' });

// Lernregeln (P5) und Sicherheitsgrenzen (P6). Werte in mg/dl, Gramm, Tagen.
export const RULES = Object.freeze({
  minReadings: 3,      // gelernt wird erst ab 3 Werten
  recent: 5,           // Gericht: Median der letzten (höchstens) 5 Werte seit der letzten Entscheidung
  strong: 220,         // Gericht: Median darüber → kleinere KH-Beilage bzw. Pause
  rareWeight: 0.3,     // „seltener": Ziehungsgewicht im Planer
  pauseDays: 28,       // Pause (Gericht ohne Beilage) dauert vier Wochen, danach „seltener"
  windowDays: 14,      // Mahlzeit: Werte der letzten 14 Tage
  step: 5,             // Mahlzeit: höchstens 5 g KH je Schritt …
  intervalDays: 7,     // … und höchstens ein Schritt pro Woche
  raiseMargin: 20,     // „gut" = Median ≤ Ziel − 20 (Abstand gegen Hin-und-her)
  minDayCarbs: 130,    // Tagesminimum KH, wird nie unterschritten
  mealFloor: 0.5,      // eine Mahlzeit behält mindestens die Hälfte ihres Ausgangsbudgets
  hypo: 70, veryHigh: 300, high: 250, highRepeatDays: 7,
});
export const GERICHT_HINT = 'bei dir eher hoch — mit kleinerer Beilage';
const LEVEL_RANK = { normal: 0, seltener: 1, kleiner: 2, pause: 2 };
const LEVEL_WEIGHT = { normal: 1, seltener: RULES.rareWeight, kleiner: RULES.rareWeight, pause: 0 };
const DAY = 86400000;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
export const toMgdl = (v, unit) => Math.round(unit === 'mmol/l' ? v * MMOL_FACTOR : v);
export const toMmol = (mg) => Math.round(mg / MMOL_FACTOR * 10) / 10;
// Zahl aus JSON: Zahl oder Text mit Komma/Punkt („6,5").
export const parseNumber = (v) => (isNum(v) ? v : typeof v === 'string' && /^\s*\d{1,4}([.,]\d{1,2})?\s*$/.test(v) ? Number(v.replace(',', '.')) : NaN);

const DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;
export function validDateTime(s) {
  const m = typeof s === 'string' && DATETIME.exec(s);
  if (!m) return false;
  const [, y, mo, d, h, mi, se = '00'] = m;
  const t = new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +se));
  return t.getUTCFullYear() === +y && t.getUTCMonth() === +mo - 1 && t.getUTCDate() === +d && t.getUTCHours() === +h && t.getUTCMinutes() === +mi;
}
export const ms = (s) => Date.parse((s.length === 16 ? s + ':00' : s) + 'Z');
const fmt = (t, sec) => new Date(t).toISOString().slice(0, sec ? 19 : 16);
export const addDaysIso = (s, n) => fmt(ms(s) + n * DAY, s.length > 16);
// Lokale Uhrzeit des Rechners als Zeitstempel (Server-Standard, wenn der Client keinen schickt).
export const localIso = (d = new Date(), sec = false) => {
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}` + (sec ? `:${p(d.getSeconds())}` : '');
};

export function median(xs) {
  const s = [...xs].sort((a, b) => a - b), n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

// ---------- Eingabe ----------

// Messwert prüfen: { value, unit, occasion, measured_at?, note? } → [{field, message}]
export function validateReading(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return [{ field: 'body', message: 'Objekt erwartet' }];
  const e = [];
  const add = (field, message) => e.push({ field, message });
  const unit = b.unit ?? 'mg/dl';
  if (!UNITS.includes(unit)) add('unit', 'Einheit mg/dl oder mmol/l erwartet');
  const v = parseNumber(b.value);
  const [lo, hi] = RANGE[UNITS.includes(unit) ? unit : 'mg/dl'];
  if (!isNum(v) || v < lo || v > hi) add('value', `Wert ${String(lo).replace('.', ',')} … ${String(hi).replace('.', ',')} ${UNITS.includes(unit) ? unit : 'mg/dl'} erwartet`);
  if (!OCCASIONS.includes(b.occasion)) add('occasion', `Anlass: eins von ${OCCASIONS.join(', ')}`);
  if (b.measured_at != null && !validDateTime(b.measured_at)) add('measured_at', 'Zeitpunkt im Format JJJJ-MM-TTTHH:MM erwartet');
  if (b.slot != null && !TAGESZEITEN.includes(b.slot)) add('slot', `Tageszeit: eins von ${TAGESZEITEN.join(', ')}`);
  if (b.note != null && (typeof b.note !== 'string' || b.note.length > 300)) add('note', 'Notiz: Text bis 300 Zeichen');
  return e;
}

export function validateSettings(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return [{ field: 'body', message: 'Objekt erwartet' }];
  const e = [];
  const add = (field, message) => e.push({ field, message });
  const int = (f, lo, hi, text) => { if (!Number.isInteger(s[f]) || s[f] < lo || s[f] > hi) add(f, `${text} ${lo} … ${hi} mg/dl erwartet`); };
  int('post_meal_max', 140, 250, 'Zielwert nach dem Essen:');
  int('fasting_min', 60, 110, 'Nüchtern untere Grenze:');
  int('fasting_max', 90, 180, 'Nüchtern obere Grenze:');
  if (Number.isInteger(s.fasting_min) && Number.isInteger(s.fasting_max) && s.fasting_min >= s.fasting_max) add('fasting_max', 'Obere Grenze muss über der unteren liegen');
  if (!UNITS.includes(s.unit)) add('unit', 'Einheit mg/dl oder mmol/l erwartet');
  return e;
}

// ---------- Zuordnung (P4) ----------

// „nach X" → die an diesem Tag geplante Mahlzeit dieses Slots, bzw. die „statt" gegessene (Ersatz gewinnt).
// slot: { plan_item_id, recipe_id, title, fixed } | null; statt: { recipe_id?, title } | null.
export function assignMeal(occasion, slot, statt = null) {
  const role = AFTER_ROLE[occasion] ?? null;
  const leer = { role, plan_item_id: null, recipe_id: null, title: null, source: null };
  if (!role) return leer;
  if (statt) return { role, plan_item_id: slot?.plan_item_id ?? null, recipe_id: statt.recipe_id ?? null, title: statt.title ?? null, source: 'statt' };
  if (!slot) return leer;
  if (slot.fixed) return { role, plan_item_id: slot.plan_item_id ?? null, recipe_id: null, title: slot.title ?? null, source: 'fest' };
  return { role, plan_item_id: slot.plan_item_id ?? null, recipe_id: slot.recipe_id ?? null, title: slot.title ?? null, source: 'plan' };
}

// Anlass nach Uhrzeit („HH:MM") vorauswählen; plannedRoles: Rollen, die heute im Plan stehen (null = kein Plan bekannt).
const SLOTS = [['04:00', 'nuechtern'], ['09:00', 'nach_fruehstueck'], ['11:30', 'vor_mahlzeit'], ['12:30', 'nach_mittag'],
  ['15:30', 'nach_snack'], ['17:30', 'vor_mahlzeit'], ['18:30', 'nach_abend'], ['23:00', 'sonst']];
export function suggestOccasion(hhmm, plannedRoles = null) {
  let o = 'sonst';
  for (const [ab, x] of SLOTS) if (hhmm >= ab) o = x;
  const role = AFTER_ROLE[o];
  if (role && Array.isArray(plannedRoles) && !plannedRoles.includes(role)) return 'sonst';
  return o;
}

// ---------- Sicherheit (P6) ----------

export const SAFETY_TEXT = {
  unterzucker: 'Unter 70 mg/dl (3,9 mmol/l) kann eine Unterzuckerung sein. Nimm jetzt 15–20 g schnelle Kohlenhydrate '
    + '(z. B. Traubenzucker oder ein Glas Saft), miss nach 15 Minuten nach und informiere deine Ärztin oder deinen Arzt. '
    + 'Geht es dir schlecht oder steigt der Wert nicht: Notruf 112. Aus diesem Wert lernt die App nichts.',
  sehr_hoch: 'Über 300 mg/dl (16,7 mmol/l): Bitte lass das zeitnah ärztlich abklären — ärztlicher Bereitschaftsdienst 116117. '
    + 'Bei Übelkeit, Erbrechen, starkem Durst, Benommenheit oder Atemnot sofort den Notruf 112.',
  wiederholt_hoch: 'Dein Wert lag in den letzten Tagen mehrmals über 250 mg/dl (13,9 mmol/l). Bitte sprich das zeitnah mit deiner '
    + 'Ärztin oder deinem Arzt ab — ärztlicher Bereitschaftsdienst 116117, im Notfall 112.',
};
export const GENERAL_SAFETY = [
  'Die App gibt keine Medikamenten- oder Insulinempfehlungen. Dosierungen besprichst du mit deinem Diabetes-Team.',
  'Unter 70 mg/dl: 15–20 g schnelle Kohlenhydrate, nach 15 Minuten nachmessen, Ärztin oder Arzt informieren.',
  'Über 300 mg/dl oder mehrmals über 250 mg/dl: ärztlich abklären (Bereitschaftsdienst 116117, Notfall 112).',
];

// reading: { mg_dl, occasion }; recent: andere Werte (mg/dl) der letzten 7 Tage; settings für den Nüchtern-Bereich.
export function safetyNotes(reading, recent = [], settings = DEFAULT_SETTINGS) {
  const v = reading.mg_dl;
  if (v < RULES.hypo) return [{ art: 'unterzucker', text: SAFETY_TEXT.unterzucker }];
  if (v > RULES.veryHigh) return [{ art: 'sehr_hoch', text: SAFETY_TEXT.sehr_hoch }];
  if (v > RULES.high && recent.some(x => x > RULES.high)) return [{ art: 'wiederholt_hoch', text: SAFETY_TEXT.wiederholt_hoch }];
  if (reading.occasion === 'nuechtern' && (v < settings.fasting_min || v > settings.fasting_max))
    return [{ art: 'nuechtern', text: `Nüchtern liegt dein Zielbereich bei ${settings.fasting_min}–${settings.fasting_max} mg/dl; dieser Wert liegt `
      + `${v > settings.fasting_max ? 'darüber' : 'darunter'}. Ein einzelner Wert sagt wenig — wenn das öfter so ist, sprich es beim nächsten Termin an.` }];
  return [];
}

// ---------- Automatische Anpassung an/aus ----------

export function autoAdjust(profile) {
  if (!profile) return { on: false, reason: 'Ohne Profil passe ich das Essen nicht automatisch an. Richte unter „Einstellungen" dein Profil ein — '
    + 'dein Tagebuch kannst du jetzt schon führen.' };
  if (profile.diabetes === 'typ1_insulin') return { on: false, reason: 'Bei Typ-1-Diabetes oder Insulin hängt der Blutzucker stark von der Insulindosis ab. '
    + 'Deshalb passe ich das Essen nicht automatisch an und gebe keine Insulin-Empfehlungen. Das Tagebuch kannst du trotzdem führen und mit deinem Diabetes-Team besprechen.' };
  if (profile.diabetes !== 'typ2' && profile.diabetes !== 'typ2_tabletten') return { on: false, reason: 'Ohne Diabetes passe ich das Essen nicht nach Messwerten an. '
    + 'Das Tagebuch kannst du trotzdem führen, z. B. für ein Gespräch mit deiner Ärztin oder deinem Arzt.' };
  return { on: true, reason: null };
}

// ---------- Wirkung der Anpassungen ----------

const order = (a, b) => ms(a.created_at) - ms(b.created_at) || (a.id ?? 0) - (b.id ?? 0);
const active = (list) => list.filter(a => !a.revoked_at).sort(order);
// Zeitpunkt der letzten Entscheidung (Anpassung oder Rücknahme): danach zählen nur neue Werte.
function lastDecision(list) {
  let t = null;
  for (const a of list) for (const s of [a.created_at, a.revoked_at]) if (s && (t == null || ms(s) > t)) t = ms(s);
  return t;
}
function recipeLevel(list, now) {
  const last = active(list).at(-1);
  if (!last) return 'normal';
  if (last.kind === 'pause' && last.until && ms(last.until) <= ms(now)) return 'seltener';
  return last.kind;
}
const mealCut = (list) => Math.max(0, active(list).reduce((s, a) => s + (a.old_value - a.new_value), 0));

// Ausgangsbudget je Mahlzeit aus den Tageszielen (gleiche Rundung wie beim Lernen).
export function budgetBase(targets) {
  const carbs = Math.max(0, Number(targets?.carbs ?? 0));
  return Object.fromEntries(ROLES.map(r => [r, Math.round(carbs * Number(targets?.shares?.[r] ?? 0))]));
}

// Gespeicherte Kürzungen auf das Zulässige begrenzen: je Mahlzeit höchstens die Hälfte ihres Ausgangsbudgets und zusammen
// nie unter das Tagesminimum. So bleiben alte Anpassungen auch nach einer Profiländerung harmlos.
export function clampCuts(cuts = {}, base = {}) {
  const out = {};
  for (const role of ROLES) {
    const b = Math.max(0, Number(base?.[role] ?? 0));
    const c = Math.min(Math.max(0, Number(cuts?.[role] ?? 0)), b * (1 - RULES.mealFloor));
    if (c > 0) out[role] = Math.floor(c + 1e-9);
  }
  const sumBase = ROLES.reduce((s, r) => s + Math.max(0, Number(base?.[r] ?? 0)), 0);
  let over = ROLES.reduce((s, r) => s + (out[r] ?? 0), 0) - Math.max(0, sumBase - RULES.minDayCarbs);
  for (const role of [...ROLES].sort((a, b) => (out[b] ?? 0) - (out[a] ?? 0))) {
    if (over <= 0) break;
    const weg = Math.min(over, out[role] ?? 0);
    out[role] -= weg; over -= weg;
    if (!out[role]) delete out[role];
  }
  return out;
}

// Gespeicherte Mahlzeit-Budgets: maßgeblich ist die letzte noch gültige Entscheidung (old_value → new_value), nicht die
// Summe aller Deltas. Sonst verbiegt eine Rücknahme in der Mitte die Rechnung (Kürzung zurückgenommen, spätere Erhöhung
// bleibt — die Summe wäre wieder 0, obwohl das Budget 5 g unter dem Ausgangswert liegt).
function latestCuts(adjustments, base) {
  const out = {};
  for (const role of ROLES) {
    const last = active(adjustments.filter(a => a.level === 'mahlzeit' && a.role === role)).at(-1);
    if (!last) continue;
    const cut = Number(base?.[role] ?? 0) - Number(last.new_value);
    if (cut > 0) out[role] = cut;
  }
  return clampCuts(out, base);
}

// Gültige Anpassungen → was der Planer nutzt: Gericht-Gewichte und KH-Kürzung je Mahlzeit.
// profile angegeben und automatische Anpassung aus (Typ 1, ohne Diabetes) → keine Wirkung.
// base (optional): Ausgangsbudget je Mahlzeit; damit wird das Budget aus der letzten Entscheidung rekonstruiert.
export function effects(adjustments, now, profile, base = null) {
  const out = { recipes: new Map(), cuts: {} };
  if (profile !== undefined && !autoAdjust(profile).on) return out;
  const g = new Map();
  for (const a of adjustments) if (a.level === 'gericht') { if (!g.has(a.recipe_id)) g.set(a.recipe_id, []); g.get(a.recipe_id).push(a); }
  for (const [id, list] of g) {
    const level = recipeLevel(list, now);
    if (level === 'normal') continue;
    out.recipes.set(id, { level, weight: LEVEL_WEIGHT[level], hint: level === 'pause' ? 'pausiert' : GERICHT_HINT });
  }
  if (base) {
    Object.assign(out.cuts, latestCuts(adjustments, base));
  } else {
    for (const role of ROLES) {
      const cut = mealCut(adjustments.filter(a => a.level === 'mahlzeit' && a.role === role));
      if (cut > 0) out.cuts[role] = cut;
    }
  }
  return out;
}

// ---------- Sätze ----------

const NACH = { fruehstueck: 'Nach dem Frühstück', mittag: 'Nach dem Mittagessen', abend: 'Nach dem Abendessen', snack: 'Nach der Zwischenmahlzeit' };
const WANN = { fruehstueck: 'morgens', mittag: 'mittags', abend: 'abends', snack: 'zwischendurch' };
const MAL = ['keinmal', 'einmal', 'zweimal', 'dreimal', 'viermal', 'fünfmal', 'sechsmal', 'siebenmal', 'achtmal', 'neunmal', 'zehnmal'];
const mal = (n) => MAL[n] ?? `${n}-mal`;
const oft = (vals, ziel) => {
  const n = vals.filter(v => v > ziel).length;
  return n === vals.length ? `${mal(n)} über ${ziel}` : `in ${n} von ${vals.length} Messungen über ${ziel}`;
};

// ---------- Lernen (P5) ----------

// readings: [{ measured_at, mg_dl, occasion, recipe_id, source }]; adjustments: gespeicherte Anpassungen;
// recipes: Map id → { title, side: { label } | null }; budgets: { base: { rolle: g KH }, dayCarbs }; now: Zeitstempel mit Sekunden.
// Ergebnis: neue Anpassungen (noch ohne id), Hinweise (warum nicht weiter gesenkt wird), auto (an/aus mit Grund).
export function learn({ readings, adjustments = [], profile, settings = DEFAULT_SETTINGS, recipes = new Map(), budgets, now }) {
  const auto = autoAdjust(profile);
  const out = [], hinweise = [];
  if (!auto.on) return { adjustments: out, hinweise, auto };
  const ziel = settings.post_meal_max;
  const tNow = ms(now);
  // P6: Werte unter 70 lernen nichts; nur „nach einer Mahlzeit" zählt.
  const usable = readings.filter(r => AFTER_ROLE[r.occasion] && r.mg_dl >= RULES.hypo && ms(r.measured_at) <= tNow)
    .sort((a, b) => ms(a.measured_at) - ms(b.measured_at));

  // Gericht-Ebene
  const byRecipe = new Map();
  for (const r of usable) if (r.recipe_id != null) { if (!byRecipe.has(r.recipe_id)) byRecipe.set(r.recipe_id, []); byRecipe.get(r.recipe_id).push(r); }
  for (const [id, rs] of byRecipe) {
    const own = adjustments.filter(a => a.level === 'gericht' && a.recipe_id === id);
    const since = lastDecision(own);
    const fresh = rs.filter(r => since == null || ms(r.measured_at) > since);
    if (fresh.length < RULES.minReadings) continue;
    const vals = fresh.slice(-RULES.recent).map(r => r.mg_dl);
    const med = median(vals);
    const info = recipes.get(id) ?? {};
    const cur = recipeLevel(own, now);
    let want = med > RULES.strong ? (info.side ? 'kleiner' : 'pause') : med > ziel ? 'seltener' : 'normal';
    // Eine laufende Pause bleibt vier Wochen bestehen — auch bei guten Werten oder wenn die Beilage nach einem Rezept-Update
    // wieder da ist. Danach liefert recipeLevel bereits „seltener".
    if (cur === 'pause' && want !== 'pause') continue;
    if (LEVEL_RANK[want] < LEVEL_RANK[cur]) want = LEVEL_RANK[cur] >= 2 ? 'seltener' : 'normal'; // zurück nur schrittweise
    if (want === cur) continue;
    const titel = `„${info.title ?? 'dieses Gericht'}"`;
    // „rauf" = strenger. „kleiner" → „pause" ist trotz gleichem Rang ein Schritt nach oben (die Beilage ist weggefallen).
    const rauf = LEVEL_RANK[want] > LEVEL_RANK[cur] || (want === 'pause' && cur !== 'pause');
    const reason = !rauf
      ? (want === 'normal' ? `Nach ${titel} lagen deine letzten Werte im Ziel — ich plane es wieder ganz normal ein.`
        : `Nach ${titel} lagen deine Werte zuletzt niedriger — ich plane es wieder in normaler Größe, aber noch etwas seltener.`)
      : want === 'seltener' ? `Nach ${titel} lag dein Wert ${oft(vals, ziel)} — ich plane es seltener ein; ${GERICHT_HINT}.`
      : want === 'kleiner' ? `Nach ${titel} lag dein Wert im Mittel bei ${Math.round(med)} — ich plane es seltener und mit weniger ${info.side.label} ein.`
      : `Nach ${titel} lag dein Wert im Mittel bei ${Math.round(med)} — ich lasse es vier Wochen lang weg.`;
    out.push({ level: 'gericht', recipe_id: id, role: AFTER_ROLE[fresh.at(-1).occasion], kind: want,
      old_value: LEVEL_WEIGHT[cur], new_value: LEVEL_WEIGHT[want], reason, created_at: now,
      until: want === 'pause' ? addDaysIso(now, RULES.pauseDays) : null });
  }

  // Mahlzeit-Ebene. Gespeicherte Kürzungen aus der letzten gültigen Entscheidung rekonstruieren und begrenzen
  // (alte Anpassungen, geändertes Profil, zurückgenommene Schritte).
  const cuts = latestCuts(adjustments, budgets.base);
  const dayCarbs = ROLES.reduce((s, r) => s + Math.max(0, Number(budgets.base?.[r] ?? 0)), 0);
  for (const role of ROLES) {
    const own = adjustments.filter(a => a.level === 'mahlzeit' && a.role === role);
    const since = lastDecision(own);
    const win = usable.filter(r => AFTER_ROLE[r.occasion] === role && r.source !== 'fest' && r.source !== 'statt'
      && tNow - ms(r.measured_at) <= RULES.windowDays * DAY && (since == null || ms(r.measured_at) > since));
    if (win.length < RULES.minReadings) continue;
    const lastChange = active(own).at(-1);
    if (lastChange && tNow - ms(lastChange.created_at) < RULES.intervalDays * DAY) continue;
    const vals = win.map(r => r.mg_dl);
    const med = median(vals);
    const base = budgets.base[role];
    const current = base - (cuts[role] ?? 0);
    if (med > ziel) {
      const dayRoom = dayCarbs - Object.values(cuts).reduce((a, b) => a + b, 0) - RULES.minDayCarbs;
      const room = Math.min(RULES.step, dayRoom, current - base * RULES.mealFloor);
      if (room < 1) {
        hinweise.push(dayRoom < 1
          ? `${NACH[role]} liegen deine Werte noch über ${ziel}, aber deine Kohlenhydrate sind schon beim Tagesminimum von 130 g — weiter senke ich nicht. Sprich die Werte gern mit deiner Ärztin oder deinem Arzt durch.`
          : `${NACH[role]} liegen deine Werte noch über ${ziel}, aber diese Mahlzeit hat schon halb so viel Kohlenhydrate wie am Anfang — weiter senke ich nicht. Sprich die Werte gern mit deiner Ärztin oder deinem Arzt durch.`);
        continue;
      }
      const step = Math.floor(room);
      const sides = new Map();
      for (const r of win) { const l = recipes.get(r.recipe_id)?.side?.label; if (l) sides.set(l, (sides.get(l) ?? 0) + 1); }
      const label = [...sides].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Kohlenhydrate';
      out.push({ level: 'mahlzeit', role, recipe_id: null, kind: 'budget', old_value: current, new_value: current - step, created_at: now, until: null,
        reason: `${NACH[role]} lag dein Wert ${oft(vals, ziel)} — ich plane ${WANN[role]} jetzt etwas weniger ${label} (−${step} g Kohlenhydrate, dafür mehr Eiweiß und Gemüse).` });
      cuts[role] = (cuts[role] ?? 0) + step;
    } else if (med <= ziel - RULES.raiseMargin && cuts[role] > 0) {
      const step = Math.min(RULES.step, cuts[role]);
      out.push({ level: 'mahlzeit', role, recipe_id: null, kind: 'budget', old_value: current, new_value: current + step, created_at: now, until: null,
        reason: `${NACH[role]} lagen deine Werte zuletzt gut im Ziel — ich plane ${WANN[role]} wieder etwas mehr Kohlenhydrate (+${step} g).` });
      cuts[role] -= step;
    }
  }
  return { adjustments: out, hinweise, auto };
}
