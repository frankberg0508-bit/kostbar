// Erzeugt katalog/rezepte.json aus den Rezeptdaten unten.
// Bildfelder (bild, bildAutor, bildLizenz, bildQuelle) einer vorhandenen rezepte.json bleiben erhalten.
// Aufruf: node katalog/skripte/rezepte-erzeugen.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ZIEL = path.join(__dirname, '..', 'rezepte.json');

// Zutat-Helfer: Menge in g, sonst Einheit angeben
const g = (key, menge) => ({ key, menge, einheit: 'g' });
const ml = (key, menge) => ({ key, menge, einheit: 'ml' });
const stk = (key, menge) => ({ key, menge, einheit: 'stk' });
const tl = (key, menge = 1) => ({ key, menge, einheit: 'tl' });
const prise = (key, menge = 1) => ({ key, menge, einheit: 'prise' });

const R = [];
function rezept(r) { R.push(r); }

// ===================================================================
// FRÜHSTÜCK (≤ 35 g KH, ≥ 25 g Eiweiß, ~400–500 kcal)
// ===================================================================
rezept({
  slug: 'quark-beeren-walnuss', titel: 'Quark mit Beeren, Walnüssen und Haferflocken', rolle: 'fruehstueck',
  kategorie: 'Quark', zubereitung_min: 5, portionen: 1,
  zutaten: [g('magerquark', 250), g('beerenmischung_tk', 125), g('walnuesse', 25), g('haferflocken_kernig', 10), g('erythrit', 3), tl('zimt', 1)],
  schritte: [
    'Beeren am Vorabend in einer Schale im Kühlschrank auftauen lassen.',
    'Quark mit Erythrit, Zimt und etwas Beerensaft glatt rühren.',
    'Beeren, Haferflocken und grob gebrochene Walnüsse obenauf geben.'
  ],
  hinweis: 'Der Klassiker aus Woche 1 — gut als Rückfalloption, aber nicht täglich.',
  tags: ['schnell', 'vegetarisch', 'ohne-kochen', 'suess']
});
rezept({
  slug: 'overnight-oats-skyr-himbeer', titel: 'Overnight Oats mit Skyr, Himbeeren und Mandeln', rolle: 'fruehstueck',
  kategorie: 'Haferflocken', zubereitung_min: 5, portionen: 1,
  zutaten: [g('skyr', 250), ml('milch_15', 50), g('haferflocken_kernig', 15), g('chiasamen', 10), g('himbeeren_tk', 90), g('mandeln', 20), g('erythrit', 2), tl('zimt', 1)],
  schritte: [
    'Skyr, Milch, Haferflocken, Chiasamen, Erythrit und Zimt in einem Schraubglas verrühren.',
    'Gefrorene Himbeeren darauf schichten, Glas schließen und über Nacht kalt stellen.',
    'Morgens umrühren und die gehackten Mandeln darüberstreuen.'
  ],
  hinweis: 'Abends ansetzen. Zwei bis drei Gläser halten im Kühlschrank zwei Tage.',
  tags: ['schnell', 'batch', 'vegetarisch', 'ohne-kochen', 'suess']
});
rezept({
  slug: 'ruehrei-vollkornbrot-tomate', titel: 'Rührei mit Kräutern auf Vollkornbrot und Tomate', rolle: 'fruehstueck',
  kategorie: 'Ei', zubereitung_min: 10, portionen: 1,
  zutaten: [stk('ei', 3), ml('milch_15', 30), g('butter', 5), g('vollkornbrot', 60), stk('tomate', 2), g('kraeuter_tk', 5)],
  schritte: [
    'Eier mit Milch, Kräutern, Salz und Pfeffer verquirlen.',
    'Butter in einer beschichteten Pfanne bei mittlerer Hitze schmelzen, Eimasse hineingeben und langsam stocken lassen, dabei schieben.',
    'Brot toasten, Tomaten in Scheiben schneiden und mit dem Rührei anrichten.'
  ],
  hinweis: 'Brot aus dem Gefrierfach direkt toasten. Eine dünne Scheibe genügt.',
  tags: ['schnell', 'vegetarisch', 'herzhaft', 'deutsch']
});
rezept({
  slug: 'omelett-spinat-feta', titel: 'Spinat-Feta-Omelett mit Knäckebrot', rolle: 'fruehstueck',
  kategorie: 'Ei', zubereitung_min: 12, portionen: 1,
  zutaten: [stk('ei', 3), g('spinat', 100), g('feta', 25), stk('zwiebel', 0.5), g('olivenoel', 4), g('vollkornknaecke', 20)],
  schritte: [
    'Zwiebel fein würfeln und im Öl glasig dünsten, Spinat zugeben und zusammenfallen lassen.',
    'Eier mit Pfeffer verquirlen, über das Gemüse gießen und bei kleiner Hitze mit Deckel stocken lassen.',
    'Feta darüberbröseln, Omelett zusammenklappen und mit dem Knäcke servieren.'
  ],
  hinweis: 'Feta ist salzig — kein extra Salz an die Eier.',
  tags: ['schnell', 'vegetarisch', 'herzhaft', 'mediterran']
});
rezept({
  slug: 'huettenkaese-brot-radieschen-ei', titel: 'Hüttenkäse-Brot mit Radieschen, Gurke und Ei', rolle: 'fruehstueck',
  kategorie: 'Brot', zubereitung_min: 10, portionen: 1,
  zutaten: [g('huettenkaese', 200), g('vollkornbrot', 50), g('radieschen', 100), stk('gurke', 0.5), stk('ei', 1), g('leinsamen', 10)],
  schritte: [
    'Ei 9 Minuten kochen, abschrecken und pellen — oder ein vorgekochtes aus dem Kühlschrank nehmen.',
    'Radieschen und Gurke in dünne Scheiben schneiden.',
    'Brot mit der Hälfte des Hüttenkäses bestreichen, Gemüse und Eischeiben darauflegen.',
    'Restlichen Hüttenkäse mit Leinsamen, Salz und Pfeffer als Beilage löffeln.'
  ],
  hinweis: 'Mit Eiern aus dem Sonntags-Vorrat in fünf Minuten fertig.',
  tags: ['schnell', 'vegetarisch', 'herzhaft', 'deutsch']
});
rezept({
  slug: 'skyr-apfel-zimt-bowl', titel: 'Skyr-Bowl mit Apfel, Zimt und Haselnüssen', rolle: 'fruehstueck',
  kategorie: 'Quark', zubereitung_min: 5, portionen: 1,
  zutaten: [g('skyr', 250), stk('apfel', 0.5), g('haferkleie', 15), g('haselnuesse', 20), g('leinsamen', 10), tl('zimt', 1)],
  schritte: [
    'Apfel mit Schale klein würfeln.',
    'Skyr mit Haferkleie und Zimt verrühren und fünf Minuten quellen lassen.',
    'Apfelwürfel, gehackte Haselnüsse und Leinsamen darübergeben.'
  ],
  hinweis: 'Haferkleie sättigt länger als Flocken und lässt den Zucker langsamer steigen.',
  tags: ['schnell', 'vegetarisch', 'ohne-kochen', 'suess']
});
rezept({
  slug: 'quark-hafer-pfannkuchen-beeren', titel: 'Quark-Hafer-Pfannkuchen mit warmen Beeren', rolle: 'fruehstueck',
  kategorie: 'Pfanne', zubereitung_min: 20, portionen: 1,
  zutaten: [stk('ei', 2), g('magerquark', 150), g('haferflocken_kernig', 20), g('rapsoel', 5), g('beerenmischung_tk', 100), g('erythrit', 2), tl('zimt', 1)],
  schritte: [
    'Haferflocken im Mixer fein mahlen, mit Eiern, Quark, Zimt und einer Prise Salz zu einem dicken Teig verrühren.',
    'Öl in einer beschichteten Pfanne erhitzen und aus dem Teig drei kleine Pfannkuchen backen, je Seite etwa 2 Minuten.',
    'Beeren mit Erythrit in einem kleinen Topf erwärmen, bis sie Saft ziehen, und über die Pfannkuchen geben.'
  ],
  hinweis: 'Wochenend-Frühstück. Kein Mehl, kein Zucker — die Bindung kommt aus Ei und Quark.',
  tags: ['vegetarisch', 'suess', 'wochenende']
});
rezept({
  slug: 'harzer-roggenbrot-zwiebel', titel: 'Harzer Käse auf Roggenbrot mit Zwiebel und Gurke', rolle: 'fruehstueck',
  kategorie: 'Brot', zubereitung_min: 5, portionen: 1,
  zutaten: [g('roggenbrot', 60), g('butter', 5), g('harzer', 100), stk('zwiebel', 0.5), stk('gurke', 0.5), g('walnuesse', 15)],
  schritte: [
    'Brot dünn mit Butter bestreichen.',
    'Harzer in Scheiben schneiden und auflegen, Zwiebel in feine Ringe schneiden und darüber verteilen.',
    'Mit Pfeffer würzen, Gurkenscheiben und Walnüsse dazu essen.'
  ],
  hinweis: 'Harzer hat fast kein Fett, aber viel Eiweiß. Geruch lieber nicht vor dem Büro.',
  tags: ['schnell', 'vegetarisch', 'ohne-kochen', 'herzhaft', 'deutsch']
});
rezept({
  slug: 'forelle-knaecke-gurke', titel: 'Räucherforelle auf Knäcke mit Frischkäse und Gurke', rolle: 'fruehstueck',
  kategorie: 'Fisch', zubereitung_min: 8, portionen: 1,
  zutaten: [g('vollkornknaecke', 30), g('koerniger_frischkaese', 100), g('forelle', 80), stk('gurke', 0.5), stk('ei', 1), stk('zitrone', 0.25), g('kraeuter_tk', 5)],
  schritte: [
    'Frischkäse mit Kräutern und einem Spritzer Zitrone verrühren.',
    'Knäckescheiben damit bestreichen, Forelle zerzupfen und darauflegen.',
    'Gurke in Scheiben schneiden, ein vorgekochtes Ei halbieren und beides dazulegen.'
  ],
  hinweis: 'Geräucherte Forellenfilets halten verschlossen gut eine Woche.',
  tags: ['schnell', 'ohne-kochen', 'herzhaft', 'fisch']
});
rezept({
  slug: 'shakshuka-feta', titel: 'Shakshuka mit Paprika und Feta', rolle: 'fruehstueck',
  kategorie: 'Ei', zubereitung_min: 25, portionen: 1,
  zutaten: [stk('ei', 3), g('tomaten_passiert', 200), stk('paprika', 1), stk('zwiebel', 0.5), stk('knoblauch', 1), g('olivenoel', 3), g('feta', 15), tl('paprikapulver', 1), tl('kreuzkuemmel', 0.5)],
  schritte: [
    'Zwiebel, Knoblauch und Paprika klein schneiden und im Öl 5 Minuten anbraten.',
    'Paprikapulver und Kreuzkümmel kurz mitrösten, passierte Tomaten zugeben und 8 Minuten einkochen lassen.',
    'Drei Mulden in die Soße drücken, Eier hineinschlagen und mit Deckel 6 bis 8 Minuten garen.',
    'Mit zerbröseltem Feta bestreuen und direkt aus der Pfanne essen.'
  ],
  hinweis: 'Ohne Brot — die Soße ist sättigend genug. Passierte Tomaten ohne Zuckerzusatz kaufen.',
  tags: ['vegetarisch', 'herzhaft', 'orientalisch', 'wochenende']
});
rezept({
  slug: 'chia-quark-kakao', titel: 'Kakao-Chia-Quark mit Himbeeren', rolle: 'fruehstueck',
  kategorie: 'Quark', zubereitung_min: 5, portionen: 1,
  zutaten: [g('chiasamen', 25), ml('milch_15', 200), g('magerquark', 150), g('kakao', 5), g('erythrit', 10), g('himbeeren_tk', 80), g('mandeln', 10)],
  schritte: [
    'Chiasamen mit Milch, Kakao und Erythrit verrühren, nach 5 Minuten noch einmal umrühren und über Nacht kalt stellen.',
    'Morgens den Quark unterziehen.',
    'Himbeeren und gehackte Mandeln obenauf geben.'
  ],
  hinweis: 'Schmeckt nach Schokopudding, ohne Zucker. Backkakao ohne Zuckerzusatz verwenden.',
  tags: ['schnell', 'batch', 'vegetarisch', 'ohne-kochen', 'suess']
});
rezept({
  slug: 'protein-porridge-heidelbeeren', titel: 'Warmes Porridge mit Skyr, Heidelbeeren und Walnüssen', rolle: 'fruehstueck',
  kategorie: 'Haferflocken', zubereitung_min: 10, portionen: 1,
  zutaten: [g('haferflocken_kernig', 20), ml('milch_15', 100), g('skyr', 200), g('heidelbeeren_tk', 50), g('walnuesse', 20), tl('zimt', 1)],
  schritte: [
    'Haferflocken mit Milch, 80 ml Wasser und einer Prise Salz aufkochen und bei kleiner Hitze 4 Minuten quellen lassen.',
    'Vom Herd nehmen, Skyr und Zimt einrühren.',
    'Heidelbeeren unterheben (sie tauen in der Wärme an) und Walnüsse darüberstreuen.'
  ],
  hinweis: 'Skyr erst nach dem Kochen einrühren, sonst flockt er aus.',
  tags: ['schnell', 'vegetarisch', 'suess']
});
rezept({
  slug: 'avocado-ei-brot', titel: 'Avocado-Brot mit pochiertem Ei und Hüttenkäse', rolle: 'fruehstueck',
  kategorie: 'Brot', zubereitung_min: 12, portionen: 1,
  zutaten: [g('vollkornbrot', 50), stk('avocado', 0.5), stk('ei', 2), g('huettenkaese', 50), stk('tomate', 1), stk('zitrone', 0.25)],
  schritte: [
    'Wasser mit einem Schuss Essig zum Sieden bringen, Eier einzeln hineingleiten lassen und 3 bis 4 Minuten ziehen lassen.',
    'Avocado mit Zitronensaft, Salz und Pfeffer zerdrücken und auf das getoastete Brot streichen.',
    'Hüttenkäse und Tomatenscheiben darauflegen, Eier obenauf setzen.'
  ],
  hinweis: 'Die zweite Avocadohälfte mit Kern und Zitrone abgedeckt kühlen — für den nächsten Tag.',
  tags: ['schnell', 'vegetarisch', 'herzhaft']
});
rezept({
  slug: 'huettenkaese-erdbeer-mandel', titel: 'Hüttenkäse mit Erdbeeren und Mandeln', rolle: 'fruehstueck',
  kategorie: 'Quark', zubereitung_min: 5, portionen: 1,
  zutaten: [g('huettenkaese', 200), g('erdbeeren', 150), g('mandeln', 20), g('leinsamen', 10), g('erythrit', 5)],
  schritte: [
    'Erdbeeren waschen, vierteln und mit Erythrit kurz durchziehen lassen.',
    'Hüttenkäse in eine Schale geben, Erdbeeren darauf verteilen.',
    'Gehackte Mandeln und Leinsamen darüberstreuen.'
  ],
  hinweis: 'Außerhalb der Saison TK-Erdbeeren am Vorabend auftauen.',
  tags: ['schnell', 'vegetarisch', 'ohne-kochen', 'suess']
});
rezept({
  slug: 'caprese-brot-ei', titel: 'Tomate-Mozzarella-Brot mit Rucola und Ei', rolle: 'fruehstueck',
  kategorie: 'Brot', zubereitung_min: 10, portionen: 1,
  zutaten: [g('vollkornbrot', 50), g('mozzarella_light', 80), stk('tomate', 1), stk('ei', 2), g('rucola', 20), g('olivenoel', 3), g('kraeuter_tk', 3)],
  schritte: [
    'Eier 9 Minuten hart kochen oder vorgekochte nehmen, in Scheiben schneiden.',
    'Brot toasten, mit Rucola belegen, darauf Tomaten- und Mozzarellascheiben.',
    'Mit wenigen Tropfen Öl, Kräutern, Salz und Pfeffer abschmecken, Eier dazulegen.'
  ],
  hinweis: 'Mozzarella light nehmen — normaler hat fast doppelt so viel Fett.',
  tags: ['schnell', 'vegetarisch', 'herzhaft', 'mediterran']
});
rezept({
  slug: 'tzatziki-quark-knaecke', titel: 'Tzatziki-Quark mit Knäcke und Ei', rolle: 'fruehstueck',
  kategorie: 'Quark', zubereitung_min: 10, portionen: 1,
  zutaten: [g('magerquark', 200), g('naturjoghurt_15', 50), stk('gurke', 0.5), stk('knoblauch', 1), g('olivenoel', 5), g('vollkornknaecke', 30), stk('ei', 1)],
  schritte: [
    'Gurke grob raspeln, mit etwas Salz mischen und nach 2 Minuten kräftig ausdrücken.',
    'Quark mit Joghurt, gepresstem Knoblauch, Öl und der Gurke verrühren, mit Pfeffer abschmecken.',
    'Mit Knäckebrot und einem halbierten, vorgekochten Ei essen.'
  ],
  hinweis: 'Herzhafte Abwechslung zum süßen Quark. Am Vorabend gemacht, schmeckt es kräftiger.',
  tags: ['schnell', 'vegetarisch', 'ohne-kochen', 'herzhaft', 'mediterran']
});
rezept({
  slug: 'bauernfruehstueck-leicht', titel: 'Leichtes Bauernfrühstück mit Paprika', rolle: 'fruehstueck',
  kategorie: 'Pfanne', zubereitung_min: 20, portionen: 1,
  zutaten: [g('kartoffeln', 120), stk('ei', 3), stk('zwiebel', 0.5), stk('paprika', 0.5), g('olivenoel', 5), g('kraeuter_tk', 5)],
  schritte: [
    'Vorgekochte, kalte Kartoffeln in Scheiben schneiden, Zwiebel und Paprika würfeln.',
    'Kartoffeln im Öl 6 Minuten goldbraun braten, Zwiebel und Paprika 3 Minuten mitbraten.',
    'Eier mit Kräutern, Salz und Pfeffer verquirlen, darübergießen und bei kleiner Hitze stocken lassen.'
  ],
  hinweis: 'Kartoffeln am Vortag kochen und kalt stellen — resistente Stärke, flacherer Anstieg. Kein Speck.',
  tags: ['vegetarisch', 'herzhaft', 'deutsch', 'wochenende']
});
rezept({
  slug: 'quark-hafer-kuechlein-ofen', titel: 'Quark-Hafer-Küchlein mit Beeren aus dem Ofen', rolle: 'fruehstueck',
  kategorie: 'Ofen', zubereitung_min: 40, portionen: 3,
  zutaten: [stk('ei', 4), g('magerquark', 250), g('haferkleie', 70), g('haferflocken_kernig', 20), g('beerenmischung_tk', 200), g('walnuesse', 30), g('erythrit', 10), tl('zimt', 2)],
  schritte: [
    'Ofen auf 180 °C Ober-/Unterhitze vorheizen, ein Muffinblech mit 6 Papierförmchen auslegen.',
    'Eier, Quark, Erythrit und Zimt glatt rühren, Haferkleie und Haferflocken unterrühren.',
    'Gefrorene Beeren und gehackte Walnüsse unterheben, Teig auf die Förmchen verteilen.',
    'Etwa 25 Minuten backen, bis sie fest sind. Abkühlen lassen und je zwei Stück als Portion einpacken.'
  ],
  hinweis: 'Batch für drei Morgen. Halten im Kühlschrank vier Tage, lassen sich einfrieren. Am besten mit einem Klecks Skyr.',
  tags: ['batch', 'vegetarisch', 'suess']
});
rezept({
  slug: 'erdnuss-apfel-quark', titel: 'Apfel-Zimt-Quark mit gerösteten Erdnüssen', rolle: 'fruehstueck',
  kategorie: 'Quark', zubereitung_min: 7, portionen: 1,
  zutaten: [g('magerquark', 250), stk('apfel', 0.5), g('erdnuesse', 20), g('haferkleie', 10), g('leinsamen', 10), tl('zimt', 1), g('erythrit', 5)],
  schritte: [
    'Erdnüsse in einer trockenen Pfanne 2 Minuten rösten und grob hacken.',
    'Apfel mit Schale reiben und mit Quark, Haferkleie, Zimt und Erythrit verrühren.',
    'Erdnüsse und Leinsamen darüberstreuen.'
  ],
  hinweis: 'Ungesalzene Erdnüsse nehmen. Gerieben verteilt sich der halbe Apfel gut im Quark.',
  tags: ['schnell', 'vegetarisch', 'suess']
});
rezept({
  slug: 'pilz-lauch-ruehrei-roggenbrot', titel: 'Pilz-Lauch-Rührei auf Roggenbrot', rolle: 'fruehstueck',
  kategorie: 'Ei', zubereitung_min: 15, portionen: 1,
  zutaten: [stk('ei', 3), g('champignons', 150), g('lauch', 80), g('roggenbrot', 40), g('rapsoel', 3), g('koerniger_frischkaese', 50)],
  schritte: [
    'Champignons in Scheiben, Lauch in feine Ringe schneiden und im Öl 5 Minuten braten.',
    'Eier mit Salz und Pfeffer verquirlen, zum Gemüse geben und unter Rühren stocken lassen.',
    'Brot mit dem Frischkäse bestreichen und das Rührei darauf anrichten.'
  ],
  hinweis: 'Gemüse am Vorabend schneiden, dann sind es morgens 8 Minuten.',
  tags: ['schnell', 'vegetarisch', 'herzhaft', 'deutsch']
});

