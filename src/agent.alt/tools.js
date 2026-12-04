// Werkzeuge des Kostbar-Agenten. Das Modell ruft sie auf, ausgeführt wird hier im Server.
import { rezepteSuchen, produkteSuchen, webSuchen, webBereit } from '../chat-suche.js';
import { vorratAusChat } from '../vorrat.js';
import { karteAus, karteErgaenzen } from './karten.js';

const ROLLEN = ['fruehstueck', 'mittag', 'abend', 'snack'];

const wert = (art = 'string', extra = {}) => ({ type: art, ...extra });

export const TOOLS = [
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
    name: 'web_suchen',
    description: 'Sucht im Internet über den eigenen Suchdienst. Nutze das für alles, was nicht im Rezept- oder Produktkatalog steht.',
    parameters: { type: 'object', properties: { frage: wert('string') }, required: ['frage'] },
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
    description: 'Legt eine Karte für ein vorgeschlagenes Gericht an. Ohne diesen Aufruf kann der Nutzer es nicht eintragen.',
    parameters: { type: 'object', properties: {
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
      warum: wert('string'),
    }, required: ['art', 'titel', 'kcal', 'carbs', 'protein', 'fat'] },
  } },
  { type: 'function', function: {
    name: 'merken',
    description: 'Merkt sich eine dauerhafte Vorliebe, Abneigung, Gewohnheit oder ein Gerät.',
    parameters: { type: 'object', properties: {
      text: wert('string'), art: wert('string', { enum: ['vorliebe', 'abneigung', 'gewohnheit', 'gerät', 'notiz'] }),
    }, required: ['text', 'art'] },
  } },
];

export function werkzeuge(db, { profil, ctx, fetchImpl, karten, gemerkt, vorratLog, erlaubt = null }) {
  let erlaubteIds = null;
  const rezeptIds = () => {
    if (!erlaubteIds) erlaubteIds = new Set(db.prepare('SELECT id FROM recipes WHERE kcal IS NOT NULL').all().map((r) => Number(r.id)));
    return erlaubteIds;
  };
  return async function ausfuehren(name, args) {
    if (erlaubt && !erlaubt.has(name)) return { fehler: `Werkzeug ${name} ist für dieses Konto nicht freigegeben.` };
    const a = typeof args === 'string' ? JSON.parse(args) : (args ?? {});
    if (name === 'rezepte_suchen') return rezepteSuchen(db, a.begriff, profil);
    if (name === 'produkte_suchen') return produkteSuchen(db, a.begriff);
    if (name === 'web_suchen') {
      if (!webBereit()) return { fehler: 'Internetsuche ist nicht eingerichtet.' };
      return webSuchen(a.frage ?? a.begriff ?? '', fetchImpl);
    }
    if (name === 'vorrat_aendern') {
      const log = vorratAusChat(a.aktionen, null, ctx.pfade);
      vorratLog.vorrat.push(...log.vorrat);
      return { geaendert: log.vorrat };
    }
    if (name === 'einkauf_aendern') {
      const log = vorratAusChat(null, a.aktionen, ctx.pfade);
      vorratLog.einkauf.push(...log.einkauf);
      return { geaendert: log.einkauf };
    }
    if (name === 'gericht_vorschlagen') {
      const karte = karteAus(a, db, rezeptIds());
      if (!karte) return { fehler: 'Karte unvollständig: Nährwerte und bei eigenen Gerichten mindestens eine Zutat sind Pflicht.' };
      karten.push(karteErgaenzen(db, karte));
      return { ok: true, karte: karte.titel };
    }
    if (name === 'merken') {
      gemerkt.push({ text: a.text, art: a.art ?? 'notiz' });
      return { ok: true };
    }
    return { fehler: `Unbekanntes Werkzeug: ${name}` };
  };
}

export { TOOLS as tools };
