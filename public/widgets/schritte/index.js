import { karte } from '../../components/karte/index.js';

export const widget = {
  id: 'schritte', titel: 'Schritte', standardAn: false, breite: 'halb',
  render(ctx) {
    const { el } = ctx;
    return karte(el, {
      groesse: 'flaeche', klasse: 'home-klein', titel: 'Schritte',
      inhalt: [el('strong', { class: 'home-klein-wert' }, 'Nicht verbunden'), el('p', { class: 'nv-meta' }, 'Health Connect in den Einstellungen')],
    });
  },
};
