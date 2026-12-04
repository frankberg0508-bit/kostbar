// Werkzeuge des Kostbar-Agenten. Das Modell ruft sie auf, ausgeführt wird hier im Server.
import { rezepteSuchen, produkteSuchen, webSuchen, webBereit } from '../chat-suche.js';
import { vorratAusChat, vorratText } from '../vorrat.js';
import { werteLesen } from '../werte.js';
import { getNotiz, putNotiz } from '../notizen.js';
import { matchesAllergy } from '../taste.js';
import { karteAus, karteErgaenzen } from './karten.js';
import { karteAusEintrag } from './eintrag.js';

const ROLLEN = ['fruehstueck', 'mittag', 'abend', 'snack'];

const wert = (art = 'string', extra = {}) => ({ type: art, ...extra });

export const TOOLS = [
  { type: 'function', function: {
    name: 'profil_lesen',
    description: 'Liest das vollständige Profil (Körperdaten, Ziel, Aktivität, Vorlieben, Abneigungen). Nur aufrufen, wenn du diese Angaben für eine Berechnung oder einen Vorschlag brauchst.',
    parameters: { type: 'object', properties: {} },
  } },
  { type: 'function', function: {
    name: 'rezepte_suchen',
    description: 'Sucht Gerichte in der Rezeptsammlung. Immer zuerst nutzen, bevor du ein Rezept empfiehlst.',
    parameters: { type: 'object', properties: { begriff: wert('string', { description: 'Suchwort, z. B. Linsen, Auflauf, Salat' }) }, required: ['begriff'] },
  } },
  { type: 'function', function: {
    name: 'produkte_suchen',
    description: 'Sucht verpackte Lebensmittel im Produktkatalog (Barcode-Daten).',
    parameters: { type: 'object', properties: { begriff: wert('string') }, required: ['begriff'] },
  } },
  { type: 'function', function: {
    name: 'werte_lesen',
    description: 'Liest die Werte-Listen des Kontos (Gewicht, Wasser, Blutzucker, Spritzen, Schritte, Notizen, Tagebuch, Extras und weitere Kategorien). Ohne bereich werden die verfügbaren Kategorien zurückgegeben. von/bis sind inklusive Kalendertage; für einen einzelnen Tag beide gleich setzen.',
    parameters: { type: 'object', properties: {
      bereich: wert('string', { description: 'Kategorie, z. B. gewicht. Ohne Angabe werden die Kategorien gelistet.' }),
      von: wert('string', { description: 'Starttag JJJJ-MM-TT (inklusive)' }),
      bis: wert('string', { description: 'Endtag JJJJ-MM-TT (inklusive)' }),
      limit: wert('integer', { minimum: 1, maximum: 50 }),
    } },
  } },
  { type: 'function', function: {
    name: 'web_suchen',
    description: 'Sucht im Internet über den eigenen Suchdienst. Nutze das für alles, was nicht im Rezept- oder Produktkatalog steht.',
    parameters: { type: 'object', properties: { frage: wert('string') }, required: ['frage'] },
  } },
  { type: 'function', function: {
    name: 'vorrat_lesen',
    description: 'Liest Vorratskammer und manuelle Einkaufsliste.',
    parameters: { type: 'object', properties: {} },
  } },
  { type: 'function', function: {
    name: 'vorrat_aendern',
    description: 'Ändert die Vorratskammer. Aktionen: add, set, del, verbrauch.',
    parameters: { type: 'object', properties: {
      aktionen: wert('array', { items: { type: 'object', properties: {
        aktion: wert('string', { enum: ['add', 'set', 'del', 'verbrauch'] }),
        name: wert('string'), menge: wert('number'), einheit: wert('string'),
      }, required: ['aktion', 'name'] } }),
    }, required: ['aktionen'] },
  } },
  { type: 'function', function: {
    name: 'einkauf_aendern',
    description: 'Ändert die Einkaufsliste. Aktionen: add, set, del.',
    parameters: { type: 'object', properties: {
      aktionen: wert('array', { items: { type: 'object', properties: {
        aktion: wert('string', { enum: ['add', 'set', 'del'] }),
        name: wert('string'), menge: wert('number'), einheit: wert('string'),
      }, required: ['aktion', 'name'] } }),
    }, required: ['aktionen'] },
  } },
  { type: 'function', function: {
    name: 'gericht_vorschlagen',
    description: 'Legt eine Karte für ein vorgeschlagenes Gericht an. Ohne diesen Aufruf kann der Nutzer es nicht eintragen. Mit aktion "aendern" wird bei eingeschaltetem Direkteintragen der eine vorhandene Eintrag dieser Mahlzeit ersetzt.',
    parameters: { type: 'object', properties: {
      aktion: wert('string', { enum: ['neu', 'aendern'], description: 'neu (Standard) legt einen Eintrag an, aendern ersetzt den eindeutigen vorhandenen Eintrag dieser Mahlzeit.' }),
      art: wert('string', { enum: ['rezept', 'eigen'] }),
      rezept_id: wert('number'),
      titel: wert('string'),
      rolle: wert('string', { enum: ROLLEN }),
      kcal: wert('number'), carbs: wert('number'), protein: wert('number'), fat: wert('number'),
      menge: wert('number'), einheit: wert('string'),
      prep_min: wert('number'), portionen: wert('number'),
      schwierigkeit: wert('string', { enum: ['einfach', 'mittel', 'anspruchsvoll'] }),
      zutaten: wert('array', { items: { type: 'object', properties: { name: wert('string'), menge: wert('number'), einheit: wert('string') } } }),
      zubereitung: wert('array', { items: wert('string') }),
      preparation: wert('string', { enum: ['unbekannt', 'roh', 'gekocht', 'verzehrfertig'], description: 'Zubereitungsart des Gerichts. Ohne Angabe bleibt der bestehende Wert.' }),
      warum: wert('string'),
    }, required: ['art', 'titel', 'kcal', 'carbs', 'protein', 'fat'] },
  } },
  { type: 'function', function: {
    name: 'eintrag_vorschlagen',
    description: 'Trägt einen Wert ins Tagebuch ein, ändert oder löscht ihn — nur wenn Direkteintragen im Konto an ist. Der Server führt den Vorschlag nach deiner Antwort aus und quittiert alt und neu beziehungsweise den gelöschten Eintrag. Ändern und Löschen nur, wenn der gewählte Tag genau einen passenden Eintrag hat; sonst nichts schreiben und dem Nutzer sagen, dass es mehrdeutig ist.',
    parameters: { type: 'object', properties: {
      ziel: wert('string', { enum: ['mahlzeit', 'gewicht', 'blutzucker', 'notiz'] }),
      aktion: wert('string', { enum: ['neu', 'aendern', 'loeschen'], description: 'neu legt an, aendern ersetzt genau einen vorhandenen Eintrag, loeschen entfernt genau einen vorhandenen Eintrag. Bei loeschen genügen ziel, datum und bei Mahlzeiten die rolle.' }),
      expected_entry: wert('object', { description: 'Nur für loeschen: die konkret zu löschende Zeile. Der Server setzt sie beim Vorschlag selbst und prüft vor dem Löschen, dass sie noch unverändert existiert.' }),
      datum: wert('string', { description: 'Tag JJJJ-MM-TT. Ohne Angabe der im Chat gewählte Tag.' }),
      rolle: wert('string', { enum: ROLLEN }),
      titel: wert('string'),
      menge: wert('number'), einheit: wert('string', { description: 'Portion, Stück, g oder ml' }),
      kcal: wert('number'), carbs: wert('number'), protein: wert('number'), fat: wert('number'),
      zutaten: wert('array', { description: 'Zutaten des Vorschlags. Bei einer Änderung leer lassen, damit die vorhandene Liste bleibt.', items: { type: 'object', properties: { name: wert('string'), menge: wert('number'), einheit: wert('string') }, required: ['name'] } }),
      zubereitung: wert('array', { description: 'Arbeitsschritte des Gerichts als Liste von Zeichenketten. Bei einer Änderung leer lassen, damit die vorhandenen Schritte bleiben.', items: { type: 'string' } }),
      preparation: wert('string', { enum: ['unbekannt', 'roh', 'gekocht', 'verzehrfertig'], description: 'Zubereitungsart. Ohne Angabe bleibt der bestehende Wert.' }),
      gewicht_kg: wert('number'),
      wert: wert('number', { description: 'Blutzuckerwert in mg/dl oder mmol/l' }),
      einheit_blutzucker: wert('string', { enum: ['mg/dl', 'mmol/l'] }),
      anlass: wert('string', { enum: ['nuechtern', 'vor_mahlzeit', 'nach_fruehstueck', 'nach_mittag', 'nach_abend', 'nach_snack', 'sonst'] }),
      zeit: wert('string', { description: 'Uhrzeit HH:MM für den Blutzuckerwert' }),
      text: wert('string', { description: 'Notiztext' }),
      notiz: wert('string'),
    }, required: ['ziel', 'aktion'] },
  } },
  { type: 'function', function: {
    name: 'notiz_schreiben',
    description: 'Schreibt die Tagesnotiz eines Tages. Immer nur die Notiz dieses Kontos. modus "ersetzen" überschreibt den ganzen Text, "anhaengen" hängt eine Zeile an, "loeschen" leert die Notiz.',
    parameters: { type: 'object', properties: {
      text: wert('string', { description: 'Neuer Text, Markdown erlaubt (Überschrift, - Liste, **fett**, > Zitat).' }),
      datum: wert('string', { description: 'Tag JJJJ-MM-TT. Ohne Angabe der Tag, der im Chat gerade gewählt ist.' }),
      modus: wert('string', { enum: ['ersetzen', 'anhaengen', 'loeschen'] }),
    }, required: ['modus'] },
  } },
];

