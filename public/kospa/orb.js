// Die Kostbar-Kugel: zeigt den Tagesstand als Ring und reagiert mit dem Gesicht.
// Reines SVG und CSS, keine Bilddateien, kein 3D.

const UMFANG = 2 * Math.PI * 96;

const AUGEN = {
  freundlich: '<ellipse cx="182" cy="184" rx="11" ry="13"/><ellipse cx="238" cy="184" rx="11" ry="13"/>',
  froh: '<ellipse cx="182" cy="183" rx="11" ry="14"/><ellipse cx="238" cy="183" rx="11" ry="14"/>',
  zwinker: '<path d="M171 184 h22"/><ellipse cx="238" cy="183" rx="11" ry="14"/>',
  streng: '<path d="M170 176 l24 10"/><path d="M250 176 l-24 10"/><ellipse cx="182" cy="192" rx="10" ry="8"/><ellipse cx="238" cy="192" rx="10" ry="8"/>',
  zu: '<path d="M171 184 h22"/><path d="M227 184 h22"/>',
};

const MUND = {
  laecheln: '<path d="M190 222 q20 18 40 0"/>',
  gerade: '<path d="M192 228 h36"/>',
  sauer: '<path d="M192 234 q18 -14 36 0"/>',
  sprechen: '<path class="orb-mund-sprechen" d="M188 222 h44 a22 22 0 0 1 -44 0 z"/>',
  o: '<ellipse cx="210" cy="228" rx="9" ry="11"/>',
};

// Zustand aus dem Tagesstand ableiten.
export function orbZustand(ist, ziel) {
  if (!(ziel > 0)) return { anteil: 0, farbe: null, augen: 'freundlich', mund: 'laecheln', stimmung: 'neutral' };
  const anteil = Math.max(0, ist / ziel);
  if (anteil > 1) return { anteil: 1, farbe: '#f87171', augen: 'streng', mund: 'sauer', stimmung: 'boese' };
  if (anteil > 0.9) return { anteil, farbe: '#fbbf24', augen: 'freundlich', mund: 'gerade', stimmung: 'knapp' };
  if (anteil > 0.5) return { anteil, farbe: null, augen: 'freundlich', mund: 'laecheln', stimmung: 'gut' };
  return { anteil, farbe: null, augen: 'froh', mund: 'laecheln', stimmung: 'gut' };
}

