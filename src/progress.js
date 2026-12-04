// Optionales Gewichtsmodul (CAPABILITY-MAP: progress-weight). Rein, ohne DB und ohne Pflicht für andere Module.
// Ein Eintrag pro Datum; der Trend ist ein gleitender Mittelwert über die letzten sieben Kalendertage, wobei
// fehlende Tage nicht als 0 zählen. Die spätere Speicherung gehört in eine eigene Migration (nicht Teil dieses
// Moduls) und darf das übrige Tagebuch nie voraussetzen.
import { HttpError } from './recipes.js';

export const WEIGHT_MIN_KG = 20;
export const WEIGHT_MAX_KG = 400;
export const BODY_FAT_MIN = 3;
export const BODY_FAT_MAX = 70;
export const WEIGHT_NOTE_MAX = 500;
export const WEIGHT_TREND_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const own = (o, k) => (o != null && Object.hasOwn(o, k) ? o[k] : undefined);
const round1 = (v) => Math.round(v * 10 + 1e-9) / 10;
const round2 = (v) => Math.round(v * 100 + 1e-9) / 100;
const dateOk = (s) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const dayNumber = (s) => Date.parse(s + 'T00:00:00Z') / DAY_MS;

// Eingabe: { date: 'JJJJ-MM-TT', weight_kg, body_fat_pct?, note? }. Alle Felder werden geprüft; bei Fehlern
// gibt es wie in den übrigen API-Modulen HttpError(400) mit Feldern.
export function validateWeightEntry(input, { today = null } = {}) {
  const b = input ?? {};
  const errors = [];
  const add = (field, message) => errors.push({ field, message });
  const datum = own(b, 'date');
  const gewicht = own(b, 'weight_kg');
  const koerperfett = own(b, 'body_fat_pct');
  const notiz = own(b, 'note');
  if (!dateOk(datum)) add('date', 'Datum im Format JJJJ-MM-TT erwartet');
  else {
    if (today != null && !dateOk(today)) throw new Error('today muss ein gültiges Datum sein');
    if (today != null && datum > today) add('date', 'Datum liegt in der Zukunft');
  }
  if (!isNum(gewicht) || gewicht < WEIGHT_MIN_KG || gewicht > WEIGHT_MAX_KG) {
    add('weight_kg', `Zahl zwischen ${WEIGHT_MIN_KG} und ${WEIGHT_MAX_KG} erwartet`);
  }
  if (koerperfett != null && (!isNum(koerperfett) || koerperfett < BODY_FAT_MIN || koerperfett > BODY_FAT_MAX)) {
    add('body_fat_pct', `Zahl zwischen ${BODY_FAT_MIN} und ${BODY_FAT_MAX} oder leer erwartet`);
  }
  if (notiz != null && typeof notiz !== 'string') add('note', 'Text oder leer erwartet');
  else if (typeof notiz === 'string' && notiz.trim().length > WEIGHT_NOTE_MAX) add('note', `höchstens ${WEIGHT_NOTE_MAX} Zeichen`);
  if (errors.length) throw new HttpError(400, 'Ungültiger Gewichtseintrag', errors);
  return {
    date: datum,
    weight_kg: round1(gewicht),
    body_fat_pct: koerperfett == null ? null : round1(koerperfett),
    note: typeof notiz === 'string' ? (notiz.trim() || null) : null,
  };
}

// Sortiert, normalisiert und lehnt doppelte Daten ab. Ein Update geht bewusst über upsertWeightEntry.
export function normalizeWeightEntries(entries) {
  const list = (entries ?? []).map((e) => validateWeightEntry(e)).sort((a, b) => a.date.localeCompare(b.date));
  for (let i = 1; i < list.length; i++) {
    if (list[i].date === list[i - 1].date) {
      throw new HttpError(400, 'Doppeltes Gewichtsdatum', [{ field: 'date', message: `Datum ${list[i].date} kommt mehrfach vor` }]);
    }
  }
  return list;
}

// Optionalen Eintrag anlegen oder für dasselbe Datum ersetzen; die Eingabeliste bleibt unverändert.
export function upsertWeightEntry(entries, input, opts = {}) {
  const neu = validateWeightEntry(input, opts);
  const liste = normalizeWeightEntries(entries).filter((e) => e.date !== neu.date);
  liste.push(neu);
  liste.sort((a, b) => a.date.localeCompare(b.date));
  return liste;
}

export function removeWeightEntry(entries, date) {
  if (!dateOk(date)) throw new HttpError(400, 'Ungültiger Gewichtseintrag', [{ field: 'date', message: 'Datum im Format JJJJ-MM-TT erwartet' }]);
  return normalizeWeightEntries(entries).filter((e) => e.date !== date);
}

function windowSize(value) {
  if (!Number.isInteger(value) || value < 1 || value > 31) throw new Error('windowDays muss eine ganze Zahl von 1 bis 31 sein');
  return value;
}

// Gleitender Mittelwert je Eintrag über die letzten windowDays Kalendertage, einschließlich des Eintragstags.
// Fehlende Tage werden nicht mit 0 aufgefüllt; samples nennt die tatsächlich eingeflossenen Einträge.
export function smoothWeights(entries, { windowDays = WEIGHT_TREND_DAYS } = {}) {
  const tage = windowSize(windowDays);
  const list = normalizeWeightEntries(entries);
  return list.map((e, i) => {
    const ende = dayNumber(e.date);
    let summe = 0, anzahl = 0;
    for (let j = i; j >= 0; j--) {
      const abstand = ende - dayNumber(list[j].date);
      if (abstand >= tage) break;
      summe += list[j].weight_kg;
      anzahl += 1;
    }
    return { ...e, trend_kg: anzahl ? round2(summe / anzahl) : null, samples: anzahl };
  });
}

// Trendänderung zum letzten Eintrag, der höchstens `days` Kalendertage vor dem neuesten liegt.
// null, wenn es dafür noch keinen früheren Eintrag gibt.
export function trendChange(points, days = WEIGHT_TREND_DAYS) {
  const tage = windowSize(days);
  if (!Array.isArray(points) || !points.length) return null;
  const letzte = points[points.length - 1];
  const ziel = dayNumber(letzte.date) - tage;
  let frueher = null;
  for (const p of points) if (dayNumber(p.date) <= ziel) frueher = p;
  if (!frueher) return null;
  return round2(letzte.trend_kg - frueher.trend_kg);
}

export function weightSummary(entries, { windowDays = WEIGHT_TREND_DAYS } = {}) {
  const points = smoothWeights(entries, { windowDays });
  if (!points.length) {
    return { entries: 0, latest: null, average_7d: null, trend_kg: null, change_7d_kg: null, first_date: null, last_date: null, points: [] };
  }
  const letzte = points[points.length - 1];
  return {
    entries: points.length,
    latest: { date: letzte.date, weight_kg: letzte.weight_kg },
    average_7d: letzte.trend_kg,
    trend_kg: letzte.trend_kg,
    change_7d_kg: trendChange(points, windowDays),
    first_date: points[0].date,
    last_date: letzte.date,
    points,
  };
}
