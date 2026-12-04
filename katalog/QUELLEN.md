# Quellen des Produkt- und Zutatenkatalogs

Datenstand: **2026-11-18** (Neuaufbau der Suche und Bilder am 2026-11-19; OFF-Abrufe teils an beiden Tagen)

## Inhalt

| Datei | Inhalt | Anzahl |
|---|---|---|
| `zutaten.json` | generische Zutaten (werden von Rezepten referenziert) | 196 (alle 86 Pflicht-Keys + 110 ergänzte) |
| `produkte.json` | echte Markenprodukte deutscher Märkte | 574 |
| `bilder/produkte/<barcode>.jpg` | Frontbild je Produkt (OFF-Fassung „400“, meist 400 px hoch, wenige kleiner) | 574 |

Produkte je Laden (aus der Hauptmarke abgeleitet): Lidl 110, Rewe 85, Kaufland 72, Aldi 72, Edeka 60,
Edeka/Netto (gut & günstig) 48, Netto 15, Penny 7, ohne Zuordnung 105 (Herstellermarken wie Bonduelle, Kölln, Alnatura).

## Woher die Daten kommen

- **Open Food Facts** (https://openfoodfacts.org), Suche über `search.openfoodfacts.org` mit Filter
  `countries_tags:"en:germany"`, sortiert nach Beliebtheit (Scans). Felder: Barcode, Name, Marke,
  Füllmenge, Nährwerte je 100 g, Kategorien, Frontbild.
- Discounter-Websites wurden **nicht** abgefragt. Preise sind nicht enthalten.
- Abruf höflich: User-Agent `Tellerkreis/0.1 (private Hobby-App)`, höchstens ~1 Anfrage/Sekunde, Wiederholung bei 429/5xx.

### Produkte (`produkte.json`)
Aufgenommen wurde nur, was: zum Namensmuster der Zutat passt (Fertigprodukte, gesüßte/gewürzte Varianten,
Getränke, Konserven bei Frischware ausgeschlossen), vollständige Nährwerte (kcal, KH, Eiweiß, Fett) hat,
eine lesbare Füllmenge hat, ein Frontbild hat, im plausiblen kcal-Bereich der Zutat liegt und die
Energieprüfung besteht: `KH·4 + Eiweiß·4 + Fett·9 (+ Ballaststoffe·2)` weicht höchstens 20 % (mind. 8 kcal) von kcal ab.
Sonderregeln: Erythrit (Polyole zählen 0 kcal), Essig/Zitrone (Energie aus Säuren, nicht prüfbar; nur kcal ≤ 60).
Je Zutat höchstens 4 Produkte, bevorzugt Handelsmarken verschiedener Läden. `quelle` = `off:<barcode>`.

### Zutaten (`zutaten.json`)
- `je100g`: **Median** über bis zu 15 passende OFF-Produkte, wenn mindestens 3 gefunden wurden
  (`quelle` = `off-median:<barcodes>`). Fehlen dabei Zucker/Ballaststoffe, steht der Schätzwert drin und `quelleDetail` sagt es.
- Sonst **„bls-orientiert“**: Schätzwerte, an BLS-/DGE-Tabellenwerte angelehnt (aus dem Gedächtnis, nicht aus einer BLS-Datei abgeschrieben).
- Öle: bewusst bls-orientiert (900 kcal/100 g), weil OFF-Angaben bei Ölen meist je 100 ml sind (~828 kcal).
- `packung`: haushaltsübliche Größe (Schätzung) bzw. – wo mind. 2 Discounter-Treffer dieselbe Füllmenge haben
  und sie plausibel ist – die häufigste OFF-Füllmenge (`packungQuelle`).
- `dichte`: g/ml für Flüssigkeiten (Öle 0,92, Milch 1,03, Sahne 1,0, Honig 1,42, Sojasauce 1,15 …) und für
  Schüttgüter, die in Löffeln abgemessen werden (Tomatenmark 1,05, geriebener Ingwer 0,5, TK-Kräuter 0,35) —
  übliche Tabellen- bzw. Haushaltswerte. Sie dient nur der Einkaufsliste, um Gramm und Milliliter derselben
  Zutat zusammenzufassen; die Nährwertrechnung nutzt sie nicht. Fehlt der Wert, bleiben die Einheiten getrennt.
- `stueckGewicht_g`: durchschnittliches Gewicht eines Stücks oder einer Scheibe (Schätzung; Brot eine Scheibe
  50 g, Gemüse je Stück). Nährwertrechnung und Einkaufsliste rechnen damit „Stück" bzw. „Scheiben" in Gramm um;
  fehlt der Wert, bleiben Stück/Scheibe und Gramm getrennt.
- `bild`: Bild des bestbewerteten zugeordneten Produkts, sonst `null`.

## Lizenzen / Namensnennung

- Produktdaten: **Open Database License (ODbL) 1.0** – © Open Food Facts contributors.
  Abgeleitete Datenbanken müssen ebenfalls unter ODbL stehen.
- Produktbilder: **CC BY-SA 3.0** – Namensnennung „Open Food Facts“ (bzw. „Open Food Facts contributors“) in der App anzeigen;
  Original-URL steht je Produkt in `bildQuelle`.
- Jedes Produkt trägt `lizenz: "Daten ODbL, Bild CC BY-SA 3.0, Open Food Facts"`.

## Bekannte Lücken

- **Ohne OFF-Beleg (nur bls-orientierte Schätzwerte), 62 Zutaten** (vollständige Liste im Lauf von
  `pruefe-produkte.js`): vor allem Frischgemüse, Obst, Kräuter und Gewürze sowie Öle (bewusst). Grund: Frischware und
  Gewürze haben in OFF selten vollständige Nährwerte oder Barcodes.
- **Zutaten ganz ohne Produkt/Bild (31):** rucola, radieschen, kohlrabi, zitrone, paprikapulver, fenchel,
  lauchzwiebeln, eigelb, suesskartoffel, pastinake, austernpilze, shiitake, okra, orange, mandarine, pfirsich,
  aprikose, pflaume, kirsche, ananas, birne, rhabarber, preiselbeeren, limette, kiwi, honigmelone, steckruebe,
  artischocke, pak_choi, chinakohl, mangold. Die Zusatzsuchen stehen in `katalog/skripte/produkt-suche.js`; für
  diese Zutaten fanden sich in OFF keine Produkte mit vollständigen Nährwerten und Frontbild.
- Ladenzuordnung nur über die Hauptmarke; Marken, die in mehreren Ketten verkauft werden, bleiben `null`.
  `gut & günstig` wird als „Edeka/Netto“ geführt. Einige Marken-Laden-Zuordnungen beruhen auf Allgemeinwissen.
- OFF-Daten sind nutzergepflegt: Produktnamen teils englisch/französisch, Rezepturen können sich geändert haben.
  Einige Gemüse-„Produkte“ sind TK-Ware (z. B. Brokkoli, grüne Bohnen), einzelne Hülsenfrüchte im Glas statt Dose.
- Avocado-KH (8,8 g) stammt aus Angaben, die Ballaststoffe mitzählen (US-Schema) – real eher ~2 g verwertbare KH.
- Erythrit: KH 100 g sind Polyole, praktisch blutzuckerneutral (`hinweis` im Datensatz).

## Neu erzeugen

```
node katalog/skripte/hole-produkte.js        # nutzt Cache katalog/cache/suche/, lädt nur fehlende Bilder
node katalog/skripte/hole-produkte.js --neu  # Suchergebnisse neu abrufen
node katalog/skripte/pruefe-produkte.js      # Validierung
```
Suchbegriffe, Filter und Basiswerte stehen in `katalog/skripte/zutaten-basis.js`; zusätzliche Suchfilter für
nachträglich ergänzte Zutaten in `katalog/skripte/produkt-suche.js` (überschreibt gleiche Keys aus der Basis).
`katalog/package.json` setzt `"type": "commonjs"` nur für diesen Ordner (das Projekt-`package.json` ist ESM).
