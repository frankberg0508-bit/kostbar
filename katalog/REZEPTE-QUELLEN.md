# Rezepte — Quellen und Stand

## Rezepttexte

Alle Rezepte in `rezepte.json` sind **eigene Zusammenstellungen und eigene Formulierungen**, ausgerichtet an
`Ankerzutaten.md` und `Wochenplan-Woche-1.md` (Zielgruppe Typ-2-Diabetes: Frühstück ≤ 35 g KH und ≥ 25 g Eiweiß,
kein Weißmehl, kein Zucker, keine Panade, keine Fertigsoßen; Süßen nur mit Erythrit/Zimt; Kartoffeln und Reis
bevorzugt vorgekocht und abgekühlt). Es wurden keine Texte von Chefkoch, Lecker, EatSmarter o. ä. übernommen.
Es handelt sich um gängige Hausmannskost-Kombinationen; Mengen sind auf die Portionsrichtwerte abgestimmt
(Frühstück ~400–500 kcal, Mittag ~600–700, Abend ~500–650, Snack ~150–250).

Nährwerte stehen **nicht** im Rezept. Sie werden aus `zutaten.json` (je 100 g) × Menge berechnet.
Hinweise für die Umrechnung:

- `stk` kommt nur bei ei, zwiebel, knoblauch (= Zehe), paprika, gurke, tomate, apfel, zitrone, avocado vor; Bruchteile (0,25 Gurke, 0,5 Avocado) sind gewollt.
- `gemuesebruehe` ist in **ml fertiger Brühe** angegeben, nicht als Pulver.
- `milch_15`, `sojasauce`, `essig` in ml (≈ g).
- `tl`/`prise` nur bei Gewürzen und Senf (kcal vernachlässigbar).
- Bei `portionen` > 1 gelten die Mengen für das ganze Rezept.

Erzeugt wird `rezepte.json` mit `skripte/rezepte-erzeugen.js` (Bildfelder bleiben beim Neuerzeugen erhalten).

## Bildnachweise

Alle Fotos stammen von **Wikimedia Commons** und stehen unter CC0, Public Domain, CC BY oder CC BY-SA.
Die vollständige Liste (Autor, Lizenz, Dateiseite) steht **je Rezept im JSON** in `bildAutor`, `bildLizenz`,
`bildQuelle`. Bei CC-BY/CC-BY-SA muss die App Autor und Lizenz beim Bild anzeigen (Namensnennung);
die Bilder sind unverändert, nur als 640-px-Vorschau von Commons heruntergeladen.
Die Fotos zeigen das Gericht bzw. ein gleichartiges Gericht, nicht exakt dieses Rezept.

Werkzeuge: `skripte/rezepte-bilder-suche.js` (Kandidaten suchen), `skripte/rezepte-bilder-auswahl.js`
(von Hand geprüfte Auswahl), `skripte/rezepte-bilder-laden.js` (herunterladen und eintragen).

## Stand

Stand 18.11.2026 — **71 Rezepte**:

| Rolle | Anzahl | davon mit Bild |
|---|---|---|
| Frühstück | 20 | 19 |
| Mittag | 9 | 9 |
| Abend | 27 | 24 |
| Snack | 15 | 12 |
| **Summe** | **71** | **64 (90 %)** |

Ohne Bild (`bild: null`), weil kein passendes freies Foto gefunden wurde oder Commons den Download
mit HTTP 429 abgelehnt hat: `protein-porridge-heidelbeeren`, `makrele-feldsalat-apfel`,
`erdnuesse-gouda-wuerfel` (Bild gewählt, Download gedrosselt — `rezepte-bilder-laden.js` später
erneut ausführen), `puten-krautpfanne-kartoffeln`, `pute-kohlrabi-joghurtsosse`, `apfel-walnuesse`,
`joghurt-zimt-haselnuss` (kein passendes Foto).

Prüfung: `node katalog/skripte/rezepte-pruefen.js` (Pflichtfelder, Rollen-Mindestzahlen, Slugs,
Zutaten-Keys, Einheiten, Bilddateien > 5 KB, Lizenzen, `bildAutor` ≤ 100 Zeichen ohne „@"/„http"/HTML).

## Zusätzliche Zutaten-Keys

Nicht in der vorgegebenen Liste, aber verwendet — bitte in `zutaten.json`/`produkte.json` anlegen:

- `kakao` — Backkakao, stark entölt, ohne Zuckerzusatz; Einheit in den Rezepten: **g** (5 g je Portion). Richtwert je 100 g etwa 360 kcal, 11 g KH, 20 g EW, 21 g F.
- `kreuzkuemmel` — Kreuzkümmel gemahlen; Einheit in den Rezepten: **tl** (0,5–1 TL ≈ 2–3 g; kcal vernachlässigbar).
