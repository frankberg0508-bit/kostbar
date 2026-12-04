import { widgetKarte } from '../../components/widgetkarte/index.js?v=20261201-2';

export const widget = {
  id: 'liste', titel: 'Vorrat & Einkauf', standardAn: true,
  oeffnen: (ctx) => ctx.oeffnen('liste'),
  render(ctx) {
    const { el } = ctx;
    const vorratAnzahl = el('b', { class: 'k-wert' }, '-');
    const einkaufAnzahl = el('b', { class: 'k-wert' }, '-');
    const karte = widgetKarte(el, {
      titel: 'Vorrat & Einkauf',
      ohneWert: true,
      extra: el('div', { class: 'k-liste-anzahlen' },
        el('div', {}, vorratAnzahl, el('span', {}, 'Vorrat')),
        el('div', {}, einkaufAnzahl, el('span', {}, 'Einkauf'))),
    });

    ctx.api('/vorrat').then((daten) => {
      vorratAnzahl.textContent = String((daten?.vorrat ?? []).length);
      einkaufAnzahl.textContent = String((daten?.einkauf ?? []).length);
    }).catch(() => { karte.setFuss('nicht verfügbar'); });

    return karte.box;
  },
};
