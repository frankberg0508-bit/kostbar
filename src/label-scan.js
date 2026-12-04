// Etikett-Scan: liest Produktname und Nährwerte aus den Fotos. Der Modell-Endpunkt ist austauschbar
// (LABEL_SCAN_URL / LABEL_SCAN_TOKEN, ersatzweise PHOTO_ESTIMATION_URL / PHOTO_ESTIMATION_TOKEN).
// Ohne Endpunkt bleibt der Knopf sichtbar und meldet sauber, dass noch kein Dienst eingerichtet ist.
import { HttpError } from './recipes.js';

const DATA_URL = /^data:(image\/(?:jpeg|png|webp));base64,[A-Za-z0-9+/=]+$/;
const EINHEITEN = ['g', 'kg', 'ml', 'l', 'stk'];
const PFLICHT = ['kcal', 'carbs', 'protein', 'fat'];

// Liter und Kilo kommen trotz Anweisung gelegentlich durch — hier geradeziehen.
const MASSE = { l: 'l', liter: 'l', ml: 'ml', milliliter: 'ml',
  kg: 'kg', kilo: 'kg', gramm: 'g', g: 'g', stk: 'stk', stueck: 'stk', stück: 'stk' };
function packungAus(menge, einheit) {
  const m = zahl(menge);
  const treffer = MASSE[String(einheit ?? '').toLowerCase().trim()] ?? null;
  if (m == null) return { menge: null, einheit: treffer };
  return { menge: m, einheit: treffer };
}
const OPTIONAL = ['sugar', 'fiber', 'salt'];
const zahl = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

// Ollama (/api/chat) statt eigenem Dienst: dieselben Felder, nur anders verpackt.
const AUFTRAG = [
  'Du liest Produktverpackungen aus.',
  'Antworte ausschließlich mit einem einzigen JSON-Objekt — ohne Erklärung, ohne Codeblock, ohne weitere Schlüssel.',
  'Genau diese Schlüssel, alle immer vorhanden:',
  'name (Text), brand (Text), barcode (nur Ziffern der EAN/UPC), pack_amount (Zahl), pack_unit (g, ml oder stk),',
  'kcal (Zahl), carbs (Zahl), sugar (Zahl), protein (Zahl), fat (Zahl), fiber (Zahl), salt (Zahl).',
  'Alle Nährwerte je 100 g, so wie sie auf der Packung stehen.',
  'Liegt der Packung eine Beilage bei — ein Salz-, Zucker- oder Saucenpäckchen, ein Dressing, ein Extra —, dann gehören deren Werte NICHT zum Produkt. Nimm die Nährwerte des eigentlichen Lebensmittels.',
  'fussnoten: schreibe jede Fußnote und jeden Sternchentext der Nährwerttabelle wörtlich ab, so wie sie dasteht. Steht dort nichts, setze null.',
  'Gehört ein Wert laut Fußnote zur Beilage (etwa „Salz aus dem beiliegenden Päckchen"), dann setze dieses Feld auf null oder 0 — und schreibe die Fußnote trotzdem in fussnoten.',
  'pack_unit: l oder ml für Getränke, g oder kg für alles Feste, stk für Stückware.',
  'Nimm die Einheit, die auf der Packung steht: 1 l bleibt pack_amount 1 und pack_unit l — nicht in Milliliter umrechnen.',
  'Bei Flaschen, Dosen und allem Flüssigen ist die Einheit immer l oder ml, niemals g.',
  'Die Einheit erkennst du am Bild: Flasche, Dose, Getränk → l oder ml; fest verpackt → g oder kg; Stückware → stk.',
  'Die Füllmenge selbst NICHT schätzen. Steht sie nicht auf dem Etikett, bleibt pack_amount null — die Einheit setzt du trotzdem, wenn du sie am Bild erkennst.',
  'Was du nicht sicher lesen kannst, setze auf null — rate nicht und erfinde keine Schlüssel.',
  'Liegt keine Verpackung vor — loses Obst, Gemüse, Brot, Marktware —, dann schätze die typischen Nährwerte je 100 g aus deinem Allgemeinwissen und setze geschaetzt auf true.',
  'stueck: wie viele Stücke sind zu sehen (drei Kiwis → 3, eine Avocado → 1). stueck_g: geschätztes Gewicht eines Stücks in Gramm.',
  'ist_lebensmittel: true nur wenn mindestens ein Bild ein Lebensmittel zeigt — als Verpackung, Etikett, Nährwerttabelle oder als lose Ware.',
  'Bei allem anderen — Reiniger, Kosmetik, Landschaft, Möbel, Bildschirm, Dokument, Personen — setze false und alle übrigen Felder auf null.',
  'Das gilt ausdrücklich auch für Nacktheit, Hautaufnahmen oder alles andere Anstößige: false, keine Beschreibung, alle Werte null.',
].join(' ');