// ===================================================================
// MITTAG (~600–700 kcal; für Tage ohne Meyer-Menü und Wochenende)
// ===================================================================
rezept({
  slug: 'linsen-dal-spinat-reis', titel: 'Rotes Linsen-Dal mit Spinat und Vollkornreis', rolle: 'mittag',
  kategorie: 'Eintopf', zubereitung_min: 40, portionen: 4,
  zutaten: [g('linsen_rot', 250), g('vollkornreis', 160), stk('zwiebel', 2), stk('knoblauch', 3), g('ingwer', 20), g('tomaten_passiert', 400), g('spinat', 300), g('rapsoel', 30), g('naturjoghurt_15', 300), g('mandeln', 40), tl('currypulver', 2), tl('kreuzkuemmel', 1)],
  schritte: [
    'Reis nach Packung garen (etwa 30 Minuten), abgießen und auskühlen lassen.',
    'Zwiebeln, Knoblauch und Ingwer fein hacken und im Öl 4 Minuten anschwitzen, Curry und Kreuzkümmel kurz mitrösten.',
    'Gewaschene Linsen, passierte Tomaten und 700 ml Wasser zugeben und 15 Minuten köcheln, bis die Linsen zerfallen.',
    'Spinat unterrühren, salzen. Mit je einem Klecks Joghurt und gehackten Mandeln auf dem Reis servieren.'
  ],
  hinweis: 'Batch für vier Mahlzeiten, hält vier Tage. Reis am Vortag kochen und kalt stellen, Portion bei 40 g roh lassen.',
  tags: ['batch', 'vegetarisch', 'orientalisch', 'herzhaft']
});
rezept({
  slug: 'haehnchen-gemuese-bratreis', titel: 'Hähnchen-Gemüse-Bratreis mit Erdnüssen', rolle: 'mittag',
  kategorie: 'Pfanne', zubereitung_min: 25, portionen: 2,
  zutaten: [g('haehnchenbrust', 300), g('vollkornreis', 120), g('brokkoli', 300), stk('paprika', 1), g('moehren', 100), g('ingwer', 10), stk('knoblauch', 2), ml('sojasauce', 30), g('rapsoel', 15), g('erdnuesse', 20)],
  schritte: [
    'Hähnchen in Streifen, Brokkoli in kleine Röschen, Paprika und Möhren in feine Stifte schneiden.',
    'Hähnchen im heißen Öl 4 Minuten scharf anbraten und herausnehmen.',
    'Gemüse mit Ingwer und Knoblauch 5 Minuten unter Rühren braten, den kalten Reis zugeben und 3 Minuten mitbraten.',
    'Hähnchen und Sojasauce untermischen, mit gehackten Erdnüssen bestreuen.'
  ],
  hinweis: 'Den Reis am Vortag kochen und kalt stellen — nur so wird Bratreis locker, und die Stärke wirkt flacher.',
  tags: ['asiatisch', 'herzhaft', 'batch']
});
rezept({
  slug: 'vollkornnudeln-thunfisch-zucchini', titel: 'Vollkornnudeln mit Thunfisch-Tomatensoße, Zucchini und Feta', rolle: 'mittag',
  kategorie: 'Nudeln', zubereitung_min: 25, portionen: 2,
  zutaten: [g('vollkornnudeln', 140), g('thunfisch_saft', 260), g('tomaten_passiert', 400), g('zucchini', 300), stk('zwiebel', 1), stk('knoblauch', 2), g('olivenoel', 15), g('feta', 60), g('kraeuter_tk', 10)],
  schritte: [
    'Nudeln in Salzwasser bissfest kochen.',
    'Zwiebel und Knoblauch würfeln, Zucchini in Halbmonde schneiden und alles im Öl 5 Minuten braten.',
    'Passierte Tomaten und Kräuter zugeben, 8 Minuten köcheln, dann den abgetropften Thunfisch unterheben.',
    'Nudeln untermischen und mit zerbröseltem Feta servieren.'
  ],
  hinweis: 'Nudeln al dente — weich gekochte treiben den Blutzucker schneller. 70 g roh je Portion, nicht mehr.',
  tags: ['mediterran', 'herzhaft', 'fisch']
});
rezept({
  slug: 'pellkartoffeln-kraeuterquark', titel: 'Pellkartoffeln mit Kräuterquark und Gurkensalat', rolle: 'mittag',
  kategorie: 'Kartoffel', zubereitung_min: 15, portionen: 1,
  zutaten: [g('kartoffeln', 300), g('magerquark', 250), g('kraeuter_tk', 15), g('olivenoel', 10), stk('gurke', 0.5), g('radieschen', 50), g('leinsamen', 10), stk('ei', 1), ml('essig', 10)],
  schritte: [
    'Quark mit Kräutern, der Hälfte des Öls, Salz und Pfeffer glatt rühren, Leinsamen unterrühren.',
    'Gurke und Radieschen hobeln, mit Essig, restlichem Öl, Salz und Pfeffer anmachen.',
    'Vorgekochte Kartoffeln mit Schale halbieren und mit Quark, Salat und einem halbierten Ei servieren.'
  ],
  hinweis: 'Kartoffeln am Vortag kochen und kalt stellen; zum Essen höchstens kurz erwärmen. Mit Batch-Kartoffeln in 15 Minuten fertig.',
  tags: ['schnell', 'vegetarisch', 'deutsch', 'herzhaft']
});
rezept({
  slug: 'puten-chili-kidneybohnen', titel: 'Puten-Chili mit Kidneybohnen und Vollkornreis', rolle: 'mittag',
  kategorie: 'Eintopf', zubereitung_min: 45, portionen: 4,
  zutaten: [g('putenhack', 500), g('kidneybohnen_dose', 500), g('tomaten_passiert', 500), stk('paprika', 2), stk('zwiebel', 2), stk('knoblauch', 3), g('tomatenmark', 30), g('rapsoel', 15), g('vollkornreis', 160), g('naturjoghurt_15', 200), tl('paprikapulver', 2), tl('kreuzkuemmel', 1)],
  schritte: [
    'Reis nach Packung garen und abkühlen lassen.',
    'Zwiebeln und Knoblauch würfeln, im Öl anschwitzen, Hack zugeben und krümelig braten.',
    'Tomatenmark, Paprikapulver und Kreuzkümmel 1 Minute mitrösten, gewürfelte Paprika, passierte Tomaten und 200 ml Wasser zugeben.',
    'Abgespülte Bohnen zufügen und 20 Minuten offen köcheln lassen. Mit Reis und je einem Klecks Joghurt servieren.'
  ],
  hinweis: 'Batch für vier Portionen, lässt sich portionsweise einfrieren. Kein Fertig-Chili-Mix (enthält oft Zucker).',
  tags: ['batch', 'herzhaft']
});
rezept({
  slug: 'kichererbsen-feta-salat-brot', titel: 'Kichererbsen-Salat mit Feta, Gemüse und Brot', rolle: 'mittag',
  kategorie: 'Salat', zubereitung_min: 15, portionen: 1,
  zutaten: [g('kichererbsen_dose', 200), g('feta', 50), stk('gurke', 0.5), g('cherrytomaten', 150), stk('paprika', 0.5), stk('zwiebel', 0.25), g('olivenoel', 10), stk('zitrone', 0.5), g('vollkornbrot', 50), tl('kreuzkuemmel', 0.5)],
  schritte: [
    'Kichererbsen abspülen und gut abtropfen lassen.',
    'Gurke, Tomaten, Paprika und Zwiebel klein schneiden und mit den Kichererbsen mischen.',
    'Mit Zitronensaft, Öl, Kreuzkümmel, Salz und Pfeffer anmachen, Feta darüberbröseln. Brot dazu.'
  ],
  hinweis: 'Lässt sich morgens in die Dose packen — Dressing getrennt mitnehmen.',
  tags: ['schnell', 'vegetarisch', 'ohne-kochen', 'orientalisch', 'mediterran']
});
rezept({
  slug: 'ofenlachs-kartoffeln-bohnen', titel: 'Ofenlachs mit Kartoffeln und grünen Bohnen', rolle: 'mittag',
  kategorie: 'Ofen', zubereitung_min: 35, portionen: 1,
  zutaten: [g('lachs', 150), g('kartoffeln', 250), g('gruene_bohnen', 200), g('olivenoel', 5), stk('zitrone', 0.25), stk('knoblauch', 1), g('kraeuter_tk', 5)],
  schritte: [
    'Ofen auf 200 °C vorheizen. Kartoffeln mit Schale vierteln, mit der Hälfte des Öls und Salz aufs Blech geben, 15 Minuten backen.',
    'Lachs mit Zitronenscheiben, Knoblauch und Kräutern belegen und zu den Kartoffeln legen, weitere 12 Minuten garen.',
    'Bohnen in Salzwasser 8 Minuten kochen, mit dem restlichen Öl schwenken und dazu servieren.'
  ],
  hinweis: 'Gut für den Sonntag. Lachs liefert Omega-3; die Haut kann mitgegessen werden.',
  tags: ['fisch', 'wochenende', 'herzhaft']
});
rezept({
  slug: 'linseneintopf-pute', titel: 'Linseneintopf mit Pute, Möhren und Lauch', rolle: 'mittag',
  kategorie: 'Suppe', zubereitung_min: 40, portionen: 4,
  zutaten: [g('linsen_dose', 800), g('kartoffeln', 400), g('moehren', 300), g('lauch', 300), stk('zwiebel', 1), g('putenbrust', 300), g('gemuesebruehe', 20), g('rapsoel', 40), ml('essig', 30), tl('senf', 2), g('vollkornbrot', 160)],
  schritte: [
    'Zwiebel, Möhren und Kartoffeln würfeln, Lauch in Ringe schneiden, Pute in kleine Würfel.',
    'Pute im Öl rundum anbraten, herausnehmen. Zwiebel, Möhren und Lauch im Bratfett 4 Minuten dünsten.',
    'Kartoffeln zugeben, mit 1 l Wasser und 20 g Brühpulver aufgießen und 15 Minuten köcheln. Abgespülte Linsen und Pute zufügen, 5 Minuten ziehen lassen.',
    'Mit Essig, Senf, Salz und Pfeffer säuerlich abschmecken. Je Portion eine Scheibe Brot dazu.'
  ],
  hinweis: 'Batch für vier Tage. Schmeckt aufgewärmt besser; Kartoffeln im Eintopf am Vortag gekocht sind günstiger.',
  tags: ['batch', 'deutsch', 'herzhaft']
});
rezept({
  slug: 'vollkorn-bolognese-pute-linsen', titel: 'Vollkorn-Spaghetti mit Puten-Linsen-Bolognese', rolle: 'mittag',
  kategorie: 'Nudeln', zubereitung_min: 35, portionen: 2,
  zutaten: [g('vollkornnudeln', 140), g('putenhack', 200), g('linsen_rot', 40), g('tomaten_passiert', 400), stk('zwiebel', 1), g('moehren', 100), stk('knoblauch', 2), g('olivenoel', 10), g('tomatenmark', 20), g('kraeuter_tk', 10)],
  schritte: [
    'Zwiebel, Möhre und Knoblauch fein würfeln, im Öl 4 Minuten anschwitzen.',
    'Hack zugeben und krümelig braten, Tomatenmark 1 Minute mitrösten.',
    'Passierte Tomaten, rote Linsen, Kräuter und 150 ml Wasser zugeben und 20 Minuten köcheln.',
    'Nudeln bissfest kochen und mit der Soße servieren.'
  ],
  hinweis: 'Die roten Linsen machen die Soße sämig und bringen Ballaststoffe. Nudelportion 70 g roh.',
  tags: ['mediterran', 'herzhaft', 'batch']
});

