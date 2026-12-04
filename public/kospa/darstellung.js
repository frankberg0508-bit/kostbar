// Darstellung: fünf Varianten für Karten, Rahmen und Abstände.
// Die Wahl liegt im Browser (localStorage) und gilt sofort auf allen Seiten.

export const STILE = [
  ['a', 'Gruppen', 'Rahmen nur um eigenständige Einheiten, innen Trennlinien.'],
  ['b', 'Flach', 'Keine Rahmen, Abschnitte durch Abstand und Haarlinien.'],
  ['c', 'Held', 'Nur die Bilanz ist eine Karte, alles andere ruhig.'],
  ['e', 'Blatt', 'Ein Rahmen um die ganze Seite, innen Haarlinien.'],
  ['f', 'Eckig', 'Harte Kanten, kein Schatten, dichter gesetzt.'],
];

const SCHLUESSEL = 'kostbar.stil';
// Zwei Konten im selben Browser sollen nicht dieselbe Darstellung teilen.
let praefix = '';
const schluessel = () => (praefix ? `${SCHLUESSEL}:${praefix}` : SCHLUESSEL);

export function stilKontoSetzen(wert) {
  praefix = wert ? String(wert).toLowerCase() : '';
}

export function stilLesen() {
  if (!praefix) return 'a';
  try {
    const wert = localStorage.getItem(schluessel());
    if (STILE.some(([key]) => key === wert)) return wert;
  } catch { /* privater Modus */ }
  return 'a';
}

export function stilSetzen(key) {
  if (!STILE.some(([k]) => k === key)) return;
  document.documentElement.dataset.stil = key;
  if (!praefix) return;
  try { localStorage.setItem(schluessel(), key); } catch { /* privater Modus */ }
}

// Angewendet wird der Stil erst, wenn das Konto feststeht (app.js: kontoSchluesselSetzen).
