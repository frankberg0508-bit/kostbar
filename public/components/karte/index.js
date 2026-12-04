// Karte — der gemeinsame Rahmen für alle Kästchen der Oberfläche.
// Ein Aussehen, drei Größen: Pille (Knopf/Tag), Zeile (Eintrag), Fläche (Karte).
// `el` wird übergeben, damit diese Datei ohne eigene Abhängigkeiten auskommt.

const GROESSEN = new Set(['pille', 'zeile', 'reihe', 'flaeche']);

export function karte(el, {
  groesse = 'flaeche',
  titel,
  hinweis,
  inhalt,
  fuss,
  klasse = '',
  als = 'section',
  direkt = false,
  attribute = {},
} = {}) {
  const stufe = GROESSEN.has(groesse) ? groesse : 'flaeche';
  const kinder = [];
  if (titel || hinweis) {
    kinder.push(el('div', { class: 'kospa-karte-kopf' },
      titel ? el('h3', {}, titel) : el('span'),
      hinweis ? el('span', { class: 'kospa-karte-hinweis' }, hinweis) : null));
  }
  const teile = [].concat(inhalt ?? []).filter(Boolean);
  if (teile.length) kinder.push(...(direkt ? teile : [el('div', { class: 'kospa-karte-inhalt' }, ...teile)]));
  const fussTeile = [].concat(fuss ?? []).filter(Boolean);
  if (fussTeile.length) kinder.push(el('div', { class: 'kospa-karte-fuss' }, ...fussTeile));
  const klassen = ['kospa-karte', `kospa-karte--${stufe}`, als === 'button' ? 'kospa-karte--knopf' : '', klasse].filter(Boolean).join(' ');
  const attrs = als === 'button' && !attribute.type ? { type: 'button', ...attribute } : { ...attribute };
  return el(als, { class: klassen, ...attrs }, ...kinder);
}

export function kartenreihe(el, karten, { klasse = '' } = {}) {
  return el('div', { class: ['kospa-karten', klasse].filter(Boolean).join(' ') }, ...[].concat(karten ?? []).filter(Boolean));
}