// Modelle packen JSON gern in ```json-Blöcke oder hängen Sätze an. Beides abfangen.
function jsonAus(text) {
  if (typeof text !== 'string') return null;
  const roh = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  try { return JSON.parse(roh); } catch { /* weiter unten am Ausschnitt */ }
  const anfang = roh.indexOf('{');
  const ende = roh.lastIndexOf('}');
  if (anfang >= 0 && ende > anfang) {
    try { return JSON.parse(roh.slice(anfang, ende + 1)); } catch { /* nichts Brauchbares */ }
  }
  return null;
}
const SCHEMA = {
  type: 'object',
  properties: {
    name: { type: ['string', 'null'] },
    brand: { type: ['string', 'null'] },
    barcode: { type: ['string', 'null'] },
    pack_amount: { type: ['number', 'null'] },
    pack_unit: { type: ['string', 'null'], enum: ['g', 'kg', 'ml', 'l', 'stk', null] },
    kcal: { type: ['number', 'null'] },
    carbs: { type: ['number', 'null'] },
    sugar: { type: ['number', 'null'] },
    protein: { type: ['number', 'null'] },
    fat: { type: ['number', 'null'] },
    fiber: { type: ['number', 'null'] },
    salt: { type: ['number', 'null'] },
    stueck: { type: ['number', 'null'] },
    stueck_g: { type: ['number', 'null'] },
    geschaetzt: { type: 'boolean' },
    fussnoten: { type: ['string', 'null'] },
    ist_lebensmittel: { type: 'boolean' },
  },
  required: ['name', 'brand', 'barcode', 'pack_amount', 'pack_unit', 'kcal', 'carbs', 'sugar', 'protein', 'fat', 'fiber', 'salt',
    'stueck', 'stueck_g', 'geschaetzt', 'fussnoten', 'ist_lebensmittel'],
};

// Ollama erwartet die Bilder als reines Base64, ohne data:-Vorspann.
const alsBild = (dataUrl) => String(dataUrl).replace(/^data:[^,]*,/, '');

async function scanOllama(provider, bilder, fetchImpl) {
  const antwort = await fetchImpl(provider.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(provider.token ? { authorization: 'Bearer ' + provider.token } : {}) },
    body: JSON.stringify({
      model: provider.model || 'glm-5.3-flash',
      stream: false,
      format: SCHEMA,
      messages: [
        { role: 'system', content: AUFTRAG },
        {
          role: 'user',
          content: `Bilder in dieser Reihenfolge: ${bilder
            .map(([art], i) => `${i + 1}. ${art === 'nutrition' ? 'Nährwerttabelle' : 'Verpackung'}`)
            .join(', ')}. Lies alle Angaben daraus.`,
          images: bilder.map(([, wert]) => alsBild(wert)),
        },
      ],
    }),
    signal: AbortSignal.timeout(60000),
  });
  if (!antwort.ok) throw new HttpError(502, 'Der KI-Dienst hat nicht geantwortet (' + antwort.status + ')');
  const daten = await antwort.json().catch(() => null);
  const roh = jsonAus(daten?.message?.content) ?? (daten?.message?.content && typeof daten.message.content === 'object' ? daten.message.content : null);
  if (!roh || typeof roh !== 'object') throw new HttpError(502, 'Die KI hat nichts Verwertbares zurückgegeben');
  // Sicherung: kein Lebensmittel im Bild → nichts übernehmen, nichts speichern.
  if (roh.ist_lebensmittel === false) {
    throw new HttpError(422, 'Auf dem Foto ist kein Lebensmittel zu erkennen. Bitte die Verpackung oder die Nährwerttabelle fotografieren.');
  }
  return ausAntwort(roh);
}

const istOllama = (url) => /\/api\/chat\/?$/.test(String(url).replace(/\?.*$/, ''));

export function labelScanFromEnv(env = process.env) {
  const url = env.LABEL_SCAN_URL || env.PHOTO_ESTIMATION_URL || '';
  if (!url) return null;
  return {
    url,
    token: env.LABEL_SCAN_TOKEN || env.PHOTO_ESTIMATION_TOKEN || null,
    model: env.LABEL_SCAN_MODEL || null,
  };
}

function pruefeFotos(bilder) {
  if (!bilder.length) throw new HttpError(400, 'Bitte zuerst ein Foto hinzufügen');
  for (const [art, wert] of bilder) {
    if (typeof wert !== 'string' || !DATA_URL.test(wert)) {
      throw new HttpError(400, 'Foto ist ungültig', [{ field: 'photos.' + art, message: 'Nur JPEG, PNG oder WebP als data-URL' }]);
    }
  }
}

