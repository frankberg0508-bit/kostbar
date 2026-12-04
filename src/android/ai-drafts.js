// KI-Antworten bleiben zunächst Text. Nur ein ausdrücklich als JSON erkanntes
// Objekt wird zu Vorschlagskarten; jede Karte muss den lokalen Vertrag erfüllen.
const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const rollen = new Set(['fruehstueck', 'mittag', 'abend', 'snack']);
const einheiten = new Set(['g', 'ml', 'stk', 'portion']);

function zahlIn(v, max) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= max ? n : null;
}

export function jsonAusText(antwort) {
  const roh = String(antwort ?? '').trim();
  if (!roh) return null;
  const kandidaten = [];
  if (roh.startsWith('{') && roh.endsWith('}')) kandidaten.push(roh);
  const eingezaeunt = /```(?:json)?\s*([\s\S]*?)```/i.exec(roh);
  if (eingezaeunt) kandidaten.push(eingezaeunt[1].trim());
  const erste = roh.indexOf('{');
  const letzte = roh.lastIndexOf('}');
  if (erste >= 0 && letzte > erste) kandidaten.push(roh.slice(erste, letzte + 1));
  for (const kandidat of kandidaten) {
    try {
      const daten = JSON.parse(kandidat);
      if (daten && typeof daten === 'object' && Array.isArray(daten.suggestions)) return daten;
    } catch { /* nächster Kandidat */ }
  }
  return null;
}

export function validiereKarten(antwort, maxKarten = 5) {
  const daten = jsonAusText(antwort);
  if (!daten) return [];
  return daten.suggestions.slice(0, maxKarten).map((v) => {
    const titel = text(v?.title ?? v?.titel, 120);
    if (!titel) return null;
    const n = v?.nutrition ?? {};
    const kcal = zahlIn(n.kcal, 900);
    const carbs = zahlIn(n.carbs ?? n.carbs_g, 100);
    const protein = zahlIn(n.protein ?? n.protein_g, 100);
    const fat = zahlIn(n.fat ?? n.fat_g, 100);
    if (![kcal, carbs, protein, fat].every((x) => x != null)) return null;
    const zutaten = (Array.isArray(v?.ingredients) ? v.ingredients : []).slice(0, 12).map((z) => {
      const name = text(z?.name, 120);
      const menge = Number(z?.amount);
      const einheit = String(z?.unit ?? '').toLowerCase();
      if (!name || !Number.isFinite(menge) || menge <= 0 || menge > 5000 || !einheiten.has(einheit)) return null;
      return { name, menge, einheit };
    }).filter(Boolean);
    return {
      titel,
      rolle: rollen.has(v?.role ?? v?.rolle) ? (v.role ?? v.rolle) : 'snack',
      menge: 1,
      einheit: 'portion',
      kcal, carbs, protein, fat,
      fiber: zahlIn(n.fiber ?? n.fiber_g, 100),
      zutaten,
      warum: text(v?.reason ?? v?.warum, 200) || null,
      quelle: null,
    };
  })
    .filter(Boolean)
    .filter((k) => k.zutaten.length > 0);
}
