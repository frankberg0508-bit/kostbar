// Gericht-Karten: Das Modell liefert die Werte, hier werden sie geprüft und ergänzt.
import { imageUrl } from '../recipes.js';
const ROLLEN = ['fruehstueck', 'mittag', 'abend', 'snack'];
const zahl = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
const text = (v, max = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export function karteAus(args, db, erlaubteIds) {
  const art = args?.art === 'rezept' && erlaubteIds.has(Number(args.rezept_id)) ? 'rezept' : 'eigen';
  const titel = text(args?.titel, 120);
  if (!titel) return null;
  const karte = {
    ziel: 'mahlzeit',
    aktion: args?.aktion === 'aendern' ? 'aendern' : 'neu',
    art,
    rezept_id: art === 'rezept' ? Number(args.rezept_id) : null,
    titel,
    rolle: ROLLEN.includes(args?.rolle) ? args.rolle : null,
    kcal: zahl(args?.kcal), carbs: zahl(args?.carbs), protein: zahl(args?.protein), fat: zahl(args?.fat),
    menge: zahl(args?.menge) ?? 1,
    einheit: text(args?.einheit, 20) || 'Portion',
    warum: text(args?.warum, 200) || null,
    prep_min: zahl(args?.prep_min) != null ? Math.max(0, Math.round(zahl(args.prep_min))) : null,
    portionen: zahl(args?.portionen) != null ? Math.max(1, Math.round(zahl(args.portionen))) : 1,
    schwierigkeit: ['einfach', 'mittel', 'anspruchsvoll'].includes(String(args?.schwierigkeit ?? '').toLowerCase())
      ? String(args.schwierigkeit).toLowerCase() : null,
    zutaten: (Array.isArray(args?.zutaten) ? args.zutaten : []).slice(0, 12)
      .map((z) => ({ name: text(z?.name, 120), menge: zahl(z?.menge), einheit: text(z?.einheit, 20) }))
      .filter((z) => z.name),
    zubereitung: (Array.isArray(args?.zubereitung) ? args.zubereitung : []).slice(0, 12)
      .map((s) => text(s, 700)).filter(Boolean),
    preparation: ['unbekannt', 'roh', 'gekocht', 'verzehrfertig'].includes(args?.preparation) ? args.preparation : null,
    quelle: null, links: [],
  };
  if (['kcal', 'carbs', 'protein', 'fat'].some((f) => karte[f] == null)) return null;
  if (art === 'eigen' && !karte.zutaten.length) return null;
  return karte;
}

// Rezeptkarten bekommen Zutaten, Schritte und Bild aus dem Katalog.
export function karteErgaenzen(db, karte) {
  if (karte.art !== 'rezept' || !karte.rezept_id) return karte;
  const zutaten = db.prepare('SELECT name, amount, unit FROM recipe_ingredients WHERE recipe_id=? ORDER BY pos').all(karte.rezept_id)
    .map((z) => ({ name: z.name, menge: z.amount, einheit: z.unit }));
  if (zutaten.length) karte.zutaten = zutaten;
  const schritte = db.prepare('SELECT text FROM recipe_steps WHERE recipe_id=? ORDER BY pos').all(karte.rezept_id)
    .map((z) => String(z.text ?? '').trim()).filter(Boolean);
  if (schritte.length) karte.zubereitung = schritte;
  const bild = db.prepare('SELECT image FROM recipes WHERE id=?').get(karte.rezept_id)?.image;
  const bildUrl = imageUrl(bild);
  if (bildUrl) karte.image_url = bildUrl;
  return karte;
}
