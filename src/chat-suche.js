// Nachschlagen für den Chat: Rezepte und Produkte aus dem lokalen Katalog, dazu optional das Netz.
// Die KI entscheidet per "suche"-Feld, was sie braucht; hier wird es ausgeführt und zurückgegeben.
import { searchRecipes } from './recipes.js';
import { searchProducts } from './katalog.js';
import { matchesAllergy } from './taste.js';

const MAX_REZEPTE = 6;
const MAX_PRODUKTE = 6;
const MAX_WEB = 4;

const begriff = (v) => (typeof v === 'string' ? v.trim().slice(0, 80) : '');

export function rezepteSuchen(db, text, profil) {
  const q = begriff(text);
  if (!q) return [];
  const roh = searchRecipes(db, { q });
  const liste = Array.isArray(roh?.recipes) ? roh.recipes : Array.isArray(roh) ? roh : [];
  return liste.filter((r) => !matchesAllergy(r, profil?.allergies ?? [])).slice(0, MAX_REZEPTE).map((r) => ({
    id: r.id, titel: r.title, rolle: r.role, minuten: r.prep_min,
    kcal: Math.round(Number(r.kcal) || 0), carbs: r.carbs, protein: r.protein, fat: r.fat,
  }));
}

export function produkteSuchen(db, text, profil = null) {
  const q = begriff(text);
  if (!q) return [];
  const roh = searchProducts(db, { q, limit: MAX_PRODUKTE * 3 });
  const liste = (Array.isArray(roh?.items) ? roh.items : [])
    .filter((p) => !matchesAllergy({ ...p, title: p.name }, profil?.allergies ?? []));
  return liste.slice(0, MAX_PRODUKTE).map((p) => ({
    name: p.name, marke: p.brand ?? null, barcode: p.barcode ?? null,
    kcal: p.kcal, carbs: p.carbs, zucker: p.sugar, eiweiss: p.protein, fett: p.fat, salz: p.salt,
    bezug: p.pack_amount ? `${p.pack_amount} ${p.pack_unit ?? 'g'}` : '100 g',
  }));
}

// Internetsuche: nur wenn der Server einen Dienst kennt (SUCHE_URL + SUCHE_TOKEN in der Umgebung).
export const webBereit = () => Boolean(process.env.SUCHE_URL);

// Zwei Betriebsarten: eine bezahlte Such-API (POST, z. B. Tavily) oder der eigene SearXNG
// auf dem Heimserver (GET mit format=json). SUCHE_ART setzt die Art fest, sonst wird sie geraten.
const suchArt = (url) => {
  const fest = String(process.env.SUCHE_ART ?? '').toLowerCase();
  if (fest === 'searxng' || fest === 'tavily') return fest;
  if (/searx/i.test(url)) return 'searxng';
  return 'tavily';
};

export async function webSuchen(text, fetchImpl = fetch) {
  const q = begriff(text);
  const url = process.env.SUCHE_URL;
  if (!q || !url) return null;
  try {
    if (suchArt(url) === 'searxng') {
      const ziel = `${url}${url.includes('?') ? '&' : '?'}q=${encodeURIComponent(q)}&format=json&language=de`;
      const antwort = await fetchImpl(ziel, { signal: AbortSignal.timeout(15000) });
      if (!antwort.ok) return null;
      const daten = await antwort.json().catch(() => null);
      const treffer = Array.isArray(daten?.results) ? daten.results : [];
      return treffer.slice(0, MAX_WEB).map((t) => ({
        titel: String(t.title ?? '').slice(0, 140),
        url: String(t.url ?? '').slice(0, 300),
        auszug: String(t.content ?? t.snippet ?? '').replace(/\s+/g, ' ').slice(0, 500),
      }));
    }
    const antwort = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(process.env.SUCHE_TOKEN ? { authorization: `Bearer ${process.env.SUCHE_TOKEN}` } : {}) },
      // Ollama Cloud kennt nur query und max_results; Tavily verträgt die Zusatzfelder.
      body: JSON.stringify(/ollama\.com/i.test(url)
        ? { query: q, max_results: MAX_WEB }
        : { query: q, max_results: MAX_WEB, search_depth: 'basic', include_answer: false }),
      signal: AbortSignal.timeout(20000),
    });
    if (!antwort.ok) return null;
    const daten = await antwort.json().catch(() => null);
    const treffer = Array.isArray(daten?.results) ? daten.results : [];
    return treffer.slice(0, MAX_WEB).map((t) => ({
      titel: String(t.title ?? '').slice(0, 140),
      url: String(t.url ?? '').slice(0, 300),
      auszug: String(t.content ?? t.snippet ?? '').replace(/\s+/g, ' ').slice(0, 500),
    }));
  } catch { return null; }
}

// Führt aus, was die KI angefordert hat. Gibt null zurück, wenn nichts angefordert war.
export async function sucheAusfuehren(db, suche, profil, fetchImpl = fetch) {
  // Manche Modelle liefern statt des Objekts nur einen Suchbegriff — dann in beiden Katalogen suchen.
  if (typeof suche === 'string') {
    const q = begriff(suche);
    if (!q) return null;
    return {
      anfrage: { begriff: q },
      ergebnis: { rezepte: rezepteSuchen(db, q, profil), produkte: produkteSuchen(db, q) },
    };
  }
  if (!suche || typeof suche !== 'object') return null;
  // Modelle erfinden gern eigene Feldnamen — die üblichen Varianten werden mitgenommen.
  const feld = (...namen) => {
    for (const name of namen) if (typeof suche[name] === 'string' && suche[name].trim()) return begriff(suche[name]);
    return '';
  };
  let rezepte = feld('rezepte', 'rezept', 'rezeptsuche');
  let produkte = feld('produkte', 'produkt', 'produktsuche');
  let web = feld('web', 'internet', 'internetsuche', 'netz', 'websuche', 'search');
  // Nur ein unbekannter Begriff im Objekt: dann in allem nachsehen.
  if (!rezepte && !produkte && !web) {
    const einziger = Object.values(suche).find((v) => typeof v === 'string' && v.trim());
    if (!einziger) return null;
    const q = begriff(einziger);
    if (!q) return null;
    const treffer = await webSuchen(q, fetchImpl);
    return {
      anfrage: { begriff: q },
      ergebnis: { rezepte: rezepteSuchen(db, q, profil), produkte: produkteSuchen(db, q),
        web: treffer ?? 'keine Internetsuche verfügbar' },
    };
  }
  if (!rezepte && !produkte && !web) return null;
  const ergebnis = {};
  if (rezepte) ergebnis.rezepte = rezepteSuchen(db, rezepte, profil);
  if (produkte) ergebnis.produkte = produkteSuchen(db, produkte);
  if (web) {
    const treffer = await webSuchen(web, fetchImpl);
    ergebnis.web = treffer ?? 'keine Internetsuche verfügbar';
  }
  // Nichts im eigenen Katalog? Dann im Netz nachsehen, statt mit leeren Händen zu antworten.
  const katalogLeer = (!ergebnis.rezepte || !ergebnis.rezepte.length) && (!ergebnis.produkte || !ergebnis.produkte.length);
  if (!web && katalogLeer && webBereit()) {
    const treffer = await webSuchen(produkte || rezepte || '', fetchImpl);
    if (treffer && treffer.length) ergebnis.web = treffer;
  }
  return { anfrage: { rezepte, produkte, web }, ergebnis };
}