// ===================================================================
// ABEND (~500–650 kcal)
// ===================================================================
rezept({
  slug: 'salat-thunfisch-ei-brot', titel: 'Großer Salat mit Thunfisch, Ei und Vollkornbrot', rolle: 'abend',
  kategorie: 'Salat', zubereitung_min: 10, portionen: 1,
  zutaten: [g('kopfsalat', 150), stk('gurke', 0.5), stk('tomate', 2), g('thunfisch_saft', 130), stk('ei', 1), g('olivenoel', 10), ml('essig', 10), g('vollkornbrot', 70)],
  schritte: [
    'Salat waschen und zupfen, Gurke und Tomaten schneiden.',
    'Dressing aus Öl, Essig, Salz und Pfeffer anrühren und mit dem Salat mischen.',
    'Abgetropften Thunfisch und ein halbiertes, vorgekochtes Ei darauf, Brot dazu.'
  ],
  hinweis: 'Thunfisch im eigenen Saft, nicht in Öl. Nie Fertigdressing.',
  tags: ['schnell', 'ohne-kochen', 'fisch', 'herzhaft']
});
rezept({
  slug: 'haehnchen-kartoffel-brokkoli-blech', titel: 'Hähnchen-Kartoffel-Blech mit Brokkoli', rolle: 'abend',
  kategorie: 'Ofen', zubereitung_min: 40, portionen: 1,
  zutaten: [g('haehnchenbrust', 150), g('kartoffeln', 200), g('brokkoli', 250), stk('paprika', 0.5), g('olivenoel', 10), stk('knoblauch', 1), tl('paprikapulver', 1)],
  schritte: [
    'Ofen auf 200 °C vorheizen. Kartoffeln mit Schale würfeln, mit der Hälfte des Öls, Salz und Paprikapulver mischen und 15 Minuten backen.',
    'Hähnchen in große Würfel, Brokkoli in Röschen, Paprika in Streifen schneiden, mit Knoblauch und restlichem Öl mischen.',
    'Alles aufs Blech geben und weitere 18 Minuten garen, bis das Hähnchen durch ist.'
  ],
  hinweis: 'Ein Blech, wenig Abwasch. Doppelte Menge machen und am nächsten Tag kalt als Salat essen.',
  tags: ['herzhaft', 'batch']
});
rezept({
  slug: 'lachs-spinat-kartoffeln', titel: 'Gebratener Lachs mit Knoblauchspinat und Kartoffeln', rolle: 'abend',
  kategorie: 'Pfanne', zubereitung_min: 20, portionen: 1,
  zutaten: [g('lachs', 125), g('kartoffeln', 200), g('spinat', 200), stk('knoblauch', 1), stk('zitrone', 0.25), g('olivenoel', 5)],
  schritte: [
    'Vorgekochte Kartoffeln in Scheiben schneiden und in einer Pfanne ohne Fett anrösten, beiseitestellen.',
    'Lachs mit der Hautseite nach unten im Öl 4 Minuten braten, wenden und 2 Minuten fertig garen.',
    'Lachs herausnehmen, Knoblauch und Spinat in die Pfanne geben, zusammenfallen lassen und mit Zitrone, Salz und Pfeffer würzen.'
  ],
  hinweis: 'Kartoffeln am Vortag kochen und kalt stellen. TK-Lachs über Nacht im Kühlschrank auftauen.',
  tags: ['fisch', 'herzhaft']
});
rezept({
  slug: 'puten-gemuesepfanne-kichererbsen', titel: 'Puten-Gemüsepfanne mit Paprika, Zucchini und Kichererbsen', rolle: 'abend',
  kategorie: 'Pfanne', zubereitung_min: 20, portionen: 1,
  zutaten: [g('putenbrust', 150), stk('paprika', 1), g('zucchini', 200), stk('zwiebel', 1), g('kichererbsen_dose', 120), g('olivenoel', 10), tl('paprikapulver', 1), tl('kreuzkuemmel', 0.5)],
  schritte: [
    'Pute in Streifen schneiden, Paprika, Zucchini und Zwiebel in mundgerechte Stücke.',
    'Pute im heißen Öl 4 Minuten anbraten, mit Paprikapulver würzen und herausnehmen.',
    'Gemüse 6 Minuten braten, abgespülte Kichererbsen und Kreuzkümmel zugeben, 2 Minuten mitbraten.',
    'Pute wieder untermischen und mit Salz und Pfeffer abschmecken.'
  ],
  hinweis: 'Kichererbsen ersetzen hier Reis — weniger Anstieg, mehr Eiweiß.',
  tags: ['herzhaft', 'orientalisch']
});
rezept({
  slug: 'garnelen-zucchini-vollkornnudeln', titel: 'Knoblauch-Garnelen mit Zucchini und Vollkornnudeln', rolle: 'abend',
  kategorie: 'Nudeln', zubereitung_min: 20, portionen: 1,
  zutaten: [g('garnelen', 150), g('vollkornnudeln', 60), g('zucchini', 250), g('cherrytomaten', 150), stk('knoblauch', 2), g('olivenoel', 15), stk('zitrone', 0.25), g('kraeuter_tk', 5)],
  schritte: [
    'Nudeln bissfest kochen. Zucchini in Halbmonde schneiden, Tomaten halbieren.',
    'Garnelen mit Knoblauch im Öl 2 Minuten je Seite braten und herausnehmen.',
    'Zucchini 4 Minuten braten, Tomaten 1 Minute mitschwenken.',
    'Nudeln und Garnelen untermischen, mit Zitronensaft, Kräutern, Salz und Pfeffer abschmecken.'
  ],
  hinweis: 'TK-Garnelen in kaltem Wasser in 10 Minuten aufgetaut. Nudelportion 60 g roh.',
  tags: ['mediterran', 'fisch', 'herzhaft']
});
rezept({
  slug: 'gemuese-frittata-feta-kartoffel', titel: 'Gemüse-Frittata mit Kartoffeln und Feta', rolle: 'abend',
  kategorie: 'Ei', zubereitung_min: 25, portionen: 1,
  zutaten: [stk('ei', 3), g('kartoffeln', 150), g('zucchini', 150), stk('paprika', 0.5), g('feta', 40), g('olivenoel', 5), g('kraeuter_tk', 5)],
  schritte: [
    'Vorgekochte Kartoffeln in Scheiben, Zucchini und Paprika in Würfel schneiden.',
    'Alles in einer ofenfesten Pfanne im Öl 6 Minuten anbraten.',
    'Eier mit Kräutern und Pfeffer verquirlen, darübergießen, Feta darauf verteilen.',
    'Bei kleiner Hitze 5 Minuten stocken lassen, dann 5 Minuten unter den Backofengrill oder mit Deckel fertig garen.'
  ],
  hinweis: 'Schmeckt auch am nächsten Tag kalt. Kartoffeln am Vortag kochen und kalt stellen.',
  tags: ['vegetarisch', 'mediterran', 'herzhaft']
});
rezept({
  slug: 'hering-apfel-joghurt-kartoffeln', titel: 'Hering in Apfel-Joghurt-Soße mit Pellkartoffeln', rolle: 'abend',
  kategorie: 'Fisch', zubereitung_min: 15, portionen: 1,
  zutaten: [g('hering', 120), g('kartoffeln', 200), g('naturjoghurt_15', 100), stk('apfel', 0.5), stk('zwiebel', 0.5), stk('gurke', 0.25), g('kraeuter_tk', 5)],
  schritte: [
    'Apfel, Zwiebel und Gurke klein würfeln.',
    'Mit Joghurt und Kräutern verrühren, mit Salz und Pfeffer abschmecken.',
    'Heringsfilets in mundgerechte Stücke schneiden und unterheben. Mit den Kartoffeln servieren.'
  ],
  hinweis: 'Hausfrauen-Art ohne Sahne und Mayo. Kartoffeln vom Vortag, kalt oder lauwarm.',
  tags: ['schnell', 'fisch', 'deutsch', 'herzhaft']
});
rezept({
  slug: 'kichererbsen-spinat-curry', titel: 'Kichererbsen-Spinat-Curry mit Skyr', rolle: 'abend',
  kategorie: 'Pfanne', zubereitung_min: 20, portionen: 1,
  zutaten: [g('kichererbsen_dose', 200), g('spinat', 200), g('tomaten_passiert', 150), stk('zwiebel', 1), stk('knoblauch', 1), g('ingwer', 5), g('rapsoel', 10), g('skyr', 150), tl('currypulver', 1)],
  schritte: [
    'Zwiebel, Knoblauch und Ingwer fein hacken und im Öl 3 Minuten anschwitzen, Curry kurz mitrösten.',
    'Passierte Tomaten und abgespülte Kichererbsen zugeben und 8 Minuten köcheln.',
    'Spinat unterrühren, bis er zusammenfällt, salzen.',
    'Vom Herd nehmen und den Skyr als dicken Klecks obenauf geben.'
  ],
  hinweis: 'Skyr nicht mitkochen. Ohne Reis — die Kichererbsen sind die Beilage.',
  tags: ['vegetarisch', 'orientalisch', 'herzhaft']
});
rezept({
  slug: 'puten-krautpfanne-kartoffeln', titel: 'Krautpfanne mit Putenhack und Kartoffeln', rolle: 'abend',
  kategorie: 'Pfanne', zubereitung_min: 25, portionen: 1,
  zutaten: [g('putenhack', 150), g('weisskohl', 300), stk('zwiebel', 1), g('kartoffeln', 150), g('rapsoel', 10), tl('paprikapulver', 1), ml('essig', 10)],
  schritte: [
    'Weißkohl in feine Streifen, Zwiebel in Würfel, vorgekochte Kartoffeln in Scheiben schneiden.',
    'Hack im Öl krümelig braten, Zwiebel zugeben.',
    'Kohl dazugeben und 10 Minuten unter Wenden braten, bis er weich ist, Kartoffeln 3 Minuten mitbraten.',
    'Mit Paprikapulver, Essig, Salz und Pfeffer abschmecken.'
  ],
  hinweis: 'Kohl bläht manche — dann einen Teil durch Zucchini ersetzen. Kartoffeln vom Vortag.',
  tags: ['deutsch', 'herzhaft', 'batch']
});
rezept({
  slug: 'linsensalat-feta-rucola', titel: 'Linsensalat mit Feta, Rucola und Walnüssen', rolle: 'abend',
  kategorie: 'Salat', zubereitung_min: 10, portionen: 1,
  zutaten: [g('linsen_dose', 200), g('feta', 50), g('rucola', 50), g('cherrytomaten', 150), stk('zwiebel', 0.5), g('olivenoel', 10), ml('essig', 10), tl('senf', 1), g('walnuesse', 10)],
  schritte: [
    'Linsen abspülen und abtropfen lassen.',
    'Zwiebel fein würfeln, Tomaten halbieren, Rucola grob zupfen.',
    'Dressing aus Öl, Essig, Senf, Salz und Pfeffer rühren, alles mischen und Feta und Walnüsse darüberbröseln.'
  ],
  hinweis: 'Fünf-Minuten-Abendessen ohne Herd. Hält in der Dose bis zum nächsten Mittag.',
  tags: ['schnell', 'vegetarisch', 'ohne-kochen', 'mediterran']
});
rezept({
  slug: 'haehnchen-curry-blumenkohl-erbsen', titel: 'Hähnchen-Curry mit Blumenkohl und Erbsen', rolle: 'abend',
  kategorie: 'Pfanne', zubereitung_min: 30, portionen: 1,
  zutaten: [g('haehnchenbrust', 150), g('blumenkohl', 250), g('erbsen_tk', 80), stk('zwiebel', 0.5), g('naturjoghurt_15', 100), g('rapsoel', 10), g('vollkornreis', 40), tl('currypulver', 1), g('ingwer', 5)],
  schritte: [
    'Reis garen oder vorgekochten kalten Reis verwenden.',
    'Hähnchen würfeln und im Öl anbraten, Zwiebel und Ingwer zugeben, Curry kurz mitrösten.',
    'Blumenkohlröschen und 100 ml Wasser zugeben, zugedeckt 8 Minuten garen, Erbsen 2 Minuten mitgaren.',
    'Vom Herd nehmen, Joghurt unterrühren und mit dem Reis servieren.'
  ],
  hinweis: 'Joghurt erst am Ende einrühren, damit er nicht gerinnt. Reis am Vortag kochen, Portion 40 g roh.',
  tags: ['asiatisch', 'herzhaft']
});
rezept({
  slug: 'forelle-kartoffeln-gurkensalat', titel: 'Räucherforelle mit Kartoffeln und Gurken-Dill-Salat', rolle: 'abend',
  kategorie: 'Fisch', zubereitung_min: 12, portionen: 1,
  zutaten: [g('forelle', 125), g('kartoffeln', 200), stk('gurke', 0.5), g('naturjoghurt_15', 100), g('kraeuter_tk', 10), g('olivenoel', 5), stk('ei', 1), g('radieschen', 50)],
  schritte: [
    'Gurke und Radieschen in dünne Scheiben hobeln.',
    'Joghurt mit Kräutern (am besten Dill), Öl, Salz und Pfeffer verrühren und mit dem Gemüse mischen.',
    'Forelle, kalte oder lauwarme Kartoffeln und ein halbiertes Ei dazu anrichten.'
  ],
  hinweis: 'Kartoffeln am Vortag kochen und kalt stellen. Kein Kochen nötig, wenn Ei und Kartoffeln vorrätig sind.',
  tags: ['schnell', 'fisch', 'deutsch', 'ohne-kochen']
});
rezept({
  slug: 'spargel-kartoffeln-ruehrei', titel: 'Spargel mit Kartoffeln und Kräuter-Rührei', rolle: 'abend',
  kategorie: 'Ei', zubereitung_min: 30, portionen: 1,
  zutaten: [g('spargel', 400), g('kartoffeln', 200), stk('ei', 3), g('butter', 10), g('kraeuter_tk', 10)],
  schritte: [
    'Spargel schälen, holzige Enden abschneiden und in Salzwasser 12 bis 15 Minuten garen.',
    'Kartoffeln kochen oder vorgekochte erwärmen.',
    'Eier mit Kräutern verquirlen und in der Hälfte der Butter bei kleiner Hitze cremig stocken lassen.',
    'Restliche Butter auf dem Spargel schmelzen lassen, alles zusammen anrichten.'
  ],
  hinweis: 'Statt Sauce hollandaise — die ist reines Fett. Außerhalb der Saison grüner TK-Spargel.',
  tags: ['vegetarisch', 'deutsch', 'herzhaft']
});
rezept({
  slug: 'gefuellte-paprika-putenhack', titel: 'Gefüllte Paprika mit Putenhack und Reis', rolle: 'abend',
  kategorie: 'Ofen', zubereitung_min: 50, portionen: 2,
  zutaten: [stk('paprika', 4), g('putenhack', 250), g('vollkornreis', 60), g('tomaten_passiert', 300), stk('zwiebel', 1), g('mozzarella_light', 60), g('olivenoel', 10), g('kraeuter_tk', 5), tl('paprikapulver', 1)],
  schritte: [
    'Reis 20 Minuten vorgaren. Ofen auf 190 °C vorheizen.',
    'Zwiebel würfeln, mit dem Hack im Öl krümelig braten, mit Paprikapulver, Salz und Pfeffer würzen und mit dem Reis mischen.',
    'Paprika köpfen, entkernen, füllen und in eine Auflaufform mit den passierten Tomaten und Kräutern setzen.',
    'Mozzarella darauf legen und 25 Minuten backen.'
  ],
  hinweis: 'Zwei Portionen — die zweite hält drei Tage im Kühlschrank.',
  tags: ['batch', 'herzhaft', 'wochenende']
});
rezept({
  slug: 'bohnen-tomaten-suppe-feta', titel: 'Tomatensuppe mit weißen Bohnen und Feta', rolle: 'abend',
  kategorie: 'Suppe', zubereitung_min: 20, portionen: 1,
  zutaten: [g('tomaten_passiert', 300), g('weisse_bohnen_dose', 150), stk('zwiebel', 0.5), stk('knoblauch', 1), g('gemuesebruehe', 4), g('olivenoel', 10), g('feta', 40), g('vollkornbrot', 40), g('kraeuter_tk', 5)],
  schritte: [
    'Zwiebel und Knoblauch würfeln und im Öl glasig dünsten.',
    'Passierte Tomaten und abgespülte Bohnen zugeben, mit 200 ml Wasser und 4 g Brühpulver aufgießen und 10 Minuten köcheln.',
    'Ein Drittel der Suppe pürieren, damit sie sämig wird, mit Kräutern, Salz und Pfeffer abschmecken.',
    'Mit zerbröseltem Feta und einer Scheibe geröstetem Brot servieren.'
  ],
  hinweis: 'Ohne Sahne und Zucker. Lässt sich in doppelter Menge kochen und einfrieren.',
  tags: ['vegetarisch', 'mediterran', 'batch']
});
rezept({
  slug: 'ingwer-huehnersuppe-gemuese', titel: 'Ingwer-Hühnersuppe mit Gemüse und Vollkornnudeln', rolle: 'abend',
  kategorie: 'Suppe', zubereitung_min: 30, portionen: 1,
  zutaten: [g('haehnchenbrust', 150), g('gemuesebruehe', 10), g('ingwer', 10), stk('knoblauch', 1), g('moehren', 100), g('lauch', 100), g('champignons', 100), ml('sojasauce', 15), g('vollkornnudeln', 50), g('rapsoel', 5)],
  schritte: [
    'Möhren in Scheiben, Lauch in Ringe, Pilze in Scheiben schneiden, Ingwer und Knoblauch fein hacken.',
    'Gemüse mit Ingwer und Knoblauch im Öl 3 Minuten anschwitzen, mit 500 ml Wasser und 10 g Brühpulver aufgießen und aufkochen.',
    'Hähnchen in feine Streifen schneiden und mit den Nudeln in die Suppe geben, 10 Minuten köcheln.',
    'Mit Sojasauce und Pfeffer abschmecken.'
  ],
  hinweis: 'Wärmt und sättigt. Brühpulver ohne Geschmacksverstärker und Zucker wählen.',
  tags: ['asiatisch', 'herzhaft']
});
rezept({
  slug: 'lachs-reis-bowl-avocado', titel: 'Lachs-Reis-Bowl mit Gurke, Avocado und Möhre', rolle: 'abend',
  kategorie: 'Bowl', zubereitung_min: 25, portionen: 1,
  zutaten: [g('lachs', 125), g('vollkornreis', 50), stk('gurke', 0.5), stk('avocado', 0.25), g('moehren', 50), ml('sojasauce', 15), g('ingwer', 5), ml('essig', 10)],
  schritte: [
    'Vorgekochten, kalten Reis in eine Schale geben.',
    'Lachs in einer heißen Pfanne ohne Öl 3 Minuten je Seite braten und in Stücke zupfen.',
    'Gurke und Avocado in Würfel schneiden, Möhre raspeln.',
    'Sojasauce, Essig und geriebenen Ingwer verrühren, alles auf dem Reis anrichten und beträufeln.'
  ],
  hinweis: 'Reis am Vortag kochen und kalt stellen — darum auch kalt servieren.',
  tags: ['asiatisch', 'fisch', 'bowl']
});
rezept({
  slug: 'haehnchen-salat-joghurt-senf', titel: 'Hähnchen-Salat mit Joghurt-Senf-Dressing und Knäcke', rolle: 'abend',
  kategorie: 'Salat', zubereitung_min: 15, portionen: 1,
  zutaten: [g('haehnchenbrust', 150), g('kopfsalat', 150), stk('gurke', 0.5), g('cherrytomaten', 100), g('naturjoghurt_15', 50), g('senf', 10), g('olivenoel', 10), g('vollkornknaecke', 40), g('gouda_light', 20)],
  schritte: [
    'Hähnchen salzen, pfeffern und in der Hälfte des Öls 5 bis 6 Minuten je Seite braten, dann in Streifen schneiden.',
    'Salat zupfen, Gurke und Tomaten schneiden, Käse hobeln.',
    'Joghurt, Senf, restliches Öl, Salz und Pfeffer zu einem Dressing verrühren und den Salat damit anmachen.',
    'Hähnchen obenauf legen, Knäcke dazu.'
  ],
  hinweis: 'Statt Croutons Knäcke daneben — so bleibt Weißbrot draußen.',
  tags: ['herzhaft']
});
rezept({
  slug: 'ofen-aubergine-mozzarella', titel: 'Ofen-Aubergine mit Tomate und Mozzarella', rolle: 'abend',
  kategorie: 'Ofen', zubereitung_min: 40, portionen: 1,
  zutaten: [g('aubergine', 300), g('tomaten_passiert', 200), g('mozzarella_light', 100), stk('knoblauch', 1), g('olivenoel', 10), g('kraeuter_tk', 5), g('vollkornbrot', 60)],
  schritte: [
    'Ofen auf 200 °C vorheizen. Aubergine in 1 cm dicke Scheiben schneiden, mit Öl bepinseln und 15 Minuten backen.',
    'Passierte Tomaten mit gepresstem Knoblauch, Kräutern, Salz und Pfeffer verrühren.',
    'Auberginen in eine Form schichten, Tomatensoße darüber, Mozzarella obenauf.',
    '15 Minuten überbacken und mit dem Brot servieren.'
  ],
  hinweis: 'Auberginen nicht frittieren und nicht panieren — im Ofen brauchen sie viel weniger Öl.',
  tags: ['vegetarisch', 'mediterran']
});
rezept({
  slug: 'rosenkohl-kartoffel-pute', titel: 'Rosenkohl-Kartoffel-Pfanne mit Putenstreifen', rolle: 'abend',
  kategorie: 'Pfanne', zubereitung_min: 25, portionen: 1,
  zutaten: [g('putenbrust', 150), g('rosenkohl', 250), g('kartoffeln', 150), stk('zwiebel', 0.5), g('rapsoel', 10), tl('senf', 1)],
  schritte: [
    'Rosenkohl putzen, halbieren und 6 Minuten in Salzwasser vorgaren.',
    'Pute in Streifen schneiden, im Öl 4 Minuten braten und herausnehmen.',
    'Zwiebel, vorgekochte Kartoffelwürfel und Rosenkohl im Bratfett 6 Minuten rösten.',
    'Pute zurückgeben, Senf mit 2 EL Wasser unterrühren und mit Salz und Pfeffer abschmecken.'
  ],
  hinweis: 'Wintergericht. Kartoffeln am Vortag kochen und kalt stellen.',
  tags: ['deutsch', 'herzhaft']
});
rezept({
  slug: 'pilz-ruehrei-huettenkaese-brot', titel: 'Pilz-Rührei mit Hüttenkäse und Roggenbrot', rolle: 'abend',
  kategorie: 'Ei', zubereitung_min: 12, portionen: 1,
  zutaten: [stk('ei', 3), g('champignons', 200), g('lauch', 100), g('roggenbrot', 60), g('butter', 5), g('huettenkaese', 100), g('kraeuter_tk', 5)],
  schritte: [
    'Pilze in Scheiben, Lauch in Ringe schneiden und in der Butter 5 Minuten braten.',
    'Eier mit Kräutern, Salz und Pfeffer verquirlen, zugeben und langsam stocken lassen.',
    'Hüttenkäse unterheben, sobald das Rührei fast fertig ist. Mit dem Brot essen.'
  ],
  hinweis: 'Für Abende mit wenig Zeit — alles aus dem Kühlschrank-Vorrat.',
  tags: ['schnell', 'vegetarisch', 'deutsch', 'herzhaft']
});
rezept({
  slug: 'makrele-feldsalat-apfel', titel: 'Feldsalat mit Räuchermakrele, Apfel und Kartoffeln', rolle: 'abend',
  kategorie: 'Salat', zubereitung_min: 12, portionen: 1,
  zutaten: [g('makrele', 100), g('feldsalat', 100), stk('apfel', 0.5), g('kartoffeln', 150), g('walnuesse', 10), g('olivenoel', 5), ml('essig', 10), tl('senf', 1)],
  schritte: [
    'Feldsalat gründlich waschen und trockenschleudern.',
    'Apfel in dünne Spalten, vorgekochte Kartoffeln in Scheiben schneiden.',
    'Dressing aus Öl, Essig, Senf, Salz und Pfeffer rühren und mit Salat, Apfel und Kartoffeln mischen.',
    'Makrele zerzupfen und mit den Walnüssen darüber geben.'
  ],
  hinweis: 'Makrele ist fett, aber das gute Fett — darum hier wenig Öl. Kartoffeln vom Vortag.',
  tags: ['schnell', 'fisch', 'ohne-kochen', 'deutsch']
});
rezept({
  slug: 'garnelen-gemuese-wok', titel: 'Garnelen-Gemüse-Wok mit Ingwer und Vollkornreis', rolle: 'abend',
  kategorie: 'Pfanne', zubereitung_min: 20, portionen: 1,
  zutaten: [g('garnelen', 200), g('brokkoli', 150), stk('paprika', 0.5), g('weisskohl', 100), g('ingwer', 10), stk('knoblauch', 1), ml('sojasauce', 15), g('rapsoel', 10), g('vollkornreis', 50)],
  schritte: [
    'Vorgekochten Reis bereitstellen. Brokkoli in kleine Röschen, Paprika und Kohl in Streifen schneiden.',
    'Öl im Wok stark erhitzen, Ingwer und Knoblauch 30 Sekunden anbraten.',
    'Gemüse 4 Minuten unter Rühren braten, Garnelen zugeben und 3 Minuten mitbraten.',
    'Mit Sojasauce ablöschen und zum Reis servieren.'
  ],
  hinweis: 'Keine süße Chilisoße oder Teriyaki aus der Flasche — da steckt Zucker drin. Reis am Vortag kochen.',
  tags: ['asiatisch', 'fisch', 'schnell']
});
rezept({
  slug: 'pute-kohlrabi-joghurtsosse', titel: 'Putenschnitzel natur mit Kohlrabi in Joghurtsoße', rolle: 'abend',
  kategorie: 'Pfanne', zubereitung_min: 25, portionen: 1,
  zutaten: [g('putenbrust', 150), g('kohlrabi', 300), g('kartoffeln', 150), g('naturjoghurt_15', 100), tl('senf', 1), g('kraeuter_tk', 10), g('rapsoel', 10)],
  schritte: [
    'Kohlrabi schälen, in Stifte schneiden und in wenig Salzwasser 8 Minuten garen, abgießen.',
    'Putenschnitzel flach drücken, salzen, pfeffern und im Öl 3 Minuten je Seite braten.',
    'Joghurt mit Senf und Kräutern verrühren und unter den warmen (nicht kochenden) Kohlrabi heben.',
    'Mit dem Schnitzel und den Kartoffeln servieren.'
  ],
  hinweis: 'Schnitzel ohne Panade. Kartoffeln vom Vortag. Die Soße nicht mehr aufkochen.',
  tags: ['deutsch', 'herzhaft']
});
rezept({
  slug: 'thunfisch-bohnen-salat', titel: 'Toskanischer Bohnensalat mit Thunfisch', rolle: 'abend',
  kategorie: 'Salat', zubereitung_min: 10, portionen: 1,
  zutaten: [g('weisse_bohnen_dose', 200), g('thunfisch_saft', 130), stk('zwiebel', 0.5), g('rucola', 50), g('cherrytomaten', 100), g('olivenoel', 10), stk('zitrone', 0.5), g('vollkornbrot', 30)],
  schritte: [
    'Bohnen abspülen und abtropfen lassen, Zwiebel in feine Ringe schneiden.',
    'Mit halbierten Tomaten, Rucola und Thunfisch mischen.',
    'Mit Zitronensaft, Öl, Salz und Pfeffer anmachen und mit einer Scheibe Brot essen.'
  ],
  hinweis: 'Ohne Herd in zehn Minuten. Weiße Bohnen haben einen sehr flachen Blutzuckeranstieg.',
  tags: ['schnell', 'ohne-kochen', 'fisch', 'mediterran']
});
rezept({
  slug: 'blumenkohl-brokkoli-auflauf', titel: 'Blumenkohl-Brokkoli-Auflauf mit Hähnchen', rolle: 'abend',
  kategorie: 'Ofen', zubereitung_min: 45, portionen: 2,
  zutaten: [g('blumenkohl', 400), g('brokkoli', 300), g('haehnchenbrust', 250), stk('ei', 2), ml('milch_15', 150), g('gouda_light', 60), g('kartoffeln', 300), g('rapsoel', 10)],
  schritte: [
    'Ofen auf 190 °C vorheizen. Blumenkohl und Brokkoli in Röschen teilen und 5 Minuten in Salzwasser vorgaren.',
    'Hähnchen würfeln und im Öl rundum anbraten. Vorgekochte Kartoffeln in Scheiben schneiden.',
    'Alles in eine Auflaufform geben. Eier mit Milch, Salz, Pfeffer und etwas Muskat verquirlen und darübergießen.',
    'Mit geriebenem Käse bestreuen und 25 Minuten backen.'
  ],
  hinweis: 'Statt Mehlschwitze bindet Ei mit Milch. Zweite Portion für den nächsten Abend.',
  tags: ['batch', 'deutsch', 'herzhaft', 'wochenende']
});
rezept({
  slug: 'sauerkraut-kartoffel-pfanne-ei', titel: 'Sauerkraut-Kartoffel-Pfanne mit Spiegeleiern', rolle: 'abend',
  kategorie: 'Pfanne', zubereitung_min: 20, portionen: 1,
  zutaten: [g('sauerkraut', 250), g('kartoffeln', 200), stk('zwiebel', 1), stk('ei', 3), g('rapsoel', 10), tl('paprikapulver', 1)],
  schritte: [
    'Zwiebel in Streifen, vorgekochte Kartoffeln in Würfel schneiden.',
    'Kartoffeln in zwei Dritteln des Öls 6 Minuten rösten, Zwiebel 2 Minuten mitbraten.',
    'Abgetropftes Sauerkraut zugeben und 5 Minuten mitbraten, mit Paprikapulver und Pfeffer würzen.',
    'Im restlichen Öl drei Spiegeleier braten und auf die Pfanne setzen.'
  ],
  hinweis: 'Sauerkraut aus der Dose oder dem Beutel ohne Zuckerzusatz kaufen. Kartoffeln vom Vortag.',
  tags: ['vegetarisch', 'deutsch', 'herzhaft']
});

