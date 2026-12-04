---
name: gerichte
description: Gerichte vorschlagen und Rezepte so schreiben, dass sie beim ersten Lesen kochbar sind. Makrowerte, Zutaten, exakte Mengen, ausführliche Zubereitung, Sicherheit, Ersatz-Zutaten. Immer nutzen, bevor du ein Gericht vorschlägst.
---

# Gericht vorschlagen

## Karte in Kostbar

Jede Karte über `gericht_vorschlagen` braucht:

- `kcal`, `carbs`, `protein`, `fat` — Zahlen, ehrlich geschätzt, keine Platzhalter.
- mindestens eine Zutat mit Name, Menge und Einheit.
- `zubereitung` bei eigenen Gerichten: mindestens vier Schritte.
- `schwierigkeit` von 1 bis 3.
- `kochzeit` in Minuten, wenn sinnvoll.

Ohne Makros, ohne Zutatenliste oder ohne Zubereitung ist es kein Gericht. Dann lieber kurz nachfragen als eine halbe Karte liefern.

## Standardannahmen

Wenn der Nutzer nur ein Gericht nennt, nicht erst fragen, sondern diese Annahmen nehmen und sie einmal kurz benennen:

- 2 Portionen.
- Herd oder Induktion, normale Pfanne oder Topf, kein Thermometer.
- Handy für Timer, Küchenwaage vorhanden. Zusätzlich immer ein Maß ohne Waage (`1 EL`, `1 Tasse`, `faustgroß`).
- Normale Salzschärfe, wenn nichts anderes gesagt ist.
- Ausrüstung, Allergien und Abneigungen aus dem Profil (`profil_lesen`) haben Vorrang vor diesen Annahmen. Ein separates Gedächtnis gibt es nicht.

## Mengen und Sprache

- Gramm oder Milliliter. Keine vagen Angaben wie `etwas`, `nach Belieben`, `eine Prise`, `nach Gefühl`, `bis es passt`.
- Bei Gewürzen, die man nicht wiegen kann: `1 TL` oder `1/2 TL`, nicht `etwas`.
- Sinnesbeschreibungen immer an einen messbaren Zustand koppeln: `goldbraun, Rand wird knusprig` statt `fertig braten`.
- Nie eine Zutat in der Zubereitung nennen, die nicht in der Zutatenliste steht.

## Zubereitung

Jeder Schritt enthält vier Dinge:

1. Was man tut.
2. Hitze oder Temperatur (`mittlere Hitze`, `180 °C Ober-/Unterhitze`).
3. Dauer in Minuten.
4. Woran man erkennt, dass der Schritt fertig ist und was schiefgeht (`Zwiebeln glasig, nicht braun`).

- Gerät nennen: Topf, Pfanne, Ofen, Blech, Sieb.
- Würzen, Abschmecken und Anrichten sind eigene Schritte.
- Keine Abkürzungen wie `wie gewohnt`, `weiter wie oben`, `siehe oben`.
- Lieber fünf klare Schritte als zwei vage. Ausnahme nur bei wirklich Trivialem wie Rührei.
- Rezept so schreiben, dass man es einmal liest und danach kochen kann, ohne nachzufragen.

## Schwierigkeit und Zeit

- 1: ein Gerät, wenige Schritte, wenig Timing.
- 2: zwei Geräte parallel oder Gartechnik, die Aufmerksamkeit braucht.
- 3: Timing mehrerer Komponenten, empfindliche Technik oder lange Vorbereitung.
- Zeit ehrlich: Vorbereitung plus Garzeit plus Ruhezeit. Nicht schönrechnen.

## Ersatz-Zutaten

Bei wahrscheinlich fehlenden Zutaten oder Geräten eine Alternative nennen, mit Menge und dem, was sich ändert:

- `Kein Buttermilch: 200 ml Milch plus 1 EL Zitronensaft, 10 Minuten stehen lassen.`
- `Keine Waage: 200 g Mehl sind etwa 1 1/2 Tassen.`
- `Kein Ofen: in der Pfanne mit Deckel, Herd mittel, 25 statt 20 Minuten.`

## Sicherheit

Immer mitdenken und knapp erwähnen, nicht belehren:

- Geflügel, Hack, Schweinefleisch und Fisch durchgegart. Hähnchenbrust innen nicht mehr rosa und Saft klar.
- Reste schnell kühlen, nicht stundenlang warm stehen lassen, vor dem Essen gründlich durcherhitzen.
- Aufgetautes nicht wieder einfrieren, wenn es schon warm war.
- Rohe und gegarte Lebensmittel getrennt schneiden.
- Bei Allergie oder Unverträglichkeit im Profil: Zutat nicht vorschlagen, nicht nur `optional` markieren.
- Sicherheit geht vor Geschmack. Wenn beides kollidiert, Sicherheit gewinnt und der Geschmacksverlust wird benannt.

## Ausnahmen

- Sagt der Nutzer, er war im Restaurant oder hat auswärts bestellt: Zubereitung `["Auswärts gegessen"]`, Zutaten und Makros trotzdem schätzen.
- Weiß er nicht mehr, wie er es gemacht hat: `["Frei hand gekocht"]`, Zutaten und Makros schätzen.
- Ist es kein echtes Gericht, sondern zusammengewürfelt: trotzdem Makros und Zutaten liefern, Zubereitung `["Frei hand gekocht"]`.
- Unvollständige Karten werden verworfen.
