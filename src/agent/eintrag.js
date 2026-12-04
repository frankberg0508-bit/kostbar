// Direkteintragen: Vorschläge der KI werden zu echten Tagebucheinträgen — aber nur,
// wenn der Kontoschalter an ist. Die Prüfung liegt bewusst hier und nicht im Modell:
// Ein Vorschlag darf nie stillschweigend einen bestehenden Tageswert überschreiben.
import { addEntry, updateEntry, deleteEntry } from '../nutrition-diary.js';
import { addReading, updateReading, getGlucoseSettings, deleteReading } from '../tagebuch.js';
import { getWeight, putWeight, deleteWeight } from '../progress-store.js';
import { ensureNotizen, getNotiz, putNotiz } from '../notizen.js';
import { toMmol } from '../glucose.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ROLLEN = ['fruehstueck', 'mittag', 'abend', 'snack'];
const ZUBEREITUNGEN = ['unbekannt', 'roh', 'gekocht', 'verzehrfertig'];
const ROLLEN_TEXT = { fruehstueck: 'Frühstück', mittag: 'Mittagessen', abend: 'Abendessen', snack: 'Snack' };
const ZIELE = ['mahlzeit', 'gewicht', 'blutzucker', 'notiz'];
const ANLAESSE = ['nuechtern', 'vor_mahlzeit', 'nach_fruehstueck', 'nach_mittag', 'nach_abend', 'nach_snack', 'sonst'];
const ANLASS_TEXT = {
  nuechtern: 'nüchtern', vor_mahlzeit: 'vor einer Mahlzeit', nach_fruehstueck: 'nach dem Frühstück',
  nach_mittag: 'nach dem Mittagessen', nach_abend: 'nach dem Abendessen', nach_snack: 'nach der Zwischenmahlzeit', sonst: 'sonst',
};

export const DIRECT_SETTING = 'foto-direkt';

