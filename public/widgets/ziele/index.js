import { karte } from '../../components/karte/index.js';

export const widget = {
  id: 'ziele', titel: 'Ziele', standardAn: false, breite: 'halb',
  render(ctx) {
    const { el } = ctx;
    return karte(el, {
      groesse: 'flaeche', klasse: 'home-klein', titel: 'Ziele',
      inhalt: [
        el('strong', { class: 'home-klein-wert' }, ctx.formatKcal(ctx.model.targets.kcal)),
        el('p', { class: 'nv-meta' }, ctx.model.raw.profileConfigured ? 'Eigenes Ziel' : 'Standardziel'),
      ],
    });
  },
};
