import { karte } from '../../components/karte/index.js';

export const widget = {
  id: 'statistik', titel: 'Statistik', standardAn: false, breite: 'halb',
  render(ctx) {
    const { el } = ctx;
    const box = karte(el, {
      groesse: 'flaeche', klasse: 'home-klein', titel: 'Statistik',
      inhalt: [el('strong', { class: 'home-klein-wert' }, '…'), el('p', { class: 'nv-meta' }, 'Letzte 7 Tage')],
    });
    ctx.api(`/stats?period=week&end=${encodeURIComponent(ctx.date)}`).then(({ aggregate }) => {
      if (aggregate?.days_with_data > 0) {
        box.querySelector('.home-klein-wert').textContent = `Ø ${ctx.formatKcal(aggregate.avg_kcal)}`;
        box.querySelector('.nv-meta').textContent = `${aggregate.days_with_data} von 7 Tagen`;
      } else {
        box.querySelector('.home-klein-wert').textContent = '–';
        box.querySelector('.nv-meta').textContent = 'Noch keine erfassten Tage';
      }
    }).catch(() => { box.querySelector('.home-klein-wert').textContent = '–'; });
    return box;
  },
};
