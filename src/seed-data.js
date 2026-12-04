// Startrezepte für eine frische Installation. Werte je Portion, abgeleitet bzw. geschätzt.
// Mittagstisch-Gerichte sind Schätzungen und bewusst leicht hoch angesetzt.
const z = (name, amount, unit) => ({ name, amount, unit });
const R = (title, role, category, prep_min, [kcal, carbs, protein, fat], ingredients, steps, tolerance_note = '', nutrition_source = 'eigen') =>
  ({ title, role, category, prep_min, servings: 1, kcal, carbs, protein, fat, nutrition_source, tolerance_note, ingredients, steps });

export const SEED = [
  R('Magerquark mit Beeren', 'fruehstueck', 'Frühstück', 5, [250, 15, 30, 2],
    [z('Magerquark', 250, 'g'), z('Beeren tiefgekühlt', 100, 'g'), z('Erythrit', 1, 'TL'), z('Zimt', 1, 'Prise')],
    ['Beeren am Vorabend im Kühlschrank auftauen.', 'Quark in eine Schüssel, Beeren, Erythrit und Zimt dazu.'], 'Kein Saft dazu.'),
  R('Quark mit Beeren und Haferflocken', 'fruehstueck', 'Frühstück', 5, [435, 45, 35, 8],
    [z('Magerquark', 250, 'g'), z('Beeren tiefgekühlt', 100, 'g'), z('Haferflocken', 50, 'g'), z('Zimt', 1, 'Prise')],
    ['Quark in eine Schüssel, Haferflocken und Beeren unterrühren.', 'Mit Zimt bestreuen.']),
  R('Quark mit Beeren und Vollkornbrot', 'fruehstueck', 'Frühstück', 7, [505, 47, 36, 14],
    [z('Magerquark', 250, 'g'), z('Beeren tiefgekühlt', 100, 'g'), z('Vollkornbrot', 2, 'Scheiben'), z('Butter', 10, 'g'), z('Käse am Stück', 30, 'g')],
    ['Brot toasten, mit Butter und Käse belegen.', 'Quark mit Beeren dazu essen.']),
  R('Rührei mit Vollkornbrot', 'fruehstueck', 'Frühstück', 10, [470, 35, 32, 22],
    [z('Eier', 3, 'Stück'), z('Vollkornbrot', 2, 'Scheiben'), z('Olivenöl', 1, 'TL'), z('Tomate', 1, 'Stück')],
    ['Eier in wenig Öl stocken lassen.', 'Brot toasten, Tomate in Scheiben dazu.'], 'Wenig Öl, nicht in Butter ersäuft.'),
  R('Skyr mit Beeren und Walnüssen', 'fruehstueck', 'Frühstück', 5, [330, 22, 36, 11],
    [z('Skyr', 250, 'g'), z('Beeren tiefgekühlt', 100, 'g'), z('Walnüsse', 15, 'g'), z('Zimt', 1, 'Prise')],
    ['Skyr in eine Schüssel, Beeren und gehackte Walnüsse darauf.']),
  R('Overnight Oats mit Quark', 'fruehstueck', 'Frühstück', 5, [440, 46, 32, 9],
    [z('Magerquark', 200, 'g'), z('Haferflocken', 50, 'g'), z('Beeren tiefgekühlt', 80, 'g'), z('Zimt', 1, 'Prise')],
    ['Am Vorabend alles mischen und kalt stellen.', 'Morgens essen.'], 'Spart morgens Zeit.'),

  R('Salat mit Thunfisch und Vollkornbrot', 'abend', 'Abendessen', 15, [510, 40, 40, 20],
    [z('Blattsalat', 100, 'g'), z('Gurke', 0.5, 'Stück'), z('Tomate', 2, 'Stück'), z('Thunfisch im eigenen Saft', 1, 'Dose'), z('Vollkornbrot', 100, 'g'), z('Olivenöl', 1, 'EL'), z('Essig', 1, 'EL')],
    ['Salat waschen, Gemüse schneiden.', 'Thunfisch abtropfen und darauf geben.', 'Dressing aus Öl, Essig, Salz, Pfeffer. Brot dazu.']),
  R('Salat mit Eiern, Hüttenkäse und Kartoffeln', 'abend', 'Abendessen', 15, [560, 38, 45, 24],
    [z('Blattsalat', 100, 'g'), z('Gurke', 0.5, 'Stück'), z('Eier', 2, 'Stück'), z('Hüttenkäse', 150, 'g'), z('Kartoffeln', 150, 'g'), z('Olivenöl', 1, 'EL'), z('Essig', 1, 'EL')],
    ['Kartoffeln am Vortag kochen und kalt stellen, Eier hart kochen.', 'Alles auf dem Salat anrichten.'], 'Kartoffeln kalt essen: flacherer Anstieg.'),
  R('Salat mit Putenstreifen und Vollkornbrot', 'abend', 'Abendessen', 20, [520, 42, 48, 15],
    [z('Blattsalat', 100, 'g'), z('Paprika', 1, 'Stück'), z('Putenstreifen', 150, 'g'), z('Vollkornbrot', 100, 'g'), z('Olivenöl', 1, 'EL'), z('Essig', 1, 'EL')],
    ['Putenstreifen in wenig Öl braten.', 'Auf Salat anrichten, Brot dazu.']),
  R('Salat mit Feta, Kartoffeln und Brot', 'abend', 'Abendessen', 15, [570, 45, 30, 28],
    [z('Blattsalat', 100, 'g'), z('Tomate', 2, 'Stück'), z('Feta', 100, 'g'), z('Kartoffeln', 150, 'g'), z('Vollkornbrot', 50, 'g'), z('Olivenöl', 1, 'EL')],
    ['Feta würfeln, Kartoffeln kalt in Scheiben.', 'Alles auf dem Salat anrichten.'], 'Feta ist salzig — in Maßen.'),
  R('Salat mit Hähnchen und Vollkornbrot', 'abend', 'Abendessen', 20, [540, 40, 52, 16],
    [z('Blattsalat', 100, 'g'), z('Gurke', 0.5, 'Stück'), z('Hähnchenbrust', 120, 'g'), z('Vollkornbrot', 100, 'g'), z('Olivenöl', 1, 'EL'), z('Essig', 1, 'EL')],
    ['Hähnchen in wenig Öl braten, in Streifen schneiden.', 'Auf Salat anrichten, Brot dazu.']),
  R('Salat mit Käse, Ei und kalten Kartoffeln', 'abend', 'Abendessen', 15, [600, 42, 38, 32],
    [z('Blattsalat', 100, 'g'), z('Paprika', 1, 'Stück'), z('Käse am Stück', 80, 'g'), z('Eier', 1, 'Stück'), z('Kartoffeln', 200, 'g'), z('Olivenöl', 1, 'EL')],
    ['Alles vorbereiten und anrichten; Kartoffeln kalt.']),
  R('Ofenlachs mit Kartoffeln und Brokkoli', 'abend', 'Abendessen', 35, [590, 36, 40, 28],
    [z('Lachsfilet', 150, 'g'), z('Kartoffeln', 150, 'g'), z('Brokkoli', 200, 'g'), z('Olivenöl', 1, 'EL'), z('Zitrone', 0.5, 'Stück')],
    ['Ofen auf 200 °C. Kartoffeln halbieren, Brokkoli in Röschen.', 'Alles mit Öl auf ein Blech, Lachs obenauf, 20 Minuten backen.', 'Mit Zitrone beträufeln.'], 'Reihenfolge beim Essen: Brokkoli, Lachs, Kartoffeln.'),

  R('Walnüsse (eine Handvoll)', 'snack', 'Zwischendurch', 1, [165, 3, 4, 16], [z('Walnüsse', 25, 'g')], ['Abwiegen: eine Handvoll sind 25 g.']),
  R('Naturjoghurt mit Nüssen', 'snack', 'Zwischendurch', 2, [205, 8, 8, 14], [z('Naturjoghurt', 150, 'g'), z('Walnüsse', 20, 'g')], ['Nüsse über den Joghurt streuen.']),
  R('Hartgekochtes Ei mit Käse', 'snack', 'Zwischendurch', 2, [200, 1, 16, 15], [z('Eier', 1, 'Stück'), z('Käse am Stück', 30, 'g')], ['Ei aus dem Sonntags-Vorrat, Käse dazu.']),

  // Mittagstisch — Schätzung, leicht nach oben gerundet
  R('Mittagstisch: Hacksteaks in Pfefferrahmsauce, Bohnen, Salzkartoffeln', 'mittag', 'Mittagstisch', 0, [680, 62, 32, 34], [], [], 'Beilage um ein Viertel kürzen, Soße nicht auftunken.', 'schaetzung'),
  R('Mittagstisch: Fischfilet in Senfsauce, Petersilienkartoffeln, Salat', 'mittag', 'Mittagstisch', 0, [600, 60, 34, 22], [], [], 'Günstiger Tag.', 'schaetzung'),
  R('Mittagstisch: Hähnchenschnitzel, Apfelrotkohl, Kartoffelpüree', 'mittag', 'Mittagstisch', 0, [650, 66, 36, 26], [], [], 'Püree halbieren.', 'schaetzung'),
  R('Mittagstisch: Schnitzel Förster-Art, Erbsen, Möhren, Bauernspätzle', 'mittag', 'Mittagstisch', 0, [740, 78, 36, 34], [], [], 'Schwerer Tag: Spätzle halbieren.', 'schaetzung'),
];
