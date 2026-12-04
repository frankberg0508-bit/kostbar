# KOSPA — die Oberfläche von Kostbar

Hier liegt das Aussehen der Oberfläche: Farben, Typografie, Raster, Themen.
Die wiederverwendbaren Bausteine (Karte, Kopfzeile, Tab-Leiste) liegen unter
`public/components/`, weil dort auch ihr Verhalten steht. Keine Datenlogik.

```
kospa/
  style.css            Grundlagen: Farben, Typografie, Knöpfe, Raster (hell)
  heute.css            Dunkles Thema, Ring, Wochenleiste, Tagesansicht
  nutrition-view.css   Tagebuch, Makros, Diagramme
  swipe-view.css       Geschmacks-Swipe
  photo-capture.css    Foto-Aufnahme
  wizard.css           Einrichtung
components/
  karte/               Karte: der gemeinsame Rahmen für alle Kästchen
  kopfzeile/           Kopfzeile: Datum links, Titel mittig, Aktionen rechts
  tab-leiste/          Tab-Leiste
```

## Karte benutzen

```js
import { karte, kartenreihe } from './components/karte/index.js';

const box = karte(el, {
  groesse: 'flaeche',              // 'pille' | 'zeile' | 'reihe' | 'flaeche'
  titel: 'Überblick',
  hinweis: '7 Tage',
  inhalt: [inhaltElement],
  fuss: [el('button', { class: 'btn', type: 'button' }, 'Mehr')],
});

const ordner = karte(el, {
  als: 'button', groesse: 'reihe', inhalt: [symbol, text],   // klickbare Karte
});
```

## Was eine Karte kann

- **Vier Größen, ein Aussehen:** `pille` (Tag/Knopf), `zeile` (Eintrag),
  `reihe` (Ordner, Bild links), `flaeche` (große Karte). Die Stufe setzt nur
  Innenabstand, Radius und Anordnung — Rand, Fläche und Schatten sind überall
  dieselben.
- **Breite:** `width: 100%` innerhalb der Spalte, die das Raster vorgibt
  (`.kospa-karten`: `minmax(min(100%, 18rem), 1fr)`). Keine Obergrenze, keine
  Sollbreite — die Breite kommt ausschließlich vom Raster.
- **Höhe:** keine feste Höhe und keine Obergrenze — sie wächst mit dem Inhalt.
  In `.kospa-karten` richten sich nebeneinanderliegende Karten am höchsten
  Nachbarn aus.
- **Themes:** ein Thema setzt nur Variablen, nie eigene Rahmen. Dunkel:
  `.heute-theme .kospa-karte { --karte-flaeche: …; --karte-radius: …; }`.
  Tagebuch/Statistik: `.nv { --karte-flaeche: var(--nv-card); }`.
- **Verhalten:** `als: 'button'` macht aus der Karte einen Knopf (Tastatur,
  Fokus), `als: 'article'` einen Artikel. `direkt: true` hängt den Inhalt ohne
  Zwischen-`div` hinein, wenn das Seiten-CSS direkte Kinder erwartet.
- **Aussehen:** `--card`, `--line`, `--card-shadow` und die `--karte-*`-Variablen.

## Kopfzeile benutzen

```js
import { seitenKopf, kopfInhalt } from './components/kopfzeile/index.js';
seitenKopf('Rezepte', [meinMenueKnopf]);          // eigene Kopfzeile
kopfInhalt({ titel: 'Kostbar', datum: iso });    // Bausteine für vorhandene Kopfzeilen
```

Die Verbindung zu den App-Funktionen (`el`, Datumsformat, Kalender) wird einmalig
über `kopfzeileEinrichten(...)` am Ende von `app.js` gesetzt.

## Regel

Ein Baustein wird **einmal** gebaut und hier gepflegt. Seiten setzen ihn zusammen
und liefern nur Inhalte. Kein Baustein darf von einer Seitenklasse wie `.nv` oder
`.heute-theme` abhängen — sonst verliert er sein Aussehen, sobald er woanders steht.