// ===================================================================
// SNACK (~150–250 kcal)
// ===================================================================
rezept({
  slug: 'apfel-walnuesse', titel: 'Apfel mit Walnüssen', rolle: 'snack',
  kategorie: 'Obst', zubereitung_min: 2, portionen: 1,
  zutaten: [stk('apfel', 0.5), g('walnuesse', 25)],
  schritte: ['Apfel in Spalten schneiden.', 'Mit den Walnüssen zusammen essen.'],
  hinweis: 'Die Nüsse bremsen den Fruchtzucker. Einen halben Apfel, nicht zwei.',
  tags: ['schnell', 'vegetarisch', 'ohne-kochen', 'suess']
});
rezept({
  slug: 'huettenkaese-radieschen-knaecke', titel: 'Hüttenkäse mit Radieschen auf Knäcke', rolle: 'snack',
  kategorie: 'Quark', zubereitung_min: 5, portionen: 1,
  zutaten: [g('huettenkaese', 150), g('radieschen', 80), g('vollkornknaecke', 10), g('kraeuter_tk', 5)],
  schritte: ['Radieschen in feine Scheiben schneiden.', 'Hüttenkäse mit Kräutern, Salz und Pfeffer verrühren, auf das Knäcke geben und mit Radieschen belegen.'],
  hinweis: 'Fast nur Eiweiß — gut gegen Heißhunger am Nachmittag.',
  tags: ['schnell', 'vegetarisch', 'ohne-kochen', 'herzhaft']
});
rezept({
  slug: 'eier-gurke-senf', titel: 'Zwei Eier mit Gurke und Senf', rolle: 'snack',
  kategorie: 'Ei', zubereitung_min: 3, portionen: 1,
  zutaten: [stk('ei', 2), stk('gurke', 0.25), tl('senf', 1)],
  schritte: ['Zwei vorgekochte Eier pellen und halbieren.', 'Gurke in Stifte schneiden und mit Senf zum Dippen dazulegen.'],
  hinweis: 'Eier aus dem Sonntags-Vorrat. Halten gepellt zwei Tage, ungepellt vier.',
  tags: ['schnell', 'vegetarisch', 'ohne-kochen', 'batch', 'herzhaft']
});
rezept({
  slug: 'skyr-himbeeren-mandeln', titel: 'Skyr mit Himbeeren und Mandeln', rolle: 'snack',
  kategorie: 'Quark', zubereitung_min: 3, portionen: 1,
  zutaten: [g('skyr', 150), g('himbeeren_tk', 100), g('mandeln', 10), g('erythrit', 3)],
  schritte: ['Himbeeren antauen lassen oder kurz in der Mikrowelle erwärmen.', 'Mit Skyr und Erythrit verrühren, Mandeln darüber.'],
  hinweis: 'Süß ohne Zucker. Himbeeren haben unter den Beeren mit am wenigsten Kohlenhydrate.',
  tags: ['schnell', 'vegetarisch', 'ohne-kochen', 'suess']
});
rezept({
  slug: 'hummus-gemuesesticks', titel: 'Hausgemachter Hummus mit Gemüsesticks', rolle: 'snack',
  kategorie: 'Dip', zubereitung_min: 10, portionen: 1,
  zutaten: [g('kichererbsen_dose', 70), g('olivenoel', 5), stk('zitrone', 0.25), stk('knoblauch', 0.5), tl('kreuzkuemmel', 0.5), g('moehren', 80), stk('paprika', 0.5), stk('gurke', 0.25)],
  schritte: [
    'Kichererbsen mit Öl, Zitronensaft, Knoblauch, Kreuzkümmel, Salz und 2 bis 3 EL Wasser cremig pürieren.',
    'Möhre, Paprika und Gurke in Stifte schneiden und zum Dippen dazulegen.'
  ],
  hinweis: 'In vierfacher Menge pürieren — hält vier Tage. Gekaufter Hummus hat oft viel mehr Öl.',
  tags: ['schnell', 'vegetarisch', 'batch', 'orientalisch']
});
rezept({
  slug: 'harzer-knaecke-gurke', titel: 'Harzer auf Knäcke mit Gurke', rolle: 'snack',
  kategorie: 'Brot', zubereitung_min: 3, portionen: 1,
  zutaten: [g('harzer', 60), g('vollkornknaecke', 20), stk('gurke', 0.25), g('butter', 3)],
  schritte: ['Knäcke hauchdünn mit Butter bestreichen.', 'Harzer in Scheiben darauflegen, pfeffern und mit Gurkenscheiben essen.'],
  hinweis: 'Viel Eiweiß bei wenig Kalorien.',
  tags: ['schnell', 'vegetarisch', 'ohne-kochen', 'deutsch', 'herzhaft']
});
rezept({
  slug: 'joghurt-zimt-haselnuss', titel: 'Naturjoghurt mit Zimt und Haselnüssen', rolle: 'snack',
  kategorie: 'Quark', zubereitung_min: 2, portionen: 1,
  zutaten: [g('naturjoghurt_15', 150), g('haselnuesse', 15), tl('zimt', 0.5), g('erythrit', 3)],
  schritte: ['Joghurt mit Zimt und Erythrit verrühren.', 'Haselnüsse grob hacken und darüberstreuen.'],
  hinweis: 'Joghurt natur — kein Fruchtjoghurt.',
  tags: ['schnell', 'vegetarisch', 'ohne-kochen', 'suess']
});
rezept({
  slug: 'caprese-cherrytomaten', titel: 'Mini-Caprese mit Cherrytomaten', rolle: 'snack',
  kategorie: 'Salat', zubereitung_min: 5, portionen: 1,
  zutaten: [g('mozzarella_light', 100), g('cherrytomaten', 150), g('olivenoel', 3), g('kraeuter_tk', 3)],
  schritte: ['Tomaten halbieren, Mozzarella würfeln.', 'Mit wenigen Tropfen Öl, Kräutern (am besten Basilikum), Salz und Pfeffer mischen.'],
  hinweis: 'Ohne Balsamico-Creme — die ist gezuckert.',
  tags: ['schnell', 'vegetarisch', 'ohne-kochen', 'mediterran']
});
rezept({
  slug: 'geroestete-kichererbsen', titel: 'Knusprige Ofen-Kichererbsen mit Paprika', rolle: 'snack',
  kategorie: 'Ofen', zubereitung_min: 40, portionen: 3,
  zutaten: [g('kichererbsen_dose', 300), g('olivenoel', 10), tl('paprikapulver', 2), tl('kreuzkuemmel', 0.5)],
  schritte: [
    'Ofen auf 200 °C Umluft vorheizen. Kichererbsen abspülen und mit einem Tuch sehr gut trocken tupfen.',
    'Mit Öl, Paprika, Kreuzkümmel und Salz mischen und auf einem Blech verteilen.',
    '30 bis 35 Minuten rösten, dabei einmal rütteln, bis sie knusprig sind. Auskühlen lassen und in drei Portionen teilen.'
  ],
  hinweis: 'Ersatz für Chips. Offen aufbewahren, in der Dose werden sie weich.',
  tags: ['batch', 'vegetarisch', 'orientalisch', 'herzhaft']
});
rezept({
  slug: 'thunfisch-dip-gurke', titel: 'Thunfisch-Joghurt-Dip mit Gurke', rolle: 'snack',
  kategorie: 'Dip', zubereitung_min: 5, portionen: 1,
  zutaten: [g('thunfisch_saft', 130), g('naturjoghurt_15', 50), stk('gurke', 0.5), g('kraeuter_tk', 5), stk('zitrone', 0.25)],
  schritte: ['Thunfisch abtropfen lassen und mit Joghurt, Kräutern, Zitronensaft und Pfeffer zerdrücken.', 'Gurke in dicke Scheiben schneiden und den Dip darauf löffeln.'],
  hinweis: 'Fast reines Eiweiß, macht lange satt.',
  tags: ['schnell', 'ohne-kochen', 'fisch', 'herzhaft']
});
rezept({
  slug: 'kakao-quark-creme', titel: 'Kakao-Quarkcreme mit Himbeeren', rolle: 'snack',
  kategorie: 'Quark', zubereitung_min: 3, portionen: 1,
  zutaten: [g('magerquark', 200), g('kakao', 5), g('erythrit', 8), g('himbeeren_tk', 50), ml('milch_15', 20)],
  schritte: ['Quark mit Kakao, Erythrit und Milch cremig rühren.', 'Himbeeren darauf geben.'],
  hinweis: 'Für den Abend, wenn die Lust auf Süßes kommt.',
  tags: ['schnell', 'vegetarisch', 'ohne-kochen', 'suess']
});
rezept({
  slug: 'erdnuesse-gouda-wuerfel', titel: 'Erdnüsse und Gouda-Würfel', rolle: 'snack',
  kategorie: 'Käse', zubereitung_min: 2, portionen: 1,
  zutaten: [g('erdnuesse', 15), g('gouda_light', 40), g('radieschen', 50)],
  schritte: ['Käse würfeln, Radieschen halbieren.', 'Zusammen mit den Erdnüssen in eine kleine Dose geben.'],
  hinweis: 'Gut zum Mitnehmen. Ungesalzene Erdnüsse nehmen.',
  tags: ['schnell', 'vegetarisch', 'ohne-kochen', 'herzhaft']
});
rezept({
  slug: 'kohlrabi-frischkaese-dip', titel: 'Kohlrabi-Sticks mit Kräuter-Frischkäse', rolle: 'snack',
  kategorie: 'Dip', zubereitung_min: 5, portionen: 1,
  zutaten: [g('kohlrabi', 150), g('koerniger_frischkaese', 150), g('kraeuter_tk', 5), stk('knoblauch', 0.5)],
  schritte: ['Kohlrabi schälen und in Stifte schneiden.', 'Frischkäse mit Kräutern, gepresstem Knoblauch, Salz und Pfeffer verrühren und zum Dippen dazu stellen.'],
  hinweis: 'Kohlrabi ist knackig und fast ohne Kohlenhydrate.',
  tags: ['schnell', 'vegetarisch', 'ohne-kochen', 'herzhaft']
});
rezept({
  slug: 'paprika-feta-creme', titel: 'Paprikastreifen mit Feta-Joghurt-Creme', rolle: 'snack',
  kategorie: 'Dip', zubereitung_min: 5, portionen: 1,
  zutaten: [stk('paprika', 1), g('feta', 40), g('naturjoghurt_15', 50), prise('paprikapulver', 1)],
  schritte: ['Feta mit Joghurt und Paprikapulver mit einer Gabel zu einer Creme zerdrücken.', 'Paprika in Streifen schneiden und dippen.'],
  hinweis: 'Kein zusätzliches Salz — der Feta reicht.',
  tags: ['schnell', 'vegetarisch', 'ohne-kochen', 'mediterran']
});
rezept({
  slug: 'avocado-ei-knaecke', titel: 'Knäcke mit Avocado und Ei', rolle: 'snack',
  kategorie: 'Brot', zubereitung_min: 5, portionen: 1,
  zutaten: [g('vollkornknaecke', 10), stk('avocado', 0.25), stk('ei', 1), stk('zitrone', 0.1)],
  schritte: ['Avocado mit Zitronensaft, Salz und Pfeffer zerdrücken und auf das Knäcke streichen.', 'Ein vorgekochtes Ei in Scheiben darauflegen.'],
  hinweis: 'Ein Viertel Avocado genügt — der Rest hält mit Kern und Zitrone zwei Tage.',
  tags: ['schnell', 'vegetarisch', 'ohne-kochen', 'herzhaft']
});

// -------------------------------------------------------------------
let alt = {};
if (fs.existsSync(ZIEL)) {
  try {
    for (const r of JSON.parse(fs.readFileSync(ZIEL, 'utf8')).rezepte || []) alt[r.slug] = r;
  } catch (e) { console.warn('Vorhandene rezepte.json nicht lesbar, Bildfelder werden neu gesetzt.'); }
}

const rezepte = R.map(r => {
  const a = alt[r.slug] || {};
  return {
    ...r,
    bild: a.bild ?? null,
    bildAutor: a.bildAutor ?? null,
    bildLizenz: a.bildLizenz ?? null,
    bildQuelle: a.bildQuelle ?? null
  };
});

const daten = {
  version: 1,
  stand: new Date().toISOString().slice(0, 10),
  hinweis: 'Nährwerte werden aus katalog/zutaten.json (je 100 g) × Menge berechnet. Rezepttexte eigen formuliert.',
  rezepte
};
fs.writeFileSync(ZIEL, JSON.stringify(daten, null, 2) + '\n', 'utf8');
const n = {};
for (const r of rezepte) n[r.rolle] = (n[r.rolle] || 0) + 1;
console.log(`${rezepte.length} Rezepte geschrieben:`, n);
