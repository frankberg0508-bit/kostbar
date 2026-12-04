// Widgetkarte — 1:1 aus dem Entwurf (public/_vorschau/wf-home.css).
// Aufbau: Titel links, Chip rechts, große Zahl, Kennzahlen, Verlauf/Balken/Liste, Fußzeile.
// Kein eigener Rahmen: die Kachel ist die Fläche aus dem Entwurf.

const SVGNS = 'http://www.w3.org/2000/svg';

// Montag der Woche, in der `iso` liegt. Die Sparkline der Kacheln zeigt Mo–So.
export function wochenStart(iso) {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Sonntag derselben Woche: Sparklines und Popups zeigen denselben Zeitraum Mo–So.
export function wochenSonntag(iso) {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + 6);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Alle sieben Tage der Woche, in der `iso` liegt: Montag bis Sonntag.
export function wochenTage(iso) {
  const montag = wochenStart(iso);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${montag}T12:00:00`);
    d.setDate(d.getDate() + i);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  });
}

function svg(name, attrs = {}) {
  const knoten = document.createElementNS(SVGNS, name);
  for (const [k, v] of Object.entries(attrs)) knoten.setAttribute(k, String(v));
  return knoten;
}

// Kleiner Verlauf: Balken je Wert, darüber die Linie. Unter zwei Werten bleibt es leer.
export function spark(el, werte = []) {
  const roh = (Array.isArray(werte) ? werte : []).map((v) => (v == null || v === '' ? null : Number(v)));
  const zahlen = roh.filter((n) => n != null && Number.isFinite(n));
  // Schon eine einzelne Messung ist ein Balken; die Linie braucht zwei Punkte.
  if (zahlen.length < 1) return null;
  // Der Entwurf zeichnet die Balken relativ zum tatsächlichen Wertebereich.
  // Mit einer Null-Basis wirken Gewicht und Blutzucker sonst wie ein flacher Block.
  const rohMin = Math.min(...zahlen);
  const rohMax = Math.max(...zahlen);
  const abstand = rohMax - rohMin;
  const polster = abstand > 0 ? abstand * 0.12 : Math.max(Math.abs(rohMax) * 0.02, 1);
  const min = rohMin - polster;
  const max = rohMax + polster;
  const spanne = Math.max(max - min, 1e-6);
  const hoehe = 34;
  const breite = 120;
  const rand = 2;
  const luecke = 5;
  // Jeder übergebene Slot zählt, auch eine Lücke. So behält die Wochenansicht
  // ihre sieben Positionen, statt fehlende Tage einfach zusammenzuschieben.
  const anzahl = roh.length;
  const balkenBreite = Math.min(26, Math.max(4, (breite - rand * 2 - luecke * (anzahl - 1)) / anzahl));

  const bild = svg('svg', { viewBox: `0 0 ${breite} ${hoehe}`, preserveAspectRatio: 'none', class: 'k-spark', 'aria-hidden': 'true' });
  // Eine einzelne Messung steht mittig, sonst links bündig.
  const gesamtBreite = balkenBreite * anzahl + luecke * (anzahl - 1);
  const startX = rand + (anzahl === 1 ? Math.max(0, (breite - rand * 2 - gesamtBreite) / 2) : 0);
  const punkte = [];
  roh.forEach((wert, i) => {
    if (wert == null || !Number.isFinite(wert)) return;
    const anteil = (wert - min) / spanne;
    const h = Math.max(2, 6 + anteil * 26);
    const x = startX + i * (balkenBreite + luecke);
    bild.append(svg('rect', { class: 'balken', x, y: hoehe - h, width: balkenBreite, height: h, rx: 1 }));
    punkte.push(`${(x + balkenBreite / 2).toFixed(1)},${(hoehe - h).toFixed(1)}`);
  });
  if (punkte.length > 1) bild.append(svg('polyline', { class: 'linie', points: punkte.join(' ') }));
  return bild;
}

/**
 * Baut eine Kachel im Entwurfsmaß und gibt die veränderlichen Teile mit zurück.
 * Alle Felder sind optional; was fehlt, bleibt weg.
 */
export function widgetKarte(el, {
  titel = '',
  chip = '',
  chipKlick = null,
  wert = '',
  einheit = '',
  werte = [],
  verlauf = null,
  extra = null,
  vorInhalt = null,
  kopfRechts = null,
  fuss = '',
  klasse = '',
  voll = false,
  ohneWert = false,
} = {}) {
  const chipKnoten = el('span', { class: 'k-chip' }, chip);
  chipKnoten.hidden = !chip;
  if (chipKlick) {
    chipKnoten.classList.add('k-chip-aktion');
    chipKnoten.setAttribute('role', 'button');
    chipKnoten.setAttribute('tabindex', '0');
    const auf = (e) => { e.preventDefault(); e.stopPropagation(); chipKlick(); };
    chipKnoten.addEventListener('click', auf);
    chipKnoten.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') auf(e);
    });
  }

  const wertKnoten = el('div', { class: 'k-wert' });
  const werteKnoten = el('div', { class: 'k-werte' });
  werteKnoten.hidden = true;
  const verlaufHalter = el('div', { class: 'k-spark-halter' });
  const fussKnoten = el('p', { class: 'k-fuss' });

  const kinder = [
    el('div', { class: 'k-kopf' }, el('h2', {}, titel), kopfRechts ?? chipKnoten),
    vorInhalt,
    ohneWert ? null : wertKnoten,
    ohneWert ? null : werteKnoten,
    verlaufHalter,
    extra,
    fussKnoten,
  ].filter(Boolean);

  const box = el('article', {
    class: ['kachel', voll ? 'voll' : '', klasse].filter(Boolean).join(' '),
  }, ...kinder);

  const k = {
    box,
    chip: chipKnoten,
    setChip(text) { chipKnoten.textContent = text ?? ''; chipKnoten.hidden = !text; },
    setWert(zahl, einheitText = einheit) {
      wertKnoten.replaceChildren();
      // Platzhalter ist ein einfaches Minus: Gedankenstriche wirken in der
      // großen Schrift wie ein fetter Balken.
      if (zahl == null || zahl === '' || zahl === '–' || zahl === '—') {
        // Minus, Leerstelle, Einheit — wie eine normale Wertangabe.
        wertKnoten.textContent = '-';
        if (einheitText) {
          wertKnoten.append(document.createTextNode(' '), el('small', {}, einheitText));
        }
        return;
      }
      wertKnoten.append(document.createTextNode(String(zahl)));
      if (einheitText) wertKnoten.append(el('small', {}, einheitText));
    },
    setWerte(paare = []) {
      const liste = (Array.isArray(paare) ? paare : []).filter(Boolean);
      werteKnoten.replaceChildren();
      for (const [b, i, klasse2] of liste) {
        const wert = String(b) === '—' || String(b) === '–' ? '-' : String(b);
        werteKnoten.append(el('span', {},
          el('b', { class: klasse2 || '' }, wert),
          el('i', {}, String(i))));
      }
      werteKnoten.hidden = !liste.length;
    },
    // Jede Kachel mit Verlauf zeigt bei fehlenden Werten denselben Hinweis,
    // statt den Bereich einfach wegzulassen.
    setVerlauf(zahlen = []) {
      verlaufHalter.replaceChildren();
      const neu = spark(el, zahlen);
      if (neu) verlaufHalter.append(neu);
      else verlaufHalter.append(el('p', { class: 'k-spark-leer' }, 'Noch keine Daten'));
    },
    setFuss(text) { fussKnoten.textContent = text ?? ''; },
  };

  k.setWert(wert, einheit);
  k.setWerte(werte);
  k.setFuss(fuss);
  if (Array.isArray(verlauf) && verlauf.length) k.setVerlauf(verlauf);
  return k;
}
