import { widget as woche } from './woche/index.js?v=20261129-4';
import { widget as bilanz } from './bilanz/index.js?v=20261129-4';
import { widget as verlauf } from './verlauf/index.js?v=20261129-4';
import { widget as geplant } from './geplant/index.js?v=20261129-4';
import { widget as gewicht } from './gewicht/index.js?v=20261129-4';
import { widget as notiz } from './notiz/index.js?v=20261130-1';
import { widget as blutzucker } from './blutzucker/index.js?v=20261129-4';
import { widget as ziele } from './ziele/index.js?v=20261129-4';
import { widget as statistik } from './statistik/index.js?v=20261129-4';
import { widget as fasten } from './fasten/index.js?v=20261129-4';
import { widget as supplements } from './supplements/index.js?v=20261129-4';
import { widget as schritte } from './schritte/index.js?v=20261129-4';
import { widget as schlaf } from './schlaf/index.js?v=20261129-4';
import { widget as aktivitaet } from './aktivitaet/index.js?v=20261201-2';
import { widget as glp1 } from './glp1/index.js?v=20261130-1';
import { widget as budget } from './budget/index.js?v=20261129-6';
import { widget as liste } from './liste/index.js?v=20261130-1';

// Feste Bausteine der Startseite: nicht abwaehlbar, sie tragen die Seite.
const STRUKTUR_ANFANG = [woche, bilanz];
const STRUKTUR_ENDE = [geplant, verlauf];

// Nur diese sind echte Widgets und stehen in der Auswahl.
// Blutzucker und Notiz stecken im Tagesjournal, Schritte/Schlaf/Aktivitaet in einem Widget, Spritze heisst jetzt Spritze.
// Reihenfolge 1:1 aus public/_vorschau/wf-home.html.
export const WIDGETS = [
  notiz, gewicht, blutzucker, budget, aktivitaet, glp1, fasten, supplements, liste,
];

function baueKachel(ctx, def) {
  const inhalt = def?.render(ctx);
  if (!inhalt) return null;
  const kachel = ctx.el('div', {
    class: `home-kachel home-kachel-${def.id}${def.breite === 'voll' ? ' home-kachel-voll' : ''}`,
  }, inhalt);
  if (typeof def.oeffnen === 'function') {
    kachel.classList.add('home-kachel-klickbar');
    kachel.setAttribute('role', 'button');
    kachel.setAttribute('tabindex', '0');
    kachel.setAttribute('aria-label', `${def.titel} offnen`);
    const oeffnen = (e) => {
      if (e?.target?.closest('input, textarea, button, select, label, a')) return;
      def.oeffnen(ctx);
    };
    kachel.addEventListener('click', oeffnen);
    kachel.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); def.oeffnen(ctx); } });
  }
  return kachel;
}

export function homeKacheln(ctx, layout) {
  // Ein Raster wie im Entwurf: alle Kacheln sind direkte Kinder, volle spannen beide Spalten.
  const gebaut = layout.order
    .filter(id => layout.an.includes(id))
    .map(id => WIDGETS.find(widget => widget.id === id))
    .filter(Boolean)
    .map(def => baueKachel(ctx, def))
    .filter(Boolean);

  return [
    ...STRUKTUR_ANFANG.map(def => baueKachel(ctx, def)).filter(Boolean),
    ...gebaut,
    ...STRUKTUR_ENDE.map(def => baueKachel(ctx, def)).filter(Boolean),
  ];
}