// Nimmt { product: {...} } oder direkt das Objekt. Ein halb gelesenes Etikett ist kein Fehler:
// was fehlt, bleibt null und wird im Dialog „Noch ergänzen" von Hand eingetragen.
function ausAntwort(roh) {
  const p = roh && typeof roh === 'object' && roh.product && typeof roh.product === 'object' ? roh.product : roh;
  if (!p || typeof p !== 'object') throw new HttpError(502, 'Antwort des KI-Dienstes ist ungültig');
  const name = typeof p.name === 'string' ? p.name.trim().slice(0, 200) : '';
  const stueck = zahl(p.stueck);
  const stueckG = zahl(p.stueck_g);
  let packung = packungAus(p.pack_amount, p.pack_unit);
  // Lose Ware: keine Packungsangabe, aber Stückzahl und Gewicht je Stück → Gesamtgewicht.
  if (packung.menge == null && stueck && stueckG) {
    packung = { menge: Math.round(stueck * stueckG * 10) / 10, einheit: 'g' };
  }
  const produkt = {
    name,
    barcode: typeof p.barcode === 'string' && /^\d{6,14}$/.test(p.barcode.trim()) ? p.barcode.trim() : null,
    brand: typeof p.brand === 'string' ? p.brand.trim().slice(0, 100) : '',
    pack_amount: packung.menge,
    pack_unit: packung.einheit,
  };
  for (const feld of [...PFLICHT, ...OPTIONAL]) produkt[feld] = zahl(p[feld]);
  produkt.stueck = stueck;
  produkt.stueck_g = stueckG;
  produkt.geschaetzt = p.geschaetzt === true;
  // Fußnoten selbst auswerten: Was laut Etikett zur Beilage gehört, kommt nicht ins Produkt.
  const fuss = typeof p.fussnoten === 'string' ? p.fussnoten.toLowerCase() : '';
  if (fuss && /päckchen|packchen|beilage|beiliegend|extra|separat/.test(fuss)) {
    for (const [feld, wort] of [['salt', 'salz'], ['sugar', 'zucker'], ['fat', 'fett']]) {
      if (fuss.includes(wort)) produkt[feld] = null;
    }
  }
  return produkt;
}

// Was die KI nicht lesen konnte, damit der Dialog gezielt nachfragen kann.
// Marke ist Kür: die nervt nicht, die bleibt einfach leer. Füllmenge gehört dazu.
const WICHTIG = ['name', 'barcode', 'pack_amount', 'pack_unit', ...PFLICHT];
function fehlendeWerte(produkt) {
  return WICHTIG.filter((feld) => produkt[feld] == null || produkt[feld] === '');
}

export async function scanLabel(body, { provider, fetchImpl = fetch } = {}) {
  const fotos = body && typeof body === 'object' && body.photos && typeof body.photos === 'object' ? body.photos : {};
  const bilder = ['nutrition', 'front'].filter((art) => fotos[art] != null).map((art) => [art, fotos[art]]);
  pruefeFotos(bilder);
  if (!provider) {
    throw new HttpError(503, 'Kein KI-Dienst eingerichtet — der Etikett-Scan braucht eine Modell-Adresse (LABEL_SCAN_URL, z. B. Ollama).');
  }
  if (istOllama(provider.url)) {
    const produkt = await scanOllama(provider, bilder, fetchImpl);
    return { product: produkt, missing: fehlendeWerte(produkt), geschaetzt: produkt.geschaetzt };
  }
  let antwort;
  try {
    antwort = await fetchImpl(provider.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(provider.token ? { authorization: 'Bearer ' + provider.token } : {}) },
      body: JSON.stringify({
        task: 'product-label',
        model: provider.model || undefined,
        schema: {
          name: 'string', brand: 'string', barcode: 'digits', pack_amount: 'number', pack_unit: 'g|ml|stk',
          kcal: 'number', carbs: 'number', sugar: 'number', protein: 'number', fat: 'number', fiber: 'number', salt: 'number',
        },
        photos: Object.fromEntries(bilder),
      }),
      signal: AbortSignal.timeout(45000),
    });
  } catch {
    throw new HttpError(502, 'Der KI-Dienst ist nicht erreichbar');
  }
  if (!antwort.ok) throw new HttpError(502, 'Der KI-Dienst hat nicht geantwortet (' + antwort.status + ')');
  const daten = await antwort.json().catch(() => null);
  if (daten && daten.ist_lebensmittel === false) {
    throw new HttpError(422, 'Auf dem Foto ist kein Lebensmittel zu erkennen. Bitte die Verpackung oder die Nährwerttabelle fotografieren.');
  }
  const produkt = ausAntwort(daten);
  return { product: produkt, missing: fehlendeWerte(produkt), geschaetzt: produkt.geschaetzt };
}