const zahl = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
const text = (v, max = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
// Notizen behalten ihre Zeilenumbrüche (Markdown-Listen), nur Rand-Leerraum fällt weg.
const langtext = (v, max = 2000) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
const pad = (x) => String(x).padStart(2, '0');
const hhmm = (ctx) => {
  const d = ctx?.now instanceof Date ? ctx.now : new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const anzeigeZahl = (v) => (Number.isFinite(Number(v)) ? String(Math.round(Number(v) * 10) / 10).replace('.', ',') : '—');
const kuerzen = (v, max = 80) => {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};
const zeit = (ctx) => hhmm(ctx);

export function normalisiereEinheit(einheit) {
  const e = String(einheit ?? '').trim().toLowerCase();
  if (!e) return 'portion';
  if (/^(portion|portionen|port\.?|p\.?)$/.test(e)) return 'portion';
  if (/^(st(ü|ue)?ck|stk\.?|stck\.?|st\.?|piece|pieces|pc\.?)$/.test(e)) return 'stk';
  if (/^(g|gr|gramm|grams)$/.test(e)) return 'g';
  if (/^(ml|milliliter|millilitre|milliliters)$/.test(e)) return 'ml';
  return 'portion';
}

// Zutaten kommen je nach Werkzeug als {name, menge, einheit} oder {name, amount, unit}.
// Intern gilt die Datenmodell-Form {name, amount, unit}.
export function normalisiereZutaten(zutaten) {
  return (Array.isArray(zutaten) ? zutaten : [])
    .map((z) => {
      const menge = z?.amount ?? z?.menge;
      const einheit = z?.unit ?? z?.einheit;
      return {
        name: text(z?.name, 120),
        amount: menge == null || menge === '' ? null : zahl(menge),
        unit: einheit == null || einheit === '' ? null : text(einheit, 20),
      };
    })
    .filter((z) => z.name)
    .slice(0, 30);
}

const normalisiereZubereitung = (v) => (ZUBEREITUNGEN.includes(v) ? v : null);

// Zubereitungsschritte sind eine Liste von Zeichenketten am Eintrag — getrennt
// von der Zubereitungsart (unbekannt, roh, gekocht, verzehrfertig).
export function normalisiereSchritte(schritte) {
  return (Array.isArray(schritte) ? schritte : [])
    .map((s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 700))
    .filter(Boolean)
    .slice(0, 30);
}

// Ein Vorschlag des Modells wird zur internen Karte. Diese Karte kann direkt
// ausgeführt werden (Schalter an) oder als antippbare Karte im Chat bleiben.
export function karteAusEintrag(args, { db = null, ctx = {}, datum = null } = {}) {
  const a = args && typeof args === 'object' ? args : {};
  const aktion = a.aktion === 'aendern' ? 'aendern' : (a.aktion === 'loeschen' ? 'loeschen' : 'neu');
  const tag = DATE.test(String(a.datum ?? '')) ? String(a.datum)
    : (DATE.test(String(datum ?? '')) ? String(datum)
      : (DATE.test(String(ctx?.date ?? '')) ? String(ctx.date)
        : (DATE.test(String(ctx?.today ?? '')) ? String(ctx.today) : null)));
  const ziel = ZIELE.includes(a.ziel)
    ? a.ziel
    : (a.titel != null || a.kcal != null || a.rolle != null ? 'mahlzeit' : null);
  if (!ziel) return null;
  const erwartet = a.expected_entry && typeof a.expected_entry === 'object' && !Array.isArray(a.expected_entry) ? a.expected_entry : null;
  const karte = { ziel, aktion, ...(tag ? { datum: tag } : {}), ...(erwartet ? { expected_entry: erwartet } : {}) };

  if (ziel === 'mahlzeit') {
    const titel = text(a.titel, 200);
    if (!titel && aktion !== 'loeschen') return null;
    const rolle = ROLLEN.includes(a.rolle) ? a.rolle : null;
    const zutaten = normalisiereZutaten(a.zutaten);
    const zubereitung = normalisiereSchritte(a.zubereitung);
    const preparation = normalisiereZubereitung(a.preparation);
    return mitLoeschErwartung(db, ctx, {
      ...karte, titel, rolle,
      ...(zahl(a.menge) != null && zahl(a.menge) > 0 ? { menge: zahl(a.menge) } : {}),
      ...(a.einheit != null ? { einheit: normalisiereEinheit(a.einheit) } : {}),
      ...(zutaten.length ? { zutaten } : {}),
      ...(zubereitung.length ? { zubereitung } : {}),
      ...(preparation ? { preparation } : {}),
      kcal: zahl(a.kcal), carbs: zahl(a.carbs), protein: zahl(a.protein), fat: zahl(a.fat),
      prep_min: zahl(a.prep_min), portionen: zahl(a.portionen), schwierigkeit: a.schwierigkeit ?? null,
      warum: text(a.warum, 200) || null,
    }, tag);
  }

  if (ziel === 'gewicht') {
    const kg = zahl(a.gewicht_kg ?? a.wert);
    if (kg == null && aktion !== 'loeschen') return null;
    return mitLoeschErwartung(db, ctx, { ...karte, ...(kg != null ? { gewicht_kg: kg } : {}), notiz: a.notiz != null || a.note != null ? text(a.notiz ?? a.note, 500) : null }, tag);
  }

  if (ziel === 'blutzucker') {
    const wert = zahl(a.wert ?? a.blutzucker);
    if (wert == null && aktion !== 'loeschen') return null;
    const rohEinheit = String(a.einheit_blutzucker ?? a.einheit ?? '').trim().toLowerCase();
    const einheit = rohEinheit === 'mmol/l' || rohEinheit === 'mmol'
      ? 'mmol/l'
      : (rohEinheit === 'mg/dl' || rohEinheit === 'mgdl' ? 'mg/dl' : (db ? getGlucoseSettings(db, ctx?.userId ?? 1).unit : 'mg/dl'));
    const rohAnlass = a.anlass ?? a.occasion;
    const anlass = ANLAESSE.includes(rohAnlass) ? rohAnlass : null;
    const uhrzeit = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(a.zeit ?? '')) ? String(a.zeit) : null;
    return mitLoeschErwartung(db, ctx, { ...karte, ...(wert != null ? { wert } : {}), einheit_blutzucker: einheit, anlass, zeit: uhrzeit, notiz: a.notiz != null ? text(a.notiz, 300) : null }, tag);
  }

  const notizText = langtext(a.text ?? a.notiz, 2000);
  if (!notizText) return null;
  return { ...karte, text: notizText };
}

const quittung = (ok, status, satz, alt = null, neu = null) => ({ ok, status, quittung: satz, alt, neu });
const keinTreffer = (was, tag) => quittung(false, 'kein_treffer',
  `Für ${was} am ${tag} gibt es keinen passenden Eintrag. Nichts geändert, kein Ersatz angelegt.`);
const mehrdeutig = (was, tag, n) => quittung(false, 'mehrdeutig',
  `Für ${was} am ${tag} gibt es ${n} passende Einträge. Nichts geändert — bitte im Tagebuch selbst wählen.`);
const ungueltig = (fehler) => quittung(false, 'ungueltig', `Nicht eingetragen: ${fehler}`);

// Löschen braucht denselben eindeutigen Treffer wie Ändern. Die Karte bekommt beim
// Vorschlag die konkrete Zeile als expected_entry mit; vor dem Löschen wird geprüft,
// dass genau diese Zeile noch unverändert dasteht.
const LOESCH_FELDER = {
  mahlzeit: ['id', 'date', 'role'],
  gewicht: ['id', 'date', 'weight_kg'],
  blutzucker: ['id', 'measured_at', 'mg_dl'],
};

const erwartungAus = (ziel, e) => Object.fromEntries(
  (LOESCH_FELDER[ziel] ?? ['id']).filter((feld) => e[feld] !== undefined).map((feld) => [feld, e[feld]]),
);
const gleicherWert = (a, b) => (Number.isFinite(Number(a)) && Number.isFinite(Number(b))
  ? Number(a) === Number(b)
  : String(a ?? '') === String(b ?? ''));

function erwartungPasst(alt, erwartet, ziel) {
  if (!erwartet || typeof erwartet !== 'object' || Array.isArray(erwartet)) return true;
  return (LOESCH_FELDER[ziel] ?? ['id'])
    .every((feld) => !Object.hasOwn(erwartet, feld) || gleicherWert(alt[feld], erwartet[feld]));
}

function kandidatenFuer(db, ctx, karte, tag) {
  const userId = ctx?.userId ?? 1;
  if (karte.ziel === 'mahlzeit') {
    const rolle = karte.rolle ?? 'snack';
    return {
      liste: db.prepare(`SELECT * FROM nutrition_entries
        WHERE user_id=? AND date=? AND role=? AND status='eaten' ORDER BY id`).all(userId, tag, rolle),
    };
  }
  if (karte.ziel === 'gewicht') {
    return { liste: getWeight(db, { from: tag, end: tag }, { ...ctx, userId }).entries };
  }
  return {
    liste: db.prepare(`SELECT * FROM glucose_readings
      WHERE user_id=? AND substr(measured_at,1,10)=? ORDER BY measured_at, id`).all(userId, tag),
  };
}

function mitLoeschErwartung(db, ctx, karte, tag) {
  if (karte.aktion !== 'loeschen' || !db || !DATE.test(String(tag ?? ''))) return karte;
  if (karte.expected_entry && typeof karte.expected_entry === 'object' && !Array.isArray(karte.expected_entry)) return karte;
  if (karte.ziel === 'mahlzeit' && !ROLLEN.includes(karte.rolle)) return karte;
  try {
    const { liste } = kandidatenFuer(db, ctx, karte, tag);
    if (liste.length !== 1) return karte;
    const eintrag = liste[0];
    return {
      ...karte,
      ...(karte.ziel === 'mahlzeit' && !karte.titel ? { titel: eintrag.title } : {}),
      expected_entry: erwartungAus(karte.ziel, eintrag),
    };
  } catch {
    return karte;
  }
}

const EINHEIT_TEXT = { portion: 'Portion', stk: 'Stk', g: 'g', ml: 'ml' };
const eintragKurz = (e) => `„${e.title}“ (${anzeigeZahl(e.amount)} ${EINHEIT_TEXT[e.unit] ?? e.unit}${e.kcal != null ? `, ${Math.round(e.kcal)} kcal` : ''})`;
const gewichtKurz = (kg) => `${anzeigeZahl(kg)} kg`;
const zuckerKurz = (mg, unit) => (unit === 'mmol/l' ? `${anzeigeZahl(toMmol(mg))} mmol/l` : `${Math.round(mg)} mg/dl`);
const anlassZusatz = (alt, neu) => {
  if (neu == null || alt === neu) return '';
  return ` (Anlass: ${ANLASS_TEXT[alt] ?? alt ?? '—'} → ${ANLASS_TEXT[neu] ?? neu})`;
};
const notizZusatz = (alt, neu) => {
  const a = String(alt ?? '').trim();
  const n = String(neu ?? '').trim();
  if (a === n) return '';
  if (!a && !n) return '';
  return ` (Notiz: ${a ? `„${kuerzen(a)}“` : '—'} → ${n ? `„${kuerzen(n)}“` : '—'})`;
};

function mahlzeit(db, ctx, karte, tag) {
  const userId = ctx?.userId ?? 1;
  if ((karte.aktion === 'aendern' || karte.aktion === 'loeschen') && !ROLLEN.includes(karte.rolle)) {
    return ungueltig(`Für ${karte.aktion === 'loeschen' ? 'ein Löschen' : 'eine Änderung'} wird die Mahlzeitenrolle gebraucht.`);
  }
  const rolle = karte.rolle ?? 'snack';
  const einheit = normalisiereEinheit(karte.einheit);
  const { liste: kandidaten } = kandidatenFuer(db, ctx, { ...karte, ziel: 'mahlzeit', rolle }, tag);
  const rolleText = ROLLEN_TEXT[rolle] ?? 'Mahlzeit';

  if (karte.aktion === 'loeschen') {
    if (!kandidaten.length) return keinTreffer(rolleText, tag);
    if (kandidaten.length > 1) return mehrdeutig(rolleText, tag, kandidaten.length);
    const alt = kandidaten[0];
    if (!erwartungPasst(alt, karte.expected_entry, 'mahlzeit')) {
      return quittung(false, 'geaendert',
        `${rolleText} am ${tag} hat sich seit dem Vorschlag geändert. Nichts gelöscht — bitte im Tagebuch selbst prüfen.`,
        eintragKurz(alt), null);
    }
    deleteEntry(db, alt.id, { ...ctx, user_id: userId });
    return quittung(true, 'geloescht', `${rolleText} gelöscht: ${eintragKurz(alt)}`, eintragKurz(alt), null);
  }

  if (karte.aktion === 'aendern') {
    if (!kandidaten.length) return keinTreffer(rolleText, tag);
    if (kandidaten.length > 1) return mehrdeutig(rolleText, tag, kandidaten.length);
    const alt = kandidaten[0];
    const patch = {};
    if (karte.titel != null) patch.title = karte.titel;
    if (karte.menge != null) patch.amount = karte.menge;
    if (karte.einheit != null) patch.unit = einheit;
    // Eine fehlende oder leere Zutatenliste lässt den bestehenden Stand stehen.
    const zutaten = normalisiereZutaten(karte.zutaten);
    if (zutaten.length) patch.ingredients = zutaten;
    // Gleiches Prinzip für die Schritte: ohne mitgegebene Liste bleibt der Stand.
    const zubereitung = normalisiereSchritte(karte.zubereitung);
    if (zubereitung.length) patch.steps = zubereitung;
    if (karte.preparation != null) patch.preparation = karte.preparation;
    // Nährwerte eines Katalogeintrags sind unveränderlich; bei eigenen Einträgen
    // ergänzen fehlende Felder den bisherigen Stand, damit nichts auf 0 fällt.
    if (alt.source_type === 'manual'
      && [karte.kcal, karte.carbs, karte.protein, karte.fat].some((v) => v != null)) {
      patch.nutrition = {
        kcal: karte.kcal ?? alt.kcal, carbs: karte.carbs ?? alt.carbs,
        protein: karte.protein ?? alt.protein, fat: karte.fat ?? alt.fat,
      };
    }
    if (!Object.keys(patch).length) return quittung(false, 'unveraendert',
      `${rolleText} am ${tag} ist bereits „${alt.title}“ — nichts geändert.`, eintragKurz(alt), eintragKurz(alt));
    const neu = updateEntry(db, alt.id, patch, { ...ctx, user_id: userId });
    return quittung(true, 'geaendert',
      `${rolleText} geändert: ${eintragKurz(alt)} → ${eintragKurz(neu)}`, eintragKurz(alt), eintragKurz(neu));
  }

  const zutaten = normalisiereZutaten(karte.zutaten);
  const zubereitung = normalisiereSchritte(karte.zubereitung);
  const neu = addEntry(db, {
    user_id: userId, date: tag, role: rolle, source_type: 'manual', title: karte.titel,
    amount: karte.menge ?? 1, unit: einheit,
    nutrition: {
      kcal: karte.kcal ?? 0, carbs: karte.carbs ?? 0,
      protein: karte.protein ?? 0, fat: karte.fat ?? 0,
    },
    prep_min: karte.prep_min ?? null, portionen: karte.portionen ?? null,
    schwierigkeit: karte.schwierigkeit ?? null, ki: true,
    ...(zutaten.length ? { ingredients: zutaten } : {}),
    ...(zubereitung.length ? { steps: zubereitung } : {}),
    ...(karte.preparation != null ? { preparation: karte.preparation } : {}),
  }, ctx);
  return quittung(true, 'neu', `${rolleText} eingetragen: ${eintragKurz(neu)}`, null, eintragKurz(neu));
}

function gewicht(db, ctx, karte, tag) {
  const userId = ctx?.userId ?? 1;
  const vorhanden = getWeight(db, { from: tag, end: tag }, { ...ctx, userId }).entries;
  const alt = vorhanden[0] ?? null;
  if (karte.aktion === 'loeschen') {
    if (!vorhanden.length) return keinTreffer('Gewicht', tag);
    if (vorhanden.length > 1) return mehrdeutig('Gewicht', tag, vorhanden.length);
    if (!erwartungPasst(alt, karte.expected_entry, 'gewicht')) {
      return quittung(false, 'geaendert',
        `Gewicht am ${tag} hat sich seit dem Vorschlag geändert. Nichts gelöscht — bitte im Tagebuch selbst prüfen.`,
        gewichtKurz(alt.weight_kg), null);
    }
    deleteWeight(db, tag, { ...ctx, userId });
    return quittung(true, 'geloescht',
      `Gewicht gelöscht: ${gewichtKurz(alt.weight_kg)}${alt.note ? ` (Notiz: „${kuerzen(alt.note)}“)` : ''}`,
      gewichtKurz(alt.weight_kg), null);
  }
  if (karte.aktion === 'neu' && alt) {
    return quittung(false, 'neu_ueberschreibt',
      `Für den ${tag} gibt es schon ein Gewicht (${gewichtKurz(alt.weight_kg)}). Nichts überschrieben — nutze aktion "aendern".`,
      gewichtKurz(alt.weight_kg), null);
  }
  if (karte.aktion === 'aendern' && !alt) return keinTreffer('Gewicht', tag);
  if (karte.aktion === 'aendern' && vorhanden.length > 1) return mehrdeutig('Gewicht', tag, vorhanden.length);
  const neu = putWeight(db, {
    date: tag, weight_kg: karte.gewicht_kg,
    note: karte.notiz != null ? karte.notiz : (alt?.note ?? null),
    ...(karte.aktion === 'aendern' && alt ? { expected_entry: alt } : {}),
  }, { ...ctx, userId });
  const neuerWert = neu.entries.find((e) => e.date === tag)?.weight_kg ?? karte.gewicht_kg;
  const notizNeu = neu.entries.find((e) => e.date === tag)?.note ?? null;
  return karte.aktion === 'aendern'
    ? quittung(true, 'geaendert', `Gewicht geändert: ${gewichtKurz(alt.weight_kg)} → ${gewichtKurz(neuerWert)}${notizZusatz(alt.note, notizNeu)}`,
      gewichtKurz(alt.weight_kg), gewichtKurz(neuerWert))
    : quittung(true, 'neu', `Gewicht für den ${tag} eingetragen: ${gewichtKurz(neuerWert)}${notizZusatz('', notizNeu)}`, null, gewichtKurz(neuerWert));
}

function blutzucker(db, ctx, karte, tag) {
  const userId = ctx?.userId ?? 1;
  const einheit = karte.einheit_blutzucker === 'mmol/l' ? 'mmol/l' : 'mg/dl';
  const { liste: vorhanden } = kandidatenFuer(db, ctx, { ...karte, ziel: 'blutzucker' }, tag);
  if (karte.aktion === 'loeschen') {
    if (!vorhanden.length) return keinTreffer('Blutzucker', tag);
    if (vorhanden.length > 1) return mehrdeutig('Blutzucker', tag, vorhanden.length);
    const alt = vorhanden[0];
    if (!erwartungPasst(alt, karte.expected_entry, 'blutzucker')) {
      return quittung(false, 'geaendert',
        `Blutzucker am ${tag} hat sich seit dem Vorschlag geändert. Nichts gelöscht — bitte im Tagebuch selbst prüfen.`,
        zuckerKurz(alt.mg_dl, einheit), null);
    }
    deleteReading(db, alt.id, { ...ctx, userId });
    const anlass = alt.occasion ? ` (Anlass: ${ANLASS_TEXT[alt.occasion] ?? alt.occasion})` : '';
    const notiz = alt.note ? ` (Notiz: „${kuerzen(alt.note)}“)` : '';
    return quittung(true, 'geloescht', `Blutzucker gelöscht: ${zuckerKurz(alt.mg_dl, einheit)}${anlass}${notiz}`,
      zuckerKurz(alt.mg_dl, einheit), null);
  }
  if (karte.aktion === 'aendern') {
    if (!vorhanden.length) return keinTreffer('Blutzucker', tag);
    if (vorhanden.length > 1) return mehrdeutig('Blutzucker', tag, vorhanden.length);
    const alt = vorhanden[0];
    const neu = updateReading(db, alt.id, {
      value: karte.wert, unit: einheit,
      ...(karte.anlass != null ? { occasion: karte.anlass } : {}),
      ...(karte.notiz != null ? { note: karte.notiz } : {}),
    }, { ...ctx, userId });
    return quittung(true, 'geaendert',
      `Blutzucker geändert: ${zuckerKurz(alt.mg_dl, einheit)} → ${zuckerKurz(neu.reading.mg_dl, einheit)}${anlassZusatz(alt.occasion, neu.reading.occasion)}${notizZusatz(alt.note, neu.reading.note)}`,
      zuckerKurz(alt.mg_dl, einheit), zuckerKurz(neu.reading.mg_dl, einheit));
  }
  const messzeit = karte.zeit ?? zeit(ctx);
  const anlassWert = karte.anlass ?? 'sonst';
  const neu = addReading(db, {
    value: karte.wert, unit: einheit, occasion: anlassWert,
    measured_at: `${tag}T${messzeit}`,
    ...(karte.notiz != null ? { note: karte.notiz } : {}),
  }, { ...ctx, userId });
  const anlass = ANLASS_TEXT[anlassWert] ?? '';
  return quittung(true, 'neu',
    `Blutzucker eingetragen: ${zuckerKurz(neu.reading.mg_dl, einheit)}${anlass && anlass !== 'sonst' ? ` (${anlass})` : ''}${notizZusatz('', neu.reading.note)}`,
    null, zuckerKurz(neu.reading.mg_dl, einheit));
}

function notiz(db, ctx, karte, tag) {
  if (karte.aktion === 'loeschen') {
    return ungueltig('Löschen ist für Mahlzeit, Gewicht und Blutzucker vorgesehen. Die Notiz löschst du mit notiz_schreiben, modus "loeschen".');
  }
  ensureNotizen(db);
  const alt = String(getNotiz(db, tag).text ?? '');
  if (karte.aktion === 'neu' && alt) {
    return quittung(false, 'neu_ueberschreibt',
      `Für den ${tag} gibt es schon eine Notiz („${kuerzen(alt)}“). Nichts überschrieben — nutze aktion "aendern".`,
      kuerzen(alt), null);
  }
  if (karte.aktion === 'aendern' && !alt) return keinTreffer('Notiz', tag);
  const gespeichert = putNotiz(db, { date: tag, text: karte.text });
  const neu = String(gespeichert.text ?? '');
  return karte.aktion === 'aendern'
    ? quittung(true, 'geaendert', `Notiz geändert: „${kuerzen(alt)}“ → „${kuerzen(neu)}“`, kuerzen(alt), kuerzen(neu))
    : quittung(true, 'neu', `Notiz für den ${tag} eingetragen: „${kuerzen(neu)}“`, null, kuerzen(neu));
}

// Führt genau eine Karte aus. Ist der Treffer nicht eindeutig, wird nichts geschrieben.
export function eintragAusfuehren(db, ctx, karte) {
  const k = karte && typeof karte === 'object' ? karte : {};
  const tag = DATE.test(String(k.datum ?? '')) ? String(k.datum)
    : (DATE.test(String(ctx?.date ?? '')) ? String(ctx.date)
      : (DATE.test(String(ctx?.today ?? '')) ? String(ctx.today) : new Date().toISOString().slice(0, 10)));
  try {
    if (k.ziel === 'gewicht') return gewicht(db, ctx, k, tag);
    if (k.ziel === 'blutzucker') return blutzucker(db, ctx, k, tag);
    if (k.ziel === 'notiz') return notiz(db, ctx, k, tag);
    return mahlzeit(db, ctx, k, tag);
  } catch (error) {
    return ungueltig(String(error?.message ?? error));
  }
}

// Nach der Antwort: alle Karten prüfen und, wenn der Schalter an ist, ausführen.
// Karten ohne eindeutigen Treffer bleiben antippbar; alles andere wird quittiert.
export function direktAusfuehren(db, ctx, karten, datum = null) {
  const behalten = [];
  const ergebnisse = [];
  for (const karte of Array.isArray(karten) ? karten : []) {
    const k = { ...karte, ziel: karte?.ziel ?? 'mahlzeit', ...(karte?.datum ? {} : datum ? { datum } : {}) };
    const ergebnis = eintragAusfuehren(db, ctx, k);
    ergebnisse.push(ergebnis);
    if (!ergebnis.ok && (ergebnis.status === 'kein_treffer' || ergebnis.status === 'mehrdeutig') && k.ziel === 'mahlzeit') {
      behalten.push(karte);
    }
  }
  return { karten: behalten, ergebnisse };
}

export function quittungsBlock(ergebnisse) {
  // Erfolgreiche Einträge stehen schon im Fließtext der KI. Hier erscheinen
  // nur die Fälle, die der Nutzer wirklich wissen muss (Fehler, Mehrdeutigkeit).
  const zeilen = (Array.isArray(ergebnisse) ? ergebnisse : [])
    .filter((e) => e && e.ok === false)
    .map((e) => String(e?.quittung ?? '').trim())
    .filter(Boolean);
  // Die KI sagt im Fließtext schon, was passiert ist. Hier bleibt nur die
  // verlässliche Quittung, ohne zusätzliche Überschrift und ohne Doppelpunkt.
  return zeilen.length ? zeilen.map((z) => `- ${z}`).join('\n') : '';
}