export function orbBauen() {
  const wrap = document.createElement('div');
  wrap.className = 'korb';
  wrap.hidden = true;
  wrap.setAttribute('role', 'img');
  wrap.innerHTML = `
    <svg class="korb-svg" viewBox="108 98 204 204" aria-hidden="true">
      <defs>
        <radialGradient id="korbKugel" cx="34%" cy="30%" r="75%">
          <stop class="korb-stop-1" offset="0%"/>
          <stop class="korb-stop-2" offset="38%"/>
          <stop class="korb-stop-3" offset="78%"/>
          <stop class="korb-stop-4" offset="100%"/>
        </radialGradient>
      </defs>
      <circle class="korb-spur" cx="210" cy="200" r="96"/>
      <circle class="korb-ring" cx="210" cy="200" r="96" transform="rotate(-90 210 200)"/>
      <circle cx="210" cy="200" r="84" fill="url(#korbKugel)"/>
      <g class="korb-augen"></g>
      <g class="korb-mund"></g>
    </svg>`;
  const ring = wrap.querySelector('.korb-ring');
  const augen = wrap.querySelector('.korb-augen');
  const mund = wrap.querySelector('.korb-mund');
  const svg = wrap.querySelector('.korb-svg');
  // Alle Gesichter liegen übereinander und werden nur ein-/ausgeblendet.
  // Vorher wurde der Inhalt ersetzt — das war der harte Sprung beim Zwinkern.
  const saetze = (gruppe, quelle) => {
    gruppe.innerHTML = Object.entries(quelle)
      .map(([name, inhalt]) => '<g class="korb-satz" data-satz="' + name + '">' + inhalt + '</g>')
      .join('');
  };
  saetze(augen, AUGEN);
  saetze(mund, MUND);
  const zeige = (gruppe, name) => {
    for (const satz of gruppe.children) satz.style.opacity = satz.dataset.satz === name ? '1' : '0';
  };

  let sprechend = false;
  let hoerend = false;
  let denkend = false;
  // Blinzeln in unregelmäßigen Abständen wirkt lebendiger als ein fester Takt.
  let blinzelTakt = null;
  let blinzelEnde = null;
  const blinzeln = () => {
    wrap.dataset.blinzelt = 'ja';
    blinzelEnde = setTimeout(() => { wrap.dataset.blinzelt = 'nein'; }, 170);
    blinzelTakt = setTimeout(blinzeln, 2200 + Math.random() * 5200);
  };
  let letzter = null;

  const zeichnen = () => {
    if (!letzter) return;
    // Beim Zuhören bleiben die Augen offen, nur der Mund geht auf.
    // Beim Zuhören und Sprechen: runde Eieraugen, damit sie aufmerksam wirkt.
    const a = sprechend || hoerend ? 'freundlich' : letzter.augen;
    const m = sprechend ? 'sprechen' : (hoerend || denkend) ? 'o' : letzter.mund;
    zeige(augen, AUGEN[a] ? a : 'freundlich');
    zeige(mund, MUND[m] ? m : 'laecheln');
    wrap.dataset.augen = a;
    wrap.dataset.mund = m;
    wrap.dataset.stimmung = letzter.stimmung;
    wrap.dataset.spricht = sprechend ? 'ja' : 'nein';
    wrap.dataset.hoert = hoerend ? 'ja' : 'nein';
    // Ohne eigene Farbe gilt der Akzent des Themas (Azur, Grün, Violett …).
    ring.style.stroke = letzter.farbe || '';
    ring.style.strokeDasharray = `${(UMFANG * letzter.anteil).toFixed(1)} ${UMFANG.toFixed(1)}`;
    svg.setAttribute('aria-label', `Tagesstand ${(letzter.anteil * 100).toFixed(0)} Prozent`);
  };

  return {
    knoten: wrap,
    sichtbar(an) {
      if (an) {
        if (!wrap.hidden && wrap.classList.contains('ist-sichtbar')) return;
        wrap.hidden = false;
        wrap.classList.remove('ist-sichtbar');
        // Zwei Frames warten, damit die Opacity-Transition wirklich startet.
        requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('ist-sichtbar')));
        blinzelTakt = setTimeout(blinzeln, 1400 + Math.random() * 2600);
        return;
      }
      wrap.classList.remove('ist-sichtbar');
      wrap.hidden = true;
      clearTimeout(blinzelTakt);
      clearTimeout(blinzelEnde);
      wrap.dataset.blinzelt = 'nein';
    },
    setzen(ist, ziel) { letzter = orbZustand(ist, ziel); zeichnen(); },
    sprechen(an) { sprechend = Boolean(an); zeichnen(); },
    // 0 = geschlossen, 1 = weit offen. Kommt aus dem Analyser der Wiedergabe.
    mundPegel(wert) {
      const w = Math.max(0, Math.min(1, Number(wert) || 0));
      wrap.style.setProperty('--pegel', w.toFixed(3));
    },
    hoeren(an) { hoerend = Boolean(an); zeichnen(); },
    // Während der Server antwortet: ruhiger Denk-Puls, damit die Pause nicht tot wirkt.
    denken(an) {
      denkend = Boolean(an);
      wrap.dataset.denkt = denkend ? 'ja' : 'nein';
      // Beim Nachdenken schaut sie nach oben links.
      this.schauen(denkend ? -0.7 : 0, denkend ? -0.85 : 0);
      zeichnen();
    },
    // Blick folgt dem Finger: dx/dy in -1..1, 0 ist geradeaus.
    schauen(dx, dy) {
      const x = Math.max(-1, Math.min(1, Number(dx) || 0));
      const y = Math.max(-1, Math.min(1, Number(dy) || 0));
      augen.style.transform = 'translate(' + (x * 26).toFixed(1) + 'px,' + (y * 20).toFixed(1) + 'px)';
      mund.style.transform = 'translate(' + (x * 15).toFixed(1) + 'px,' + (y * 11).toFixed(1) + 'px)';
    },
    zumPointerSchauen(x, y) {
      const flaeche = wrap.getBoundingClientRect();
      const radius = svg.clientWidth / 2;
      if (radius) this.schauen(
        (x - flaeche.left - flaeche.width / 2) / radius,
        (y - flaeche.top - flaeche.height / 2) / radius,
      );
    },
    zustand() { return letzter; },
  };
}
