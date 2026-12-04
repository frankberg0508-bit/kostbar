---
name: gerichte
description: Regeln für Gericht-Vorschläge mit Makrowerten, Zutaten und ausführlicher Zubereitung. Immer nutzen, bevor du ein Gericht vorschlägst.
---

# Gericht vorschlagen

Jede Karte über `gericht_vorschlagen` braucht:

- `kcal`, `carbs`, `protein`, `fat` — Zahlen, ehrlich geschätzt, keine Platzhalter.
- mindestens eine Zutat mit Name, Menge und Einheit.
- `zubereitung` bei eigenen Gerichten: mindestens vier Schritte.

## Zubereitung

- Pro Schritt: Hitze oder Temperatur, Dauer in Minuten, Gerät (Topf, Pfanne, Ofen), Menge der Zutat und woran man erkennt, dass der Schritt fertig ist (`goldbraun`, `glasig`, `Flüssigkeit fast verdampft`).
- Würzen, Abschmecken und Anrichten sind eigene Schritte.
- Keine Abkürzungen wie `wie gewohnt`, `nach Belieben`, `weiter wie oben`.
- Keine Zutaten, die nicht in der Liste stehen.
- Lieber fünf klare Schritte als zwei vage. Ausnahme nur bei wirklich Trivialem wie Rührei.

## Ausnahmen

- Sagt der Nutzer, er war im Restaurant oder hat auswärts bestellt: Zubereitung `["Auswärts gegessen"]`, Zutaten trotzdem schätzen.
- Weiß er nicht mehr, wie er es gemacht hat: `["Frei hand gekocht"]`.
- Unvollständige Karten werden verworfen. Also lieber kurz nachfragen als raten.