export function werkzeuge(db, { profil, ctx, fetchImpl, karten, gemerkt, vorratLog, notizLog, erlaubt = null, direkt = false }) {
  let erlaubteIds = null;
  const rezeptIds = () => {
    if (!erlaubteIds) erlaubteIds = new Set(db.prepare('SELECT id FROM recipes WHERE kcal IS NOT NULL').all().map((r) => Number(r.id)));
    return erlaubteIds;
  };
  return async function ausfuehren(name, args) {
    if (erlaubt && !erlaubt.has(name)) return { fehler: `Werkzeug ${name} ist für dieses Konto nicht freigegeben.` };
    const a = typeof args === 'string' ? JSON.parse(args) : (args ?? {});
    if (name === 'profil_lesen') return profil ?? {};
    if (name === 'rezepte_suchen') return rezepteSuchen(db, a.begriff, profil);
    if (name === 'produkte_suchen') return produkteSuchen(db, a.begriff, profil);
    if (name === 'werte_lesen') return werteLesen(db, a, ctx);
    if (name === 'web_suchen') {
      if (!webBereit()) return { fehler: 'Internetsuche ist nicht eingerichtet.' };
      return webSuchen(a.frage ?? a.begriff ?? '', fetchImpl);
    }
    if (name === 'vorrat_lesen') return vorratText(db, ctx.pfade);
    if (name === 'vorrat_aendern') {
      const log = vorratAusChat(db, a.aktionen, null, ctx.pfade);
      vorratLog.vorrat.push(...log.vorrat);
      return { geaendert: log.vorrat };
    }
    if (name === 'einkauf_aendern') {
      const log = vorratAusChat(db, null, a.aktionen, ctx.pfade);
      vorratLog.einkauf.push(...log.einkauf);
      return { geaendert: log.einkauf };
    }
    if (name === 'eintrag_vorschlagen') {
      if (!direkt) return { fehler: 'Direkteintragen ist aus. Schlage den Eintrag als Karte vor.' };
      const karte = karteAusEintrag(a, { db, ctx });
      if (!karte) return { fehler: 'Vorschlag unvollständig: ziel und die passenden Werte sind Pflicht.' };
      karten.push(karte);
      return { ok: true, vorgemerkt: karte.ziel, aktion: karte.aktion };
    }
    if (name === 'notiz_schreiben') {
      // Ein genanntes, aber kaputtes Datum darf nicht stillschweigend auf heute fallen.
      const rohTag = String(a.datum ?? a.tag ?? '').trim();
      const tag = rohTag || String(ctx?.date ?? ctx?.today ?? '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(tag)) return { fehler: 'Datum als JJJJ-MM-TT erwartet.' };
      const modus = a.modus === 'anhaengen' || a.modus === 'loeschen' ? a.modus : 'ersetzen';
      try {
        const alt = String(getNotiz(db, tag).text ?? '');
        const neuerText = modus === 'loeschen' ? ''
          : modus === 'anhaengen' ? [alt.trim(), String(a.text ?? '').trim()].filter(Boolean).join('\n')
            : String(a.text ?? '').trim();
        const gespeichert = putNotiz(db, { date: tag, text: neuerText });
        notizLog?.push({ datum: tag, modus });
        return { ok: true, datum: tag, text: gespeichert.text };
      } catch (error) {
        return { fehler: String(error?.message ?? error) };
      }
    }
    if (name === 'gericht_vorschlagen') {
      const karte = karteAus(a, db, rezeptIds());
      if (!karte) return { fehler: 'Karte unvollständig: Nährwerte und bei eigenen Gerichten mindestens eine Zutat sind Pflicht.' };
      const ergaenzt = karteErgaenzen(db, karte);
      if (matchesAllergy(ergaenzt, profil?.allergies ?? [])) {
        return { fehler: 'Dieses Gericht enthält ein hinterlegtes Allergen und wird nicht vorgeschlagen.' };
      }
      karten.push(ergaenzt);
      return { ok: true, karte: karte.titel };
    }
    return { fehler: `Unbekanntes Werkzeug: ${name}` };
  };
}

export { TOOLS as tools };
